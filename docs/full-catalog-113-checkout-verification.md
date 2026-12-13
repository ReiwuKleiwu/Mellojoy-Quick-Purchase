# 113-record virtual-inventory Checkout verification

## Purpose

Add a repeatable Playwright browser test that emits one result row for every canonical catalog record (113 total). The 102 purchasable leaf records run through an isolated virtual-inventory flow; the 11 parent/series records remain in the report as explicitly non-purchasable rows.

## Safety and evidence boundaries

- All browser requests are intercepted by Playwright. No live Mellojoy request is sent.
- Test Product JSON, title, Handle and any missing Variant ID are synthetic in-memory fixtures derived from catalog records. Synthetic values are never written to catalog.json, extension Storage, or official mappings.
- Every virtual leaf Variant is created with available=true.
- The production Product identity resolver, cart payload builder, and cart snapshot validator are exercised.
- Each leaf record uses an independent one-item cart and an intercepted Checkout GET.
- POST requests targeting order/checkout submission and payment endpoints are blocked and counted. The required count is zero.
- Saved official Product JSON snapshots are audited separately. Their evidence status is reported independently from the synthetic virtual Checkout outcome. A synthetic Checkout success is not evidence that the corresponding live official product identity or Variant mapping is complete.
- This test does not bypass a live queue, purchase limits, access controls, or user confirmation. It does not automate order confirmation or payment.

## Per-record measurements

The CSV and JSON include purchase start, cart-add start, cart validation completion, Checkout request, Checkout DOM-ready timestamps, and the three requested durations:

- Purchase processing: purchase start to Checkout DOM ready.
- Cart processing: cart-add start to validated cart snapshot.
- Checkout navigation: Checkout GET request to Checkout DOM ready.

All durations are milliseconds. The report includes fastest, slowest, median, sum of per-product durations, and overall suite wall-clock time. These values describe intercepted local fixtures only, not production latency or queue time.

## CI outputs

The Validate workflow runs `npm run test:full-catalog-checkout-113` in the Chromium job and uploads the following artifact for 30 days:

- `113-product-results.csv`
- `113-product-diagnostics.json`
- `113-product-timing-report.md`

## Interpretation

The official snapshot audit and the virtual Checkout simulation answer different questions:

1. Official snapshot audit: which catalog entries currently have sufficient saved official evidence to be considered proceedable, review-required, or stopped?
2. Virtual Checkout simulation: does the production identity/cart/Checkout path work when a complete synthetic official-product fixture and available=true inventory are supplied?

Never merge these counts into a single live success rate. Live official Product JSON collection, current Variant availability, physical-PC execution, and production Checkout timing remain separate evidence gates.

## Current catalog baseline update (2026-12-13)

This document records the original 113-record baseline. The canonical catalog now contains **114 records / 103 purchasable leaf records / 11 parent-series records** after adding Z072-13. The current CI runs the 114-record virtual-inventory Checkout test and writes 114-record result artifacts. Historical 113-record measurements in this document remain unchanged for comparison.
