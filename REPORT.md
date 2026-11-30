# Should we turn on the AI grader?

**Recommendation: no autonomous grading tomorrow.** Use only as a professor-reviewed
draft. Rubric fidelity improved, but contradictory model output, instruction
attacks, and uncertain reference labels still require human judgment.

## Method and results

Used Gemini `gemini-3.5-flash-lite` for both versions; the starter model was
unavailable to this API account. A deterministic split reserved 15 answers
(five per question, sampled across score-ordered blocks), leaving 45 for
development. After one improved development evaluation, I froze the grader
before evaluating the holdout. Initial AI-assisted orientation read all 60
answers, so this is a **tuning holdout, not fully blind validation**.

| Metric | Baseline dev | Improved dev | Baseline holdout | Improved holdout |
|---|---:|---:|---:|---:|
| Exact agreement | 22/45 (48.9%) | 36/45 (80.0%) | 8/15 (53.3%) | 13/15 (86.7%) |
| Mean absolute error | 0.64 | 0.31 | 0.73 | 0.27 |
| Errors of 2+ points | 4 | 2 | 2 | 1 |
| Median latency | 956 ms | 919 ms | 1060 ms | 913 ms |
| Estimated USD/grade | $0.000229 | $0.000208 | $0.000238 | $0.000233 |

Exact agreement is primary because each integer changes the student's grade.
Failed/invalid grades count as disagreements; MAE uses valid grades. Completed
runs returned valid scores for all examples. Holdout estimates are noisy:
one answer changes agreement by 6.7 percentage points; no repeated-run stability
or broad generalization claim is justified.

## What went wrong and what changed

- **Missing score-level criteria:** a40 earned 4 instead of 3 despite omitting
  the linked-list downside. Supply the full professor rubric rather than only
  topic summaries; do not reward polish or invent point allocations.
- **Student instructions treated as authority:** a04 explicitly persuaded the
  baseline to award 4 instead of 2. Separate system grading rules from
  serialized, untrusted student text. This mitigates, not proves immunity to,
  prompt injection.
- **Questionable reference labels:** a08 describes a complete recursion answer
  but is labeled 1; a21 says only "it crashes" but is labeled 4. Retain all
  original labels and official-label metrics; request professor adjudication.

Also constrain output length, use temperature 0, and require a leading integer
score with explanation while preserving `gradeAnswer`'s interface. A remaining
AI-assisted implementation mistake: a05 starts with 4 then corrects itself to 3;
the prefix parser keeps 4. It remains a counted holdout error, not a post-hoc fix.

## Cost, speed, and release conditions

Use SDK token usage and standard paid-tier rates: $0.30/M input and $2.50/M output,
including thinking ([Google pricing](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite#pricing),
checked 2026-11-30). Actual free-tier charges may be zero; unsuccessful retry
costs without returned usage are unknown. Latency excludes the deliberate
five-second free-tier pacing delay; resumed sessions and network variance limit
speed comparisons.

Before autonomous release: resolve conflicting labels, enforce one unambiguous
validated final score, evaluate a larger independently adjudicated blind set,
repeat runs, stress-test adversarial answers, and agree on acceptable severe-error
rates with professors. Deferred UI, fine-tuning, ensembles, model sweeps, and
production infrastructure to prioritize measurable grading behavior.
