// Dashboard page: shows the last data sent from the portal, or any Excel/JSON
// file previously exported by the extension.
(() => {
  const app = document.getElementById("app");
  const LOGO = "icons/brand-logo.png";
  let current = null;

  function actions() {
    const wrap = document.createDocumentFragment();
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".xlsx,.xls,.json";
    input.hidden = true;
    input.onchange = () => input.files[0] && loadFile(input.files[0]);

    const open = button("Open Excel / JSON…", () => input.click());
    wrap.append(input, open);
    if (current && current.records.length) {
      wrap.append(button("Save as HTML", saveHtml));
      wrap.append(button("Save as Excel", saveExcel));
    }
    return wrap;
  }

  function button(label, onClick) {
    const b = document.createElement("button");
    b.className = "ev-btn";
    b.textContent = label;
    b.onclick = onClick;
    return b;
  }

  function show(data) {
    current = data;
    document.title = data.title || "ETA Invoice Dashboard";
    if (!data.records.length) {
      EtaViewer.mount(app, [], { title: "ETA Invoice Dashboard", logo: LOGO, actions: actions() });
      app.querySelector(".ev-view").innerHTML =
        '<p class="ev-empty">No data yet. On the ETA documents page open “ETA Helper” and press “TABLE”, or open an Excel/JSON file exported by this extension.</p>';
      return;
    }
    EtaViewer.mount(app, EtaModel.annotate(data.records), { title: data.title, logo: LOGO, actions: actions() });
  }

  async function loadFile(file) {
    try {
      let records;
      if (/\.json$/i.test(file.name)) {
        const parsed = JSON.parse(await file.text());
        const list = Array.isArray(parsed) ? parsed : parsed.records || [parsed];
        // Either our own records, or raw ETA documents (invoice/receipt JSON).
        records = list.map((x) =>
          x && x.issuer && "lines" in x ? x : EtaModel.normalizeDocument(x, EtaModel.normalizeSummary(x))
        );
      } else {
        const wb = XLSX.read(await file.arrayBuffer(), { cellDates: true });
        // Sheet names depend on the language the workbook was exported in.
        const rows = (names) => {
          const name = names.find((n) => wb.Sheets[n]);
          return name ? XLSX.utils.sheet_to_json(wb.Sheets[name], { defval: "" }) : null;
        };
        const invoices = rows(EtaModel.SHEET_NAMES.invoices);
        if (!invoices) throw new Error('This workbook has no "Invoices" sheet. Export it with the ETA Helper first.');
        records = EtaModel.fromSheets(invoices, rows(EtaModel.SHEET_NAMES.lines));
      }
      show({ title: file.name.replace(/\.[^.]+$/, ""), records });
    } catch (e) {
      alert("Could not open file: " + e.message);
    }
  }

  async function saveHtml() {
    const text = (p) => fetch(p).then((r) => r.text());
    const [css, model, brand, tax, viewer, logo] = await Promise.all([
      text("viewer/viewer.css"), text("viewer/model.js"), text("viewer/brand.js"), text("viewer/tax.js"), text("viewer/viewer.js"), logoDataUri(),
    ]);
    const js = (s) => s.replace(/<\/script/gi, "<\\/script");
    const title = current.title || "ETA Invoices";
    const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title.replace(/</g, "&lt;")}</title><style>${css}</style></head><body><div id="app"></div>
<script>window.ETA_DATA = ${JSON.stringify(current.records).replace(/</g, "\\u003c")};</script>
<script>${js(model)}</script><script>${js(brand)}</script><script>${js(tax)}</script><script>${js(viewer)}</script>
<script>EtaViewer.mount(document.getElementById("app"), EtaModel.annotate(window.ETA_DATA), { title: ${JSON.stringify(title)}, logo: ${JSON.stringify(logo)} });</script>
</body></html>`;
    download(new Blob([page], { type: "text/html" }), title + ".html");
  }

  // Uses the language last chosen in the portal dialog.
  async function saveExcel() {
    const { settings } = await chrome.storage.local.get("settings");
    await EtaWorkbook.save(current.records, {
      lang: (settings && settings.language) || "en",
      columns: settings && settings.columns,
      negativeCredit: settings && settings.negativeCredit,
      logo: await (await fetch(LOGO)).arrayBuffer(),
      fileName: (current.title || "ETA Invoices").replace(/[\\/:*?"<>|]/g, "_") + ".xlsx",
    });
  }

  // data: URI so the saved HTML shows the logo offline.
  async function logoDataUri() {
    const blob = await (await fetch(LOGO)).blob();
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => resolve("");
      reader.readAsDataURL(blob);
    });
  }

  function download(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name.replace(/[\\/:*?"<>|]/g, "_");
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  chrome.storage.local.get("dashboardData").then((s) => {
    const data = s.dashboardData;
    show(data ? { title: data.title, records: data.records } : { records: [] });
  });
})();
