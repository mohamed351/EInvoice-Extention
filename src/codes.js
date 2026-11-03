// Item codes (EGS / GS1) registered by the taxpayer, and the invoices that use
// a chosen code in a date range.
const EtaCodes = (() => {
  const t = EtaI18n.t;
  const P = (o, ...k) => EtaModel.pick(o, ...k);

  // One code-usage row from the portal, whatever its exact field names.
  function normalize(row) {
    const type = String(P(row, "codeTypeName", "codeType", "codeTypeNamePrimaryLang", "codeTypeCode") || "").toUpperCase();
    return {
      type: type.includes("GS1") ? "GS1" : type.includes("EGS") ? "EGS" : type,
      itemCode: String(P(row, "itemCode", "codeLookupValue", "code", "itemCodeValue") || ""),
      nameEn: P(row, "codeNamePrimaryLang", "codeName", "namePrimaryLang") || "",
      nameAr: P(row, "codeNameSecondaryLang", "nameSecondaryLang") || "",
      descriptionEn: P(row, "descriptionPrimaryLang", "description") || "",
      descriptionAr: P(row, "descriptionSecondaryLang") || "",
      parentCode: String(P(row, "parentItemCode", "parentCodeLookupValue", "parentCode", "gpcCode") || ""),
      parentName: P(row, "parentCodeNamePrimaryLang", "parentCodeNameSecondaryLang", "parentCodeName") || "",
      activeFrom: P(row, "activeFrom", "activeFromDate", "requestCreationDateTimeUtc") || "",
      activeTo: P(row, "activeTo", "activeToDate") || "",
      status: P(row, "status", "statusName", "codeUsageStatus") || "",
      active: P(row, "active", "isActive") !== false,
      requestId: P(row, "codeUsageRequestID", "codeUsageRequestId", "requestId", "id") || "",
    };
  }

  // opts: { type: "" | "EGS" | "GS1", activeOnly, signal, progress }
  async function list(opts) {
    const rows = await EtaApi.codeUsages({
      signal: opts.signal,
      onPage: (p, total, n) => opts.progress(t("progressCodes", p, total, n), p, total, "search"),
    });
    const seen = new Set();
    return rows
      .map(normalize)
      .filter((c) => c.itemCode && !seen.has(c.type + c.itemCode) && seen.add(c.type + c.itemCode))
      .filter((c) => !opts.type || c.type === opts.type)
      .filter((c) => !opts.activeOnly || c.active);
  }

  const COLUMNS = [
    ["codeType", (c) => c.type],
    ["itemCode", (c) => c.itemCode],
    ["codeNameEn", (c) => c.nameEn],
    ["codeNameAr", (c) => c.nameAr],
    ["codeDescEn", (c) => c.descriptionEn],
    ["codeDescAr", (c) => c.descriptionAr],
    ["codeParent", (c) => c.parentCode],
    ["codeParentName", (c) => c.parentName],
    ["codeFrom", (c) => EtaModel.toDate(c.activeFrom), "date"],
    ["codeTo", (c) => EtaModel.toDate(c.activeTo), "date"],
    ["codeStatus", (c) => c.status],
    ["codeActive", (c) => (c.active ? t("yes") : t("no"))],
  ];

  function excel(codes, lang) {
    return EtaWorkbook.saveTables(
      [{ key: "codes", name: t("codesSheet"), columns: COLUMNS.map(([k, , f]) => ({ header: t(k), format: f || "text" })), rows: codes.map((c) => COLUMNS.map(([, get]) => get(c))) }],
      { lang, fileName: `ETA-codes-${new Date().toISOString().slice(0, 10)}.xlsx` }
    );
  }

  // Item codes listed on a search row, when the portal returns them.
  function summaryCodes(s) {
    const v = P(s, "invoiceLineItemCodes", "itemCodes", "lineItemCodes");
    if (!v) return null;
    return (Array.isArray(v) ? v : String(v).split(/[,;|\s]+/)).map((x) => String(x).trim().toLowerCase()).filter(Boolean);
  }

  // Invoices whose lines use any of `codes` (item code strings) in the range.
  // Returns records whose lines are limited to the matching lines, plus
  // per-invoice match totals. opts: { fromDate, toDate, direction, concurrency, signal, progress }
  async function invoices(codes, opts) {
    const want = new Set(codes.map((c) => c.toLowerCase()));
    const summaries = await EtaApi.search(
      { source: "documents", direction: opts.direction || "", status: "Valid", documentType: "", fromDate: opts.fromDate, toDate: opts.toDate },
      { signal: opts.signal, onPage: (p, total, n) => opts.progress(t("progressSearch", p, total, n), p, total, "search") }
    );
    // Narrow with the codes listed on search rows when available.
    const listed = summaries.some((s) => summaryCodes(s));
    const candidates = listed ? summaries.filter((s) => (summaryCodes(s) || []).some((c) => want.has(c))) : summaries;

    const results = await EtaApi.pool(
      candidates,
      opts.concurrency,
      (s) => EtaExport.fetchDetails(EtaModel.pick(s, "uuid", "id"), "documents", opts),
      { signal: opts.signal, onProgress: (d, n) => opts.progress(t("progressDetails", d, n), d, n, "details") }
    );
    const records = [];
    results.forEach(({ item, value, error }) => {
      if (error) return;
      const rec = EtaModel.normalizeDocument(value.document, EtaModel.normalizeSummary(item, opts.direction || ""));
      const lines = rec.lines.filter((l) => want.has(String(l.itemCode).toLowerCase()));
      if (!lines.length) return;
      rec.matchedLines = lines;
      rec.matchQty = lines.reduce((a, l) => a + l.quantity, 0);
      rec.matchNet = lines.reduce((a, l) => a + l.netTotal, 0);
      rec.matchTotal = lines.reduce((a, l) => a + l.total, 0);
      records.push(rec);
    });
    const own = EtaApi.ownTaxId();
    EtaModel.annotate(records, records.some((r) => r.issuer.id === own || r.receiver.id === own) ? own : "");
    return { records, scanned: candidates.length, listed };
  }

  // Copies of the records with only the matching lines (for Excel/dashboard).
  function onlyMatching(records) {
    return records.map((r) => Object.assign({}, r, { lines: r.matchedLines }));
  }

  return { list, excel, invoices, onlyMatching };
})();
