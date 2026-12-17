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
