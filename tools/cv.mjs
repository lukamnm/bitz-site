// cv.mjs - builds Luka's CV PDFs from content/cv/en.json and content/cv/ka.json.
// The design is the two-page Illustrator CV of 2026 (dark left column, light right column), kept here as an HTML
// template and printed to A4 PDF by headless Chrome (or Edge), with the site's Moncero fonts embedded.
//   node tools/cv.mjs                 writes assets/docs/resume-en-2026.pdf and resume-ge-2026.pdf
//   node tools/cv.mjs en              one language
//   node tools/cv.mjs --out <dir>     write the PDFs (and the HTML used) into <dir> instead, for a preview
//   node tools/cv.mjs --html          only write the HTML next to the PDFs (no browser)
// From the studio root (no cd): node tools/in.js newsite tools/cv.mjs
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const flag = (f) => { const i = args.indexOf(f); return i >= 0 ? (args.splice(i, 2)[1] || true) : null; };
const outDir = flag('--out');
const htmlOnly = args.includes('--html');
const langs = args.filter((a) => /^(en|ka)$/.test(a));
const ROOT = process.cwd();
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const nl = (s) => esc(s).replace(/\n/g, '<br>');
const file = (p) => pathToFileURL(path.resolve(ROOT, p)).href;

const ICONS = {
  phone: '<svg viewBox="0 0 24 24"><path d="M6.6 3.5h3l1.7 4.3-2.2 1.6a12 12 0 0 0 5.5 5.5l1.6-2.2 4.3 1.7v3a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2z"/></svg>',
  email: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 6.5 12 13l8.5-6.5"/></svg>',
  location: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.6"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/></svg>',
  messenger: '<svg viewBox="0 0 24 24" class="f"><path d="M12 2.2C6.5 2.2 2.3 6.2 2.3 11.5c0 3 1.4 5.6 3.7 7.3v3.6l3.4-1.9c.8.2 1.7.4 2.6.4 5.5 0 9.7-4 9.7-9.3S17.5 2.2 12 2.2zm1 12.4-2.5-2.6-4.8 2.6 5.3-5.6 2.5 2.6 4.8-2.6-5.3 5.6z"/></svg>',
  linkedin: '<svg viewBox="0 0 24 24" class="f"><path d="M4.5 3.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM2.8 9h3.4v11.5H2.8zM8.6 9h3.3v1.6c.5-.9 1.7-1.9 3.6-1.9 3.8 0 4.5 2.5 4.5 5.7v6.1h-3.4v-5.4c0-1.3 0-3-1.8-3s-2.1 1.4-2.1 2.9v5.5H8.6z"/></svg>',
};

