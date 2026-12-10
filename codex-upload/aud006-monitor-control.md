# AUD-006: Monitor control boundary

## Scope

This change extracts only monitor state, owner state, monitor-window predicates, and the periodic tick lifecycle from `content.js`.

- `monitor-control-utils.js` owns the mutable state snapshot, owner flag, and one periodic timer.
- The periodic timer remains 1,000 ms and invokes its callback only while this tab is the monitor owner.
- Monitor-window and purchase-in-progress predicates are shared by DOM scan and MutationObserver gating.
- Initial storage hydration replaces the state snapshot; subsequent `storage.onChanged` events mutate the current snapshot in place, matching the former `stateCache` semantics.

## Intentionally unchanged

- MutationObserver registration, relevant DOM mutation filtering, and `requestAnimationFrame` scan coalescing remain in `content.js`.
- HTML polling functions, request start-based next-poll scheduling, retry/backoff, and network cancellation remain in `content.js`.
- Product JSON collection, cart validation/addition, purchase orchestration, and Checkout navigation remain in `content.js`.
- Monitor ownership arbitration remains in the background service worker.

## Regression invariants

- Monitoring window is inclusive at the configured start (default 11:55) and exclusive at 12:10:00.
- The four in-progress purchase statuses continue allowing the scan lifecycle outside the normal monitoring window.
- A non-owner tab does not run the periodic tick; ownership loss suppresses the next tick without recreating the timer.
- Starting the periodic timer twice does not create a second timer; stopping clears the active timer.
- MutationObserver still watches the existing product-relevant attributes and batches scans with `requestAnimationFrame`.
- HTML polling remains scheduled from request-start time with the existing 1-second target and failure backoff.

The new regression suite is offline-only and uses fake timer functions. It does not contact the shop, cart, Checkout, or payment endpoints.
