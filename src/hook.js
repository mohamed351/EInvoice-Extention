// Runs in the page's own JavaScript world (manifest "world": "MAIN") at
// document_start. Watches the portal's own document/receipt search requests
// and hands the request URL, the rows shown and the total count to the
// content script, so exports can repeat exactly what the portal is showing.
(() => {
  // Document/receipt searches, and the code-usage list (/codeusages page).
  const SEARCH = /\/api\/v1(\.0)?\/((documents|receipts)\/(search|recent)\b|codetypes\/|codeusages?\b)/i;

  function report(url, data) {
    if (!data || !Array.isArray(data.result)) return;
    const meta = data.metadata || {};
    window.postMessage(
      {
        source: "eta-ext-hook",
        url: new URL(url, location.href).href,
        totalPages: meta.totalPages,
        totalCount: meta.totalCount != null ? meta.totalCount : meta.totalItems,
        rows: data.result.map((r) => Object.assign({ uuid: r.uuid || r.id }, r.source || r)),
      },
      location.origin
    );
  }

  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    if (SEARCH.test(String(url))) {
      this.addEventListener("load", () => {
        try {
          const body = this.responseType === "json" ? this.response : JSON.parse(this.responseText);
          report(url, body);
        } catch (e) {}
      });
    }
    return open.apply(this, arguments);
  };

  const fetchOriginal = window.fetch;
  window.fetch = function (input) {
    const promise = fetchOriginal.apply(this, arguments);
    const url = typeof input === "string" ? input : input && input.url;
    if (url && SEARCH.test(url)) {
      promise
        .then((res) => res.clone().json())
        .then((body) => report(url, body))
        .catch(() => {});
    }
    return promise;
  };
})();
