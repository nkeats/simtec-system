/* =============================================================================
   CAR DRAW — MONDAY ENTRIES SHEET (A4 PDF)            12 Dec 2026
   [stated] Nigel: "Give me a downloadable form each Monday morning at 7am using the
   flyer as a guide to style, that lists each consultant and the number of entries
   they currently have."

   Usage:  node car-draw-sheet.js <data.json> <car-draw-banner.jpg> <out.pdf>
     data.json  = the result of  select prize_draw_report_data();  (Supabase, owner)
     banner     = img/car-draw-banner.jpg (top band of Nigel's flyer)
   Needs Playwright (Chromium). Uses the Anton font if installed, else Impact/Arial.

   ⚠ No counting here — every number comes from prize_draw_report_data(), which reads
     the same numbered tickets as the leaderboard. This file is layout only.
   ⚠ It refuses to make a sheet from data that doesn't look right (no rows / no total)
     rather than send a blank or misleading form.
============================================================================= */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const [dataPath, bannerPath, outPath] = process.argv.slice(2);
if (!dataPath || !outPath) { console.error('usage: node car-draw-sheet.js data.json banner.jpg out.pdf'); process.exit(2); }

let d = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
// accept the raw SQL result too: [ { <any column name>: {...} or "..." } ]
for (let i = 0; i < 3; i++) {
  if (Array.isArray(d)) d = d[0];
  if (typeof d === 'string') d = JSON.parse(d);
  if (d && typeof d === 'object' && !('rows' in d) && Object.keys(d).length === 1) d = d[Object.keys(d)[0]];
}
if (!d || !Array.isArray(d.rows) || typeof d.total !== 'number') { console.error('data does not look like prize_draw_report_data()'); process.exit(3); }
const sumEntries = d.rows.reduce((a, r) => a + (r.entries || 0), 0);
if (sumEntries !== d.total) { console.error(`entries add up to ${sumEntries} but the total says ${d.total} — refusing to make a misleading sheet`); process.exit(4); }

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = x => Number(x || 0).toLocaleString('en-NZ');
const banner = bannerPath && fs.existsSync(bannerPath)
  ? `<img class="banner" src="data:image/jpeg;base64,${fs.readFileSync(bannerPath).toString('base64')}">`
  : `<div class="fallback">WIN BIG! CAR GIVEAWAY</div>`;

const onBoard = d.rows.filter(r => r.entries > 0), notYet = d.rows.filter(r => !(r.entries > 0));
const rows = onBoard.map(r => `
  <tr class="${r.place <= 3 && r.entries > 0 ? 'top' : ''}">
    <td class="pl">${r.entries > 0 ? r.place : '–'}</td>
    <td class="nm">${esc(r.name)}<div class="tk">${r.tickets ? 'Tickets ' + esc(r.tickets) : 'No tickets yet'}</div></td>
    <td class="c">${n(r.sales)}</td>
    <td class="c">${n(r.lw)}</td>
    <td class="c new">${r.new7 > 0 ? '+' + n(r.new7) : '–'}</td>
    <td class="c pc">${d.total > 0 && r.entries > 0 ? (100 * r.entries / d.total).toFixed(1) + '%' : '–'}</td>
    <td class="ent"><span>${n(r.entries)}</span></td>
  </tr>`).join('') || '<tr><td colspan="7" style="text-align:center;padding:6mm">No entries yet — the first sale earns ticket #1!</td></tr>';
const notYetLine = notYet.length ? `<div class="notyet"><b>Still to get on the board:</b> ${notYet.map(r => esc(r.name)).join(' · ')}</div>` : '';

