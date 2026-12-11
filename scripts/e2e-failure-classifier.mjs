const RULES = [
  { category: "service-worker-startup", code: "E2E_SERVICE_WORKER_STARTUP", pattern: /service worker|serviceworker|background\.js|Manifest V3/i },
  { category: "popup-initialization", code: "E2E_POPUP_INITIALIZATION", pattern: /popup|#toggleMonitor|#exportFullBackup|initial state|初期状態/i },
  { category: "variant-identity", code: "E2E_VARIANT_IDENTITY", pattern: /variant[- ]?(?:id|mismatch)|Variant ID|variant mismatch|登録Variant|別Variant|wrong-variant|missing-variant/i },
  { category: "product-json-network", code: "E2E_PRODUCT_JSON_NETWORK", pattern: /Product JSON|productJson|products\/.*\.js|HTTP 404|HTML fallback/i },
  { category: "cart-verification", code: "E2E_CART_VERIFICATION", pattern: /cart\/add\.js|cart\.js|cart[- ]?(?:add|verif)|cart mismatch|cart item|カート照合|カート投入/i },
  { category: "checkout-navigation", code: "E2E_CHECKOUT_NAVIGATION", pattern: /checkout|queue|順番待ち|navigation|arrival-timeout|遷移/i },
  { category: "product-detection", code: "E2E_PRODUCT_DETECTION", pattern: /MutationObserver|page bridge|product detection|product card|商品検出|商品情報/i },
  { category: "communication", code: "E2E_COMMUNICATION", pattern: /net::ERR_|ECONN(?:RESET|REFUSED|TIMEDOUT)|fetch failed|request failed|network|通信失敗/i }
];

/** Classify a recognizable failure signature without replacing the original error. */
export function classifyE2EFailure(error) {
  const message = typeof error === "string" ? error : String(error?.message || error?.stack || error || "");
  const stack = typeof error === "object" && error ? String(error.stack || "") : "";
  const evidence = (message + "\n" + stack).slice(0, 12000);
  const matched = RULES.find(rule => rule.pattern.test(evidence));
  if (!matched) return { category: "unknown", code: "E2E_UNKNOWN", confidence: "unclassified", summary: "No known signature matched; inspect the original assertion and Trace." };
  return { category: matched.category, code: matched.code, confidence: matched.category === "communication" ? "medium" : "high", summary: "Known signature matched; inspect the original assertion and Trace for confirmation." };
}
