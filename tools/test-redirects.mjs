// Rule check for the WordPress archive redirects (T-0335, T-0381).
// Builds the live-root .htaccess (BITZ_BASE=/) into a temp folder, then runs every RedirectMatch 301 line against a list of URLs.
// Usage: node tools/in.js <site folder> tools/test-redirects.mjs   (run tools/build.mjs first so data/ exists)
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'bitz-htaccess-'));
fs.copyFileSync('index.html', path.join(out, 'index.html'));
fs.cpSync('data', path.join(out, 'data'), { recursive: true });
const r = spawnSync(process.execPath, ['tools/pages.mjs', out], { env: { ...process.env, BITZ_BASE: '/', BITZ_INDEX: '1' }, encoding: 'utf8' });
if (r.status !== 0) { console.error(r.stderr || r.stdout); process.exit(1); }
const rules = fs.readFileSync(path.join(out, '.htaccess'), 'utf8').split('\n')
  .map(l => l.match(/^RedirectMatch (?:301|(410)) (\S+)(?: (\S+))?$/)).filter(Boolean).map(m => ({ re: new RegExp(m[2]), to: m[1] ? 'GONE' : m[3] }));
const hit = p => { const x = rules.find(r => r.re.test(p)); return x ? x.to : null; };

const S = 'https://bitz.ge/stories/', H = 'https://bitz.ge/', G = 'https://bitz.ge/ge/';
const R = '/assets/docs/';
const must = [
  ['/blog/category/3d-amp-product-design/', S], ['/blog/category/design-process/', S], ['/blog/category/motion-design/', S], ['/blog/category/ui-ux/', S],
  ['/blog/category/3d-amp-product-design/feed/', S],
  ['/blog/portfolio_category/3d-design/', H], ['/blog/portfolio_category/graphic-design/', H], ['/blog/portfolio_category/video/', H], ['/blog/portfolio_category/web-design/', H],
  ['/blog/tag/ai-in-design/', S], ['/blog/tag/branding/', S], ['/blog/tag/packaging-design/', S], ['/blog/tag/ui-ux/', S],
  ['/ge/portfolio_category/3d-dizaini/', G], ['/ge/portfolio_category/branding/', G], ['/ge/portfolio_category/web-design/', G],
  ['/bitz-resume-en.pdf', 'https://bitz.ge' + R + 'resume-en-2026.pdf'], ['/bitz-resume-ge.pdf', 'https://bitz.ge' + R + 'resume-ge-2026.pdf'],
  ['/wp-content/uploads/2023/10/resume-ge-2026.pdf', 'https://bitz.ge' + R + 'resume-ge-2026.pdf'],
  ['/portfolio/kredo-banki/', H],
  // WordPress retired (T-0448)
  ['/wp-admin/', 'GONE'], ['/wp-admin/admin-ajax.php', 'GONE'], ['/wp-login.php', 'GONE'], ['/xmlrpc.php', 'GONE'], ['/wp-json/wp/v2/posts', 'GONE'], ['/wp-json/', 'GONE'],
  ['/ge/wp-admin/', 'GONE'], ['/feed/', S], ['/comments/feed/', S], ['/comments/', S],
];
const mustNot = ['/blog/2026/12/24/some-post/', '/blog/', '/stories/', '/ge/2026/12/24/some-post/', '/ge/', '/portfolio/marsleaders/', '/portfolio/kredo-banki-2/', '/ge/portfolio/marsleaders/',
  '/derci-labs/', '/privacy-policy/', '/cookie-policy/', '/admin/', '/wp-content/uploads/2023/10/x.webp', '/feedback/', '/commentary/', '/assets/docs/resume-en-2026.pdf', '/blog/categoryx/', '/blog/tagging/'];

let bad = 0;
for (const [p, to] of must) { const g = hit(p); const ok = g === to; if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + p + ' -> ' + g); }
for (const p of mustNot) { const g = hit(p); const ok = g === null; if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + p + ' untouched' + (ok ? '' : ' (hit ' + g + ')')); }
console.log(bad ? `${bad} FAILED` : `all ${must.length + mustNot.length} checks passed (${must.length} redirected, ${mustNot.length} untouched)`);
process.exit(bad ? 1 : 0);
