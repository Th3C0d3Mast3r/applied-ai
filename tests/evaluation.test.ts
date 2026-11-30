import { describe, expect, it } from "vitest";
import { loadAnswers } from "../src/data";
import { holdoutIds, restoreCheckpoint, summarize, type EvaluationRow } from "../src/evaluation";

function row(aiScore: number | null, professorScore: number, error?: string): EvaluationRow {
  return {
    id: "sample", questionId: "q1", professorScore, aiScore, raw: "",
    latencyMs: 100, inputTokens: null, outputTokens: null, estimatedCostUsd: null,
    ...(error === undefined ? {} : { error }),
  };
}

describe("evaluation", () => {
  it("restores recorded grades but rejects configuration changes and out-of-order rows", () => {
    const answer = { id: "sample", questionId: "q1", professorScore: 4, answer: "example" };
    const saved = { model: "same-model", startedAt: "2026-11-30", rows: [row(4, 4)] };
    expect(restoreCheckpoint(saved, { model: "same-model" }, [answer])).toEqual({
      rows: saved.rows, startedAt: saved.startedAt,
    });
    expect(() => restoreCheckpoint(saved, { model: "different-model" }, [answer])).toThrow("model changed");
    expect(() => restoreCheckpoint(saved, {}, [{ ...answer, id: "other" }])).toThrow("Invalid checkpoint row");
    expect(() => restoreCheckpoint({ ...saved, rows: [row(5, 4)] }, {}, [answer])).toThrow("Invalid checkpoint row");
  });

  it("counts failed and invalid grades against agreement without inventing costs", () => {
    const summary = summarize([row(4, 4), row(1, 4), row(null, 2), row(null, 2, "API failed"), row(5, 4)]);
    expect(summary).toMatchObject({
      total: 5, valid: 2, exact: 1, exactAgreement: 0.2, meanAbsoluteError: 1.5,
      severeErrors: 1, undergraded: 1, overgraded: 0, invalid: 2, failed: 1,
      meanMeasuredCostUsd: null, costMeasuredGrades: 0,
    });
  });

  it("computes nearest-rank latency percentiles and measured mean cost", () => {
    const rows = [row(3, 2), row(2, 2), row(1, 2)];
    rows[0].latencyMs = 300;
    rows[1].latencyMs = 200;
    rows[0].estimatedCostUsd = 0.001;
    rows[1].estimatedCostUsd = 0.003;
    expect(summarize(rows)).toMatchObject({
      medianLatencyMs: 200, p95LatencyMs: 300, costMeasuredGrades: 2,
      measuredCostUsd: 0.004, meanMeasuredCostUsd: 0.002, overgraded: 1, undergraded: 1,
    });
  });

  it("reports undefined metrics as null for an empty evaluation", () => {
    expect(summarize([])).toMatchObject({
      total: 0, exactAgreement: null, meanAbsoluteError: null,
      medianLatencyMs: null, p95LatencyMs: null, meanMeasuredCostUsd: null,
    });
  });

  it("reserves five per question, independent of input order, leaving 45 for development", () => {
    const answers = loadAnswers();
    const ids = holdoutIds(answers);
    expect([...ids].sort()).toEqual([...holdoutIds([...answers].reverse())].sort());
    expect(ids.size).toBe(15);
    expect(answers.filter((answer) => !ids.has(answer.id))).toHaveLength(45);
    for (const questionId of ["q1", "q2", "q3"]) {
      expect(answers.filter((answer) => answer.questionId === questionId && ids.has(answer.id))).toHaveLength(5);
    }
  });
});
