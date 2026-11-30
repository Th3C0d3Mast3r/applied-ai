import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { loadAnswers, loadQuestions } from "./data";
import { gradeAnswerWithUsage } from "./grader";
import { holdoutIds, restoreCheckpoint, SPLIT_SEED, summarize, type EvaluationRow } from "./evaluation";

const { values } = parseArgs({
  options: {
    label: { type: "string", default: "baseline" },
    split: { type: "string", default: "all" },
    output: { type: "string" },
    resume: { type: "boolean", default: false },
    "retry-failed": { type: "boolean", default: false },
  },
});
if (!["dev", "holdout", "all"].includes(values.split)) {
  throw new Error("--split must be dev, holdout, or all");
}
if (!/^[a-zA-Z0-9_-]+$/.test(values.label)) {
  throw new Error("--label must contain only letters, numbers, underscores, or hyphens");
}
if (values.resume && !values.output) throw new Error("--resume requires --output");
if (values["retry-failed"] && !values.resume) throw new Error("--retry-failed requires --resume");
const model = process.env.MODEL ?? "google:gemini-2.5-flash-lite";
if (model !== "google:gemini-3.5-flash-lite") {
  throw new Error("Pricing is verified only for google:gemini-3.5-flash-lite. Update the pricing and model check before evaluating another model.");
}
const questions = loadQuestions();
const answers = loadAnswers();
const heldOut = holdoutIds(answers);
const selected = answers.filter((answer) =>
  values.split === "all" || (values.split === "holdout") === heldOut.has(answer.id),
);
for (const answer of selected) {
  if (!questions.some((question) => question.id === answer.questionId)) {
    throw new Error(`Unknown question ${answer.questionId} for ${answer.id}`);
  }
}
const output = resolve(values.output ?? `results/${values.label}-${values.split}-${Date.now()}.json`);
const sourceFiles = ["src/grader.ts", "src/model.ts", "src/evaluation.ts", "src/eval.ts", "package.json"];
const sources = Object.fromEntries(sourceFiles.map((path) => [path, readFileSync(path, "utf8")]));
const dataFiles = ["data/answers.jsonl", "data/questions.json", "data/rubric.md", "package-lock.json"];
const hashes = Object.fromEntries(dataFiles.map((path) => [
  path, createHash("sha256").update(readFileSync(path)).digest("hex"),
]));
const metadata = {
  label: values.label,
  model,
  startedAt: new Date().toISOString(),
  split: values.split,
  splitSeed: SPLIT_SEED,
  selectedIds: selected.map((answer) => answer.id),
  holdoutIds: [...heldOut].sort(),
  sources,
  hashes,
  pricing: {
    inputUsdPerMillion: 0.30,
    outputUsdPerMillion: 2.50,
    source: "https://aistudio.google.com/docs/models/gemini-3.5-flash-lite#pricing",
    checkedOn: "2026-11-30",
    assumptions: "Standard paid-tier estimate; output includes thinking tokens. Actual free-tier charge may be zero. Failed/retried requests without returned usage are not priced. No caching discount assumed.",
  },
  pacing: "Wait 5000 ms before each request, outside measured API latency (free-tier 15 RPM limit).",
};
let rows: EvaluationRow[] = [];
mkdirSync(dirname(output), { recursive: true });
if (values.resume) {
  const saved: unknown = JSON.parse(readFileSync(output, "utf8"));
  const restored = restoreCheckpoint(saved, {
    label: metadata.label, model, split: metadata.split, splitSeed: SPLIT_SEED,
    selectedIds: metadata.selectedIds, holdoutIds: metadata.holdoutIds,
    hashes, pricing: metadata.pricing,
  }, selected);
  if (typeof saved !== "object" || saved === null || !("sources" in saved) ||
    typeof saved.sources !== "object" || saved.sources === null) {
    throw new Error("Checkpoint has no source snapshots");
  }
  for (const path of ["src/grader.ts", "src/model.ts", "package.json"]) {
    if (!(path in saved.sources) || Reflect.get(saved.sources, path) !== sources[path]) {
      throw new Error(`Cannot resume: ${path} changed. Use a new output file.`);
    }
  }
  // Preserve the previous evidence before updating the checkpoint.
  writeFileSync(`${output}.before-resume-${Date.now()}.json`, JSON.stringify(saved, null, 2), { flag: "wx" });
  rows = restored.rows;
  if (values["retry-failed"] && rows.at(-1)?.error !== undefined) {
    const failed = rows.pop()!;
    console.log(`Retrying recorded failure ${failed.id}; original attempt is preserved in the backup.`);
  }
  metadata.startedAt = restored.startedAt;
  console.log(`Resuming after ${rows.length} recorded grades; ${selected.length - rows.length} remaining.`);
} else {
  // Refuse to overwrite evidence from an earlier run.
  writeFileSync(output, "", { flag: "wx" });
}

function save() {
  const development = rows.filter((row) => !heldOut.has(row.id));
  writeFileSync(output, JSON.stringify({
    ...metadata,
    completedAt: new Date().toISOString(),
    complete: rows.length === selected.length,
    processed: rows.length,
    expected: selected.length,
    developmentSummary: summarize(development),
    developmentByQuestion: Object.fromEntries(questions.map((question) => [
      question.id, summarize(development.filter((row) => row.questionId === question.id)),
    ])),
    rows,
  }, null, 2));
}

save();
for (const answer of selected.slice(rows.length)) {
  const question = questions.find((candidate) => candidate.id === answer.questionId)!;
  await delay(5000);
  const started = performance.now();
  try {
    const { result, usage } = await gradeAnswerWithUsage(question, answer.answer);
    const inputTokens = usage.inputTokens ?? null;
    const outputTokens = usage.outputTokens ?? null;
    rows.push({
      id: answer.id, questionId: answer.questionId, professorScore: answer.professorScore,
      aiScore: result.score, raw: result.raw, latencyMs: performance.now() - started,
      inputTokens, outputTokens,
      estimatedCostUsd: inputTokens === null || outputTokens === null ? null :
        (inputTokens * metadata.pricing.inputUsdPerMillion + outputTokens * metadata.pricing.outputUsdPerMillion) / 1_000_000,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    rows.push({
      id: answer.id, questionId: answer.questionId, professorScore: answer.professorScore,
      aiScore: null, raw: "", latencyMs: performance.now() - started,
      inputTokens: null, outputTokens: null, estimatedCostUsd: null, error: message,
    });
    save();
    console.error(`\nStopped at ${answer.id}: ${message}. Partial evidence saved to ${output}`);
    process.exitCode = 1;
    break;
  }
  save();
  process.stdout.write(".");
}

console.log(`\nProcessed ${rows.length}/${selected.length}. Saved to ${output}`);
console.log("Development metrics only (holdout results are not displayed):");
console.log(JSON.stringify(summarize(rows.filter((row) => !heldOut.has(row.id))), null, 2));
