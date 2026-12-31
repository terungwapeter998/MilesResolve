# Forensic repository assessment

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

Method: files read in the worktree `.claude/worktrees/agent-a3bbb69c57ee42ae5`. No command that runs project code.

## Baseline
- Branch of the main checkout at the start: `agent-small`; latest commit shown: c3b6ce3.
- The worktree already held uncommitted changes (ai-admin, console, worker and others) from concurrent work. They were left alone.
- TypeScript run directly by Node 24; PostgreSQL 16 with forced row security; dependencies `pg`, `pdfjs-dist`.

## Evaluation that already existed
- `modules/ai-runtime/application/evaluate.ts`: one model over one dataset, field accuracy, per-label precision, recall and F1,
  attacks held, latency, cost, pass thresholds.
- `modules/ai-runtime/config/*.dataset.json`: interpret, reply_draft, triage, cited_reply, agent_plan, agent_compose.
- `ai.evaluation`, `ai.evaluation_spend`; route publication requires a passed evaluation.

## Gaps it left
No versioned dataset registry, ground-truth provenance, annotation, adjudication, per-case evidence, resumable runs, intervals,
baselines, regression comparison, severity-aware gate or tenant isolation of evaluation data.

## Boundary
The new module measures and recommends. It does not change `ai.evaluation`, routes, prompts or any business record, and the
existing publication gate is untouched.
