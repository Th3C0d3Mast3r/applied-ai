import { createHash } from "node:crypto";
import type { StudentAnswer } from "./data";

export const SPLIT_SEED = "scholera-2026-11-30-v1";

export function holdoutIds(answers: StudentAnswer[]): Set<string> {
  const ids = new Set<string>();
  const questions = [...new Set(answers.map((answer) => answer.questionId))].sort();
  for (const questionId of questions) {
    const ranked = answers
      .filter((answer) => answer.questionId === questionId)
      .map((answer) => ({
        answer,
        hash: createHash("sha256").update(`${SPLIT_SEED}:${answer.id}`).digest("hex"),
      }))
      .sort((a, b) => a.answer.professorScore - b.answer.professorScore || a.hash.localeCompare(b.hash));
    // Sample one per score-ordered block of four, separately for each question.
    for (let index = 0; index + 3 < ranked.length; index += 4) {
      const block = ranked.slice(index, index + 4).sort((a, b) => a.hash.localeCompare(b.hash));
      ids.add(block[0].answer.id);
    }
  }
  return ids;
}

export type EvaluationRow = {
  id: string;
  questionId: string;
  professorScore: number;
  aiScore: number | null;
  raw: string;
  latencyMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
  estimatedCostUsd: number | null;
  error?: string;
};

export function restoreCheckpoint(
  saved: unknown,
  expected: Record<string, unknown>,
  selected: StudentAnswer[],
): { rows: EvaluationRow[]; startedAt: string } {
  if (typeof saved !== "object" || saved === null) throw new Error("Invalid checkpoint");
  const record = saved as Record<string, unknown>;
  for (const [key, value] of Object.entries(expected)) {
    if (JSON.stringify(record[key]) !== JSON.stringify(value)) {
      throw new Error(`Cannot resume: ${key} changed. Use a new output file.`);
    }
  }
  if (typeof record.startedAt !== "string" || !Array.isArray(record.rows)) {
    throw new Error("Invalid checkpoint metadata");
  }
  const rows: EvaluationRow[] = [];
  for (const [index, item] of record.rows.entries()) {
    if (typeof item !== "object" || item === null) throw new Error("Invalid checkpoint row");
    const row = item as Record<string, unknown>;
    const answer = selected[index];
    if (!answer || row.id !== answer.id || row.questionId !== answer.questionId ||
      row.professorScore !== answer.professorScore ||
      !(row.aiScore === null || (typeof row.aiScore === "number" &&
        Number.isInteger(row.aiScore) && row.aiScore >= 0 && row.aiScore <= 4)) ||
      typeof row.raw !== "string" || typeof row.latencyMs !== "number" ||
      !Number.isFinite(row.latencyMs) || row.latencyMs < 0 ||
      ![row.inputTokens, row.outputTokens, row.estimatedCostUsd].every(
        (value) => value === null ||
          (typeof value === "number" && Number.isFinite(value) && value >= 0),
      ) || !(row.error === undefined || typeof row.error === "string")) {
      throw new Error(`Invalid checkpoint row at position ${index}`);
    }
    rows.push({
      id: answer.id, questionId: answer.questionId, professorScore: answer.professorScore,
      aiScore: row.aiScore, raw: row.raw, latencyMs: row.latencyMs,
      inputTokens: row.inputTokens as number | null,
      outputTokens: row.outputTokens as number | null,
      estimatedCostUsd: row.estimatedCostUsd as number | null,
      ...(row.error === undefined ? {} : { error: row.error }),
    });
  }
  return { rows, startedAt: record.startedAt };
}

function percentile(values: number[], fraction: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * fraction) - 1];
}

export function summarize(rows: EvaluationRow[]) {
  const valid = rows.filter((row) =>
    row.error === undefined && row.aiScore !== null &&
    Number.isInteger(row.aiScore) && row.aiScore >= 0 && row.aiScore <= 4,
  );
  const differences = valid.map((row) => row.aiScore! - row.professorScore);
  const exact = differences.filter((difference) => difference === 0).length;
  const costs = rows.flatMap((row) => row.estimatedCostUsd === null ? [] : [row.estimatedCostUsd]);
  const failed = rows.filter((row) => row.error !== undefined).length;
  const measuredCostUsd = costs.reduce((sum, cost) => sum + cost, 0);
  return {
    total: rows.length,
    valid: valid.length,
    failed,
    invalid: rows.length - valid.length - failed,
    exact,
    exactAgreement: rows.length === 0 ? null : exact / rows.length,
    meanAbsoluteError: valid.length === 0 ? null :
      differences.reduce((sum, difference) => sum + Math.abs(difference), 0) / valid.length,
    severeErrors: differences.filter((difference) => Math.abs(difference) >= 2).length,
    overgraded: differences.filter((difference) => difference > 0).length,
    undergraded: differences.filter((difference) => difference < 0).length,
    medianLatencyMs: percentile(rows.map((row) => row.latencyMs), 0.5),
    p95LatencyMs: percentile(rows.map((row) => row.latencyMs), 0.95),
    costMeasuredGrades: costs.length,
    measuredCostUsd,
    meanMeasuredCostUsd: costs.length === 0 ? null : measuredCostUsd / costs.length,
  };
}
