// ETA portal API client. Uses the session token the portal keeps in
// localStorage, so the user only needs to be signed in to the portal.
const EtaApi = (() => {
  const PAGE_SIZE = 100;

  // invoicing.eta.gov.eg -> api-portal.invoicing.eta.gov.eg (same for preprod)
  function base() {
    return `https://api-portal.${location.hostname}/api/v1`;
  }

  function getToken() {
    try {
      return JSON.parse(localStorage.getItem("USER_DATA")).access_token;
    } catch (e) {
      throw new Error("Not signed in to the ETA portal. Please sign in and retry.");
    }
  }

  // The signed-in taxpayer's 9-digit registration number, if the session
  // (USER_DATA or the token's claims) exposes it under a recognisable key.
  function ownTaxId() {
    const KEY = /^(rin|tin|taxpayer_?(id|rin)|registration_?number|tax_?(id|number)|issuer_?id)$/i;
    const found = [];
    const walk = (o, depth) => {
      if (!o || typeof o !== "object" || depth > 5) return;
      Object.keys(o).forEach((k) => {
        const v = o[k];
        if (KEY.test(k) && /^\d{9}$/.test(String(v))) found.push(String(v));
        else walk(v, depth + 1);
      });
    };
    try {
      const data = JSON.parse(localStorage.getItem("USER_DATA"));
      walk(data, 0);
      const payload = (data.access_token || "").split(".")[1];
      if (payload) {
        const b64 = payload.replace(/-/g, "+").replace(/_/g, "/");
        walk(JSON.parse(atob(b64 + "===".slice((b64.length + 3) % 4))), 0);
      }
    } catch (e) {}
    return found[0] || "";
  }

  function sleep(ms, signal) {
    return new Promise((resolve, reject) => {
      const t = setTimeout(resolve, ms);
      if (signal)
        signal.addEventListener("abort", () => {
          clearTimeout(t);
          reject(new DOMException("Cancelled", "AbortError"));
        });
    });
  }

  // GET with retry on network errors, 429 and 5xx (exponential backoff).
  async function request(path, { signal, as = "json", retries = 3 } = {}) {
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (signal && signal.aborted) throw new DOMException("Cancelled", "AbortError");
      try {
        const response = await fetch(/^https?:/.test(path) ? path : base() + path, {
          headers: { Authorization: "Bearer " + getToken() },
          signal,
        });
        if (response.status === 401)
          throw Object.assign(
            new Error("Session expired. Reload the portal, sign in again and retry."),
            { fatal: true }
          );
        if (response.status === 429 || response.status >= 500) {
          const retryAfter = parseInt(response.headers.get("Retry-After"), 10);
          lastError = new Error(`HTTP ${response.status}`);
          await sleep(
            retryAfter ? retryAfter * 1000 : 800 * Math.pow(2, attempt),
            signal
          );
          continue;
        }
        if (!response.ok)
          throw Object.assign(new Error(`HTTP ${response.status}`), { fatal: true });
        if (as === "json") return await response.json();
        const buffer = await response.arrayBuffer();
        if (buffer.byteLength === 0) throw new Error("Empty file");
        return buffer;
      } catch (error) {
        if (error.name === "AbortError" || error.fatal) throw error;
        lastError = error;
        if (attempt < retries) await sleep(800 * Math.pow(2, attempt), signal);
      }
    }
    throw lastError;
  }

  // Runs worker(item, index) over items with at most `limit` in flight.
  // Never rejects for item failures; returns [{item, value} | {item, error}].
  async function pool(items, limit, worker, { signal, onProgress } = {}) {
    const results = new Array(items.length);
    let next = 0;
    let done = 0;
    async function run() {
      while (next < items.length) {
        const i = next++;
        if (signal && signal.aborted) throw new DOMException("Cancelled", "AbortError");
        try {
          results[i] = { item: items[i], value: await worker(items[i], i) };
        } catch (error) {
          if (error.name === "AbortError") throw error;
          results[i] = { item: items[i], error };
        }
        done++;
        if (onProgress) onProgress(done, items.length, results[i]);
      }
    }
    await Promise.all(
      Array.from({ length: Math.min(limit, items.length) }, run)
    );
    return results;
  }

  // filters: { source: "documents"|"receipts", direction, status,
  //            documentType ("" = all of I/C/D), fromDate, toDate }
  async function search(filters, { signal, onPage } = {}) {
    const types =
      filters.source === "receipts"
        ? [""]
        : filters.documentType
        ? [filters.documentType]
        : ["I", "C", "D"];
    const out = [];
    for (const documentType of types) {
      const rows = await searchUrl(base() + searchPath(filters, documentType, 1), {
        signal,
        onPage: (page, pages, count) => onPage && onPage(page, pages, out.length + count, documentType),
      });
      out.push(...rows);
    }
    return out;
  }

  // Paging differs between endpoints and environments:
  //  - page numbers: "Page"/"PageSize", "PageNumber", "PageNo", or "Pn"/"Ps"
  //    on the code-usage list;
  //  - continuation tokens: each response's metadata.continuationToken is sent
  //    back to get the next batch, until it reads "EndofResultSet".
  const PAGE_KEY = /^(page(number|no|index)?|pn)$/i;
  const SIZE_KEY = /^(page_?size|ps)$/i;
  const TOKEN_KEY = /continuation|pagetoken|nexttoken/i;
  const END_TOKENS = /^(endofresultset|end)?$/i;

  // Walks every page/batch of a search URL and returns the unique rows. Stops
  // when the token ends, the reported page count or total is reached, a page
  // comes back empty, or a page brings nothing new (paging ignored). The
  // result carries the server's total as `.reported` when one was given.
  async function searchUrl(url, { signal, onPage, pageKey, sizeKey } = {}) {
    const u = new URL(url);
    const keys = [...u.searchParams.keys()];
    pageKey = keys.find((k) => PAGE_KEY.test(k)) || pageKey || "Page";
    u.searchParams.set(keys.find((k) => SIZE_KEY.test(k)) || sizeKey || "PageSize", PAGE_SIZE);
    let tokenKey = keys.find((k) => TOKEN_KEY.test(k));
    if (tokenKey) u.searchParams.delete(tokenKey);

    const out = [];
    const seen = new Set();
    let totalPages = null;
    let totalCount = null;
    let page = 1;
    for (let batch = 1; batch <= 5000; batch++) {
      u.searchParams.set(pageKey, page);
      const data = await request(u.href, { signal });
      const meta = data.metadata || {};
      const rows = data.result || [];
      totalPages = meta.totalPages || totalPages;
      const count = meta.totalCount != null ? meta.totalCount : meta.totalItems;
      if (count != null) totalCount = count;

      let added = 0;
      rows.forEach((row) => {
        const item = Object.assign({ uuid: row.uuid || row.id }, row.source || row);
        const key = item.uuid || JSON.stringify(item);
        if (seen.has(key)) return;
        seen.add(key);
        out.push(item);
        added++;
      });
      if (onPage) onPage(batch, totalPages || (totalCount ? Math.ceil(totalCount / Math.max(rows.length, 1)) : batch + 1), out.length);
      if (!rows.length || !added) break;
      if (totalCount != null && out.length >= totalCount) break;

      const token = meta.continuationToken || meta.ContinuationToken || data.continuationToken || meta.nextPageToken;
      if (token !== undefined && token !== null) {
        if (END_TOKENS.test(String(token))) break;
        tokenKey = tokenKey || "continuationToken";
        u.searchParams.set(tokenKey, token);
        continue; // the token, not the page number, selects the next batch
      }
      if (totalPages && page >= totalPages) break;
      page++;
    }
    out.reported = totalCount;
    return out;
  }

  function searchPath(f, documentType, page) {
    const common = `Status=${f.status}&direction=${f.direction}&IssueDateFrom=${f.fromDate}&IssueDateTo=${f.toDate}&Page=${page}&PageSize=${PAGE_SIZE}`;
    if (f.source === "receipts") return `/receipts/search?${common}`;
    return `/documents/search?Query=documentType=${documentType}&${common}`;
  }

  // Returns { meta, document } where document is the parsed ETA JSON.
  async function details(uuid, source, opts) {
    const path =
      source === "receipts"
        ? `/receipts/${uuid}/details`
        : `/documents/${uuid}/details`;
    const data = await request(path, opts);
    let doc = data.document !== undefined ? data.document : data.receipt;
    if (typeof doc === "string") {
      try {
        doc = JSON.parse(doc);
      } catch (e) {
        doc = null;
      }
    }
    if (doc === undefined) doc = data;
    return { meta: data, document: doc };
  }

  // Taxpayer profile by registration number. Confirmed on preprod as
  // /taxpayers/core/light/{rin}; production may expose it elsewhere, so try a
  // few likely shapes and remember the first one that answers.
  const PROFILE_PATHS = [
    (rin) => `/taxpayers/core/light/${rin}`,
    (rin) => `/taxpayers/core/${rin}`,
    (rin) => `/taxpayers/light/${rin}`,
    (rin) => `/taxpayers/${rin}`,
  ];
  let profilePath = null;

  async function taxpayerProfile(rin, opts) {
    const order = profilePath ? [profilePath].concat(PROFILE_PATHS.filter((p) => p !== profilePath)) : PROFILE_PATHS;
    let lastError;
    for (const path of order) {
      try {
        let data = await request(path(rin), Object.assign({ retries: 0 }, opts));
        if (data && data.result && !data.registrationNumber) data = data.result;
        if (data && (data.registrationNumber || data.namePrimaryLang)) {
          profilePath = path;
          return data;
        }
      } catch (e) {
        if (e.name === "AbortError" || e.message.startsWith("Session expired")) throw e;
        lastError = e;
      }
    }
    throw lastError || new Error("Not found");
  }

  // The taxpayer's own EGS/GS1 code usages. Repeats the request the portal's
  // /codeusages page made when one was seen; otherwise uses the documented
  // "search my code usage requests" endpoint.
  // Loads every code: the search box filters the portal page had are dropped,
  // and active and inactive codes are both requested (the tab filters them).
  async function codeUsages(opts) {
    const captured = EtaPortal.lastCodes();
    const u = new URL(captured ? captured.url : `${base()}/codetypes/requests/my?Active=true&Status=Approved&Ps=${PAGE_SIZE}&Pn=1`);
    [...u.searchParams.keys()]
      .filter((k) => /itemcode|codename|codelookup|searchtext|query|keyword|description|parentcode|gpc/i.test(k))
      .forEach((k) => u.searchParams.delete(k));
    const activeKey = [...u.searchParams.keys()].find((k) => /^active$/i.test(k));
    const variants = activeKey ? ["true", "false"] : [null];
    const out = [];
    for (const active of variants) {
      if (active) u.searchParams.set(activeKey, active);
      const rows = await searchUrl(u.href, Object.assign({ pageKey: "Pn", sizeKey: "Ps" }, opts));
      // Rows from the "inactive" request are inactive even if they omit the flag.
      rows.forEach((r) => out.push(active === "false" && r.active === undefined ? Object.assign({ active: false }, r) : r));
    }
    return out;
  }

  function pdf(uuid, opts) {
    return request(`/documents/${uuid}/pdf`, Object.assign({ as: "buffer" }, opts));
  }

  return { getToken, ownTaxId, request, pool, search, searchUrl, details, taxpayerProfile, codeUsages, pdf };
})();
