// One-off animations of the popup and the Control room that CSS alone cannot trigger: a new state of the run,
// a product that moved on, a new event. popup.js rebuilds its lists on every storage change, so only entries
// that really changed may move. This file only watches the page; it never touches storage or the purchase.
(() => {
  "use strict";
  const SPRING = "cubic-bezier(.2, .9, .3, 1.2)", OUT = "cubic-bezier(.2, .8, .3, 1)";

  // Keys of `next` that are new or have another value than in `previous`. The first fill of a list is no change.
  function changedKeys(previous, next) {
    if (!previous) return [];
    return [...next].filter(([key, value]) => previous.get(key) !== value).map(([key]) => key);
  }
  globalThis.MellojoyMotion = Object.freeze({ changedKeys });
  if (typeof document === "undefined" || typeof MutationObserver === "undefined") return;

  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const play = (element, keyframes, options) => {
    if (element?.animate && !calm.matches) element.animate(keyframes, { easing: OUT, ...options });
  };

  // State of the run: a wave of light from the mascot, which hops; higher when there is good news.
  let state = "";
  const readState = () => document.body.dataset.look + "|" + document.body.dataset.mood;
  function onState() {
    const next = readState();
    if (next === state) return;
    state = next;
    const happy = document.body.dataset.mood === "happy", worried = document.body.dataset.mood === "worried";
    for (const hero of document.querySelectorAll(".hero")) {
      play(hero, [{ opacity: .38, transform: "scale(0)" }, { opacity: 0, transform: "scale(1)" }], { duration: 750, pseudoElement: "::before" });
      play(hero.querySelector(".hero-title"), [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 320 });
      play(hero.querySelector(".mascot"), worried
        ? [0, -5, 5, -3, 3, 0].map(x => ({ transform: `translateX(${x}px)` }))
        : [{ transform: "none" }, { transform: "scale(1.08, .88)", offset: .2 },
          { transform: `translateY(${happy ? -16 : -9}px) scale(.96, 1.05)`, offset: .5 }, { transform: "scale(1.05, .94)", offset: .8 }, { transform: "none" }],
      { duration: worried ? 420 : 560, easing: "ease-in-out" });
    }
  }

  // Calls onChange with the changed rows after every rebuild of a list, before the browser paints it.
  function watchList(host, readRows, onChange) {
    if (!host) return;
    let previous = null;
    new MutationObserver(() => {
      const rows = readRows(host);
      const next = new Map([...rows].map(([key, row]) => [key, row.value]));
      for (const key of changedKeys(previous, next)) onChange(rows.get(key), previous.get(key));
      // popup.js clears and refills a list in one go, so an empty list here means "nothing loaded yet".
      if (rows.size) previous = next;
    }).observe(host, { childList: true });
  }

  watchList(document.querySelector("#purchaseProgressList"),
    host => new Map([...host.querySelectorAll(".purchase-progress-item")].map(row => [row.dataset.productCode, { row,
      value: row.querySelectorAll(".purchase-steps .done").length + "|" + row.querySelector(".purchase-progress-status")?.textContent }])),
    ({ row }, before) => {
      play(row, [{ transform: "scale(.975)" }, { transform: "none" }], { duration: 380, easing: SPRING });
      play(row.querySelector(".purchase-progress-status"), [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 280 });
      const doneBefore = Number.parseInt(before, 10) || 0;
      [...row.querySelectorAll(".purchase-steps .done")].slice(doneBefore).forEach((step, index) =>
        play(step, [{ transform: "scaleX(0)" }, { transform: "none" }], { duration: 380, delay: index * 120, fill: "backwards" }));
    });
  watchList(document.querySelector("#runTicker"),
    host => new Map([...host.children].map(row => [row.textContent, { row, value: "" }])),
    ({ row }) => play(row, [{ opacity: 0, transform: "translateY(-8px)" }, { opacity: 1, transform: "none" }], { duration: 320 }));

  // The first state arrives while the page itself fades in; only later changes are news.
  setTimeout(() => {
    state = readState();
    new MutationObserver(onState).observe(document.body, { attributes: true, attributeFilter: ["data-look", "data-mood"] });
  }, 600);
})();