function css() {
  const font = (w, f) => `@font-face{font-family:Moncero;font-weight:${w};src:url("${file('assets/fonts/' + f)}") format("woff2")}`;
  return `
${font(400, 'Moncero-Regular.woff2')}${font(700, 'Moncero-Bold.woff2')}${font(900, 'Moncero-Black.woff2')}
@page{size:A4;margin:0}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
html,body{margin:0;padding:0}
body{font-family:Moncero,Arial,sans-serif;color:#222;font-size:8pt;line-height:1.32}
.page{width:595pt;height:842pt;display:flex;overflow:hidden;page-break-after:always;position:relative}
.page:last-child{page-break-after:auto}
.left{width:256pt;height:100%;background:#151515;color:#fff;display:flex;flex-direction:column}
.right{flex:1;height:100%;background:#eaebeb;display:flex;flex-direction:column}
.up{text-transform:uppercase}
.sec{padding:0 28pt 0 39pt;border-bottom:1px solid #2b2b2b}
.sec.head{height:132pt;padding-top:30pt}
.sec.profile{height:170pt;padding-top:22pt}
.sec.edu{height:218pt;padding-top:22pt}
.sec.cert{height:255pt;padding-top:22pt;border-bottom:1px solid #2b2b2b}
.sec.foot{flex:1;border:0;display:flex;align-items:center;justify-content:space-between;padding-right:30pt}
.name{font-size:20pt;font-weight:900;line-height:22pt;letter-spacing:-0.1pt}
.name.ka{font-size:18pt;line-height:21pt}
.jobtitle{margin-top:14pt;font-size:8.8pt;color:#9a9a9a;letter-spacing:0.3pt}
h2{margin:0 0 14pt;font-size:12pt;font-weight:700;line-height:14pt;letter-spacing:0.1pt}
.left h2{color:#fff}
.left p{margin:0;color:#9a9a9a;font-size:9pt;line-height:12pt}
.chip{display:inline-block;font-size:6pt;line-height:1;padding:3.2pt 5.5pt 2.6pt;border-radius:2.5pt;letter-spacing:0.2pt;vertical-align:middle}
.left .chip{border:0.6pt solid #4a4a4a;color:#c4c4c4;margin-bottom:7pt}
.edu .item{margin-bottom:15pt}
.edu .school{font-size:8.8pt;font-weight:700;color:#fff;line-height:11pt;margin:0}
.edu .field{font-size:9pt;color:#9a9a9a;margin:2pt 0 0}
.cert .item{margin-bottom:13pt}
.cert .t{font-size:9pt;font-weight:700;color:#fff;margin:0;line-height:12pt}
.cert p{margin:1pt 0 0}
.foot .icons{display:flex;gap:17pt;align-items:center}
.foot .icons svg{height:14pt;width:auto;display:block}
.foot .icons .bitz svg{height:13pt}
.foot .icons .bitz svg *{fill:#fff}
.foot .icons .f{fill:#fff}
.foot .num{font-size:7pt;color:#9a9a9a;font-weight:700}
.strip{height:80pt;flex:none;margin-top:28pt;background:#fff;display:flex;padding-left:40pt}
.strip .cell{flex:1;display:flex;flex-direction:column;justify-content:center;border-right:1px solid #e6e6e6;padding:0 10pt 0 20pt}
.strip .cell:first-child{padding-left:0}
.strip .cell:last-child{border:0}
.strip svg{width:12pt;height:12pt;fill:none;stroke:#8a8a8a;stroke-width:1.3;stroke-linecap:round;stroke-linejoin:round;margin-bottom:12pt}
.strip .lab{font-size:7pt;font-weight:700;color:#333;letter-spacing:0.3pt}
.strip .val{font-size:6pt;color:#777;margin-top:3pt;letter-spacing:0.1pt}
.strip .cell.location .val{text-transform:uppercase}
.body{padding:12pt 40pt 0 40pt;flex:1;display:flex;flex-direction:column}
.right h2{color:#222;margin-bottom:16pt;letter-spacing:0}
.job{margin-bottom:10pt}
.job .chips{margin-bottom:5pt}
.job .chip.co{background:#303030;color:#fff;margin-right:3pt}
.job .chip.yr{background:#d9d9d9;color:#666}
.job .role{font-size:8.8pt;font-weight:700;color:#222;line-height:11pt;margin:0 0 3pt}
.job p{margin:0;font-size:8pt;line-height:10.5pt;color:#777}
.skills{margin-top:10pt}
.skills .cols{display:flex}
.skills .col{flex:1}
.skills .col:first-child{flex:none;width:137pt}
.skills h3{margin:0 0 14pt;font-size:8.8pt;font-weight:700;color:#222;white-space:nowrap}
.skills .row{display:flex;align-items:center;height:14.4pt;font-size:8pt;color:#777}
.skills .row span{width:64pt;flex:none;white-space:nowrap}
.skills .col:first-child .row span{width:46pt}
.skills .bar{flex:1;max-width:75pt;height:3pt;background:#d8d8d8;border-radius:1.5pt;margin-left:4pt}
.skills .col:last-child .bar{max-width:58pt}
.skills .bar i{display:block;height:100%;background:#999;border-radius:1.5pt}
.note{margin-top:auto;padding-bottom:26pt;font-size:8pt;line-height:10.5pt;color:#777}
.badges{display:flex;gap:16pt;margin-top:40pt}
.badges .b{flex:1;max-width:46%}
.badges img{width:52pt;height:52pt;display:block;margin-bottom:16pt}
.badges .t,.third .t{font-size:8.8pt;font-weight:700;color:#222;line-height:11pt;margin:0}
.badges .i,.third .i{font-size:8pt;color:#999;margin-top:8pt}
.third{display:flex;align-items:center;gap:8pt;margin-top:38pt}
.third img{width:52pt;height:52pt;display:block}
.third .i{margin-top:5pt}
.divider{display:flex;align-items:center;gap:8pt;margin:34pt 0 26pt;color:#999;font-size:6pt}
.divider:before,.divider:after{content:"";flex:1;height:1px;background:#d8d8d8}
.longtext p{margin:0 0 10pt;font-size:8pt;line-height:10.5pt;color:#777}
.rule{height:1px;background:#d8d8d8;margin:26pt 0 36pt}
.stats{display:flex;gap:20pt}
.stats .s{flex:1}
.stats .v{font-size:22pt;font-weight:900;line-height:24pt;color:#222}
.stats .l{font-size:8pt;line-height:10.5pt;color:#999;margin-top:4pt}
/* Georgian runs longer and Mtavruli runs wider: tighten the right column a little so page 1 keeps its bottom margin */
.ka .right h2{letter-spacing:-0.3pt}
.ka .job{margin-bottom:8pt}
.ka .job .role{letter-spacing:-0.25pt}
.ka .job p{line-height:10pt}
.ka .skills h3{margin-bottom:12pt}
.ka .skills .row{height:14pt}
/* Georgian skill names are longer: a wider label and a shorter bar, Georgian only */
.ka .skills .row{font-size:7.4pt}
.ka .skills .col:first-child{width:124pt}
.ka .skills .col:first-child .row span{width:76pt}
.ka .skills .col:first-child .bar{max-width:38pt}
.ka .skills .col:last-child .row span{width:91pt}
.ka .skills .col:last-child .bar{max-width:40pt;min-width:20pt}
`;
}

