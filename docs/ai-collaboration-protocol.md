# AI collaboration and safety protocol

Last updated: 2026-12-17

This document explains the rules in [`AGENTS.md`](../AGENTS.md) in more detail. `AGENTS.md` is the
short, binding version; if the two ever disagree, `AGENTS.md` and the user's explicit instructions win.

> **History.** Until 2026-12-17 the project used a two-agent process (Codex implemented, ChatGPT
> audited and chose the next task, with mandatory updates to `docs/ai-handoff.md` and
> `docs/ai-progress-log.md`). That process has been retired. The two files are kept as a historical
> record and are no longer required reading or required updates.

## 1. Roles

- **User:** decides priorities, approves merges, data deletion, safety-relevant behaviour changes
  and anything involving real money.
- **AI agent:** investigates, designs, implements and tests the requested work, reports honestly,
  and asks before destructive, irreversible or outward-facing actions.

## 2. Working on the code

1. Understand the task; ask only when a decision genuinely belongs to the user.
2. Read the relevant code, specification and tests before changing anything.
3. Make the change on the current feature branch. Related tasks may share one large branch.
4. Run the tests that cover the change (see §5) and add tests for new behaviour.
5. Report using the categories in §4.

Commits, pushes and pull requests happen only when the user asks for them.

## 3. Extension safety boundaries

### Product identity and cart
- Product code, product name, handle and Variant ID must match the shop's public product data
  (`/products/<handle>.js`, with the product page HTML only as a fallback). Similarity alone never
  counts as a match. Ambiguity or contradiction stops the purchase for that product.
- A Variant counts as purchasable only when its own `available` is `true` and the stock check is
  fresh.
- After adding to the cart, the cart is read back. Checkout or payment continues only when every
  product, Variant ID and quantity matches the expected selection.

### Payment automation
Automating order placement and payment is allowed as a feature. It must have:
- its own switch, **off by default**, that the user enables deliberately;
- a **spending cap** (per order and per day) that is checked before submitting;
- a **dry-run mode** that runs the full flow up to the final submit without submitting;
- a **record** of every submitted order (time, products, Variant IDs, quantities, total);
- no submission when any earlier check (identity, stock, cart verification) failed.

### The shop's protections
- Do not bypass CAPTCHAs, the shop's waiting queue, per-customer purchase limits or bot protection
  (such as Cloudflare challenges). If one of these appears, the bot waits or stops and notifies the
  user.
- There is no fixed request-rate rule. Polling rates are chosen by measurement and documented.
  When the shop answers HTTP 429, the bot backs off and honours `Retry-After`. Continuing to send
  requests into a 429 risks a block during the release minute, which would also break purchases.

Measured on 2026-12-17 (read-only): from a real browser with the shop's cookies,
`/products/<handle>.js` answered 30 requests at up to 2 requests/second with HTTP 200 (~90 ms).
The same endpoint requested outside a browser (Node.js) was answered with HTTP 429 immediately,
so Cloudflare blocks non-browser clients rather than limiting a request rate.

## 4. Reporting and evidence

Keep these categories apart:

| Category | Meaning |
|---|---|
| Done | The action was actually performed. |
| Verified | Supported by a test, CI run, browser check or direct source inspection — say which. |
| Not verified | Not run, no environment, or not independently confirmed. |
| Failed | Ran and failed — include the error or failing assertion. |
| Blocked | Could not proceed (permissions, environment, dependency). |
| Hypothesis | A possible explanation only; never presented as fact. |

Include where available: branch, commit SHA, PR link, test commands, exact runtime versions
(Node.js, Playwright, browser), CI run/job results. A skipped job is not a pass. A test that was not
run is not a pass. If logs are unavailable, record the cause as unknown.

## 5. Tests

- Purchase-flow tests use mocks and fixtures. They never send requests to the real shop's cart,
  checkout, order or payment endpoints and never place a real order.
- Browser tests run with Playwright's Chromium (`channel: "chromium"` supports MV3 extensions in
  headless mode). Pages opened by the extension itself (`chrome.tabs.create`) are not intercepted
  by Playwright routes, so tests should reload existing pages instead of relying on new tabs.
- Read-only requests to the real shop are acceptable when the user asks for a measurement; keep
  them few and stop at the first error.

## 6. Data protection

- Preserve the catalog (`extension/catalog.json`, `products/`), product images, local user data,
  backups and `review-upload/` artifacts unless the task explicitly allows changing them.
- Never commit secrets: Discord webhook URLs, cookies, exported backups with personal data.
- No force-push, history rewrite, merge or branch deletion without explicit approval.
