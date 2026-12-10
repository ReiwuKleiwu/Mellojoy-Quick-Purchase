# AI collaboration rules

This repository uses shared handoff files so Codex and ChatGPT work from the same verified project state.

## Required reading before work
1. Read `docs/ai-collaboration-protocol.md` for the role split, review cycle, audit scope, and task-selection rules.
2. Read `docs/ai-handoff.md` for the current state and next-task proposals. Only start a task explicitly assigned by the user after ChatGPT's independent review.
3. Read the latest entries in `docs/ai-progress-log.md` for recent decisions and evidence.
4. Read the relevant sections of `docs/improvement-roadmap.md`, specifications, and tests before changing implementation.
5. Check the live GitHub state (main SHA, open PRs, checks) when the task depends on it. Handoff notes are not a substitute for checking current CI or source.

## Required updates after work
Update `docs/ai-handoff.md` whenever the current task, blockers, verified state, or next step changes.
Append one consolidated dated entry to `docs/ai-progress-log.md` when a task is completed or handed back. Group the task's investigations, tests, and PR actions in that entry; preserve all earlier entries.
Follow the ownership, evidence, and task-selection rules in `docs/ai-collaboration-protocol.md`.

Every report must distinguish:
- **実施済み**: action actually completed.
- **検証済み**: result supported by a test, CI run, or direct source inspection.
- **未検証**: not tested or not independently confirmed.
- **失敗 / ブロック**: failed, blocked, or unavailable.
- **推測**: hypothesis only; never present as fact.

Record exact commit SHA, PR number/link, test command, runtime version, and CI run/job when available. A skipped job is not a pass. A test not executed is not a pass. If logs are unavailable, record the cause as unknown.

## Safety and repository workflow
- Work on a dedicated branch based on the latest appropriate base; do not write directly to `main`.
- Open a PR for review. Keep it draft unless the user explicitly asks otherwise.
- Never merge, force-push, rewrite history, or delete/overwrite user data without explicit approval.
- Preserve catalog entries, product images, local data, and tracked review-upload artifacts unless the task explicitly authorizes a change.
- Never relax strict product/Variant ID matching or continue after ambiguity/mismatch.
- Purchase automation may proceed only as far as checkout-page navigation. Do not finalize orders, submit payment, or perform real purchases.
- Use mocks/fixtures for purchase-flow tests. Do not send requests to the real shop cart, checkout, order, or payment endpoints during tests.
- Keep changes small and scoped. Do not combine unrelated refactors.
- Before modifying an existing file, inspect its current content and preserve unrelated changes.

## Handoff ownership
- Codex: update the handoff and append a progress entry before declaring a task complete or handing work back. Record next-task ideas as proposals, not approved work.
- ChatGPT: independently inspect shared records, current GitHub state, changed files, and impacted related files before reviewing or selecting the next task. Do not adopt Codex's proposed next task without evaluating roadmap priority, dependencies, risks, and user goals.
- ChatGPT: when repository write access is used, update the shared files in the same PR. If unable to update them, explicitly say so and provide the exact proposed update.
- User decisions and approval gates take precedence over either agent's suggestions.

## Completion checklist
Before handing back work, state:
1. Work summary and impact scope, including important areas not changed.
2. Branch, commit SHA, PR link, and current Draft/Open/Merged state.
3. Changed files.
4. Tests actually run, exact runtime version, and results; list unrun tests separately.
5. CI status by job with run/job references; distinguish success, failure, skipped, and not run.
6. Unresolved issues, unknowns, and user decisions needed.
7. Next work candidates as proposals tied to roadmap priority and dependencies.
8. Codex self-assessment separately from ChatGPT's independent audit (which remains pending until ChatGPT performs it).
