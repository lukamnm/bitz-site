// pages.mjs - writes a real HTML page for every address of the site, in both languages, into a staged build folder.
// Each page is the app's index.html with its own <head> (title, description, canonical, hreflang, Open Graph, Twitter, JSON-LD)
// and a readable text version of its content in <main id="doc"> (for search engines, link previews, screen readers and no-JS).
// The same app boots on every page and opens what the address names. Addresses match the WordPress site they replace:
//   /  /ge/  /portfolio/<slug>/  /ge/portfolio/<slug>/  /blog/yyyy/mm/dd/<slug>/  /ge/yyyy/mm/dd/<ka-slug>/
//   /stories/  /ge/stories/  /shots/  /ge/shots/  /about/  /ge/about/  /contact/  /ge/contact/
// Also: sitemap.xml (with hreflang pairs and images), robots.txt, 404.html and an .htaccess that serves it.
// usage: node tools/pages.mjs <stagedDir>   (run by tools/stage.js after the asset stamps)
import fs from 'node:fs';
import path from 'node:path';
import { ORIGIN, BASE, INDEX } from './site.mjs';

const OUT = path.resolve(process.argv[2] || '');
if (!process.argv[2] || !fs.existsSync(path.join(OUT, 'index.html'))) { console.error('usage: node tools/pages.mjs <stagedDir with index.html>'); process.exit(1); }
const J = f => JSON.parse(fs.readFileSync(path.join(OUT, 'data', f), 'utf8'));
const projects = J('projects.json'), stories = J('stories.json'), overlays = J('profile.json'), site = J('site.json'), shots = J('shots.json');
const taxonomy = fs.existsSync(path.join(OUT, 'data', 'taxonomy.json')) ? J('taxonomy.json') : {};   // English category name -> Georgian name
const KA_MONTHS = ['იანვარი', 'თებერვალი', 'მარტი', 'აპრილი', 'მაისი', 'ივნისი', 'ივლისი', 'აგვისტო', 'სექტემბერი', 'ოქტომბერი', 'ნოემბერი', 'დეკემბერი'];
const catL = (c, L) => (L === 'ka' && taxonomy[c]) || c;
const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const dateL = (d, L) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ''); if (!m) return String(d || '').slice(0, 10); return `${+m[3]} ${(L === 'ka' ? KA_MONTHS : EN_MONTHS)[+m[2] - 1]}, ${m[1]}`; };   // "19 აგვისტო, 2026" on /ge/, "19 August, 2026" on /en/
const TEMPLATE = fs.readFileSync(path.join(OUT, 'index.html'), 'utf8');

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const abs = p => (/^https?:/.test(p) ? p : ORIGIN + BASE + String(p || '').replace(/^\/+/, ''));
const short = t => String(t || '').replace(/\s*\|\s*[^|]*$/, '');                      // "Title | Bitz" -> "Title"
const pick = (o, L) => (o && typeof o === 'object' && !Array.isArray(o) ? (L === 'ka' ? o.ge || o.en : o.en) : o);
const W = { en: { work: 'Featured work', all: 'All projects', blog: 'Blog', shots: 'Shots', profile: 'Profile', contact: 'Contact', client: 'Client', year: 'Year', live: 'View the live project', more: 'More projects', lang: 'ქართული', home: 'Home', posts: 'Latest posts' },
            ka: { work: 'რჩეული ნამუშევრები', all: 'ყველა პროექტი', blog: 'ბლოგი', shots: 'კლიპები', profile: 'პროფილი', contact: 'კონტაქტი', client: 'კლიენტი', year: 'წელი', live: 'პროექტის ნახვა', more: 'სხვა პროექტები', lang: 'English', home: 'მთავარი', posts: 'ბოლო ჩანაწერები' } };
const pre = L => (L === 'ka' ? 'ge/' : '');
const kaOf = { project: p => p.url.ge, post: s => s.url.ge };

// ---------------------------------------------------------------- shared bits
const people = (() => {
  const links = (overlays.profile?.links || []).concat(overlays.contact?.links || []).map(l => l.href?.en).filter(h => /^https?:/.test(h || ''));
  return { '@type': 'Person', '@id': `${ORIGIN}/#luka`, name: 'Luka Gabidzashvili', worksFor: { '@id': `${ORIGIN}/#org` }, jobTitle: 'Full-stack designer', description: 'Full-stack designer with 10+ years of experience in branding, 3D, animation, UI/UX and websites. Runs Bitz, a one-person design studio.', url: abs(''),
    address: { '@type': 'PostalAddress', addressCountry: 'GE' }, sameAs: [...new Set(links)] };
})();
// the Person block in the page's language: /ge/ pages get the Georgian job title and description (T-0273)
const person = L => (L === 'ka' ? { ...people, jobTitle: 'full-stack დიზაინერი', description: 'ლუკა გაბიძაშვილი full-stack დიზაინერია. 10+ წელია აკეთებს ბრენდინგს, 3D-ს, ანიმაციას, UI/UX-ს და საიტებს. Bitz მისი ერთკაციანი დიზაინ სტუდიაა.' } : people);
const cover = p => (p.home?.img || p.cover || 'assets/img/logo.svg');
// gallery items are image paths (strings) or video objects { video, poster, sound }; for image lists a video stands in by its poster, never as the object itself
const galleryImg = g => (typeof g === 'string' ? g : g && typeof g === 'object' ? (g.poster || g.image || null) : null);
const projectImages = p => [p.cover, ...(p.gallery || []).map(galleryImg)].filter(Boolean);
// the Organization block in the page's language (T-0318): description in step with the Person's, same three profiles
const org = L => ({ '@type': 'Organization', '@id': `${ORIGIN}/#org`, name: 'Bitz', alternateName: 'bitz', url: abs(''), logo: abs('assets/img/logo.svg'),
  description: L === 'ka' ? 'Bitz ლუკა გაბიძაშვილის ერთკაციანი დიზაინ სტუდიაა: ბრენდინგი, 3D, ანიმაცია, UI/UX და საიტები.' : 'Bitz is a one-person design studio run by Luka Gabidzashvili: branding, 3D, animation, UI/UX and websites.',
  founder: { '@id': people['@id'] }, sameAs: people.sameAs });
