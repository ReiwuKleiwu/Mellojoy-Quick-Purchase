(() => {
  if (window.__mellojoyCheckoutProgressLoaded) return;
  if (chrome.extension?.inIncognitoContext === true) return; // Private windows are only used for the sample checkout recording.
  window.__mellojoyCheckoutProgressLoaded = true;
  // The shop's waiting queue can have an address outside /checkout. There only the queue is reported,
  // never an arrival at checkout.
  const isWaitingRoute = () => globalThis.MellojoyCheckoutTimingUtils?.isPossibleQueueRoute?.(location.pathname) === true;
  if (location.origin !== "https://www.mellojoyjapan.com" ||
      (!isWaitingRoute() && !/^\/checkouts?(?:\/|$)/.test(location.pathname) &&
       !/\/thank[_-]?you(?:\/|$)/.test(location.pathname) &&
       !/\/orders\/[^/]+/.test(location.pathname))) return;

  function detectCheckoutQueueIndicator(value, pageTitle = "") {
    // On Shopify queue pages "キュー" (queue) can appear in document.title before the body.
    const bodyText = String(value || "").normalize("NFKC").toLocaleLowerCase("ja");
    const titleText = String(pageTitle || "").normalize("NFKC").toLocaleLowerCase("ja");
    const patterns = [
      ["queue-ja", /順番待ち|順番が来るまで|順番におつなぎ|待機列/.test(bodyText) || /キュー/.test(titleText)],
      ["queue-en", /waiting room|you are in line|you're in line|your place in line|queue position|queue is active|you are in the queue|you're in the queue/.test(bodyText) || /\bqueue\b/.test(titleText)]
    ];
    const match = patterns.find(([, detected]) => detected);
    return match ? match[0] : "";
  }
  // Only queue and access-check screens are classified; checkout content and personal data are never stored.
  function extractCheckoutQueueDiagnostics(value) {
    const raw = String(value || "").normalize("NFKC");
    const lower = raw.toLocaleLowerCase("ja");
    const estimatePatterns = [
      // The shop's queue page (seen 2026-12-27) says "92分程お待ちください".
      /((?:\d{1,2}\s*時間\s*)?\d{1,3}\s*(?:秒|分|時間))\s*(?:程度?|ほど)?\s*お待ち/,
      /(?:推定|予想|目安|待ち時間|およそ|約|estimated wait|wait time|approximately|about)\s*[:：]?\s*(\d{1,3}\s*(?:秒|分|時間|seconds?|minutes?|mins?|hours?))/i,
      /(\d{1,3}\s*(?:秒|分|時間|seconds?|minutes?|mins?|hours?))\s*(?:待ち|程度|remaining|left)/i
    ];
    const estimate = estimatePatterns.map(pattern => raw.match(pattern)?.[1] || "").find(Boolean) || "";
    const challengePatterns = [
      ["human-verification", /verify (?:that )?you are human|人間であることを確認|人間であることを証明/],
      ["captcha", /captcha|recaptcha|hcaptcha|ロボットではないことを確認/],
      ["unusual-traffic", /unusual traffic|suspicious traffic|automated requests|不審なアクセス|通常と異なるトラフィック|自動化されたアクセス/],
      ["security-check", /security check|セキュリティチェック|checking your browser|ブラウザを確認しています/]
    ];
    const challenge = challengePatterns.find(([, pattern]) => pattern.test(lower))?.[0] || "";
    return {
      queueEstimateText: estimate.slice(0, 60),
      accessChallengeIndicator: challenge,
      pageTitle: String(document.title || "").replace(/\s+/g, " ").trim().slice(0, 120)
    };
  }

  function detectCheckoutError(value) {
    const text = String(value || "").normalize("NFKC").toLocaleLowerCase("ja");
    const patterns = [
      ["explicit-error-ja", /エラーが発生しました|問題が発生しました|処理を完了できませんでした|もう一度お試しください|一時的に利用できません/],
      ["explicit-error-en", /something went wrong|an error occurred|unable to process your request|temporarily unavailable|please try again later/]
    ];
    return patterns.find(([, pattern]) => pattern.test(text))?.[0] || "";
  }
  function extractCheckoutNavigationTiming() {
    const entry = performance.getEntriesByType("navigation")[0];
    const finite = value => globalThis.MellojoyCheckoutTimingUtils.toNonNegativeOrNull(value);
    const pathname = String(location.pathname || "").toLocaleLowerCase("en");
    return {
      checkoutPageRoute: /checkout/.test(pathname) ? "checkout" :
        /queue|waiting|line/.test(pathname) ? "waiting-room" : "other",
      navigationRedirectCount: finite(entry?.redirectCount),
      navigationRedirectDurationMs: finite(entry?.redirectEnd - entry?.redirectStart),
      navigationRequestStartMs: finite(entry?.requestStart),
      navigationResponseStartMs: finite(entry?.responseStart),
      navigationTtfbMs: finite(entry?.responseStart - entry?.requestStart),
      navigationResponseStatus: finite(entry?.responseStatus),
      navigationFirstContentfulPaintMs: finite(performance.getEntriesByName("first-contentful-paint")[0]?.startTime),
      navigationDomInteractiveMs: finite(entry?.domInteractive),
      navigationDomContentLoadedMs: finite(entry?.domContentLoadedEventEnd),
      navigationLoadEventEndMs: finite(entry?.loadEventEnd)
    };
  }
  function checkoutUiReadiness(pageText = null) {
    const fields = [...document.querySelectorAll(
      'input[type="email"], input[autocomplete="email"], input[name*="email"], input[name*="address"]'
    )];
    const forms = [...document.querySelectorAll('form[action*="/checkouts"]')];
    const iframes = [...document.querySelectorAll("iframe")];
    const visibleFieldCount = fields.filter(checkoutElementVisible).length;
    const visibleFormCount = forms.filter(checkoutElementVisible).length;
    const visibleIframeCount = iframes.filter(checkoutElementVisible).length;
    const structureDiagnostics = {
      checkoutFormCount: forms.length,
      checkoutVisibleFormCount: visibleFormCount,
      checkoutFieldCount: fields.length,
      checkoutVisibleFieldCount: visibleFieldCount,
      checkoutIframeCount: iframes.length,
      checkoutVisibleIframeCount: visibleIframeCount,
      checkoutBodyPresent: Boolean(document.body)
    };
    if (visibleFieldCount > 0 || visibleFormCount > 0) {
      return { ready: true, reason: "visible-checkout-field", structureDiagnostics, attributeTargets: [...forms, ...fields] };
    }
    const text = String(pageText ?? document.body?.innerText ?? "").normalize("NFKC").slice(0, 12000);
    if (/連絡先|配送先|お支払い|Contact information|Shipping address|Payment method/i.test(text)) {
      return { ready: true, reason: "checkout-body-text", structureDiagnostics, attributeTargets: [...forms, ...fields] };
    }
    return { ready: false, reason: "not-ready", structureDiagnostics, attributeTargets: [...forms, ...fields] };
  }

  function checkoutElementVisible(element) {
    if (!element || element.hidden || element.getAttribute("aria-hidden") === "true") return false;
    const style = getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden") return false;
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }
  function readMonotonicNow() {
    try {
      const value = globalThis.performance?.now?.();
      return Number.isFinite(value) && value >= 0 ? value : null;
    } catch {
      return null;
    }
  }
  let queueObserved = false;
  let queueStartedMonotonicAt = null;
  let queuePassedMonotonicAt = null;
  let checkoutArrivalSent = false;
  let checkoutReadySent = false;
  let lastProgressSignature = "";
  let lastCheckoutStructureSignature = "";
  let checkoutStructureEventCount = 0;
  const MAX_CHECKOUT_STRUCTURE_EVENTS = 16;
  // Keep cumulative, content-free observer costs and attach snapshots only to state transitions.
  let checkoutObserverCallbackCount = 0;
  let checkoutObserverRecordCount = 0;
  let checkoutObserverInspectCount = 0;
  const checkoutLifecycle = globalThis.MellojoyCheckoutLifecycleDiagnosticsUtils.createTracker({ performanceRef: performance, documentRef: document });
  let checkoutObserverTextReadMs = 0;
  const observedCheckoutAttributeTargets = new WeakSet();
  let automaticOrderOutcomeSent = false;
  const isCheckoutRoute = () => /^\/checkouts?(?:\/|$)/.test(location.pathname);
  const isOrderOutcomeRoute = () => /\/thank[_-]?you(?:\/|$)/.test(location.pathname) ||
    /\/orders\/[^/]+/.test(location.pathname);
  let purchaseSessionSnapshot = null;
  try {
    const rawSessionIdentity = sessionStorage.getItem("mellojoyPurchaseSessionIdentity");
    if (rawSessionIdentity) purchaseSessionSnapshot = JSON.parse(rawSessionIdentity);
  } catch {}
  const purchaseSessionSnapshotPromise = Promise.resolve(purchaseSessionSnapshot);
  // MutationObserver may report queue transitions back-to-back. Serialize message
  // delivery and wait for the background's storage acknowledgement so a later
  // checkout-ready result cannot overtake queue-start/queue-pass persistence.
  let progressSendQueue = Promise.resolve();
  let progressEventSequence = 0;
  const sendProgress = (state, indicator = "", errorCode = "", diagnostics = {}) => {
    const signature = [state, indicator, errorCode, diagnostics.queueEstimateText || "",
      diagnostics.queueStockState || "", diagnostics.accessChallengeIndicator || "", diagnostics.checkoutStructureSignature || ""].join("|");
    if (lastProgressSignature === signature) return progressSendQueue;
    lastProgressSignature = signature;
    const message = {
      type: "CHECKOUT_PROGRESS", state, indicator, errorCode,
      eventId: ++progressEventSequence,
      ...diagnostics, observedAt: Date.now()
    };
    progressSendQueue = progressSendQueue.then(async () => {
      const sessionSnapshot = await purchaseSessionSnapshotPromise;
      if (sessionSnapshot?.startedAt) message.sessionStartedAt = sessionSnapshot.startedAt;
      if (sessionSnapshot?.sessionId) message.sessionId = sessionSnapshot.sessionId;
      const acknowledgement = await chrome.runtime.sendMessage(message);
      if (acknowledgement?.ok === false) {
        window.__mellojoyCheckoutProgressDiagnostics ||= [];
        window.__mellojoyCheckoutProgressDiagnostics.push({
          eventId: message.eventId, state, delivered: true, saved: false,
          reason: String(acknowledgement.reason || "background-rejected").slice(0, 100)
        });
        throw new Error("Checkout progress was not saved");
      }
      window.__mellojoyCheckoutProgressDiagnostics ||= [];
      window.__mellojoyCheckoutProgressDiagnostics.push({
        eventId: message.eventId, state, delivered: true, saved: true
      });
      if (state === "checkout-ready") {
        await chrome.runtime.sendMessage({ type: "PURCHASE_RESULT", status: "checkout-ready", sessionStartedAt: sessionSnapshot?.startedAt || null, sessionId: sessionSnapshot?.sessionId || null });
      }
    }).catch(error => {
      window.__mellojoyCheckoutProgressDiagnostics ||= [];
      window.__mellojoyCheckoutProgressDiagnostics.push({
        eventId: message.eventId, state, delivered: false, saved: false,
        reason: String(error?.message || error).slice(0, 100)
      });
    });
    return progressSendQueue;
  };
  const inspect = () => {
    if (!document.body) return;
    // Once checkout is ready, stop rescanning the whole page until the order result page appears.
    // The MutationObserver stays, to catch the shop's own order-result route change in the same document.
    if (checkoutReadySent && !isOrderOutcomeRoute()) return;
    const inspectStartedAt = performance.now();
    checkoutObserverInspectCount += 1;
    const textReadStartedAt = performance.now();
    const pageText = document.body.innerText || "";
    checkoutObserverTextReadMs += Math.max(0, performance.now() - textReadStartedAt);
    const orderOutcome = globalThis.MellojoyOrderOutcomeUtils?.detectOrderOutcome({
      pathname: location.pathname, pageText, title: document.title
    }) || { outcome: "unknown" };
    if (!automaticOrderOutcomeSent && orderOutcome.outcome !== "unknown") {
      automaticOrderOutcomeSent = true;
      progressSendQueue = progressSendQueue.then(async () => {
        const sessionSnapshot = await purchaseSessionSnapshotPromise;
        const acknowledgement = await chrome.runtime.sendMessage({
          type: "AUTO_ORDER_OUTCOME_DETECTED", outcome: orderOutcome.outcome,
          evidence: orderOutcome.evidence,
          sessionStartedAt: sessionSnapshot?.startedAt || null,
          sessionId: sessionSnapshot?.sessionId || null
        });
        if (acknowledgement?.ok === true && acknowledgement?.stopped === true) observer.disconnect();
        else automaticOrderOutcomeSent = false;
      }).catch(error => {
        window.__mellojoyCheckoutProgressDiagnostics ||= [];
        window.__mellojoyCheckoutProgressDiagnostics.push({
          outcome: orderOutcome.outcome, delivered: false,
          reason: String(error?.message || error).slice(0, 100)
        });
        automaticOrderOutcomeSent = false;
      });
      return;
    }
    const readiness = checkoutUiReadiness(pageText);
    for (const element of readiness.attributeTargets || []) {
      if (!element || typeof element !== "object" || observedCheckoutAttributeTargets.has(element)) continue;
      observedCheckoutAttributeTargets.add(element);
      observer.observe(element, {
        attributes: true, attributeFilter: ["class", "style", "hidden", "aria-hidden", "disabled"]
      });
    }
    // Checkout form/body readiness wins over a stale queue title after same-document queue release.
    const waitingRoute = isWaitingRoute();
    const indicator = readiness.ready && !waitingRoute ? "" : (detectCheckoutQueueIndicator(pageText, document.title) ||
      (waitingRoute && /throttle|queue|waiting/i.test(location.pathname) ? "queue-route" : ""));
    const queueDiagnostics = extractCheckoutQueueDiagnostics(pageText);
    const structure = readiness.structureDiagnostics || {};
    const checkoutStructureSignature = [
      structure.checkoutFormCount, structure.checkoutVisibleFormCount,
      structure.checkoutFieldCount, structure.checkoutVisibleFieldCount,
      structure.checkoutIframeCount, structure.checkoutVisibleIframeCount,
      structure.checkoutBodyPresent ? 1 : 0
    ].join(":");
    const diagnostics = {
      ...queueDiagnostics, ...extractCheckoutNavigationTiming(), ...checkoutLifecycle.snapshot(),
      ...structure, checkoutStructureSignature,
      checkoutUiBlockingReason: readiness.ready ? "ready" : (indicator ? "queue-indicator" : (queueDiagnostics.accessChallengeIndicator ? "access-challenge" : "checkout-ui-not-ready"))
    };
    const withObserverMetrics = () => ({
      ...diagnostics,
      ...checkoutLifecycle.snapshot(),
      checkoutObserverCallbackCount,
      checkoutObserverRecordCount,
      checkoutObserverInspectCount,
      checkoutObserverTextReadMs,
      checkoutObserverInspectElapsedMs: Math.max(0, performance.now() - inspectStartedAt)
    });
    const errorCode = detectCheckoutError(pageText);
    if (errorCode && (!waitingRoute || indicator)) {
      sendProgress(queueObserved || indicator ? "queue-error" : "checkout-error", indicator, errorCode, withObserverMetrics());
      return;
    }
    if (isCheckoutRoute() && !checkoutArrivalSent) {
      checkoutLifecycle.markCheckoutArrival();
      sendProgress("checkout-arrived", "", "", {
        ...checkoutLifecycle.snapshot(),
        ...withObserverMetrics(),
        checkoutUiReady: readiness.ready,
        checkoutUiReadinessReason: readiness.reason
      });
      checkoutArrivalSent = true;
    }
    if (isCheckoutRoute() && checkoutStructureSignature !== lastCheckoutStructureSignature &&
        checkoutStructureEventCount < MAX_CHECKOUT_STRUCTURE_EVENTS) {
      lastCheckoutStructureSignature = checkoutStructureSignature;
      checkoutStructureEventCount += 1;
      sendProgress("checkout-diagnostics", "", "", withObserverMetrics());
    }
    if (indicator) {
      if (checkoutReadySent) checkoutReadySent = false;
      if (!queueObserved) queueStartedMonotonicAt = readMonotonicNow();
      queueObserved = true;
      sendProgress("queue-waiting", indicator, "", {
        ...withObserverMetrics(),
        queueStockState: globalThis.MellojoyCheckoutTimingUtils?.detectQueueStock?.(pageText) || ""
      });
      return;
    }
    if (queueObserved) {
      queueObserved = false;
      queuePassedMonotonicAt = readMonotonicNow();
      const queueWaitMonotonicMs = queueStartedMonotonicAt === null || queuePassedMonotonicAt === null
        ? null : queuePassedMonotonicAt - queueStartedMonotonicAt;
      sendProgress("queue-passed", "", "", {
        ...withObserverMetrics(),
        queueWaitMonotonicMs: Number.isFinite(queueWaitMonotonicMs) && queueWaitMonotonicMs >= 0
          ? queueWaitMonotonicMs : null
      });
    }
    if (isCheckoutRoute() && !checkoutReadySent && readiness.ready) {
      checkoutLifecycle.markCheckoutReady();
      const checkoutReadyMonotonicAt = readMonotonicNow();
      const checkoutReadyAfterQueueMonotonicMs = queuePassedMonotonicAt === null || checkoutReadyMonotonicAt === null
        ? null : checkoutReadyMonotonicAt - queuePassedMonotonicAt;
      sendProgress("checkout-ready", "", "", {
        ...checkoutLifecycle.snapshot(),
        ...withObserverMetrics(),
        checkoutUiReady: true,
        checkoutUiReadinessReason: readiness.reason,
        checkoutReadyAfterQueueMonotonicMs:
          Number.isFinite(checkoutReadyAfterQueueMonotonicMs) && checkoutReadyAfterQueueMonotonicMs >= 0
            ? checkoutReadyAfterQueueMonotonicMs : null
      });
      checkoutReadySent = true;
    }
  };
  let inspectQueued = false;
  const scheduleInspect = () => {
    if (inspectQueued) return;
    inspectQueued = true;
    queueMicrotask(() => {
      inspectQueued = false;
      inspect();
    });
  };
  document.addEventListener("DOMContentLoaded", () => { checkoutLifecycle.markDomContentLoaded(); scheduleInspect(); }, { once: true });
  window.addEventListener("load", () => { checkoutLifecycle.markLoad(); scheduleInspect(); }, { once: true });
  const observer = new MutationObserver(records => {
    checkoutObserverCallbackCount += 1;
    checkoutObserverRecordCount += Array.isArray(records) ? records.length : 0;
    scheduleInspect();
  });
  observer.observe(document, { childList: true, subtree: true, characterData: true });
  if (document.readyState === "loading") scheduleInspect();
  else inspect();
})();
