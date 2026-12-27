# Working rules for AI agents

These rules apply to any AI agent (Claude Code, Codex, ChatGPT, …) working in this repository.
The user is the final decision maker; their explicit instructions take precedence over this file.
Details and rationale: [`docs/ai-collaboration-protocol.md`](docs/ai-collaboration-protocol.md).

## Language
- Everything in the project is written in English: code comments, UI text, notifications
  (Discord, browser), logs, documentation and test expectations.
- The interface is also available in Japanese. English stays the source: write the English text in the
  code and add its translation to `extension/i18n-ja.js`, the only file with Japanese interface text.
- `README.ja.md` is the Japanese translation of `README.md`. Change both together.
- Legacy Japanese text is translated when it is touched. Shop data (product names, page text
  matched by detection rules such as `売り切れ`) stays as the shop publishes it.

## Before changing code
- Read the relevant code, specification (`docs/specification.md`) and tests first.
- Inspect a file's current content before modifying it and preserve unrelated changes,
  including uncommitted work in progress.
- Keep changes focused on the task. Larger refactors are fine when the user asks for them.

## Branches, commits and pull requests
- Work on the current feature branch. Several related tasks may share one large branch.
- Never write directly to `main`.
- Commit, push or open a pull request only when the user asks.
- Never merge, force-push, rewrite history or delete branches without explicit approval.

## Extension behaviour: hard rules
- **Strict identity matching.** Product code, name, handle and Variant ID must match the
  shop's public product data. Never relax strict matching; stop on ambiguity or mismatch.
- **Verified cart only.** Continue to checkout or payment only after the cart has been read
  back and every product, Variant ID and quantity matches the expected selection.
- **Payment automation is opt-in.** Automated order placement / payment may be implemented,
  but only behind its own switch that is off by default, with a spending cap, a dry-run mode,
  and a clear record of what was submitted.
- **Respect the shop's protections.** Do not bypass CAPTCHAs, the waiting queue, per-customer
  purchase limits or bot protection (e.g. Cloudflare challenges).
- **Back off on rate limiting.** There is no fixed request-rate rule; choose polling rates by
  measurement. When the shop answers HTTP 429, back off and honour `Retry-After`.

## Data protection
- Preserve the catalog (`extension/catalog.json`, `products/`), product images, local user
  data and `review-upload/` artifacts unless the task explicitly allows changing them.
- Never commit secrets (Discord webhook URLs, cookies, backups with personal data).

## Tests
- Purchase-flow tests use mocks and fixtures only. Tests must never send requests to the real
  shop's cart, checkout, order or payment endpoints, and must never place a real order.
- Read-only requests to the real shop (e.g. measuring a public endpoint) are acceptable when the
  user asks for them; keep them few and stop at the first error.

## Reporting
State clearly, for every piece of work:
- what was done, and which files changed;
- what was verified, and how (test command, runtime version, CI run, browser check);
- what was not tested or could not be verified;
- what failed, with the error;
- what is only a hypothesis.

A skipped job is not a pass. A test that was not run is not a pass.
