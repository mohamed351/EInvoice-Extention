// Entry point: places the single "ETA Helper" button next to the documents
// tabs and keeps it there while the portal re-renders.
(() => {
  const BUTTON_ID = "eta-ext-open";

  // The documents/receipts tab strip. Fluent UI numbers its ids with a counter
  // that grows every time the page is re-mounted ("Pivot20-Tab3" on first
  // visit, "Pivot47-Tab3" after navigating away and back), so match the shape.
  function findTabStrip() {
    const tab = [...document.querySelectorAll('[id^="Pivot"][id*="-Tab"]')].find((el) => /^Pivot\d+-Tab\d+$/.test(el.id));
    return tab && tab.parentElement;
  }

  // Only the documents list (https://invoicing.eta.gov.eg/documents), not
  // document details, receipts or other portal pages.
  const onDocumentsPage = () => /^\/documents\/?$/i.test(location.pathname);
  // The item-code usage page (https://invoicing.eta.gov.eg/codeusages).
  const CODES_BUTTON_ID = "eta-ext-codes";
  const onCodesPage = () => /^\/codeusages?\/?$/i.test(location.pathname);

  const BUTTON_CSS =
    "display:inline-flex;align-items:center;gap:8px;height:34px;padding:0 16px 0 6px;border:0;border-radius:17px;" +
    "background:linear-gradient(135deg,#262E82,#04ADCC);color:#fff;font-weight:700;font-size:13px;cursor:pointer;box-shadow:0 4px 12px rgba(38,46,130,.35);";

  function makeButton(id, labelKey, onClick, css) {
    const b = document.createElement("button");
    b.id = id;
    b.type = "button";
    b.dataset.label = labelKey;
    b.style.cssText = BUTTON_CSS + css;
    const img = document.createElement("img");
    img.src = chrome.runtime.getURL("icons/app-32.png");
    img.alt = "";
    img.style.cssText = "width:24px;height:24px;border-radius:6px;";
    const label = document.createElement("span");
    label.textContent = EtaI18n.t(labelKey);
    b.append(img, label);
    b.onclick = onClick;
    return b;
  }

  function addButton() {
    // Codes page: a floating button that opens the dialog on the codes tab.
    const codesBtn = document.getElementById(CODES_BUTTON_ID);
    if (onCodesPage() && !codesBtn) {
      document.body.append(
        makeButton(CODES_BUTTON_ID, "codesButton", () => EtaUI.open("codes"),
          "position:fixed;bottom:24px;inset-inline-end:24px;z-index:99999;height:44px;border-radius:22px;padding:0 18px 0 8px;font-size:14px;")
      );
    } else if (!onCodesPage() && codesBtn) codesBtn.remove();

    if (!onDocumentsPage()) {
      const old = document.getElementById(BUTTON_ID);
      if (old) old.remove();
      return;
    }
    const strip = findTabStrip();
    if (!strip || strip.querySelector("#" + BUTTON_ID)) return;
    // A button left in a strip that is no longer on screen is useless.
    const stale = document.getElementById(BUTTON_ID);
    if (stale) stale.remove();
    strip.append(makeButton(BUTTON_ID, "helperButton", () => EtaUI.open(), "margin-inline-start:12px;"));
  }

  // Throttled with a timer, not requestAnimationFrame: Chrome pauses rAF while
  // the tab isn't painting, which left the button missing after navigation.
  let scheduled = false;
  new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      addButton();
    }, 100);
  }).observe(document.body, { childList: true, subtree: true });
  // Back/forward can change the page without touching the DOM.
  window.addEventListener("popstate", () => setTimeout(addButton, 100));

  // Load settings first so the button uses the chosen language.
  EtaUI.init().then(addButton);
  EtaUI.onLanguage(() => {
    document.querySelectorAll(`#${BUTTON_ID}, #${CODES_BUTTON_ID}`).forEach((b) => {
      b.querySelector("span").textContent = EtaI18n.t(b.dataset.label);
    });
  });
  EtaGrid.start();

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "OPEN_HELPER") EtaUI.open();
  });
})();
