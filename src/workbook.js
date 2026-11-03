// Renders the invoices as a styled .xlsx with ExcelJS:
//  - every data sheet is a real Excel table (filters, banded rows, totals);
//  - the Summary sheet is an interactive dashboard: filter drop-downs
//    (period / status / direction / type) drive formula KPIs and tables over
//    a hidden data sheet, and native Excel charts read those tables, so the
//    whole page updates when a filter changes.
// ExcelJS cannot write charts, so they (and the logo) are added to the
// finished file with JSZip. Used by the content script and the dashboard.
const EtaWorkbook = (() => {
  const NAVY = "FF262E82";
  const TEAL = "FF04ADCC";
  const PALE = "FFEAF7FB";
  const GREY = "FF5B6478";
  const WHITE = "FFFFFFFF";
  const INPUT = "FFFFF7D6";
  const PALETTE = ["262E82", "04ADCC", "7B83F0", "2BC4E0", "F59E0B", "D1495B", "12805C", "8B5CF6", "64748B", "0EA5E9"];
  const DATA_SHEET = "_data";

  const FORMATS = {
    num: "#,##0.00;[Red]-#,##0.00",
    int: "#,##0",
    date: "yyyy-mm-dd",
  };

  const fill = (argb) => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
  const thin = (argb) => ({ style: "thin", color: { argb } });
  const xml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const round = (n) => Math.round(n * 100) / 100;

  function colName(n) {
    let s = "";
    for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
    return s;
  }

  function widthOf(v, format) {
    if (v == null) return 0;
    if (format === "date") return 12;
    if (format === "num") return 14;
    if (format === "link") return 18;
    if (typeof v === "object") return 14;
    return String(v).length;
  }

  function fitColumns(ws, firstCol, columns, rows) {
    columns.forEach((c, i) => {
      const sample = rows.slice(0, 300).map((r) => widthOf(r[i], c.format));
      const w = Math.max(String(c.header).length + 4, ...sample.map((n) => n + 2));
      const column = ws.getColumn(firstCol + i);
      column.width = Math.max(column.width || 0, Math.min(48, Math.max(10, w)));
    });
  }

  // Adds an Excel table at (row, col); returns { first, last, next } rows.
  function addTable(ws, name, at, columns, rows, opts) {
    ws.addTable({
      name,
      ref: ws.getCell(at.row, at.col).address,
      headerRow: true,
      totalsRow: opts.totals,
      style: { theme: opts.theme || "TableStyleMedium2", showRowStripes: true },
      columns: columns.map((c, i) => ({
        name: c.header,
        filterButton: true,
        totalsRowLabel: i === 0 ? opts.totalLabel : undefined,
        totalsRowFunction: i > 0 && c.sum ? "sum" : "none",
      })),
      rows: rows.map((r) =>
        r.map((v, i) => {
          if (v === undefined || v === "") return null;
          if (columns[i].format === "link" && typeof v === "string") {
            // Relative links (packaged PDFs) are URL-encoded per segment.
            const target = /^https?:/i.test(v) ? v : v.split("/").map(encodeURIComponent).join("/");
            return { text: columns[i].linkText || v, hyperlink: target };
          }
          return v;
        })
      ),
    });
    const first = at.row + 1;
    const last = at.row + rows.length + (opts.totals ? 1 : 0);
    columns.forEach((c, i) => {
      const fmt = FORMATS[c.format];
      for (let r = first; r <= last; r++) {
        const cell = ws.getCell(r, at.col + i);
        if (fmt) cell.numFmt = fmt;
        if (c.format === "link" && r < first + rows.length) cell.font = { color: { argb: "FF0563C1" }, underline: true };
      }
    });
    const header = ws.getRow(at.row);
    header.height = 30;
    columns.forEach((_, i) => {
      header.getCell(at.col + i).alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    });
    // Fonts are left to the table style so header/total colours stay intact.
    if (opts.totals) ws.getRow(last).font = { bold: true };
    return { first, last: first + rows.length - 1, next: last + 1 };
  }

  function dataSheet(wb, t, sheets) {
    const ws = wb.addWorksheet(t.name, {
      views: [{ state: "frozen", ySplit: 1, rightToLeft: sheets.rtl }],
      properties: { tabColor: { argb: NAVY } },
      pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    const L = EtaModel.LABELS[sheets.lang];
    const columns = t.columns.map((c) => (c.header === L.printLink ? Object.assign({ linkText: L.printLink }, c) : c));
    addTable(ws, "tbl_" + t.key, { row: 1, col: 1 }, columns, t.rows, { totals: true, totalLabel: sheets.totalLabel });
    fitColumns(ws, 1, columns, t.rows);
  }

  function rawSheet(wb, sheets, raw) {
    const keys = [...new Set(raw.flatMap((o) => Object.keys(o)))];
    if (!keys.length) return;
    const ws = wb.addWorksheet(sheets.rawName, {
      views: [{ state: "frozen", ySplit: 1, rightToLeft: sheets.rtl }],
      properties: { tabColor: { argb: "FF9AA3B8" } },
    });
    const columns = keys.map((k) => ({ header: k, format: "text" }));
    const rows = raw.map((o) =>
      keys.map((k) => {
        const v = o[k];
        if (v == null) return null;
        return typeof v === "object" ? JSON.stringify(v) : v;
      })
    );
    addTable(ws, "tbl_raw", { row: 1, col: 1 }, columns, rows, { totals: false, theme: "TableStyleLight9" });
    fitColumns(ws, 1, columns, rows);
  }

  // ---------- hidden data sheet behind the interactive summary ----------

  // Columns of the hidden sheet (signed amounts: credit notes negative).
  const DC = { month: "A", quarter: "B", status: "C", direction: "D", type: "E", partyId: "F", partyName: "G", sales: "H", discount: "I", net: "J", tax: "K", total: "L" };
  const FIRST_TAX_COL = 13; // M

  function buildData(records, lang) {
    const M = EtaModel;
    const L = M.LABELS[lang];
    const taxTypes = [...new Set(records.flatMap((r) => Object.keys(r.taxTotals || {})))].sort(
      (a, b) => parseInt(a.slice(1), 10) - parseInt(b.slice(1), 10)
    );
    const rows = records.map((r) => {
      const s = M.sign(r);
      const month = r.dateTimeIssued ? M.monthKey(r.dateTimeIssued) : "—";
      const quarter = month === "—" ? "—" : month.slice(0, 4) + "-Q" + Math.ceil(+month.slice(5) / 3);
      const cp = r.counterparty || r.receiver;
      return {
        month,
        quarter,
        status: M.statusLabel(r.status, lang) || "—",
        direction: L[r.direction] || "—",
        type: M.typeLabel(r.type, lang) || "—",
        partyId: cp.id || "—",
        partyName: cp.name || "",
        sales: round(s * r.totalSales),
        discount: round(s * (r.totalDiscount + r.totalItemsDiscount)),
        net: round(s * r.netAmount),
        tax: round(s * M.taxOf(r)),
        total: round(s * r.totalAmount),
        taxes: taxTypes.map((t) => round(s * M.num(r.taxTotals[t]))),
        last: r.dateTimeIssued,
      };
    });
    return { rows, taxTypes };
  }

  function writeDataSheet(wb, data, lists) {
    const ws = wb.addWorksheet(DATA_SHEET);
    ws.state = "hidden";
    const header = ["Month", "Quarter", "Status", "Direction", "Type", "PartyId", "PartyName", "Sales", "Discount", "Net", "Tax", "Total"].concat(
      data.taxTypes.map((t) => "Tax " + t)
    );
    ws.addRow(header);
    data.rows.forEach((d) =>
      ws.addRow([d.month, d.quarter, d.status, d.direction, d.type, String(d.partyId), d.partyName, d.sales, d.discount, d.net, d.tax, d.total].concat(d.taxes))
    );
    // Drop-down lists live to the right of the data.
    const listCol = FIRST_TAX_COL + data.taxTypes.length + 1;
    const refs = {};
    Object.keys(lists).forEach((key, i) => {
      const col = listCol + i;
      ws.getCell(1, col).value = key;
      lists[key].forEach((v, j) => (ws.getCell(j + 2, col).value = v));
      refs[key] = `'${DATA_SHEET}'!$${colName(col)}$2:$${colName(col)}$${lists[key].length + 1}`;
    });
    return refs;
  }

  // ---------- summary (dashboard) sheet ----------

  function summarySheet(wb, sheets, records, font) {
    const M = EtaModel;
    const lang = sheets.lang;
    const L = M.LABELS[lang];
    const s = sheets.summary;
    const ALL = L.all;
    const data = buildData(records, lang);
    const n = data.rows.length;

    const uniqSorted = (key, desc) => {
      const v = [...new Set(data.rows.map((d) => d[key]))].filter((x) => x !== "—").sort();
      return desc ? v.reverse() : v;
    };
    const months = uniqSorted("month");
    const lists = {
      period: [ALL].concat(uniqSorted("quarter", true), months.slice().reverse()),
      status: [ALL].concat(uniqSorted("status")),
      direction: [ALL].concat(uniqSorted("direction")),
      type: [ALL].concat(uniqSorted("type")),
    };

    const ws = wb.addWorksheet(s.name, {
      views: [{ showGridLines: false, rightToLeft: sheets.rtl }],
      properties: { tabColor: { argb: TEAL } },
      pageSetup: { orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    const COLS = 8; // B..I
    ws.getColumn(1).width = 2;
    for (let c = 2; c <= COLS + 1; c++) ws.getColumn(c).width = 16;
    ws.getColumn(2).width = 22;
    ws.getColumn(3).width = 30;

    // Banner: logo (added later as a drawing) on white, title + website.
    ws.getRow(2).height = 34;
    ws.getRow(3).height = 20;
    ws.mergeCells(2, 5, 2, COLS + 1);
    const title = ws.getCell(2, 5);
    title.value = s.title;
    title.font = { name: font, size: 20, bold: true, color: { argb: NAVY } };
    title.alignment = { vertical: "middle", horizontal: sheets.rtl ? "left" : "right" };
    ws.mergeCells(3, 5, 3, COLS + 1);
    const info = ws.getCell(3, 5);
    info.value = s.info
      .map(([k, v]) => `${k}: ${v instanceof Date ? v.toLocaleString(lang === "ar" ? "ar-EG" : "en-GB") : v}`)
      .join("   |   ");
    info.font = { name: font, size: 10, italic: true, color: { argb: GREY } };
    info.alignment = { horizontal: sheets.rtl ? "left" : "right" };
    ws.mergeCells(4, 2, 4, COLS + 1);
    const site = ws.getCell(4, 2);
    site.value = { text: EtaBrand.WEBSITE_LABEL, hyperlink: EtaBrand.WEBSITE };
    site.font = { name: font, size: 9, color: { argb: TEAL }, underline: true };
    site.alignment = { horizontal: sheets.rtl ? "right" : "left" };
    for (let c = 2; c <= COLS + 1; c++) ws.getCell(5, c).fill = fill(NAVY);
    ws.getRow(5).height = 4;

    // Filters (drop-downs).
    const FILTER_ROW = 8;
    const filterDefs = [
      ["period", lang === "ar" ? "الفترة (شهر / ربع)" : "Period (month / quarter)", 2],
      ["status", L.status, 4],
      ["direction", L.direction, 6],
      ["type", L.typeName, 8],
    ];
    ws.getCell(FILTER_ROW - 1, 2).value = lang === "ar" ? "اختر من القوائم لتحديث الأرقام والرسوم البيانية" : "Pick from the drop-downs to update the figures and charts";
    ws.getCell(FILTER_ROW - 1, 2).font = { name: font, size: 9, italic: true, color: { argb: GREY } };
    const filterCell = {};
    filterDefs.forEach(([key, label, c]) => {
      ws.mergeCells(FILTER_ROW, c, FILTER_ROW, c + 1);
      ws.mergeCells(FILTER_ROW + 1, c, FILTER_ROW + 1, c + 1);
      const l = ws.getCell(FILTER_ROW, c);
      l.value = label;
      l.font = { name: font, size: 9, bold: true, color: { argb: GREY } };
      const v = ws.getCell(FILTER_ROW + 1, c);
      v.value = ALL;
      v.font = { name: font, size: 12, bold: true, color: { argb: NAVY } };
      v.fill = fill(INPUT);
      v.alignment = { horizontal: "center", vertical: "middle" };
      v.border = { top: thin(TEAL), bottom: thin(TEAL), left: thin(TEAL), right: thin(TEAL) };
      ws.getCell(FILTER_ROW + 1, c + 1).border = { top: thin(TEAL), bottom: thin(TEAL), right: thin(TEAL), left: thin(TEAL) };
      filterCell[key] = "$" + colName(c) + "$" + (FILTER_ROW + 1);
    });
    ws.getRow(FILTER_ROW + 1).height = 24;

    // Criteria for SUMIFS/COUNTIFS. "*" matches every (non-empty) text value.
    const D = (col) => `'${DATA_SHEET}'!$${col}$2:$${col}$${n + 1}`;
    const isQ = `ISNUMBER(SEARCH("-Q",${filterCell.period}))`;
    const crit = {
      period: [
        `${D(DC.month)},IF(OR(${filterCell.period}="${ALL}",${isQ}),"*",${filterCell.period})`,
        `${D(DC.quarter)},IF(${isQ},${filterCell.period},"*")`,
      ],
      status: [`${D(DC.status)},IF(${filterCell.status}="${ALL}","*",${filterCell.status})`],
      direction: [`${D(DC.direction)},IF(${filterCell.direction}="${ALL}","*",${filterCell.direction})`],
      type: [`${D(DC.type)},IF(${filterCell.type}="${ALL}","*",${filterCell.type})`],
    };
    const pairs = (skip, extra) =>
      Object.keys(crit)
        .filter((k) => k !== skip)
        .flatMap((k) => crit[k])
        .concat(extra || [])
        .join(",");
    const sumF = (col, skip, extra) => `SUMIFS(${D(col)},${pairs(skip, extra)})`;
    const countF = (skip, extra) => `COUNTIFS(${pairs(skip, extra)})`;

    // Cached results (shown before Excel recalculates) = the "All" view.
    const total = (key, filterFn) => round(data.rows.filter(filterFn || (() => true)).reduce((a, d) => a + d[key], 0));

    // KPI cards.
    let row = FILTER_ROW + 3;
    const kpis = [
      [L.documents, { formula: countF(), result: n }, "int"],
      [L.sales, { formula: sumF(DC.sales), result: total("sales") }, "num"],
      [L.discounts, { formula: sumF(DC.discount), result: total("discount") }, "num"],
      [L.net, { formula: sumF(DC.net), result: total("net") }, "num"],
      [L.tax, { formula: sumF(DC.tax), result: total("tax") }, "num"],
      [L.total, { formula: sumF(DC.total), result: total("total") }, "num"],
    ];
    const kpiCells = [];
    kpis.forEach(([label, value, format], i) => {
      const r = row + Math.floor(i / 4) * 3;
      const c = 2 + (i % 4) * 2;
      ws.mergeCells(r, c, r, c + 1);
      ws.mergeCells(r + 1, c, r + 1, c + 1);
      const lc = ws.getCell(r, c);
      lc.value = label;
      lc.font = { name: font, size: 10, bold: true, color: { argb: WHITE } };
      lc.fill = fill(i % 2 ? TEAL : NAVY);
      lc.alignment = { horizontal: "center", vertical: "middle" };
      const vc = ws.getCell(r + 1, c);
      vc.value = value;
      vc.numFmt = FORMATS[format];
      vc.font = { name: font, size: 16, bold: true, color: { argb: NAVY } };
      vc.fill = fill(PALE);
      vc.alignment = { horizontal: "center", vertical: "middle" };
      ws.getRow(r).height = 20;
      ws.getRow(r + 1).height = 32;
      kpiCells.push(vc.address);
    });
    // Average per document, from the two cards above.
    {
      const i = kpis.length;
      const r = row + Math.floor(i / 4) * 3;
      const c = 2 + (i % 4) * 2;
      ws.mergeCells(r, c, r, c + 1);
      ws.mergeCells(r + 1, c, r + 1, c + 1);
      const lc = ws.getCell(r, c);
      lc.value = L.average;
      lc.font = { name: font, size: 10, bold: true, color: { argb: WHITE } };
      lc.fill = fill(TEAL);
      lc.alignment = { horizontal: "center", vertical: "middle" };
      const vc = ws.getCell(r + 1, c);
      vc.value = { formula: `IFERROR(${kpiCells[5]}/${kpiCells[0]},0)`, result: n ? round(total("total") / n) : 0 };
      vc.numFmt = FORMATS.num;
      vc.font = { name: font, size: 16, bold: true, color: { argb: NAVY } };
      vc.fill = fill(PALE);
      vc.alignment = { horizontal: "center", vertical: "middle" };
    }
    row += Math.ceil((kpis.length + 1) / 4) * 3;

    ws.mergeCells(row, 2, row, COLS + 1);
    const note = ws.getCell(row, 2);
    note.value = s.note;
    note.font = { name: font, size: 9, italic: true, color: { argb: GREY } };
    row += 2;

    // Chart area (charts are anchored here after the file is written).
    const CHART_H = 17;
    const chartRows = { first: row };
    row += 4 * (CHART_H + 1) + 1;

    // ---- formula tables ----
    const col = (key, format, sum) => ({ header: L[key], format, sum: !!sum });
    const groupCols = (first) => [col(first, "text"), col("count", "int", true), col("net", "num", true), col("tax", "num", true), col("total", "num", true)];
    const tables = {};
    const section = (key, name, columns, rowsFn, opts) => {
      ws.mergeCells(row, 2, row, COLS + 1);
      const h = ws.getCell(row, 2);
      h.value = name;
      h.font = { name: font, size: 13, bold: true, color: { argb: NAVY } };
      h.border = { bottom: { style: "medium", color: { argb: TEAL } } };
      ws.getRow(row).height = 22;
      const top = row + 1;
      const rows = rowsFn(top + 1);
      if (!rows.length) {
        row = top + 1;
        return;
      }
      const placed = addTable(ws, "tbl_" + key, { row: top, col: 2 }, columns, rows, {
        totals: !(opts && opts.noTotals),
        totalLabel: sheets.totalLabel,
        theme: "TableStyleMedium9",
      });
      tables[key] = placed;
      row = placed.next + 1;
    };

    // A grouped table whose key column is matched against one data column.
    const grouped = (key, name, labelKey, dataCol, skip, values) =>
      section(key, name, groupCols(labelKey), (firstRow) =>
        values.map((v, i) => {
          const r = firstRow + i;
          const match = [`${D(dataCol)},$B$${r}`];
          const own = (d) => d[Object.keys(DC).find((k) => DC[k] === dataCol)] === v;
          return [
            v,
            { formula: countF(skip, match), result: data.rows.filter(own).length },
            { formula: sumF(DC.net, skip, match), result: total("net", own) },
            { formula: sumF(DC.tax, skip, match), result: total("tax", own) },
            { formula: sumF(DC.total, skip, match), result: total("total", own) },
          ];
        })
      );

    grouped("byMonth", L.byMonth, "month", DC.month, "period", months);
    grouped("byType", L.byType, "typeName", DC.type, "type", uniqSorted("type"));
    grouped("byStatus", L.byStatus, "status", DC.status, "status", uniqSorted("status"));
    grouped("byDirection", L.byDirection, "direction", DC.direction, "direction", uniqSorted("direction"));

    section("byTaxType", L.byTaxType, [col("taxType", "text"), col("amount", "num", true)], () =>
      data.taxTypes.map((t, i) => {
        const c = colName(FIRST_TAX_COL + i);
        return [M.taxLabel(t, lang), { formula: sumF(c), result: round(data.rows.reduce((a, d) => a + d.taxes[i], 0)) }];
      })
    );

    const parties = new Map();
    data.rows.forEach((d) => {
      if (d.partyId === "—") return;
      const g = parties.get(d.partyId) || { id: d.partyId, name: d.partyName, total: 0, last: "" };
      g.total += d.total;
      if ((d.last || "") > g.last) g.last = d.last;
      parties.set(d.partyId, g);
    });
    const partyList = [...parties.values()].sort((a, b) => Math.abs(b.total) - Math.abs(a.total)).slice(0, 200);
    section(
      "counterparties",
      L.counterparties,
      [col("taxId", "text"), col("name", "text"), col("count", "int", true), col("net", "num", true), col("tax", "num", true), col("total", "num", true), col("lastDocument", "date")],
      (firstRow) =>
        partyList.map((g, i) => {
          const r = firstRow + i;
          const match = [`${D(DC.partyId)},$B$${r}`];
          const own = (d) => d.partyId === g.id;
          return [
            g.id,
            g.name,
            { formula: countF(null, match), result: data.rows.filter(own).length },
            { formula: sumF(DC.net, null, match), result: total("net", own) },
            { formula: sumF(DC.tax, null, match), result: total("tax", own) },
            { formula: sumF(DC.total, null, match), result: total("total", own) },
            M.toDate(g.last),
          ];
        })
    );

    const items = M.aggregate(records).byItem.slice(0, 20);
    section(
      "topItems",
      L.topItems,
      [col("itemCode", "text"), col("description", "text"), col("quantity", "num"), col("total", "num")],
      () => items.map((g) => [g.key, g.description, round(g.quantity), round(g.total)]),
      { noTotals: true }
    );

    // Hidden data sheet + drop-downs.
    const refs = writeDataSheet(wb, data, lists);
    filterDefs.forEach(([key]) => {
      const cell = ws.getCell(filterCell[key].replace(/\$/g, ""));
      cell.dataValidation = {
        type: "list",
        allowBlank: false,
        formulae: [refs[key]],
        showErrorMessage: true,
        errorTitle: L[key] || key,
        error: lang === "ar" ? "اختر قيمة من القائمة" : "Pick a value from the list",
      };
    });

    // Chart specs (ranges point at the formula tables above).
    const sheetRef = `'${s.name.replace(/'/g, "''")}'`;
    const rng = (t, colLetter, maxRows) => {
      const last = maxRows ? Math.min(t.last, t.first + maxRows - 1) : t.last;
      return `${sheetRef}!$${colLetter}$${t.first}:$${colLetter}$${last}`;
    };
    const charts = [];
    const at = (slot, half) => {
      const r0 = chartRows.first - 1 + slot * (CHART_H + 1);
      return half === undefined ? { c0: 1, r0, c1: COLS + 1, r1: r0 + CHART_H } : { c0: half ? 5 : 1, r0, c1: half ? COLS + 1 : 5, r1: r0 + CHART_H };
    };
    const tl = (k) => k && k.last >= k.first;
    if (tl(tables.byMonth))
      charts.push({ kind: "col", stacked: true, title: L.byMonth, anchor: at(0), cat: rng(tables.byMonth, "B"),
        series: [{ name: L.net, ref: rng(tables.byMonth, "D"), color: PALETTE[0] }, { name: L.tax, ref: rng(tables.byMonth, "E"), color: PALETTE[1] }] });
    if (tl(tables.byTaxType))
      charts.push({ kind: "doughnut", title: L.byTaxType, anchor: at(1, 0), cat: rng(tables.byTaxType, "B"), points: tables.byTaxType.last - tables.byTaxType.first + 1,
        series: [{ name: L.amount, ref: rng(tables.byTaxType, "C") }] });
    if (tl(tables.byStatus))
      charts.push({ kind: "doughnut", title: L.byStatus, anchor: at(1, 1), cat: rng(tables.byStatus, "B"), points: tables.byStatus.last - tables.byStatus.first + 1,
        series: [{ name: L.count, ref: rng(tables.byStatus, "C") }] });
    if (tl(tables.counterparties))
      charts.push({ kind: "bar", title: L.counterparties + " (Top 10)", anchor: at(2), cat: rng(tables.counterparties, "C", 10),
        series: [{ name: L.total, ref: rng(tables.counterparties, "G", 10), color: PALETTE[0] }] });
    if (tl(tables.byType))
      charts.push({ kind: "col", title: L.byType, anchor: at(3, 0), cat: rng(tables.byType, "B"),
        series: [{ name: L.total, ref: rng(tables.byType, "F"), color: PALETTE[2] }] });
    if (tl(tables.byDirection))
      charts.push({ kind: "doughnut", title: L.byDirection, anchor: at(3, 1), cat: rng(tables.byDirection, "B"), points: tables.byDirection.last - tables.byDirection.first + 1,
        series: [{ name: L.total, ref: rng(tables.byDirection, "F") }] });
    return { charts, sheetName: s.name };
  }

  // ---------- DrawingML (charts + logo) ----------

  function titleXml(text) {
    return `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1200" b="1"><a:solidFill><a:srgbClr val="262E82"/></a:solidFill></a:defRPr></a:pPr><a:r><a:rPr lang="en-US" sz="1200" b="1"><a:solidFill><a:srgbClr val="262E82"/></a:solidFill></a:rPr><a:t>${xml(text)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`;
  }

  const solid = (hex) => `<c:spPr><a:solidFill><a:srgbClr val="${hex}"/></a:solidFill></c:spPr>`;

  function chartXml(spec) {
    let plot;
    if (spec.kind === "doughnut") {
      const s = spec.series[0];
      const dpts = Array.from({ length: spec.points }, (_, i) =>
        `<c:dPt><c:idx val="${i}"/><c:bubble3D val="0"/><c:spPr><a:solidFill><a:srgbClr val="${PALETTE[i % PALETTE.length]}"/></a:solidFill><a:ln w="12700"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:ln></c:spPr></c:dPt>`
      ).join("");
      plot = `<c:doughnutChart><c:varyColors val="1"/>
        <c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:v>${xml(s.name)}</c:v></c:tx>${dpts}
          <c:dLbls><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr><c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="900" b="1"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr><c:showLegendKey val="0"/><c:showVal val="0"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="1"/><c:showBubbleSize val="0"/><c:showLeaderLines val="0"/></c:dLbls>
          <c:cat><c:strRef><c:f>${xml(spec.cat)}</c:f></c:strRef></c:cat><c:val><c:numRef><c:f>${xml(s.ref)}</c:f></c:numRef></c:val></c:ser>
        <c:firstSliceAng val="0"/><c:holeSize val="58"/></c:doughnutChart>`;
    } else {
      const horizontal = spec.kind === "bar";
      const sers = spec.series
        .map((s, i) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx><c:v>${xml(s.name)}</c:v></c:tx>${solid(s.color)}<c:invertIfNegative val="0"/>
          <c:cat><c:strRef><c:f>${xml(spec.cat)}</c:f></c:strRef></c:cat><c:val><c:numRef><c:f>${xml(s.ref)}</c:f></c:numRef></c:val></c:ser>`)
        .join("");
      const axisText = `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="900"><a:solidFill><a:srgbClr val="5B6478"/></a:solidFill></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`;
      const noLine = `<c:spPr><a:ln><a:noFill/></a:ln></c:spPr>`;
      plot = `<c:barChart><c:barDir val="${horizontal ? "bar" : "col"}"/><c:grouping val="${spec.stacked ? "stacked" : "clustered"}"/><c:varyColors val="0"/>${sers}
          <c:gapWidth val="${horizontal ? 50 : 70}"/>${spec.stacked ? '<c:overlap val="100"/>' : ""}<c:axId val="5001"/><c:axId val="5002"/></c:barChart>
        <c:catAx><c:axId val="5001"/><c:scaling><c:orientation val="${horizontal ? "maxMin" : "minMax"}"/></c:scaling><c:delete val="0"/><c:axPos val="${horizontal ? "l" : "b"}"/><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>${noLine}${axisText}<c:crossAx val="5002"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>
        <c:valAx><c:axId val="5002"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${horizontal ? "b" : "l"}"/><c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="E4E7EF"/></a:solidFill></a:ln></c:spPr></c:majorGridlines><c:numFmt formatCode="#,##0" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>${noLine}${axisText}<c:crossAx val="5001"/><c:crosses val="${horizontal ? "autoZero" : "autoZero"}"/><c:crossBetween val="between"/></c:valAx>`;
    }
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<c:roundedCorners val="0"/>
<c:chart>${titleXml(spec.title)}<c:autoTitleDeleted val="0"/>
<c:plotArea><c:layout/>${plot}<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr></c:plotArea>
<c:legend><c:legendPos val="${spec.kind === "doughnut" ? "r" : "b"}"/><c:overlay val="0"/></c:legend>
<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>
<c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="D9DEE8"/></a:solidFill></a:ln></c:spPr>
</c:chartSpace>`;
  }

  function anchorXml(a, inner) {
    return `<xdr:twoCellAnchor editAs="oneCell"><xdr:from><xdr:col>${a.c0}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${a.r0}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>${a.c1}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${a.r1}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>${inner}<xdr:clientData/></xdr:twoCellAnchor>`;
  }

  // Adds the charts and the logo to the summary sheet of a written workbook.
  async function addDrawing(buffer, summary, logo) {
    if (!summary.charts.length && !logo) return buffer;
    const zip = await JSZip.loadAsync(buffer);
    const read = (p) => zip.file(p).async("string");

    // Locate the summary sheet's part through workbook.xml + its rels.
    const wbXml = await read("xl/workbook.xml");
    const wbRels = await read("xl/_rels/workbook.xml.rels");
    const sheetTag = [...wbXml.matchAll(/<sheet\b[^>]*>/g)].map((m) => m[0]).find((t) => t.includes(`name="${xml(summary.sheetName)}"`));
    const rid = sheetTag && sheetTag.match(/r:id="([^"]+)"/)[1];
    const target = rid && wbRels.match(new RegExp(`<Relationship[^>]*Id="${rid}"[^>]*>`))[0].match(/Target="([^"]+)"/)[1];
    if (!target) return buffer;
    const sheetPath = "xl/" + target.replace(/^\/?xl\//, "").replace(/^\.\//, "");
    const sheetFile = sheetPath.split("/").pop();
    const relsPath = sheetPath.replace(sheetFile, "_rels/" + sheetFile + ".rels");

    const free = (prefix, ext) => {
      let i = 1;
      while (zip.file(`${prefix}${i}${ext}`)) i++;
      return i;
    };
    const drawingNo = free("xl/drawings/drawing", ".xml");
    const drawRels = [];
    const anchors = [];
    let shapeId = 2;
    const overrides = [`<Override PartName="/xl/drawings/drawing${drawingNo}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`];

    if (logo) {
      const mediaNo = free("xl/media/eta-logo", ".png");
      zip.file(`xl/media/eta-logo${mediaNo}.png`, logo);
      drawRels.push(`<Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/eta-logo${mediaNo}.png"/>`);
      // 497x96 logo, 0.5" high.
      anchors.push(`<xdr:oneCellAnchor><xdr:from><xdr:col>1</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>38100</xdr:rowOff></xdr:from><xdr:ext cx="2367000" cy="457200"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${shapeId++}" name="Logo"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rIdLogo"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2367000" cy="457200"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`);
    }

    let chartNo = free("xl/charts/chart", ".xml");
    summary.charts.forEach((spec, i) => {
      const no = chartNo++;
      zip.file(`xl/charts/chart${no}.xml`, chartXml(spec));
      overrides.push(`<Override PartName="/xl/charts/chart${no}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`);
      drawRels.push(`<Relationship Id="rIdChart${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart${no}.xml"/>`);
      anchors.push(anchorXml(spec.anchor, `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${shapeId++}" name="Chart ${i + 1}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rIdChart${i + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame>`));
    });

    zip.file(
      `xl/drawings/drawing${drawingNo}.xml`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${anchors.join("")}</xdr:wsDr>`
    );
    zip.file(
      `xl/drawings/_rels/drawing${drawingNo}.xml.rels`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${drawRels.join("")}</Relationships>`
    );

    // Sheet -> drawing relationship.
    const drawingRel = `<Relationship Id="rIdEtaDrawing" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${drawingNo}.xml"/>`;
    if (zip.file(relsPath)) {
      zip.file(relsPath, (await read(relsPath)).replace("</Relationships>", drawingRel + "</Relationships>"));
    } else {
      zip.file(relsPath, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${drawingRel}</Relationships>`);
    }

    // <drawing> must come before legacyDrawing / tableParts / extLst.
    let sheetXml = await read(sheetPath);
    if (!/xmlns:r=/.test(sheetXml.slice(0, 600)))
      sheetXml = sheetXml.replace("<worksheet ", '<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ');
    const tag = '<drawing r:id="rIdEtaDrawing"/>';
    const before = ["<legacyDrawing", "<legacyDrawingHF", "<picture", "<oleObjects", "<controls", "<webPublishItems", "<tableParts", "<extLst", "</worksheet>"]
      .map((t) => sheetXml.indexOf(t))
      .filter((i) => i >= 0);
    const at = Math.min(...before);
    sheetXml = sheetXml.slice(0, at) + tag + sheetXml.slice(at);
    zip.file(sheetPath, sheetXml);

    let types = await read("[Content_Types].xml");
    if (logo && !/Extension="png"/i.test(types))
      types = types.replace("<Default ", '<Default Extension="png" ContentType="image/png"/><Default ');
    types = types.replace("</Types>", overrides.join("") + "</Types>");
    zip.file("[Content_Types].xml", types);

    return zip.generateAsync({ type: "arraybuffer", compression: "DEFLATE" });
  }

  // Returns an ArrayBuffer with the .xlsx file.
  // opts: { lang, raw, columns, lines, negativeCredit, logo (ArrayBuffer) }
  async function build(records, opts = {}) {
    const sheets = EtaModel.toSheets(records, opts.lang, opts);
    const font = sheets.rtl ? "Arial" : "Calibri";
    const wb = new ExcelJS.Workbook();
    wb.creator = "ETA Invoicing Helper · Arab Computers";
    wb.company = "Arab Computers";
    wb.created = new Date();
    // Formulas are written with cached "All" results; recalc on open.
    wb.calcProperties.fullCalcOnLoad = true;
    const annotated = EtaModel.annotate(records.map((r) => Object.assign({}, r)));
    // Also creates the hidden data sheet (second tab, invisible).
    const summary = summarySheet(wb, sheets, annotated, font);
    sheets.tables.forEach((t) => dataSheet(wb, t, sheets));
    if (opts.raw && opts.raw.length) rawSheet(wb, sheets, opts.raw);
    const buffer = await wb.xlsx.writeBuffer();
    return addDrawing(buffer, summary, opts.logo);
  }

  async function save(records, opts) {
    download(await build(records, opts), opts.fileName);
  }

  // A plain workbook of styled tables, one sheet each.
  // tables: [{ key, name, columns: [{ header, format }], rows }]; opts: { lang, fileName }
  async function saveTables(tables, opts) {
    const wb = new ExcelJS.Workbook();
    wb.creator = "ETA Invoicing Helper · Arab Computers";
    tables.forEach((tb) => {
      const ws = wb.addWorksheet(tb.name, {
        views: [{ state: "frozen", ySplit: 1, rightToLeft: opts.lang === "ar" }],
        properties: { tabColor: { argb: NAVY } },
      });
      if (!tb.rows.length) return;
      addTable(ws, "tbl_" + tb.key, { row: 1, col: 1 }, tb.columns, tb.rows, { totals: false });
      fitColumns(ws, 1, tb.columns, tb.rows);
    });
    download(await wb.xlsx.writeBuffer(), opts.fileName);
  }

  function download(buffer, fileName) {
    const blob = new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  return { build, save, saveTables };
})();
