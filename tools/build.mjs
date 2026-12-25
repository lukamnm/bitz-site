// build.mjs - turns the content files (edited in the admin at /admin, or by hand) into the data files the site reads:
//   content/projects/<slug>/project.json -> data/projects.json  (ordered by "order"; Georgian under i18n.ge)
//   content/blog/<slug>/post.json        -> data/stories.json   (newest first; Markdown body -> panel sections)
//   content/shots/*.json                 -> data/shots.json     (groups ordered by "order")
//   content/pages/profile.json, contact.json -> data/profile.json
// The content files keep the two locales as top-level keys: "en" (default) and "ka" (Georgian); the app calls Georgian "ge".
// The transforms live in admin/content.js, shared with the admin's preview, so a draft previews exactly as it will build.
// usage: node tools/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { bubbleFor, firstClip, tileFor, allClips, momentsFor } from './bubbles.mjs';
import { project, story, shotGroup, overlay, seo } from '../admin/content.js';

const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
// every media address gets a version stamp (?v=<hash of the file>): the host's CDN caches a file by its address for hours, so a file
// replaced under the same name (a new cover uploaded with the old name) would otherwise keep showing the old one (Luka, 2026-11-17)
const stamps = new Map();
const stamp = v => {
  if (typeof v !== 'string' || !/^assets\/[^?#]+$/.test(v) || !fs.existsSync(v)) return v;
  if (!stamps.has(v)) stamps.set(v, createHash('sha1').update(fs.readFileSync(v)).digest('hex').slice(0, 8));
  return v + '?v=' + stamps.get(v);
};
const stamped = v => (Array.isArray(v) ? v.map(stamped) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, stamped(x)])) : stamp(v));
const write = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(stamped(v), null, 1) + '\n'); };

// ---------------------------------------------------------------- projects
const projects = [];
for (const slug of fs.existsSync('content/projects') ? fs.readdirSync('content/projects') : []) {
  const f = `content/projects/${slug}/project.json`; if (!fs.existsSync(f)) continue;
  const { en = {}, ka = {} } = read(f);
  projects.push(project(slug, en, ka));
}
projects.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
write('data/projects.json', projects.map(({ order, ...p }) => p));

// ---------------------------------------------------------------- blog
const stories = [];
for (const slug of fs.existsSync('content/blog') ? fs.readdirSync('content/blog') : []) {
  const f = `content/blog/${slug}/post.json`; if (!fs.existsSync(f)) continue;
  const { en = {}, ka } = read(f);
  stories.push(story(slug, en, ka));
}
stories.sort((a, b) => String(b.date).localeCompare(String(a.date)));
write('data/stories.json', stories);

// ---------------------------------------------------------------- shots
const groups = [];
for (const file of fs.existsSync('content/shots') ? fs.readdirSync('content/shots').filter(f => f.endsWith('.json')) : []) {
  const { en = {}, ka = {} } = read(`content/shots/${file}`);
  // bubble: the still + hover loop made from the first clip by tools/bubbles.mjs, when both files exist
  const b = bubbleFor(firstClip(en)), made = b && fs.existsSync(b.img) && fs.existsSync(b.loop) ? b : null;
  const g = shotGroup(en, ka, made);
  if (!g) continue;
  // list tiles (tools/bubbles.mjs): a 4:5 still and a silent loop per clip, when made
  const clips = allClips(en);
  g.items.forEach((it, k) => {
    const t = tileFor(clips[k]); if (t && fs.existsSync(t.img)) it.tile = { img: t.img, ...(fs.existsSync(t.loop) ? { loop: t.loop } : {}) };
    const ms = momentsFor(clips[k]), tf = ms && t ? t.img.replace(/-t\.webp$/, '-m.json') : null;    // the globe's moments and the second each was taken at
    if (ms && tf && fs.existsSync(tf)) { const at = JSON.parse(fs.readFileSync(tf, 'utf8')); it.moments = ms.filter(m => fs.existsSync(m.img)).map(m => ({ img: m.img, at: at[m.k] })); }
  });
  groups.push(g);
}
groups.sort((a, b) => a.order - b.order);
write('data/shots.json', { groups: groups.map(({ order, ...g }) => g) });

// ---------------------------------------------------------------- profile + contact
const page = key => { const f = `content/pages/${key}.json`; if (!fs.existsSync(f)) return null; const { en = {}, ka = {} } = read(f); return overlay(en, ka); };
write('data/profile.json', { profile: page('profile'), contact: page('contact') });

// ---------------------------------------------------------------- search texts of the site's own pages (home, blog list, Profile, Contact)
{
  const f = 'content/pages/seo.json', all = fs.existsSync(f) ? read(f) : {}, { en = {}, ka = {} } = all;
  // optional share image per page and language ("og"), plus a file-wide default (top-level "og": a path); pages.mjs picks ka, then en, then the default, then today's cover
  const ogPath = v => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const both = k => {
    const e = seo(en[k]) || { title: '', description: '' }, g = seo(ka[k]) || null;
    if (ogPath(en[k]?.og)) e.og = ogPath(en[k].og);
    if (g && ogPath(ka[k]?.og)) g.og = ogPath(ka[k].og);
    return { en: e, ge: g };
  };
  write('data/site.json', { ...(ogPath(all.og) ? { og: ogPath(all.og) } : {}), pages: { home: both('home'), blog: both('blog'), about: both('about'), contact: both('contact'), shots: both('shots') } });
}

// ---------------------------------------------------------------- category labels (English name -> Georgian name, read by app.js and pages.mjs on /ge/ pages)
{
  const f = 'content/taxonomy/categories.json', all = fs.existsSync(f) ? read(f) : {}, map = {};
  for (const list of Object.values(all)) for (const c of list || []) if (c && c.name && c.ka) map[c.name] = c.ka;
  write('data/taxonomy.json', map);
}

console.log(`built: ${projects.length} projects (${projects.filter(p => p.featured).length} on the strip), ${stories.length} blog posts, ${groups.length} shot groups (${groups.reduce((n, g) => n + g.items.length, 0)} clips), profile + contact`);
