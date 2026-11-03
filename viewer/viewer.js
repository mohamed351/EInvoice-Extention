// Invoice dashboard + viewer. Used by dashboard.html and inlined into exported
// HTML files, so it must stay dependency-free (only EtaModel).
(function (root) {
  const M = root.EtaModel;
  const PAGE = 100;

  const fmt = (n) =>
    (n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtShort = (n) => {
    const a = Math.abs(n);
    if (a >= 1e9) return (n / 1e9).toFixed(1) + "B";
    if (a >= 1e6) return (n / 1e6).toFixed(1) + "M";
    if (a >= 1e3) return (n / 1e3).toFixed(1) + "K";
    return Math.round(n).toString();
  };
  const day = (v) => {
    const d = M.toDate(v);
    return d ? d.toISOString().slice(0, 10) : "";
  };
  const esc = (s) =>
    String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // Relative link to a packaged PDF ("pdf/INV 1.pdf" -> "pdf/INV%201.pdf").
  const pdfHref = (p) => p.split("/").map(encodeURIComponent).join("/");
  const typeName = (t) => M.TYPE_NAMES[t] || t || "—";

  // Branded header with the animated circuit; plain header without brand.js.
  function brandHeader(opts, inner) {
    const brand = root.EtaBrand;
    if (!brand) return `<header class="ev-top"><div class="ev-top-text">${inner}</div><div class="ev-top-actions"></div></header>`;
    return `<style>${brand.CSS}</style>
      <header class="ev-top brand-header">
        ${brand.circuitSvg()}
        ${opts.logo ? `<a class="brand-logo" href="${brand.WEBSITE}" target="_blank" rel="noopener"><img src="${esc(opts.logo)}" alt="Arab Computers"></a>` : ""}
        <div class="ev-top-text">${inner}</div>
        <div class="ev-top-actions"></div>
      </header>`;
  }

  function mount(el, records, opts) {
    opts = opts || {};
    const state = { tab: "dashboard", q: "", from: "", to: "", type: "", status: "", direction: "", party: "", sort: "date", dir: -1, page: 0 };
    const uniq = (fn) => [...new Set(records.map(fn).filter(Boolean))].sort();
    const dates = records.map((r) => day(r.dateTimeIssued)).filter(Boolean).sort();
    const hasLines = records.some((r) => r.lines.length);
    // Special packages ship each invoice's PDF next to the HTML file.
    const hasPdf = records.some((r) => r.pdfFile);
    // Period filter values: "YYYY-MM" (month) or "YYYY-Qn" (quarter).
    const quarterOf = (month) => month.slice(0, 4) + "-Q" + Math.ceil(+month.slice(5) / 3);
    const months = uniq((r) => (r.dateTimeIssued ? M.monthKey(r.dateTimeIssued) : "")).reverse();
    const quarters = [...new Set(months.map(quarterOf))];
    const periodOptions =
      (quarters.length ? `<optgroup label="Quarters / ربع سنوي">${quarters.map((p) => `<option>${p}</option>`).join("")}</optgroup>` : "") +
      (months.length ? `<optgroup label="Months / شهري">${months.map((p) => `<option>${p}</option>`).join("")}</optgroup>` : "");

    el.innerHTML = `
      <div class="ev">
        ${brandHeader(opts, `
          <h1>${esc(opts.title || "ETA Invoices")}</h1>
          <p class="ev-sub">${records.length} documents${dates.length ? ` · ${dates[0]} → ${dates[dates.length - 1]}` : ""}${hasLines ? "" : " · headers only (no line details)"}</p>`)}
        <div class="ev-filters">
          <input type="search" data-f="q" placeholder="Search tax ID, name, internal ID, UUID, item…">
          <select data-f="period" title="Month or quarter"><option value="">All periods</option>${periodOptions}</select>
          <label>From <input type="date" data-f="from"></label>
          <label>To <input type="date" data-f="to"></label>
          <select data-f="type"><option value="">All types</option>${uniq((r) => r.type).map((t) => `<option value="${esc(t)}">${esc(typeName(t))}</option>`).join("")}</select>
          <select data-f="status"><option value="">All statuses</option>${uniq((r) => r.status).map((s) => `<option>${esc(s)}</option>`).join("")}</select>
          <select data-f="direction"><option value="">All directions</option>${uniq((r) => r.direction).map((d) => `<option value="${esc(d)}">${d === "sent" ? "Sales (sent)" : d === "received" ? "Purchases (received)" : esc(d)}</option>`).join("")}</select>
          <span class="ev-chip" hidden></span>
          <button class="ev-link" data-reset>Reset</button>
        </div>
        <nav class="ev-tabs">
          <button data-tab="dashboard" class="on">Dashboard</button>
          <button data-tab="invoices">Invoices</button>
          <button data-tab="taxpayers">Taxpayers</button>
          ${hasLines ? '<button data-tab="items">Items</button>' : ""}
          ${root.EtaTax ? '<button data-tab="tax">Tax returns 10 / 41 · الإقرارات</button>' : ""}
        </nav>
        <main class="ev-view"></main>
        <div class="ev-modal" hidden><div class="ev-sheet"></div></div>
      </div>`;

    const q = (s) => el.querySelector(s);
    const view = q(".ev-view");
    const modal = q(".ev-modal");
    if (opts.actions) q(".ev-top-actions").append(opts.actions);

    el.querySelectorAll("[data-f]").forEach((input) =>
      input.addEventListener("input", () => {
        state[input.dataset.f] = input.value.trim();
        state.page = 0;
        render();
      })
    );
    q("[data-reset]").onclick = () => {
      Object.assign(state, { q: "", period: "", from: "", to: "", type: "", status: "", direction: "", party: "", page: 0 });
      el.querySelectorAll("[data-f]").forEach((i) => (i.value = ""));
      render();
    };
    el.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => setTab(b.dataset.tab)));

    function setTab(tab) {
      state.tab = tab;
      state.page = 0;
      state.sort = tab === "invoices" ? "date" : "total";
      state.dir = -1;
      el.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
      q(".ev").classList.toggle("ev-tab-tax", tab === "tax");
      render();
    }

    function setParty(id) {
      state.party = id;
      state.page = 0;
      setTab("invoices");
    }

    function filtered() {
      const text = state.q.toLowerCase();
      return records.filter((r) => {
        const d = day(r.dateTimeIssued);
        if (state.period) {
          const month = M.monthKey(r.dateTimeIssued);
          if ((state.period.includes("Q") ? quarterOf(month) : month) !== state.period) return false;
        }
        if (state.from && d < state.from) return false;
        if (state.to && d > state.to) return false;
        if (state.type && r.type !== state.type) return false;
        if (state.status && r.status !== state.status) return false;
        if (state.direction && r.direction !== state.direction) return false;
        if (state.party && r.issuer.id !== state.party && r.receiver.id !== state.party) return false;
        if (!text) return true;
        if (
          [r.uuid, r.internalId, r.issuer.id, r.issuer.name, r.receiver.id, r.receiver.name]
            .some((v) => String(v || "").toLowerCase().includes(text))
        )
          return true;
        return r.lines.some((l) =>
          [l.description, l.itemCode, l.internalCode].some((v) => String(v || "").toLowerCase().includes(text))
        );
      });
    }

    function render() {
      const chip = q(".ev-chip");
      chip.hidden = !state.party;
      if (state.party) {
        const r = records.find((x) => x.issuer.id === state.party || x.receiver.id === state.party);
        const p = r && (r.issuer.id === state.party ? r.issuer : r.receiver);
        chip.innerHTML = `Taxpayer: <b dir="auto">${esc(p ? p.name : state.party)}</b> <button title="Remove">×</button>`;
        chip.querySelector("button").onclick = () => {
          state.party = "";
          render();
        };
      }
      const rows = filtered();
      ({ dashboard: renderDashboard, invoices: renderInvoices, taxpayers: renderTaxpayers, items: renderItems, tax: renderTax })[state.tab](rows);
    }

    // ---------- tax returns ----------

    function renderTax(rows) {
      const range = [state.from, state.to].filter(Boolean).join(" → ");
      root.EtaTax.render(view, rows, {
        period: [state.period, range].filter(Boolean).join(" · "),
        status: state.status,
        query: state.q,
      });
    }

    // ---------- dashboard ----------

    function renderDashboard(rows) {
      if (!rows.length) return (view.innerHTML = `<p class="ev-empty">No documents match the filters.</p>`);
      const a = M.aggregate(rows);
      const k = a.kpis;
      view.innerHTML = `
        <section class="ev-kpis">
          ${kpi("Documents", k.count.toLocaleString("en-US"))}
          ${kpi("Total sales", fmt(k.sales))}
          ${kpi("Discounts", fmt(k.discount))}
          ${kpi("Net amount", fmt(k.net))}
          ${kpi("Tax", fmt(k.tax))}
          ${kpi("Total amount", fmt(k.total), "Average " + fmt(k.total / (k.count || 1)))}
        </section>
        <section class="ev-card ev-wide">
          <h2>By month <span class="ev-legend"><i class="c1"></i>Net <i class="c2"></i>Tax</span></h2>
          ${monthChart(a.byMonth)}
        </section>
        <div class="ev-cols">
          <section class="ev-card"><h2>Top counterparties <small>by total</small></h2>${hbars(a.byCounterparty.slice(0, 10), (g) => g.name || g.key, (g) => g.total, (g) => g.key)}</section>
          <section class="ev-card"><h2>Tax by type</h2>${a.byTaxType.length ? hbars(a.byTaxType, (g) => g.key, (g) => g.total) : `<p class="ev-empty">Tax breakdown needs the “Full” detail export.</p>`}</section>
          <section class="ev-card"><h2>Document types</h2>${hbars(a.byType, (g) => `${g.key} (${g.count})`, (g) => g.total)}</section>
          <section class="ev-card"><h2>Status</h2>${hbars(a.byStatus, (g) => `${g.key} (${g.count})`, (g) => g.count, null, (v) => v.toLocaleString("en-US"))}</section>
          ${a.byDirection.length > 1 ? `<section class="ev-card"><h2>Sales vs purchases</h2>${hbars(a.byDirection, (g) => (g.key === "sent" ? "Sales" : g.key === "received" ? "Purchases" : g.key) + ` (${g.count})`, (g) => g.total)}</section>` : ""}
          ${a.byItem.length ? `<section class="ev-card"><h2>Top items <small>by total</small></h2>${hbars(a.byItem.slice(0, 10), (g) => g.description || g.key, (g) => g.total)}</section>` : ""}
        </div>`;
      view.querySelectorAll("[data-party]").forEach((b) => (b.onclick = () => setParty(b.dataset.party)));
    }

    function kpi(label, value, sub) {
      return `<div class="ev-kpi"><span>${label}</span><b>${value}</b>${sub ? `<small>${sub}</small>` : ""}</div>`;
    }

    function hbars(groups, labelFn, valueFn, partyFn, format) {
      format = format || fmt;
      const max = Math.max(...groups.map((g) => Math.abs(valueFn(g))), 1);
      return `<div class="ev-hbars">${groups
        .map((g) => {
          const v = valueFn(g);
          const party = partyFn ? partyFn(g) : "";
          return `<div class="ev-hbar${party ? " ev-click" : ""}" ${party ? `data-party="${esc(party)}" title="Show invoices for ${esc(party)}"` : ""}>
            <span class="ev-hbar-label" dir="auto">${esc(labelFn(g))}</span>
            <span class="ev-hbar-track"><span class="ev-hbar-fill${v < 0 ? " neg" : ""}" style="width:${(Math.abs(v) / max) * 100}%"></span></span>
            <span class="ev-hbar-value">${format(v)}</span>
          </div>`;
        })
        .join("")}</div>`;
    }

    function monthChart(months) {
      if (!months.length) return "";
      const W = 900, H = 260, L = 56, B = 28, T = 10;
      const max = Math.max(...months.map((m) => Math.max(0, m.net) + Math.max(0, m.tax)), 1);
      const step = (W - L) / months.length;
      const bw = Math.max(4, Math.min(48, step * 0.65));
      const y = (v) => T + (H - B - T) * (1 - v / max);
      const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
      const labelEvery = Math.ceil(months.length / 12);
      return `<svg class="ev-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Net and tax by month">
        ${ticks.map((t) => `<line x1="${L}" x2="${W}" y1="${y(t)}" y2="${y(t)}" class="ev-grid"/><text x="${L - 6}" y="${y(t) + 4}" text-anchor="end" class="ev-axis">${fmtShort(t)}</text>`).join("")}
        ${months
          .map((m, i) => {
            const x = L + i * step + (step - bw) / 2;
            const net = Math.max(0, m.net), tax = Math.max(0, m.tax);
            return `<g><title>${m.key}\n${m.count} documents\nNet: ${fmt(m.net)}\nTax: ${fmt(m.tax)}\nTotal: ${fmt(m.total)}</title>
              <rect x="${x}" y="${y(net)}" width="${bw}" height="${H - B - y(net)}" class="c1" rx="2"/>
              <rect x="${x}" y="${y(net + tax)}" width="${bw}" height="${y(net) - y(net + tax)}" class="c2" rx="2"/>
              ${i % labelEvery === 0 ? `<text x="${x + bw / 2}" y="${H - 8}" text-anchor="middle" class="ev-axis">${m.key}</text>` : ""}</g>`;
          })
          .join("")}
      </svg>`;
    }

    // ---------- invoices ----------

    const SORTS = {
      date: (r) => r.dateTimeIssued || "",
      type: (r) => r.type,
      internalId: (r) => r.internalId,
      party: (r) => (r.counterparty && r.counterparty.name) || "",
      status: (r) => r.status,
      net: (r) => M.sign(r) * r.netAmount,
      tax: (r) => M.sign(r) * M.taxOf(r),
      total: (r) => M.sign(r) * r.totalAmount,
    };

    function sortRows(rows) {
      const key = SORTS[state.sort];
      return rows.slice().sort((a, b) => {
        const x = key(a), y = key(b);
        return (x > y ? 1 : x < y ? -1 : 0) * state.dir;
      });
    }

    function th(key, label, cls) {
      const arrow = state.sort === key ? (state.dir > 0 ? " ▲" : " ▼") : "";
      return `<th class="${cls || ""}" data-sort="${key}">${label}${arrow}</th>`;
    }

    function bindSort() {
      view.querySelectorAll("[data-sort]").forEach((h) =>
        (h.onclick = () => {
          state.dir = state.sort === h.dataset.sort ? -state.dir : -1;
          state.sort = h.dataset.sort;
          render();
        })
      );
    }

    function pager(total) {
      const pages = Math.ceil(total / PAGE);
      if (pages <= 1) return "";
      return `<div class="ev-pager"><button data-page="-1" ${state.page ? "" : "disabled"}>‹ Prev</button>
        <span>Page ${state.page + 1} / ${pages}</span>
        <button data-page="1" ${state.page + 1 < pages ? "" : "disabled"}>Next ›</button></div>`;
    }

    function bindPager() {
      view.querySelectorAll("[data-page]").forEach((b) =>
        (b.onclick = () => {
          state.page += +b.dataset.page;
          render();
          view.scrollIntoView();
        })
      );
    }

    function renderInvoices(rows) {
      const sorted = sortRows(rows);
      const pageRows = sorted.slice(state.page * PAGE, (state.page + 1) * PAGE);
      const totals = M.aggregate(rows).kpis;
      view.innerHTML = `
        <div class="ev-bar">
          <span>${rows.length} documents · Net <b>${fmt(totals.net)}</b> · Tax <b>${fmt(totals.tax)}</b> · Total <b>${fmt(totals.total)}</b></span>
          <button class="ev-btn" data-csv>Download CSV</button>
        </div>
        <div class="ev-table-wrap"><table class="ev-table">
          <thead><tr>${th("date", "Date")}${th("type", "Type")}${th("internalId", "Internal ID")}${th("party", "Counterparty")}${th("status", "Status")}${th("net", "Net", "n")}${th("tax", "Tax", "n")}${th("total", "Total", "n")}${hasPdf ? "<th>PDF</th>" : ""}</tr></thead>
          <tbody>${pageRows
            .map((r, i) => {
              const p = r.counterparty || r.receiver;
              const s = M.sign(r);
              return `<tr data-i="${state.page * PAGE + i}">
                <td>${day(r.dateTimeIssued)}</td>
                <td><span class="ev-tag t-${esc(r.type)}">${esc(typeName(r.type))}</span></td>
                <td>${esc(r.internalId)}</td>
                <td><span dir="auto">${esc(p.name)}</span><small>${esc(p.id)}</small></td>
                <td><span class="ev-status s-${esc(String(r.status).toLowerCase())}">${esc(r.status)}</span></td>
                <td class="n">${fmt(s * r.netAmount)}</td>
                <td class="n">${fmt(s * M.taxOf(r))}</td>
                <td class="n">${fmt(s * r.totalAmount)}</td>${hasPdf ? `<td>${r.pdfFile ? `<a class="ev-pdf-link" href="${esc(pdfHref(r.pdfFile))}" target="_blank" rel="noopener">PDF</a>` : ""}</td>` : ""}</tr>`;
            })
            .join("")}</tbody>
        </table></div>
        ${rows.length ? pager(rows.length) : `<p class="ev-empty">No documents match the filters.</p>`}`;
      bindSort();
      bindPager();
      view.querySelectorAll("tbody tr").forEach((tr) => (tr.onclick = () => openInvoice(sorted, +tr.dataset.i)));
      view.querySelectorAll(".ev-pdf-link").forEach((a) => (a.onclick = (e) => e.stopPropagation()));
      q("[data-csv]").onclick = () => downloadCsv(sorted);
    }

    function downloadCsv(rows) {
      const header = ["Date", "Type", "Internal ID", "UUID", "Status", "Direction", "Issuer Tax ID", "Issuer Name", "Receiver Tax ID", "Receiver Name", "Net", "Tax", "Total"];
      const lines = rows.map((r) =>
        [day(r.dateTimeIssued), r.type, r.internalId, r.uuid, r.status, r.direction, r.issuer.id, r.issuer.name, r.receiver.id, r.receiver.name, r.netAmount, M.taxOf(r).toFixed(5), r.totalAmount]
          .map((v) => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`)
          .join(",")
      );
      const blob = new Blob(["﻿" + [header.join(","), ...lines].join("\r\n")], { type: "text/csv" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "invoices.csv";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }

    // ---------- taxpayers ----------

    function renderTaxpayers(rows) {
      const groups = M.aggregate(rows).byCounterparty;
      const key = { name: (g) => g.name, count: (g) => g.count, net: (g) => g.net, tax: (g) => g.tax, last: (g) => g.last || "" }[state.sort] || ((g) => Math.abs(g.total));
      groups.sort((a, b) => {
        const x = key(a), y = key(b);
        return (x > y ? 1 : x < y ? -1 : 0) * state.dir;
      });
      const pageRows = groups.slice(state.page * PAGE, (state.page + 1) * PAGE);
      view.innerHTML = `
        <div class="ev-bar"><span>${groups.length} taxpayers. Use the search box above to find one by tax ID or name. Click a row to see its invoices.</span></div>
        <div class="ev-table-wrap"><table class="ev-table">
          <thead><tr><th>Tax ID</th>${th("name", "Name")}<th>Role</th>${th("count", "Documents", "n")}${th("net", "Net", "n")}${th("tax", "Tax", "n")}${th("total", "Total", "n")}${th("last", "Last document")}</tr></thead>
          <tbody>${pageRows
            .map((g) => `<tr data-party="${esc(g.key)}"><td>${esc(g.key || "—")}</td><td dir="auto">${esc(g.name)}</td><td>${g.role}</td>
              <td class="n">${g.count}</td><td class="n">${fmt(g.net)}</td><td class="n">${fmt(g.tax)}</td><td class="n">${fmt(g.total)}</td><td>${day(g.last)}</td></tr>`)
            .join("")}</tbody>
        </table></div>${pager(groups.length)}`;
      bindSort();
      bindPager();
      view.querySelectorAll("[data-party]").forEach((tr) => (tr.onclick = () => setParty(tr.dataset.party)));
    }

    // ---------- items ----------

    function renderItems(rows) {
      const items = M.aggregate(rows).byItem;
      const pageRows = items.slice(state.page * PAGE, (state.page + 1) * PAGE);
      view.innerHTML = `
        <div class="ev-bar"><span>${items.length} distinct items</span></div>
        <div class="ev-table-wrap"><table class="ev-table">
          <thead><tr><th>Code</th><th>Description</th><th class="n">Quantity</th><th class="n">Total</th></tr></thead>
          <tbody>${pageRows.map((g) => `<tr><td>${esc(g.key)}</td><td dir="auto">${esc(g.description)}</td><td class="n">${fmt(g.quantity)}</td><td class="n">${fmt(g.total)}</td></tr>`).join("")}</tbody>
        </table></div>${pager(items.length)}`;
      bindPager();
    }

    // ---------- single invoice ----------

    function openInvoice(list, index) {
      const r = list[index];
      const sheet = q(".ev-sheet");
      const verify = M.shareLink(r);
      sheet.innerHTML = `
        <div class="ev-sheet-bar">
          <button class="ev-btn ev-ghost" data-nav="-1" ${index ? "" : "disabled"}>‹</button>
          <button class="ev-btn ev-ghost" data-nav="1" ${index + 1 < list.length ? "" : "disabled"}>›</button>
          <span class="ev-sheet-count">${index + 1} / ${list.length}</span>
          <span></span>
          <div class="ev-print-group" role="group" aria-label="Print">
            <button class="ev-btn" data-print="layout" title="Print this layout">Print</button>
            <button class="ev-btn ev-alt" data-print="portal" title="The ETA portal's print page (portal sign-in needed)">ETA print page</button>
            <button class="ev-btn ev-alt" data-print="official" title="${verify ? "Public verification page with the official document" : "Official PDF (needs the portal)"}">Official PDF</button>
          </div>
          <button class="ev-btn ev-ghost" data-close title="Close">✕</button>
        </div>
        ${invoiceHtml(r, { logo: opts.logo })}`;
      modal.hidden = false;
      document.body.classList.add("ev-modal-open");
      sheet.querySelectorAll("[data-nav]").forEach((b) => (b.onclick = () => openInvoice(list, index + +b.dataset.nav)));
      sheet.querySelector("[data-close]").onclick = closeInvoice;
      sheet.querySelectorAll("[data-print]").forEach((b) =>
        (b.onclick = () => {
          const mode = b.dataset.print;
          if (mode === "layout") return window.print();
          if (mode === "official" && r.pdfFile) return window.open(pdfHref(r.pdfFile), "_blank", "noopener");
          window.open(mode === "official" && verify ? verify : M.printLink(r), "_blank", "noopener");
        })
      );
      modal.onclick = (e) => e.target === modal && closeInvoice();
      modal._nav = (d) => {
        const n = index + d;
        if (n >= 0 && n < list.length) openInvoice(list, n);
      };
    }

    function closeInvoice() {
      modal.hidden = true;
      document.body.classList.remove("ev-modal-open");
    }

    document.addEventListener("keydown", (e) => {
      if (modal.hidden) return;
      if (e.key === "Escape") closeInvoice();
      if (e.key === "ArrowRight") modal._nav && modal._nav(1);
      if (e.key === "ArrowLeft") modal._nav && modal._nav(-1);
    });

    render();
  }

  // ---------- printable invoice (also used by the portal dialog) ----------

  function partyBox(title, p, activity) {
    const kind = { B: "Business", P: "Person", F: "Foreigner" }[p.type] || p.type || "";
    return `<div class="ev-party"><span>${title}</span><b dir="auto">${esc(p.name || "—")}</b>
      <div>Tax ID: ${esc(p.id || "—")}${kind ? " · " + esc(kind) : ""}${activity ? " · Activity " + esc(activity) : ""}</div>
      ${p.address ? `<div dir="auto">${esc(p.address)}</div>` : ""}</div>`;
  }

  function totalRow(label, v) {
    return `<div><span>${label}</span><b>${fmt(v)}</b></div>`;
  }

  // opts: { logo } — logo URL for the footer.
  function invoiceHtml(r, opts) {
    opts = opts || {};
    const taxTypes = Object.keys(r.taxTotals);
    const verify = M.shareLink(r);
    const brand = root.EtaBrand;
    return `<article class="ev-doc">
      <div class="ev-doc-head">
        <div>
          <p class="ev-doc-issuer" dir="auto">${esc(r.issuer.name)}</p>
          <h2>${esc(typeName(r.type))}</h2><p>No. <b>${esc(r.internalId)}</b></p>
        </div>
        <div class="ev-doc-meta">
          <div><span>Issued</span>${esc(day(r.dateTimeIssued))}</div>
          ${r.dateTimeReceived ? `<div><span>Received</span>${esc(day(r.dateTimeReceived))}</div>` : ""}
          <div><span>Status</span>${esc(r.status || "—")}</div>
          ${r.typeVersion ? `<div><span>Version</span>${esc(r.typeVersion)}</div>` : ""}
          ${r.purchaseOrderReference ? `<div><span>Purchase order</span>${esc(r.purchaseOrderReference)}</div>` : ""}
          ${r.salesOrderReference ? `<div><span>Sales order</span>${esc(r.salesOrderReference)}</div>` : ""}
          <div class="ev-uuid"><span>UUID</span>${esc(r.uuid)}</div>
        </div>
      </div>
      <div class="ev-parties">
        ${partyBox("Issuer", r.issuer, r.activityCode)}
        ${partyBox("Receiver", r.receiver)}
      </div>
      ${r.lines.length ? `<div class="ev-table-wrap"><table class="ev-table ev-lines">
        <thead><tr><th>#</th><th>Description</th><th>Code</th><th class="n">Qty</th><th>Unit</th><th class="n">Unit price</th><th class="n">Sales</th><th class="n">Discount</th><th class="n">Net</th><th>Taxes</th><th class="n">Total</th></tr></thead>
        <tbody>${r.lines
          .map((l, i) => `<tr><td>${i + 1}</td><td dir="auto">${esc(l.description)}</td><td>${esc(l.itemType)} ${esc(l.itemCode)}<small>${esc(l.internalCode)}</small></td>
            <td class="n">${fmt(l.quantity)}</td><td>${esc(l.unitType)}</td>
            <td class="n">${fmt(l.unitPrice)}${l.currency && l.currency !== "EGP" ? `<small>${fmt(l.unitPriceSold)} ${esc(l.currency)}</small>` : ""}</td>
            <td class="n">${fmt(l.salesTotal)}</td><td class="n">${fmt(l.discountAmount + l.itemsDiscount)}</td><td class="n">${fmt(l.netTotal)}</td>
            <td>${l.taxes.map((t) => `${esc(t.taxType)}${t.subType ? "/" + esc(t.subType) : ""}${t.rate ? " " + t.rate + "%" : ""}: ${fmt(t.amount)}`).join("<br>")}</td>
            <td class="n">${fmt(l.total)}</td></tr>`)
          .join("")}</tbody></table></div>`
        : `<p class="ev-empty">Line details were not included in this export.</p>`}
      <div class="ev-totals">
        ${totalRow("Total sales", r.totalSales)}
        ${r.totalItemsDiscount ? totalRow("Items discount", r.totalItemsDiscount) : ""}
        ${totalRow("Total discount", r.totalDiscount)}
        ${totalRow("Net amount", r.netAmount)}
        ${taxTypes.length ? taxTypes.map((t) => totalRow(M.taxLabel(t, "en"), r.taxTotals[t])).join("") : totalRow("Tax", M.taxOf(r))}
        ${r.extraDiscount ? totalRow("Extra discount", r.extraDiscount) : ""}
        <div class="ev-grand"><span>Total amount</span><b>${fmt(r.totalAmount)} EGP</b></div>
      </div>
      ${r.references && r.references.length ? `<p class="ev-sub">References: ${r.references.map(esc).join(", ")}</p>` : ""}
      ${r.pdfFile ? `<p class="ev-doc-pdf"><a href="${esc(pdfHref(r.pdfFile))}" target="_blank" rel="noopener">📄 PDF · ${esc(r.pdfFile)}</a></p>` : ""}
      <footer class="ev-doc-foot">
        <div>${verify ? `Verify: <a href="${esc(verify)}" target="_blank" rel="noopener">${esc(verify)}</a>` : ""}</div>
        ${brand ? `<a class="ev-doc-brand" href="${brand.WEBSITE}" target="_blank" rel="noopener">${opts.logo ? `<img src="${esc(opts.logo)}" alt="">` : ""}<span>${brand.WEBSITE_LABEL}</span></a>` : ""}
      </footer>
    </article>`;
  }

  root.EtaViewer = { mount, invoiceHtml };
})(typeof window !== "undefined" ? window : this);
