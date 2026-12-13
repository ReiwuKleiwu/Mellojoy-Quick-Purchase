(() => {
  "use strict";
  const normalize = value => String(value || "").normalize("NFKC").toLocaleLowerCase("ja");
  function detectOrderOutcome({ pathname = "", pageText = "", title = "" } = {}) {
    const path = String(pathname || "").toLocaleLowerCase("en");
    const text = normalize(pageText + " " + title);
    const successRoute = /\/thank[_-]?you(?:\/|$)/.test(path) || /\/orders\/[^/]+/.test(path) || /order[-_]status/.test(path);
    const successEvidence = [
      /ご注文ありがとうございます/,
      /注文が完了しました/,
      /ご注文が確定しました/,
      /thank you for your order/,
      /your order is confirmed/,
      /order confirmation/
    ].some(pattern => pattern.test(text));
    if (successRoute && successEvidence) {
      return { outcome: "completed", evidence: "official-order-confirmation-page" };
    }
    const failureEvidence = [
      /カードが拒否されました/,
      /カードの決済が拒否/,
      /支払いが拒否されました/,
      /決済に失敗しました/,
      /payment was declined/,
      /your card was declined/,
      /payment could not be processed/
    ].some(pattern => pattern.test(text));
    if (failureEvidence && /\/checkouts?(?:\/|$)/.test(path)) {
      return { outcome: "failed", evidence: "explicit-payment-declined-message" };
    }
    return { outcome: "unknown", evidence: "" };
  }
  globalThis.MellojoyOrderOutcomeUtils = Object.freeze({ detectOrderOutcome });
})();
