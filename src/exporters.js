// Loads invoices for the chosen scope and turns them into files.
const EtaExport = (() => {
  // source:uuid -> { meta, document }; survives between exports in the same tab.
  const detailsCache = new Map();
  const NOT_VALID = ["Rejected", "Cancelled", "Invalid"];

  function matchesCounterparty(rec, query) {
    if (!query) return true;
    const q = query.trim().toLowerCase();
    return [rec.issuer, rec.receiver].some(
      (p) => p.id.toLowerCase() === q || (q.length > 2 && p.name.toLowerCase().includes(q))
    );
  }

  async function fetchDetails(uuid, source, ctx) {
    const key = source + ":" + uuid;
    if (!detailsCache.has(key)) detailsCache.set(key, await EtaApi.details(uuid, source, { signal: ctx.signal }));
    return detailsCache.get(key);
  }

  // ctx: { scope: "filters" | "portal" | "page" | "selected" | "uuids",
  //        filters, uuids, counterparty, ignoreInvalid, needDetails,
  //        concurrency, signal, progress(text, done, total) }
  // Returns { records, raw: Map(uuid -> details), summaries, failed, source }
  async function load(ctx) {
    const raw = new Map();
    const failed = [];
    const portal = EtaPortal.last();
    const source = ["portal", "page"].includes(ctx.scope) && portal ? portal.kind : ctx.filters.source;
    let summaries = [];
    let records;

    if (ctx.scope === "selected" || ctx.scope === "uuids") {
      const uuids = ctx.uuids || [];
      if (!uuids.length) throw new Error(EtaI18n.t("errNoUuids"));
      const results = await EtaApi.pool(uuids, ctx.concurrency, (uuid) => fetchDetails(uuid, source, ctx), {
        signal: ctx.signal,
        onProgress: (d, t) => ctx.progress(EtaI18n.t("progressDetails", d, t), d, t, "details"),
      });
      records = [];
      results.forEach(({ item, value, error }) => {
        if (error) return failed.push({ uuid: item, error: error.message });
        raw.set(item, value);
        const base = EtaModel.normalizeSummary(value.meta, "");
        base.uuid = base.uuid || item;
        records.push(EtaModel.normalizeDocument(value.document, base));
        summaries.push(value.meta);
      });
    } else {
      if (ctx.scope === "page") {
        if (!portal) throw new Error(EtaI18n.t("errNoPortalSearch"));
        summaries = portal.rows.slice();
      } else if (ctx.scope === "portal") {
        if (!portal) throw new Error(EtaI18n.t("errNoPortalSearch"));
        summaries = await EtaApi.searchUrl(portal.url, {
          signal: ctx.signal,
          onPage: (p, t, n) => ctx.progress(EtaI18n.t("progressSearch", p, t, n), p, t, "search"),
        });
      } else {
        summaries = await EtaApi.search(ctx.filters, {
          signal: ctx.signal,
          onPage: (p, t, n) => ctx.progress(EtaI18n.t("progressSearch", p, t, n), p, t, "search"),
        });
      }
      // The portal's own search URL usually names the direction too.
      let direction = ctx.scope === "filters" ? ctx.filters.direction : "";
      if (portal && ctx.scope !== "filters") {
        const u = new URL(portal.url);
        const key = [...u.searchParams.keys()].find((k) => /direction/i.test(k));
        const v = key ? u.searchParams.get(key).toLowerCase() : "";
        direction = v === "sent" || v === "received" ? v : "";
      }
      records = summaries
        .map((s) => EtaModel.normalizeSummary(s, direction))
        .filter((r) => matchesCounterparty(r, ctx.counterparty));

      if (ctx.needDetails && records.length) {
        const results = await EtaApi.pool(records, ctx.concurrency, (rec) => fetchDetails(rec.uuid, source, ctx), {
          signal: ctx.signal,
          onProgress: (d, t) => ctx.progress(EtaI18n.t("progressDetails", d, t), d, t, "details"),
        });
        records = results.map(({ item, value, error }) => {
          if (error) {
            failed.push({ uuid: item.uuid, error: error.message });
            return item;
          }
          raw.set(item.uuid, value);
          // Details carry longId and status too; keep the summary's where set.
          const base = Object.assign(item, { longId: item.longId || EtaModel.pick(value.meta, "longId") || "" });
          return EtaModel.normalizeDocument(value.document, base);
        });
      }
    }

    if (ctx.ignoreInvalid) records = records.filter((r) => !NOT_VALID.includes(r.status));
    const kept = new Set(records.map((r) => r.uuid));
    summaries = summaries.filter((s) => kept.has(EtaModel.pick(s, "uuid", "id")));
    // Use the signed-in taxpayer as "us" when it appears on these documents.
    const own = EtaApi.ownTaxId();
    const ownHint = records.some((r) => r.issuer.id === own || r.receiver.id === own) ? own : "";
    return { records: EtaModel.annotate(records, ownHint), raw, summaries, failed, source };
  }

  // ---------- helpers ----------

  function saveBlob(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  function stamp() {
    return new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
  }

  function sanitize(name) {
    return String(name)
      // # and % also go: they break the relative links in packaged files.
      .replace(/[\\/:*?"<>|#%\u0000-\u001f]/g, "_")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120);
  }

  // File-name parts, in the order they appear in the name.
  const NAME_PARTS = {
    internalId: (r) => r.internalId,
    uuid: (r) => r.uuid,
    date: (r) => (r.dateTimeIssued || "").slice(0, 10),
    docType: (r) => EtaModel.TYPE_NAMES[r.type] || r.type,
    sellerName: (r) => r.issuer.name,
    sellerId: (r) => r.issuer.id,
    buyerName: (r) => r.receiver.name,
    buyerId: (r) => r.receiver.id,
    purchaseOrder: (r) => r.purchaseOrderReference,
    salesOrder: (r) => r.salesOrderReference,
  };

  // naming: { parts: [keys of NAME_PARTS], folderSeller, folderBuyer }
  function uniqueNamer(naming) {
    const used = new Map();
    const parts = Object.keys(NAME_PARTS).filter((k) => naming.parts.includes(k));
    return (rec, ext) => {
      const base = sanitize(parts.map((k) => NAME_PARTS[k](rec)).filter(Boolean).join("_")) || rec.uuid;
      const folder =
        (naming.folderSeller ? sanitize(rec.issuer.name || rec.issuer.id || "_") + "/" : "") +
        (naming.folderBuyer ? sanitize(rec.receiver.name || rec.receiver.id || "_") + "/" : "");
      const key = (folder + base).toLowerCase();
      const n = used.get(key) || 0;
      used.set(key, n + 1);
      return folder + (n ? `${base} (${n + 1})` : base) + ext;
    };
  }

  function failureReport(failed) {
    if (!failed.length) return "";
    return "\nFailed:\n" + failed.map((f) => `${f.uuid}: ${f.error}`).join("\n");
  }

  // ---------- exporters ----------

  // opts: { lang, columns, lines, negativeCredit }
  async function excel(data, opts) {
    return EtaWorkbook.save(
      data.records,
      Object.assign({}, opts, {
        logo: await extensionBytes("icons/brand-logo.png"),
        raw: data.summaries,
        fileName: `${opts.lang === "ar" ? "فواتير-ETA" : "ETA-invoices"}-${stamp()}.xlsx`,
      })
    );
  }

  // opts: { naming, merge, concurrency, signal, progress }
  async function pdfs(data, opts) {
    const records = data.records.filter((r) => r.kind !== "receipt" && data.source !== "receipts");
    if (!records.length) throw new Error(EtaI18n.t("errNoPdf"));
    const results = await EtaApi.pool(records, opts.concurrency, (rec) => EtaApi.pdf(rec.uuid, { signal: opts.signal }), {
      signal: opts.signal,
      onProgress: (d, t) => opts.progress(EtaI18n.t("progressPdf", d, t), d, t, "files"),
    });
    const ok = results.filter((r) => !r.error);
    const failed = results.filter((r) => r.error).map((r) => ({ uuid: r.item.uuid, error: r.error.message }));
    if (!ok.length) throw new Error(EtaI18n.t("errNoPdfDownloaded") + failureReport(failed));

    if (opts.merge) {
      const bytes = await EtaPdf.merge(
        ok.map((r) => r.value),
        {
          progress: (d, n) => opts.progress(EtaI18n.t("progressMerge", d, n), d, n, "build"),
          onError: (i, e) => failed.push({ uuid: ok[i].item.uuid, error: "merge: " + e.message }),
        }
      );
      saveBlob(new Blob([bytes], { type: "application/pdf" }), `ETA-merged-${stamp()}.pdf`);
    } else {
      opts.progress(EtaI18n.t("progressZip"), 0, 0, "build");
      const zip = new JSZip();
      const nameOf = uniqueNamer(opts.naming);
      ok.forEach((r) => zip.file(nameOf(r.item, ".pdf"), r.value));
      zip.file(
        "summary.txt",
        `Download Summary\nDate: ${new Date().toLocaleString()}\nTotal: ${records.length}\nSuccess: ${ok.length}\nFailed: ${failed.length}\n${failureReport(failed)}`
      );
      saveBlob(await zip.generateAsync({ type: "blob" }), `ETA-pdfs-${stamp()}.zip`);
    }
    return { ok: ok.length, failed };
  }

  // One ZIP with json/ and xml/ folders.
  async function documents(data, naming) {
    const zip = new JSZip();
    const jsonName = uniqueNamer(naming);
    const xmlName = uniqueNamer(naming);
    let count = 0;
    data.records.forEach((rec) => {
      const entry = data.raw.get(rec.uuid);
      if (!entry || !entry.document) return;
      count++;
      zip.file("json/" + jsonName(rec, ".json"), JSON.stringify(entry.document, null, 2));
      zip.file("xml/" + xmlName(rec, ".xml"), EtaModel.toXml(entry.document));
    });
    if (!count) throw new Error(EtaI18n.t("errNoBodies"));
    saveBlob(await zip.generateAsync({ type: "blob" }), `ETA-json-xml-${stamp()}.zip`);
    return count;
  }

  // ---------- HTML viewer / dashboard ----------

  async function extensionFile(path) {
    return (await fetch(chrome.runtime.getURL(path))).text();
  }

  async function extensionBytes(path) {
    try {
      return await (await fetch(chrome.runtime.getURL(path))).arrayBuffer();
    } catch (e) {
      return null;
    }
  }

  // data: URI, so exported HTML files show the logo offline.
  async function logoDataUri() {
    const bytes = await extensionBytes("icons/brand-logo.png");
    if (!bytes) return "";
    let bin = "";
    new Uint8Array(bytes).forEach((b) => (bin += String.fromCharCode(b)));
    return "data:image/png;base64," + btoa(bin);
  }

  function inlineScript(code) {
    return code.replace(/<\/script/gi, "<\\/script");
  }

  // A single self-contained HTML file: dashboard + searchable invoice viewer.
  async function html(data, title) {
    saveBlob(new Blob([await htmlPage(data, title)], { type: "text/html" }), `ETA-invoices-${stamp()}.html`);
  }

  async function htmlPage(data, title) {
    const [css, model, brand, tax, viewer, logo] = await Promise.all([
      extensionFile("viewer/viewer.css"),
      extensionFile("viewer/model.js"),
      extensionFile("viewer/brand.js"),
      extensionFile("viewer/tax.js"),
      extensionFile("viewer/viewer.js"),
      logoDataUri(),
    ]);
    const json = JSON.stringify(data.records).replace(/</g, "\\u003c");
    const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title.replace(/</g, "&lt;")}</title>
<style>${css}</style>
</head>
<body>
<div id="app"></div>
<script>window.ETA_DATA = ${json};</script>
<script>${inlineScript(model)}</script>
<script>${inlineScript(brand)}</script>
<script>${inlineScript(tax)}</script>
<script>${inlineScript(viewer)}</script>
<script>EtaViewer.mount(document.getElementById("app"), EtaModel.annotate(window.ETA_DATA), { title: ${JSON.stringify(title)}, logo: ${JSON.stringify(logo)} });</script>
</body>
</html>`;
    return page;
  }

  // "Special" package: one ZIP with the full Excel workbook, the official PDF
  // of every invoice in pdf/, and the HTML viewer. The workbook's last column
  // and each invoice in the viewer link to its PDF with a relative path, so
  // the links work wherever the ZIP is extracted.
  // opts: { lang, columns, negativeCredit, naming, merge, concurrency, signal, progress }
  async function special(data, opts) {
    const t = EtaI18n.t;
    const zip = new JSZip();
    const failed = [];
    const withPdf = data.records.filter((r) => r.kind !== "receipt" && data.source !== "receipts");
    if (withPdf.length) {
      const results = await EtaApi.pool(withPdf, opts.concurrency, (rec) => EtaApi.pdf(rec.uuid, { signal: opts.signal }), {
        signal: opts.signal,
        onProgress: (d, n) => opts.progress(t("progressPdf", d, n), d, n, "files"),
      });
      const nameOf = uniqueNamer(Object.assign({}, opts.naming, { parts: opts.naming.parts.length ? opts.naming.parts : ["internalId"] }));
      const ok = [];
      for (const r of results) {
        if (r.error) {
          failed.push({ uuid: r.item.uuid, error: r.error.message });
          continue;
        }
        const path = "pdf/" + nameOf(r.item, ".pdf");
        zip.file(path, r.value);
        r.item.pdfFile = path;
        ok.push(r);
      }
      if (opts.merge && ok.length) {
        try {
          const bytes = await EtaPdf.merge(
            ok.map((r) => r.value),
            {
              progress: (d, n) => opts.progress(t("progressMerge", d, n), d, n, "files"),
              onError: (i, e) => failed.push({ uuid: ok[i].item.uuid, error: "merge: " + e.message }),
            }
          );
          zip.file("all-invoices.pdf", bytes);
        } catch (e) {
          failed.push({ uuid: "all-invoices.pdf", error: e.message });
        }
      }
    }

    opts.progress(t("progressExcel"), 0, 0, "build");
    const workbook = await EtaWorkbook.build(data.records, {
      lang: opts.lang,
      columns: opts.columns,
      lines: true,
      negativeCredit: opts.negativeCredit,
      raw: data.summaries,
      logo: await extensionBytes("icons/brand-logo.png"),
    });
    zip.file("invoices.xlsx", workbook);
    zip.file("invoices.html", await htmlPage(data, `ETA Invoices ${new Date().toISOString().slice(0, 10)}`));
    zip.file(
      "README.txt",
      `ETA Invoicing Helper · Arab Computers (${EtaBrand.WEBSITE_LABEL})\n\n` +
        `invoices.xlsx  - all data; the last column of the Invoices sheet opens each PDF\n` +
        `invoices.html  - searchable viewer and dashboard; each invoice ends with a link to its PDF\n` +
        `pdf/           - the official ETA PDF of every invoice\n` +
        (opts.merge ? `all-invoices.pdf - every PDF merged into one file\n` : "") +
        `\nKeep the files together (extract the whole ZIP) so the links keep working.\n` +
        `Documents: ${data.records.length}, PDFs: ${withPdf.length - failed.length}\n${failureReport(failed)}`
    );
    opts.progress(t("progressZip"), 0, 0, "build");
    saveBlob(await zip.generateAsync({ type: "blob" }), `ETA-special-${stamp()}.zip`);
    return { failed };
  }

  async function dashboard(data, title) {
    await chrome.storage.local.set({
      dashboardData: { title, createdAt: new Date().toISOString(), records: data.records },
    });
    await chrome.runtime.sendMessage({ type: "OPEN_DASHBOARD" });
  }

  return { load, excel, pdfs, documents, html, special, dashboard, saveBlob, extensionFile, logoDataUri, fetchDetails, NAME_PARTS };
})();