// 1200x630 share variant of a project cover, when assets/og/<name>.jpg exists (made with tools/image.js cover); else the cover itself
const ogVariant = img => { const n = path.basename(String(img || '').split(/[?#]/)[0]).replace(/\.[a-z0-9]+$/i, ''); const r = `assets/og/${n}.jpg`; return n && fs.existsSync(path.join(OUT, r)) ? r : img; };

// share image of a site page (home, blog, about, contact): the page's own "og" for the language, else the English one, else the file-wide default, else null (the caller keeps today's cover)
const ogOf = (key, L) => {
  const e = site.pages[key], v = (L === 'ka' && e.ge?.og) || e.en?.og || site.og;
  return typeof v === 'string' && v.trim() ? v.trim().replace(/^\/+/, '') : null;
};
// pixel size of a local png / jpg / webp, read from the file header (no dependency); null for anything else or when unreadable
function imageSize(rel) {
  try {
    const f = path.join(OUT, String(rel || '').split(/[?#]/)[0].replace(/^\/+/, ''));
    if (!/\.(png|jpe?g|webp)$/i.test(f) || !fs.existsSync(f)) return null;
    const fd = fs.openSync(f, 'r'); let b;
    try { b = Buffer.alloc(65536); b = b.subarray(0, fs.readSync(fd, b, 0, b.length, 0)); } finally { fs.closeSync(fd); }
    if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
    if (b.length > 30 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
      const k = b.toString('latin1', 12, 16);
      if (k === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
      if (k === 'VP8L') { const v = b.readUInt32LE(21); return { w: (v & 0x3fff) + 1, h: ((v >> 14) & 0x3fff) + 1 }; }
      if (k === 'VP8X') return { w: b.readUIntLE(24, 3) + 1, h: b.readUIntLE(27, 3) + 1 };
      return null;
    }
    if (b[0] === 0xff && b[1] === 0xd8) {
      for (let i = 2; i + 9 < b.length;) {
        if (b[i] !== 0xff) { i++; continue; }
        const m = b[i + 1];
        if (m === 0xff) { i++; continue; }
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
        i += 2 + b.readUInt16BE(i + 2);
      }
    }
  } catch {}
  return null;
}

function head(pg) {
  const sz = /^https?:/.test(pg.image || '') ? null : imageSize(pg.image);
  const alt = pg.alt, can = abs(pg.path);
  const L = pg.lang, ogl = L === 'ka' ? 'ka_GE' : 'en_US';
  return [
    `<title>${esc(pg.title)}</title>`,
    `<meta name="description" content="${esc(pg.description)}">`,
    INDEX ? '' : '<meta name="robots" content="noindex, nofollow">',
    `<link rel="canonical" href="${esc(can)}">`,
    alt.en != null ? `<link rel="alternate" hreflang="en" href="${esc(abs(alt.en))}">` : '',
    alt.ka != null ? `<link rel="alternate" hreflang="ka" href="${esc(abs(alt.ka))}">` : '',
    alt.en != null ? `<link rel="alternate" hreflang="x-default" href="${esc(abs(alt.en))}">` : '',
    `<meta property="og:type" content="${pg.type}">`, `<meta property="og:site_name" content="Bitz">`,
    `<meta property="og:title" content="${esc(pg.title)}">`, `<meta property="og:description" content="${esc(pg.description)}">`,
    `<meta property="og:url" content="${esc(can)}">`, `<meta property="og:image" content="${esc(abs(pg.image))}">`,
    `<meta property="og:image:alt" content="${esc(pg.title)}">`,
    sz ? `<meta property="og:image:width" content="${sz.w}">` : '', sz ? `<meta property="og:image:height" content="${sz.h}">` : '',
    `<meta property="og:locale" content="${ogl}">`, alt[L === 'ka' ? 'en' : 'ka'] != null ? `<meta property="og:locale:alternate" content="${L === 'ka' ? 'en_US' : 'ka_GE'}">` : '',
    pg.published ? `<meta property="article:published_time" content="${esc(pg.published)}">` : '',
    `<meta name="twitter:card" content="summary_large_image">`, `<meta name="twitter:title" content="${esc(pg.title)}">`,
    `<meta name="twitter:description" content="${esc(pg.description)}">`, `<meta name="twitter:image" content="${esc(abs(pg.image))}">`,
    `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': pg.ld }).replace(/</g, '\\u003c')}</script>`,
  ].filter(Boolean).join('\n');
}
// the readable version: plain semantic HTML, no images (they would download in the background; images reach Google via the sitemap and JSON-LD)
const a = (href, text) => `<a href="${esc(href || './')}" tabindex="-1">${esc(text)}</a>`;   // "" would mean "this page" under <base>: the home is "./"
// footer links to the two policies (T-0445), in the readable version of every page; /ge/ links to the Georgian twin once content/legal has it, else to the English page
const LEGAL_KEYS = [['privacy-policy', 'Privacy Policy', 'კონფიდენციალურობის პოლიტიკა'], ['cookie-policy', 'Cookie Policy', 'ქუქი-ფაილების პოლიტიკა']];
const legalLinks = L => {
  const items = LEGAL_KEYS.map(([k, en, ka]) => { const has = L === 'ka' && legalHasKa(k); return `<li${L === 'ka' && !has ? ' lang="en"' : ''}>${a((has ? 'ge/' : '') + k + '/', has ? ka : en)}</li>`; });
  return `<footer><ul>${items.join('')}</ul></footer>`;
};
function siteNav(L, pg) {
  const w = W[L], other = pg.alt[L === 'ka' ? 'en' : 'ka'];
  return `<nav aria-label="bitz"><ul><li>${a(pre(L), w.home)}</li><li>${a(pre(L) + 'stories/', w.blog)}</li><li>${a(pre(L) + 'shots/', w.shots)}</li><li>${a(pre(L) + 'about/', w.profile)}</li><li>${a(pre(L) + 'contact/', w.contact)}</li>`
    + (other != null ? `<li lang="${L === 'ka' ? 'en' : 'ka'}">${a(other, w.lang)}</li>` : '') + '</ul></nav>'
    + legalLinks(L);
}
// a section's text is one string (projects) or a list of paragraphs (blog posts; "• " marks a list item)
const paras = list => (list || []).map(s => (s.h ? `<h2>${esc(s.h)}</h2>` : '')
  + (Array.isArray(s.t) ? s.t : String(s.t || '').split(/\n+/)).filter(Boolean).map(t => `<p>${s.rich ? t : esc(t)}</p>`).join('')).join('');   // rich: build.mjs already escaped it and set the links
const creditsOf = (p, L) => (p.credits || []).length ? `<ul>${p.credits.map(c => `<li>${esc((L === 'ka' && c.role.ge) || c.role.en)}: ${c.link ? a(c.link, c.name) : esc(c.name)}</li>`).join('')}</ul>` : '';
const P = (p, L) => { const g = L === 'ka' ? p.i18n?.ge : null; return { title: g?.title || p.title, blurb: g?.blurb || p.blurb, sections: g?.sections?.length ? g.sections : p.sections, seo: (L === 'ka' ? g?.seo : null) || p.seo || {} }; };
const Sx = (s, L) => { const k = L === 'ka' && s.hasGe ? 'ge' : 'en'; return { title: s.title[k], excerpt: s.excerpt[k], sections: s.sections[k] || s.sections.en, seo: s.seo?.[k] || s.seo?.en || {} }; };
const sitePage = (key, L) => (L === 'ka' ? site.pages[key].ge : null) || site.pages[key].en;

// ---------------------------------------------------------------- the pages
const pages = [];
const featured = projects.filter(p => p.featured);
for (const L of ['en', 'ka']) {
  const w = W[L], sp = sitePage('home', L);
  // home
  pages.push({ path: pre(L), lang: L, alt: { en: '', ka: 'ge/' }, type: 'website', title: sp.title, description: sp.description, image: ogOf('home', L) || cover(featured[0] || projects[0]),
    images: [ogOf('home', L), ...featured.map(cover)].filter(Boolean),
    ld: [person(L), org(L), { '@type': 'WebSite', '@id': `${ORIGIN}/#site`, url: abs(pre(L)), name: 'Bitz', inLanguage: L, publisher: { '@id': people['@id'] } }],
    doc: `<h1>${esc(short(sp.title))}</h1><p>${esc(pick(overlays.profile?.lead, L))}</p>`
      + `<section><h2>${w.work}</h2><ul>${featured.map(p => `<li>${a(p.url[L === 'ka' ? 'ge' : 'en'] || p.url.en, P(p, L).title)} - ${esc(P(p, L).blurb)}</li>`).join('')}</ul></section>`
      + `<section><h2>${w.all}</h2><ul>${projects.filter(p => !p.featured).map(p => `<li>${a(p.url[L === 'ka' ? 'ge' : 'en'] || p.url.en, P(p, L).title)}</li>`).join('')}</ul></section>`
      + `<section><h2>${w.posts}</h2><ul>${stories.filter(s => L === 'en' || s.url.ge).map(s => `<li>${a(L === 'ka' ? s.url.ge : s.url.en, Sx(s, L).title)}</li>`).join('')}</ul></section>` });
  // blog list
  const bp = sitePage('blog', L), list = stories.filter(s => L === 'en' || s.url.ge);
  pages.push({ path: pre(L) + 'stories/', lang: L, alt: { en: 'stories/', ka: 'ge/stories/' }, type: 'website', title: bp.title, description: bp.description, image: ogOf('blog', L) || (list[0] ? list[0].cover : cover(projects[0])),
    images: [ogOf('blog', L), ...list.map(s => s.cover)].filter(Boolean),
    ld: [person(L), { '@type': 'Blog', url: abs(pre(L) + 'stories/'), name: short(bp.title), inLanguage: L, author: { '@id': people['@id'] },
      blogPost: list.map(s => ({ '@type': 'BlogPosting', headline: Sx(s, L).title, url: abs(L === 'ka' ? s.url.ge : s.url.en), datePublished: s.date })) }],
    doc: `<h1>${esc(short(bp.title))}</h1><p>${esc(bp.description)}</p><ul>${list.map(s => `<li><article><h2>${a(L === 'ka' ? s.url.ge : s.url.en, Sx(s, L).title)}</h2><time datetime="${esc(s.date)}">${esc(dateL(s.date, L))}</time><p>${esc(Sx(s, L).excerpt)}</p></article></li>`).join('')}</ul>` });
  // shots list: every clip by group (the clips themselves play in the app)
  if (site.pages.shots && shots.groups?.length) {
    const hp = sitePage('shots', L), G = shots.groups, gl = (g, k) => pick(g[k], L) || g[k].en;
    pages.push({ path: pre(L) + 'shots/', lang: L, alt: { en: 'shots/', ka: 'ge/shots/' }, type: 'website', title: hp.title, description: hp.description, image: ogOf('shots', L) || G[0].bubble?.img || cover(featured[0] || projects[0]),
      images: [ogOf('shots', L), ...G.flatMap(g => g.items.map(it => it.tile?.img))].filter(Boolean),
      ld: [person(L), { '@type': 'CollectionPage', url: abs(pre(L) + 'shots/'), name: short(hp.title), inLanguage: L, about: { '@id': people['@id'] },
        hasPart: G.flatMap(g => g.items.map(it => ({ '@type': 'VideoObject', name: pick(it.title, L) || it.title.en || gl(g, 'title'), thumbnailUrl: it.tile?.img ? abs(it.tile.img) : undefined, contentUrl: abs(it.video.mp4 || it.video.webm), genre: gl(g, 'label') }))) }],
      doc: `<h1>${esc(short(hp.title))}</h1><p>${esc(hp.description)}</p>` + G.map(g => `<section><h2>${esc(gl(g, 'title'))}</h2><ul>${g.items.map(it => `<li>${esc(pick(it.title, L) || it.title.en || gl(g, 'title'))}</li>`).join('')}</ul></section>`).join('') });
  }
  // profile + contact
  for (const [key, ov] of [['about', 'profile'], ['contact', 'contact']]) {
    const o = overlays[ov], t = sitePage(key, L);
    if (!o) continue;
    pages.push({ path: pre(L) + key + '/', lang: L, alt: { en: key + '/', ka: 'ge/' + key + '/' }, type: key === 'about' ? 'profile' : 'website', title: t.title, description: t.description, image: ogOf(key, L) || cover(featured[0] || projects[0]),
      images: ogOf(key, L) ? [ogOf(key, L)] : undefined,
      ld: [person(L), { '@type': key === 'about' ? 'AboutPage' : 'ContactPage', url: abs(pre(L) + key + '/'), name: short(t.title), inLanguage: L, about: { '@id': people['@id'] } }],
      doc: `<h1>${esc(short(t.title))}</h1><p>${esc(pick(o.lead, L))}</p>${pick(o.meta, L) ? `<p>${esc(pick(o.meta, L))}</p>` : ''}${o.links.filter(l => /\.pdf(\?|#|$)/i.test(pick(l.href, L) || '')).slice(0, 1).map(l => `<p class="cv">${a(pick(l.href, L), pick(l.label, L))}</p>`).join('')}<ul>${o.links.filter(l => !/\.pdf(\?|#|$)/i.test(pick(l.href, L) || '')).map(l => `<li>${a(pick(l.href, L), pick(l.label, L))}</li>`).join('')}</ul>` });
  }
  // projects
  for (const p of projects) {
    const u = L === 'ka' ? p.url.ge : p.url.en; if (!u) continue;
    const t = P(p, L), title = t.seo.title || `${t.title} | bitz`, desc = t.seo.description || t.blurb;
    const client = (L === 'ka' && p.i18n?.ge?.client) || p.client;   // the Georgian name of the client when ka.client is set (T-0248)
    const meta = [client && `<li>${w.client}: ${esc(client)}</li>`, p.year && `<li>${w.year}: ${esc(p.year)}</li>`, p.cats?.length && `<li>${esc(p.cats.map(c => catL(c, L)).join(', '))}</li>`].filter(Boolean).join('');
    pages.push({ path: u, lang: L, alt: { en: p.url.en, ka: p.url.ge }, type: 'article', title, description: desc, image: ogVariant(cover(p)), images: projectImages(p),
      ld: [person(L), { '@type': 'CreativeWork', '@id': abs(u) + '#work', url: abs(u), name: t.title, headline: t.title, description: desc, inLanguage: L,
        image: projectImages(p).slice(0, 12).map(abs), dateCreated: p.year || undefined, datePublished: p.year || undefined, keywords: (p.cats || []).map(c => catL(c, L)).join(', ') || undefined,
        creator: { '@id': people['@id'] }, ...(p.client ? { sourceOrganization: { '@type': 'Organization', name: p.client } } : {}), ...(p.link ? { sameAs: p.link } : {}) },
        { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: w.home, item: abs(pre(L)) }, { '@type': 'ListItem', position: 2, name: t.title, item: abs(u) }] }],
      doc: `<article><h1>${esc(t.title)}</h1><p>${esc(t.blurb)}</p>${meta ? `<ul>${meta}</ul>` : ''}${paras(t.sections)}${creditsOf(p, L)}${p.link ? `<p>${a(p.link, w.live)}</p>` : ''}</article>`
        + `<nav aria-label="${w.more}"><h2>${w.more}</h2><ul>${projects.filter(x => x !== p && (L === 'en' || x.url.ge)).map(x => `<li>${a(L === 'ka' ? x.url.ge : x.url.en, P(x, L).title)}</li>`).join('')}</ul></nav>` });
  }
  // blog posts
  for (const s of stories) {
    const u = L === 'ka' ? s.url.ge : s.url.en; if (!u) continue;
    const t = Sx(s, L), title = t.seo.title || `${t.title} | bitz`, desc = t.seo.description || t.excerpt;
    pages.push({ path: u, lang: L, alt: { en: s.url.en, ka: s.url.ge }, type: 'article', title, description: desc, image: (t.seo.image && !/^https?:/.test(t.seo.image) ? t.seo.image : null) || s.cover || cover(projects[0]), published: s.date, images: [s.cover].filter(Boolean),
      ld: [person(L), { '@type': 'BlogPosting', '@id': abs(u) + '#post', url: abs(u), mainEntityOfPage: abs(u), headline: title.replace(/ \| (Bitz|bitz)$/, ''), description: desc, inLanguage: L,
        image: s.cover ? [abs(s.cover)] : undefined, datePublished: s.date, dateModified: s.modified || undefined, author: { '@id': people['@id'] }, publisher: { '@id': people['@id'] }, keywords: (s.categories || []).map(c => catL(c, L)).join(', ') || undefined },
        { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: w.blog, item: abs(pre(L) + 'stories/') }, { '@type': 'ListItem', position: 2, name: t.title, item: abs(u) }] }],
      doc: `<article><h1>${esc(t.title)}</h1><time datetime="${esc(s.date)}">${esc(dateL(s.date, L))}</time><p>${esc(t.excerpt)}</p>${paras(t.sections)}</article><p>${a(pre(L) + 'stories/', w.blog)}</p>` });
  }
}
// the Georgian home / list / profile pages always exist; a page whose Georgian twin is missing (a post without a translation) has alt.ka = null

// ---------------------------------------------------------------- legal pages (T-0445)
// content/legal/*.json: the text of /privacy-policy/, /cookie-policy/ and the three /derci-labs/ pages, carried over from WordPress as it was.
// Plain static pages (own stylesheet legal.css, no app, no analytics). "ka" is null until the Georgian Editor writes it; a page with a ka block also gets /ge/<path>/.
// The addresses stay the same as on WordPress, so a TikTok app registration pointing at /derci-labs/... keeps working.
const LEGAL_DIR = new URL('../content/legal/', import.meta.url);
const legal = fs.existsSync(LEGAL_DIR) ? fs.readdirSync(LEGAL_DIR).filter(f => f.endsWith('.json')).sort().map(f => JSON.parse(fs.readFileSync(new URL(f, LEGAL_DIR), 'utf8'))) : [];
const LEGAL_UI = { en: { home: 'Home', privacy: 'Privacy Policy', cookie: 'Cookie Policy', contact: 'Contact', derci: 'Derci Labs', dprivacy: 'Privacy', terms: 'Terms', back: 'Back to bitz.ge' },
  ka: { home: 'მთავარი', privacy: 'კონფიდენციალურობის პოლიტიკა', cookie: 'ქუქი-ფაილების პოლიტიკა', contact: 'კონტაქტი', derci: 'Derci Labs', dprivacy: 'კონფიდენციალურობა', terms: 'პირობები', back: 'bitz.ge-ზე დაბრუნება' } };
const legalHasKa = key => legal.some(e => e.path === key && e.ka);
const MAIL = 'chat@bitz.ge';
const inline = s => esc(s).replace(/\{email\}/g, `<a href="mailto:${MAIL}">${MAIL}</a>`)
  .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/^_(.+)_$/, '<em>$1</em>')
  .replace(/\[([^\]]+)\]\((\/[^)\s]*)\)/g, (m, t, u) => `<a href="${u.replace(/^\//, '')}">${t}</a>`);   // site links are relative to <base>
const legalBody = blocks => blocks.map(b => b.h ? `<h2>${inline(b.h)}</h2>` : b.ol ? `<ol>${b.ol.map(i => `<li>${inline(i)}</li>`).join('')}</ol>` : `<p>${inline(b.p)}</p>`).join('\n');
function legalPage(e, L) {
  const t = e[L], u = LEGAL_UI[L], p = (L === 'ka' ? 'ge/' : '') + e.path + '/', can = abs(p), isDerci = e.path.startsWith('derci-labs');
  const links = isDerci
    ? [['derci-labs/', u.derci], ['derci-labs/privacy/', u.dprivacy], ['derci-labs/terms/', u.terms], ['', u.back]]
    : [[pre(L), u.home], [pre(L) + 'privacy-policy/', u.privacy], [pre(L) + 'cookie-policy/', u.cookie], [pre(L) + 'contact/', u.contact]];
  const alt = e.ka ? `<link rel="alternate" hreflang="en" href="${esc(abs(e.path + '/'))}">\n<link rel="alternate" hreflang="ka" href="${esc(abs('ge/' + e.path + '/'))}">\n<link rel="alternate" hreflang="x-default" href="${esc(abs(e.path + '/'))}">` : '';
  return `<!doctype html>
<html lang="${L}">
<head>
<meta charset="utf-8">
<base href="${BASE}">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(t.title)} | Bitz</title>
<meta name="description" content="${esc(t.description)}">
${e.noindex || !INDEX ? '<meta name="robots" content="noindex, nofollow">' : ''}
<link rel="canonical" href="${esc(can)}">
${alt}
<link rel="icon" href="favicon.ico" sizes="32x32">
<link rel="icon" href="assets/icons/favicon.svg" type="image/svg+xml">
<meta name="theme-color" content="#000000">
<link rel="stylesheet" href="legal.css">
</head>
<body>
<header class="lh"><a href="${pre(L) || './'}" class="lg" aria-label="Bitz"><img src="assets/img/logo.svg" alt="Bitz" width="72"></a></header>
<main class="lm">
<h1>${esc(t.title)}</h1>
${legalBody(t.blocks)}
</main>
<footer class="lf"><nav aria-label="Footer">${links.map(([h, l]) => `<a href="${h || './'}">${esc(l)}</a>`).join('')}</nav></footer>
</body>
</html>
`;
}
const legalOut = [];
for (const e of legal) for (const L of ['en', 'ka']) {
  if (!e[L]) continue;
  const d = path.join(OUT, (L === 'ka' ? 'ge/' : '') + e.path); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'index.html'), legalPage(e, L)); legalOut.push((L === 'ka' ? 'ge/' : '') + e.path + '/');
}