function leftColumn(d, pageNo, logo) {
  const ka = d.lang === 'ka';
  return `<div class="left">
  <div class="sec head"><div class="name up${ka ? ' ka' : ''}">${d.name.map(esc).join('<br>')}</div><div class="jobtitle up">${esc(d.title)}</div></div>
  <div class="sec profile"><h2 class="up">${esc(d.profile.heading)}</h2><p>${esc(d.profile.text)}</p></div>
  <div class="sec edu"><h2 class="up">${esc(d.education.heading)}</h2>${d.education.items.map((e) => `<div class="item"><span class="chip">${esc(e.years)}</span><p class="school">${esc(e.school)}</p><p class="field">${esc(e.field)}</p></div>`).join('')}</div>
  <div class="sec cert"><h2 class="up">${esc(d.certificates.heading)}</h2>${d.certificates.items.map((c) => `<div class="item"><p class="t">${esc(c.title)}</p><p>${esc(c.text)}</p></div>`).join('')}</div>
  <div class="sec foot"><div class="icons">${d.footer.links.map((l) => `<a class="${l.icon}" href="${esc(l.href)}">${l.icon === 'bitz' ? logo : ICONS[l.icon] || ''}</a>`).join('')}</div><div class="num">${pageNo}/2</div></div>
</div>`;
}

function contactStrip(d) {
  return `<div class="strip">${['phone', 'email', 'location'].map((k) => `<div class="cell ${k}">${ICONS[k]}<div class="lab up">${esc(d.contact[k].label)}</div><div class="val">${esc(d.contact[k].value)}</div></div>`).join('')}</div>`;
}

