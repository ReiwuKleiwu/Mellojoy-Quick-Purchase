---
version: 1
slug: "extension-popup-html"
primary_target: "extension/popup.html"
related_targets: ["extension/control.html","extension/page-status-indicator.js"]
---

# Surface brief: extension UI (popup, Control room, on-page badge)

Mode: Operate. Scope: toolbar popup (400 x 600, "Today"), Control room extension page in a tab
(Runs, Products, Notifications, Data, Advanced), on-page status badge. Light and dark themes,
default follows the OS, override System / Light / Dark. Full plan: docs/design-plan.md.

Audience and job: the owner and less technical friends; arm today's run, see at a glance whether
the monitor is live and what each priority slot is doing, review past runs and their logs.

Unresolved: the tool's own neutral name.

## Direction contract
THESIS: The daily 12:00 JST restock is a departure. The popup is a station departure board for
today's run, not a settings form; it refuses the category default of a long white card stack.
OWN-WORLD: Matte board panel (night #0E1013 / day #F3F4F2), amber for times and the one primary
action, green on time, red stopped; Barlow Condensed board text, Azeret Mono tabular times, codes
and logs; thin rules between rows, no cards, no shadows, square edges.
STORY: The user sees whether the run is armed, live or finished, which slot is where, and what to
do next; past runs and logs are one click away; friends read plain words, experts open the log.
FIRST VIEWPORT: Popup top: board header with date, state word and the next-departure time at
display size (countdown / live clock / DEPARTED summary). Middle: up to three slot rows (number,
product, code and variant, status word). Below: event ticker with mono timestamps. Footer: Past
runs, Settings, and one amber primary action matching the state (Arm today, Disarm, Open checkout).
FORM: Departure board, IMPECCABLE'S PICK (position 1 on my ordered list); seed:54f00ea14b2d1d39.
Signature move: the next-departure header that changes from countdown to live clock to run summary.
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
