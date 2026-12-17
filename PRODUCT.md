# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
- **Primary:** the owner, a collector buying limited Mellojoy blind-box products from the Japanese
  official shop. Restocks happen daily at 12:00 JST (04:00 in Germany in winter).
- **Also:** a few friends who use the same extension. They are less technical and must be able to
  set it up and understand what it is doing without explanation from the owner.
- **Usage scene (both, about equally often):**
  - *Unattended:* set up priority products and arm the day's run in the daytime, sleep through
    the 03:55–04:10 window, rely on Discord for live alerts, and review in the morning what was
    detected, bought or went wrong.
  - *Live:* sit at the PC during the window and follow detection, stock checks, cart and checkout
    in real time.

## Product Purpose
A Chrome/Edge (Manifest V3) extension that monitors the Mellojoy Japan shop during the daily
release window, detects products, verifies them strictly against the shop's public product data,
and takes the user's chosen products into the cart and to checkout as fast as possible.
Success means: the right variant is in the cart and at checkout seconds after the restock, nothing
wrong is ever bought, and the user always knows what the bot did and why.

## Positioning
A personal, unofficial helper tool, not a Mellojoy product. Its distinguishing mechanism is speed
combined with strictness: it acts within seconds of a restock, but only on products whose code,
name, handle and Variant ID match exactly, and it reports every step honestly.

## Operating Context
- Daily ritual: choose up to three priority slots (a series plus the variant to buy) → press
  "Confirm today's bot run" (required every day) → keep a tab on the shop's top page open → the
  monitor runs 11:55–12:10 JST → review results.
- Surfaces: the toolbar popup (Chrome limits popups to 800×600 px; the current popup is 360 px wide
  and about 5,600 px tall), an on-page status badge on every shop page, Discord notifications, and
  Chrome system notifications.
- Data the UI manages: product catalog (114 records, series with child variants, images),
  priority slots, newly discovered products, Discord settings, purchase progress per product,
  real-time communication log, performance logs/CSV, Product JSON snapshots and audit, backup and
  restore, detection-only test mode, learned Variant IDs.
- Product names are Japanese (shop data); all UI text is English.

## Capabilities and Constraints
- Plain HTML/CSS/JavaScript, no framework or build step; the extension is loaded unpacked.
- Automation currently ends on the shop's checkout page. Automated payment is planned as an opt-in
  feature: own switch (off by default), spending cap, dry-run mode, record of submitted orders.
- Hard rules: strict identity matching, verified cart before checkout/payment, no bypassing of
  CAPTCHA, queue, purchase limits or bot protection, back off on HTTP 429.
- Must work while the user is away: the watchdog restarts a stalled monitor and alerts on Discord.
- **Open decision:** the tool's own name. The user wants a neutral identity of its own; whether
  the name "Mellojoy Quick Purchase" stays or a new name is chosen is undecided.

## Brand Commitments
- Own, neutral identity, clearly recognisable as an unofficial helper tool. Mellojoy appears only
  as the name of the shop in text. No Mellojoy logo, no imitation of Mellojoy's visual design, no
  "official store" wording.
- Voice: plain, precise English; states facts and next actions; never overstates (e.g. "added to
  cart" is not "purchased").

## Evidence on Hand
- Real logs and exports from use: communication log, performance CSV/JSON exports, Discord messages.
- Shop product images are the shop's assets (used for thumbnails only).
- No testimonials, user counts or benchmarks exist; do not invent any.

## Product Principles
1. **Never buy the wrong thing.** Strictness beats speed when they conflict; every stop is explained.
2. **Always show what the bot is doing.** State, last check, and the reason for any stop are
   visible at a glance, live and afterwards.
3. **Ready in one glance, set up in one sitting.** Arming today's run and checking the slots must be
   obvious, also for friends who did not build it.
4. **Unattended by default.** The tool must be trustworthy while nobody watches: alerts, watchdog,
   and a clear morning summary.
5. **Advanced tools stay available but out of the way.** Logs, JSON audit, backups and test modes
   exist for diagnosis, not for daily use.