const bonuses = (d.bonuses || []).map(b => `<li><b>+${n(b.per)} per sale</b> ${esc(b.label)} <span class="dt">${esc(b.dates)}</span></li>`).join('') || '<li>Watch this space</li>';

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@page{size:A4;margin:0}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;font-family:Arial,Helvetica,sans-serif;color:#fff;background:#05081a}
.sheet{min-height:297mm;background:radial-gradient(ellipse at 50% 0%,#1d3a8a 0%,#0a1238 45%,#05081a 100%);padding:0 0 8mm}
.banner{display:block;width:100%}
.fallback{text-align:center;padding:10mm 0 4mm;font-family:Anton,Impact,sans-serif;font-size:44pt;color:#ffd21f}
.title{margin:-1mm 10mm 0;text-align:center;font-family:Anton,Impact,sans-serif;text-transform:uppercase}
.title .k{display:inline-block;background:linear-gradient(#ffe45c,#f5b800);color:#111;padding:1.5mm 9mm;border-radius:3mm;font-size:23pt;transform:skew(-6deg);box-shadow:0 0 0 1.2mm #111,0 0 6mm rgba(255,210,31,.6)}
.title .d{margin-top:3mm;font-size:11.5pt;letter-spacing:.5px;color:#cfe0ff}
.stats{display:flex;gap:4mm;justify-content:center;margin:4mm 10mm 3mm}
.stat{background:#000;border:.8mm solid #f5c400;border-radius:3mm;padding:2mm 7mm;text-align:center;font-family:Anton,Impact,sans-serif;text-transform:uppercase;font-size:9.5pt;color:#ffe45c}
.stat b{display:block;font-size:24pt;color:#fff;font-weight:normal}
table{width:calc(100% - 20mm);margin:0 10mm;border-collapse:separate;border-spacing:0 1.4mm}
th{font-family:Anton,Impact,sans-serif;text-transform:uppercase;font-weight:normal;font-size:9pt;color:#ffe45c;padding:0 2.5mm;text-align:left;line-height:1.15}
th.c,td.c{text-align:center} th.e{text-align:right}
td{background:rgba(0,0,0,.72);padding:1.3mm 2.5mm;border-top:.4mm solid rgba(255,210,31,.35);border-bottom:.4mm solid rgba(255,210,31,.35);font-size:10.5pt}
td:first-child{border-left:.4mm solid rgba(255,210,31,.35);border-radius:2.5mm 0 0 2.5mm}
td:last-child{border-right:.4mm solid rgba(255,210,31,.35);border-radius:0 2.5mm 2.5mm 0}
.pl{font-family:Anton,Impact,sans-serif;font-size:15pt;color:#ffe45c;width:11mm;text-align:center}
.nm{font-family:Anton,Impact,sans-serif;text-transform:uppercase;font-size:13pt;letter-spacing:.3px}
.tk{font-family:Arial,sans-serif;text-transform:none;font-size:7pt;color:#9fb3d9;letter-spacing:0;margin-top:.5mm}
.new{color:#7CFC9a;font-weight:bold} .pc{color:#cfe0ff}
.ent{text-align:right;width:30mm}
.ent span{display:inline-block;min-width:22mm;text-align:center;background:linear-gradient(#ff3b3b,#c40000);color:#fff;font-family:Anton,Impact,sans-serif;font-size:15pt;padding:.8mm 3mm;border-radius:2mm;transform:skew(-6deg)}
tr.top td{background:#2a2410;border-color:#f5c400}
.notyet{margin:2mm 10mm 0;padding:2mm 4mm;background:rgba(0,0,0,.55);border-radius:2.5mm;font-size:9pt;color:#cfe0ff}
.notyet b{font-family:Anton,Impact,sans-serif;font-weight:normal;text-transform:uppercase;color:#ffe45c;letter-spacing:.3px}
.foot{margin:4mm 10mm 0;display:flex;gap:4mm;font-size:9pt;color:#cfe0ff}
.box{flex:1;background:rgba(0,0,0,.6);border:.5mm solid rgba(255,210,31,.5);border-radius:3mm;padding:2.5mm 4mm}
.box h3{margin:0 0 1mm;font-family:Anton,Impact,sans-serif;font-weight:normal;text-transform:uppercase;color:#ffe45c;font-size:11pt}
.box ul{margin:0;padding-left:4mm} .box li{margin:.5mm 0} .dt{color:#9fb3d9;font-size:8pt}
.small{margin:3mm 10mm 0;font-size:7.5pt;color:#8a9cc4;text-align:center}
</style></head><body><div class="sheet">
${banner}
<div class="title"><div class="k">Entries leaderboard</div>
  <div class="d">2015 Mercedes-Benz &nbsp;·&nbsp; as at ${esc(d.as_at)} &nbsp;·&nbsp; drawn in April</div></div>
<div class="stats">
  <div class="stat"><b>${n(d.total)}</b>entries in the draw</div>
  <div class="stat"><b>${n(d.new7)}</b>new in the last 7 days</div>
</div>
<table><thead><tr><th class="c">#</th><th>Consultant</th><th class="c">Sales<br>in draw</th><th class="c">Last week's<br>sales (${esc(d.last_week)})</th>
<th class="c">New entries<br>last 7 days</th><th class="c">Chance<br>to win</th><th class="e">Entries</th></tr></thead>
<tbody>${rows}</tbody></table>
${notYetLine}
<div class="foot">
  <div class="box"><h3>Daily</h3><ul><li>1 sale = <b>1 entry</b></li><li>2 sales = <b>20</b> · 3 = <b>30</b> · 4 = <b>40</b> · 5 = <b>50</b></li><li><b>+10</b> for each extra sale</li></ul></div>
  <div class="box"><h3>Weekly (Mon–Sun)</h3><ul><li>10 sales = <b>+100</b></li><li>15 sales = <b>+200</b></li><li>20 sales = <b>+500</b></li></ul></div>
  <div class="box"><h3>Bonus days</h3><ul>${bonuses}</ul></div>
</div>
<div class="small">Every entry is a numbered ticket, issued in the order it was earned. The winning ticket is drawn at random in April.
Live leaderboard: the Car draw button on My Sales.</div>
</div></body></html>`;

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 794, height: 1123 } });   // A4 at 96dpi, so the fit is measured at print width
  await page.setContent(html, { waitUntil: 'load' });
  // ⚠ One page, always: if a long list of names would spill onto page 2, shrink the whole sheet to fit.
  await page.emulateMedia({ media: 'print' });
  const fit = await page.evaluate(() => {
    const A4W = 794, A4H = 1123;                      // A4 at 96dpi in CSS pixels
    const sheet = document.querySelector('.sheet');
    sheet.style.minHeight = '0';
    let z = 1;
    // shrink in small steps; widen the sheet by 1/z so it still spans the full page width
    for (; z >= 0.5; z = +(z - 0.02).toFixed(2)) {
      document.body.style.zoom = z;
      sheet.style.width = (A4W / z) + 'px';
      if (document.documentElement.scrollHeight <= A4H) break;
    }
    sheet.style.minHeight = (A4H / z - 2) + 'px';    // background still fills the page
    return { z };
  });
  await page.pdf({ path: outPath, format: 'A4', printBackground: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } });
  if (process.env.SHEET_PNG) await page.screenshot({ path: process.env.SHEET_PNG, fullPage: true });
  await browser.close();
  console.log(`made ${path.basename(outPath)}: ${d.rows.length} consultants, ${d.total} entries, scale ${fit.z}`);
})().catch(e => { console.error(e); process.exit(1); });