function page1(d, logo) {
  const bars = (col) => col.items.map((s) => `<div class="row"><span>${esc(s.name)}</span><div class="bar"><i style="width:${Math.max(0, Math.min(100, s.level))}%"></i></div></div>`).join('');
  return `<div class="page">${leftColumn(d, 1, logo)}<div class="right">${contactStrip(d)}<div class="body">
  <h2 class="up">${esc(d.experience.heading)}</h2>
  ${d.experience.items.map((j) => `<div class="job"><div class="chips"><span class="chip co up">${esc(j.company)}</span><span class="chip yr up">${esc(j.years)}</span></div><p class="role up">${esc(j.role)}</p><p>${esc(j.text)}</p></div>`).join('')}
  <div class="skills"><h2 class="up">${esc(d.skills.heading)}</h2><div class="cols">
    <div class="col"><h3 class="up">${esc(d.skills.software.heading)}</h3>${bars(d.skills.software)}</div>
    <div class="col"><h3 class="up">${esc(d.skills.experience.heading)}</h3>${bars(d.skills.experience)}</div>
  </div></div>
  <div class="note">${esc(d.skills.note)}</div>
</div></div></div>`;
}

function page2(d, logo) {
  const p = d.page2, [b1, b2, b3] = p.badges;
  const badge = (b) => `<div class="b"><img src="${file(b.image)}" alt=""><p class="t">${esc(b.title)}</p><div class="i">${esc(b.issuer)}</div></div>`;
  return `<div class="page">${leftColumn(d, 2, logo)}<div class="right">${contactStrip(d)}<div class="body">
  <div class="badges">${badge(b1)}${badge(b2)}</div>
  ${b3 ? `<div class="third"><img src="${file(b3.image)}" alt=""><div><p class="t">${esc(b3.title)}</p><div class="i">${esc(b3.issuer)}</div></div></div>` : ''}
  <div class="divider">${esc(p.divider)}</div>
  <div class="longtext">${p.paragraphs.map((t) => `<p>${esc(t)}</p>`).join('')}</div>
  <div class="rule"></div>
  <div class="stats">${p.stats.map((s) => `<div class="s"><div class="v">${esc(s.value)}</div><div class="l">${nl(s.label)}</div></div>`).join('')}</div>
</div></div></div>`;
}

function render(d) {
  const logo = fs.readFileSync(path.join(ROOT, 'assets/img/logo.svg'), 'utf8').replace(/<\?xml[^>]*>/, '');
  return `<!doctype html><html lang="${d.lang}"><head><meta charset="utf-8"><title>${esc(d.name.join(' '))} - CV</title><style>${css()}</style></head><body class="${d.lang}">${page1(d, logo)}${page2(d, logo)}</body></html>`;
}

function browser() {
  const c = [process.env.CV_BROWSER, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].filter(Boolean);
  return c.find((p) => fs.existsSync(p));
}

function printPdf(html, pdf) {
  const exe = browser(); if (!exe) throw new Error('no Chrome or Edge found for printing; set CV_BROWSER');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-print-'));
  const r = spawnSync(exe, ['--headless', '--disable-gpu', '--no-sandbox', '--user-data-dir=' + profile, '--no-pdf-header-footer', '--print-to-pdf=' + pdf, pathToFileURL(html).href], { encoding: 'utf8', timeout: 120000 });
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  if (!fs.existsSync(pdf)) throw new Error('printing failed: ' + (r.stderr || r.error || '').toString().slice(-400));
}

const wanted = langs.length ? langs : ['en', 'ka'];
for (const lang of wanted) {
  const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/cv', lang + '.json'), 'utf8'));
  const pdf = path.resolve(ROOT, outDir ? path.join(outDir, path.basename(d.output)) : d.output);
  fs.mkdirSync(path.dirname(pdf), { recursive: true });
  const html = outDir ? path.join(path.dirname(pdf), lang + '.html') : path.join(os.tmpdir(), 'cv-' + lang + '-' + Date.now() + '.html');
  fs.writeFileSync(html, render(d));
  if (htmlOnly) { console.log('html', html); continue; }
  printPdf(html, pdf);
  if (!outDir) fs.unlinkSync(html);
  console.log('wrote', path.relative(ROOT, pdf), Math.round(fs.statSync(pdf).size / 1024) + ' KB');
}
