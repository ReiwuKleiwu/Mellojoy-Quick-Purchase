# Public Git history cleanup runbook

## Authorization and scope

The repository owner authorized removal of unnecessary private information and raw diagnostic exports, including Git history. The cleanup scope is the entire `review-upload/` directory across every advertised branch and tag. The current sanitized policy README is recreated as a new commit on `main` after rewriting.

## Execution

The one-time workflow `.github/workflows/purge-public-diagnostic-history.yml` runs only when a commit is pushed to `security/history-purge-trigger`. It:

1. Mirrors all advertised repository branches and tags.
2. Runs `git-filter-repo --path review-upload/ --invert-paths`.
3. Force-updates all branches and tags.
4. Recreates a minimal policy README on main.
5. Clones the rewritten refs again and verifies that no raw `review-upload/` paths remain in reachable history.

The workflow does not access the Mellojoy store, Product JSON, Cart, Checkout, orders, or payments.

## Expected side effects

- All commit hashes on rewritten branches and tags change. Signed commit/tag verification may no longer be valid.
- Existing clones must be freshly cloned or carefully reset to the rewritten refs; do not merge old history back.
- Open PRs may have changed base/head commit IDs and must be re-fetched and revalidated. PR refs maintained internally by GitHub may retain cached objects.
- Forks, caches, and downloaded ZIPs/artifacts are outside the repository's advertised refs and cannot be purged by this workflow.
- GitHub Support may be required to purge cached views and internal pull-request refs after the rewrite.
- Any exposed URL/token that is still live must be invalidated at its originating service. This workflow does not contact or mutate the live store.

## Completion criteria

- Workflow run succeeds.
- Re-fetch branch and tag refs and confirm the new history.
- Verify no raw backup, performance JSON/CSV, Product JSON snapshot, or catalog audit export path remains reachable.
- Re-fetch all open PRs and rerun CI on their rewritten heads.
- Request GitHub Support cleanup for cached views/internal PR refs where needed.
- Remove the one-time trigger branch and workflow in a follow-up maintenance PR once the purge is verified.


## Final execution record — 2026-12-17

- PR #372 removed 34 raw diagnostic exports from the current public tree; only `review-upload/README.md` remains.
- PR #373 fixed the post-filter remote URL handling. PR #374 fixed the mirror-clone push scope by removing internal `refs/replace/*` and explicitly pushing only `refs/heads/*` plus tags.
- History rewrite workflow run #50001596203 successfully force-updated all advertised branch and tag refs after removing the complete `review-upload/` path from all reachable commits.
- The first broad verification used `git log --all` and reported paths from GitHub-internal pull-request refs. This did not mean branch/tag rewrite failed. The corrected read-only verification run #50002219353 used `git log --branches --tags` and passed.
- Verified result: 393 branches, 0 tags, 4,293 reachable commits; no raw `review-upload/` paths remain in advertised branch/tag history. Current main tree retains only `review-upload/README.md`.
- GitHub-internal `refs/pull/*` may still retain historical objects and cached PR diffs. These refs are not owner-pushable. Contact GitHub Support and request cached-view / pull-request-reference cleanup for the repository.
- Forks, clones, caches, and downloaded artifacts may retain copies. Existing clones must not push old history back; collaborators should freshly clone or carefully reset to rewritten refs.
- No raw export was copied to an external private store. Any still-needed original must be retained by the owner in a private location outside this public repository.
- Exposed Checkout URL validity/revocation was not verified. If any URL is still live, invalidate it at its originating service. No live store request was made.
- One-time purge and verification workflows are being removed from main after successful verification; their trigger branches are being made inert.


## Post-cleanup closeout — 2026-12-17

- PR #376 merged. The one-time purge and verification workflows were removed from main after use.
- The two trigger branches were made inert by deleting their workflow and marker files. They remain as ordinary refs; no one-time workflow is active on them.
- Final main before this docs-only PR: `39b685b9813eaf6acf104bbd42a5411f3d26391f`. Main tree retains only `review-upload/README.md`.
- Main CI after the closeout merge: Validate / Chromium E2E / Package Extension, Windows Chrome E2E, and CodeQL all passed.
- PR #357 was refreshed to current main and remains Draft / not mergeable pending official Z085 child Variant evidence.
- Main branch protection is still disabled; owner action remains.
- GitHub Support eligibility is not guaranteed. GitHub states it assists only where the data is sensitive and the risk cannot be mitigated by revoking/rotating affected credentials. Invalidate any still-live Checkout URL first. A support request should include repository owner/name, affected PR count, and first changed commit IDs from git-filter-repo output; those two exact support-ticket details were not captured by the automated workflow and must not be guessed.
- Official guidance: https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository
