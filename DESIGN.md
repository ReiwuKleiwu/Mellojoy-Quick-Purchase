---
name: Quick Purchase
description: An unofficial restock helper whose UI reads as a station departure board for today's run.
colors:
  night-ground: "#0E1013"
  night-raised: "#16191E"
  night-sunken: "#0A0B0D"
  night-rule: "#2A2E35"
  night-text: "#F2F2F2"
  night-text-2: "#A3A9B1"
  night-amber: "#FFB020"
  night-on-amber: "#14110A"
  night-green: "#36C26B"
  night-red: "#F0646A"
  night-amber-tint: "#FFB0201F"
  night-green-tint: "#36C26B1F"
  night-red-tint: "#E5484D24"
  day-ground: "#F3F4F2"
  day-raised: "#FFFFFF"
  day-sunken: "#E7E9E6"
  day-rule: "#D5D8DC"
  day-text: "#121417"
  day-text-2: "#555B63"
  day-amber: "#8F5300"
  day-amber-fill: "#F2A31B"
  day-on-amber: "#14110A"
  day-green: "#1D7342"
  day-red: "#B3242A"
  day-amber-tint: "#F2A31B29"
  day-green-tint: "#1D73421A"
  day-red-tint: "#B3242A17"
typography:
  display-time:
    fontFamily: "Azeret Mono, ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "40px"
    fontWeight: 600
    lineHeight: 0.95
    letterSpacing: "-0.02em"
    fontFeature: "tnum"
  headline:
    fontFamily: "Barlow Condensed, Arial Narrow, Hiragino Sans, Noto Sans JP, sans-serif"
    fontSize: "40px"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "0.02em"
  title:
    fontFamily: "Barlow Condensed, Arial Narrow, Hiragino Sans, Noto Sans JP, sans-serif"
    fontSize: "24px"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "0.03em"
  state:
    fontFamily: "Barlow Condensed, Arial Narrow, Hiragino Sans, Noto Sans JP, sans-serif"
    fontSize: "15px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.06em"
  row-title:
    fontFamily: "Barlow Condensed, Arial Narrow, Hiragino Sans, Noto Sans JP, sans-serif"
    fontSize: "18px"
    fontWeight: 600
    lineHeight: 1.15
  body:
    fontFamily: "system-ui, -apple-system, Segoe UI, Hiragino Sans, Noto Sans JP, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
  data:
    fontFamily: "Azeret Mono, ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1.4
    fontFeature: "tnum"
  label:
    fontFamily: "Barlow Condensed, Arial Narrow, Hiragino Sans, Noto Sans JP, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0.08em"
rounded:
  none: "0px"
spacing:
  space-1: "4px"
  space-2: "8px"
  space-3: "12px"
  space-4: "16px"
  space-5: "24px"
  space-6: "32px"
components:
  button-primary:
    backgroundColor: "{colors.night-amber}"
    textColor: "{colors.night-on-amber}"
    typography: "{typography.state}"
    rounded: "{rounded.none}"
    padding: "9px 12px"
  button-primary-board-foot:
    backgroundColor: "{colors.night-amber}"
    textColor: "{colors.night-on-amber}"
    rounded: "{rounded.none}"
    padding: "10px 14px"
  button-secondary:
    backgroundColor: "transparent"
    textColor: "{colors.night-text}"
    rounded: "{rounded.none}"
    padding: "9px 12px"
  button-secondary-hover:
    backgroundColor: "{colors.night-raised}"
  button-small:
    padding: "6px 10px"
    rounded: "{rounded.none}"
  input-text:
    backgroundColor: "{colors.night-raised}"
    textColor: "{colors.night-text}"
    typography: "{typography.body}"
    rounded: "{rounded.none}"
    padding: "8px 10px"
  nav-rail-item:
    textColor: "{colors.night-text-2}"
    typography: "{typography.row-title}"
    padding: "10px 24px"
  nav-rail-item-active:
    backgroundColor: "{colors.night-text}"
    textColor: "{colors.night-ground}"
  test-tag:
    backgroundColor: "{colors.night-amber-tint}"
    textColor: "{colors.night-amber}"
    typography: "{typography.data}"
    rounded: "{rounded.none}"
    padding: "2px 6px"
---

# Design System: Quick Purchase

## Overview

**Creative North Star: "The Departure Board"**

The daily 12:00 JST restock is treated as a departure, and every surface is a station board for today's run: a matte panel, a big tabular clock, rows that each carry one slot, and a state word that turns over when it changes. The board is the product's face in the toolbar popup (400 px wide), in the Control room tab (left rail plus ruled working area), and as a slim strip on shop pages.

The system is dense, flat and square. Depth comes from three tonal grounds (sunken, ground, raised) separated by one-pixel rules, never from cards or shadows. Two boards share one structure: the night board (dark) and the day board (light). The default follows the OS (`prefers-color-scheme`); an explicit System / Light / Dark choice sets `html[data-theme]` and wins. Every token is defined once per board and mapped onto the same role names (`--ground`, `--rule`, `--amber`, ...), so components never name a board directly.

All interface text is English; Japanese appears only as shop data (product names), which is why every font stack falls back to Hiragino Sans / Noto Sans JP.

**Key Characteristics:**
- Matte board grounds, one-pixel rules, square corners, no cards.
- Amber means time or the one primary action; green means ok, red means stopped.
- Status is always an uppercase condensed word; colour only reinforces it.
- Condensed board type for words, tabular mono for times, codes and logs, system sans for prose.
- Light and dark are equal citizens with identical structure.

## Colors

A near-black (or pale grey) board, two greys of text, and three signal lamps: amber, green, red.

### Primary
- **Board Amber** (night `night-amber`, day `day-amber` for text and `day-amber-fill` for fills): times and timestamps (next-departure clock, ticker and log times), links, the single primary action, selection, focus ring and checkbox accent. On the day board, text amber is a deep bronze so times stay legible on pale grey, while fills keep the bright lamp colour with near-black `on-amber` text.

### Secondary
- **On-Time Green** (`night-green` / `day-green`): ok, live, in cart, at checkout, ordered, verified. Used as text colour and as a faint row wash (`green-tint`) on completed slots.

### Tertiary
- **Stop Red** (`night-red` / `day-red`): stopped, stalled, error, remove, danger buttons; the alert strip uses `red-tint` behind red text.

### Neutral
- **Board Ground** (`night-ground` / `day-ground`): page and popup background.
- **Board Sunken** (`night-sunken` / `day-sunken`): the popup header, Control room top bar and nav rail, raw log wells, image placeholders.
- **Board Raised** (`night-raised` / `day-raised`): inputs, hover fills, the moving slot row, the selected table row, the needs-you strip.
- **Rule Grey** (`night-rule` / `day-rule`): every divider and border, including the scrollbar thumb.
- **Board White / Ink** (`night-text` / `day-text`): primary text; also the inverted fill of the active nav item and active theme segment.
- **Secondary Grey** (`night-text-2` / `day-text-2`): metadata, section labels, counts, hints, idle state words.

### Named Rules
**The Lamp Rule.** Amber is for times and for the one primary action per view. It is never decoration, never a section label, never a second button.

**The Word-First Rule.** Every state is an uppercase word (STOPPED, LIVE, IN CART, DEPARTED). Green, amber and red only reinforce the word; a coloured dot or tint alone never carries a status.

**The Two Boards Rule.** Every colour exists as a night and a day value mapped to one role name. New UI uses role variables (`--ground`, `--text-2`, `--amber`), never a board-prefixed value, so both themes stay complete.

## Typography

**Display Font:** Barlow Condensed 500/600/700 (self-hosted, with Arial Narrow, Hiragino Sans, Noto Sans JP)
**Body Font:** system-ui (with -apple-system, Segoe UI, Hiragino Sans, Noto Sans JP)
**Label/Mono Font:** Azeret Mono variable (self-hosted, with ui-monospace, SFMono-Regular, Menlo)

**Character:** Condensed board lettering for anything a station board would print (headings, slot names, state words, buttons, nav), a crisp tabular mono for everything that ticks or must be compared character by character, and a quiet system sans for explanatory prose.

