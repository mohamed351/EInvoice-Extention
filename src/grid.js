// Adds a checkbox to every row of the portal's documents grid so exports can
// be limited to hand-picked documents. The grid is virtualized (rows are
// re-rendered while scrolling), so selection lives in a Set keyed by UUID and
// checkboxes are re-applied by a MutationObserver.
const EtaGrid = (() => {
  const selected = new Set();
  const listeners = [];
  // ETA UUIDs are 26 upper-case alphanumerics.
  const UUID_RE = /\b([A-Z0-9]{26})\b/;

  function uuidOfRow(row) {
    for (const a of row.querySelectorAll("a[href]")) {
      const m = a.getAttribute("href").match(UUID_RE);
      if (m) return m[1];
    }
    const m = row.textContent.match(UUID_RE);
    return m && /\d/.test(m[1]) && /[A-Z]/.test(m[1]) ? m[1] : null;
  }

  function notify() {
    listeners.forEach((fn) => fn(selected.size));
  }

  function decorate(row) {
    const uuid = uuidOfRow(row);
    if (!uuid) return;
    let box = row.querySelector(".eta-ext-check");
    if (!box) {
      box = document.createElement("input");
      box.type = "checkbox";
      box.className = "eta-ext-check";
      box.title = "Select for ETA Helper export";
      box.style.cssText = "margin:0 8px 0 4px;width:16px;height:16px;cursor:pointer;flex:none;align-self:center;accent-color:#262E82";
      // Keep the click from opening the document / toggling portal selection.
      ["click", "mousedown", "pointerdown"].forEach((ev) =>
        box.addEventListener(ev, (e) => e.stopPropagation())
      );
      box.addEventListener("change", () => {
        const id = box.dataset.uuid;
        box.checked ? selected.add(id) : selected.delete(id);
        notify();
      });
      const host = row.querySelector(".ms-DetailsRow-fields") || row;
      host.insertBefore(box, host.firstChild);
    }
    box.dataset.uuid = uuid;
    box.checked = selected.has(uuid);
  }

  function scan() {
    document
      .querySelectorAll(".ms-DetailsRow, [role='row'][data-automationid='DetailsRow']")
      .forEach(decorate);
  }

  let scheduled = false;
  function start() {
    scan();
    new MutationObserver(() => {
      if (scheduled) return;
      scheduled = true;
      // A timer, not rAF: rAF is paused while the tab isn't painting.
      setTimeout(() => {
        scheduled = false;
        scan();
      }, 100);
    }).observe(document.body, { childList: true, subtree: true });
  }

  function clear() {
    selected.clear();
    document.querySelectorAll(".eta-ext-check").forEach((b) => (b.checked = false));
    notify();
  }

  function selectAllVisible() {
    document.querySelectorAll(".eta-ext-check").forEach((b) => {
      b.checked = true;
      selected.add(b.dataset.uuid);
    });
    notify();
  }

  return {
    start,
    clear,
    selectAllVisible,
    selected: () => [...selected],
    onChange: (fn) => listeners.push(fn),
  };
})();
