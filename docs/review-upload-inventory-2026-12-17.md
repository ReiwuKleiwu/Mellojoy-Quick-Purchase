# review-upload data minimization — 2026-12-17

## Current public-tree state

- `review-upload/` retains only this README and no raw diagnostic exports.
- 34 raw files were removed in PR #372: seven dated full backups, eight performance JSON exports, ten performance CSV exports, two Product JSON catalog-audit exports, and seven Product JSON snapshot exports.
- A duplicate pair of performance CSV exports was also removed as part of the raw-export removal.
- The prior public inventory counted 35 tracked files / 52,570,311 bytes. That is the pre-cleanup historical inventory, not the current tree.

## Historical exposure finding

A limited scan of the pre-cleanup public files found two Checkout URL values in the 2026-12-10 full backup. The values are intentionally not reproduced. Their validity and revocation status were not verified. Treat them as exposed and invalidate them at the originating service if still live.

The prior scan did not detect Discord Webhook URLs, Bearer token patterns, or email-shaped strings in the scanned files. This was a limited pattern scan, not comprehensive secret detection and not a substitute for GitHub Secret Scanning.

## Important limitations

- Removing files from the current tree does **not** remove their blobs from prior Git commits.
- Forks, clones, caches, and previously downloaded artifacts may retain copies.
- Full historical removal requires a coordinated Git history rewrite and force update. This can affect existing clones, branches, and pull requests and is tracked separately.
- No raw export was copied to another storage service during this cleanup. If an original is still required, keep it only in an owner-controlled private location outside this public repository.

## Future diagnostic data policy

1. Do not commit full backups, browser/session exports, raw Product JSON snapshots, or full performance logs to this public repository.
2. Keep any necessary originals in private, access-controlled storage outside the repository.
3. Commit only minimal redacted reproductions or aggregate metrics that are needed to maintain or test the extension.
4. Exclude Checkout/Cart URLs, cookies, authorization headers, tokens, account/customer identifiers, session identifiers, and unrelated browser state.
5. Prefer synthetic fixtures for automated tests; tests must not depend on private raw exports being present in the repository.
6. Set `PRIVATE_REVIEW_UPLOAD_DIR` when running historical analysis scripts against an owner-controlled private copy.


## Final Git history verification — 2026-12-17

- Current public tree: only `review-upload/README.md`.
- Raw-export deletion PR #372 merged; Git history purge completed through the dedicated workflow.
- Read-only branch/tag verification run #50002219353 passed: 393 branches, 0 tags, 4,293 reachable commits; no raw `review-upload/` paths were found in advertised branch/tag history.
- The earlier broad `--all` check found historical paths in GitHub-internal PR refs. Those refs are outside owner-pushable branch/tag namespaces and require GitHub Support cleanup; do not claim complete internal-cache purge.
- Existing forks, clones, caches, and downloaded artifacts are outside the scope of repository ref rewriting.


## One-time workflow retirement — 2026-12-17

- PR #376 removed the one-time purge and verification workflows from main after successful use.
- Trigger branches were made inert by deleting their workflow and marker files.
- Current tree remains README-only. Branch/tag history verification passed; internal PR refs/cached views remain a separate Support eligibility question.
- GitHub Support may not assist if the data is non-sensitive or can be made safe by revocation/rotation. Invalidate any still-live Checkout URL before requesting further cleanup.
