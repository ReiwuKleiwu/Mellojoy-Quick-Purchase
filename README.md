# Mellojoy Quick Purchase

**English** · [日本語](README.ja.md)

A Manifest V3 browser extension for Google Chrome and Microsoft Edge (Chromium) that watches the
official Mellojoy Japan shop for products, verifies them strictly, and takes the selected products
through the cart to checkout.

## Screenshots

| Popup, dark theme | Popup, light theme |
| --- | --- |
| <img src="docs/images/popup-dark-en.png" width="320" alt="Popup in the dark theme: armed, 39:59 until the restock, ready check and three priority products"> | <img src="docs/images/popup-light-en.png" width="320" alt="The same popup in the light theme"> |

**Control room → Schedule:** the daily monitoring window to scale, with the mascot on the restock time.

![Schedule: start 11:55, restock 12:00 and end 12:10, with 5 minutes before and 10 minutes after the restock](docs/images/schedule-en.png)

**Control room → Runs:** what happened on each day.

![Runs: a table of three days with their result, and the events of the selected run](docs/images/runs-en.png)

The screenshots show demo data; the product pictures are placeholders. How to take them again is described at the top of
[`scripts/capture-ui-screenshots.mjs`](scripts/capture-ui-screenshots.mjs).

## Scope
- Shop: https://www.mellojoyjapan.com/
- Browsers: Google Chrome / Microsoft Edge (Chromium), Manifest V3.
- The Japanese official shop is the only source of truth for purchasing, stock and product
  identity. The US site may be used for reference research only (names, series, images), never for
  purchasing, stock checks or confirming Japanese product codes / Variant IDs.

## How it works

- **Daily arming.** Monitoring runs only on days where the user pressed *Arm today* in the popup or
  the Control room. It runs from 11:55 to 12:10 JST by default (the shop restocks daily at 12:00 JST);
  the window (start, restock and end time, JST) can be changed in the Control room under *Schedule*.
  Confirming inside the window starts monitoring immediately.
- **Wake-up alarm.** When a priority product is in stock, checkout opens, a purchase stops or monitoring fails,
  a loud alarm loops on the PC until you press *I'm awake* (Control room → Notifications; on by default).
  A purchase rings immediately: when the shop's product data confirms the stock, before the cart add is sent.
- **Take over.** The badge at the bottom left of the shop page has a *Take over* button during the window, during a
  purchase and while the alarm rings. It stops the alarm and the bot; a checkout or queue already open keeps going.
  The bot buys nothing more until you unlock it in the extension.
