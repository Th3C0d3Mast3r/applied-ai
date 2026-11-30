# Should we turn on the AI grader?

Professors using Scholera want AI to grade short answers. We have a basic grader. It works, sort of.

Your job is to find out how good it really is, make it better, and tell us whether a professor should turn it on.

There's no single right answer. We care more about how you figure things out than about your final number.

## What's in here

- `data/questions.json`: three questions from an intro data structures course
- `data/rubric.md`: the rubric the professor used. Each answer is scored 0 to 4
- `data/answers.jsonl`: 60 student answers, each with the professor's score
- `src/grader.ts`: the grader we have today
- `src/eval.ts`: grades every answer once and saves the results. That's all it does
- `tests/`: one small test, so you can see how testing works here

## Setup

**Start by making your own copy:** click **Use this template** at the top of this page, then clone your copy. Don't fork this repo, and don't push to it.

You need Node 20 or newer and a Gemini API key. Get one for free from Google AI Studio: https://aistudio.google.com/apikey

```bash
npm install
cp .env.example .env    # then add your key and pick a model
npm test                # runs without a key
npm run grade -- q1 "a hash function turns the key into an index"
npm run eval            # grades all 60; displays development metrics only
```

**Use the Gemini API.** Any Gemini model is fine, and it's almost free. Set the one you want in `.env`.

### Measured evaluation

The current pricing estimate is verified for `MODEL=google:gemini-3.5-flash-lite`;
the evaluator rejects other models until its pricing is updated. The older
starter model may not be available to new API users.

```powershell
npm test
npm run typecheck
npm run eval -- --label baseline --split all --output '..\assets\results\baseline.json'
```

Run from the project directory. Output paths are configurable; omit `--output`
to save under `results/`. Existing evidence is never overwritten. Each grade is
checkpointed, and an API error stops the run with a nonzero exit code while
preserving partial results. A failed or partial run is not a complete benchmark.
If an interrupted run has no active process, repeat its command with `--resume`.
This validates the configuration, data, and grader/model source snapshots,
backs up the previous evidence, and skips already recorded grades (including
recorded failures; it does not silently retry them). Never resume concurrently
with another evaluator writing the same file.
The evaluator waits five seconds before each request to stay below the free-tier
15 requests/minute limit; this scheduling delay is excluded from grade latency.
After a rate-limit error, wait at least the provider's requested cooldown before
resuming. Add `--retry-failed` alongside `--resume` to retry the last recorded
failure instead of retaining it. Its original evidence is kept in the backup;
earlier failed attempts with unavailable usage are not included in token costs.

The deterministic split reserves 15 answers (five per question, sampled across
score-ordered blocks) and leaves 45 for development. `--split dev` or
`--split holdout` limits a run to that subset. Only development summaries are
displayed, even for an all-answer run; do not inspect holdout rows until the
improved grader is frozen. Initial orientation included reading all answers,
so this is a tuning holdout, not a fully blind dataset.

Evidence includes source snapshots, data/dependency hashes, selected IDs, raw
replies, scores, latency, and SDK token usage. Exact agreement counts failed or
invalid grades as disagreements; mean absolute error uses valid grades only.
Costs are standard paid-tier estimates using published input/output rates,
including thinking output tokens. Missing usage is not estimated, and retry
costs without returned usage are not known. Actual free-tier charges may be zero.

## What to do

### Grader changes

The grader now uses the full supplied rubric when the question text matches a
rubric heading; other questions use their supplied summary with general score
anchors. Student answers are serialized as untrusted user content, separate
from system grading instructions. This reduces instruction-following risk but
does not prove immunity to prompt injection. Scores must have the requested
leading integer format; malformed responses return `null` with a warning and
the original reply. The public `gradeAnswer` signature and return shape remain
unchanged. Generation uses temperature 0 and a 256-token output cap; generation
can still vary.

1. **Measure the current grader.** How often does it agree with the professor? Decide what "agree" should mean here and tell us why.
2. **Find where it goes wrong.** Look at the actual answers it gets wrong. Group the problems into types, and tell us what causes each one.
3. **Make it better.** Change whatever you think is worth changing. Show the numbers before and after.
4. **Track cost and speed.** What does one grade cost, and how long does it take?
5. **Make the call.** Would you let a professor turn this on tomorrow? If not, what would need to be true first? What did you decide not to build?

Use Claude Code, Cursor, or any other AI tool you like. We expect you to. Just check what it writes.

## Rules

- **Plan for about 5 hours of real work.** You have 4 days, so you don't need to do it all in one sitting. If you run out of time, tell us what you'd do next.
- **Keep `gradeAnswer` in `src/grader.ts` with the same name, inputs, and output.** We'll run your grader on student answers you haven't seen. If it only works well on these 60, we'll see it.
- **Don't edit the data files.** If you think something in the data is wrong, say so in your report instead.

## What to send us

Email all of these to **patelharshil@scholera-inc.com** in one email, with the subject `Applied AI take-home: <your name>`:

1. **A link to your repo.** Make it public, and keep your commit history; we read it.
2. **A short `REPORT.md`** in the repo, one page at most. Your numbers, what went wrong, what you changed, and your call. Bullet points are fine.
3. **A demo video**, described below.

## The demo video

**5 minutes at most.** Record your screen and talk over it. No slides, no face needed, no editing. One take is fine.

We watch this first. If it's good, we open your code.

Cover these, in this order:

1. **Where it started (30 sec).** How often did the original grader agree with the professor? What did one grade cost, and how long did it take?
2. **What went wrong (90 sec).** The 3 biggest problems you found. For each one, show a real answer from the data.
3. **What you changed (60 sec).** What you changed, and the new numbers on answers you didn't tune on.
4. **Grade one live (45 sec).** Make up a new student answer on the spot, type it in, and run your grader on it.
5. **One thing your AI tool got wrong (45 sec).** Show the commit or the code. How did you notice?
6. **Your call (30 sec).** Would you let a professor turn this on tomorrow? Yes or no, and why.

Upload it anywhere we can watch without signing in, like Loom, unlisted YouTube, or Google Drive with link sharing on, and put the link in your email to patelharshil@scholera-inc.com.

## Questions

If something here is unclear, make a reasonable choice, write it down in your report, and keep going.
