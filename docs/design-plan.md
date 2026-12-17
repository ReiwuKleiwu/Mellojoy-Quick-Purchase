# Design plan: "Departure Board"

Status: confirmed by the user on 2026-12-17 (planning only, not built yet).
Product context: [`PRODUCT.md`](../PRODUCT.md). Chosen sketch:
`.impeccable/mocks/decision/model-pick.html` (popup, 400 × 600, dark theme).

## 1. Job and audience
- Mode: **Operate** (a working tool, not a marketing surface).
- Two usage scenes, about equally often:
  - *Unattended:* set up and arm the run in the daytime, sleep through 03:55–04:10 CET,
    review in the morning what happened.
  - *Live:* sit at the PC during the release window and follow every step.
- Users: the owner and a few less technical friends.

## 2. What must be clear at a glance
- Is today's run armed? Is the monitor running, and when was the last check?
- What state is each priority slot in, and what (if anything) does the user need to do?
- Past runs and their logs are one click away (explicit user requirement).

## 3. Direction
The release is treated as a **departure**: 12:00 JST is the departure time, the priority
products are rows on a station departure board.

- **Type:** Barlow Condensed for board text; Azeret Mono (tabular figures) for times, codes and
  the event log. Fonts are bundled as WOFF2 files (no runtime request to Google Fonts).
- **Signature move:** the board header always shows the *next departure*:
  - before the window: `12:00 JST` with a countdown;
  - during the window: a live JST clock, `ON TIME · LIVE`, last check age;
  - afterwards: a run summary, e.g. `DEPARTED · 1 in cart · 1 sold out`.
  Each slot is a departure row whose status column changes in place; a short timestamped event
  ticker sits below the rows.
- **Anti-goals:** no LED dot-matrix fonts, no split-flap animation, no toy look, no Mellojoy logo
  or imitation of Mellojoy's design, no "official" wording anywhere.

### Themes: light and dark
Both themes are first-class. Default follows the operating system (`prefers-color-scheme`);
the user can override it with *System / Light / Dark* in the Control room (General), stored in
extension storage so popup, Control room and on-page badge always match.

| Role | Dark (night board) | Light (daylight board) |
|---|---|---|
| Ground / board panel | `#0E1013` | `#F3F4F2` |
| Raised row / highlight | `#16191E` | `#FFFFFF` |
| Rules | `#2A2E35` | `#D5D8DC` |
| Primary text | `#F2F2F2` | `#121417` |
| Secondary text | `#9AA0A8` | `#5B616A` |
| Amber: times, attention, primary action | `#FFB020` | `#9A5B00` (text) / `#F2A31B` (fills) |
| Green: on time, OK, in cart | `#36C26B` | `#1F7A45` |
| Red: stopped, stalled, error | `#E5484D` | `#B8282E` |

Light values are starting points; every text/background pair must meet WCAG AA (4.5:1 for body
text, 3:1 for large text and UI boundaries) in both themes. State is never carried by colour alone:
every status also has a word (IN CART, VERIFYING, SOLD OUT, STOPPED).

## 4. Surfaces and scope
1. **Popup (400 × 600, Chrome's maximum is 800 × 600): "Today" only.**
   Board header → up to three slot rows → event ticker (last ~5 events) → footer with
   *Past runs* · *Settings* · one primary action that fits the state (*Arm today*, *Disarm*,
   *Open checkout*).
2. **Control room (new extension page in a tab).** Left navigation:
   - *Runs* — one row per run (date, result, duration); a run opens its full event log;
     CSV/JSON export.
   - *Products* — catalog, priority slots, newly discovered products, images.
   - *Notifications* — Discord webhook and event switches.
   - *Data* — backup/restore, Product JSON collection and audit, catalog export.
   - *Advanced* — detection-only test mode, performance logs, theme setting (General).
3. **On-page status badge** — restyled as a slim board strip in the same system and theme.

## 5. States to design
- Not armed (primary action *Arm today*); armed with countdown; live; after the run (summary).
- Monitoring stalled (red strip "Monitoring stalled – restarting", from the watchdog).
- Shop tab not connected / extension must be reloaded.
- Detection-only test mode (amber "TEST MODE – no purchase").
- Checkout open: "Complete the order in the shop tab" plus *Record: order completed / failed*.
- First run: no priority slots yet ("Choose up to 3 products").
- Reserved: payment-automation switch with spending cap (future feature, off by default).
- Content ranges: 0–3 slots; real product names are long Japanese shop names (truncate with the
  code always visible); event log from a few lines to hundreds per run.

## 6. Interaction and layout
- Standard controls only (buttons, tabs, tables, inputs); nothing that must be learned.
- Plain-language labels for friends ("Verified in stock"); technical detail (Variant ID, Product
  JSON, HTTP status) lives in the run log.
- Visible keyboard focus, `prefers-reduced-motion` respected, no motion that delays reading state.

## 7. Implementation consequences and open decisions
- Plain HTML/CSS/JavaScript, no framework; themes via CSS custom properties on `:root` with a
  `data-theme` override.
- **New data model:** *Past runs* needs per-run records (one run per day, its own event log and
  summary). Today only the last 100 communication-log entries exist.
- All existing behaviour stays. Element IDs used by tests stay, or the tests are updated in the
  same change.
- **Open:** the tool's own neutral name (sketches only say "Unofficial tool").
