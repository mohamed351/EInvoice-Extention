// Tax return worksheets built from e-invoice data:
//  - VAT return summary (Form 10): output VAT on sales, input VAT on
//    purchases, returns (credit notes) on their own line, table tax, net due.
//  - Withholding statement (Form 41): T4 amounts the taxpayer withheld from
//    suppliers, plus an appendix of amounts customers withheld from it.
// These are working papers to help fill the official forms, not the forms.
(function (root) {
  const M = root.EtaModel;

  // ETA T1 sub types -> VAT bucket.
  const VAT_BUCKETS = ["general", "otherRate", "export", "exempt", "nonTaxable"];
  function vatBucket(subType, rate) {
    const s = String(subType || "").toUpperCase();
    if (s === "V001" || s === "V002") return "export";
    if (s === "V003" || s === "V005" || s === "V006" || s === "V007" || s === "V008") return "exempt";
    if (s === "V004") return "nonTaxable";
    if (s === "V010" || (rate && Math.abs(rate - 14) > 0.001)) return "otherRate";
    return "general";
  }


  const T = {
    ar: {
      dir: "rtl",
      vatTitle: "ملخص إقرار ضريبة القيمة المضافة", vatForm: "نموذج 10",
      whtTitle: "كشف الخصم تحت حساب الضريبة", whtForm: "نموذج 41",
      taxpayer: "الممول", taxId: "الرقم الضريبي", period: "الفترة", status: "الحالة", search: "بحث",
      validOnly: "الصالحة فقط", allPeriods: "كل الفترات", generated: "تاريخ الإعداد", documents: "مستند",
      sales: "أولاً: المبيعات (ضريبة المخرجات)", purchases: "ثانياً: المشتريات (ضريبة المدخلات)",
      tableTax: "ثالثاً: ضريبة الجدول", net: "رابعاً: تسوية الضريبة",
      item: "البيان", docs: "عدد المستندات", base: "القيمة (وعاء الضريبة)", tax: "الضريبة", total: "الإجمالي",
      general: "سلع وخدمات خاضعة بالسعر العام 14%", otherRate: "سلع وخدمات خاضعة بأسعار أخرى",
      export: "صادرات (سعر صفر)", exempt: "سلع وخدمات معفاة", nonTaxable: "سلع وخدمات غير خاضعة",
      returnsSales: "يُخصم: مردودات المبيعات (إشعارات دائنة)", returnsPurchases: "يُخصم: مردودات المشتريات (إشعارات دائنة)",
      totalSales: "صافي المبيعات", totalPurchases: "صافي المشتريات",
      tableSales: "ضريبة الجدول على المبيعات", tablePurchases: "ضريبة الجدول على المشتريات",
      outputVat: "ضريبة المخرجات (بعد المردودات)", inputVat: "يُخصم: ضريبة المدخلات المحلية",
      importsVat: "يُخصم: ضريبة الواردات المسددة بالجمارك", prevCredit: "يُخصم: رصيد دائن مُرحّل من الفترة السابقة",
      tableDue: "ضريبة الجدول المستحقة (تُسدد بالإضافة لما سبق)",
      payable: "صافي ضريبة القيمة المضافة المستحقة", carried: "رصيد دائن يُرحّل للفترة التالية",
      withheldByUs: "المبالغ التي تم خصمها من المتعاملين (الموردين)",
      withheldFromUs: "ملحق للعلم (ليس جزءاً من النموذج): مبالغ خصمها العملاء منا وتُخصم من ضريبة الدخل",
      byType: "ملخص حسب طبيعة التعامل",
      serial: "م", party: "اسم المتعامل", date: "تاريخ التعامل", invoice: "رقم الفاتورة", nature: "طبيعة التعامل",
      kind: "النوع", kindWithhold: "خصم", value: "قيمة التعامل", rate: "النسبة %", withheld: "المبلغ المخصوم", none: "لا توجد مبالغ.",
      form10: "نموذج 10 · القيمة المضافة", form41: "نموذج 41 · الخصم تحت حساب الضريبة",
      noPurchases: "لا توجد فواتير مشتريات (مستلمة) صالحة في البيانات المعروضة. نموذج 41 يُعد من فواتير الموردين، لذلك صدّر الفواتير المستلمة (أو اختر الاتجاه: الكل) ثم افتح الإقرارات.",
      noT4: (p, d) => `تم فحص ${p} فاتورة مشتريات (${d} منها بتفاصيل البنود) ولا يوجد بها ضريبة خصم تحت حساب الضريبة (T4)، أي أن الموردين لم يُدرجوا خصماً في فواتيرهم خلال هذه الفترة.`,
      noT4Lines: (p, d) => `${p - d} من ${p} فاتورة مشتريات بدون تفاصيل البنود، لذلك قد لا تظهر ضريبة الخصم (T4). صدّر البيانات مع خيار "تجميع الأصناف في صفحة واحدة" ثم أعد فتح الإقرارات.`,
      print: "طباعة", csv: "نموذج 41 (CSV)", prevCreditInput: "رصيد دائن سابق", importsInput: "ضريبة الواردات (جمارك)",
      language: "English",
      noteExcluded: (n) => `تم استبعاد ${n} مستند غير صالح (مرفوض/ملغي/غير صحيح) من الإقرار.`,
      warnNoDetails: (n) => `${n} مستند بدون تفاصيل البنود، تم احتسابها بالسعر العام. صدّر مع "تجميع الأصناف" لتصنيف دقيق.`,
      warnNoDirection: (n) => `${n} مستند غير معروف الاتجاه (مبيعات أم مشتريات) ولم يُدرج.`,
      warnQuarter: "نموذج 41 يُقدَّم عن ربع سنة. اختر ربع سنة من فلتر الفترة (مثل 2026-Q4).",
      disclaimer: "ملخص استرشادي مُعدّ آلياً من بيانات الفواتير الإلكترونية للمساعدة في تعبئة النماذج الرسمية على بوابة مصلحة الضرائب، ولا يغني عنها. يُرجى مراجعته مع المحاسب قبل التقديم؛ الواردات والخدمات من الخارج والبنود غير القابلة للخصم تُضاف أو تُستبعد يدوياً.",
    },
    en: {
      dir: "ltr",
      vatTitle: "VAT Return Summary", vatForm: "Form 10",
      whtTitle: "Withholding Tax Statement", whtForm: "Form 41",
      taxpayer: "Taxpayer", taxId: "Tax ID", period: "Period", status: "Status", search: "Search",
      validOnly: "Valid only", allPeriods: "All periods", generated: "Prepared", documents: "documents",
      sales: "1. Sales (output tax)", purchases: "2. Purchases (input tax)",
      tableTax: "3. Table tax", net: "4. Tax settlement",
      item: "Item", docs: "Documents", base: "Value (tax base)", tax: "Tax", total: "Total",
      general: "Taxable at the general 14% rate", otherRate: "Taxable at other rates",
      export: "Exports (zero rated)", exempt: "Exempt goods & services", nonTaxable: "Not subject to VAT",
      returnsSales: "Less: sales returns (credit notes)", returnsPurchases: "Less: purchase returns (credit notes)",
      totalSales: "Net sales", totalPurchases: "Net purchases",
      tableSales: "Table tax on sales", tablePurchases: "Table tax on purchases",
      outputVat: "Output VAT (after returns)", inputVat: "Less: local input VAT",
      importsVat: "Less: VAT paid on imports at customs", prevCredit: "Less: credit carried from previous period",
      tableDue: "Table tax due (payable in addition)",
      payable: "Net VAT payable", carried: "Credit carried to next period",
      withheldByUs: "Amounts withheld from suppliers",
      withheldFromUs: "Appendix (not part of the form): amounts customers withheld from us, creditable against income tax",
      byType: "Summary by transaction type",
      serial: "#", party: "Party", date: "Date", invoice: "Invoice no.", nature: "Transaction type",
      kind: "Kind", kindWithhold: "Withholding", value: "Transaction value", rate: "Rate %", withheld: "Withheld", none: "No amounts.",
      form10: "Form 10 · VAT", form41: "Form 41 · Withholding",
      noPurchases: "There are no valid purchase (received) invoices in this data. Form 41 is built from supplier invoices, so export received invoices (or direction: All) and open the returns again.",
      noT4: (p, d) => `Checked ${p} purchase invoice(s) (${d} with line details): none carries withholding tax (T4), so suppliers did not apply withholding in this period.`,
      noT4Lines: (p, d) => `${p - d} of ${p} purchase invoice(s) have no line details, so withholding (T4) may be missing. Export with "Put all items in one sheet" and open the returns again.`,
      print: "Print", csv: "Form 41 (CSV)", prevCreditInput: "Previous credit", importsInput: "Imports VAT (customs)",
      language: "العربية",
      noteExcluded: (n) => `${n} document(s) that are not Valid (rejected/cancelled/invalid) were excluded.`,
      warnNoDetails: (n) => `${n} document(s) have no line details and were counted at the general rate. Export with "Put all items in one sheet" for exact classification.`,
      warnNoDirection: (n) => `${n} document(s) could not be identified as sales or purchases and were left out.`,
      warnQuarter: "Form 41 is filed per quarter. Choose a quarter in the period filter (e.g. 2026-Q4).",
      disclaimer: "Working paper generated from e-invoice data to help fill the official forms on the ETA portal; it does not replace them. Review with your accountant before filing; imports, services from abroad and non-deductible items must be added or removed manually.",
    },
  };

  function side() {
    const out = { returns: { base: 0, tax: 0, docs: new Set() } };
    VAT_BUCKETS.forEach((k) => (out[k] = { base: 0, tax: 0, docs: new Set() }));
    return out;
  }

  function ownParty(records) {
    const own = (records.find((r) => r.ownId) || {}).ownId;
    const hit = own && records.find((r) => r.issuer.id === own || r.receiver.id === own);
    if (hit) return hit.issuer.id === own ? hit.issuer : hit.receiver;
    const counts = new Map();
    records.forEach((r) =>
      [r.issuer, r.receiver].forEach((p) => {
        if (!p.id) return;
        const c = counts.get(p.id) || { id: p.id, name: p.name, n: 0 };
        c.n++;
        counts.set(p.id, c);
      })
    );
    return [...counts.values()].sort((a, b) => b.n - a.n)[0] || { id: "", name: "" };
  }

  function add(bucket, base, tax, uuid) {
    bucket.base += base;
    bucket.tax += tax;
    bucket.docs.add(uuid);
  }

  function compute(allRecords) {
    // Returns only include valid documents.
    const records = allRecords.filter((r) => !r.status || r.status === "Valid");
    const vat = { sales: side(), purchases: side() };
    const table = { sales: { base: 0, tax: 0, docs: new Set() }, purchases: { base: 0, tax: 0, docs: new Set() } };
    const wht = { byUs: [], fromUs: [] };
    const warn = { excluded: allRecords.length - records.length, noDetails: 0, noDirection: 0 };
    // Why Form 41 may be empty: how many purchases, with lines, with T4.
    const diag = { purchases: 0, purchasesWithLines: 0, t4Docs: new Set() };

    records.forEach((r) => {
      const sideKey = r.direction === "received" ? "purchases" : r.direction === "sent" ? "sales" : null;
      if (!sideKey) return warn.noDirection++;
      // Credit notes / return receipts go to the returns line as negatives.
      const isReturn = M.sign(r) < 0;
      const s = isReturn ? -1 : 1;
      const v = vat[sideKey];
      const whtList = sideKey === "purchases" ? wht.byUs : wht.fromUs;
      const party = sideKey === "purchases" ? r.issuer : r.receiver;
      if (sideKey === "purchases") {
        diag.purchases++;
        if (r.lines.length) diag.purchasesWithLines++;
      }
      const pushWht = (row) => {
        whtList.push(row);
        if (sideKey === "purchases") diag.t4Docs.add(r.uuid);
      };

      if (!r.lines.length) {
        warn.noDetails++;
        const t1 = r.taxTotals.T1 !== undefined ? M.num(r.taxTotals.T1) : M.taxOf(r);
        add(isReturn ? v.returns : v.general, s * r.netAmount, s * t1, r.uuid);
        const t23 = M.num(r.taxTotals.T2) + M.num(r.taxTotals.T3);
        if (t23) add(table[sideKey], s * r.netAmount, s * t23, r.uuid);
        if (r.taxTotals.T4) pushWht(whtRow(r, party, "", 0, s * r.netAmount, s * M.num(r.taxTotals.T4)));
        return;
      }

      let lineT4 = false;
      r.lines.forEach((l) => {
        const sum = (type) => l.taxes.filter((t) => t.taxType === type).reduce((a, t) => a + t.amount, 0);
        const t2 = sum("T2"), t3 = sum("T3");
        const fees = l.netTotal + l.totalTaxableFees + l.valueDifference;
        // ETA: T1 is charged on net + taxable fees + value difference + table tax.
        const vatBase = fees + t2 + t3;
        const t1 = l.taxes.filter((t) => t.taxType === "T1");
        if (!t1.length) add(isReturn ? v.returns : v.nonTaxable, s * vatBase, 0, r.uuid);
        t1.forEach((t, i) => {
          const bucket = isReturn ? v.returns : v[vatBucket(t.subType, t.rate)];
          add(bucket, i === 0 ? s * vatBase : 0, s * t.amount, r.uuid);
        });
        // ETA: T2 is charged on net + taxable fees + value difference + T3.
        if (t2 || t3) add(table[sideKey], s * (fees + t3), s * (t2 + t3), r.uuid);
        // ETA: T4 is charged on net total less items discount.
        l.taxes
          .filter((t) => t.taxType === "T4")
          .forEach((t) => {
            lineT4 = true;
            pushWht(whtRow(r, party, t.subType, t.rate, s * (l.netTotal - l.itemsDiscount), s * t.amount));
          });
      });
      // Withholding recorded only in the document totals, not on its lines.
      if (!lineT4 && M.num(r.taxTotals.T4)) pushWht(whtRow(r, party, "", 0, s * r.netAmount, s * M.num(r.taxTotals.T4)));
    });

    const totalOf = (k) => VAT_BUCKETS.concat("returns").reduce((a, b) => a + vat[k][b].tax, 0);
    return { vat, table, wht, warn, diag, output: totalOf("sales"), input: totalOf("purchases"), own: ownParty(allRecords) };
  }

  function whtRow(r, party, subType, rate, base, amount) {
    return { partyId: party.id, partyName: party.name, date: r.dateTimeIssued, internalId: r.internalId, uuid: r.uuid, subType, rate, base, amount };
  }

  // One row per invoice + transaction type + rate (lines are merged).
  function mergeWht(rows) {
    const map = new Map();
    rows.forEach((x) => {
      const key = x.uuid + "|" + x.subType + "|" + x.rate;
      const g = map.get(key);
      if (g) {
        g.base += x.base;
        g.amount += x.amount;
      } else map.set(key, Object.assign({}, x));
    });
    return [...map.values()].sort((a, b) => (a.partyId + a.date < b.partyId + b.date ? -1 : 1));
  }

  // ---------- rendering ----------

  const fmt = (n) => (n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const day = (v) => {
    const d = M.toDate(v);
    return d ? d.toISOString().slice(0, 10) : "";
  };

  // W001–W016 with the official ETA names.
  function natureOf(subType, lang) {
    return subType ? M.subTypeLabel(subType, lang) : "—";
  }

  function getPref(key, fallback) {
    try {
      return localStorage.getItem(key) || fallback;
    } catch (e) {
      return fallback;
    }
  }

  function setPref(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (e) {}
  }

  // ctx: { period, query }
  function render(el, records, ctx) {
    const lang = getPref("etaTaxLang", "ar");
    const form = getPref("etaTaxForm", "10");
    const L = T[lang];
    const prevCredit = parseFloat(getPref("etaTaxPrevCredit", "0")) || 0;
    const importsVat = parseFloat(getPref("etaTaxImportsVat", "0")) || 0;
    const c = compute(records);

    const vatTable = (sideKey) => {
      const v = c.vat[sideKey];
      const rows = VAT_BUCKETS.filter((k) => v[k].docs.size || k === "general");
      const keys = rows.concat(v.returns.docs.size ? ["returns"] : []);
      const base = keys.reduce((a, k) => a + v[k].base, 0);
      const tax = keys.reduce((a, k) => a + v[k].tax, 0);
      const label = (k) => (k === "returns" ? (sideKey === "sales" ? L.returnsSales : L.returnsPurchases) : L[k]);
      return `<table class="ev-tax-table">
        <thead><tr><th class="nw">${L.serial}</th><th>${L.item}</th><th class="n">${L.docs}</th><th class="n">${L.base}</th><th class="n">${L.tax}</th></tr></thead>
        <tbody>${keys.map((k, i) => `<tr${k === "returns" ? ' class="ev-tax-neg"' : ""}><td class="nw">${i + 1}</td><td>${label(k)}</td><td class="n">${v[k].docs.size}</td><td class="n">${fmt(v[k].base)}</td><td class="n">${fmt(v[k].tax)}</td></tr>`).join("")}</tbody>
        <tfoot><tr><td></td><td>${sideKey === "sales" ? L.totalSales : L.totalPurchases}</td><td></td><td class="n">${fmt(base)}</td><td class="n">${fmt(tax)}</td></tr></tfoot>
      </table>`;
    };

    const net = c.output - c.input - importsVat - prevCredit;
    const tableDue = c.table.sales.tax;

    const whtTable = (rows, serial) => {
      rows = mergeWht(rows);
      if (!rows.length) return `<p class="ev-tax-muted">${L.none}</p>`;
      const byType = new Map();
      rows.forEach((x) => {
        const g = byType.get(x.subType) || { subType: x.subType, base: 0, amount: 0, n: 0 };
        g.base += x.base;
        g.amount += x.amount;
        g.n++;
        byType.set(x.subType, g);
      });
      const base = rows.reduce((a, x) => a + x.base, 0);
      const amount = rows.reduce((a, x) => a + x.amount, 0);
      return `<table class="ev-tax-table">
          <thead><tr>${serial ? `<th class="nw">${L.serial}</th>` : ""}<th>${L.taxId}</th><th>${L.party}</th><th>${L.date}</th><th>${L.invoice}</th><th>${L.nature}</th><th>${L.kind}</th><th class="n">${L.value}</th><th class="n">${L.rate}</th><th class="n">${L.withheld}</th></tr></thead>
          <tbody>${rows.map((x, i) => `<tr>${serial ? `<td class="nw">${i + 1}</td>` : ""}<td class="nw">${esc(x.partyId)}</td><td dir="auto">${esc(x.partyName)}</td><td class="nw">${day(x.date)}</td><td class="nw">${esc(x.internalId)}</td><td dir="auto">${esc(natureOf(x.subType, lang))}</td><td>${L.kindWithhold}</td><td class="n">${fmt(x.base)}</td><td class="n">${x.rate || ""}</td><td class="n">${fmt(x.amount)}</td></tr>`).join("")}</tbody>
          <tfoot><tr><td colspan="${serial ? 7 : 6}">${L.total}</td><td class="n">${fmt(base)}</td><td></td><td class="n">${fmt(amount)}</td></tr></tfoot>
        </table>
        <h4>${L.byType}</h4>
        <table class="ev-tax-table ev-tax-narrow">
          <thead><tr><th>${L.nature}</th><th class="n">${L.docs}</th><th class="n">${L.value}</th><th class="n">${L.withheld}</th></tr></thead>
          <tbody>${[...byType.values()].map((g) => `<tr><td dir="auto">${esc(natureOf(g.subType, lang))}</td><td class="n">${g.n}</td><td class="n">${fmt(g.base)}</td><td class="n">${fmt(g.amount)}</td></tr>`).join("")}</tbody>
        </table>`;
    };

    const notes = [
      c.warn.excluded && L.noteExcluded(c.warn.excluded),
      c.warn.noDetails && L.warnNoDetails(c.warn.noDetails),
      c.warn.noDirection && L.warnNoDirection(c.warn.noDirection),
    ].filter(Boolean);

    const head = (title, form, extra) => `
      <header class="ev-tax-head">
        <div><h2>${title}</h2><span class="ev-tax-form">${form}</span></div>
        <dl>
          <div><dt>${L.taxpayer}</dt><dd dir="auto">${esc(c.own.name || "—")}</dd></div>
          <div><dt>${L.taxId}</dt><dd>${esc(c.own.id || "—")}</dd></div>
          <div><dt>${L.period}</dt><dd>${esc(ctx.period || L.allPeriods)}</dd></div>
          <div><dt>${L.status}</dt><dd>${L.validOnly}</dd></div>
          ${ctx.query ? `<div><dt>${L.search}</dt><dd>${esc(ctx.query)}</dd></div>` : ""}
          <div><dt>${L.generated}</dt><dd>${new Date().toISOString().slice(0, 10)} · ${records.length - c.warn.excluded} ${L.documents}</dd></div>
        </dl>
      </header>
      ${notes.concat(extra || []).length ? `<ul class="ev-tax-warn">${notes.concat(extra || []).map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}`;

    el.innerHTML = `
      <div class="ev-tax-bar ev-noprint">
        <div class="ev-tax-switch" role="tablist">
          <button class="${form === "10" ? "on" : ""}" data-form="10">${L.form10}</button>
          <button class="${form === "41" ? "on" : ""}" data-form="41">${L.form41}</button>
        </div>
        ${form === "10" ? `<label>${L.prevCreditInput} <input type="number" step="0.01" min="0" value="${prevCredit}" data-pref="etaTaxPrevCredit"></label>
        <label>${L.importsInput} <input type="number" step="0.01" min="0" value="${importsVat}" data-pref="etaTaxImportsVat"></label>` : ""}
        <span></span>
        <button class="ev-btn ev-ghost" data-lang>${L.language}</button>
        ${form === "41" ? `<button class="ev-btn ev-ghost" data-csv>${L.csv}</button>` : ""}
        <button class="ev-btn" data-print>${L.print}</button>
      </div>
      <div class="ev-tax" dir="${L.dir}" lang="${lang}">
        ${form === "10" ? `<section class="ev-tax-page">
          ${head(L.vatTitle, L.vatForm)}
          <h3>${L.sales}</h3>${vatTable("sales")}
          <h3>${L.purchases}</h3>${vatTable("purchases")}
          ${c.table.sales.docs.size || c.table.purchases.docs.size ? `<h3>${L.tableTax}</h3>
            <table class="ev-tax-table">
              <thead><tr><th>${L.item}</th><th class="n">${L.docs}</th><th class="n">${L.base}</th><th class="n">${L.tax}</th></tr></thead>
              <tbody>
                <tr><td>${L.tableSales}</td><td class="n">${c.table.sales.docs.size}</td><td class="n">${fmt(c.table.sales.base)}</td><td class="n">${fmt(c.table.sales.tax)}</td></tr>
                <tr><td>${L.tablePurchases}</td><td class="n">${c.table.purchases.docs.size}</td><td class="n">${fmt(c.table.purchases.base)}</td><td class="n">${fmt(c.table.purchases.tax)}</td></tr>
              </tbody>
            </table>` : ""}
          <h3>${L.net}</h3>
          <table class="ev-tax-table ev-tax-narrow ev-tax-net">
            <tbody>
              <tr><td>${L.outputVat}</td><td class="n">${fmt(c.output)}</td></tr>
              <tr><td>${L.inputVat}</td><td class="n">(${fmt(c.input)})</td></tr>
              <tr><td>${L.importsVat}</td><td class="n">(${fmt(importsVat)})</td></tr>
              <tr><td>${L.prevCredit}</td><td class="n">(${fmt(prevCredit)})</td></tr>
            </tbody>
            <tfoot>
              <tr><td>${net >= 0 ? L.payable : L.carried}</td><td class="n">${fmt(Math.abs(net))}</td></tr>
              ${tableDue ? `<tr><td>${L.tableDue}</td><td class="n">${fmt(tableDue)}</td></tr>` : ""}
            </tfoot>
          </table>
          <p class="ev-tax-note">${esc(L.disclaimer)}</p>
        </section>` : `<section class="ev-tax-page">
          ${head(L.whtTitle, L.whtForm, /Q\d/.test(ctx.period || "") ? [] : [L.warnQuarter])}
          <h3>${L.withheldByUs}</h3>
          ${c.wht.byUs.length ? whtTable(c.wht.byUs, true) : `<p class="ev-tax-empty">${esc(whtEmptyReason(c, L))}</p>`}
          <h3 class="ev-tax-appendix">${L.withheldFromUs}</h3>
          ${whtTable(c.wht.fromUs, false)}
          <p class="ev-tax-note">${esc(L.disclaimer)}</p>
        </section>`}
      </div>`;

    el.querySelectorAll("[data-pref]").forEach((input) =>
      input.addEventListener("change", () => {
        setPref(input.dataset.pref, String(parseFloat(input.value) || 0));
        render(el, records, ctx);
      })
    );
    el.querySelector("[data-lang]").onclick = () => {
      setPref("etaTaxLang", lang === "ar" ? "en" : "ar");
      render(el, records, ctx);
    };
    el.querySelectorAll("[data-form]").forEach((b) =>
      (b.onclick = () => {
        setPref("etaTaxForm", b.dataset.form);
        render(el, records, ctx);
      })
    );
    el.querySelector("[data-print]").onclick = () => window.print();
    const csv = el.querySelector("[data-csv]");
    if (csv) csv.onclick = () => downloadCsv(c, lang, L);
  }

  function whtEmptyReason(c, L) {
    const d = c.diag;
    if (!d.purchases) return L.noPurchases;
    if (d.purchasesWithLines < d.purchases) return L.noT4Lines(d.purchases, d.purchasesWithLines);
    return L.noT4(d.purchases, d.purchasesWithLines);
  }

  // Form 41 rows (section A) followed by the appendix (section B).
  function downloadCsv(c, lang, L) {
    const header = ["Section", L.serial, L.taxId, L.party, L.date, L.invoice, "UUID", L.nature, L.kind, L.value, L.rate, L.withheld];
    const rows = [];
    [["41", c.wht.byUs], ["appendix", c.wht.fromUs]].forEach(([section, list]) =>
      mergeWht(list).forEach((x, i) =>
        rows.push([section, i + 1, x.partyId, x.partyName, day(x.date), x.internalId, x.uuid, natureOf(x.subType, lang), L.kindWithhold, x.base.toFixed(2), x.rate || "", x.amount.toFixed(2)])
      )
    );
    const csv = [header, ...rows]
      .map((r) => r.map((v) => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`).join(","))
      .join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" }));
    a.download = "form-41.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  root.EtaTax = { compute, render, vatBucket };
})(typeof window !== "undefined" ? window : this);