// ---------------------------------------------------------------- write
function render(pg) {
  const L = pg.lang;
  let h = TEMPLATE
    .replace(/<html lang="[^"]*">/, `<html lang="${L}">`)
    .replace(/<base href="[^"]*">/, `<base href="${BASE}">`)
    .replace(/<!--seo-->[\s\S]*?<!--\/seo-->/, `<!--seo-->\n${head(pg)}\n<!--/seo-->`)
    .replace(/<!--doc-->[\s\S]*?<!--\/doc-->/, `<!--doc-->${siteNav(L, pg)}${pg.doc}<!--/doc-->`)
    .replace(/(id="home"[^>]*href=")[^"]*"|(href=")[^"]*("[^>]*id="home")/, (m, a1, b1, b2) => (a1 ? `${a1}${pre(L) || './'}"` : `${b1}${pre(L) || './'}${b2}`))
    .replace(/href="[^"]*"(\s+data-ui="profile")/, `href="${pre(L)}about/"$1`)
    .replace(/href="[^"]*"(\s+data-ui="contact")/, `href="${pre(L)}contact/"$1`);
  return h;
}
let n = 0;
const seen = new Set();
for (const pg of pages) {
  if (seen.has(pg.path)) throw new Error(`two pages want the address /${pg.path}`);
  seen.add(pg.path);
  const dir = path.join(OUT, pg.path); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), render(pg)); n++;
}
// not found: the home page's app with a "not found" text; Apache serves it with a 404 status (see .htaccess)
const nf = { ...pages[0], path: '404.html', title: 'Page not found | bitz', description: 'This page does not exist. The work, the blog and the profile are one click away.',
  doc: `<h1>Page not found</h1><p>This address does not exist on bitz.ge.</p>` };
