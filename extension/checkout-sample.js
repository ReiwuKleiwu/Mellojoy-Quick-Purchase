// Runs only in the private window opened for the sample checkout recording. Adds one product to that
// window's own cart, checks the cart and asks the background worker to open the cart and checkout.
// It never fills in or submits anything at checkout.
(() => {
  if (window.top !== window || chrome.extension?.inIncognitoContext !== true) return;
  if (location.origin !== "https://www.mellojoyjapan.com" || window.__mellojoyCheckoutSampleLoaded) return;
  window.__mellojoyCheckoutSampleLoaded = true;
  const utils = globalThis.MellojoyCheckoutSampleUtils;
  const ajax = path => globalThis.MellojoyShopifyUrlUtils.shopifyAjaxPath(path, window.Shopify?.routes?.root);
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function request(path, options = {}) {
    const response = await fetch(ajax(path), { credentials: "same-origin", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000),
      ...options, headers: { Accept: "application/json", ...options.headers } });
    const body = await response.json().catch(() => null);
    if (path === "cart/add.js") globalThis.MellojoyCheckoutRecorder?.cartResponse(response.status, body);
    if (!response.ok) {
      throw Object.assign(new Error(String(body?.description || body?.message || "").slice(0, 160) || "HTTP " + response.status), { status: response.status });
    }
    return body;
  }
  async function add(handle) {
    if (!utils.isEmptyCart(await request("cart.js"))) throw new Error("The private window's cart is not empty; it was left alone");
    const variantId = utils.pickVariant(await request("products/" + encodeURIComponent(handle) + ".js"), handle);
    if (!variantId) throw new Error("The product is not available any more");
    // The priority purchase may have started in the meantime; the background worker decides.
    if ((await report({ step: "ready" }))?.ok !== true) return null;
    // Sent once and never repeated.
    await request("cart/add.js", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: [{ id: variantId, quantity: 1 }] }) });
    if (!utils.isExpectedCart(await request("cart.js"), variantId)) throw new Error("The private window's cart does not match the product");
    return variantId;
  }
  const report = result => chrome.runtime.sendMessage({ type: "CHECKOUT_SAMPLE_RESULT", ...result });
  (async () => {
    const task = await chrome.runtime.sendMessage({ type: "CHECKOUT_SAMPLE_PAGE",
      responseStatus: Number(performance.getEntriesByType("navigation")[0]?.responseStatus) || 0 });
    if (!task?.action) return;
    try {
      // The recorder stores each page before the next one opens.
      await wait(3000);
      if (task.action === "add") {
        const variantId = await add(task.handle);
        if (variantId) await report({ step: "added", variantId });
      } else if (task.action === "verify-cart") {
        if (!utils.isExpectedCart(await request("cart.js"), task.variantId)) throw new Error("The private window's cart changed");
        await report({ step: "cart-verified" });
      }
    } catch (error) {
      await report({ step: "failed", reason: String(error?.message || error).slice(0, 200), status: Number(error?.status) || 0 });
    }
  })().catch(() => {});
})();