### Hierarchy
- **Display time** (Azeret Mono 600, 40px, 0.95): the next-departure clock in the popup header; countdown, live clock or run summary. Amber.
- **Headline** (Barlow Condensed 700, 40px, 1.1, uppercase): Control room page titles (Runs, Products, ...).
- **Title** (Barlow Condensed 700, 24px, uppercase): panel headings and the popup's large state word.
- **Row title** (Barlow Condensed 600, 18px, 1.15): slot product names, nav rail items, subheadings, the popup's primary button.
- **State** (Barlow Condensed 700, 15px, 0.06em, uppercase): status words in rows and tables; also the default button face (600).
- **Body** (system sans 400, 13px, 1.45): prose, inputs, details; hints at 12px with a 68ch cap.
- **Data** (Azeret Mono 500, 12px, tabular): dates, codes and variants, counts, timestamps, table headers (0.08em, uppercase), logs.
- **Label** (Barlow Condensed 600, 13px, 0.08em, uppercase, secondary grey): popup section labels (Priority products, Today's events).

The scale is fixed steps, not fluid: 12, 13, 15, 18, 24, 40 px (`--step--1` to `--step-4`).

### Named Rules
**The Tabular Clock Rule.** Anything that is a time, code, count or ID is set in Azeret Mono with tabular numerals, so digits never jump as they change.

## Layout

The popup is a single 400 px column (480–600 px tall, scrolls inside): board header on a sunken band, optional alert strip, page-connection line, up to three slot rows, the needs-you strip when a decision is required, the event ticker, and a sticky footer with secondary actions left and the amber primary right. Horizontal inset is 16 px throughout.

The Control room is a sticky top bar over a two-column grid: a 200 px sunken nav rail and a working area (max 1160 px, 24/32 px padding). Sections are stacks of panels, each opened by a one-pixel top rule rather than a box. Runs pairs a runs table and the run log side by side; Products lays the three priority slots in three ruled columns. Below 900 px the rail becomes a horizontal tab strip and every multi-column grid collapses to one column.

Spacing is a 4 px base scale (4, 8, 12, 16, 24, 32). Row padding is tight (7–10 px vertical) because this is an operating surface read at a glance.

## Elevation & Depth

Flat. Depth is three tonal grounds (sunken under the header and rail, ground for content, raised for inputs, hover and the active row) separated by one-pixel rules. Shadows are not part of the system; the board is a single matte plane.

### Named Rules
**The Matte Board Rule.** No cards, no shadows, no glass. If something needs separation, use a rule or a step in ground tone.

## Shapes

Square everywhere (`--radius: 0`): buttons, inputs, tags, thumbnails, dropdowns, the theme segmented control. The one round form is the signal dot (7–8 px circle) in the page-connection line and the on-page badge, a lamp beside a word, never a status on its own. Selection is shown by inversion (ink fill, ground text) on the active nav item and theme segment, as on a printed board.

## Components

### Buttons
Board-lettered, square, uppercase.
- **Shape:** square corners (0), 1 px rule border.
- **Primary:** amber fill with near-black text, 9px 12px; in the popup footer 18px text and 10px 14px. Exactly one per view, matching the state (Arm today, Disarm, Open checkout). Hover brightens by 8%.
- **Secondary:** transparent with a rule border and primary text; hover raises the fill and darkens the border to secondary grey.
- **Danger:** red text with a half-strength red border.
- **Small:** 13px, 6px 10px, for row and strip actions.
- **Text button:** no border, condensed 13px, underline on hover; for low-stakes links such as All runs.
- **Disabled:** 45% opacity. **Focus:** 2 px focus-colour outline, 2 px offset.

### Chips
- **Test tag:** amber-tint fill, amber mono 12px text, square, 2px 6px ("Test mode · no purchase").
- **Theme switch:** a segmented control of three condensed labels inside one rule border; the checked segment inverts to ink on ground.

### Cards / Containers
There are no cards. Panels are separated by a top rule with 16 px above the content; rows by bottom rules; raw logs sit in a sunken well.

### Inputs / Fields
- **Style:** raised fill, 1 px rule border, square, system sans 13px, 8px 10px, full width; placeholders in secondary grey. Checkboxes take the amber accent at 16 px.
- **Focus:** the shared 2 px focus outline with 2 px offset.

### Navigation
The Control room rail: condensed 18px uppercase items in secondary grey, 10px 24px. Hover lifts to primary text on raised; the current page inverts (ink fill, ground text). Under 900 px it becomes a scrolling horizontal strip.

### Departure Header (signature)
The popup header on the sunken band: a mono date and the tool name on one line, then the large state word left and the amber 40 px clock right. The clock changes meaning with the run: countdown before, live clock during, DEPARTED summary after. The state word animates with **board-flip** (0.34 s, `cubic-bezier(.16, 1, .3, 1)`, clip-path reveal from the top) when it changes; this is the system's one authored motion, and reduced-motion disables it.

### Slot Row
A three-column grid: mono slot number, product block (condensed 18px name, mono code and variant, sans detail line, all single-line with ellipsis), right-aligned state word. A moving slot takes the raised fill; a done slot takes the green tint.

### Event Ticker and Run Log
Timestamped lines: amber mono time in a fixed column (64 px in the popup, 108 px in the run log), then the event. In the run log the event kind is a condensed uppercase word coloured by outcome (green cart/checkout/completed, amber stock/verified, red stop/alert) with the detail below in secondary grey.

### Board Table
Runs table: mono uppercase 12px headers in secondary grey over a rule, 10 px cell padding, rules between rows, state column as a state word, selected row on raised.

### On-Page Badge
A slim strip in a closed shadow root on shop pages. It mirrors the night/day palette as literal values and uses system fonts by design (the page document is never touched, so extension fonts are not loaded).

## Do's and Don'ts

### Do:
- **Do** use role variables (`--ground`, `--raised`, `--sunken`, `--rule`, `--text`, `--text-2`, `--amber`, `--amber-fill`, `--green`, `--red`) so every new surface works on both boards.
- **Do** write every status as an uppercase condensed word and let colour reinforce it.
- **Do** set times, codes, counts and logs in Azeret Mono with tabular numerals; amber for timestamps.
- **Do** separate content with one-pixel rules and tonal grounds; keep corners square.
- **Do** keep exactly one amber primary action per view.
- **Do** keep UI text in English and let Japanese appear only as shop data.

### Don't:
- **Don't** use cards, drop shadows or rounded corners on board surfaces.
- **Don't** use amber for decoration, headings or a second button.
- **Don't** signal state with colour, a dot or a tint alone.
- **Don't** add a second animation language; board-flip on the state word is the one authored motion.
- **Don't** use Mellojoy's logo or imitate the shop's visual design; the tool has its own neutral board identity.