fs.writeFileSync(path.join(OUT, '404.html'), render(nf).replace(/<link rel="canonical"[^>]*>\n?/, '').replace(/<link rel="alternate"[^>]*>\n?/g, '').replace(/<meta name="robots"[^>]*>\n?/, '').replace('<!--seo-->', '<!--seo-->\n<meta name="robots" content="noindex">'));
// Georgian twin under /ge/ (strings from T-0337, two-pass Georgian)
const nfKa = { ...pages.find(p => p.path === pre('ka')), path: 'ge/404.html', title: 'გვერდი ვერ მოიძებნა | Bitz', description: 'ასეთი გვერდი არ არსებობს. ნამუშევრები, ბლოგი და პროფილი ერთ კლიკზეა.',
  doc: `<h1>გვერდი ვერ მოიძებნა</h1><p>ეს მისამართი bitz.ge-ზე არ არსებობს.</p>` };
fs.writeFileSync(path.join(OUT, 'ge', '404.html'), render(nfKa).replace(/<link rel="canonical"[^>]*>\n?/, '').replace(/<link rel="alternate"[^>]*>\n?/g, '').replace(/<meta name="robots"[^>]*>\n?/, '').replace('<!--seo-->', '<!--seo-->\n<meta name="robots" content="noindex">'));
// .htaccess: on the preview (a sub-folder) a small file of its own; at the root (live) our directives are ADDED to the WordPress one
// kept in tools/root-htaccess.txt (copied from the server), so WordPress keeps serving every address that is not a real folder of ours
// (/derci-labs/, /privacy-policy/, /cookie-policy/, its admin, the /ge/ multisite paths): its rules pass real files and folders through
const ours = [
  '# generated by tools/pages.mjs - the static bitz site',
  '# no rewriting of our own: every address is a real folder with an index.html',
  'DirectoryIndex index.html index.php',
  `ErrorDocument 404 ${BASE}404.html`,
  `<If "%{REQUEST_URI} =~ m#^${BASE}ge/#">`,
  `  ErrorDocument 404 ${BASE}ge/404.html`,
  '</If>',
  '<IfModule mod_headers.c>',
  '  <FilesMatch "\\.html$">',
  '    Header set Cache-Control "no-cache"',
  '  </FilesMatch>',
  '</IfModule>',
];
const rootRules = BASE === '/' ? fs.readFileSync(new URL('./root-htaccess.txt', import.meta.url), 'utf8').trim() : null;
// deleted projects (T-0003): WordPress still answers these addresses, so send them to the portfolio home (there is no /portfolio/ list page).
// Placed before the WordPress block so they win; only on the live root.
// outreach links (Luka, 2026-12-19): mails and LinkedIn messages point at bitz.ge/go/<company> (LinkedIn, visible in the text) and
// bitz.ge/go/<company>-mail (behind the Bitz.ge link in a mail). Both land on the home page with utm tags; the page's beacon (index.html)
// tells the office that the company opened the site. 302 so nothing caches it. Only on the live root; the pattern is generic, no deploy per company.
// Named short links (tools/links.json, managed with bitz-agents/tools/link.js): bitz.ge/go/<name> -> its target with utm tags.
// Post links: bitz.ge/go/<platform>/<campaign> -> home with utm_source=<platform>, utm_medium=post. Both before the outreach rules.
const LINKS = JSON.parse(fs.readFileSync(new URL('./links.json', import.meta.url), 'utf8'));
const PLATFORMS = { ig: 'instagram', x: 'x', li: 'linkedin', fb: 'facebook', tg: 'telegram', yt: 'youtube', be: 'behance' };
const utm = (o, extra) => Object.entries(Object.assign({ utm_source: o.source, utm_medium: o.medium, utm_campaign: o.campaign, utm_content: o.content }, extra || {})).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
const target = (to, q) => `https://bitz.ge${to.startsWith('/') ? to : '/' + to}${to.includes('?') ? '&' : '?'}${q}`;
const namedRules = Object.entries(LINKS).filter(([k, v]) => /^[a-z0-9-]+$/.test(k) && v && v.source).map(([k, v]) => `RewriteRule ^go/${k}/?$ ${target(v.to || '/', utm(v))} [R=302,L,NE]`);
const platformRules = Object.entries(PLATFORMS).map(([k, src]) => `RewriteRule ^go/${k}/([a-z0-9-]+)/?$ https://bitz.ge/?utm_source=${src}&utm_medium=post&utm_campaign=$1 [R=302,L,NE]`);
const goRules = BASE === '/' ? [
  '# tracked links (studio/analytics/utm-standard.md): named short links (tools/links.json), post links /go/<platform>/<campaign>,',
  '# outreach links /go/<company> (LinkedIn) and /go/<company>-mail (mail). All land with utm tags; the page beacon reports outreach visits.',
  '<IfModule mod_rewrite.c>',
  'RewriteEngine On',
  ...namedRules,
  ...platformRules,
  'RewriteRule ^go/([a-z0-9]+)-mail/?$ https://bitz.ge/?utm_source=email&utm_medium=outreach&utm_campaign=$1 [R=302,L,NE]',
  'RewriteRule ^go/([a-z0-9]+)/?$ https://bitz.ge/?utm_source=linkedin&utm_medium=outreach&utm_campaign=$1 [R=302,L,NE]',
  '</IfModule>',
  '',
] : [];
const gone = ['cerebro', 'lisi-drive', 'motorola-transistor-concept'];
const goneRules = BASE === '/' ? [
  '# deleted projects: 301 to the portfolio home (T-0003)',
  `RedirectMatch 301 ^/portfolio/(${gone.join('|')})/?$ https://bitz.ge/`,
  `RedirectMatch 301 ^/ge/portfolio/(${gone.join('|')})/?$ https://bitz.ge/ge/`,
  '',
] : [];
// old WordPress archives and files that still answer 200 and are indexed (T-0335, T-0381): 301 to the nearest live page.
// Anchored so /blog/yyyy/mm/dd/<slug>/ posts, /stories/, real /portfolio/<slug>/ and the WordPress leftovers are untouched.
const archiveRules = BASE === '/' ? [
  '# old WordPress archives and resume files: 301 (T-0335, T-0381)',
  'RedirectMatch 301 ^/blog/(category|tag)/ https://bitz.ge/stories/',
  'RedirectMatch 301 ^/blog/portfolio_category/ https://bitz.ge/',
  'RedirectMatch 301 ^/ge/portfolio_category/ https://bitz.ge/ge/',
  'RedirectMatch 301 ^/bitz-resume-en\\.pdf$ https://bitz.ge/assets/docs/resume-en-2026.pdf',
  'RedirectMatch 301 ^/bitz-resume-ge\\.pdf$ https://bitz.ge/assets/docs/resume-ge-2026.pdf',
  'RedirectMatch 301 ^/wp-content/uploads/2023/10/resume-ge-2026\\.pdf$ https://bitz.ge/assets/docs/resume-ge-2026.pdf',
  'RedirectMatch 301 ^/portfolio/kredo-banki/?$ https://bitz.ge/',
  '',
] : [];
// unknown addresses (T-0441): WordPress's last rule (RewriteRule . index.php) answered every miss with the old Colega 404. Before the WordPress block,
// anything that is not a real file or folder and not a WordPress leftover answers 404 itself, so the ErrorDocument lines below serve our static pages.
// WordPress keeps: /derci-labs/ (+ privacy, terms), /privacy-policy/, /cookie-policy/, its admin, login, json, content, includes, cron, xmlrpc, feeds, ms-files and any .php, also under /ge/.
const notFoundRules = BASE === '/' ? [
  '# unknown addresses: static 404 pages, not the WordPress theme (T-0441)',
  '<IfModule mod_rewrite.c>',
  'RewriteEngine On',
  'RewriteCond %{REQUEST_FILENAME} !-f',
  'RewriteCond %{REQUEST_FILENAME} !-d',
  'RewriteCond %{REQUEST_URI} !^/(ge/)?(derci-labs|privacy-policy|cookie-policy|wp-admin|wp-login\\.php|wp-json|wp-content|wp-includes|wp-cron\\.php|xmlrpc\\.php|feed|comments|files)(/|$)',
  'RewriteCond %{REQUEST_URI} !^/(ge/)?\\.well-known/',
  'RewriteCond %{REQUEST_URI} !\\.php$',
  'RewriteRule ^ - [R=404,L]',
  '</IfModule>',
  '',
] : [];
fs.writeFileSync(path.join(OUT, '.htaccess'), (rootRules ? [...goRules, ...goneRules, ...archiveRules, ...notFoundRules, rootRules, '', ...ours] : ['RewriteEngine On', ...ours]).join('\n') + '\n');
// sitemap with language pairs and images
const urlEntry = pg => {
  const alts = ['en', 'ka'].filter(k => pg.alt[k] != null).map(k => `    <xhtml:link rel="alternate" hreflang="${k}" href="${esc(abs(pg.alt[k]))}"/>`);
  const imgs = [...new Set(pg.images || [])].slice(0, 20).map(i => `    <image:image><image:loc>${esc(abs(i))}</image:loc></image:image>`);
  return ['  <url>', `    <loc>${esc(abs(pg.path))}</loc>`, ...(pg.published ? [`    <lastmod>${esc(pg.published.slice(0, 10))}</lastmod>`] : []), ...alts, ...imgs, '  </url>'].join('\n');
};
fs.writeFileSync(path.join(OUT, 'sitemap.xml'), ['<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
  ...pages.map(urlEntry), '</urlset>', ''].join('\n'));
fs.writeFileSync(path.join(OUT, 'robots.txt'), INDEX ? `User-agent: *\nAllow: /\nDisallow: ${BASE}admin/\n\nSitemap: ${abs('sitemap.xml')}\n` : 'User-agent: *\nDisallow: /\n');
console.log(`legal pages: ${legalOut.join(' ')}`);
console.log(`pages: ${n} addresses (${pages.filter(p => p.lang === 'en').length} English, ${pages.filter(p => p.lang === 'ka').length} Georgian) + 404, sitemap.xml, robots.txt, .htaccess; base ${BASE}${INDEX ? '' : ' (noindex preview)'}`);