- **Detection.** The shop's top page is monitored with a DOM `MutationObserver` and an HTML poll
  about once per second (top page and `/collections/all`; in the first minute after the restock time the shop's product data list twice per second, `/collections/all` every 1.5 seconds and the top page every 5 seconds). Product cards are read from the shop's
  current theme (`a.mj-card`); a card counts as sold out when it carries the `売り切れ` tag.
  Detection data is a hint only.
- **Verification.** For candidates, the public Shopify Product JSON (`/products/<handle>.js`) is
  fetched in parallel; the product page HTML (JSON-LD / `ShopifyAnalytics.meta.product` / embedded
  JSON) is used only if the JSON request fails. Product name, product code, handle and Variant ID
  must match strictly, and the selected Variant itself must be `available`. Products that are out
  of stock, unknown or failed are skipped; independent in-stock candidates continue.
- **Cart.** Verified products are added with one Shopify Cart API request. The cart is then read
  back and every product, Variant ID and quantity is compared before continuing to checkout.
- **Direct buy (optional, off by default).** *Control room → Advanced* has a faster mode that skips the cart add and the
  cart check and opens checkout directly. Product, variant and stock are still checked, but not what ends up in checkout:
  compare products and quantities before you pay. It has not been proven in a real restock yet.
- **Checkout.** Today the automation ends on the official checkout page; the user reviews and
  places the order. Automated order placement and payment are planned as an opt-in feature with a
  spending cap and dry-run mode (see [`AGENTS.md`](AGENTS.md)).
- **Priority slots.** Up to three priority slots are configured per series, each with the variant
  to buy. A slot without a selected variant does not start a purchase. Multiple detected products
  are checked in slot order and added in one batch request.
- **Learned Variant IDs.** A dynamically resolved Variant ID is stored locally only after the
  official cart confirmed Variant ID, name and quantity. It is re-verified against the Product JSON
  every time and is never the sole basis for a purchase.
- **Detection-only mode.** When enabled, Background and content script both block product matching,
  cart and checkout and only record the merged detection results (for testing real restocks).
- **Product information vs. purchase.** Collecting product information is independent of
  purchasing; purchasing always has priority. No images or long descriptions are collected during a
  purchase.

- **Not final:** sold-out variants and short shop errors are re-checked until the window ends. A session from an
  earlier day is cleared when you arm the next run; an unconfirmed cart add always stays locked until you unlock it.

- **On the way to checkout:** the bot waits up to 3 minutes for a slow checkout and up to 45 minutes on a waiting page, wakes you
  after 30 seconds, and never reloads the checkout tab. Leave that tab open.
- **Checkout recordings (Control room → Data):** from the cart add on, the pages and steps up to the payment are recorded on this
  PC for later development. Look through an export before sharing it, and never commit one.
- **Sample checkout (on by default, needs "Allow in Incognito"):** once, during an armed run, the bot puts one available
  non-priority product into the separate cart of a private window and records the way to checkout. It fills in and orders nothing.

## Notifications and status

- **Language.** English or Japanese: *Control room → bottom of the side bar*. The first start picks Japanese in a
  Japanese browser and English in every other one; after that only you change it. Pages, the badge in the shop,
  notifications and Discord messages follow the choice at once. The raw communication log and exports stay English.
- **Discord.** With a webhook configured, the extension posts events to a Discord channel (in the
  chosen language):
  - **In stock** — any product (not only priority slots) that is listed without the sold-out tag is
    checked once against its Product JSON; the alert shows "✓ verified in stock" with the available
    variants, or "⚠ not verified (reason)" if the check failed. Products the JSON reports as
    unavailable are not announced and are re-checked at most every 30 s.
  - Purchase steps (in-stock variant confirmed, added to cart, cart verified, checkout reached,
    queue, safety stops, order completed / failed).
  - **Monitoring alerts** — see the watchdog below.
  Each event type can be switched off in the Control room under *Notifications*.
- **Watchdog.** During the monitoring window the Background checks that the monitoring tab reports
  a poll at least every 7 seconds. If it goes silent, it sends a Discord warning, reloads (or
  reopens) the shop tab, and reports when monitoring has recovered. After three failed restarts it
  sends a final alert.
- **Theme.** System, light or dark: *Control room → bottom of the side bar*.
- **Popup and Control room.** One colour field shows the state of today's run: pink = resting, blue = armed,
  green = watching, yellow = buying, red = needs you. The word next to it always says the same. The popup's ready
  check shows whether products are chosen, a shop tab is open and the alarm is on; a click opens the right place.
  What is missing turns yellow.
- **Status badge.** On every shop page a small badge (bottom left) shows whether the extension is
  connected, armed, monitoring this tab (with the time of the last check) or stalled. The popup
  shows whether the active tab is connected and tells you when the extension must be reloaded.

## Product identity and Variant ID matching
- Products are identified from the Japanese shop's public product data: product code, product name
  and handle must correspond to the registered name, parent series or registered aliases.
  Contradicting codes and ambiguous candidates are excluded.
- If a Variant ID is registered in the catalog or present in the official product URL, the Product
  JSON must contain exactly that ID. Missing or different SKU / variant title / options alone do not
  stop the purchase, but a contradiction with the official product code or another strong
  identifier does.
- Without a registered Variant ID, the variant must be identified uniquely, in this order: child
  product code in the variant title/options, SKU equal to the product code, a unique match of the
  registered full option set, or a Product JSON with exactly one variant. If several rules point to
  different variants, or several candidates remain, the purchase stops.
- A variant is never selected by mere similarity of its title/options. Identity and stock are
  separate checks: the selected variant must be `available === true`, `inventoryVerified === true`,
  and the stock check must be at most 5 seconds old.
- The HTML fallback is used only when the Product JSON request fails. If no Variant ID can be found
  in the HTML, the product does not go to the cart.

## Current status (2026-12-27)

Extension version **v0.1.18**: Manifest V3, product detection and merging, strict Product JSON /
HTML identity and Variant matching, stock checks, cart read-back verification, navigation to
checkout, backup and restore, product image management, performance logs, Discord notifications,
in-stock alerts with Product JSON verification, a monitoring watchdog and an on-page status badge.

### Recent changes (2026-12-27)
- Redesigned popup, Control room and shop page badge, with a light and a dark theme.
- Japanese interface with a language switch.
- Shorter way from the restock to checkout, and the optional direct buy mode. Measured in the local fixture shop only; see the
  [specification](docs/specification.md).
- Wake-up alarm, *Take over*, checkout recordings and the sample checkout.

### Earlier changes and checks (upstream, up to v0.1.18)
- The old single-product DOM purchase path (`START_PURCHASE` / `startPurchase`) was removed; purchases
  always use the strict batch path. Sessions left in `opening-product` by older versions stop safely.
- The unused `activeTab` permission was removed.
- Privileged Background messages (monitoring, purchase cancel, full storage reads, webhook settings)
  are accepted only from the extension's own UI pages (popup and Control room).
- Product URLs are shown only for HTTPS official product pages; image URLs only from HTTPS official
  shop / Shopify CDN hosts.
- Purchase readiness requires Product JSON fetched *after* the in-stock detection; post-detection
  prefetch hand-off, bounded 404 recovery and late re-evaluation of priority candidates were added.
- CI: CodeQL, `npm audit` (high), weekly Dependabot, Playwright 1.66.0; checkout credentials are not
  persisted. Raw diagnostic exports were removed from the repository and its history.
- Real-shop effect of the prefetch reuse, 404 recovery and detection → checkout times (p50/p95/max)
  is not measured yet.

### Verified
- Real use: A032 matched its official Variant ID, was in stock, Cart API returned HTTP 200, the cart
  read-back matched and checkout was reached. This is a checkout-arrival record, not a completed
  order.
- Real use: Z050-1 stopped because the selected variant was sold out; no automatic substitution.
- Virtual catalog checkout: all 102 leaf products with in-stock fixtures; 100 reached
  checkout-ready, 2 stopped on strict identity rules. Zero order submissions or payment requests.
  This does not prove real-shop stock or speed.
- 2026-12-17: the monitor start, in-stock alerts, Product JSON verification and watchdog were
  verified against a local fixture shop in headless Chromium (`npm run test:monitor-start-e2e`).

### Still to verify on a real PC
- Load the current version in regular Google Chrome and capture logs during a real release.
- Real Discord webhook delivery for in-stock alerts and watchdog warnings.
- Collect several same-condition sessions with 1, 2 and 3 products and compare median / max times.

## Backup and moving to a new PC

1. On the old PC make sure no monitoring window or purchase is running.
2. In the Control room under *Data* press *Back up all data* and save the JSON file.
3. Move the JSON file to the new PC (it contains candidates, image URLs, logs and priority slots —
   handle it with care).
4. Load the latest extension on the new PC and choose *Restore backup*.
5. Check counts and contents of candidates, image library, priority slots and learned IDs, re-check
   the products you need, then confirm monitoring manually.

Restoring merges with existing data: records present in the backup are restored from the backup,
records that exist only on the current PC are kept. Monitoring and in-progress purchase state are
not restored. The backup JSON is generated locally and never sent to GitHub or any server.

## Updating the catalog in Git

*Export catalog JSON* and *Export catalog Markdown* in the Control room produce candidates for Git. The
existing codes, names and parent/child relations of the official catalog are kept; codes found only
locally are de-duplicated and appended in code order with `enabledForPurchase: false`. Priority
slots and personal purchase settings are not included. Review the diff before committing — the
extension never pushes to GitHub.

## Installation (development build)

Loading the extension does not need npm. To run tests and reproduce CI locally, use Node.js 24:

```bash
npm ci
npx playwright install chromium
npm run validate
npm run test:batch
npm run test:e2e
npm run test:monitor-start-e2e
```

On Linux CI the headed Chromium E2E runs under `xvfb-run`; newer tests use headless Chromium
(`channel: "chromium"`), which supports extensions without a display.

1. Download or clone this repository.
2. Open the extensions page: Chrome `chrome://extensions`, Edge `edge://extensions`.
3. Turn on *Developer mode*.
4. Choose *Load unpacked* and select the `extension` folder.
5. Configure the priority slots and press *Arm today* on the day you want to monitor.

After pulling a new version, reload the extension on the extensions page **and** reload any open
shop tab — content scripts only update after the extension itself is reloaded.

Edge (Chromium) is supported; CI runs the browser E2E on Chromium, and Microsoft Edge has not been
tested separately on real hardware.

## Tests
See the [test plan](docs/test-plan.md). To test merged detection during a real restock, turn on
*Detection-only mode* before confirming monitoring. For real purchases turn it off; only products in
the priority slots are purchased. Test rules are in [`AGENTS.md`](AGENTS.md): purchase-flow tests
use mocks and fixtures and never touch the real cart, checkout, order or payment.

## Safety rules for the extension
- Product identity is matched strictly; ambiguity or mismatch stops the purchase.
- Checkout (and, once implemented, payment) continues only after the cart read-back matches. The only
  exception is the direct buy mode, which you have to switch on yourself.
- Payment automation, when implemented, is opt-in, off by default, with a spending cap and a dry-run
  mode.
- The bot does not bypass CAPTCHAs, the waiting queue, purchase limits or bot protection.
- Polling rates are chosen by measurement; on HTTP 429 the bot backs off and honours `Retry-After`.
- On an unclear batch cart response the request is not resent; the official cart is read again and
  verified instead.
- Adding to the cart does not mean the product is secured or purchased. Completion time depends on
  the shop's servers, stock locks, payment and queue and is not guaranteed.

## Documentation
- [AI agent rules](AGENTS.md) and [collaboration & safety protocol](docs/ai-collaboration-protocol.md)
- [Product catalog notes](docs/product-catalog.md)
- [Specification](docs/specification.md)
- [Test plan](docs/test-plan.md)
- [HTML / Ajax performance measurement](docs/performance-measurement.md)
- [Same-session checkout KPI](docs/same-session-checkout-kpi.md)
- [Documentation index](docs/README.md)

Most documents under `docs/` are still in Japanese and are being translated to English.
`docs/ai-handoff.md` and `docs/ai-progress-log.md` are historical records of the former Codex /
ChatGPT process.
