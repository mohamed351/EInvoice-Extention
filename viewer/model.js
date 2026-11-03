// Shared invoice model: normalizes ETA search results / document JSON into one
// record shape, converts records <-> Excel sheets, and computes dashboard
// aggregates. Loaded by the content script, the dashboard page, and inlined
// into exported HTML files, so it must stay dependency-free.
(function (root) {
  const TYPE_NAMES = {
    I: "Invoice",
    C: "Credit Note",
    D: "Debit Note",
    R: "Receipt",
    RR: "Return Receipt",
  };

  function num(v) {
    const n = typeof v === "number" ? v : parseFloat(v);
    return isFinite(n) ? n : 0;
  }

  function round(n) {
    return Math.round(n * 100000) / 100000;
  }

  // Returns the first non-empty value among dotted key paths.
  function pick(obj, ...keys) {
    if (!obj) return undefined;
    for (const key of keys) {
      const v = key
        .split(".")
        .reduce((o, p) => (o == null ? undefined : o[p]), obj);
      if (v !== undefined && v !== null && v !== "") return v;
    }
    return undefined;
  }

  function typeCode(v) {
    if (!v) return "";
    const s = String(v).trim().toLowerCase();
    if (s === "i" || s.startsWith("invoice")) return "I";
    if (s === "c" || s.startsWith("credit")) return "C";
    if (s === "d" || s.startsWith("debit")) return "D";
    if (s === "rr" || s.startsWith("return")) return "RR";
    if (s === "r" || s === "s" || s.startsWith("receipt") || s.startsWith("sale"))
      return "R";
    return String(v).toUpperCase();
  }

  function sign(rec) {
    return rec.type === "C" || rec.type === "RR" ? -1 : 1;
  }

  function formatAddress(a) {
    if (!a) return "";
    if (typeof a === "string") return a;
    return [
      a.buildingNumber,
      a.street,
      a.room && "Room " + a.room,
      a.floor && "Floor " + a.floor,
      a.regionCity,
      a.governate,
      a.country,
    ]
      .filter(Boolean)
      .join(", ");
  }

  function emptyRecord() {
    return {
      uuid: "",
      internalId: "",
      kind: "document",
      type: "",
      typeVersion: "",
      status: "",
      direction: "",
      dateTimeIssued: "",
      dateTimeReceived: "",
      activityCode: "",
      currency: "EGP",
      issuer: { id: "", name: "", type: "", address: "" },
      receiver: { id: "", name: "", type: "", address: "" },
      totalSales: 0,
      totalItemsDiscount: 0,
      totalDiscount: 0,
      netAmount: 0,
      extraDiscount: 0,
      totalAmount: 0,
      taxTotals: {},
      lines: [],
      references: [],
      longId: "",
      signature: "",
      purchaseOrderReference: "",
      purchaseOrderDescription: "",
      salesOrderReference: "",
      salesOrderDescription: "",
      hasDetails: false,
    };
  }

  // A row from the documents/receipts search endpoint, or the metadata part of
  // a details response.
  function normalizeSummary(s, direction) {
    const rec = emptyRecord();
    rec.uuid = pick(s, "uuid", "id") || "";
    rec.internalId = pick(s, "internalId", "internalID", "receiptNumber") || "";
    rec.type = typeCode(
      pick(s, "typeName", "documentType", "documentTypeCode", "receiptType")
    );
    rec.typeVersion = pick(s, "typeVersionName", "documentTypeVersion") || "";
    rec.status = pick(s, "status") || "";
    rec.direction = direction || "";
    rec.dateTimeIssued = pick(s, "dateTimeIssued") || "";
    rec.dateTimeReceived = pick(s, "dateTimeReceived") || "";
    rec.longId = pick(s, "longId") || "";
    rec.issuer = {
      id: String(pick(s, "issuerId", "issuer.id", "sellerId") || ""),
      name: pick(s, "issuerName", "issuer.name", "sellerName") || "",
      type: pick(s, "issuerType", "issuer.type") || "",
      address: "",
    };
    rec.receiver = {
      id: String(pick(s, "receiverId", "receiver.id", "buyerId") || ""),
      name: pick(s, "receiverName", "receiver.name", "buyerName") || "",
      type: pick(s, "receiverType", "receiver.type") || "",
      address: "",
    };
    rec.totalSales = num(pick(s, "totalSales", "totalSalesAmount", "salesTotal"));
    rec.totalDiscount = num(pick(s, "totalDiscount", "totalDiscountAmount"));
    rec.netAmount = num(pick(s, "netAmount", "netTotal"));
    rec.totalAmount = num(pick(s, "total", "totalAmount", "totalValue"));
    // Search rows may carry only net and discount: sales = net + discount.
    if (!rec.totalSales && rec.netAmount) rec.totalSales = round(rec.netAmount + rec.totalDiscount);
    return rec;
  }

  function normalizeTaxes(items) {
    return (items || []).map((t) => ({
      taxType: t.taxType || "",
      subType: t.subType || "",
      rate: num(t.rate),
      amount: num(t.amount),
    }));
  }

  function taxTotalsMap(list) {
    const out = {};
    (list || []).forEach((t) => {
      out[t.taxType] = round((out[t.taxType] || 0) + num(t.amount));
    });
    return out;
  }

  // ETA accepts property names in any case, and keeps documents exactly as
  // submitted, so ERPs that send PascalCase ("InvoiceLines", "TaxableItems")
  // produce PascalCase documents. Lower-case the first letter of every key.
  function camelize(value) {
    if (Array.isArray(value)) return value.map(camelize);
    if (!value || typeof value !== "object") return value;
    const out = {};
    Object.keys(value).forEach((k) => {
      out[k.charAt(0).toLowerCase() + k.slice(1)] = camelize(value[k]);
    });
    return out;
  }

  // Merges a parsed ETA document (invoice or receipt schema) into a record.
  function normalizeDocument(doc, base) {
    const rec = Object.assign(emptyRecord(), base || {});
    if (!doc) return rec;
    doc = camelize(doc);
    rec.hasDetails = true;

    if (doc.itemData || doc.header) return normalizeReceipt(doc, rec);

    rec.internalId = pick(doc, "internalID", "internalId") || rec.internalId;
    rec.type = typeCode(doc.documentType) || rec.type;
    rec.typeVersion = doc.documentTypeVersion || rec.typeVersion;
    rec.dateTimeIssued = doc.dateTimeIssued || rec.dateTimeIssued;
    rec.activityCode = doc.taxpayerActivityCode || "";
    rec.issuer = party(doc.issuer, rec.issuer);
    rec.receiver = party(doc.receiver, rec.receiver);
    rec.references = doc.references || [];
    rec.purchaseOrderReference = doc.purchaseOrderReference || "";
    rec.purchaseOrderDescription = doc.purchaseOrderDescription || "";
    rec.salesOrderReference = doc.salesOrderReference || "";
    rec.salesOrderDescription = doc.salesOrderDescription || "";
    // The issuer's signature ("I"); service-provider signatures come after it.
    const sig = (doc.signatures || []).find((s) => s.signatureType === "I") || (doc.signatures || [])[0];
    rec.signature = sig ? String(sig.value || "") : "";
    rec.lines = (doc.invoiceLines || []).map((l) => {
      const uv = l.unitValue || {};
      return {
        description: l.description || "",
        itemType: l.itemType || "",
        itemCode: l.itemCode || "",
        internalCode: l.internalCode || "",
        unitType: l.unitType || "",
        quantity: num(l.quantity),
        currency: uv.currencySold || "EGP",
        unitPriceSold: num(uv.amountSold || uv.amountEGP),
        exchangeRate: num(uv.currencyExchangeRate) || 1,
        unitPrice: num(uv.amountEGP),
        salesTotal: num(l.salesTotal),
        discountRate: num(l.discount && l.discount.rate),
        discountAmount: num(l.discount && l.discount.amount),
        itemsDiscount: num(l.itemsDiscount),
        valueDifference: num(l.valueDifference),
        totalTaxableFees: num(l.totalTaxableFees),
        netTotal: num(l.netTotal),
        taxes: normalizeTaxes(l.taxableItems),
        total: num(l.total),
      };
    });
    if (rec.lines.length) rec.currency = rec.lines[0].currency;
    rec.totalSales = num(doc.totalSalesAmount) || rec.totalSales;
    rec.totalItemsDiscount = num(doc.totalItemsDiscountAmount);
    rec.totalDiscount = num(doc.totalDiscountAmount) || rec.totalDiscount;
    rec.netAmount = num(doc.netAmount) || rec.netAmount;
    rec.extraDiscount = num(doc.extraDiscountAmount);
    rec.totalAmount = num(doc.totalAmount) || rec.totalAmount;
    rec.taxTotals = taxTotalsMap(doc.taxTotals);
    return fillFromLines(rec);
  }

  // Some documents omit header totals; rebuild any missing ones from the lines.
  function fillFromLines(rec) {
    if (!rec.lines.length) return rec;
    const sum = (key) => round(rec.lines.reduce((a, l) => a + num(l[key]), 0));
    if (!rec.totalSales) rec.totalSales = sum("salesTotal");
    if (!rec.totalDiscount) rec.totalDiscount = sum("discountAmount");
    if (!rec.totalItemsDiscount) rec.totalItemsDiscount = sum("itemsDiscount");
    if (!rec.netAmount) rec.netAmount = sum("netTotal");
    if (!rec.totalAmount) rec.totalAmount = round(sum("total") - rec.extraDiscount);
    if (!Object.keys(rec.taxTotals).length) {
      rec.lines.forEach((l) =>
        l.taxes.forEach((t) => (rec.taxTotals[t.taxType] = round((rec.taxTotals[t.taxType] || 0) + t.amount)))
      );
    }
    return rec;
  }

  function normalizeReceipt(doc, rec) {
    const h = doc.header || {};
    const seller = doc.seller || {};
    const buyer = doc.buyer || {};
    rec.kind = "receipt";
    rec.uuid = h.uuid || rec.uuid;
    rec.internalId = h.receiptNumber || rec.internalId;
    rec.type =
      typeCode(pick(doc, "documentType.receiptType")) || rec.type || "R";
    rec.typeVersion = pick(doc, "documentType.typeVersion") || rec.typeVersion;
    rec.dateTimeIssued = h.dateTimeIssued || rec.dateTimeIssued;
    rec.currency = h.currency || "EGP";
    rec.activityCode = seller.activityCode || "";
    rec.issuer = {
      id: String(seller.rin || rec.issuer.id || ""),
      name: seller.companyTradeName || rec.issuer.name || "",
      type: "B",
      address: formatAddress(seller.branchAddress),
    };
    rec.receiver = {
      id: String(buyer.id || rec.receiver.id || ""),
      name: buyer.name || rec.receiver.name || "",
      type: buyer.type || "",
      address: "",
    };
    rec.lines = (doc.itemData || []).map((l) => ({
      description: l.description || "",
      itemType: l.itemType || "",
      itemCode: l.itemCode || "",
      internalCode: l.internalCode || "",
      unitType: l.unitType || "",
      quantity: num(l.quantity),
      currency: rec.currency,
      unitPriceSold: num(l.unitPrice),
      exchangeRate: num(h.exchangeRate) || 1,
      unitPrice: num(l.unitPrice),
      salesTotal: num(l.totalSale),
      discountRate: 0,
      discountAmount: (l.commercialDiscountData || []).reduce(
        (s, d) => s + num(d.amount),
        0
      ),
      itemsDiscount: (l.itemDiscountData || []).reduce(
        (s, d) => s + num(d.amount),
        0
      ),
      valueDifference: num(l.valueDifference),
      totalTaxableFees: 0,
      netTotal: num(l.netSale),
      taxes: normalizeTaxes(l.taxableItems),
      total: num(l.total),
    }));
    rec.totalSales = num(doc.totalSales);
    rec.totalDiscount = num(doc.totalCommercialDiscount);
    rec.totalItemsDiscount = num(doc.totalItemsDiscount);
    rec.netAmount = num(doc.netAmount) || rec.netAmount;
    rec.extraDiscount = (doc.extraReceiptDiscountData || []).reduce(
      (s, d) => s + num(d.amount),
      0
    );
    rec.totalAmount = num(doc.totalAmount) || rec.totalAmount;
    rec.taxTotals = taxTotalsMap(doc.taxTotals);
    return fillFromLines(rec);
  }

  function party(p, fallback) {
    if (!p) return fallback;
    return {
      id: String(p.id || fallback.id || ""),
      name: p.name || fallback.name || "",
      type: p.type || fallback.type || "",
      address: formatAddress(p.address) || fallback.address || "",
    };
  }

  function taxOf(rec) {
    const types = Object.keys(rec.taxTotals || {});
    if (types.length)
      return types.reduce((s, t) => s + num(rec.taxTotals[t]), 0);
    // Without details the only signal is the gap between net and total.
    return rec.totalAmount - rec.netAmount + rec.extraDiscount;
  }

  // The taxpayer exporting is the party present on (almost) every record, so
  // infer it and derive direction + counterparty from it.
  // ownHint: the signed-in taxpayer's ID when known (also kept on records as
  // r.ownId so later re-annotation agrees).
  function annotate(records, ownHint) {
    let ownId = ownHint || (records.find((r) => r.ownId) || {}).ownId || "";
    if (!ownId) {
      // Map keeps insertion order (plain objects sort numeric-looking keys).
      const counts = new Map();
      const votes = new Map();
      const issued = new Map();
      const bump = (m, id) => id && m.set(id, (m.get(id) || 0) + 1);
      records.forEach((r) => {
        bump(counts, r.issuer.id);
        bump(counts, r.receiver.id);
        bump(issued, r.issuer.id);
        // Direction known from the search (sent/received) points at us.
        bump(votes, r.direction === "sent" ? r.issuer.id : r.direction === "received" ? r.receiver.id : "");
      });
      // Most documents first; ties go to direction votes, then to the issuer.
      const score = (id) => [counts.get(id) || 0, votes.get(id) || 0, issued.get(id) || 0];
      [...counts.keys()].forEach((id) => {
        if (!ownId) return (ownId = id);
        const a = score(id), b = score(ownId);
        if (a[0] > b[0] || (a[0] === b[0] && (a[1] > b[1] || (a[1] === b[1] && a[2] > b[2])))) ownId = id;
      });
      if (records.length > 1 && (counts.get(ownId) || 0) < records.length * 0.5) ownId = "";
    }

    records.forEach((r) => {
      if (ownId) r.ownId = ownId;
      if (ownId && r.issuer.id === ownId) r.direction = "sent";
      else if (ownId && r.receiver.id === ownId) r.direction = "received";
      r.counterparty = r.direction === "received" ? r.issuer : r.receiver;
    });
    return records;
  }

  function toDate(v) {
    if (!v) return null;
    if (v instanceof Date) return isNaN(v) ? null : v;
    const d = new Date(v);
    return isNaN(d) ? null : d;
  }

  function monthKey(v) {
    const d = toDate(v);
    if (!d) return "Unknown";
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
  }

  function groupSum(records, keyFn, extra) {
    const map = new Map();
    records.forEach((r) => {
      const key = keyFn(r);
      if (key == null) return;
      let g = map.get(key);
      if (!g) {
        g = { key, count: 0, sales: 0, net: 0, tax: 0, total: 0 };
        if (extra) extra(g, r);
        map.set(key, g);
      }
      const s = sign(r);
      g.count++;
      g.sales += s * r.totalSales;
      g.net += s * r.netAmount;
      g.tax += s * taxOf(r);
      g.total += s * r.totalAmount;
      g.last =
        !g.last || (r.dateTimeIssued || "") > g.last
          ? r.dateTimeIssued
          : g.last;
    });
    return [...map.values()];
  }

  function aggregate(records) {
    const k = { count: records.length, sales: 0, discount: 0, net: 0, tax: 0, total: 0 };
    records.forEach((r) => {
      const s = sign(r);
      k.sales += s * r.totalSales;
      k.discount += s * (r.totalDiscount + r.totalItemsDiscount);
      k.net += s * r.netAmount;
      k.tax += s * taxOf(r);
      k.total += s * r.totalAmount;
    });

    const taxMap = {};
    records.forEach((r) => {
      Object.keys(r.taxTotals || {}).forEach((t) => {
        taxMap[t] = (taxMap[t] || 0) + sign(r) * num(r.taxTotals[t]);
      });
    });

    const items = new Map();
    records.forEach((r) =>
      r.lines.forEach((l) => {
        const key = l.itemCode || l.internalCode || l.description;
        let g = items.get(key);
        if (!g) {
          g = { key, description: l.description, quantity: 0, total: 0 };
          items.set(key, g);
        }
        g.quantity += sign(r) * l.quantity;
        g.total += sign(r) * l.total;
      })
    );

    return {
      kpis: k,
      byMonth: groupSum(records, (r) => monthKey(r.dateTimeIssued)).sort(
        (a, b) => (a.key < b.key ? -1 : 1)
      ),
      byCounterparty: groupSum(
        records,
        (r) => (r.counterparty && r.counterparty.id) || "",
        (g, r) => {
          g.name = (r.counterparty && r.counterparty.name) || "";
          g.role = r.direction === "received" ? "Supplier" : "Customer";
        }
      ).sort((a, b) => Math.abs(b.total) - Math.abs(a.total)),
      byType: groupSum(records, (r) => TYPE_NAMES[r.type] || r.type || "—"),
      byStatus: groupSum(records, (r) => r.status || "—"),
      byDirection: groupSum(records, (r) => r.direction || "—"),
      byTaxType: Object.keys(taxMap)
        .map((key) => ({ key, total: taxMap[key] }))
        .sort((a, b) => b.total - a.total),
      byItem: [...items.values()].sort((a, b) => b.total - a.total),
    };
  }

  // ---------- Excel sheet specs (shared by export and dashboard import) ----------

  // Official ETA tax types and sub types (https://sdk.invoicing.eta.gov.eg/codes/tax-types/).
  // T1–T12 are taxable, T13–T20 non-taxable. Values: [English, Arabic].
  const TAX_TYPES = {
    T1: ["Value added tax", "ضريبه القيمه المضافه"],
    T2: ["Table tax (percentage)", "ضريبه الجدول (نسبيه)"],
    T3: ["Table tax (Fixed Amount)", "ضريبه الجدول (النوعية)"],
    T4: ["Withholding tax (WHT)", "الخصم تحت حساب الضريبه"],
    T5: ["Stamping tax (percentage)", "ضريبه الدمغه (نسبيه)"],
    T6: ["Stamping Tax (amount)", "ضريبه الدمغه (قطعيه بمقدار ثابت)"],
    T7: ["Entertainment tax", "ضريبة الملاهى"],
    T8: ["Resource development fee", "رسم تنميه الموارد"],
    T9: ["Service charges", "رسم خدمة"],
    T10: ["Municipality Fees", "رسم المحليات"],
    T11: ["Medical insurance fee", "رسم التامين الصحى"],
    T12: ["Other fees", "رسوم أخرى"],
    T13: ["Stamping tax (percentage) – non-taxable", "ضريبه الدمغه (نسبيه) – غير خاضعة"],
    T14: ["Stamping Tax (amount) – non-taxable", "ضريبه الدمغه (قطعيه بمقدار ثابت) – غير خاضعة"],
    T15: ["Entertainment tax – non-taxable", "ضريبة الملاهى – غير خاضعة"],
    T16: ["Resource development fee – non-taxable", "رسم تنميه الموارد – غير خاضعة"],
    T17: ["Service charges – non-taxable", "رسم خدمة – غير خاضعة"],
    T18: ["Municipality Fees – non-taxable", "رسم المحليات – غير خاضعة"],
    T19: ["Medical insurance fee – non-taxable", "رسم التامين الصحى – غير خاضعة"],
    T20: ["Other fees – non-taxable", "رسوم أخرى – غير خاضعة"],
  };

  const TAX_SUBTYPES = {
    V001: ["Export", "تصدير للخارج"],
    V002: ["Export to free areas and other areas", "تصدير مناطق حرة وأخرى"],
    V003: ["Exempted good or service", "سلعة أو خدمة معفاة"],
    V004: ["A non-taxable good or service", "سلعة أو خدمة غير خاضعة للضريبة"],
    V005: ["Exemptions for diplomats, consulates and embassies", "إعفاءات دبلوماسين والقنصليات والسفارات"],
    V006: ["Defence and National security Exemptions", "إعفاءات الدفاع والأمن القومى"],
    V007: ["Agreements exemptions", "إعفاءات اتفاقيات"],
    V008: ["Special Exemptions and other reasons", "إعفاءات خاصة و أخرى"],
    V009: ["General Item sales", "سلع عامة"],
    V010: ["Other Rates", "نسب ضريبة أخرى"],
    Tbl01: ["Table tax (percentage)", "ضريبه الجدول (نسبيه)"],
    Tbl02: ["Table tax (Fixed Amount)", "ضريبه الجدول (النوعية)"],
    W001: ["Contracting", "المقاولات"],
    W002: ["Supplies", "التوريدات"],
    W003: ["Purchases", "المشتريات"],
    W004: ["Services", "الخدمات"],
    W005: ["Sums paid by the cooperative societies for car transportation to their members", "المبالغ التي تدفعها الجميعات التعاونية للنقل بالسيارات لاعضائها"],
    W006: ["Commission agency & brokerage", "الوكالة بالعمولة والسمسرة"],
    W007: ["Discounts, grants & incentives granted by smoke & cement companies", "الخصومات والمنح والحوافز الاستثنائية والاضافية التي تمنحها شركات الدخان والاسمنت"],
    W008: ["Discounts, grants & commissions granted by petroleum, telecom & other companies", "جميع الخصومات والمنح والعمولات التي تمنحها شركات البترول والاتصالات وغيرها من الشركات المخاطبة بنظام الخصم"],
    W009: ["Supporting export subsidies", "مساندة دعم الصادرات التي يمنحها صندوق تنمية الصادرات"],
    W010: ["Professional fees", "اتعاب مهنية"],
    W011: ["Commission & brokerage _A_57", "العمولة والسمسرة _م_57"],
    W012: ["Hospitals collecting from doctors", "تحصيل المستشفيات من الاطباء"],
    W013: ["Royalties", "الاتاوات"],
    W014: ["Customs clearance", "تخليص جمركي"],
    W015: ["Exemption", "أعفاء"],
    W016: ["Advance payment", "دفعات مقدمه"],
    ST01: ["Stamping tax (percentage)", "ضريبه الدمغه (نسبيه)"],
    ST02: ["Stamping Tax (amount)", "ضريبه الدمغه (قطعيه بمقدار ثابت)"],
    Ent01: ["Entertainment tax (rate)", "ضريبة الملاهى (نسبة)"],
    Ent02: ["Entertainment tax (amount)", "ضريبة الملاهى (قطعية)"],
    RD01: ["Resource development fee (rate)", "رسم تنميه الموارد (نسبة)"],
    RD02: ["Resource development fee (amount)", "رسم تنميه الموارد (قطعية)"],
    SC01: ["Service charges (rate)", "رسم خدمة (نسبة)"],
    SC02: ["Service charges (amount)", "رسم خدمة (قطعية)"],
    Mn01: ["Municipality Fees (rate)", "رسم المحليات (نسبة)"],
    Mn02: ["Municipality Fees (amount)", "رسم المحليات (قطعية)"],
    MI01: ["Medical insurance fee (rate)", "رسم التامين الصحى (نسبة)"],
    MI02: ["Medical insurance fee (amount)", "رسم التامين الصحى (قطعية)"],
    OF01: ["Other fees (rate)", "رسوم أخرى (نسبة)"],
    OF02: ["Other fees (amount)", "رسوم أخرى (قطعية)"],
    ST03: ["Stamping tax (percentage)", "ضريبه الدمغه (نسبيه)"],
    ST04: ["Stamping Tax (amount)", "ضريبه الدمغه (قطعيه بمقدار ثابت)"],
    Ent03: ["Entertainment tax (rate)", "ضريبة الملاهى (نسبة)"],
    Ent04: ["Entertainment tax (amount)", "ضريبة الملاهى (قطعية)"],
    RD03: ["Resource development fee (rate)", "رسم تنميه الموارد (نسبة)"],
    RD04: ["Resource development fee (amount)", "رسم تنميه الموارد (قطعية)"],
    SC03: ["Service charges (rate)", "رسم خدمة (نسبة)"],
    SC04: ["Service charges (amount)", "رسم خدمة (قطعية)"],
    Mn03: ["Municipality Fees (rate)", "رسم المحليات (نسبة)"],
    Mn04: ["Municipality Fees (amount)", "رسم المحليات (قطعية)"],
    MI03: ["Medical insurance fee (rate)", "رسم التامين الصحى (نسبة)"],
    MI04: ["Medical insurance fee (amount)", "رسم التامين الصحى (قطعية)"],
    OF03: ["Other fees (rate)", "رسوم أخرى (نسبة)"],
    OF04: ["Other fees (amount)", "رسوم أخرى (قطعية)"],
  };

  // { en: { T1: "Value added tax", ... }, ar: { ... } }
  const byLang = (table) => ({
    en: Object.fromEntries(Object.entries(table).map(([k, v]) => [k, v[0]])),
    ar: Object.fromEntries(Object.entries(table).map(([k, v]) => [k, v[1]])),
  });
  const TAX_NAMES = byLang(TAX_TYPES);
  // Documents may write sub types in any case ("tbl01", "ent01").
  const SUBTYPE_NAMES = byLang(TAX_SUBTYPES);
  Object.keys(TAX_SUBTYPES).forEach((k) => {
    SUBTYPE_NAMES.en[k.toUpperCase()] = SUBTYPE_NAMES.en[k];
    SUBTYPE_NAMES.ar[k.toUpperCase()] = SUBTYPE_NAMES.ar[k];
  });

  function subTypeLabel(code, lang) {
    const names = SUBTYPE_NAMES[lang] || SUBTYPE_NAMES.en;
    const name = names[code] || names[String(code).toUpperCase()];
    return name ? `${code} - ${name}` : code;
  }

  const LABELS = {
    en: {
      sheetSummary: "Summary", sheetInvoices: "Invoices", sheetLines: "Lines", sheetTaxes: "Taxes", sheetRaw: "Raw",
      uuid: "UUID", internalId: "Internal ID", kind: "Kind", type: "Type", typeName: "Type Name", version: "Version",
      status: "Status", direction: "Direction", issueDate: "Issue Date", receivedDate: "Received Date",
      issuerId: "Issuer Tax ID", issuerName: "Issuer Name", issuerAddress: "Issuer Address",
      receiverId: "Receiver Tax ID", receiverName: "Receiver Name", receiverAddress: "Receiver Address",
      activityCode: "Activity Code", currency: "Currency", totalSales: "Total Sales", itemsDiscount: "Items Discount",
      totalDiscount: "Total Discount", netAmount: "Net Amount", extraDiscount: "Extra Discount", totalTax: "Total Tax",
      totalAmount: "Total Amount", lineCount: "Line Count", taxPrefix: "Tax",
      purchaseOrderRef: "Purchase Order Ref", purchaseOrderDesc: "Purchase Order Description",
      salesOrderRef: "Sales Order Ref", salesOrderDesc: "Sales Order Description",
      link: "Verification Link", printLink: "ETA Print Page", signature: "Electronic Signature", all: "All",
      lineNo: "Line No", description: "Description", itemType: "Item Type", itemCode: "Item Code",
      internalCode: "Internal Code", unit: "Unit", quantity: "Quantity", unitPriceSold: "Unit Price (Sold)",
      exchangeRate: "Exchange Rate", unitPrice: "Unit Price (EGP)", salesTotal: "Sales Total", discountRate: "Discount %",
      discount: "Discount", valueDifference: "Value Difference", taxableFees: "Taxable Fees", netTotal: "Net Total",
      lineTotal: "Line Total", taxType: "Tax Type", taxName: "Tax Name", subType: "Sub Type", subTypeName: "Sub Type Name", rate: "Rate", rateShort: "Rate %", amount: "Amount", pdfFile: "PDF File",
      title: "ETA E-Invoices Summary", generated: "Generated", period: "Period", documents: "Documents",
      sales: "Total Sales", discounts: "Discounts", net: "Net Amount", tax: "Tax", total: "Total Amount",
      average: "Average per document", creditNote: "Credit notes are subtracted from all totals.",
      byMonth: "By Month", month: "Month", count: "Count", byType: "By Document Type", byStatus: "By Status",
      byDirection: "Sales vs Purchases", byTaxType: "By Tax Type", counterparties: "Customers & Suppliers",
      taxId: "Tax ID", name: "Name", role: "Role", customer: "Customer", supplier: "Supplier", lastDocument: "Last Document",
      topItems: "Top Items",
      document: "Document", receipt: "Receipt", sent: "Sales (sent)", received: "Purchases (received)",
    },
    ar: {
      sheetSummary: "الملخص", sheetInvoices: "الفواتير", sheetLines: "البنود", sheetTaxes: "الضرائب", sheetRaw: "البيانات الخام",
      uuid: "الرقم الإلكتروني UUID", internalId: "الرقم الداخلي", kind: "الفئة", type: "رمز النوع", typeName: "نوع المستند",
      version: "الإصدار", status: "الحالة", direction: "الاتجاه", issueDate: "تاريخ الإصدار", receivedDate: "تاريخ الاستلام",
      issuerId: "الرقم الضريبي للمُصدر", issuerName: "اسم المُصدر", issuerAddress: "عنوان المُصدر",
      receiverId: "الرقم الضريبي للمستلم", receiverName: "اسم المستلم", receiverAddress: "عنوان المستلم",
      activityCode: "كود النشاط", currency: "العملة", totalSales: "إجمالي المبيعات", itemsDiscount: "خصم الأصناف",
      totalDiscount: "إجمالي الخصم", netAmount: "صافي المبلغ", extraDiscount: "خصم إضافي", totalTax: "إجمالي الضريبة",
      totalAmount: "الإجمالي", lineCount: "عدد البنود", taxPrefix: "ضريبة",
      purchaseOrderRef: "مرجع طلب الشراء", purchaseOrderDesc: "وصف طلب الشراء",
      salesOrderRef: "مرجع طلب البيع", salesOrderDesc: "وصف طلب البيع",
      link: "رابط التحقق", printLink: "صفحة الطباعة", signature: "التوقيع الإلكتروني", all: "الكل",
      lineNo: "رقم البند", description: "الوصف", itemType: "نوع الكود", itemCode: "كود الصنف",
      internalCode: "الكود الداخلي", unit: "الوحدة", quantity: "الكمية", unitPriceSold: "سعر الوحدة (بعملة البيع)",
      exchangeRate: "سعر الصرف", unitPrice: "سعر الوحدة (ج.م)", salesTotal: "قيمة المبيعات", discountRate: "نسبة الخصم %",
      discount: "الخصم", valueDifference: "فرق القيمة", taxableFees: "رسوم خاضعة للضريبة", netTotal: "الصافي",
      lineTotal: "إجمالي البند", taxType: "نوع الضريبة", taxName: "اسم الضريبة", subType: "النوع الفرعي", subTypeName: "اسم النوع الفرعي", rate: "النسبة", rateShort: "النسبة %", amount: "المبلغ", pdfFile: "ملف PDF",
      title: "ملخص الفواتير الإلكترونية", generated: "تاريخ الإنشاء", period: "الفترة", documents: "عدد المستندات",
      sales: "إجمالي المبيعات", discounts: "الخصومات", net: "صافي المبلغ", tax: "الضريبة", total: "الإجمالي",
      average: "متوسط المستند", creditNote: "يتم طرح الإشعارات الدائنة من جميع الإجماليات.",
      byMonth: "حسب الشهر", month: "الشهر", count: "العدد", byType: "حسب نوع المستند", byStatus: "حسب الحالة",
      byDirection: "المبيعات والمشتريات", byTaxType: "حسب نوع الضريبة", counterparties: "العملاء والموردون",
      taxId: "الرقم الضريبي", name: "الاسم", role: "الصفة", customer: "عميل", supplier: "مورد", lastDocument: "آخر مستند",
      topItems: "أعلى الأصناف",
      document: "مستند", receipt: "إيصال", sent: "مبيعات (مرسل)", received: "مشتريات (مستلم)",
    },
  };

  const TYPE_NAMES_AR = { I: "فاتورة", C: "إشعار دائن", D: "إشعار مدين", R: "إيصال", RR: "إيصال مرتجع" };
  const STATUS_AR = { Valid: "صالح", Invalid: "غير صالح", Rejected: "مرفوض", Cancelled: "ملغي", Submitted: "مقدم" };

  function typeLabel(t, lang) {
    return (lang === "ar" ? TYPE_NAMES_AR[t] : TYPE_NAMES[t]) || t || "";
  }

  function taxLabel(code, lang) {
    const names = TAX_NAMES[lang] || TAX_NAMES.en;
    return names[code] ? `${code} - ${names[code]}` : code;
  }

  // Translated value -> stored value, for every language (used on import).
  const STATUS_BACK = {};
  Object.keys(STATUS_AR).forEach((k) => (STATUS_BACK[STATUS_AR[k]] = k));
  const DIRECTION_BACK = {};
  const KIND_BACK = {};
  Object.keys(LABELS).forEach((lang) => {
    DIRECTION_BACK[LABELS[lang].sent] = "sent";
    DIRECTION_BACK[LABELS[lang].received] = "received";
    KIND_BACK[LABELS[lang].document] = "document";
    KIND_BACK[LABELS[lang].receipt] = "receipt";
  });

  // [labelKey, format, get(record, lang), set(record, value)]
  // format: text | num | int | date
  const INVOICE_COLUMNS = [
    ["uuid", "text", (r) => r.uuid, (r, v) => (r.uuid = v)],
    ["internalId", "text", (r) => r.internalId, (r, v) => (r.internalId = String(v))],
    ["kind", "text", (r, lang) => LABELS[lang][r.kind] || r.kind, (r, v) => (r.kind = KIND_BACK[v] || v)],
    ["type", "text", (r) => r.type, (r, v) => (r.type = typeCode(v))],
    ["typeName", "text", (r, lang) => typeLabel(r.type, lang)],
    ["version", "text", (r) => r.typeVersion, (r, v) => (r.typeVersion = String(v))],
    ["status", "text", (r, lang) => (lang === "ar" && STATUS_AR[r.status]) || r.status, (r, v) => (r.status = STATUS_BACK[v] || v)],
    ["direction", "text", (r, lang) => LABELS[lang][r.direction] || r.direction, (r, v) => (r.direction = DIRECTION_BACK[v] || v)],
    ["issueDate", "date", (r) => toDate(r.dateTimeIssued), (r, v) => (r.dateTimeIssued = isoOf(v))],
    ["receivedDate", "date", (r) => toDate(r.dateTimeReceived), (r, v) => (r.dateTimeReceived = isoOf(v))],
    ["issuerId", "text", (r) => r.issuer.id, (r, v) => (r.issuer.id = String(v))],
    ["issuerName", "text", (r) => r.issuer.name, (r, v) => (r.issuer.name = v)],
    ["issuerAddress", "text", (r) => r.issuer.address, (r, v) => (r.issuer.address = v)],
    ["receiverId", "text", (r) => r.receiver.id, (r, v) => (r.receiver.id = String(v))],
    ["receiverName", "text", (r) => r.receiver.name, (r, v) => (r.receiver.name = v)],
    ["receiverAddress", "text", (r) => r.receiver.address, (r, v) => (r.receiver.address = v)],
    ["activityCode", "text", (r) => r.activityCode, (r, v) => (r.activityCode = String(v))],
    ["currency", "text", (r) => r.currency, (r, v) => (r.currency = v)],
    ["totalSales", "num", (r) => r.totalSales, (r, v) => (r.totalSales = num(v))],
    ["itemsDiscount", "num", (r) => r.totalItemsDiscount, (r, v) => (r.totalItemsDiscount = num(v))],
    ["totalDiscount", "num", (r) => r.totalDiscount, (r, v) => (r.totalDiscount = num(v))],
    ["netAmount", "num", (r) => r.netAmount, (r, v) => (r.netAmount = num(v))],
    ["extraDiscount", "num", (r) => r.extraDiscount, (r, v) => (r.extraDiscount = num(v))],
    ["totalTax", "num", (r) => round(taxOf(r))],
    ["totalAmount", "num", (r) => r.totalAmount, (r, v) => (r.totalAmount = num(v))],
    ["lineCount", "int", (r) => r.lines.length],
    ["purchaseOrderRef", "text", (r) => r.purchaseOrderReference, (r, v) => (r.purchaseOrderReference = String(v))],
    ["purchaseOrderDesc", "text", (r) => r.purchaseOrderDescription, (r, v) => (r.purchaseOrderDescription = String(v))],
    ["salesOrderRef", "text", (r) => r.salesOrderReference, (r, v) => (r.salesOrderReference = String(v))],
    ["salesOrderDesc", "text", (r) => r.salesOrderDescription, (r, v) => (r.salesOrderDescription = String(v))],
    ["link", "link", (r) => shareLink(r), (r, v) => (r.longId = String(v).split("/share/")[1] || r.longId)],
    ["printLink", "link", (r) => printLink(r)],
    // Excel cells hold at most 32767 characters.
    ["signature", "text", (r) => (r.signature || "").slice(0, 32000), (r, v) => (r.signature = String(v))],
  ];

  const LINE_COLUMNS = [
    ["description", "text", (l) => l.description, (l, v) => (l.description = v)],
    ["itemType", "text", (l) => l.itemType, (l, v) => (l.itemType = v)],
    ["itemCode", "text", (l) => l.itemCode, (l, v) => (l.itemCode = String(v))],
    ["internalCode", "text", (l) => l.internalCode, (l, v) => (l.internalCode = String(v))],
    ["unit", "text", (l) => l.unitType, (l, v) => (l.unitType = v)],
    ["quantity", "num", (l) => l.quantity, (l, v) => (l.quantity = num(v))],
    ["currency", "text", (l) => l.currency, (l, v) => (l.currency = v)],
    ["unitPriceSold", "num", (l) => l.unitPriceSold, (l, v) => (l.unitPriceSold = num(v))],
    ["exchangeRate", "num", (l) => l.exchangeRate, (l, v) => (l.exchangeRate = num(v))],
    ["unitPrice", "num", (l) => l.unitPrice, (l, v) => (l.unitPrice = num(v))],
    ["salesTotal", "num", (l) => l.salesTotal, (l, v) => (l.salesTotal = num(v))],
    ["discountRate", "num", (l) => l.discountRate, (l, v) => (l.discountRate = num(v))],
    ["discount", "num", (l) => l.discountAmount, (l, v) => (l.discountAmount = num(v))],
    ["itemsDiscount", "num", (l) => l.itemsDiscount, (l, v) => (l.itemsDiscount = num(v))],
    ["valueDifference", "num", (l) => l.valueDifference, (l, v) => (l.valueDifference = num(v))],
    ["taxableFees", "num", (l) => l.totalTaxableFees, (l, v) => (l.totalTaxableFees = num(v))],
    ["netTotal", "num", (l) => l.netTotal, (l, v) => (l.netTotal = num(v))],
    ["lineTotal", "num", (l) => l.total, (l, v) => (l.total = num(v))],
  ];

  // Line column key -> line property, where they differ.
  const LINE_PROPS = { unit: "unitType", discount: "discountAmount", taxableFees: "totalTaxableFees", lineTotal: "total" };
  const lineProp = (key) => LINE_PROPS[key] || key;

  const NO_SUM = new Set(["lineNo", "exchangeRate", "unitPrice", "unitPriceSold", "discountRate", "rate"]);

  // The portal's printable view of a document (needs a signed-in portal session).
  function printLink(r) {
    return r.uuid ? `https://invoicing.eta.gov.eg/print/documents/${r.uuid}` : "";
  }

  function statusLabel(s, lang) {
    return (lang === "ar" && STATUS_AR[s]) || s || "";
  }

  // Public verification link of a document (same as the QR code on the PDF).
  function shareLink(r) {
    return r.uuid && r.longId ? `https://invoicing.eta.gov.eg/documents/${r.uuid}/share/${r.longId}` : "";
  }

  // Optional Excel column groups (the dialog's checkboxes) -> column keys.
  // Columns not listed here are always exported.
  const COLUMN_GROUPS = {
    docType: ["kind", "type", "typeName"],
    version: ["version"],
    status: ["status"],
    issueDate: ["issueDate"],
    receivedDate: ["receivedDate"],
    issuer: ["issuerId", "issuerName", "issuerAddress", "activityCode"],
    receiver: ["receiverId", "receiverName", "receiverAddress"],
    uuid: ["uuid"],
    internalId: ["internalId"],
    signature: ["signature"],
    link: ["link", "printLink"],
    purchaseOrder: ["purchaseOrderRef", "purchaseOrderDesc"],
    salesOrder: ["salesOrderRef", "salesOrderDesc"],
    taxes: ["totalTax"],
    discounts: ["itemsDiscount", "totalDiscount", "extraDiscount"],
  };
  // Groups whose data only exists in the full document (needs details).
  const DETAIL_GROUPS = ["signature", "link", "purchaseOrder", "salesOrder", "taxes", "discounts"];

  // Invoice fields repeated at the start of every Lines row.
  const LINE_PREFIX = ["uuid", "internalId", "type", "issueDate", "issuerId", "issuerName", "receiverId", "receiverName"];

  function isoOf(v) {
    const d = toDate(v);
    return d ? d.toISOString() : v ? String(v) : "";
  }

  function taxTypesOf(records) {
    const set = new Set();
    records.forEach((r) => {
      Object.keys(r.taxTotals || {}).forEach((t) => set.add(t));
      r.lines.forEach((l) => l.taxes.forEach((t) => set.add(t.taxType)));
    });
    return [...set].sort((a, b) => num(a.slice(1)) - num(b.slice(1)) || (a < b ? -1 : 1));
  }

  // Describes the workbook as plain data; src/workbook.js renders it.
  // Returns { lang, rtl, summary, tables: [{ key, name, columns, rows }], rawName }
  // where columns are { header, format } and rows are arrays of values.
  // opts: { columns: [group keys] (default all), lines: bool (default true),
  //         negativeCredit: bool — credit-note amounts written as negatives }
  function toSheets(records, lang, opts) {
    lang = LABELS[lang] ? lang : "en";
    opts = opts || {};
    const L = LABELS[lang];
    const groups = opts.columns || Object.keys(COLUMN_GROUPS);
    const hidden = new Set();
    Object.keys(COLUMN_GROUPS).forEach((g) => {
      if (!groups.includes(g)) COLUMN_GROUPS[g].forEach((k) => hidden.add(k));
    });
    const showTaxCols = groups.includes("taxes");
    // sum: whether the column gets a SUBTOTAL in the table's totals row.
    const col = (key, format) => ({ header: L[key], format, sum: (format === "num" || format === "int") && !NO_SUM.has(key) });
    const taxTypes = showTaxCols ? taxTypesOf(records) : [];
    // "T1 - ضريبه القيمه المضافه" (amount), as on the ETA tax-type list.
    const taxCols = taxTypes.map((t) => ({ header: taxLabel(t, lang), format: "num", sum: true }));
    // Lines also get each tax type's sub type and rate next to its amount.
    const lineTaxCols = taxTypes.flatMap((t) => [
      { header: `${t} ${L.subType}`, format: "text" },
      { header: `${t} ${L.rateShort}`, format: "num" },
      { header: taxLabel(t, lang), format: "num", sum: true },
    ]);
    const invCol = (key) => INVOICE_COLUMNS.find((c) => c[0] === key);
    const invColumns = INVOICE_COLUMNS.filter((c) => !hidden.has(c[0]));
    // Flips the sign of amounts on credit notes when asked to.
    const amount = (r, key, format, v) =>
      opts.negativeCredit && r.type === "C" && format === "num" && !NO_SUM.has(key) && v ? -v : v;

    // Packages that ship the PDFs next to the workbook link each one last.
    const pdfCol = records.some((r) => r.pdfFile) ? [{ header: L.pdfFile, format: "link" }] : [];
    const invoices = {
      key: "invoices",
      name: L.sheetInvoices,
      columns: invColumns.map((c) => col(c[0], c[1])).concat(taxCols, pdfCol),
      rows: records.map((r) =>
        invColumns
          .map((c) => amount(r, c[0], c[1], c[2](r, lang)))
          .concat(taxTypes.map((t) => amount(r, "tax", "num", round(num(r.taxTotals[t])))))
          .concat(pdfCol.length ? [r.pdfFile || null] : [])
      ),
    };

    const linePrefix = LINE_PREFIX.filter((k) => !hidden.has(k) || k === "uuid");
    const lines = {
      key: "lines",
      name: L.sheetLines,
      columns: linePrefix.map((k) => col(k, invCol(k)[1]))
        .concat([col("lineNo", "int")])
        .concat(LINE_COLUMNS.map((c) => col(c[0], c[1])))
        .concat(lineTaxCols),
      rows: [],
    };

    const taxes = {
      key: "taxes",
      name: L.sheetTaxes,
      columns: [
        col("uuid", "text"), col("internalId", "text"), col("type", "text"), col("issueDate", "date"),
        col("lineNo", "int"), col("itemCode", "text"), col("description", "text"),
        col("taxType", "text"), col("taxName", "text"), col("subType", "text"), col("subTypeName", "text"),
        col("rate", "num"), col("amount", "num"),
      ],
      rows: [],
    };

    records.forEach((r) => {
      r.lines.forEach((l, i) => {
        const perType = {};
        l.taxes.forEach((t) => (perType[t.taxType] = (perType[t.taxType] || 0) + t.amount));
        lines.rows.push(
          linePrefix.map((k) => invCol(k)[2](r, lang))
            .concat([i + 1])
            .concat(LINE_COLUMNS.map((c) => amount(r, c[0], c[1], c[2](l))))
            .concat(
              taxTypes.flatMap((t) => {
                const items = l.taxes.filter((x) => x.taxType === t);
                if (!items.length) return [null, null, 0];
                const subs = [...new Set(items.map((x) => x.subType).filter(Boolean))];
                return [
                  subs.map((c) => subTypeLabel(c, lang)).join(" | ") || null,
                  items[0].rate || null,
                  amount(r, "tax", "num", round(perType[t] || 0)),
                ];
              })
            )
        );
        l.taxes.forEach((t) =>
          taxes.rows.push([r.uuid, r.internalId, r.type, toDate(r.dateTimeIssued), i + 1, l.itemCode, l.description,
            t.taxType, (TAX_NAMES[lang] || {})[t.taxType] || "", t.subType, (SUBTYPE_NAMES[lang] || {})[t.subType] || "", t.rate, amount(r, "amount", "num", t.amount)])
        );
      });
    });

    const agg = aggregate(annotate(records.slice()));
    const k = agg.kpis;
    const dates = records.map((r) => toDate(r.dateTimeIssued)).filter(Boolean).sort((a, b) => a - b);
    const groupCols = (first) => [col(first, "text"), col("count", "int"), col("net", "num"), col("tax", "num"), col("total", "num")];
    const groupRows = (groups, label) => groups.map((g) => [label(g.key), g.count, round(g.net), round(g.tax), round(g.total)]);

    const summary = {
      name: L.sheetSummary,
      title: L.title,
      info: [
        [L.generated, new Date()],
        [L.period, dates.length ? `${isoOf(dates[0]).slice(0, 10)} → ${isoOf(dates[dates.length - 1]).slice(0, 10)}` : ""],
      ],
      note: L.creditNote,
      kpis: [
        { label: L.documents, value: k.count, format: "int" },
        { label: L.sales, value: round(k.sales), format: "num" },
        { label: L.discounts, value: round(k.discount), format: "num" },
        { label: L.net, value: round(k.net), format: "num" },
        { label: L.tax, value: round(k.tax), format: "num" },
        { label: L.total, value: round(k.total), format: "num" },
        { label: L.average, value: round(k.total / (k.count || 1)), format: "num" },
      ],
      tables: [
        { key: "byMonth", name: L.byMonth, columns: groupCols("month"), rows: groupRows(agg.byMonth, (x) => x) },
        { key: "byType", name: L.byType, columns: groupCols("typeName"),
          rows: groupRows(groupSum(records, (r) => r.type || "—"), (t) => typeLabel(t, lang)) },
        { key: "byStatus", name: L.byStatus, columns: groupCols("status"),
          rows: groupRows(agg.byStatus, (s) => (lang === "ar" && STATUS_AR[s]) || s) },
        { key: "byDirection", name: L.byDirection, columns: groupCols("direction"),
          rows: groupRows(agg.byDirection, (d) => L[d] || d) },
        { key: "byTaxType", name: L.byTaxType, columns: [col("taxType", "text"), col("amount", "num")],
          rows: agg.byTaxType.map((g) => [taxLabel(g.key, lang), round(g.total)]) },
        { key: "counterparties", name: L.counterparties,
          columns: [col("taxId", "text"), col("name", "text"), col("role", "text"), col("count", "int"),
            col("net", "num"), col("tax", "num"), col("total", "num"), col("lastDocument", "date")],
          rows: agg.byCounterparty.map((g) => [g.key, g.name, g.role === "Supplier" ? L.supplier : L.customer, g.count,
            round(g.net), round(g.tax), round(g.total), toDate(g.last)]) },
        { key: "topItems", name: L.topItems,
          columns: [col("itemCode", "text"), col("description", "text"), col("quantity", "num"), col("total", "num")],
          rows: agg.byItem.slice(0, 20).map((g) => [g.key, g.description, round(g.quantity), round(g.total)]) },
      ].filter((t) => t.rows.length),
    };

    const tables = [invoices];
    if (opts.lines !== false && lines.rows.length) {
      tables.push(lines);
      if (taxes.rows.length) tables.push(taxes);
    }
    return { lang, rtl: lang === "ar", summary, tables, rawName: L.sheetRaw, totalLabel: L.total };
  }

  // Header text (any language) -> column spec.
  function headerIndex(columns) {
    const map = {};
    Object.keys(LABELS).forEach((lang) => columns.forEach((c) => (map[LABELS[lang][c[0]]] = c)));
    return map;
  }
  const INVOICE_HEADERS = headerIndex(INVOICE_COLUMNS);
  const LINE_HEADERS = headerIndex(LINE_COLUMNS);
  const TAX_PREFIXES = Object.keys(LABELS).map((lang) => LABELS[lang].taxPrefix + " ");
  const UUID_HEADERS = Object.keys(LABELS).map((lang) => LABELS[lang].uuid);

  function taxHeader(h) {
    const m = String(h).match(/^(T\d{1,2}) - /);
    if (m) return m[1];
    const prefix = TAX_PREFIXES.find((p) => h.startsWith(p));
    const old = prefix && h.slice(prefix.length).match(/^(T\d+)$/);
    return old ? old[1] : null;
  }

  // Sheet names of an exported workbook, in every language.
  const SHEET_NAMES = {
    invoices: Object.keys(LABELS).map((lang) => LABELS[lang].sheetInvoices),
    lines: Object.keys(LABELS).map((lang) => LABELS[lang].sheetLines),
  };

  // Rebuilds records from an exported workbook's sheets (arrays of row objects).
  function fromSheets(invoiceRows, lineRows) {
    const byUuid = new Map();
    // Skip the tables' totals rows (label sits in the UUID column).
    const totalLabels = Object.keys(LABELS).map((lang) => LABELS[lang].total);
    const isData = (row) => {
      const key = UUID_HEADERS.find((h) => row[h] !== undefined);
      return key && row[key] && !totalLabels.includes(row[key]);
    };
    const records = (invoiceRows || []).filter(isData).map((row) => {
      const r = emptyRecord();
      Object.keys(row).forEach((h) => {
        const c = INVOICE_HEADERS[h];
        const v = row[h];
        if (c && c[3] && v !== undefined && v !== "") c[3](r, v);
        const t = taxHeader(h);
        if (t && num(v)) r.taxTotals[t] = num(v);
      });
      byUuid.set(r.uuid, r);
      return r;
    });
    (lineRows || []).forEach((row) => {
      const uuidKey = UUID_HEADERS.find((h) => row[h] !== undefined);
      const r = byUuid.get(row[uuidKey]);
      if (!r) return;
      const l = { taxes: [] };
      LINE_COLUMNS.forEach((c) => c[3](l, ""));
      Object.keys(row).forEach((h) => {
        const c = LINE_HEADERS[h];
        if (c) c[3](l, row[h]);
        const t = taxHeader(h);
        if (t && num(row[h])) l.taxes.push({ taxType: t, subType: "", rate: 0, amount: num(row[h]) });
      });
      r.lines.push(l);
      r.hasDetails = true;
    });
    // Workbooks exported with "credit notes as negative" store negative
    // amounts; records keep them positive and apply sign() when summing.
    records.forEach((r) => {
      if (r.type !== "C" || (r.totalAmount >= 0 && r.netAmount >= 0)) return;
      ["totalSales", "totalItemsDiscount", "totalDiscount", "netAmount", "extraDiscount", "totalAmount"].forEach(
        (k) => (r[k] = Math.abs(r[k]))
      );
      Object.keys(r.taxTotals).forEach((t) => (r.taxTotals[t] = Math.abs(r.taxTotals[t])));
      r.lines.forEach((l) => {
        LINE_COLUMNS.forEach(([key, format]) => {
          const prop = lineProp(key);
          if (format === "num" && !NO_SUM.has(key) && typeof l[prop] === "number") l[prop] = Math.abs(l[prop]);
        });
        l.taxes.forEach((t) => (t.amount = Math.abs(t.amount)));
      });
    });
    return records;
  }

  // ---------- XML ----------

  function xmlEscape(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function toXml(value, tag, indent) {
    indent = indent || "";
    tag = tag || "document";
    if (Array.isArray(value)) {
      const child = tag.endsWith("s") ? tag.slice(0, -1) : "item";
      return (
        `${indent}<${tag}>\n` +
        value.map((v) => toXml(v, child, indent + "  ")).join("") +
        `${indent}</${tag}>\n`
      );
    }
    if (value && typeof value === "object") {
      return (
        `${indent}<${tag}>\n` +
        Object.keys(value)
          .map((k) => toXml(value[k], k, indent + "  "))
          .join("") +
        `${indent}</${tag}>\n`
      );
    }
    if (value === null || value === undefined) return `${indent}<${tag}/>\n`;
    return `${indent}<${tag}>${xmlEscape(value)}</${tag}>\n`;
  }

  root.EtaModel = {
    TYPE_NAMES,
    num,
    pick,
    sign,
    taxOf,
    typeCode,
    monthKey,
    toDate,
    normalizeSummary,
    normalizeDocument,
    annotate,
    aggregate,
    toSheets,
    fromSheets,
    SHEET_NAMES,
    COLUMN_GROUPS,
    DETAIL_GROUPS,
    shareLink,
    printLink,
    LABELS,
    typeLabel,
    statusLabel,
    taxLabel,
    subTypeLabel,
    toXml: (doc) => '<?xml version="1.0" encoding="UTF-8"?>\n' + toXml(doc, "document"),
  };
})(typeof window !== "undefined" ? window : this);
