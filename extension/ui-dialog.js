// In-page replacements for alert, confirm and prompt: readable, themed and with buttons that say what they do.
// Dialogs are queued. Closing one (Esc) counts as "no": confirm gives false, prompt gives null.
(() => {
  "use strict";
  let queue = Promise.resolve();
  function open({ text, confirmLabel = "OK", cancelLabel = "", danger = false, input = null }) {
    return new Promise(resolve => {
      const dialog = document.createElement("dialog");
      dialog.className = "ask";
      const form = document.createElement("form");
      form.method = "dialog";
      const [question, ...rest] = String(text).split("\n");
      const heading = document.createElement("p");
      heading.className = "ask-text";
      heading.id = "askText";
      heading.textContent = question;
      form.append(heading);
      const more = rest.join("\n").trim();
      if (more) {
        const detail = document.createElement("p");
        detail.className = "ask-detail";
        detail.textContent = more;
        form.append(detail);
      }
      const field = document.createElement("input");
      if (input !== null) {
        field.type = "text";
        field.value = input;
        field.setAttribute("aria-labelledby", "askText");
        form.append(field);
      }
      const buttons = document.createElement("div");
      buttons.className = "ask-buttons";
      const yes = document.createElement("button");
      yes.value = "yes";
      yes.className = danger ? "primary destructive" : "primary";
      yes.textContent = confirmLabel;
      if (cancelLabel) {
        const no = document.createElement("button");
        no.type = "button";
        no.textContent = cancelLabel;
        no.addEventListener("click", () => dialog.close("no"));
        buttons.append(no);
      }
      buttons.append(yes);
      form.append(buttons);
      dialog.append(form);
      dialog.setAttribute("aria-labelledby", "askText");
      dialog.addEventListener("close", () => {
        dialog.remove();
        resolve({ ok: dialog.returnValue === "yes", value: field.value });
      });
      document.body.append(dialog);
      dialog.showModal();
      if (input !== null) field.select();
    });
  }
  function ask(options) {
    const result = queue.then(() => open(options));
    queue = result.catch(() => {});
    return result;
  }
  globalThis.MellojoyDialog = Object.freeze({
    alert: text => ask({ text }).then(() => undefined),
    confirm: (text, confirmLabel = "Continue", danger = false) => ask({ text, confirmLabel, cancelLabel: "Cancel", danger }).then(result => result.ok),
    prompt: (text, value = "", confirmLabel = "Save") => ask({ text, input: String(value ?? ""), confirmLabel, cancelLabel: "Cancel" })
      .then(result => result.ok ? result.value : null)
  });
})();
