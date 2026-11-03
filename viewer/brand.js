// Company branding shared by the portal dialog, the dashboard, exported HTML
// files and printed invoices: an animated "CPU sending data over buses"
// header background, the logo and the company website.
(function (root) {
  const WEBSITE = "https://www.arab-computers.com";
  const WEBSITE_LABEL = "www.arab-computers.com";

  // Traces run outward from the chip's pins; pulses travel along them.
  // opts.rtl puts the chip on the left, away from a right-aligned title.
  function circuitSvg(opts) {
    const W = 1200, H = 120;
    const chip = { x: opts && opts.rtl ? 330 : 820, y: 26, w: 150, h: 68 };
    const traces = [];
    // Left side: pins fan out to horizontal buses that run to the left edge.
    [36, 46, 56, 66, 76, 86].forEach((y, i) => {
      const busY = [10, 24, 44, 76, 96, 110][i];
      const bend = chip.x - 24 - i * 16;
      traces.push(`M${chip.x} ${y}H${bend}L${bend - Math.abs(busY - y)} ${busY}H0`);
    });
    // Extra long buses with taps, like a data bus with several lines.
    traces.push(`M${chip.x} 60H${chip.x - 300}L${chip.x - 330} 34H0`);
    traces.push(`M${chip.x} 60H${chip.x - 520}L${chip.x - 545} 86H0`);
    // Right side.
    [42, 60, 78].forEach((y, i) => {
      const busY = [16, 60, 104][i];
      const bend = chip.x + chip.w + 20 + i * 12;
      traces.push(`M${chip.x + chip.w} ${y}H${bend}L${bend + Math.abs(busY - y)} ${busY}H${W}`);
    });
    // Top and bottom pins.
    [chip.x + 30, chip.x + 75, chip.x + 120].forEach((x, i) => {
      traces.push(`M${x} ${chip.y}V${14 - i * 4}H${x - 120 - i * 60}`);
      traces.push(`M${x} ${chip.y + chip.h}V${106 + i * 4}H${x + 90 + i * 50}`);
    });

    const pulses = traces
      .map((d, i) => {
        const dur = (2.2 + ((i * 7) % 10) / 5).toFixed(2);
        const delay = ((i * 0.37) % 2.4).toFixed(2);
        return `<path class="brand-pulse" d="${d}" pathLength="100" style="animation-duration:${dur}s;animation-delay:-${delay}s"/>`;
      })
      .join("");
    const nodes = traces
      .map((d) => d.match(/[ML](\d+) (\d+)/g) || [])
      .flat()
      .slice(0, 40)
      .map((m, i) => {
        const [x, y] = m.slice(1).trim().split(" ");
        return `<circle class="brand-node" cx="${x}" cy="${y}" r="2.2" style="animation-delay:-${(i % 7) * 0.4}s"/>`;
      })
      .join("");
    const pins = [];
    for (let i = 0; i < 6; i++) pins.push(`<rect x="${chip.x - 5}" y="${34 + i * 10}" width="5" height="3"/>`);
    for (let i = 0; i < 3; i++) pins.push(`<rect x="${chip.x + chip.w}" y="${40 + i * 18}" width="5" height="3"/>`);
    return `<svg class="brand-circuit" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <g class="brand-traces">${traces.map((d) => `<path d="${d}"/>`).join("")}</g>
      <g>${pulses}</g>
      <g>${nodes}</g>
      <g class="brand-pins">${pins.join("")}</g>
      <rect class="brand-chip" x="${chip.x}" y="${chip.y}" width="${chip.w}" height="${chip.h}" rx="6"/>
      <rect class="brand-core" x="${chip.x + 14}" y="${chip.y + 12}" width="${chip.w - 28}" height="${chip.h - 24}" rx="3"/>
      <text class="brand-chip-text" x="${chip.x + chip.w / 2}" y="${chip.y + chip.h / 2 - 3}" text-anchor="middle">ARAB</text>
      <text class="brand-chip-text brand-chip-sub" x="${chip.x + chip.w / 2}" y="${chip.y + chip.h / 2 + 12}" text-anchor="middle">COMPUTERS</text>
    </svg>`;
  }

  const CSS = `
    .brand-header { position: relative; overflow: hidden; color: #fff; isolation: isolate;
      background: radial-gradient(120% 140% at 85% 50%, #0b3a8f 0%, #0a1f5c 45%, #071233 100%); }
    .brand-header::after { content: ""; position: absolute; inset: 0; z-index: -1;
      background-image: linear-gradient(rgba(64,180,255,.06) 1px, transparent 1px), linear-gradient(90deg, rgba(64,180,255,.06) 1px, transparent 1px);
      background-size: 22px 22px; }
    .brand-circuit { position: absolute; inset: 0; width: 100%; height: 100%; z-index: -1; }
    .brand-traces path { fill: none; stroke: rgba(56, 189, 248, .22); stroke-width: 1.4; }
    .brand-pulse { fill: none; stroke: #67e8f9; stroke-width: 2.6; stroke-linecap: round; stroke-dasharray: 6 94;
      filter: drop-shadow(0 0 4px #22d3ee); animation: brand-flow 3s linear infinite; }
    .brand-node { fill: #38bdf8; animation: brand-blink 2.8s ease-in-out infinite; }
    .brand-pins rect { fill: #7dd3fc; }
    .brand-chip { fill: #0f2a6b; stroke: #38bdf8; stroke-width: 1.5; filter: drop-shadow(0 0 6px rgba(56,189,248,.7)); }
    .brand-core { fill: none; stroke: rgba(125, 211, 252, .55); stroke-width: 1; }
    .brand-chip-text { fill: #e0f2fe; font: 800 17px "Segoe UI", Arial, sans-serif; letter-spacing: .18em; }
    .brand-chip-sub { fill: #67e8f9; font-size: 10px; font-weight: 700; letter-spacing: .22em; }
    @keyframes brand-flow { from { stroke-dashoffset: 0; } to { stroke-dashoffset: -100; } }
    @keyframes brand-blink { 0%, 100% { opacity: .35; } 50% { opacity: 1; } }
    @media (prefers-reduced-motion: reduce) { .brand-pulse, .brand-node { animation: none; } }
    .brand-logo { background: #fff; border-radius: 10px; padding: 6px 10px; display: inline-flex; align-items: center;
      box-shadow: 0 4px 14px rgba(0,0,0,.25); }
    .brand-logo img { height: 34px; display: block; }
    .brand-site { color: #bae6fd; text-decoration: none; font-size: 12px; }
    .brand-site:hover { color: #fff; text-decoration: underline; }
  `;

  root.EtaBrand = { WEBSITE, WEBSITE_LABEL, CSS, circuitSvg };
})(typeof window !== "undefined" ? window : this);
