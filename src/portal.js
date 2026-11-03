// Keeps the last searches the portal itself ran (reported by src/hook.js):
// the documents/receipts list, and separately the item-code list.
const EtaPortal = (() => {
  let last = null;
  let lastCodes = null;
  const listeners = [];

  window.addEventListener("message", (e) => {
    if (e.source !== window || !e.data || e.data.source !== "eta-ext-hook") return;
    const entry = {
      url: e.data.url,
      kind: /\/receipts\//i.test(e.data.url) ? "receipts" : /codetypes|codeusage/i.test(e.data.url) ? "codes" : "documents",
      rows: e.data.rows || [],
      totalPages: e.data.totalPages || 1,
      totalCount: e.data.totalCount != null ? e.data.totalCount : null,
    };
    if (entry.kind === "codes") lastCodes = entry;
    else last = entry;
    listeners.forEach((fn) => fn(entry));
  });

  return {
    last: () => last,
    lastCodes: () => lastCodes,
    onChange: (fn) => listeners.push(fn),
  };
})();
