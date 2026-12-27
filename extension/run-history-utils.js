// Run history: one record per JST day ("run"), each with its own event log and summary.
// Pure functions shared by the Background (writing) and the popup / Control room (reading).
(() => {
  "use strict";
  const MAX_RUNS = 30;
  const MAX_EVENTS_PER_RUN = 400;

  // Internal event keys (also used for Discord) → run event kind, English label and summary field.
  const EVENT_KINDS = Object.freeze({
    "monitor-start": { kind: "monitor-start", label: "Monitoring started" },
    "stock-available": { kind: "stock", label: "In stock", count: "inStock" },
    "product-detected": { kind: "detected", label: "Detected", count: "detected" },
    "variant-in-stock": { kind: "verified", label: "Verified in stock", count: "verified" },
    "cart-added": { kind: "cart", label: "Added to cart", count: "inCart" },
    "cart-verified": { kind: "cart-verified", label: "Cart verified" },
    "checkout-reached": { kind: "checkout", label: "Checkout reached", count: "checkout" },
    "queue-started": { kind: "queue", label: "Queue started" },
    "queue-passed": { kind: "queue", label: "Queue passed" },
    "queue-sold-out": { kind: "queue", label: "Sold out in the queue" },
    "queue-available": { kind: "queue", label: "Available again" },
    "safety-stop": { kind: "stop", label: "Safety stop", count: "stopped" },
    "order-completed": { kind: "completed", label: "Order completed", count: "completed" },
    "purchase-failed": { kind: "stop", label: "Purchase stopped", count: "stopped" },
    "monitor-alert": { kind: "monitor-alert", label: "Monitoring alert", count: "alerts" },
    "monitor-recovered": { kind: "monitor-recovered", label: "Monitoring recovered" }
  });

  function japanDate(at) {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" })
      .format(new Date(at));
  }
  function emptySummary() {
    return { detected: 0, inStock: 0, verified: 0, inCart: 0, checkout: 0, stopped: 0, completed: 0, alerts: 0 };
  }
  function clean(value, max) {
    return String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
  }

  // Returns a new history array with the event appended to its day's run.
  function appendRunEvent(history, event, now = Date.now()) {
    const at = Number(event?.at) || now;
    const date = japanDate(at);
    const known = EVENT_KINDS[String(event?.event || "")];
    const entry = {
      at,
      kind: known?.kind || String(event?.kind || "info"),
      label: known?.label || clean(event?.label || event?.event || "Event", 60),
      title: clean(event?.title, 160),
      message: clean(event?.message, 600)
    };
    const runs = Array.isArray(history) ? history.filter(run => run && run.date) : [];
    const index = runs.findIndex(run => run.date === date);
    // The same event repeated within 10 minutes (e.g. a re-sent detection) is recorded once.
    if (index >= 0 && (runs[index].events || []).some(existing => existing.label === entry.label &&
        existing.title === entry.title && existing.message === entry.message && at - existing.at < 10 * 60 * 1000)) {
      return runs;
    }
    const run = index >= 0
      ? { ...runs[index], events: [...(runs[index].events || [])], summary: { ...emptySummary(), ...(runs[index].summary || {}) } }
      : { date, firstEventAt: at, monitorStartedAt: null, events: [], summary: emptySummary() };
    run.events.push(entry);
    if (run.events.length > MAX_EVENTS_PER_RUN) run.events = run.events.slice(-MAX_EVENTS_PER_RUN);
    run.lastEventAt = at;
    if (entry.kind === "monitor-start" && !run.monitorStartedAt) run.monitorStartedAt = at;
    // increment: how many products the event stands for (0 = a continuation message, not counted).
    const increment = event?.increment === undefined ? 1 : Math.max(0, Math.floor(Number(event.increment) || 0));
    if (known?.count) run.summary[known.count] += increment;
    const next = index >= 0 ? runs.map((existing, i) => i === index ? run : existing) : [...runs, run];
    return next.sort((a, b) => a.date.localeCompare(b.date)).slice(-MAX_RUNS);
  }

  // One-line result for a run, in plain words.
  function describeRun(run) {
    const s = { ...emptySummary(), ...(run?.summary || {}) };
    if (!run || !(run.events || []).length) return { word: "NO RUN", tone: "idle", text: "Nothing recorded." };
    const parts = [];
    if (s.completed) parts.push(s.completed + " ordered");
    if (s.checkout) parts.push(s.checkout + " at checkout");
    if (s.inCart && !s.checkout) parts.push(s.inCart + " in cart");
    if (s.inStock) parts.push(s.inStock + " in stock");
    if (s.stopped) parts.push(s.stopped + " stopped");
    if (s.alerts) parts.push(s.alerts + " monitoring alert" + (s.alerts === 1 ? "" : "s"));
    const text = parts.join(" · ") || "No products found";
    if (s.completed || s.checkout) return { word: "SUCCESS", tone: "ok", text };
    if (s.alerts && !s.inStock && !s.detected) return { word: "STALLED", tone: "stop", text };
    if (s.stopped) return { word: "STOPPED", tone: "stop", text };
    return { word: "DEPARTED", tone: "idle", text };
  }

  function runForDate(history, date) {
    return (Array.isArray(history) ? history : []).find(run => run?.date === date) || null;
  }

  function runDurationMs(run) {
    const start = Number(run?.monitorStartedAt || run?.firstEventAt) || 0;
    const end = Number(run?.lastEventAt) || 0;
    return start && end >= start ? end - start : 0;
  }

  globalThis.MellojoyRunHistoryUtils = Object.freeze({
    EVENT_KINDS, MAX_RUNS, MAX_EVENTS_PER_RUN, japanDate, appendRunEvent, describeRun, runForDate, runDurationMs
  });
})();
