// The helper dialog. Rendered inside a shadow root so the portal's CSS and
// ours never collide. Re-rendered when the language changes.
const EtaUI = (() => {
  const t = EtaI18n.t;
  let shadow;
  let controller = null;
  let tab = "download";
  let progressState = null;
  const $ = (sel) => shadow.querySelector(sel);
  const $$ = (sel) => [...shadow.querySelectorAll(sel)];

  const SETTINGS_KEY = "settings";
  const COLUMN_KEYS = Object.keys(EtaModel.COLUMN_GROUPS);
  const NAME_KEYS = Object.keys(EtaExport.NAME_PARTS);
  const COLUMN_SECTIONS = {
    grpDocument: ["docType", "version", "status", "uuid", "internalId"],
    grpDates: ["issueDate", "receivedDate"],
    grpParties: ["issuer", "receiver"],
    grpRefs: ["purchaseOrder", "salesOrder", "link", "signature"],
    grpAmounts: ["taxes", "discounts"],
  };
  const SWITCHES = ["lines", "negativeCredit", "ignoreInvalid", "merge", "folderSeller", "folderBuyer"];
  const DEFAULTS = {
    language: "ar",
    scope: "portal",
    source: "documents",
    direction: "",
    status: "Valid",
    documentType: "I",
    uuidSource: "documents",
    printSource: "documents",
    printMode: "official",
    printWhat: "single",
    concurrency: "5",
    columns: COLUMN_KEYS,
    nameParts: ["internalId", "date"],
    folderSeller: false,
    folderBuyer: false,
    lines: true,
    negativeCredit: true,
    ignoreInvalid: false,
    merge: false,
  };
  let settings = Object.assign({}, DEFAULTS);

  // Feather-style icons (24x24, stroke).
  const ICON = {
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/>',
    printer: '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 14h12v8H6z"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
    layers: '<path d="M12 2l10 5-10 5L2 7z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
    grid: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/>',
    code: '<path d="M16 18l6-6-6-6"/><path d="M8 6l-6 6 6 6"/>',
    chart: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20"/>',
    tag: '<path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8z"/><circle cx="7" cy="7" r="1.5"/>',
    sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    x: '<path d="M18 6L6 18M6 6l12 12"/>',
    check: '<path d="M20 6L9 17l-5-5"/>',
    portal: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
    filter: '<path d="M22 3H2l8 9.5V19l4 2v-8.5z"/>',
    pointer: '<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
    star: '<path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
    html: '<path d="M4 3h16l-1.5 16L12 21l-6.5-2z"/><path d="M8 8h8l-.5 5-3.5 1-3.5-1"/>',
  };
  const icon = (name, size) =>
    `<svg class="i" width="${size || 18}" height="${size || 18}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;

  const STYLE = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: "Segoe UI", "Cairo", Tahoma, Arial, sans-serif; }
    ${EtaBrand.CSS}
    dialog { border: none; border-radius: 18px; padding: 0; box-shadow: 0 30px 80px rgba(7,18,51,.45);
      width: min(1060px, 96vw); max-height: 94vh; color: #1d2433; background: #f4f6fb; overflow: hidden; }
    dialog::backdrop { background: rgba(7, 12, 30, .55); backdrop-filter: blur(2px); }
    .wrap { display: flex; flex-direction: column; max-height: 94vh; }
    .i { flex: none; }

    header.brand-header { display: flex; align-items: center; gap: 16px; padding: 16px 20px; min-height: 92px; }
    .titles h1 { margin: 0; font-size: 20px; font-weight: 700; letter-spacing: .01em; }
    .titles p { margin: 2px 0 0; color: #bfdbfe; font-size: 12.5px; }
    .head-actions { margin-inline-start: auto; display: flex; gap: 8px; align-items: center; }
    .ghost { display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 12px; border-radius: 17px; cursor: pointer;
      background: rgba(255,255,255,.12); color: #fff; border: 1px solid rgba(255,255,255,.28); font-size: 13px; font-weight: 600; }
    .ghost:hover { background: rgba(255,255,255,.24); }
    .ghost.round { width: 34px; padding: 0; justify-content: center; }

    nav.tabs { display: flex; gap: 6px; padding: 10px 20px; background: #fff; border-bottom: 1px solid #e3e7f0; overflow-x: auto; }
    .tab { display: inline-flex; align-items: center; gap: 8px; border: 0; background: none; padding: 9px 14px; border-radius: 10px;
      cursor: pointer; font-size: 14px; color: #5b6478; white-space: nowrap; font-weight: 600; }
    .tab:hover { background: #f1f4fa; color: #262E82; }
    .tab.active { background: #262E82; color: #fff; box-shadow: 0 4px 12px rgba(38,46,130,.3); }

    .body { padding: 18px 20px; overflow: auto; flex: 1; }
    .panel[hidden] { display: none; }
    .layout { display: grid; grid-template-columns: 330px 1fr; gap: 16px; align-items: start; }
    @media (max-width: 860px) { .layout { grid-template-columns: 1fr; } }
    .stack { display: grid; gap: 16px; }
    .card { background: #fff; border: 1px solid #e3e7f0; border-radius: 14px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
    .card-h { display: flex; align-items: center; gap: 10px; padding: 12px 16px; border-bottom: 1px solid #eef1f6; }
    .card-h h3 { margin: 0; font-size: 14px; font-weight: 700; color: #1d2433; }
    .card-h .badge { width: 30px; height: 30px; border-radius: 9px; display: grid; place-items: center; color: #fff; }
    .card-h .tools { margin-inline-start: auto; display: flex; gap: 4px; }
    .b-navy { background: linear-gradient(135deg,#262E82,#3b46b8); }
    .b-green { background: linear-gradient(135deg,#0f8a4f,#22b36b); }
    .b-blue { background: linear-gradient(135deg,#0b63d8,#3d8bfd); }
    .b-teal { background: linear-gradient(135deg,#047f96,#04ADCC); }
    .card-b { padding: 14px 16px; }
    .mini { border: 1px solid #dde3ee; background: #fff; border-radius: 7px; padding: 3px 9px; font-size: 12px; cursor: pointer; color: #3d4559; }
    .mini:hover { border-color: #262E82; color: #262E82; }

    .scope-opt { display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px; border: 1.5px solid #e3e7f0; border-radius: 11px;
      cursor: pointer; margin-bottom: 8px; transition: border-color .15s, background .15s; }
    .scope-opt:hover { border-color: #b8c2dc; }
    .scope-opt.on { border-color: #262E82; background: #f3f5ff; }
    .scope-opt.off { opacity: .45; cursor: not-allowed; }
    .scope-opt input { display: none; }
    .scope-opt .ico { width: 32px; height: 32px; border-radius: 9px; display: grid; place-items: center; background: #eef1f9; color: #262E82; flex: none; }
    .scope-opt.on .ico { background: #262E82; color: #fff; }
    .scope-opt b { display: block; font-size: 13.5px; }
    .scope-opt small { color: #6b7385; font-size: 12px; }
    .count { display: inline-block; min-width: 22px; padding: 0 7px; border-radius: 10px; background: #04ADCC; color: #fff; font-size: 11.5px; font-weight: 700; text-align: center; }
    .inline-links { display: flex; gap: 12px; margin: -2px 0 8px; padding-inline-start: 54px; }
    .link { background: none; border: 0; color: #0b7d93; cursor: pointer; font-size: 12.5px; padding: 0; font-weight: 600; }
    .link:hover { text-decoration: underline; }

    .fields { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 4px; }
    .fields.off { opacity: .5; pointer-events: none; }
    .fields .wide { grid-column: 1 / -1; }
    label.f { display: flex; flex-direction: column; gap: 4px; font-size: 11.5px; color: #6b7385; font-weight: 700; text-transform: uppercase; letter-spacing: .03em; }
    select, input[type=date], input[type=text], input[type=search], input[type=number], textarea { font-size: 13.5px; padding: 8px 10px; border: 1px solid #d6dce8;
      border-radius: 9px; background: #fff; color: #1d2433; width: 100%; text-transform: none; letter-spacing: 0; font-weight: 400; }
    select:focus, input:focus, textarea:focus { outline: 3px solid rgba(4,173,204,.25); border-color: #04ADCC; }
    textarea { min-height: 200px; font-family: Consolas, monospace; font-size: 13px; direction: ltr; resize: vertical; }

    .group { margin-bottom: 12px; }
    .group:last-child { margin-bottom: 0; }
    .group-h { display: flex; align-items: center; gap: 8px; margin-bottom: 7px; font-size: 12px; font-weight: 700; color: #6b7385; text-transform: uppercase; letter-spacing: .04em; }
    .group-h .line { flex: 1; height: 1px; background: #eef1f6; }
    .chips { display: flex; flex-wrap: wrap; gap: 7px; }
    .chip { display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; border-radius: 999px; border: 1.5px solid #d6dce8; background: #fff;
      font-size: 13px; cursor: pointer; color: #3d4559; user-select: none; transition: all .12s; }
    .chip .i { display: none; }
    .chip:hover { border-color: #0f8a4f; }
    .chip.on { background: #e8f7ef; border-color: #0f8a4f; color: #0b6b3d; font-weight: 600; }
    .chip.on .i { display: inline; }
    .chips.blue .chip:hover { border-color: #0b63d8; }
    .chips.blue .chip.on { background: #e8f1ff; border-color: #0b63d8; color: #0a4fae; }

    .switch { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 0; font-size: 13.5px; cursor: pointer; }
    .switch + .switch { border-top: 1px dashed #eef1f6; }
    .switch input { display: none; }
    .track { width: 38px; height: 22px; border-radius: 11px; background: #cfd6e4; position: relative; flex: none; transition: background .15s; }
    .track::after { content: ""; position: absolute; top: 3px; inset-inline-start: 3px; width: 16px; height: 16px; border-radius: 50%; background: #fff;
      box-shadow: 0 1px 3px rgba(0,0,0,.25); transition: transform .15s; }
    .switch input:checked + .track { background: #0f8a4f; }
    .switch input:checked + .track::after { transform: translateX(16px); }
    [dir=rtl] .switch input:checked + .track::after { transform: translateX(-16px); }
    .preview { margin-top: 10px; padding: 8px 10px; border-radius: 8px; background: #f4f6fb; font: 12.5px Consolas, monospace; color: #3d4559; direction: ltr; text-align: left; overflow-wrap: anywhere; }
    .preview span { color: #6b7385; font-family: "Segoe UI", Arial, sans-serif; }
    .split { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
    @media (max-width: 760px) { .split { grid-template-columns: 1fr; } }

    .modes { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
    @media (max-width: 760px) { .modes { grid-template-columns: 1fr; } }
    .mode { border: 1.5px solid #e3e7f0; border-radius: 12px; padding: 12px; cursor: pointer; background: #fff; }
    .mode input { display: none; }
    .mode .ico { width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; background: #eef1f9; color: #262E82; margin-bottom: 8px; }
    .mode b { display: block; font-size: 13.5px; margin-bottom: 3px; }
    .mode small { color: #6b7385; font-size: 12px; line-height: 1.4; }
    .mode.on { border-color: #262E82; background: #f3f5ff; }
    .mode.on .ico { background: #262E82; color: #fff; }

    .progress { display: none; margin: 0 20px 14px; padding: 12px 14px; border-radius: 12px; background: #fff; border: 1px solid #e3e7f0; }
    .progress.on { display: block; }
    .stages { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 10px; }
    .stage { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; color: #8a92a6; padding: 3px 10px 3px 4px; border-radius: 999px; background: #f1f4fa; }
    .stage .dot { width: 18px; height: 18px; border-radius: 50%; display: grid; place-items: center; background: #d6dce8; color: #fff; font-size: 10px; }
    .stage.active { color: #262E82; background: #e6e9ff; }
    .stage.active .dot { background: #262E82; animation: pulse 1.2s infinite; }
    .stage.done { color: #0b6b3d; background: #e8f7ef; }
    .stage.done .dot { background: #0f8a4f; }
    @keyframes pulse { 50% { box-shadow: 0 0 0 4px rgba(38,46,130,.18); } }
    .bar-row { display: flex; align-items: center; gap: 10px; }
    .bar { flex: 1; height: 10px; border-radius: 5px; background: #e8ecf4; overflow: hidden; position: relative; }
    .bar > div { height: 100%; width: 0; border-radius: 5px; background: linear-gradient(90deg,#262E82,#04ADCC,#262E82); transition: width .25s;
      background-size: 200% 100%; animation: shimmer 1.6s linear infinite; }
    @keyframes shimmer { from { background-position: 200% 0; } to { background-position: 0 0; } }
    .pct { font-weight: 800; font-size: 14px; color: #262E82; min-width: 44px; text-align: end; font-variant-numeric: tabular-nums; }
    .msg { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; margin-top: 8px; font-size: 13px; color: #3d4559; }
    .msg pre { white-space: pre-wrap; margin: 0; font: inherit; max-height: 110px; overflow: auto; }
    .progress.err { border-color: #f5c2c0; background: #fff6f5; }
    .progress.err pre { color: #b42318; }
    .progress.ok { border-color: #b7e4cb; background: #f3fbf6; }
    .cancel { border: 1px solid #d6dce8; background: #fff; border-radius: 8px; padding: 4px 12px; cursor: pointer; font-size: 12.5px; }
    .muted { color: #8a92a6; font-size: 12px; font-variant-numeric: tabular-nums; }

    footer { display: flex; gap: 12px; justify-content: space-between; align-items: center; padding: 12px 20px;
      border-top: 1px solid #e3e7f0; background: #fff; flex-wrap: wrap; }
    footer .acts { display: flex; gap: 8px; flex-wrap: wrap; }
    footer .acts[hidden] { display: none; }
    .btn { border: 0; border-radius: 10px; padding: 10px 16px; color: #fff; cursor: pointer; font-size: 13.5px; font-weight: 700;
      display: inline-flex; align-items: center; gap: 8px; box-shadow: 0 2px 6px rgba(16,24,40,.12); transition: transform .1s, filter .15s; }
    .btn:hover:not(:disabled) { filter: brightness(1.08); transform: translateY(-1px); }
    .btn:disabled { opacity: .45; cursor: not-allowed; transform: none; }
    .a-excel { background: linear-gradient(135deg,#0f7a45,#1fa463); }
    .a-pdf { background: linear-gradient(135deg,#c62828,#e5484d); }
    .a-json { background: linear-gradient(135deg,#475569,#64748b); }
    .a-table { background: linear-gradient(135deg,#4f46e5,#7c74f0); }
    .a-html { background: linear-gradient(135deg,#047f96,#04ADCC); }
    .a-print { background: linear-gradient(135deg,#262E82,#3b46b8); }
    .a-merge { background: linear-gradient(135deg,#9f1239,#e11d48); }
    .a-special { background: linear-gradient(135deg,#b45309,#f59e0b); }
    .site { display: inline-flex; align-items: center; gap: 8px; color: #5b6478; text-decoration: none; font-size: 12.5px; font-weight: 600; }
    .site img { width: 26px; height: 26px; }
    .site:hover { color: #262E82; }

    .cards { display: grid; gap: 10px; margin-top: 12px; }
    .pcard { background: #fff; border: 1px solid #e3e7f0; border-radius: 12px; padding: 12px 14px; }
    .pcard h5 { margin: 0 0 4px; font-size: 15px; }
    .codes-layout { grid-template-columns: minmax(320px, 1fr) minmax(320px, 1fr); }
    @media (max-width: 860px) { .codes-layout { grid-template-columns: 1fr; } }
    .code-list { margin-top: 8px; max-height: 360px; overflow: auto; border: 1px solid #eef1f6; border-radius: 10px; }
    .code-row { display: grid; grid-template-columns: auto auto 1fr; gap: 4px 10px; align-items: center; padding: 8px 10px; cursor: pointer; border-bottom: 1px solid #f1f3f8; }
    .code-row:hover { background: #f6f8fd; }
    .code-row.on { background: #e8f1ff; }
    .code-row input { width: 16px; height: 16px; accent-color: #0b63d8; margin: 0; }
    .code-row b { font: 600 12.5px Consolas, monospace; direction: ltr; }
    .code-row small { grid-column: 3; color: #6b7385; font-size: 12px; }
    .code-count { padding: 6px 10px; font-size: 12px; color: #6b7385; background: #f7f8fb; position: sticky; top: 0; }
    .pill.egs { background: #e6e9ff; color: #262E82; }
    .pill.gs1 { background: #fff1e0; color: #a35a00; }
    .code-kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 14px 0 8px; }
    .code-kpis div { background: #f4f6fb; border-radius: 8px; padding: 8px; font-size: 12px; color: #6b7385; }
    .code-kpis b { display: block; color: #1d2433; font-size: 15px; font-variant-numeric: tabular-nums; }
    .code-acts { display: flex; gap: 8px; flex-wrap: wrap; margin: 8px 0; }
    .code-table { max-height: 300px; overflow: auto; }
    .pcard.profile { border: 1.5px solid #262E82; background: linear-gradient(180deg, #f3f5ff, #fff 60px); }
    .row[hidden], .hint[hidden] { display: none; }
    .uuid-tools { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 12px; padding: 10px 12px; border-radius: 10px; background: #f4f6fb; }
    .uuid-tools-end { margin-inline-start: auto; display: flex; gap: 6px; }
    .profile-head { display: flex; gap: 12px; align-items: flex-start; }
    .profile-ico { width: 40px; height: 40px; border-radius: 11px; display: grid; place-items: center; background: #262E82; color: #fff; flex: none; }
    .profile-tag { font-size: 11px; font-weight: 700; color: #04ADCC; text-transform: uppercase; letter-spacing: .05em; }
    .profile-head h5 { font-size: 17px; margin-top: 2px; }
    .profile-badges { margin-inline-start: auto; display: flex; gap: 6px; flex-wrap: wrap; }
    .pill { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 11.5px; font-weight: 700; background: #eef1f6; color: #3d4559; }
    .pill.ok { background: #e8f7ef; color: #0b6b3d; }
    .pill.bad { background: #fdecec; color: #b42318; }
    .pill.prime { background: #e6e9ff; color: #262E82; }
    .profile-missing { color: #8a4b00; background: #fff8eb; border-color: #f5d199; font-size: 13px; }
    .meta { font-size: 12px; color: #5b6478; }
    .kv { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 8px; margin-top: 10px; }
    .kv div { background: #f4f6fb; border-radius: 8px; padding: 6px 8px; font-size: 12px; color: #5b6478; }
    .kv b { display: block; color: #1d2433; font-size: 14px; font-variant-numeric: tabular-nums; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 12px; }
    th, td { text-align: start; padding: 6px 8px; border-bottom: 1px solid #eef0f5; }
    th { color: #5b6478; font-weight: 600; background: #f7f8fb; }
    td.n { text-align: end; font-variant-numeric: tabular-nums; }
    .row { display: flex; gap: 10px; align-items: end; flex-wrap: wrap; }
    .row label.f { flex: 1 1 200px; }
    .hint { font-size: 12px; color: #6b7385; margin: 6px 0 0; }
  `;

  const today = (offset) => {
    const d = new Date();
    d.setDate(d.getDate() + (offset || 0));
    return d.toISOString().slice(0, 10);
  };
  const monthStart = () => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1, 12).toISOString().slice(0, 10);
  };
  const assetUrl = (p) => chrome.runtime.getURL(p);

  const sw = (id, label) => `<label class="switch"><span>${label}</span><input type="checkbox" id="${id}"><span class="track"></span></label>`;
  const scopeOpt = (value, ico, labelId, desc) =>
    `<label class="scope-opt" data-scope="${value}"><input type="radio" name="scope" value="${value}"><span class="ico">${icon(ico)}</span><span><b id="${labelId}"></b>${desc ? `<small>${desc}</small>` : ""}</span></label>`;

  function html() {
    const dir = EtaI18n.lang === "ar" ? "rtl" : "ltr";
    return `
    <dialog dir="${dir}">
      <div class="wrap">
        <header class="brand-header">
          ${EtaBrand.circuitSvg({ rtl: EtaI18n.lang === "ar" })}
          <a class="brand-logo" href="${EtaBrand.WEBSITE}" target="_blank" rel="noopener"><img src="${assetUrl("icons/brand-logo.png")}" alt="Arab Computers"></a>
          <div class="titles"><h1>${t("appTitle")}</h1><p>${t("appSubtitle")}</p></div>
          <div class="head-actions">
            <button class="ghost" id="langToggle" title="${t("language")}">${icon("globe", 16)} ${EtaI18n.lang === "ar" ? "English" : "العربية"}</button>
            <button class="ghost round" data-close title="${t("btnClose")}">${icon("x", 16)}</button>
          </div>
        </header>
        <nav class="tabs">
          <button class="tab" data-tab="download">${icon("download", 16)} ${t("tabOptions")}</button>
          <button class="tab" data-tab="print">${icon("printer", 16)} ${t("tabPrint")}</button>
          <button class="tab" data-tab="uuids">${icon("list", 16)} ${t("tabUuids")}</button>
          <button class="tab" data-tab="lookup">${icon("search", 16)} ${t("tabLookup")}</button>
          <button class="tab" data-tab="codes">${icon("tag", 16)} ${t("tabCodes")}</button>
        </nav>
        <div class="body">
          <section class="panel" data-panel="download">
            <div class="layout">
              <div class="card">
                <div class="card-h"><span class="badge b-navy">${icon("layers", 16)}</span><h3>${t("scopeTitle")}</h3></div>
                <div class="card-b">
                  ${scopeOpt("portal", "portal", "scopePortalLabel")}
                  ${scopeOpt("page", "file", "scopePageLabel")}
                  ${scopeOpt("selected", "pointer", "scopeSelectedLabel")}
                  <div class="inline-links"><button class="link" id="selectVisible">${t("selectVisible")}</button><button class="link" id="clearSelection">${t("clear")}</button></div>
                  ${scopeOpt("filters", "filter", "scopeFiltersLabel")}
                  <div class="fields" id="filterGrid">
                    <label class="f">${t("source")}<select id="source"><option value="documents">${t("einvoices")}</option><option value="receipts">${t("ereceipts")}</option></select></label>
                    <label class="f">${t("direction")}<select id="direction"><option value="">${t("all")}</option><option value="received">${t("received")}</option><option value="sent">${t("sent")}</option></select></label>
                    <label class="f">${t("status")}<select id="status"><option value="">${t("all")}</option><option value="Valid">Valid</option><option value="Invalid">Invalid</option><option value="Rejected">Rejected</option><option value="Cancelled">Cancelled</option><option value="Submitted">Submitted</option></select></label>
                    <label class="f">${t("docType")}<select id="documentType"><option value="">${t("allTypes")}</option><option value="I">${t("invoice")}</option><option value="C">${t("credit")}</option><option value="D">${t("debit")}</option></select></label>
                    <label class="f">${t("fromDate")}<input type="date" id="fromDate"></label>
                    <label class="f">${t("toDate")}<input type="date" id="toDate"></label>
                    <label class="f wide">${t("counterparty")}<input type="text" id="counterparty" placeholder="100200300"></label>
                  </div>
                </div>
              </div>
              <div class="stack">
                <div class="card">
                  <div class="card-h"><span class="badge b-green">${icon("grid", 16)}</span><h3>${t("excelColumns")}</h3>
                    <div class="tools"><button class="mini" data-cols="all">${t("selectAll")}</button><button class="mini" data-cols="none">${t("selectNone")}</button></div></div>
                  <div class="card-b">
                    ${Object.keys(COLUMN_SECTIONS).map((g) => `<div class="group"><div class="group-h">${t(g)}<span class="line"></span></div>
                      <div class="chips">${COLUMN_SECTIONS[g].map((k) => `<span class="chip" data-col="${k}">${icon("check", 14)}${t("col_" + k)}</span>`).join("")}</div></div>`).join("")}
                  </div>
                </div>
                <div class="split">
                  <div class="card">
                    <div class="card-h"><span class="badge b-teal">${icon("sliders", 16)}</span><h3>${t("excelOptions")}</h3></div>
                    <div class="card-b">
                      ${sw("lines", t("optLines"))}${sw("negativeCredit", t("optNegative"))}${sw("ignoreInvalid", t("optIgnoreInvalid"))}
                      <div class="fields" style="margin-top:8px">
                        <label class="f">${t("concurrency")}<input type="number" id="concurrency" min="1" max="10"></label>
                      </div>
                    </div>
                  </div>
                  <div class="card">
                    <div class="card-h"><span class="badge b-blue">${icon("tag", 16)}</span><h3>${t("pdfNames")}</h3></div>
                    <div class="card-b">
                      <div class="chips blue">${NAME_KEYS.map((k) => `<span class="chip" data-name="${k}">${icon("check", 14)}${t("name_" + k)}</span>`).join("")}</div>
                      <div class="preview" id="namePreview"></div>
                      ${sw("folderSeller", t("folderSeller"))}${sw("folderBuyer", t("folderBuyer"))}${sw("merge", t("optMerge"))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <section class="panel" data-panel="print" hidden>
            <div class="card"><div class="card-b">
              <div class="group-h">${t("printWhat")}<span class="line"></span></div>
              <div class="modes print-what">
                <label class="mode" data-what="single"><input type="radio" name="printWhat" value="single"><span class="ico">${icon("file")}</span><b>${t("printSingle")}</b><small>${t("printSingleDesc")}</small></label>
                <label class="mode" data-what="list"><input type="radio" name="printWhat" value="list"><span class="ico">${icon("list")}</span><b id="printListLabel"></b><small>${t("printListDesc")}</small></label>
                <label class="mode" data-what="options"><input type="radio" name="printWhat" value="options"><span class="ico">${icon("layers")}</span><b>${t("printOptions")}</b><small id="printOptionsHint"></small></label>
              </div>
              <div class="row" id="printSingleRow" style="margin-top:12px">
                <label class="f">${t("printOneLabel")}<input type="text" id="printOne" placeholder="9ZGGEYCZ7RS8F6Z4QJG52F6M10 / INV-1001" spellcheck="false"></label>
                <label class="f" style="flex:0 1 200px">${t("source")}<select id="printSource"><option value="documents">${t("einvoices")}</option><option value="receipts">${t("ereceipts")}</option></select></label>
                <label class="f" style="flex:0 1 150px">${t("printFrom")}<input type="date" id="printFrom"></label>
                <label class="f" style="flex:0 1 150px">${t("printTo")}<input type="date" id="printTo"></label>
              </div>
              <p class="hint" id="printSingleHint">${t("printIdsHint")}</p>
              <div class="group-h" style="margin-top:14px">${t("printMode")}<span class="line"></span></div>
              <div class="modes">
                <label class="mode" data-mode="official"><input type="radio" name="printMode" value="official"><span class="ico">${icon("file")}</span><b>${t("printOfficial")}</b><small>${t("printOfficialDesc")}</small></label>
                <label class="mode" data-mode="portal"><input type="radio" name="printMode" value="portal"><span class="ico">${icon("portal")}</span><b>${t("printPortal")}</b><small>${t("printPortalDesc")}</small></label>
                <label class="mode" data-mode="layout"><input type="radio" name="printMode" value="layout"><span class="ico">${icon("printer")}</span><b>${t("printLayout")}</b><small>${t("printLayoutDesc")}</small></label>
              </div>
            </div></div>
          </section>

          <section class="panel" data-panel="uuids" hidden>
            <div class="card"><div class="card-b">
              <div class="row">
                <label class="f" style="flex:0 1 260px">${t("source")}<select id="uuidSource"><option value="documents">${t("einvoices")}</option><option value="receipts">${t("ereceipts")}</option></select></label>
                <span class="count" id="uuidCount"></span>
              </div>
              <div class="uuid-tools">
                <button class="btn a-print" id="uuidFetch" title="${t("uuidFetchTip")}">${icon("download", 16)} ${t("uuidFetch")}</button>
                <span class="hint" id="uuidScopeHint"></span>
                <span class="uuid-tools-end">
                  <button class="mini" id="uuidCopy">${t("uuidCopy")}</button>
                  <button class="mini" id="uuidClear">${t("uuidClear")}</button>
                </span>
              </div>
              <label class="f" style="margin-top:10px">${t("uuidsLabel")}<textarea id="uuidList" spellcheck="false"></textarea></label>
            </div></div>
          </section>

          <section class="panel" data-panel="lookup" hidden>
            <div class="card"><div class="card-b">
              <div class="row">
                <label class="f">${t("lookupLabel")}<input type="text" id="taxCode" placeholder="100200300"></label>
                <label class="f" style="flex:0 1 160px">${t("lookupFrom")}<input type="date" id="lookupFrom"></label>
                <label class="f" style="flex:0 1 160px">${t("lookupTo")}<input type="date" id="lookupTo"></label>
                <button class="btn a-print" id="lookupBtn">${icon("search", 16)} ${t("lookupSearch")}</button>
              </div>
              <p class="hint">${t("lookupHint")}</p>
            </div></div>
            <div id="lookupResults" class="cards"></div>
          </section>

          <section class="panel" data-panel="codes" hidden>
            <div class="layout codes-layout">
              <div class="card">
                <div class="card-h"><span class="badge b-green">${icon("tag", 16)}</span><h3>${t("codesTitle")}</h3>
                  <div class="tools"><select id="codeType" class="mini"><option value="">${t("all")}</option><option value="EGS">EGS</option><option value="GS1">GS1</option></select></div></div>
                <div class="card-b">
                  ${sw("codeActiveOnly", t("codeActiveOnly"))}
                  <div class="row" style="margin:8px 0 10px">
                    <button class="btn a-print" id="codesLoad">${icon("download", 16)} ${t("codesLoad")}</button>
                    <button class="btn a-excel" id="codesExcel">${icon("grid", 16)} ${t("codesExcel")}</button>
                  </div>
                  <input type="search" id="codeFilter" placeholder="${t("codeFilter")}">
                  <div class="code-list" id="codeList"><p class="hint">${t("codesEmpty")}</p></div>
                </div>
              </div>
              <div class="card">
                <div class="card-h"><span class="badge b-blue">${icon("search", 16)}</span><h3>${t("codeInvoicesTitle")}</h3></div>
                <div class="card-b">
                  <div class="group-h">${t("codePicked")}<span class="line"></span></div>
                  <div class="chips blue" id="codePicked"></div>
                  <label class="f" style="margin-top:10px">${t("codeManual")}<input type="text" id="codeManual" placeholder="EG-100200300-SKU1, 10001234"></label>
                  <div class="fields" style="margin-top:10px">
                    <label class="f">${t("fromDate")}<input type="date" id="codeFrom"></label>
                    <label class="f">${t("toDate")}<input type="date" id="codeTo"></label>
                    <label class="f">${t("direction")}<select id="codeDirection"><option value="">${t("all")}</option><option value="sent">${t("sent")}</option><option value="received">${t("received")}</option></select></label>
                    <div class="f" style="justify-content:flex-end;flex-direction:row;gap:6px;align-items:flex-end">
                      <button class="mini" data-year="0">${t("thisYear")}</button><button class="mini" data-year="-1">${t("lastYear")}</button>
                    </div>
                  </div>
                  <button class="btn a-print" id="codeSearch" style="margin-top:12px">${icon("search", 16)} ${t("codeSearch")}</button>
                  <div id="codeResults"></div>
                </div>
              </div>
            </div>
          </section>
        </div>

        <div class="progress" id="progress">
          <div class="stages" id="stages"></div>
          <div class="bar-row"><div class="bar"><div id="barFill"></div></div><span class="pct" id="pct">0%</span></div>
          <div class="msg"><pre id="msgText"></pre><span class="muted" id="elapsed"></span><button class="cancel" id="cancel">${t("cancel")}</button></div>
        </div>

        <footer>
          <a class="site" href="${EtaBrand.WEBSITE}" target="_blank" rel="noopener"><img src="${assetUrl("icons/app-32.png")}" alt="">${EtaBrand.WEBSITE_LABEL}</a>
          <div class="acts" id="actions">
            <button class="btn a-excel" data-action="excel">${icon("grid", 16)} ${t("btnExcel")}</button>
            <button class="btn a-pdf" data-action="pdf">${icon("file", 16)} ${t("btnPdf")}</button>
            <button class="btn a-merge" data-action="pdfMerged" title="${t("tipMerged")}">${icon("layers", 16)} ${t("btnMerged")}</button>
            <button class="btn a-special" data-action="special" title="${t("tipSpecial")}">${icon("star", 16)} ${t("btnSpecial")}</button>
            <button class="btn a-json" data-action="jsonxml">${icon("code", 16)} ${t("btnJsonXml")}</button>
            <button class="btn a-table" data-action="table" title="${t("tipTable")}">${icon("chart", 16)} ${t("btnTable")}</button>
            <button class="btn a-html" data-action="html" title="${t("tipHtml")}">${icon("html", 16)} ${t("btnHtml")}</button>
          </div>
          <div class="acts" id="printActions" hidden>
            <button class="btn a-print" id="printBtn">${icon("printer", 16)} ${t("printBtn")}</button>
          </div>
        </footer>
      </div>
    </dialog>`;
  }

  // ---------- settings <-> controls ----------

  const SELECTS = ["source", "direction", "status", "documentType", "uuidSource", "printSource", "concurrency"];

  function applySettings() {
    $$("input[name=scope]").forEach((r) => (r.checked = r.value === settings.scope));
    $$("input[name=printMode]").forEach((r) => (r.checked = r.value === settings.printMode));
    $$("input[name=printWhat]").forEach((r) => (r.checked = r.value === settings.printWhat));
    SELECTS.forEach((k) => ($("#" + k).value = settings[k]));
    SWITCHES.forEach((k) => ($("#" + k).checked = !!settings[k]));
    $$("[data-col]").forEach((c) => c.classList.toggle("on", settings.columns.includes(c.dataset.col)));
    $$("[data-name]").forEach((c) => c.classList.toggle("on", settings.nameParts.includes(c.dataset.name)));
  }

  function readSettings() {
    const scope = $$("input[name=scope]").find((r) => r.checked);
    if (scope) settings.scope = scope.value;
    const what = $$("input[name=printWhat]").find((r) => r.checked);
    if (what) settings.printWhat = what.value;
    const mode = $$("input[name=printMode]").find((r) => r.checked);
    if (mode) settings.printMode = mode.value;
    SELECTS.forEach((k) => (settings[k] = $("#" + k).value));
    SWITCHES.forEach((k) => (settings[k] = $("#" + k).checked));
    settings.columns = COLUMN_KEYS.filter((k) => $(`[data-col="${k}"]`).classList.contains("on"));
    settings.nameParts = NAME_KEYS.filter((k) => $(`[data-name="${k}"]`).classList.contains("on"));
  }

  function saveSettings() {
    readSettings();
    chrome.storage.local.set({ [SETTINGS_KEY]: settings });
    syncState();
  }

  // ---------- rendering ----------

  function render() {
    const wasOpen = shadow && $("dialog") && $("dialog").open;
    const keep =
      shadow &&
      ["fromDate", "toDate", "counterparty", "uuidList", "taxCode", "lookupFrom", "lookupTo", "printOne", "printFrom", "printTo", "codeManual", "codeFrom", "codeTo", "codeFilter"].reduce(
        (o, k) => ((o[k] = $("#" + k).value), o),
        {}
      );
    if (!shadow) {
      const host = document.createElement("div");
      host.id = "eta-ext-host";
      document.body.appendChild(host);
      shadow = host.attachShadow({ mode: "open" });
    }
    EtaI18n.setLang(settings.language);
    shadow.innerHTML = `<style>${STYLE}</style>${html()}`;

    $("#fromDate").value = monthStart();
    $("#toDate").value = today();
    $("#lookupFrom").value = today(-365);
    $("#lookupTo").value = today();
    $("#printFrom").value = today(-180);
    $("#printTo").value = today();
    $("#codeFrom").value = new Date().getFullYear() + "-01-01";
    $("#codeTo").value = today();
    if (keep) Object.keys(keep).forEach((k) => ($("#" + k).value = keep[k]));
    applySettings();
    bind();
    showTab(tab);
    syncState();
    if (wasOpen) $("dialog").showModal();
  }

  function bind() {
    $$("[data-close]").forEach((b) => (b.onclick = () => $("dialog").close()));
    $$(".tab").forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));
    SELECTS.concat(SWITCHES).forEach((k) => $("#" + k).addEventListener("change", saveSettings));
    $$("input[name=scope], input[name=printMode], input[name=printWhat]").forEach((r) => r.addEventListener("change", saveSettings));
    $$("[data-col], [data-name]").forEach((c) =>
      (c.onclick = () => {
        c.classList.toggle("on");
        saveSettings();
      })
    );
    $$("[data-cols]").forEach((b) =>
      (b.onclick = () => {
        $$("[data-col]").forEach((c) => c.classList.toggle("on", b.dataset.cols === "all"));
        saveSettings();
      })
    );
    $("#langToggle").onclick = () => {
      settings.language = settings.language === "ar" ? "en" : "ar";
      chrome.storage.local.set({ [SETTINGS_KEY]: settings });
      render();
      updateButtons();
    };
    $("#uuidList").addEventListener("input", syncState);
    $("#uuidFetch").onclick = fetchUuids;
    $("#uuidClear").onclick = () => {
      $("#uuidList").value = "";
      syncState();
    };
    $("#uuidCopy").onclick = async () => {
      const text = parseList("#uuidList").join("\n");
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
      } catch (e) {
        $("#uuidList").select();
        document.execCommand("copy");
      }
      $("#uuidCopy").textContent = t("uuidCopied");
      setTimeout(() => ($("#uuidCopy").textContent = t("uuidCopy")), 1500);
    };
    $("#cancel").onclick = () => controller && controller.abort();
    $("#selectVisible").onclick = () => EtaGrid.selectAllVisible();
    $("#clearSelection").onclick = () => EtaGrid.clear();
    $$("[data-action]").forEach((b) => (b.onclick = () => run(b.dataset.action)));
    $("#printBtn").onclick = runPrint;
    $("#lookupBtn").onclick = lookup;
    $("#codesLoad").onclick = loadCodes;
    $("#codesExcel").onclick = () => codes.length && EtaCodes.excel(filteredCodes(), settings.language);
    $("#codeFilter").addEventListener("input", renderCodes);
    $("#codeType").addEventListener("change", renderCodes);
    $("#codeActiveOnly").addEventListener("change", renderCodes);
    $("#codeSearch").onclick = codeInvoices;
    $$("[data-year]").forEach((b) =>
      (b.onclick = () => {
        const y = new Date().getFullYear() + +b.dataset.year;
        $("#codeFrom").value = y + "-01-01";
        $("#codeTo").value = +b.dataset.year ? y + "-12-31" : today();
      })
    );
    renderCodes();
    $("#taxCode").addEventListener("keydown", (e) => e.key === "Enter" && lookup());
  }

  function showTab(name) {
    tab = name;
    $$(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
    $$(".panel").forEach((p) => (p.hidden = p.dataset.panel !== name));
    $("#actions").hidden = name === "lookup" || name === "print" || name === "codes";
    $("#printActions").hidden = name !== "print";
    syncState();
  }

  function parseList(id) {
    return [...new Set($(id).value.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean))];
  }

  // Sample used for the file-name preview.
  const SAMPLE = {
    internalId: "INV-1001", uuid: "9ZGGEYCZ7RS8F6Z4QJG52F6M10", dateTimeIssued: "2026-10-05T10:00:00Z", type: "I",
    issuer: { name: "Seller Co", id: "100200300" }, receiver: { name: "Buyer Co", id: "200300400" },
    purchaseOrderReference: "PO-77", salesOrderReference: "SO-12",
  };

  // Updates counts, enabled states and which inputs apply.
  function syncState() {
    if (!shadow) return;
    const portal = EtaPortal.last();
    const selected = EtaGrid.selected().length;
    const count = (n) => ` <span class="count">${n}</span>`;
    $("#scopePortalLabel").innerHTML = portal
      ? t("scopePortal", portal.totalCount != null ? portal.totalCount : "~" + portal.totalPages * Math.max(portal.rows.length, 1))
      : t("scopePortalNone");
    $("#scopePageLabel").innerHTML = t("scopePage", portal ? portal.rows.length : 0).replace(/\s*\(\d+\)$/, "") + count(portal ? portal.rows.length : 0);
    $("#scopeSelectedLabel").innerHTML = t("scopeSelected", selected).replace(/\s*\(\d+\)$/, "") + count(selected);
    $("#scopeFiltersLabel").textContent = t("scopeFilters");
    $$("input[name=scope]").forEach((r) => {
      r.disabled = ((r.value === "portal" || r.value === "page") && !portal) || (r.value === "selected" && !selected);
    });
    // Fall back to the filters while the saved scope isn't available.
    let scope = settings.scope;
    const chosen = $$("input[name=scope]").find((r) => r.value === scope);
    if (!chosen || chosen.disabled) scope = "filters";
    $$("input[name=scope]").forEach((r) => (r.checked = r.value === scope));
    $$(".scope-opt").forEach((o) => {
      const r = o.querySelector("input");
      o.classList.toggle("on", r.checked);
      o.classList.toggle("off", r.disabled);
    });
    $$(".mode").forEach((o) => o.classList.toggle("on", o.querySelector("input").checked));
    // Print: the single-document box only applies to "one document".
    const single = settings.printWhat === "single";
    $("#printSingleRow").hidden = !single;
    $("#printSingleHint").hidden = !single;
    $("#printListLabel").textContent = t("printList", parseList("#uuidList").length);
    $("#printOptionsHint").textContent = t("uuidFrom", t("uuidScope_" + currentScope()));
    $("#filterGrid").classList.toggle("off", scope !== "filters");
    $("#documentType").disabled = settings.source === "receipts";
    $("#uuidCount").textContent = t("uuidsCount", parseList("#uuidList").length);
    $("#uuidScopeHint").textContent = t("uuidFrom", t("uuidScope_" + currentScope()));

    const name = EtaExport.NAME_PARTS;
    const parts = NAME_KEYS.filter((k) => settings.nameParts.includes(k)).map((k) => name[k](SAMPLE));
    const folder = (settings.folderSeller ? "Seller Co/" : "") + (settings.folderBuyer ? "Buyer Co/" : "");
    $("#namePreview").innerHTML = `<span>${t("filePreview")}:</span> ${folder}${(parts.join("_") || SAMPLE.uuid).replace(/</g, "&lt;")}.pdf`;

    const receipts =
      (tab === "uuids" && settings.uuidSource === "receipts") ||
      (tab === "download" && (["portal", "page"].includes(scope) ? portal && portal.kind === "receipts" : settings.source === "receipts"));
    // Receipts have no PDF; the Special package still works (without PDFs).
    $$('[data-action="pdf"], [data-action="pdfMerged"]').forEach((pdf) => {
      if (!controller) pdf.disabled = !!receipts;
      pdf.title = receipts ? t("receiptsNoPdf") : t(pdf.dataset.action === "pdfMerged" ? "tipMerged" : "btnPdf");
    });
  }

  // ---------- progress ----------

  const STAGE_LABEL = { profile: "stageProfile", search: "stageSearch", details: "stageDetails", files: "stageFiles", build: "stageBuild" };

  function startProgress(stages) {
    progressState = { stages, current: 0, started: Date.now(), timer: null };
    $("#progress").className = "progress on";
    $("#stages").innerHTML = stages
      .map((s, i) => `<span class="stage" data-stage="${s}"><span class="dot">${i + 1}</span>${t(STAGE_LABEL[s])}</span>`)
      .join("");
    $("#cancel").style.display = "";
    progressState.timer = setInterval(() => {
      $("#elapsed").textContent = t("elapsed", Math.round((Date.now() - progressState.started) / 1000));
    }, 500);
    progress("…", 0, 0, stages[0]);
  }

  function progress(text, done, total, stage) {
    const p = progressState;
    if (!p) return;
    if (stage && p.stages.includes(stage)) p.current = Math.max(p.current, p.stages.indexOf(stage));
    const frac = total ? Math.min(1, done / total) : 0.15;
    const pct = Math.round(((p.current + frac) / p.stages.length) * 100);
    $("#barFill").style.width = Math.min(99, pct) + "%";
    $("#pct").textContent = Math.min(99, pct) + "%";
    $("#msgText").textContent = text;
    $$(".stage").forEach((el, i) => {
      el.classList.toggle("done", i < p.current);
      el.classList.toggle("active", i === p.current);
    });
  }

  function finish(text, isError) {
    const p = progressState;
    if (p) clearInterval(p.timer);
    $("#progress").className = "progress on " + (isError ? "err" : "ok");
    if (!isError) {
      $("#barFill").style.width = "100%";
      $("#pct").textContent = "100%";
      $$(".stage").forEach((el) => {
        el.classList.add("done");
        el.classList.remove("active");
      });
    }
    $("#msgText").textContent = text;
    $("#cancel").style.display = "none";
    progressState = null;
  }

  function setBusy(busy) {
    $$(".btn").forEach((b) => (b.disabled = busy));
    if (!busy) syncState();
  }

  function title() {
    if (settings.scope === "filters") {
      return `ETA ${settings.source === "receipts" ? "Receipts" : "Invoices"} ${$("#fromDate").value} → ${$("#toDate").value}`;
    }
    return `ETA Invoices ${new Date().toISOString().slice(0, 10)}`;
  }

  // ---------- actions ----------

  async function run(action) {
    readSettings();
    const portalOk = !!EtaPortal.last();
    let scope = tab === "uuids" ? "uuids" : settings.scope;
    if ((scope === "portal" || scope === "page") && !portalOk) scope = "filters";
    if (scope === "selected" && !EtaGrid.selected().length) scope = "filters";
    const filters = {
      source: tab === "uuids" ? settings.uuidSource : settings.source,
      direction: settings.direction,
      status: settings.status,
      documentType: settings.documentType,
      fromDate: $("#fromDate").value,
      toDate: $("#toDate").value,
    };
    const detailGroups = settings.columns.some((g) => EtaModel.DETAIL_GROUPS.includes(g));
    const needDetails = {
      excel: settings.lines || detailGroups,
      pdf: settings.nameParts.includes("purchaseOrder") || settings.nameParts.includes("salesOrder"),
      pdfMerged: false,
      special: true,
      jsonxml: true,
      table: settings.lines,
      html: settings.lines,
    }[action];
    const byUuid = scope === "uuids" || scope === "selected";
    const stages = (byUuid ? [] : ["search"]).concat(needDetails || byUuid ? ["details"] : []).concat(["pdf", "pdfMerged", "special"].includes(action) ? ["files"] : []).concat(["build"]);

    controller = new AbortController();
    setBusy(true);
    startProgress(stages);
    const ctx = {
      scope,
      filters,
      uuids: scope === "uuids" ? parseList("#uuidList") : scope === "selected" ? EtaGrid.selected() : null,
      counterparty: scope === "filters" ? $("#counterparty").value.trim() : "",
      ignoreInvalid: settings.ignoreInvalid,
      needDetails,
      concurrency: Math.max(1, Math.min(10, parseInt(settings.concurrency, 10) || 5)),
      signal: controller.signal,
      progress,
    };
    const naming = { parts: settings.nameParts, folderSeller: settings.folderSeller, folderBuyer: settings.folderBuyer };
    try {
      if (scope === "filters" && (!filters.fromDate || !filters.toDate)) throw new Error(t("errDateRange"));
      const data = await EtaExport.load(ctx);
      if (!data.records.length) throw new Error(t("errNoDocs"));
      let note = (data.failed.length ? "\n" + t("failedLoad", data.failed.length) : "") + shortfall(Object.assign({ scope }, data));

      switch (action) {
        case "excel":
          progress(t("progressExcel"), 0, 0, "build");
          await EtaExport.excel(data, {
            lang: settings.language,
            columns: settings.columns,
            lines: settings.lines,
            negativeCredit: settings.negativeCredit,
          });
          break;
        case "pdf":
        case "pdfMerged": {
          const merge = action === "pdfMerged" || settings.merge;
          const res = await EtaExport.pdfs(data, { naming, merge, concurrency: ctx.concurrency, signal: ctx.signal, progress });
          if (res.failed.length) note += "\n" + t("failedPdf", res.failed.length) + "\n" + res.failed.map((x) => `${x.uuid}: ${x.error}`).join("\n");
          break;
        }
        case "special": {
          const res = await EtaExport.special(data, {
            lang: settings.language,
            columns: settings.columns,
            negativeCredit: settings.negativeCredit,
            naming,
            merge: settings.merge,
            concurrency: ctx.concurrency,
            signal: ctx.signal,
            progress,
          });
          if (res.failed.length) note += "\n" + t("failedPdf", res.failed.length) + "\n" + res.failed.map((x) => `${x.uuid}: ${x.error}`).join("\n");
          break;
        }
        case "jsonxml":
          progress(t("progressZip"), 0, 0, "build");
          await EtaExport.documents(data, naming);
          break;
        case "table":
          progress(t("progressBuild"), 0, 0, "build");
          await EtaExport.dashboard(data, title());
          break;
        case "html":
          progress(t("progressBuild"), 0, 0, "build");
          await EtaExport.html(data, title());
          break;
      }
      finish(t("done", data.records.length) + note, false);
    } catch (e) {
      finish(e.name === "AbortError" ? t("cancelled") : t("error") + e.message, e.name !== "AbortError");
      console.error("[ETA Helper]", e);
    } finally {
      controller = null;
      setBusy(false);
    }
  }

  async function runPrint() {
    readSettings();
    const what = settings.printWhat;
    const mode = settings.printMode;
    let ids = what === "single" ? parseList("#printOne").slice(0, 1) : what === "list" ? parseList("#uuidList") : null;
    if (ids && !ids.length) return what === "single" ? $("#printOne").focus() : showTab("uuids");
    const needsSearch = !ids || ids.some((x) => !EtaPrint.isUuid(x));
    const stages = (needsSearch ? ["search"] : []).concat(mode === "official" ? ["files"] : mode === "layout" ? ["details"] : []).concat(["build"]);
    controller = new AbortController();
    setBusy(true);
    startProgress(stages);
    try {
      let source = what === "list" ? settings.uuidSource : settings.printSource;
      if (!ids) {
        // The documents chosen under "What to download".
        const data = await loadScope(controller.signal);
        ids = data.records.map((r) => r.uuid).filter(Boolean);
        source = data.source === "receipts" ? "receipts" : "documents";
        if (!ids.length) throw new Error(t("errNoDocs"));
      }
      const res = await EtaPrint.print(ids, mode, {
        source,
        fromDate: $("#printFrom").value,
        toDate: $("#printTo").value,
        concurrency: Math.max(1, Math.min(10, parseInt(settings.concurrency, 10) || 5)),
        signal: controller.signal,
        progress,
      });
      finish(t("printDone", res.count, res.missing), false);
    } catch (e) {
      finish(e.name === "AbortError" ? t("cancelled") : t("error") + e.message, e.name !== "AbortError");
      console.error("[ETA Helper]", e);
    } finally {
      controller = null;
      setBusy(false);
    }
  }

  // ---------- UUIDs from the download options ----------

  // The scope "What to download" resolves to now (it falls back to the
  // filters while the portal search or ticked rows aren't available).
  function currentScope() {
    let scope = settings.scope;
    if ((scope === "portal" || scope === "page") && !EtaPortal.last()) scope = "filters";
    if (scope === "selected" && !EtaGrid.selected().length) scope = "filters";
    return scope;
  }

  // Fills the UUID list (adding to what is there) from the download options.
  // Only searches; no document details are read.
  // The documents chosen under "What to download", search results only (no
  // details). Ticked grid rows need no search at all.
  async function loadScope(signal) {
    const scope = currentScope();
    if (scope === "selected") return { records: EtaGrid.selected().map((uuid) => ({ uuid })), source: settings.source, scope };
    const data = await EtaExport.load({
      scope,
      filters: {
        source: settings.source,
        direction: settings.direction,
        status: settings.status,
        documentType: settings.documentType,
        fromDate: $("#fromDate").value,
        toDate: $("#toDate").value,
      },
      counterparty: scope === "filters" ? $("#counterparty").value.trim() : "",
      ignoreInvalid: settings.ignoreInvalid,
      needDetails: false,
      concurrency: 5,
      signal,
      progress,
    });
    return Object.assign(data, { scope });
  }

  // "Got 99 of 577": when fewer documents arrive than the portal reports.
  function shortfall(data) {
    const portal = EtaPortal.last();
    const expected = data.scope === "portal" && portal ? portal.totalCount : null;
    if (expected == null || data.records.length >= expected || settings.ignoreInvalid) return "";
    console.warn("[ETA Helper] fewer documents than the portal reports", { got: data.records.length, expected, url: portal.url });
    return "\n" + t("uuidShort", data.records.length, expected);
  }

  async function fetchUuids() {
    readSettings();
    const scope = currentScope();
    controller = new AbortController();
    setBusy(true);
    startProgress(scope === "selected" ? ["build"] : ["search"]);
    try {
      const data = await loadScope(controller.signal);
      const uuids = data.records.map((r) => r.uuid).filter(Boolean);
      // The list should be read as the same kind of document.
      $("#uuidSource").value = data.source === "receipts" ? "receipts" : "documents";
      saveSettings();
      const merged = [...new Set(parseList("#uuidList").concat(uuids))];
      $("#uuidList").value = merged.join("\n");
      syncState();
      finish(t("uuidFetched", uuids.length, merged.length) + shortfall(data), false);
    } catch (e) {
      finish(e.name === "AbortError" ? t("cancelled") : t("error") + e.message, e.name !== "AbortError");
    } finally {
      controller = null;
      setBusy(false);
    }
  }

  // ---------- item codes (EGS / GS1) ----------

  let codes = [];
  const pickedCodes = new Set();
  let codeHits = null;

  function filteredCodes() {
    const q = $("#codeFilter").value.trim().toLowerCase();
    const type = $("#codeType").value;
    const activeOnly = $("#codeActiveOnly").checked;
    return codes.filter(
      (c) =>
        (!type || c.type === type) &&
        (!activeOnly || c.active) &&
        (!q || [c.itemCode, c.nameEn, c.nameAr, c.parentCode].some((v) => String(v).toLowerCase().includes(q)))
    );
  }

  function renderCodes() {
    const box = $("#codeList");
    if (!codes.length) {
      box.innerHTML = `<p class="hint" style="padding:10px">${t("codesEmpty")}</p>`;
    } else {
      const list = filteredCodes();
      const ar = EtaI18n.lang === "ar";
      box.innerHTML =
        `<div class="code-count">${t("codesCount", list.length, codes.length)}</div>` +
        list
          .map(
            (c) => `<label class="code-row${pickedCodes.has(c.itemCode) ? " on" : ""}" data-code="${esc(c.itemCode)}">
              <input type="checkbox" ${pickedCodes.has(c.itemCode) ? "checked" : ""}>
              <span class="pill ${c.type === "GS1" ? "gs1" : "egs"}">${esc(c.type || "—")}</span>
              <b>${esc(c.itemCode)}</b>
              <small dir="auto">${esc((ar ? c.nameAr || c.nameEn : c.nameEn || c.nameAr) || "")}${c.parentCode ? " · GPC " + esc(c.parentCode) : ""}${c.active ? "" : " · " + t("codeInactive")}</small>
            </label>`
          )
          .join("");
      box.querySelectorAll("[data-code]").forEach((row) =>
        row.querySelector("input").addEventListener("change", (e) => {
          const code = row.dataset.code;
          e.target.checked ? pickedCodes.add(code) : pickedCodes.delete(code);
          row.classList.toggle("on", e.target.checked);
          renderPicked();
        })
      );
    }
    $("#codesExcel").disabled = !codes.length;
    renderPicked();
  }

  function renderPicked() {
    const box = $("#codePicked");
    box.innerHTML = pickedCodes.size
      ? [...pickedCodes].map((c) => `<span class="chip on" data-unpick="${esc(c)}">${esc(c)} ✕</span>`).join("")
      : `<span class="hint">${t("codePickHint")}</span>`;
    box.querySelectorAll("[data-unpick]").forEach((chip) =>
      (chip.onclick = () => {
        pickedCodes.delete(chip.dataset.unpick);
        renderCodes();
      })
    );
  }

  async function loadCodes() {
    controller = new AbortController();
    setBusy(true);
    startProgress(["search"]);
    try {
      codes = await EtaCodes.list({ type: "", activeOnly: false, signal: controller.signal, progress });
      renderCodes();
      finish(t("codesLoaded", codes.length), false);
    } catch (e) {
      finish(e.name === "AbortError" ? t("cancelled") : t("error") + e.message, e.name !== "AbortError");
    } finally {
      controller = null;
      setBusy(false);
    }
  }

  async function codeInvoices() {
    const manual = $("#codeManual").value.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
    const wanted = [...new Set([...pickedCodes, ...manual])];
    if (!wanted.length) return $("#codeManual").focus();
    const fromDate = $("#codeFrom").value;
    const toDate = $("#codeTo").value;
    if (!fromDate || !toDate) return finish(t("errDateRange"), true);
    controller = new AbortController();
    setBusy(true);
    startProgress(["search", "details"]);
    $("#codeResults").innerHTML = "";
    try {
      const res = await EtaCodes.invoices(wanted, {
        fromDate,
        toDate,
        direction: $("#codeDirection").value,
        concurrency: Math.max(1, Math.min(10, parseInt(settings.concurrency, 10) || 5)),
        signal: controller.signal,
        progress,
      });
      codeHits = { codes: wanted, fromDate, toDate, records: res.records };
      renderCodeHits();
      finish(t("codeFound", res.records.length, res.scanned), false);
    } catch (e) {
      finish(e.name === "AbortError" ? t("cancelled") : t("error") + e.message, e.name !== "AbortError");
    } finally {
      controller = null;
      setBusy(false);
    }
  }

  function renderCodeHits() {
    const box = $("#codeResults");
    const recs = codeHits.records;
    if (!recs.length) return (box.innerHTML = `<p class="hint">${t("codeNone")}</p>`);
    const sum = (k) => recs.reduce((a, r) => a + EtaModel.sign(r) * r[k], 0);
    const sorted = recs.slice().sort((a, b) => (b.dateTimeIssued > a.dateTimeIssued ? 1 : -1));
    const dirLabel = (d) => (d === "sent" ? t("sent") : d === "received" ? t("received") : "—");
    box.innerHTML = `
      <div class="code-kpis">
        <div>${t("codeKpiDocs")}<b>${recs.length}</b></div>
        <div>${t("codeKpiQty")}<b>${fmt(sum("matchQty"))}</b></div>
        <div>${t("codeKpiNet")}<b>${fmt(sum("matchNet"))}</b></div>
        <div>${t("codeKpiTotal")}<b>${fmt(sum("matchTotal"))}</b></div>
      </div>
      <div class="code-acts">
        <button class="btn a-excel" data-hit="excel">${icon("grid", 16)} ${t("btnExcel")}</button>
        <button class="btn a-table" data-hit="table">${icon("chart", 16)} ${t("btnTable")}</button>
        <button class="btn a-html" data-hit="html">${icon("html", 16)} ${t("btnHtml")}</button>
      </div>
      <div class="code-table"><table>
        <thead><tr><th>${t("lookupDate")}</th><th>${t("lookupInternal")}</th><th>${t("lookupType")}</th><th>${t("codeParty")}</th><th>${t("direction")}</th><th class="n">${t("codeKpiQty")}</th><th class="n">${t("codeKpiTotal")}</th></tr></thead>
        <tbody>${sorted
          .slice(0, 300)
          .map((r) => `<tr><td>${esc((r.dateTimeIssued || "").slice(0, 10))}</td><td>${esc(r.internalId)}</td><td>${esc(r.type)}</td>
            <td dir="auto">${esc((r.counterparty || r.receiver).name)}</td><td>${dirLabel(r.direction)}</td>
            <td class="n">${fmt(r.matchQty)}</td><td class="n">${fmt(EtaModel.sign(r) * r.matchTotal)}</td></tr>`)
          .join("")}</tbody>
      </table></div>`;
    box.querySelectorAll("[data-hit]").forEach((b) => (b.onclick = () => exportCodeHits(b.dataset.hit)));
  }

  async function exportCodeHits(kind) {
    const records = EtaCodes.onlyMatching(codeHits.records);
    const data = { records, raw: new Map(), summaries: [], failed: [], source: "documents" };
    const title = `${codeHits.codes.join(", ")} · ${codeHits.fromDate} → ${codeHits.toDate}`;
    controller = new AbortController();
    setBusy(true);
    startProgress(["build"]);
    try {
      progress(t("progressBuild"), 0, 0, "build");
      if (kind === "excel") await EtaExport.excel(data, { lang: settings.language, columns: settings.columns, lines: true, negativeCredit: settings.negativeCredit });
      else if (kind === "table") await EtaExport.dashboard(data, title);
      else await EtaExport.html(data, title);
      finish(t("done", records.length), false);
    } catch (e) {
      finish(t("error") + e.message, true);
    } finally {
      controller = null;
      setBusy(false);
    }
  }


  // ---------- taxpayer lookup ----------

  const fmt = (n) => (n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  async function lookup() {
    const query = $("#taxCode").value.trim();
    const box = $("#lookupResults");
    if (!query) return $("#taxCode").focus();
    const isRin = /^\d{9}$/.test(query);
    controller = new AbortController();
    setBusy(true);
    startProgress((isRin ? ["profile"] : []).concat(["search", "details"]));
    box.innerHTML = "";
    let profileHtml = "";
    try {
      // Registration numbers: the taxpayer register first (name, VAT, branches).
      if (isRin) {
        progress(t("progressProfile"), 0, 0, "profile");
        try {
          profileHtml = renderProfile(await EtaApi.taxpayerProfile(query, { signal: controller.signal }));
        } catch (e) {
          if (e.name === "AbortError") throw e;
          profileHtml = `<div class="pcard profile-missing">${esc(t("profileUnavailable", e.message))}</div>`;
        }
        box.innerHTML = profileHtml;
      }

      const base = { source: "documents", direction: "", status: "", fromDate: $("#lookupFrom").value, toDate: $("#lookupTo").value, documentType: "" };
      const rows = await EtaApi.search(base, {
        signal: controller.signal,
        onPage: (p, total, n) => progress(t("progressSearch", p, total, n), p, total, "search"),
      });
      const q = query.toLowerCase();
      const parties = new Map();
      rows.map((s) => EtaModel.normalizeSummary(s)).forEach((r) => {
        [["lookupIssuer", r.issuer], ["lookupReceiver", r.receiver]].forEach(([role, p]) => {
          if (!(p.id.toLowerCase() === q || (q.length > 2 && p.name.toLowerCase().includes(q)) || (q.length >= 5 && p.id.includes(q)))) return;
          let g = parties.get(p.id);
          if (!g) parties.set(p.id, (g = { id: p.id, name: p.name, type: p.type, roles: new Set(), docs: [] }));
          g.roles.add(role);
          g.docs.push(r);
        });
      });
      if (!parties.size) return finish(t("lookupNone", query, rows.length), false);

      // Pull the address from the most recent document of each match.
      const list = [...parties.values()].slice(0, 20);
      await EtaApi.pool(list, 4, async (g) => {
        g.docs.sort((a, b) => (b.dateTimeIssued > a.dateTimeIssued ? 1 : -1));
        const d = await EtaApi.details(g.docs[0].uuid, "documents", { signal: controller.signal });
        const rec = EtaModel.normalizeDocument(d.document, g.docs[0]);
        const p = rec.issuer.id === g.id ? rec.issuer : rec.receiver;
        g.address = p.address;
        g.name = p.name || g.name;
        g.type = p.type || g.type;
      }, { signal: controller.signal, onProgress: (d, n) => progress(t("progressDetails", d, n), d, n, "details") });

      box.innerHTML = profileHtml + list.map(renderParty).join("");
      box.querySelectorAll("[data-filter]").forEach((b) =>
        (b.onclick = () => {
          $("#counterparty").value = b.dataset.filter;
          $("#fromDate").value = $("#lookupFrom").value;
          $("#toDate").value = $("#lookupTo").value;
          Object.assign(settings, { scope: "filters", direction: "", documentType: "", status: "" });
          applySettings();
          saveSettings();
          showTab("download");
        })
      );
      finish(t("lookupFound", parties.size, rows.length), false);
    } catch (e) {
      finish(e.name === "AbortError" ? t("cancelled") : t("error") + e.message, e.name !== "AbortError");
    } finally {
      controller = null;
      setBusy(false);
    }
  }

  // Card for the taxpayer register entry (/taxpayers/core/light/{rin}).
  function renderProfile(p) {
    const ar = EtaI18n.lang === "ar";
    const day = (v) => (v ? String(v).slice(0, 10) : "—");
    const badge = (on, yes, no) => `<span class="pill ${on ? "ok" : "bad"}">${on ? yes : no}</span>`;
    const sector = ar ? p.sectorNameSecondaryLang || p.sectorNamePrimaryLang : p.sectorNamePrimaryLang || p.sectorNameSecondaryLang;
    const branches = p.taxPayerBranches || p.taxpayerBranches || [];
    const names = [p.namePrimaryLang, p.nameSecondaryLang].filter((n, i, a) => n && a.indexOf(n) === i);
    return `<div class="pcard profile">
      <div class="profile-head">
        <span class="profile-ico">${icon("search", 20)}</span>
        <div>
          <span class="profile-tag">${t("profileTitle")}</span>
          <h5 dir="auto">${esc(names[0] || "—")}</h5>
          ${names[1] ? `<div class="meta" dir="auto">${esc(names[1])}</div>` : ""}
        </div>
        <div class="profile-badges">
          ${badge(p.isVATEnabled, t("vatYes"), t("vatNo"))}
          ${badge(p.isActive, t("activeYes"), t("activeNo"))}
        </div>
      </div>
      <div class="kv">
        <div>${t("profileRin")}<b>${esc(p.registrationNumber)}</b></div>
        <div>${t("profileInternal")}<b>${esc(p.taxpayerID)}</b></div>
        <div>${t("profileSector")}<b dir="auto">${esc(sector || "—")}</b></div>
        <div>${t("profileStart")}<b>${day(p.operationStartDate)}</b></div>
        <div>${t("profileEnd")}<b>${day(p.operationEndDate)}</b></div>
        <div>${t("profileBranches")}<b>${branches.length}</b></div>
      </div>
      ${branches.length ? `<table><thead><tr><th>${t("branchNo")}</th><th>${t("branchStart")}</th><th>${t("branchCease")}</th><th>${t("branchActivities")}</th></tr></thead><tbody>
        ${branches.map((b) => `<tr>
          <td>${esc(b.branchNumber)}${b.isMainBranch ? ` <span class="pill ok">${t("mainBranch")}</span>` : ""}</td>
          <td>${day(b.branchStartDate)}</td><td>${day(b.branchCeaseDate)}</td>
          <td>${(b.taxpayerActivities || []).map((a) => `<span class="pill ${a.isPrimeActivity ? "prime" : ""}" title="${esc(day(a.fromDate))} → ${esc(day(a.toDate))}">${esc(a.activityTypeCode)}${a.isPrimeActivity ? " ★" : ""}</span>`).join(" ") || "—"}</td>
        </tr>`).join("")}
      </tbody></table>` : ""}
    </div>`;
  }

  function renderParty(g) {
    let net = 0, total = 0, tax = 0;
    g.docs.forEach((r) => {
      const s = EtaModel.sign(r);
      net += s * r.netAmount;
      total += s * r.totalAmount;
      tax += s * EtaModel.taxOf(r);
    });
    const kind = { B: t("kindB"), P: t("kindP"), F: t("kindF") }[g.type] || g.type || "";
    const dates = g.docs.map((r) => (r.dateTimeIssued || "").slice(0, 10)).filter(Boolean).sort();
    const recent = g.docs.slice(0, 8);
    return `<div class="pcard">
      <h5 dir="auto">${esc(g.name)}</h5>
      <div class="meta">${esc(g.id)} · ${esc(kind)} · ${t("lookupAppears")} ${[...g.roles].map((r) => t(r)).join(" / ")}</div>
      ${g.address ? `<div class="meta" dir="auto">${esc(g.address)}</div>` : ""}
      <div class="kv">
        <div>${t("lookupDocs")}<b>${g.docs.length}</b></div>
        <div>${t("lookupNet")}<b>${fmt(net)}</b></div>
        <div>${t("lookupTax")}<b>${fmt(tax)}</b></div>
        <div>${t("lookupTotal")}<b>${fmt(total)}</b></div>
        <div>${t("lookupFirstLast")}<b dir="ltr">${dates[0] || "—"} → ${dates[dates.length - 1] || "—"}</b></div>
      </div>
      <table><thead><tr><th>${t("lookupDate")}</th><th>${t("lookupType")}</th><th>${t("lookupInternal")}</th><th>${t("lookupStatus")}</th><th class="n">${t("lookupTotal")}</th></tr></thead><tbody>
        ${recent.map((r) => `<tr><td>${esc((r.dateTimeIssued || "").slice(0, 10))}</td><td>${esc(r.type)}</td><td>${esc(r.internalId)}</td><td>${esc(r.status)}</td><td class="n">${fmt(r.totalAmount)}</td></tr>`).join("")}
      </tbody></table>
      <p class="hint">${g.docs.length > recent.length ? t("lookupShowing", recent.length) : ""}<button class="link" data-filter="${esc(g.id)}">${t("lookupExport")}</button></p>
    </div>`;
  }

  // ---------- public ----------

  // The single portal toolbar button, kept in the chosen language.
  const listeners = [];
  function updateButtons() {
    listeners.forEach((fn) => fn());
  }

  let ready = null;
  function init() {
    if (!ready) {
      ready = chrome.storage.local.get(SETTINGS_KEY).then((s) => {
        settings = Object.assign({}, DEFAULTS, s[SETTINGS_KEY] || {});
        render();
        EtaGrid.onChange(syncState);
        EtaPortal.onChange(syncState);
      });
    }
    return ready;
  }

  async function open(tabName) {
    await init();
    if (typeof tabName === "string") showTab(tabName);
    // The portal may rebuild the page on navigation; put the dialog back.
    if (!shadow.host.isConnected) document.body.appendChild(shadow.host);
    $("dialog").showModal();
  }

  return { open, init, onLanguage: (fn) => listeners.push(fn) };
})();
