// Prints documents straight from a UUID or internal number, three ways:
//  official — the ETA PDF from the API (merged when several), printed from
//             the extension's print page;
//  portal   — the portal's own print page (/print/documents/{uuid});
//  layout   — the company A4 template (EtaViewer.invoiceHtml).
const EtaPrint = (() => {
  const t = EtaI18n.t;
  const UUID = /^[A-Z0-9]{26}$/i;
  const RECEIPT_UUID = /^[a-f0-9]{64}$/i;

  function isUuid(s) {
    return (UUID.test(s) && /\d/.test(s) && /[a-z]/i.test(s)) || RECEIPT_UUID.test(s);
  }

  // tokens: UUIDs and/or internal numbers. Internal numbers are looked up in
  // the portal's current page first, then by searching the date range.
  async function resolve(tokens, opts) {
    const found = new Map();
    const want = new Map();
    tokens.forEach((x) => (isUuid(x) ? found.set(x, null) : want.set(x.toLowerCase(), x)));
    const take = (rows) =>
      rows.forEach((s) => {
        const id = String(EtaModel.pick(s, "internalId", "internalID") || "").toLowerCase();
        if (want.has(id)) {
          found.set(s.uuid, s);
          want.delete(id);
        }
      });
    const portal = EtaPortal.last();
    if (want.size && portal) take(portal.rows);
    if (want.size) {
      const rows = await EtaApi.search(
        { source: opts.source, direction: "", status: "", documentType: "", fromDate: opts.fromDate, toDate: opts.toDate },
        { signal: opts.signal, onPage: (p, total, n) => opts.progress(t("progressSearch", p, total, n), p, total, "search") }
      );
      take(rows);
    }
    return { uuids: [...found.keys()], missing: [...want.values()] };
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  async function openPrintPage(job) {
    await chrome.storage.local.set({ printJob: job });
    await chrome.runtime.sendMessage({ type: "OPEN_PRINT" });
  }

  // opts: { source, fromDate, toDate, concurrency, signal, progress }
  async function print(tokens, mode, opts) {
    const { uuids, missing } = await resolve(tokens, opts);
    if (!uuids.length) throw new Error(t("errNotFound", missing.join(", ")));

    if (mode === "portal") {
      const urls = uuids.slice(0, 20).map((u) => `https://${location.hostname}/print/documents/${u}`);
      await chrome.runtime.sendMessage({ type: "OPEN_TABS", urls });
    } else if (mode === "official") {
      if (opts.source === "receipts") throw new Error(t("receiptsNoPdf"));
      const results = await EtaApi.pool(uuids, opts.concurrency, (u) => EtaApi.pdf(u, { signal: opts.signal }), {
        signal: opts.signal,
        onProgress: (d, n) => opts.progress(t("progressPdf", d, n), d, n, "files"),
      });
      const ok = results.filter((r) => !r.error);
      if (!ok.length) throw new Error(t("errNoPdfDownloaded") + " " + results[0].error.message);
      opts.progress(t("progressMerge", 0, ok.length), 0, ok.length, "build");
      // A single PDF prints as it is; several are merged (see src/pdfmerge.js).
      const bytes =
        ok.length > 1
          ? await EtaPdf.merge(ok.map((r) => r.value), { progress: (d, n) => opts.progress(t("progressMerge", d, n), d, n, "build") })
          : ok[0].value;
      const pdf = await blobToDataUrl(new Blob([bytes], { type: "application/pdf" }));
      await openPrintPage({ mode: "pdf", pdf });
    } else {
      const results = await EtaApi.pool(uuids, opts.concurrency, (u) => EtaExport.fetchDetails(u, opts.source, opts), {
        signal: opts.signal,
        onProgress: (d, n) => opts.progress(t("progressDetails", d, n), d, n, "details"),
      });
      const records = results
        .filter((r) => !r.error)
        .map((r) => {
          const base = EtaModel.normalizeSummary(r.value.meta, "");
          base.uuid = base.uuid || r.item;
          return EtaModel.normalizeDocument(r.value.document, base);
        });
      if (!records.length) throw new Error(results[0].error.message);
      opts.progress(t("progressBuild"), 1, 1, "build");
      await openPrintPage({ mode: "layout", records: EtaModel.annotate(records) });
    }
    return { count: uuids.length, missing };
  }

  return { print, isUuid };
})();
