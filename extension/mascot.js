// The mascot in the state field: a soft pudding bun that sleeps, waits, watches, squishes with joy or
// worries. Its mood (data-mood on <body>) repeats the state word, so it is hidden from screen readers.
(() => {
  "use strict";
  const ART = `<svg viewBox="0 0 160 124" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs>
      <linearGradient id="bun" x1=".2" y1="0" x2=".7" y2="1"><stop stop-color="#FFF6EC"/><stop offset="1" stop-color="#FFD9C2"/></linearGradient>
      <linearGradient id="glaze" x1=".2" y1="0" x2=".6" y2="1"><stop stop-color="#C9702F"/><stop offset="1" stop-color="#93431A"/></linearGradient>
      <clipPath id="bunShape"><path d="M80 12C124 12 152 44 152 82c0 28-26 38-72 38S8 110 8 82C8 44 36 12 80 12Z"/></clipPath>
    </defs>
    <g class="body">
      <g clip-path="url(#bunShape)">
        <path d="M0 0h160v124H0Z" fill="url(#bun)"/>
        <path d="M160 40c-2 44-42 66-110 70l-20 20h130Z" fill="#F2B79B" opacity=".45"/>
        <path d="M0 0h160v52c-5 9-15 8-18-1-3-7-12-7-15 1-3 11-17 12-20 1-3-8-13-8-16 0-3 15-20 15-23 0-3-8-12-8-15 0-3 10-15 10-18 0-3-8-12-8-15 0-4 9-15 7-20-1Z" fill="url(#glaze)"/>
        <path d="M34 36c9-11 22-17 36-18" fill="none" stroke="#F3B27C" stroke-width="7" stroke-linecap="round" opacity=".85"/>
      </g>
      <g fill="#FF9FAE" opacity=".8"><ellipse cx="42" cy="92" rx="10" ry="6"/><ellipse cx="118" cy="92" rx="10" ry="6"/></g>
      <g fill="none" stroke="#3A1420" stroke-width="4" stroke-linecap="round">
        <g data-face="sleepy"><path d="M50 82q7 6 14 0M96 82q7 6 14 0M75 94q5 4 10 0"/></g>
        <g data-face="happy"><path d="M50 84q7-10 14 0M96 84q7-10 14 0"/><path d="M71 91q9 14 18 0Z" fill="#3A1420"/></g>
        <g data-face="calm awake"><path d="M73 92q7 7 14 0"/></g>
        <g data-face="worried"><path d="M49 73l13-5M111 73l-13-5M73 98q7-8 14 0"/></g>
      </g>
      <g data-face="calm awake worried" fill="#3A1420"><ellipse cx="57" cy="82" rx="5" ry="7"/><ellipse cx="103" cy="82" rx="5" ry="7"/></g>
      <g data-face="calm awake worried" fill="#fff"><circle cx="59" cy="79" r="2"/><circle cx="105" cy="79" r="2"/></g>
    </g>
  </svg>`;
  function mount(root = document) {
    for (const host of root.querySelectorAll(".mascot")) {
      host.replaceChildren(document.importNode(new DOMParser().parseFromString(ART, "image/svg+xml").documentElement, true));
    }
  }
  if (typeof document !== "undefined") mount();
  globalThis.MellojoyMascot = Object.freeze({ ART });
})();
