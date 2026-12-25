import * as THREE from 'three';
import { createGlobe } from './globe.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches || new URLSearchParams(location.search).has('rm'); // ?rm=1 = instant (dev + a11y)
const MQ = matchMedia('(max-width: 767px)');
// the admin's preview (admin/preview.js): opened with ?preview, the site tells the window that framed or opened it that it is ready and
// shows the draft that comes back by postMessage - the first one before the strip is built, later ones in place, without reloading
const PREVIEW = new URLSearchParams(location.search).has('preview');
const previewHandlers = []; let previewDraft = null;
if (PREVIEW) {
  // the draft comes from the window that opened this one, or from any window above it: the admin's script runs in its top window
  // while it frames the site inside its own preview frame, so the sender is the top, not the direct parent
  const fromAdmin = s => { if (s && s === window.opener) return true; for (let w = window; w !== w.parent; ) { w = w.parent; if (s === w) return true; } return false; };
  addEventListener('message', e => { const m = e.data; if (m && m.type === 'bitz:draft' && fromAdmin(e.source)) { previewDraft = m; previewHandlers.forEach(f => f(m)); } });
  (window.opener || (window.parent !== window ? window.parent : null))?.postMessage({ type: 'bitz:preview-ready' }, '*');
}
const firstDraft = PREVIEW ? new Promise(res => { if (previewDraft) return res(previewDraft); previewHandlers.push(res); setTimeout(() => res(null), 4000); }) : null;   // no draft within 4 s: the page as published, drafts still apply later

const data = await (await fetch('data/projects.json')).json();
let overlays = await fetch('data/profile.json').then(r => r.json()).catch(() => null);   // Profile / Contact hole content (both languages)
const taxonomy = await fetch('data/taxonomy.json').then(r => r.json()).catch(() => ({}));   // English category name -> Georgian name
const KA_MONTHS = ['იანვარი', 'თებერვალი', 'მარტი', 'აპრილი', 'მაისი', 'ივნისი', 'ივლისი', 'აგვისტო', 'სექტემბერი', 'ოქტომბერი', 'ნოემბერი', 'დეკემბერი'];
const kaCat = c => (lang === 'ge' && taxonomy[c]) || c;                                    // /ge/ pages show the Georgian label, English stays as is
const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const kaDate = y => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(y || ''); if (!m) return y; return `${+m[3]} ${(lang === 'ge' ? KA_MONTHS : EN_MONTHS)[+m[2] - 1]}, ${m[1]}`; };   // "2026-08-19" -> "19 აგვისტო, 2026" on /ge/, "19 August, 2026" on /en/
const shotsData = await fetch('data/shots.json').then(r => r.json()).catch(() => ({ groups: [] }));
// stories ride the same strip and panel as projects: each one becomes a card (cover + title) whose panel shows the article
const storyCard = s => ({
  slug: s.slug, story: true, featured: true, title: s.title.en, blurb: s.excerpt.en, year: s.date.slice(0, 10), client: null, cats: s.categories,
  cover: s.cover, gallery: [], sections: s.sections.en, home: { img: s.cover }, seo: s.seo?.en, seoAll: s.seo, url: s.url,
  i18n: { ge: s.hasGe ? { title: s.title.ge, blurb: s.excerpt.ge, sections: s.sections.ge, seo: s.seo?.ge } : null },
});
const stories = (await fetch('data/stories.json').then(r => r.json()).catch(() => [])).map(storyCard);
// a draft from the admin replaces its entry (or joins the data) and names the route that shows it
function mergeDraft(m) {
  const { kind, item } = m;
  if (kind === 'project') { const i = data.findIndex(p => p.slug === item.slug); if (i >= 0) data[i] = item; else data.push(item); return { kind: 'project', p: item, lang: 'en' }; }
  if (kind === 'story') { const c = storyCard(item), i = stories.findIndex(s => s.slug === item.slug); if (i >= 0) stories[i] = c; else stories.unshift(c); return { kind: 'post', p: c, lang: 'en' }; }
  if (kind === 'shots') {
    const g = shotsData.groups; item.key = m.slug;
    let i = g.findIndex(x => x.key === m.slug); if (i < 0) i = g.findIndex(x => x.title.en === item.title.en);
    if (i >= 0) g[i] = item; else { g.push(item); i = g.length - 1; }
    return { kind: 'home', lang: 'en', shots: i };
  }
  if (kind === 'profile' || kind === 'contact') { overlays = overlays || {}; overlays[kind] = item; return { kind: kind === 'profile' ? 'about' : 'contact', lang: 'en' }; }
  return null;
}
const draft0 = firstDraft && await firstDraft;
const site = await fetch('data/site.json').then(r => r.json()).catch(() => null);   // search texts of home, blog list, Profile, Contact
try { await Promise.all([document.fonts.load('500 40px Moncero'), document.fonts.load('400 20px Moncero')]); } catch {}   // labels are baked into textures
let mode = 'featured';
const extra = new Set();          // a project that is not on the strip joins it for the visit when someone arrives on its address
const items = () => (mode === 'stories' ? stories : mode === 'featured' ? data.filter(p => p.featured || extra.has(p.slug)) : data);

// ---------------------------------------------------------------- addresses: every project, post and page has its own (tools/pages.mjs writes
// a real page for each, matching the old WordPress URLs). The app reads the address on load and on back / forward, and writes it as you move.
const BASE_PATH = new URL(document.baseURI).pathname;               // "/preview/bitz/" on the preview, "/" when live
const here = () => { const p = decodeURI(location.pathname); return p.startsWith(BASE_PATH) ? p.slice(BASE_PATH.length) : ''; };
function parseRoute(path) {
  let p = path.replace(/^\/+/, ''); if (p && !p.endsWith('/')) p += '/';
  const ge = p === 'ge/' || p.startsWith('ge/');
  const pr = data.find(x => x.url && (x.url.en === p || x.url.ge === p));
  if (pr) return { kind: 'project', p: pr, lang: pr.url.ge === p ? 'ge' : 'en' };
  const st = stories.find(x => x.url && (x.url.en === p || x.url.ge === p));
  if (st) return { kind: 'post', p: st, lang: st.url.ge === p ? 'ge' : 'en' };
  const rest = ge ? p.slice(3) : p, L = ge ? 'ge' : 'en';
  if (rest === 'stories/') return { kind: 'blog', lang: L };
  if (rest === 'shots/') return { kind: 'shots', lang: L };
  if (rest === 'about/') return { kind: 'about', lang: L };
  if (rest === 'contact/') return { kind: 'contact', lang: L };
  return { kind: 'home', lang: L, unknown: rest !== '' };
}
const route0 = (draft0 && mergeDraft(draft0)) || parseRoute(here());
const pre = () => (lang === 'ge' ? 'ge/' : '');
function urlFor(r) {
  if (r.kind === 'project' || r.kind === 'post') return (lang === 'ge' && r.p.url.ge) || r.p.url.en;
  return pre() + ({ blog: 'stories/', shots: 'shots/', about: 'about/', contact: 'contact/' }[r.kind] || '');
}
function headFor(r) {
  const k = lang === 'ge' ? 'ge' : 'en';
  if (r.kind === 'project' || r.kind === 'post') {
    const s = (k === 'ge' && r.p.i18n?.ge?.seo?.title ? r.p.i18n.ge.seo : null) || r.p.seo || {}, t = T(r.p);
    return { title: s.title || `${t.title} | bitz`, description: s.description || t.blurb || '' };
  }
  const key = { blog: 'blog', shots: 'shots', about: 'about', contact: 'contact' }[r.kind] || 'home', pg = site?.pages?.[key];
  return (pg && (pg[k] || pg.en)) || { title: document.title, description: '' };
}
let routing = false;                        // true while the app follows an address (back / forward), so it does not write one back
function syncUrl(push = true) {
  if (routing || PREVIEW) return;
  const r = currentRoute(), u = urlFor(r);
  if (u !== here()) history[push ? 'pushState' : 'replaceState'](null, '', BASE_PATH + u);
  setHead(r);
}
function setHead(r) {
  const h = headFor(r); document.title = h.title;
  document.querySelector('meta[name="description"]')?.setAttribute('content', h.description);
}
// ---------------------------------------------------------------- language: EN / GE (Georgian texts come from the old /ge/ site, per project under i18n.ge)
// the address decides (/ge/... is Georgian); the remembered choice no longer overrides a page someone linked to
let lang = route0.lang === 'ge' ? 'ge' : 'en';
const UI = { en: { profile: 'Profile', featured: 'Featured', stories: 'Blog', contact: 'Contact', lang: 'GE', shotsAll: 'All shots', clips: 'clips', grid: 'Grid', globe: 'Globe', moments: 'moments', open: 'Open' },
             ge: { profile: 'პროფილი', featured: 'რჩეული', stories: 'ბლოგი', contact: 'კონტაქტი', lang: 'EN', shotsAll: 'ყველა კლიპი', clips: 'კლიპი', grid: 'ბადე', globe: 'სფერო', moments: 'მომენტი', open: 'გახსნა' } };
const T = p => {                                     // the project's texts in the current language, falling back to English field by field
  const g = lang === 'ge' ? p.i18n?.ge : null;
  return { title: g?.title || p.title, blurb: g?.blurb || p.blurb, sections: (g?.sections && g.sections.length) ? g.sections : p.sections };
};
function applyLang() {
  document.documentElement.lang = lang === 'ge' ? 'ka' : 'en';
  for (const el of document.querySelectorAll('[data-ui]')) el.textContent = (hole.open && hole.what === el.dataset.ui) ? UI[lang].close : UI[lang][el.dataset.ui];
  if (hole.open) fillDisc(hole.what);
  if (typeof shotLabels === 'function') shotLabels();
  if (slist.open) fillList();
  const b = document.getElementById('langBtn'); b.textContent = UI[lang].lang; b.setAttribute('lang', lang === 'ge' ? 'en' : 'ka');
  $('#home').setAttribute('href', pre() || './');                    // the corner links are real addresses in the current language
  $('a[data-ui="profile"]').setAttribute('href', pre() + 'about/');
  $('a[data-ui="contact"]').setAttribute('href', pre() + 'contact/');
}

// ---------------------------------------------------------------- constants lifted from the reference's shader + config
const PI = Math.PI;
const SHEET = { BANK: -0.16, DIAG: 0.03, REAR_Y: 0.035, REAR_Z: 0.07, VTWIST: 0.5, SHIFT: -0.2, TAIL: 1.0, DEPTH: 0.16, DEPTH_V: 0.5, SPAN: 1.15, DOOR: -0.12, DENT: 0.1, VEL_NORM: 2800 };   // velocity terms halved after "too much distortion when scrolling, chaotic"   // depth eased from 0.2: the centre-left bulged too far toward the viewer   // SPAN and the velocity response fitted to the reference's runtime trace
const FLOOR = { drop: 0.06, run: 6, wide: 4, cell: 0.23, cellX: 0.23, grid: 0.012, lip: 0.2, refl: 0.1, reflGap: 0.07, reflSpread: 0.35, reflLight: 0.6 };   // measured against the reference at 1914x882: line peak ~20 sRGB (ours was ~43), cells ~1.1x wider, almost no reflection
const CARD = { wvh: 0.76, hvh: 0.435, maxvw: 0.46, gapVh: 0.0125 };   // measured live at 1918x880: the reference card is 690 x 442 px on screen = its DOM box (0.76vh x 0.435vh); the gap scales too (9 px at 720, 21 px at 2160)
const FOV = 50, CAMZ = 2.68 / Math.tan((FOV / 2) * Math.PI / 180);   // lens matched to the reference (fov ~50 derived from its frustum numbers)

// ---------------------------------------------------------------- state
const S = {
  s: 0, sT: 0, vel: 0, V: 0, vk: 0, vd: 0,   // reel scroll (world units), target, velocity; V = speed value 0..1 (vk: wheel impulses, vd: drag)
  Wh: 1, Hh: 1, W: 1, H: 1, pitch: 1, L: 1, D: 0, N: 0, floorY: -1,
  open: null, hover: -1, drag: null, moved: 0, dim: 0, mobile: MQ.matches,
};
const cards = []; // { i, x, mesh, tag, p, bb }
let openCard = null, lenis = null, io = null, vio = null;
let loopFree = false;   // a freshly opened project scrolls down only: no wrapping backwards into its end (the contact form) until the first pass through the loop
const held = new Set();                      // cards driven by a timeline (the open one and the two side sheets), not by the strip
let sides = {};
const SIDE_SCALE = 0.81, SIDE_DIM = 0.55;    // measured: side sheets are ~81% of the panel, washed white, mid grey against black
window.__S = S; window.__cards = cards;
let renderer, scene, camera, grid, reflRT, reflCam;
const V3 = new THREE.Vector3();
window.__errs = []; addEventListener('error', e => __errs.push(String(e.message)));
{ const ce = console.error.bind(console); console.error = (...a) => { __errs.push(a.map(String).join(' ').slice(0, 300)); ce(...a); }; }

// ---------------------------------------------------------------- post pass: cursor trail that liquid-warps and shades the scene (ported from the reference)
const TRAIL = { size: 256, diss: 4, diffuse: 40, rad: 0.04, warp: -0.045, shade: -1.2, edge: [0.22, 0.5], move0: 0.025, moveN: 0.08, follow: 7, fade: 4 };   // the reference's RUNTIME values (syncBall: $0=4 for decay and fade, bB=.04, SB=-.045, MB=-1.2, TB/EB .22/.5); the field decays fast so the bump stays compact under the pointer and reads as a lit lens, not a smear
let sceneRT, trailRT = [], trailSide = 0, trailMat, trailScene, postMat, postScene, postCam;
const ball = { tx: 0, ty: 0, sx: 0, sy: 0, e: 0, seen: false };
const hole = { p: 0, s: -0.1, m: 1, from: null, open: false, what: null };
const slist = { open: false, busy: false, view: (() => { try { return localStorage.getItem('bitz.shots.view') || 'grid'; } catch { return 'grid'; } })() };                      // the "all shots" sheet (/shots/)   // Profile / Contact / Shots overlay state (reference: p 0..1, squash eases -0.1 -> 0 as it opens)
const disc = document.getElementById('disc');
const QUAD_VERT = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const TRAIL_FRAG = /* glsl */`
precision highp float;
uniform sampler2D u_prev; uniform vec2 u_texel, u_pos; uniform float u_decay, u_diff, u_amp, u_rad, u_aspect;
varying vec2 vUv;
void main(){
  float c = texture2D(u_prev, vUv).r;
  float n = texture2D(u_prev, vUv + vec2(u_texel.x, 0.0)).r + texture2D(u_prev, vUv - vec2(u_texel.x, 0.0)).r
          + texture2D(u_prev, vUv + vec2(0.0, u_texel.y)).r + texture2D(u_prev, vUv - vec2(0.0, u_texel.y)).r;
  float h = mix(c, n * 0.25, u_diff) * u_decay;
  vec2 d = vUv - u_pos; vec2 q = vec2(d.x, d.y / u_aspect);
  h += u_amp * exp(-dot(q, q) / (u_rad * u_rad));
  gl_FragColor = vec4(min(h, 1.5), 0.0, 0.0, 1.0);
}`;
const POST_FRAG = /* glsl */`
precision highp float;
uniform sampler2D u_scene, u_trail; uniform vec2 u_trailTexel, u_ballEdge, u_aspect; uniform float u_ballA, u_ballWarp, u_ballShade;
uniform float u_hp, u_hr, u_hs, u_time; uniform vec2 u_hc;   // the hole (Profile / Contact overlay): progress, radius as a share of width, squash, centre in uv
varying vec2 vUv;
// the hole, modelled on the reference: a disc that is black inside, and a lens around its rim that drags the page toward the horizon,
// splits the colour channels slightly and slowly rotates ("frame dragging"), with soft lobes while it opens and a faint breath at rest
const float H_LENS = 1.5, H_REACH = 0.16, H_ORBIT = 0.3, H_WAVE = 0.05, H_ABERR = 0.004, H_BREATH = 0.015;
vec2 hRot(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }
vec4 hGrab(vec2 dir, float rad) {
  vec2 sq = vec2(1.0 + u_hs, 1.0 - u_hs);
  vec2 uv = (dir * rad * u_aspect.x) / (sq * u_aspect) + u_hc;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec4(0.0, 0.0, 0.0, 1.0);
  return texture2D(u_scene, uv);
}
float hPull(float t, float e, float fall) { return fall * (e * e) / max(t, 0.001); }
void main(){
  vec4 page = texture2D(u_scene, vUv);
  if (u_hp > 0.001) {
    vec2 sq = vec2(1.0 + u_hs, 1.0 - u_hs);
    vec2 q = (vUv - u_hc) * u_aspect * sq;
    float t = length(q) / u_aspect.x;
    vec2 dir = length(q) > 0.00001 ? normalize(q) : vec2(1.0, 0.0);
    float ang = atan(q.y, q.x);
    float n = (sin(ang * 3.0 + u_time * 0.7) * 0.6 + sin(ang * 5.0 - u_time * 0.45) * 0.4) * H_WAVE * sin(3.14159265 * clamp(u_hp, 0.0, 1.0));
    float r = u_hp * u_hr * (1.0 + H_BREATH * sin(u_time * 1.6)) + n;
    float e = r * H_LENS;
    float fall = 1.0 - smoothstep(r, r + H_REACH, t);
    float draw = hPull(t, e, fall);
    vec2 sdir = hRot(dir, draw * H_ORBIT * min(u_time, 15.0));
    float split = e * H_ABERR;
    vec3 lensed = vec3(hGrab(sdir, t - hPull(t, e + split, fall)).r, hGrab(sdir, t - draw).g, hGrab(sdir, t - hPull(t, e - split, fall)).b);
    float inside = 1.0 - smoothstep(r - 0.0015, r + 0.0015, t);
    page = vec4(mix(lensed, vec3(0.0), inside), 1.0);
  }
  if (u_ballA > 0.001) {
    vec2 e = u_trailTexel * 2.0;                                // slightly wider slope taps than the reference's 1.5: the same bump, a softer-edged ring
    vec2 g = vec2(texture2D(u_trail, vUv + vec2(e.x, 0.0)).r - texture2D(u_trail, vUv - vec2(e.x, 0.0)).r,
                  texture2D(u_trail, vUv + vec2(0.0, e.y)).r - texture2D(u_trail, vUv - vec2(0.0, e.y)).r);
    vec2 pw = vec2(vUv.x - 0.5, (vUv.y - 0.5) / u_aspect.x);
    float edge = 1.0 - smoothstep(u_ballEdge.x, u_ballEdge.y, length(pw));
    vec2 off = g * u_ballWarp * u_ballA * edge;
    vec2 buv = clamp(vUv + off, 0.0, 1.0);
    float m = smoothstep(0.0, 0.002, length(off));
    vec3 warped = texture2D(u_scene, buv).rgb;
    float shade = dot(-g, normalize(vec2(-0.3, 1.0))) * u_ballShade * u_ballA * edge;
    float lum = dot(warped, vec3(0.2126, 0.7152, 0.0722));
    float head = 1.0 - smoothstep(0.7, 0.95, lum);
    // ceiling 0.6 with a soft knee (the reference hard-clamps at 0.5): full strength where the lighting lives (|shade| < 0.4), but the
    // saturated crescents that read as a crisp circle on our dark cards round off instead of going flat
    warped *= 1.0 + 0.6 * tanh(shade / 0.6) * head;
    page = mix(page, vec4(warped, 1.0), m);
  }
  gl_FragColor = page;
  #include <colorspace_fragment>
}`;
function initPost() {
  const db = renderer.getDrawingBufferSize(new THREE.Vector2());
  sceneRT = new THREE.WebGLRenderTarget(db.x, db.y, { depthBuffer: true, samples: 4 });   // MSAA: offscreen targets get no AA otherwise (stepped card edges)
  const opts = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false };
  trailRT = [new THREE.WebGLRenderTarget(TRAIL.size, TRAIL.size, opts), new THREE.WebGLRenderTarget(TRAIL.size, TRAIL.size, opts)];
  postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  trailMat = new THREE.ShaderMaterial({ vertexShader: QUAD_VERT, fragmentShader: TRAIL_FRAG, depthTest: false, depthWrite: false, uniforms: {
    u_prev: { value: null }, u_texel: { value: new THREE.Vector2(1 / TRAIL.size, 1 / TRAIL.size) }, u_decay: { value: 1 }, u_diff: { value: 0 },
    u_pos: { value: new THREE.Vector2(0.5, 0.5) }, u_amp: { value: 0 }, u_rad: { value: TRAIL.rad }, u_aspect: { value: 1 } } });
  trailScene = new THREE.Scene(); trailScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), trailMat));
  postMat = new THREE.ShaderMaterial({ vertexShader: QUAD_VERT, fragmentShader: POST_FRAG, depthTest: false, depthWrite: false, uniforms: {
    u_scene: { value: sceneRT.texture }, u_trail: { value: trailRT[0].texture }, u_trailTexel: { value: new THREE.Vector2(1 / TRAIL.size, 1 / TRAIL.size) },
    u_ballEdge: { value: new THREE.Vector2(TRAIL.edge[0], TRAIL.edge[1]) }, u_aspect: { value: new THREE.Vector2(1, 1) },
    u_ballA: { value: 0 }, u_ballWarp: { value: TRAIL.warp }, u_ballShade: { value: TRAIL.shade },
    u_hp: { value: 0 }, u_hr: { value: 0.11 }, u_hs: { value: -0.1 }, u_hc: { value: new THREE.Vector2(0.5, 0.5) }, u_time: { value: 0 } } });
  postScene = new THREE.Scene(); postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat));
  addEventListener('pointermove', e => { ball.tx = e.clientX; ball.ty = e.clientY; if (!ball.seen) { ball.sx = e.clientX; ball.sy = e.clientY; ball.seen = true; } });
}
function stepPost(dt) {
  const w = innerWidth, h = innerHeight;
  ball.e *= Math.exp(-TRAIL.fade * dt);
  let amp = 0;
  if (ball.seen && !RM) {
    const k = 1 - Math.exp(-TRAIL.follow * dt);
    ball.sx += (ball.tx - ball.sx) * k; ball.sy += (ball.ty - ball.sy) * k;
    const d = Math.hypot(ball.tx - ball.sx, ball.ty - ball.sy) / w;
    const p = Math.tanh(Math.max(0, d - TRAIL.move0) / TRAIL.moveN);
    amp = p * p;
  }
  ball.e = Math.max(ball.e, amp);
  const u = trailMat.uniforms;
  u.u_prev.value = trailRT[trailSide].texture; u.u_pos.value.set(ball.tx / w, 1 - ball.ty / h);
  u.u_amp.value = amp; u.u_decay.value = Math.exp(-TRAIL.diss * dt); u.u_diff.value = 1 - Math.exp(-TRAIL.diffuse * dt); u.u_aspect.value = w / h;   // dt-shaped like the reference (min(1, k*dt) saturated on slow frames and flattened the field)
  renderer.setRenderTarget(trailRT[1 - trailSide]); renderer.render(trailScene, postCam); renderer.setRenderTarget(null);
  trailSide = 1 - trailSide;
  const p = postMat.uniforms;
  // reference: u_ballA is PRESENCE (1 while the field holds any ink), not the envelope - the field itself does the fading, so the bump lingers and relaxes smoothly
  p.u_trail.value = trailRT[trailSide].texture;
  p.u_ballA.value = ball.seen && ball.e > 0.004 && !story.open ? 1 - hole.p : 0;   // no lens on the shots sheet
  p.u_aspect.value.set(w / h, 1);
  // the hole follows its disc element (centre and radius), like the reference binding the hole to the overlay's circle
  p.u_hp.value = hole.p; p.u_hs.value = hole.s; p.u_time.value += dt;
  if (hole.p > 0.001 && hole.what === 'swap') { p.u_hc.value.set(0.5, 0.5); p.u_hr.value = 0.62; }   // the swallow: a hole wide enough to cover the whole frame
  else if (hole.p > 0.001) {
    const r = disc.getBoundingClientRect(); let cx = r.left + r.width / 2, cy = r.top + r.height / 2, rad = r.width / 2;
    if (hole.from && hole.m < 1) {                     // growing out of a bubble: centre and radius travel from it to the disc (reference holeFrom / hole.m)
      const f = hole.from, m = hole.m; cx = f.left + f.width / 2 + (cx - f.left - f.width / 2) * m; cy = f.top + f.height / 2 + (cy - f.top - f.height / 2) * m; rad = f.width / 2 + (rad - f.width / 2) * m;
    }
    p.u_hc.value.set(cx / w, 1 - cy / h); p.u_hr.value = rad / w;
  }
}

// ---------------------------------------------------------------- preloader
let loaded = 0, total = 0, preDone = false;
function progress() { if (window.bitzLoader) bitzLoader.progress(total ? loaded / total : 0); if (loaded >= total && !preDone) dismissPre(); }
function dismissPre() {
  if (preDone) return; preDone = true;
  const go = () => {                                   // the loader's logo flies to the header: the black lifts with it and the strip slides in
    if (!S.mobile) intro(window.bitzLoader?.style || 'fly');
    else if (!RM && window.bitzLoader?.style === 'zoom') gsap.from('#stack', { scale: 0.82, autoAlpha: 0, duration: 1.5, ease: 'expo.out' });   // phones: the stack arrives from the depth as the logo passes
    if (!['home', 'blog'].includes(route0.kind)) setTimeout(() => follow(route0), RM ? 0 : 1000);   // open what the address names once the strip has landed
    else if (route0.shots != null) setTimeout(() => openStory(route0.shots), RM ? 0 : 1400);        // the admin's preview of a shot group
  };
  if (window.bitzLoader) bitzLoader.exit(go, startLoops);   // index.html: plays the write-on, waits for it, then hands over
  else { startLoops(); go(); if (RM) $('#pre').style.display = 'none'; else gsap.to('#pre', { opacity: 0, duration: 0.85, delay: 0.25, ease: 'power2.inOut', onComplete: () => ($('#pre').style.display = 'none') }); }
}
setTimeout(dismissPre, 4000);

// ---------------------------------------------------------------- sheet math (JS mirror of the shader, for labels and picking)
const shape = q => ((1 - q * q) * 0 + Math.sin(PI * q)) * Math.exp(-SHEET.TAIL * q * q);           // C = 1 (desktop): the near-to-far S
const slope = q => { const g = Math.exp(-SHEET.TAIL * q * q); return (PI * Math.cos(PI * q) - 2 * SHEET.TAIL * q * Math.sin(PI * q)) * g; };
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function sheetPoint(wx, ly, out) {
  const q = (wx / S.Wh) * SHEET.SPAN + SHEET.SHIFT, qe = wx / S.Wh;
  let a = SHEET.BANK * slope(q) / PI;
  a += SHEET.VTWIST * S.V * sstep(0.3, 0.9, Math.abs(qe)) * Math.sign(qe);
  let y = ly * Math.cos(a), z = ly * Math.sin(a);
  const qc = clamp(qe, -1, 1);
  z += -S.D * shape(q) + SHEET.DOOR * S.Wh * qc * (1.5 - 0.5 * qc * qc);   // same leanRamp as the shaders
  y += SHEET.DIAG * wx;
  const m = 1 - sstep(-1, 0.3, qe);
  y += SHEET.REAR_Y * S.Wh * S.V * m; z += SHEET.REAR_Z * S.Wh * S.V * m;
  return out.set(wx, y, z);
}

// ---------------------------------------------------------------- card shader: strip wave, bank, velocity twist + rear-up, hover dome, depth shade, rounded corners, white crossfade
const VERT = /* glsl */`
uniform float uWh, uD, uT, uV, uP, uLeanA, uHover, uDentH, uDiag, uBulgeA, uBulgeH, uBulgeOwn;
uniform vec2 uAspect;
varying vec2 vUv; varying float vD; varying float vWx; varying float vBank; varying vec3 vP;
const float PI = 3.14159265;
const float BANK = -0.16, VTWIST = 0.5, REAR_Y = 0.035, REAR_Z = 0.07, SHIFT = -0.2, TAIL = 1.0;
float shape(float q){ return sin(PI * q) * exp(-TAIL * q * q); }
float slope(float q){ float g = exp(-TAIL * q * q); return (PI * cos(PI * q) - 2.0 * TAIL * q * sin(PI * q)) * g; }
void main(){
  vUv = uv;
  vec4 w = modelMatrix * vec4(position, 1.0);        // the strip lies flat at z = 0, centred on y = 0
  float P = uP;                                       // sheet strength: 1 on the strip, 0 when the card is the panel
  float wx = w.x, qe = wx / uWh;
  float q = qe * uT + SHIFT;
  float a = BANK * slope(q) / PI * P;                                            // resting bank
  a += VTWIST * uV * smoothstep(0.3, 0.9, abs(qe)) * sign(qe) * P;              // velocity edge twist, outer cards only
  float sn = sin(a), cs = cos(a);
  w.yz = vec2(w.y * cs - w.z * sn, w.y * sn + w.z * cs);                        // wind about the strip centreline
  float z = -uD * shape(q);
  float qc = clamp(qe, -1.0, 1.0);
  w.z += z * P + uLeanA * qc * (1.5 - 0.5 * qc * qc) * P;                       // depth wave + door lean (reference leanRamp, shared with the floor)
  w.y += uDiag * wx * P;
  float m = 1.0 - smoothstep(-1.0, 0.3, qe);                                     // rear-up: left side lifts and comes nearer with speed
  w.y += REAR_Y * uWh * uV * m * P;
  w.z += REAR_Z * uWh * uV * m * P;
  vec2 qq = uv * 2.0 - 1.0;
  float dome = (1.0 - qq.x * qq.x) * (1.0 - qq.y * qq.y);
  w.z -= uHover * uDentH * dome;                                                 // hover: the middle bows back
  if (uBulgeH > 0.001) {                                                         // open panel: scroll speed bows the sheet toward / away from the viewer
    float tb = clamp(w.y / uBulgeH, -1.0, 1.0);                                  // (reference bulge(): zero at the frustum top and bottom, full at mid-height)
    w.z += uBulgeA * (1.0 - tb * tb);
    // the gallery column bends sideways as one (reference; Luka: not per image): its long edges curve out (down) or in (up) along the sheet's
    // own height profile, so touching images share one curve; sideways in the sheet's plane, since in depth an image would sink behind the white or poke past its edge
    w.x += qq.x * 0.5 * uAspect.x * (uBulgeOwn / max(cameraPosition.z - uBulgeOwn, 0.1)) * (1.0 - tb * tb);
  }
  vD = clamp((uD - z) / max(2.0 * uD, 0.001), 0.0, 1.0) * P;   // depth shade from the wave only (the dome banded into rings on dark cards)
  vWx = wx; vBank = a; vP = w.xyz;                                             // the fragment shader rebuilds the normal per pixel (no banding)
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const FRAG = /* glsl */`
precision highp float;
#define DITHERING
#include <common>
#include <dithering_pars_fragment>
uniform sampler2D uMap, uVid; uniform vec2 uRepeat, uOffset, uAspect, uClipY, uVidRepeat, uVidOffset; uniform float uHasVid;
uniform float uWhite, uDim, uRadius, uHasMap, uShade, uHover, uWh, uD, uT, uP, uAlpha, uArrow, uMapVid, uVidDec, uHardY;
uniform vec4 uPillBox[2];    // hovered chips (two slots so one can fade out while the next fades in): centre xy, half-size zw, plane units
uniform vec4 uPillDisc[2];   // disc centre xy (follows the pointer), z: radius that covers the chip, w: the chip's corner radius
uniform vec2 uPillA[2];      // x: hover 0..1, y: 1 on text chips (lens + channel split), 0 on the round link disc
varying vec2 vUv; varying float vD; varying float vWx; varying float vBank; varying vec3 vP;
const float SHIFT = -0.2, TAIL = 1.0;
const float PILL_LENS = 0.08, PILL_SPLIT = 3.0;   // reference: label lens 0.33 x 1.6 (ours is gentler: the chip shape itself does not swell), channels apart at the lens centre
// video frames arrive sRGB-encoded in a linear texture (three never gives a VideoTexture an sRGB internal format): decode them to linear light
vec4 vdec(vec4 t) { return vec4(mix(pow(t.rgb * 0.9478672986 + vec3(0.0521327014), vec3(2.4)), t.rgb * 0.0773993808, vec3(lessThanEqual(t.rgb, vec3(0.04045)))), t.a); }
vec4 mapS(vec2 uv) { vec4 t = texture2D(uMap, uv); return uMapVid > 0.5 ? vdec(t) : t; }
// chip hover, as the reference's pills: a disc grows from the pointer and inverts the chip (light fill -> near black, ink -> white),
// the label is magnified under the pointer's lens and its colour channels come apart along x, fading to nothing at the lens rim
vec4 pillSample(vec2 uv, vec2 px) {
  vec4 t = mapS(uv * uRepeat + uOffset);
  float fwu = fwidth(vUv.x), aa = max(fwidth(px.x), 1e-5);   // derivatives BEFORE any divergent branch (undefined after one, zero on D3D)
  for (int i = 0; i < 2; i++) {
    float A = uPillA[i].x; if (A < 0.0001) continue;
    vec4 b = uPillBox[i]; float cr = uPillDisc[i].w;
    vec2 q = abs(px - b.xy) - (b.zw - cr);
    float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - cr;
    if (sd > 0.0) continue;
    vec2 rel = px - uPillDisc[i].xy;
    float R = max(b.z, b.w);
    float Rd = max(uPillDisc[i].z, 1e-4);
    float k = max(1.0 - dot(rel, rel) / (R * R), 0.0);
    float kd = max(1.0 - dot(rel, rel) / (Rd * Rd), 0.0);
    float lens = uPillA[i].y * A;
    vec2 luv = uv - (rel / uAspect) * PILL_LENS * lens * k * k;                 // magnify: pull the sample toward the lens centre
    float split = kd * PILL_SPLIT * lens * fwu;
    vec4 c0 = mapS(luv * uRepeat + uOffset);
    float r = mapS((luv + vec2(split, 0.0)) * uRepeat + uOffset).r;
    float bl = mapS((luv - vec2(split, 0.0)) * uRepeat + uOffset).b;
    vec3 c = vec3(r, c0.g, bl);
    float m = 1.0 - smoothstep(-aa, aa, length(rel) - mix(-0.04 * Rd, Rd, A));   // the disc: from nothing to past the far corner
    vec3 inv = clamp(vec3(0.8926) - c, 0.0, 1.0);                                // #f2f2f2 <-> #111 and #0a0a0a <-> white, in linear light
    t = vec4(mix(c, inv, m), c0.a);
  }
  return t;
}
const vec3 LIGHT_DIR = normalize(vec3(-0.4, 0.5, 1.0));
const float LIGHT_GLOSS = 48.0, LIGHT_SPEC = 0.09, LIGHT_DIFF = 0.06;   // spec scaled from the reference's sRGB-space 0.35 to linear light; diffuse halved from 0.12 (Luka: keep the images' own colours)
float slopeF(float q){ float g = exp(-TAIL * q * q); return (PI * cos(PI * q) - 2.0 * TAIL * q * sin(PI * q)) * g; }
float sdSeg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
float arrowMask(vec2 p, float r){           // right arrow glyph, p relative to the disc centre, in disc radii
  float d = sdSeg(p, vec2(-0.38, 0.0), vec2(0.38, 0.0));
  d = min(d, sdSeg(p, vec2(0.38, 0.0), vec2(0.05, 0.33)));
  d = min(d, sdSeg(p, vec2(0.38, 0.0), vec2(0.05, -0.33)));
  return 1.0 - smoothstep(0.05, 0.1, d);
}
void main(){
  if (vP.y < uClipY.x || vP.y > uClipY.y) discard;         // panel planes are clipped to the scroll area
  vec2 q = abs(vUv - 0.5) * uAspect - (uAspect * 0.5 - vec2(uRadius));
  if (uHardY > 0.5) q.y = -1e3;                                           // gallery images: hard top and bottom edges, so two touching images never let the white sheet through (MSAA still smooths the geometry)
  float ed = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRadius;   // signed distance to the rounded edge (world units)
  float cov = 1.0 - smoothstep(-max(fwidth(ed), 1e-5), 0.0, ed);         // one-pixel soft edge (alpha-to-coverage on opaque cards, blending on panel planes)
  if (cov <= 0.0) discard;
  vec3 col = vec3(0.09);
  float ta = 1.0;                                             // texture alpha: text planes are transparent canvases
  if (uHasMap > 0.5) { vec4 t = pillSample(vUv, vUv * uAspect); col = t.rgb; ta = t.a; }
  if (uHasVid > 0.5) {                                        // video under the baked label overlay
    vec4 vs = texture2D(uVid, vUv * uVidRepeat + uVidOffset); vec3 vc = uVidDec > 0.5 ? vdec(vs).rgb : vs.rgb;
    col = mix(vc, col, uHasMap > 0.5 ? ta : 0.0); ta = 1.0;   // with a baked label on top the label's alpha mixes; a bare video plane shows the video
  }
  // reference shading: far side darkens toward near-black, then the sheet is lit from the upper left (static sheen)
  col = mix(col, vec3(0.005), uShade * 0.8 * vD * vD);      // 0.059 sRGB -> linear; squared (reference spread 1): the near cards keep their true colours, the far side still hazes
  // static sheen: normal from the wave slope only (per pixel, no hover dome so the highlight never moves), rolled by the bank
  float qs = (vWx / uWh) * uT + SHIFT;
  float dzdx = -uD * slopeF(qs) * uT / uWh * uP;
  vec3 n = normalize(vec3(-dzdx, 0.0, 1.0));
  float sn = sin(vBank), cs = cos(vBank);
  n.yz = vec2(n.y * cs - n.z * sn, n.y * sn + n.z * cs);
  vec3 v = normalize(cameraPosition - vP);
  float dl = dot(n, LIGHT_DIR) * 0.5 + 0.5;
  col *= 1.0 - LIGHT_DIFF * uShade * (1.0 - dl);
  vec3 h = normalize(LIGHT_DIR + v);
  col += pow(max(dot(n, h), 0.0), LIGHT_GLOSS) * LIGHT_SPEC * uShade;
  // arrow disc, bottom-right, drawn here so the mark can slide out / in on hover (reference u_markOut / u_markIn)
  vec2 px = vUv * uAspect;                                    // card-space, world units
  float k = smoothstep(0.0, 1.0, uHover);
  float m = 0.045 * uAspect.x, r0 = 0.0215 * uAspect.x, r = r0 * (1.0 + 0.3 * k);   // the disc grows 30% on hover
  vec2 c = vec2(uAspect.x - m - r0, m + 0.75 * r0);
  float dd = length(px - c) / r;
  if (uArrow > 0.5 && dd < 1.0) {
    vec3 disc = mix(vec3(0.0056), vec3(1.0), k);              // #111 flips to white on hover
    vec3 ink = mix(vec3(1.0), vec3(0.0056), k);               // and the mark to black
    vec2 lp = (px - c) / r;
    float kk = k * k * (3.0 - 2.0 * k);
    float a1 = arrowMask(lp - vec2(2.0, 1.2) * kk, r);          // current mark flies out along its own direction (up-right)
    float a2 = arrowMask(lp + vec2(2.0, 1.2) * (1.0 - kk), r);  // the next one arrives from bottom-left
    disc = mix(disc, ink, max(a1, a2));
    col = mix(col, disc, 1.0 - smoothstep(0.96, 1.0, dd));
  }
  col = mix(col, vec3(1.0), uWhite);
  col *= 1.0 - uDim;
  gl_FragColor = vec4(col, uAlpha * cov * ta);
  #include <colorspace_fragment>
  #include <dithering_fragment>
}`;
function cardMaterial(transparent = false) {
  return new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, transparent, alphaToCoverage: !transparent,
    uniforms: {
      uAlpha: { value: 1 }, uClipY: { value: new THREE.Vector2(-1e3, 1e3) }, uArrow: { value: 1 },
      uMap: { value: null }, uHasMap: { value: 0 }, uRepeat: { value: new THREE.Vector2(1, 1) }, uOffset: { value: new THREE.Vector2() },
      uVid: { value: null }, uHasVid: { value: 0 }, uVidRepeat: { value: new THREE.Vector2(1, 1) }, uVidOffset: { value: new THREE.Vector2() },
      uAspect: { value: new THREE.Vector2(1, 1) }, uRadius: { value: 0.1 },
      uWh: { value: 1 }, uD: { value: 0 }, uT: { value: SHEET.SPAN }, uV: { value: 0 }, uP: { value: 1 }, uLeanA: { value: 0 }, uDiag: { value: SHEET.DIAG },
      uHover: { value: 0 }, uDentH: { value: 0 }, uShade: { value: 1 }, uWhite: { value: 0 }, uDim: { value: 0 }, uMapVid: { value: 0 }, uVidDec: { value: 0 },
      uBulgeA: { value: 0 }, uBulgeH: { value: 0 }, uBulgeOwn: { value: 0 }, uHardY: { value: 0 },
      uPillBox: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uPillDisc: { value: [new THREE.Vector4(), new THREE.Vector4()] },
      uPillA: { value: [new THREE.Vector2(), new THREE.Vector2()] },
    },
  });
}

// ---------------------------------------------------------------- card textures: cover + title + category + arrow baked into one canvas,
// so the label is part of the card and bends with it (the reference draws its titles in GL on the same surface)
function bake(c) {
  const cw = clamp(Math.round(S.W / pxToWorld() * Math.min(devicePixelRatio || 1, 1.75) * 1.5), 800, 1600), ch = Math.round(cw * S.H / S.W);   // 1.5x the card's screen size, so the zoom into a project stays sharp
  const cv = c.canvas || (c.canvas = document.createElement('canvas'));
  cv.width = cw; cv.height = ch;
  const x = cv.getContext('2d');
  x.clearRect(0, 0, cw, ch);
  if (!c.vid) { x.fillStyle = '#141414'; x.fillRect(0, 0, cw, ch); }   // video cards: the bake is only the label overlay, the shader shows the video under it
  if (c.img && !c.vid) {                                      // cover-crop
    const ia = c.img.width / c.img.height, ca = cw / ch;
    let sw = c.img.width, sh = c.img.height, sx = 0, sy = 0;
    if (ia > ca) { sw = c.img.height * ca; sx = (c.img.width - sw) / 2; } else { sh = c.img.width / ca; sy = (c.img.height - sh) / 2; }
    x.drawImage(c.img, sx, sy, sw, sh, 0, 0, cw, ch);
  }
  // no darkening gradient: the reference's title scrim is off (u_scrim 0), the image keeps its colours and the title relies on its shadow
  // label like the reference: title only, regular weight, bottom-left; a small black arrow disc bottom-right
  // reference card title: 1.2vw on screen with -0.05em tracking; the card is 0.76vh wide, so as a share of the texture: 0.012 * (vw/vh) / 0.76
  // floor of 12 css px on screen (T-0103): on a tall viewport the aspect term made the title 4-6 px
  const m = 0.045 * cw, tf0 = Math.min(0.045, 0.012 * (innerWidth / innerHeight) / 0.76) * cw, tf = Math.min(0.045 * cw, Math.max(tf0, 12 * cw / (S.W / pxToWorld())));
  x.textBaseline = 'alphabetic'; x.fillStyle = '#fff';
  x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = 0.01 * cw;
  x.font = `400 ${tf}px Moncero, Inter, system-ui, sans-serif`;
  x.letterSpacing = `${-0.05 * tf}px`;
  const maxW = cw - 2 * m - 0.09 * cw;
  let title = T(c.p).title; while (x.measureText(title).width > maxW && title.length > 4) title = title.slice(0, -2).trimEnd() + '…';
  x.fillText(title, m, ch - m);
  x.shadowBlur = 0;                            // the arrow disc is drawn by the shader (it animates on hover)
  const u = c.mesh.material.uniforms;
  if (!c.tex) {
    c.tex = new THREE.CanvasTexture(cv); c.tex.colorSpace = THREE.SRGBColorSpace;
    c.tex.anisotropy = renderer.capabilities.getMaxAnisotropy(); c.tex.wrapS = c.tex.wrapT = THREE.ClampToEdgeWrapping;
    u.uMap.value = c.tex; u.uHasMap.value = 1;
  } else c.tex.needsUpdate = true;
}
function loadTex(c) {
  total++;
  const home = c.p.home || {}, src = home.img || c.p.cover;
  c.vid = !!(home.video || home.webm) && !S.mobile;
  // the pixels are decoded off the main thread (an ImageBitmap; an <img> drawn onto the canvas would decode again, on the main thread,
  // at the drawn size), and the bake (a canvas of up to 1600 px, then its upload) is queued one per frame, so the loader's writing hand never
  // waits on a burst of cards arriving together (that read as small freezes on a laptop)
  const viaImg = () => { const img = new Image(); img.onload = () => queueBake(c, img); img.onerror = () => queueBake(c, null); img.src = src; };
  if (!window.createImageBitmap) return viaImg();
  fetch(src).then(r => { if (!r.ok) throw 0; return r.blob(); }).then(bl => createImageBitmap(bl)).then(bm => queueBake(c, bm)).catch(viaImg);
}
const bakeQ = []; let bakeOn = false;
function queueBake(c, img) {
  bakeQ.push([c, img]);
  if (bakeOn) return; bakeOn = true;
  const step = () => {
    const next = bakeQ.shift(); if (!next) { bakeOn = false; return; }
    const [c, img] = next; c.img = img; bake(c); if (img && c.vid) setVideoCover(c, img); loaded++; progress();
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
const pendingLoops = [];                                  // card loops wait for the loader's write-on to finish before they play
let loopsGo = false;
function startLoops() { loopsGo = true; pendingLoops.splice(0).forEach(v => v.play().catch(() => {})); }
// video cards (the live bitz.ge home page plays loops on Marsleaders and E-Space): the poster shows until the first frame is decoded
function setVideoCover(c, poster) {
  const u = c.mesh.material.uniforms;
  const pt = new THREE.Texture(poster); pt.colorSpace = THREE.SRGBColorSpace; pt.needsUpdate = true;
  u.uVid.value = pt; u.uHasVid.value = 1; c.vidW = poster.width; c.vidH = poster.height; setVidCrop(c);
  const v = document.createElement('video');
  v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto';
  for (const [src, type] of [[c.p.home.video, 'video/mp4'], [c.p.home.webm, 'video/webm']]) {   // the browser takes the first it can decode
    if (!src) continue;
    const s = document.createElement('source'); s.src = src; s.type = type; v.appendChild(s);
  }
  v.addEventListener('playing', () => {
    const vt = new THREE.VideoTexture(v); vt.colorSpace = THREE.SRGBColorSpace; vt.minFilter = THREE.LinearFilter;
    u.uVid.value = vt; u.uVidDec.value = 1; c.vidW = v.videoWidth; c.vidH = v.videoHeight; setVidCrop(c); pt.dispose();
  }, { once: true });
  c.video = v;
  if (loopsGo) v.play().catch(() => {}); else pendingLoops.push(v);
}
function setVidCrop(c) {
  if (!c.vidW) return;
  const u = c.mesh.material.uniforms, ia = c.vidW / c.vidH, ca = S.W / S.H;
  if (ia > ca) { u.uVidRepeat.value.set(ca / ia, 1); u.uVidOffset.value.set((1 - ca / ia) / 2, 0); } else { u.uVidRepeat.value.set(1, ia / ca); u.uVidOffset.value.set(0, (1 - ia / ca) / 2); }
}
let bakeT;
function rebakeAll() { clearTimeout(bakeT); bakeT = setTimeout(() => cards.forEach(c => c.img !== undefined && bake(c)), 150); }

// ---------------------------------------------------------------- floor: shader grid, the cards reflect in its lines
const FLOOR_VERT = /* glsl */`
uniform float uRun, uLeanA, uLeanW;
varying vec3 vWorld; varying float vFar;
float leanRamp(float s) { s = clamp(s, -1.0, 1.0); return s * (1.5 - 0.5 * s * s); }
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vFar = -wp.z / uRun;                                   // along the run, before the lean moves z
  wp.z += uLeanA * leanRamp(wp.x / uLeanW);              // the floor takes the strip's door lean: same ramp of world x, so both hinge as one object
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const FLOOR_FRAG = /* glsl */`
precision highp float;
uniform float uCell, uCellX, uRun, uGrid, uReflA, uReflSpread, uReflLX, uDimF;   // the reference's cells are wider than deep (~1.6:1)
uniform sampler2D uRefl; uniform mat4 uReflVP;
varying vec3 vWorld; varying float vFar;
void main(){
  float fade = 1.0 - smoothstep(0.2, 0.95, vFar);            // the reference's dissolve
  vec2 g = vec2(vWorld.x / uCellX, vFar * uRun / uCell);
  vec2 gf = abs(fract(g) - 0.5);
  vec2 gw = fwidth(g) * 1.1;                                 // ~1 px lines, like the reference
  vec2 lines = vec2(1.0) - smoothstep(vec2(0.0), gw, gf);
  float line = max(lines.x, lines.y);
  vec3 col = vec3(line * uGrid * fade);
  if (uReflA > 0.001) {
    vec3 wp = vWorld;
    wp.x -= (vWorld.x - uReflLX) * uReflSpread * abs(vFar);
    vec4 rp = uReflVP * vec4(wp, 1.0);
    vec2 ruv = (rp.xy / max(rp.w, 0.0001)) * 0.5 + 0.5;
    vec2 soft = smoothstep(vec2(0.0), vec2(0.1), ruv) * (vec2(1.0) - smoothstep(vec2(0.9), vec2(1.0), ruv));
    float ok = soft.x * soft.y;
    vec3 refl = texture2D(uRefl, ruv).rgb;
    float fall = exp(-((vFar > 0.0) ? vFar * 6.0 : -vFar * 2.2));
    col += refl * line * uReflA * fall * ok * fade;
  }
  gl_FragColor = vec4(col * uDimF, 1.0);
  #include <colorspace_fragment>
}`;
function makeFloor() {
  const mat = new THREE.ShaderMaterial({ vertexShader: FLOOR_VERT, fragmentShader: FLOOR_FRAG, depthWrite: false, depthTest: false, uniforms: {   // the floor must never occlude a card (the opening panel grows below floor level)
    uCell: { value: 1 }, uCellX: { value: 1 }, uRun: { value: 1 }, uLeanA: { value: 0 }, uLeanW: { value: 1 }, uGrid: { value: FLOOR.grid }, uReflA: { value: FLOOR.refl }, uReflSpread: { value: FLOOR.reflSpread },
    uReflLX: { value: 0 }, uDimF: { value: 1 }, uRefl: { value: null }, uReflVP: { value: new THREE.Matrix4() },
  } });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 96, 4), mat);   // subdivided across x so the lean bends it smoothly
  m.rotation.x = -Math.PI / 2; m.renderOrder = -1; m.frustumCulled = false;
  return m;
}
function renderReflection() {
  const my = S.floorY - FLOOR.reflGap * S.Hh;
  reflCam.fov = camera.fov; reflCam.aspect = camera.aspect; reflCam.updateProjectionMatrix();
  reflCam.position.set(camera.position.x, 2 * my - camera.position.y, camera.position.z);
  reflCam.lookAt(0, 2 * my, 0);
  reflCam.updateMatrixWorld();
  grid.visible = false;
  renderer.setRenderTarget(reflRT); renderer.render(scene, reflCam); renderer.setRenderTarget(null);
  grid.visible = true;
  const fu = grid.material.uniforms;
  fu.uRefl.value = reflRT.texture;
  fu.uReflVP.value.copy(reflCam.projectionMatrix).multiply(reflCam.matrixWorldInverse);
  fu.uReflLX.value = -S.Wh * FLOOR.reflLight;
}

// ---------------------------------------------------------------- scene
function initGL() {
  const canvas = $('#gl');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);
  camera.position.set(0, 0, CAMZ); camera.lookAt(0, 0, 0);
  grid = makeFloor(); scene.add(grid);
  reflRT = new THREE.WebGLRenderTarget(768, 432);   // NO MSAA here: two multisampled targets per frame cost 40 fps vs 105 on an AMD iGPU, and the reflection only shows in the grid lines
  reflCam = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);
  initPost();
  buildRing();
  resize();
  addEventListener('resize', resize);
  bindInput(canvas);
  last = performance.now();
  requestAnimationFrame(frame);   // the first frame compiles the shaders (200-300 ms on a laptop): the loader's hand starts writing after it
}

// world-space layout from the viewport: cards are sized like the reference's (fractions of the frustum at z = 0)
function layout() {
  const w = innerWidth, h = innerHeight;
  camera.aspect = w / h; camera.updateProjectionMatrix();
  S.Hh = Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * CAMZ;
  S.Wh = S.Hh * camera.aspect;
  const pxw = (2 * S.Wh) / w;
  S.W = Math.min(CARD.wvh * h, CARD.maxvw * w) * pxw; S.H = CARD.hvh * 2 * S.Hh;
  S.pitch = S.W + CARD.gapVh * h * pxw;
  S.L = S.N * S.pitch;
  S.D = S.Wh * SHEET.DEPTH;
  S.floorY = -S.H / 2 - FLOOR.drop * S.Hh;
  for (const c of cards) {
    if (c === openCard) continue;
    c.mesh.scale.set(S.W, S.H, 1);
    const u = c.mesh.material.uniforms;
    u.uAspect.value.set(S.W, S.H); u.uRadius.value = 0.055 * S.H;
    u.uWh.value = S.Wh; u.uLeanA.value = S.Wh * SHEET.DOOR; u.uDentH.value = SHEET.DENT * S.H;
    if (c.vid) setVidCrop(c);
  }
  rebakeAll();
  sizeLoop();
  if (typeof placeStory === 'function') placeStory();
  clearTimeout(planeT); planeT = setTimeout(() => { if (pplanes.length) buildPanelPlanes(); }, 150);   // text rasters depend on the layout
  // floor extent (reference: lip toward the camera, run x H toward the back, wide x W sideways)
  const run = FLOOR.run * S.Hh;
  const u = Math.min(CAMZ * (1 - Math.abs(S.floorY) / S.Hh) + S.Hh * FLOOR.lip, CAMZ * 0.8);
  grid.scale.set(S.Wh * 2 * FLOOR.wide, u + run, 1);
  grid.position.set(0, S.floorY, (u - run) / 2);
  grid.material.uniforms.uRun.value = run;
  grid.material.uniforms.uCell.value = FLOOR.cell * S.Hh;
  grid.material.uniforms.uCellX.value = FLOOR.cellX * S.Hh;
  grid.material.uniforms.uLeanA.value = S.Wh * SHEET.DOOR;
  grid.material.uniforms.uLeanW.value = S.Wh;
}

function buildRing() {
  for (const c of cards) { scene.remove(c.mesh); c.mesh.geometry.dispose(); c.tex?.dispose(); c.mesh.material.dispose(); }
  cards.length = 0;
  const L = items(); S.N = L.length;
  const geo = new THREE.PlaneGeometry(1, 1, 48, 12);
  L.forEach((p, i) => {
    const mesh = new THREE.Mesh(geo, cardMaterial());
    mesh.userData.i = i; mesh.frustumCulled = false;
    scene.add(mesh);
    const c = { i, x: 0, mesh, p, bb: null };
    cards.push(c);
    loadTex(c);
  });
  S.s = S.sT = 0; S.vel = 0;
  layout();
  placeCards();
}

function intro(style = 'fly') {
  if (RM) return;
  if (style === 'zoom') { gsap.from(camera.position, { z: CAMZ + 7, duration: 1.7, ease: 'expo.out' }); return; }                        // straight ahead, out of the depth behind the logo
  if (style === 'lift') { S.s = S.sT + 0.5 * S.pitch; S.vel = 0; gsap.from(camera.position, { y: S.Hh * 0.9, z: CAMZ + 0.6, duration: 1.1, ease: 'expo.out' }); return; }   // the strip rises with the curtain's edge (camera starts high, the scene low)
  if (style === 'split') { S.s = S.sT + 0.8 * S.pitch; S.vel = 0; gsap.from(camera.position, { z: CAMZ + 2, duration: 1.5, ease: 'expo.out' }); return; }   // revealed from the middle, settling in
  S.s = S.sT + 1.2 * S.pitch; S.vel = 0;           // the strip slides in through the spring (onto the card an address asked for, else the first)
  gsap.from(camera.position, { z: CAMZ + 2.5, duration: 1.8, ease: 'expo.out' });
}

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  if (sceneRT) { const db = renderer.getDrawingBufferSize(new THREE.Vector2()); sceneRT.setSize(db.x, db.y); }
  layout();
}

function placeCards() {
  for (const c of cards) {
    let x = c.i * S.pitch - S.s;
    x = ((x + S.L / 2) % S.L + S.L) % S.L - S.L / 2;    // wrap: the strip loops forever
    c.x = x;
    const u = c.mesh.material.uniforms;
    u.uV.value = S.V; u.uD.value = S.D * (1 + SHEET.DEPTH_V * S.V);
    if (held.has(c)) continue;
    c.mesh.position.set(x, 0, 0);
    c.mesh.visible = S.dim < 0.999 && Math.abs(x) < S.Wh + S.W;   // fade out with the dim, not a pop
    u.uDim.value = S.dim;
  }
}

let last = 0;
let framed = false;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
  if (!framed) { framed = true; requestAnimationFrame(() => { window.__framed = true; document.dispatchEvent(new Event('bitz:frame')); }); }   // the loader's hand waits for this
  if (RM) { S.s = S.sT; S.vel = 0; }
  else {
    // the reference's reel is an exponential ease-out (Lenis-style lerp): 26% / 49% / 59% of a card at 155 / 300 / 450 ms = tau 0.5 s;
    // while dragging it follows the hand tightly
    const tau = S.drag ? 0.12 : 0.5;
    const prev = S.s;
    const vmax = (S.drag ? 30 : 2.2) * S.pitch;            // speed ceiling: at most ~2 cards per second from the wheel, like the reference
    const step = (S.sT - S.s) * (1 - Math.exp(-dt / tau));
    S.s += clamp(step, -vmax * dt, vmax * dt);
    S.vel = (S.s - prev) / dt;
  }
  // speed value, modelled on the reference's trace: a wheel notch is a small impulse (0.15) that decays in ~150 ms and
  // stacks during a burst (5 fast notches -> ~0.5); a drag maps the pointer speed (hard drag -> ~0.6)
  S.vk *= Math.exp(-dt / 0.2);
  if (!S.drag) S.vd *= Math.exp(-dt / 0.2);
  S.V = RM ? 0 : Math.max(S.vk, S.vd);
  placeCards();
  syncPanelPlanes();

  const w = innerWidth, h = innerHeight;
  for (const c of cards) {
    if (!c.mesh.visible || held.has(c)) { c.bb = null; continue; }
    // project the card's corners through the same sheet math -> picking box
    const x0 = c.x - S.W / 2, x1 = c.x + S.W / 2, y0 = -S.H / 2, y1 = S.H / 2;
    const P = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => { sheetPoint(x, y, V3).project(camera); return [(V3.x * 0.5 + 0.5) * w, (-V3.y * 0.5 + 0.5) * h]; });
    c.bb = { l: Math.min(P[0][0], P[3][0]), r: Math.max(P[1][0], P[2][0]), t: Math.min(P[2][1], P[3][1]), b: Math.max(P[0][1], P[1][1]) };
  }
  if (DBG.refl) renderReflection();
  if (DBG.post) {
    stepPost(dt);
    renderer.setRenderTarget(sceneRT); renderer.render(scene, camera); renderer.setRenderTarget(null);
    renderer.render(postScene, postCam);
  } else renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
const DBG = window.__dbg = { refl: true, post: true };     // ablation switches for the lab's frame-rate probes
window.__setSamples = n => {                                // rebuild the offscreen targets with n MSAA samples (0 = off)
  const db = renderer.getDrawingBufferSize(new THREE.Vector2());
  sceneRT.dispose(); sceneRT = new THREE.WebGLRenderTarget(db.x, db.y, { depthBuffer: true, samples: n }); postMat.uniforms.u_scene.value = sceneRT.texture;
};

// ---------------------------------------------------------------- input
let snapT;
const pxToWorld = () => (2 * S.Wh) / innerWidth;
function snap(fling = 0) { S.sT = Math.round((S.sT + fling) / S.pitch) * S.pitch; }
function snapLater() { clearTimeout(snapT); snapT = setTimeout(() => snap(), 420); }   // free scroll, soft settle onto a card afterwards
function frontIndex() { let best = -1, bd = 1e9; for (const c of cards) { const d = Math.abs(c.x); if (d < bd) { bd = d; best = c.i; } } return best; }
function pick(e) {
  let best = -1, bd = 1e9;
  for (const c of cards) {
    if (!c.bb) continue;
    if (e.clientX >= c.bb.l && e.clientX <= c.bb.r && e.clientY >= c.bb.t && e.clientY <= c.bb.b) { const d = Math.abs(c.x); if (d < bd) { bd = d; best = c.i; } }
  }
  return best;
}
function setHover(i, canvas) {
  if (i === S.hover) return;
  const dur = RM ? 0 : 0.4;                   // measured on the reference: 0 -> 1 in ~250 ms, eased out
  if (S.hover >= 0 && cards[S.hover] && !held.has(cards[S.hover])) gsap.to(cards[S.hover].mesh.material.uniforms.uHover, { value: 0, duration: dur * 1.5, ease: 'power2.out' });
  S.hover = i;
  if (i >= 0) gsap.to(cards[i].mesh.material.uniforms.uHover, { value: 1, duration: dur, ease: 'power2.out' });
  canvas.classList.toggle('pt', i >= 0);
}
function bindInput(canvas) {
  let wheelAcc = 0, wheelT = 0;
  addEventListener('wheel', e => {                 // anywhere on the home page, not only over the canvas (the corner labels sit on top)
    if (S.open !== null || story.open || slist.open) return;
    e.preventDefault();
    // one mouse notch = half a card (the reference does a full card; Luka wanted two notches per card). Notch deltas differ by
    // mouse and OS (100 or 150 px here), so a notch is counted as an event, and trackpad crumbs accumulate to the same 40 px gate
    let d = e.deltaY + e.deltaX;
    if (e.deltaMode === 1) d *= 16; else if (e.deltaMode === 2) d *= innerHeight;
    const now = performance.now();
    if (now - wheelT > 400) wheelAcc = 0;          // a new gesture
    wheelAcc += d; wheelT = now;
    if (Math.abs(wheelAcc) < 40) return;
    const steps = Math.sign(wheelAcc) * Math.max(1, Math.min(3, Math.floor(Math.abs(wheelAcc) / 160)));   // a huge single delta (fast trackpad) is worth up to 3
    S.sT = clamp(S.sT + steps * 0.5 * S.pitch, S.s - 3 * S.pitch, S.s + 3 * S.pitch);   // never more than ~3 cards ahead of the strip, never dropped
    S.vk = Math.min(0.5, S.vk + 0.08);
    wheelAcc = 0;
  }, { passive: false });
  canvas.addEventListener('pointerdown', e => {
    if (S.open !== null || hole.open || story.open) return;
    S.drag = { x: e.clientX, s: S.sT, lx: e.clientX, v: 0, t: performance.now() };
    S.moved = 0;
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add('grab');
  });
  canvas.addEventListener('pointermove', e => {
    if (S.drag) {
      const dx = e.clientX - S.drag.x, now = performance.now(), dtp = Math.max(0.004, (now - S.drag.t) / 1000);
      S.moved = Math.max(S.moved, Math.abs(dx));
      S.sT = S.drag.s - dx * pxToWorld();
      const pxs = Math.abs(e.clientX - S.drag.lx) / dtp;
      S.vd += (Math.tanh(pxs / 1900) - S.vd) * 0.4;
      S.drag.v = e.clientX - S.drag.lx; S.drag.lx = e.clientX; S.drag.t = now;
    } else if (S.open === null && !hole.open && !story.open) setHover(pick(e), canvas);
  });
  const up = e => {
    if (!S.drag) return;
    const d = S.drag; S.drag = null; canvas.classList.remove('grab');
    if (S.moved < 5) { const i = pick(e); if (i >= 0) openProject(i); }
    else snap(-d.v * 6 * pxToWorld());
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', () => { if (!S.drag) setHover(-1, canvas); });
  addEventListener('keydown', e => {
    if (slist.open) { if (e.key === 'Escape') { if (globe?.focused) globe.unfocus(); else openList(false); } return; }
    if (story.open) { if (e.key === 'Escape') closeStory(); if (e.key === 'ArrowRight') showShot(story.g, story.i + 1); if (e.key === 'ArrowLeft') showShot(story.g, story.i - 1); return; }
    if (e.target.matches?.('input, textarea')) { if (e.key === 'Escape') e.target.blur(); return; }   // typing in the form: Escape leaves the field, arrows stay in the text
    if (e.key === 'Escape' && hole.open) return openHole(false);
    if (e.key === 'Escape' && S.open !== null) return closeProject();
    if (S.open !== null) { if (e.key === 'ArrowRight') switchProject(1); if (e.key === 'ArrowLeft') switchProject(-1); return; }
    if (e.key === 'ArrowRight') { S.sT += S.pitch; S.vk = Math.min(0.5, S.vk + 0.14); }
    if (e.key === 'ArrowLeft') { S.sT -= S.pitch; S.vk = Math.min(0.5, S.vk + 0.14); }
    if (e.key === 'Enter') { const i = frontIndex(); if (i >= 0) openProject(i); }
  });
}

// ---------------------------------------------------------------- phones: a looping card list driven by touch (reference: its mobile list is a
// WebGL loop with no page scroll). Every item sits at y0 in one long period and is placed at (y0 - scroll) wrapped into that period, so the list
// never ends; a drag follows the finger 1:1, a flick carries on with momentum and the scroll eases toward its target like the desktop strip.
// The stories row (shot bubbles) is the first item of the loop, so the bubbles scroll with the cards instead of floating over them.
const M = { s: 0, sT: 0, v: 0, drag: null, els: [], L: 1, H0: 0, on: false, last: 0, moved: 0, prevS: 0, amt: 0 };
// the scroll bulge (reference, measured mid-swipe at 390 x 664): while the list moves fast it bows toward the viewer in the middle of the
// screen - middle cards grow ~12 % (wider than the screen), cards near the top and bottom lean away into trapezoids - and it eases back flat
const BULGE = { z: 95, speed: 1000, rise: 12, fall: 3.5 };      // max push toward the viewer (px, at an 800 px perspective), speed scale (px/s), ease rates
const MGAP = 20, MTOP = 58;                          // gap between items; the list starts under the top labels
function buildStack() {
  const ul = $('#stack'), nav = $('#shotsNav');
  nav.remove(); ul.innerHTML = '';
  M.vio?.disconnect();
  M.vio = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) en.target.play().catch(() => {}); else en.target.pause(); }), { rootMargin: '10% 0px' });
  const row = document.createElement('li'); row.className = 'srow'; row.append(nav); ul.append(row);
  const list = items();
  const card = (p, i) => {
    const li = document.createElement('li'); li.className = 'mc'; li.dataset.i = i;
    // a card with a loop plays it over its image (the image stays as the poster until the first frame), only while the card is on screen
    const hm = p.home || {}, loop = hm.video || hm.webm ? `<video muted loop playsinline preload="none">${hm.video ? `<source src="${hm.video}" type="video/mp4">` : ''}${hm.webm ? `<source src="${hm.webm}" type="video/webm">` : ''}</video>` : '';
    li.innerHTML = `<button class="sc" type="button"><img src="${hm.img || p.cover}" alt="" decoding="async" onerror="this.remove()">${loop}<span class="nm"><b>${T(p).title}</b></span><i>&rarr;</i></button>`;
    const lv = li.querySelector('video');
    if (lv && !RM) { lv.addEventListener('playing', () => lv.classList.add('on'), { once: true }); M.vio.observe(lv); }
    li.firstElementChild.addEventListener('click', e => { if (M.moved > 8 || S.open !== null || hole.open || story.open) return; openProject(i, e.currentTarget.getBoundingClientRect()); });
    ul.append(li);
  };
  list.forEach(card);
  layoutStack();
  for (let k = 0; k < 4 && M.L < innerHeight + 2 * M.H0; k++) { list.forEach(card); layoutStack(); }   // short lists repeat so the loop never shows a hole
  if (!M.on) { M.on = true; M.last = performance.now(); requestAnimationFrame(stackFrame); bindStack(ul); }
  stackFrame(performance.now());
  setTimeout(dismissPre, 500);
}
function layoutStack() {
  let y = MTOP, H0 = 0;
  M.els = [...$('#stack').children].map(li => {
    const h = li.offsetHeight, e = { li, img: li.querySelector('.sc img'), vid: li.querySelector('.sc video'), y0: y, h };
    y += h + MGAP; H0 = Math.max(H0, h + MGAP); return e;
  });
  M.L = Math.max(1, y - MTOP); M.H0 = H0; M.dirty = true;
}
function stackFrame(now) {
  if (!S.mobile) return;
  const dt = Math.min(0.05, (now - M.last) / 1000 || 0.016); M.last = now;
  if (!M.drag) {
    M.sT += M.v * dt; M.v *= Math.exp(-dt * 2.6);                  // momentum after a flick
    if (Math.abs(M.v) < 2) M.v = 0;
    M.s += (M.sT - M.s) * (1 - Math.exp(-dt * 11));                 // eased follow, like Lenis
  }
  const vh = innerHeight, L = M.L, top = MTOP - M.H0;
  const raw = Math.abs(M.s - M.prevS) / dt; M.prevS = M.s;
  M.spd = Math.max(raw, (M.spd || 0) * Math.exp(-dt * 5));            // peak-hold: frames without a touch event between two moves do not read as a stop
  const want = RM ? 0 : 1 - Math.exp(-M.spd / BULGE.speed);
  M.amt += (want - M.amt) * (1 - Math.exp(-dt * (want > M.amt ? BULGE.rise : BULGE.fall)));
  if (M.amt < 0.002 && want < 0.002) M.amt = 0;
  if (!M.drag && !M.v && Math.abs(M.sT - M.s) < 0.05 && M.drawn === M.s && !M.amt && !M.dirty) { requestAnimationFrame(stackFrame); return; }   // at rest: nothing to redraw
  M.drawn = M.s; M.dirty = false;
  const Z = BULGE.z * M.amt;
  for (const e of M.els) {
    let y = e.y0 - M.s - top; y = ((y % L) + L) % L + top;          // wrap into [top, top + L)
    const u = (y + e.h / 2 - vh / 2) / vh;                          // card centre: -0.5 at the top edge of the screen, +0.5 at the bottom
    const z = Z * Math.cos(Math.PI * Math.max(-0.5, Math.min(0.5, u)));
    const tilt = Math.abs(u) < 0.5 ? Math.atan(-Z * Math.PI / vh * Math.sin(Math.PI * u)) * 180 / Math.PI : 0;   // follow the curve: top edge away near the top, bottom edge away near the bottom
    e.li.style.transform = Z ? `translate3d(0,${y.toFixed(2)}px,${z.toFixed(2)}px) rotateX(${tilt.toFixed(3)}deg)` : `translate3d(0,${y.toFixed(2)}px,0)`;
    const par = `translate3d(0,${(((y + e.h / 2) - vh / 2) * -0.06).toFixed(2)}px,0)`;   // slow image parallax inside the card (its loop moves with it)
    if (e.img) e.img.style.transform = par;
    if (e.vid) e.vid.style.transform = par;
  }
  requestAnimationFrame(stackFrame);
}
function bindStack(ul) {
  const locked = () => S.open !== null || hole.open || story.open || slist.open;
  ul.addEventListener('pointerdown', e => {
    if (locked() || (e.pointerType === 'mouse' && e.button !== 0)) return;
    M.drag = { y: e.clientY, s0: M.s, id: e.pointerId, pts: [[e.timeStamp, e.clientY]] }; M.v = 0; M.sT = M.s; M.moved = 0;
  });
  addEventListener('pointermove', e => {
    const d = M.drag; if (!d || e.pointerId !== d.id) return;
    const dy = e.clientY - d.y; M.moved = Math.max(M.moved, Math.abs(dy));
    M.s = M.sT = d.s0 - dy;
    d.pts.push([e.timeStamp, e.clientY]); if (d.pts.length > 6) d.pts.shift();   // the events' own times: a busy frame does not make a flick look like a stop
  });
  const end = e => {
    const d = M.drag; if (!d || e.pointerId !== d.id) return; M.drag = null;
    // flick speed from the finger's last ~120 ms of movement, if it was still moving when it lifted (a held, then lifted finger does not glide)
    const last = d.pts[d.pts.length - 1];
    if (M.moved > 8 && d.pts.length > 1 && e.timeStamp - last[0] < 100) {
      let first = d.pts.find(p => last[0] - p[0] < 120); if (first === last) first = d.pts[d.pts.length - 2];
      M.v = -((last[1] - first[1]) / Math.max(16, last[0] - first[0])) * 1000 * 0.95;   // px/s
    }
    setTimeout(() => { M.moved = 0; }, 0);
  };
  addEventListener('pointerup', end); addEventListener('pointercancel', end);
  ul.addEventListener('click', e => { if (M.moved > 8) { e.stopPropagation(); e.preventDefault(); } }, true);   // a drag is not a tap
  ul.addEventListener('wheel', e => { if (locked()) return; e.preventDefault(); M.sT += e.deltaY; }, { passive: false });
}
addEventListener('resize', () => { if (S.mobile && M.on) layoutStack(); });
// the card on screen nearest the middle (a project can appear twice in a repeated short list)
const stackEl = i => {
  const mid = b => { const r = b.getBoundingClientRect(); return Math.abs(r.y + r.height / 2 - innerHeight / 2); };
  return [...document.querySelectorAll(`#stack > li.mc[data-i="${i}"] .sc`)].sort((a, b) => mid(a) - mid(b))[0] || null;
};
const stackRect = i => stackEl(i)?.getBoundingClientRect();
// a copy of a card, fixed on top of everything at rect r, with a white wash layer (opening: the card grows and turns white)
function liftCard(el, r) {
  const g = el ? el.cloneNode(true) : document.createElement('div');
  g.classList.add('sc', 'lift'); g.removeAttribute('type'); g.setAttribute('aria-hidden', 'true'); g.style.visibility = '';
  g.insertAdjacentHTML('beforeend', '<span class="wash"></span>');
  setRect(g, r); document.body.append(g);
  return g;
}

// ---------------------------------------------------------------- panel
const panel = $('#panel'), ghost = $('#ghost'), dimEl = $('#dim'), hero = $('#pHero'), fades = panel.querySelectorAll('.fade');
const pr = $('#pScroll'), prc = $('#pContent'), spin = $('#ring'), slivers = [$('#prevP'), $('#nextP')];
const ringArc = spin.querySelector('.arc'), ringGho = spin.querySelector('.gho'), RING_C = 100.53;
// the gallery column loops (reference): a second copy, one viewport tall, follows the content, so Lenis' infinite range is exactly one period
// a gallery video marked "sound" in the admin starts silent (browsers allow no other autoplay) and carries this button; one video
// with sound at a time, and everything is silent again when the project closes. The loop's copies share the original's state.
const SND_BTN = '<button type="button" class="vsnd" aria-label="Sound" aria-pressed="false"><i class="on">&#9834;</i><i class="off">&#9834;&#824;</i></button>';
const origFigs = () => [...prc.querySelectorAll('figure.vid')].filter(f => !f.closest('.dup'));   // the originals in order: the cover video first, then the gallery
function soundVids() { return origFigs().map(f => f.querySelector('video')); }
function syncSound() {
  const vids = soundVids(), dup = prc.querySelector('.dup');
  for (const figs of [origFigs(), dup ? [...dup.querySelectorAll('figure.vid')] : []])
    figs.forEach((f, k) => f.querySelector('.vsnd')?.setAttribute('aria-pressed', String(!!vids[k] && !vids[k].muted)));
}
function muteAll() { soundVids().forEach(v => { v.muted = true; }); syncSound(); }
function buildLoop() {
  prc.querySelector('.dup')?.remove();
  if (S.mobile) return;
  const dup = document.createElement('div'); dup.className = 'dup';
  const hf = hero.closest('figure').cloneNode(true); hf.querySelector('img').removeAttribute('id'); hf.classList.add('in'); hf.querySelectorAll('video').forEach(v => { v.innerHTML = ''; });
  dup.append(hf, ...[...$('#pBody').children].map(n => { const c = n.cloneNode(true); if (c.tagName === 'FIGURE') c.classList.add('in'); c.querySelectorAll('video').forEach(v => { v.innerHTML = ''; }); return c; }));
  prc.appendChild(dup);
  sizeLoop(); syncSound();
}
function sizeLoop() {
  prc.style.setProperty('--pvh', pr.clientHeight + 'px');   // the form at the end of a project fills one screen, so the loop's copy of the top never shows beside it
  const dup = prc.querySelector('.dup'); if (!dup) return;
  const padTop = parseFloat(getComputedStyle(prc).paddingTop) || 0;
  dup.style.height = Math.max(0, pr.clientHeight - padTop) + 'px';   // minus .prc padding-top: total scroll range = one period + one viewport
}
function setRect(el, r) { el.style.left = r.x + 'px'; el.style.top = r.y + 'px'; el.style.width = r.width + 'px'; el.style.height = r.height + 'px'; }
function targetRect() {
  const w = innerWidth, h = innerHeight;
  return S.mobile ? { x: 20, y: 15, width: w - 40, height: h - 30 }                          // phones: the reference's sheet, 20 / 15 px in
                  : { x: w * 0.033, y: h * 0.0225, width: w * 0.934, height: h * 0.955 };   // 45/18 px at 1366x800, like the reference
}
function fill(p) {
  const t = T(p);
  $('#pTitle').textContent = t.title;
  $('#pBlurb').textContent = t.blurb;
  $('#pChips').innerHTML = (p.link ? `<li class="lnk"><a href="${p.link}" target="_blank" rel="noopener" aria-label="Open live project">&#8599;</a></li>` : '') +
    [kaDate(p.year), (lang === 'ge' && p.i18n?.ge?.client) || p.client, ...p.cats.map(kaCat)].filter(Boolean).map(t => `<li>${t}</li>`).join('');
  spin.classList.add('on');
  hero.onload = () => spin.classList.remove('on');
  hero.src = p.cover; hero.alt = t.title + ' cover';
  if (hero.complete) spin.classList.remove('on');
  const hf = hero.closest('figure'), cv = p.coverVideo;   // a cover video replaces the image in the figure; the image (still loaded) is its poster
  hf.querySelectorAll('video, .vsnd').forEach(n => n.remove());
  hf.classList.toggle('vid', !!cv); hero.style.display = cv ? 'none' : '';
  if (cv) hf.insertAdjacentHTML('beforeend', `<video muted loop playsinline preload="none" poster="${p.cover}">${cv.video ? `<source src="${cv.video}" type="video/mp4">` : ''}${cv.webm ? `<source src="${cv.webm}" type="video/webm">` : ''}</video>${cv.sound ? SND_BTN : ''}`);
  // the figure takes the video's shape once known (the cover image may be cut differently): its loop copy too, so the seam stays exact
  if (cv) hf.querySelector('video').addEventListener('loadedmetadata', e => { const v = e.target, ar = v.videoWidth + ' / ' + v.videoHeight; v.style.aspectRatio = ar; const d = prc.querySelector('.dup > figure:first-child video'); if (d) d.style.aspectRatio = ar; }, { once: true });
  // the collaborators (role + name, the name a link where there is one) sit at the end of the About block
  const cred = (p.credits || []).length ? `<ul class="cred">${p.credits.map(c => `<li><span>${(lang === 'ge' && c.role.ge) || c.role.en}</span>${c.link ? `<a href="${c.link}" target="_blank" rel="noopener">${c.name}</a>` : `<b>${c.name}</b>`}</li>`).join('')}</ul>` : '';
  $('#pBody').innerHTML =
    t.sections.map((s, k) => `<div class="txt">${s.h ? (p.story ? `<h2>${s.h}</h2>` : `<h3>${s.h}</h3>`) : ''}${(Array.isArray(s.t) ? s.t : [s.t]).map(x => `<p>${x}</p>`).join('')}${k === 0 ? cred : ''}</div>`).join('') +
    p.gallery.map(g => typeof g === 'string' ? `<figure><img src="${g}" alt="" loading="lazy"></figure>`
      : `<figure class="vid"><video muted loop playsinline preload="none"${g.poster ? ` poster="${g.poster}"` : ''}>${g.video ? `<source src="${g.video}" type="video/mp4">` : ''}${g.webm ? `<source src="${g.webm}" type="video/webm">` : ''}</video>${g.sound ? SND_BTN : ''}</figure>`).join('');
  fillAsk(p);
  buildLoop(); loopFree = false;
  pr.scrollTop = 0; panel.scrollTop = 0;
  if (lenis) { lenis.scrollTo(0, { immediate: true }); lastScroll = 0; }   // the seam detector starts from the top too
  // gallery images rise in as they enter
  io?.disconnect();
  io = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } }), { root: S.mobile ? panel : pr, rootMargin: '0px 0px -8% 0px' });
  $('#pBody').querySelectorAll('figure').forEach(f => (RM ? f.classList.add('in') : io.observe(f)));
  vio?.disconnect();
  vio = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) en.target.play().catch(() => {}); else en.target.pause(); }), { root: S.mobile ? panel : pr, rootMargin: '40% 0px' });
  prc.querySelectorAll('video').forEach(v => { if (!v.closest('.dup')) vio.observe(v); });
  if (panel.classList.contains('on')) buildPanelPlanes();      // needs the panel laid out; openProject builds after it sizes the panel
}

// ---------------------------------------------------------------- panel content as GL planes (the reference renders its inner page in WebGL,
// so the cursor trail touches images and text alike); the hidden DOM keeps the layout, the planes follow its rects every frame
let pplanes = [], ghosts = [], planeT = 0;      // ghosts: the previous project's planes riding out on its sheet during a prev/next switch
const planeGeo = new THREE.PlaneGeometry(1, 1, 1, 24);   // vertical segments: the planes bow with the sheet while the panel scrolls
const op = el => parseFloat(getComputedStyle(el).opacity) || 0;
function panelPlane(el, fader, clip, radius, group) {
  const mat = cardMaterial(true), u = mat.uniforms;
  mat.depthWrite = false;   // the planes overlap by a hairline and bow together: with depth writes the later one could lose by a rounding hair while scrolling and leave a light seam
  u.uP.value = 0; u.uShade.value = 0; u.uArrow.value = 0; u.uAlpha.value = 0;
  const mesh = new THREE.Mesh(planeGeo, mat); mesh.renderOrder = 12; mesh.frustumCulled = false; mesh.visible = false;
  scene.add(mesh);
  // k: entrance alpha, rise: entrance lift (px), ride: a card whose deviation from the panel pose carries this plane (content on a moving sheet)
  const p = { mesh, el, fader, clip, radius, group, img: null, k: 1, rise: 0, ride: null };
  pplanes.push(p); return p;
}
function buildPanelPlanes() {
  disposePanelPlanes();
  if (S.mobile || !renderer || !panel.classList.contains('on')) return;
  const vidSubs = [];   // per video (in #pBody order): the planes that show it, the original's and its copy's in the loop
  for (const el of prc.querySelectorAll('figure img, figure video')) {
    const p = panelPlane(el, el.closest('figure'), true, 0, 'img');   // square corners, like the reference's inner pages
    p.mesh.material.uniforms.uHardY.value = 1;                           // and hard top / bottom edges: touching images
    const apply = (tex, size) => { const u = p.mesh.material.uniforms; u.uMap.value = tex; u.uHasMap.value = 1; u.uMapVid.value = tex.isVideoTexture ? 1 : 0; p.img = size; };
    if (el.tagName === 'IMG') {
      new THREE.TextureLoader().load(el.getAttribute('src'), tex => { tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = renderer.capabilities.getMaxAnisotropy(); apply(tex, tex.image); });
      continue;
    }
    const inDup = !!el.closest('.dup'), i = [...prc.querySelectorAll('video')].filter(v => !!v.closest('.dup') === inDup).indexOf(el);
    if (inDup) { vidSubs[i]?.push(apply); continue; }
    const subs = vidSubs[i] = [apply], vsize = () => ({ width: el.videoWidth, height: el.videoHeight });
    if (el.__vt) { subs.forEach(f => f(el.__vt, vsize())); continue; }            // rebuilt (resize) while already playing
    const poster = el.getAttribute('poster');
    if (poster) new THREE.TextureLoader().load(poster, tex => { tex.colorSpace = THREE.SRGBColorSpace; if (!el.__vt) subs.forEach(f => f(tex, tex.image)); });
    el.addEventListener('playing', () => {
      const vt = new THREE.VideoTexture(el); vt.colorSpace = THREE.SRGBColorSpace; vt.minFilter = THREE.LinearFilter; el.__vt = vt;
      subs.forEach(f => f(vt, vsize()));
    }, { once: true });
  }
  // the text column is three planes (title, blurb, chips) so they can enter one after another, as the reference's do
  const groups = [[$('#pTitle'), 'title'], [$('#pBlurb'), 'blurb'], [$('#pChips'), 'chips'], ...[...prc.querySelectorAll('.txt')].map(el => [el, 'txt'])];
  for (const [el, group] of groups) {
    const p = panelPlane(el, null, group === 'txt', 0, group);
    p.isPl = group === 'chips';
    const tex = new THREE.CanvasTexture(rasterBlock(el));
    tex.colorSpace = THREE.SRGBColorSpace; tex.generateMipmaps = false; tex.minFilter = tex.magFilter = THREE.LinearFilter;
    p.mesh.material.uniforms.uMap.value = tex; p.mesh.material.uniforms.uHasMap.value = 1;
  }
  panel.classList.add('gl');
}
// the reference's page choreography (its "title at .25 / text at .35 / pills at .5" config, expo eases): images come with the sheet,
// then the title, the blurb and the chips rise in one after another
function enterPlanes(tl, at, D, ride) {
  for (const p of pplanes) {
    p.k = 0;
    if (p.group === 'img' || p.group === 'txt') { p.ride = ride || null; tl.to(p, { k: 1, duration: 0.6 * D, ease: 'power2.out' }, (at + 0.1) * D); continue; }
    const [t, dur, lift] = p.group === 'title' ? [0.25, 1.0, 28] : p.group === 'blurb' ? [0.35, 0.9, 22] : [0.5, 0.85, 18];
    p.rise = lift;
    tl.to(p, { k: 1, rise: 0, duration: dur * D, ease: 'expo.out' }, (at + t) * D);
  }
}
// rasterise a laid-out text block exactly as the browser wrapped it: backgrounds (chips) as rounded rects, then every word at its own DOM rect
function rasterBlock(el) {
  const R = el.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(R.width * dpr)); c.height = Math.max(1, Math.round(R.height * dpr));
  const x = c.getContext('2d'); x.scale(dpr, dpr);
  for (const e of el.querySelectorAll('*')) {
    const cs = getComputedStyle(e), bg = cs.backgroundColor;
    if (!bg || bg === 'transparent' || bg === 'rgba(0, 0, 0, 0)') continue;
    const r = e.getBoundingClientRect(), rad = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, r.height / 2, r.width / 2);
    x.fillStyle = bg; x.beginPath(); x.roundRect(r.left - R.left, r.top - R.top, r.width, r.height, rad); x.fill();
  }
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), range = document.createRange();
  let n;
  while ((n = walker.nextNode())) {
    const s = n.nodeValue; if (!s.trim()) continue;
    const cs = getComputedStyle(n.parentElement);
    x.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    x.fillStyle = cs.color; x.textBaseline = 'alphabetic';
    x.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
    const ascent = x.measureText('Hg').fontBoundingBoxAscent || parseFloat(cs.fontSize) * 0.8;
    const up = cs.textTransform === 'uppercase', re = /\S+/g;
    let m;
    while ((m = re.exec(s))) {
      range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length);
      const rr = range.getClientRects()[0]; if (!rr) continue;
      x.fillText(up ? m[0].toUpperCase() : m[0], rr.left - R.left, rr.top - R.top + ascent);
    }
    if (/underline/.test(cs.textDecorationLine) || n.parentElement.closest('a')) {   // links: one underline per line box, where the DOM would draw it
      const fs = parseFloat(cs.fontSize), off = parseFloat(cs.textUnderlineOffset) || fs * 0.16, th = Math.max(1, parseFloat(cs.textDecorationThickness) || 1);
      x.fillStyle = (cs.textDecorationColor && cs.textDecorationColor !== 'currentcolor') ? cs.textDecorationColor : cs.color;
      range.setStart(n, 0); range.setEnd(n, s.length);
      const seen = new Set();
      for (const lr of range.getClientRects()) { const key = Math.round(lr.top) + ':' + Math.round(lr.left); if (seen.has(key) || lr.width < 1) continue; seen.add(key);
        x.fillRect(lr.left - R.left, lr.top - R.top + ascent + off, lr.width, th); }
    }
  }
  return c;
}
function disposePlane(p) { scene.remove(p.mesh); p.mesh.material.uniforms.uMap.value?.dispose(); p.mesh.material.dispose(); gsap.killTweensOf(p); }
function disposePanelPlanes() {
  for (const p of pplanes) disposePlane(p);
  pplanes = []; panel.classList.remove('gl'); clearPills();
}
function disposeGhosts() { for (const p of ghosts) disposePlane(p); ghosts = []; }
function syncPanelPlanes() {
  if (openCard) { const ou = openCard.mesh.material.uniforms; ou.uBulgeA.value = bulge; ou.uBulgeH.value = S.Hh; }   // the white sheet bows with the scroll speed, its content with it
  if (!pplanes.length && !ghosts.length) return;
  const prR = pr.getBoundingClientRect();
  const yTop = -((prR.top / innerHeight) * 2 - 1) * S.Hh, yBot = -((prR.bottom / innerHeight) * 2 - 1) * S.Hh;
  const pOp = op(panel), prOp = op(pr), plOp = op(panel.querySelector('.pl')), pxw = pxToWorld();
  const R = worldRect(targetRect());                                    // the panel pose, which a riding sheet deviates from
  for (const p of ghosts.length ? [...pplanes, ...ghosts] : pplanes) {
    const r0 = p.frozen || p.el.getBoundingClientRect(), u = p.mesh.material.uniforms;
    if (r0.width < 2 || u.uHasMap.value < 0.5 || p.k <= 0.001 || (p.clip && (r0.bottom < prR.top - 2 || r0.top > prR.bottom + 2))) { p.mesh.visible = false; continue; }
    const r = p.img && !p.frozen ? { x: r0.x, y: r0.y - IMG_BLEED, width: r0.width, height: r0.height + 2 * IMG_BLEED, top: r0.top - IMG_BLEED, bottom: r0.bottom + IMG_BLEED, left: r0.left, right: r0.right } : r0;
    const w = worldRect(r);
    let k = 1, dx = 0, dy = 0, dim = 0;
    if (p.ride) {                                                        // carried by a sheet that is sliding / scaling toward or away from the panel pose
      const rm = p.ride.mesh; k = rm.scale.x / R.sx; dx = rm.position.x - R.x; dy = rm.position.y - R.y; dim = p.ride.mesh.material.uniforms.uDim.value;
    }
    p.mesh.position.set(R.x + dx + (w.x - R.x) * k, R.y + dy + (w.y - R.y) * k + p.rise * pxw, 0.002);
    p.mesh.scale.set(w.sx * k, w.sy * k, 1);
    u.uAspect.value.set(w.sx * k, w.sy * k); u.uRadius.value = p.radius * pxw * k; u.uDim.value = dim;
    u.uBulgeA.value = bulge * (p.img ? IMG_BULGE : 1); u.uBulgeH.value = S.Hh; u.uBulgeOwn.value = p.img && p.clip ? bulge * IMG_OWN : 0;
    if (p.isPl && !p.frozen) syncPills(r, w, u);
    if (p.clip) u.uClipY.value.set(R.y + dy + (yBot - R.y) * k, R.y + dy + (yTop - R.y) * k);
    u.uAlpha.value = (p.frozen ? p.fop : p.fader ? op(p.fader) : 1) * (p.clip ? prOp : plOp) * pOp * p.k;
    const im = p.img;
    if (im) { const ia = im.width / im.height, ca = w.sx / w.sy;
      if (ia > ca) { u.uRepeat.value.set(ca / ia, 1); u.uOffset.value.set((1 - ca / ia) / 2, 0); } else { u.uRepeat.value.set(1, ia / ca); u.uOffset.value.set(0, (1 - ia / ca) / 2); } }
    p.mesh.visible = true;
  }
}
// chip hover (the reference's pills): hit-test the hidden chips by rect, tween a hover value per chip (in 0.7 s expo, out 0.5 s expo),
// keep the pointer position so the disc and the lens follow it; two slots so a chip can fade out while its neighbour fades in
const pills = [null, null];
let pillNow = null;
function pillFor(li) {              // a free slot, else the one that has faded the furthest
  let slot = pills.findIndex(p => !p);
  if (slot < 0) slot = pills[0].hover <= pills[1].hover ? 0 : 1;
  if (pills[slot]) gsap.killTweensOf(pills[slot]);
  const p = { el: li, hover: 0, px: 0, py: 0, lx: 0, ly: 0, round: li.classList.contains('lnk') };
  pills[slot] = p; return p;
}
function hoverPills(x, y) {
  let hit = null;
  if (S.open !== null && !S.mobile && pplanes.length) {
    for (const li of panel.querySelectorAll('#pChips li')) {
      const r = li.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) { hit = li; break; }
    }
  }
  if (hit && pillNow?.el === hit) { pillNow.px = x; pillNow.py = y; return; }
  if (pillNow) { gsap.to(pillNow, { hover: 0, duration: RM ? 0 : 0.5, ease: 'expo.out', overwrite: 'auto' }); pillNow = null; }
  if (hit) {
    const p = pillFor(hit); p.px = x; p.py = y; pillNow = p;
    const r = hit.getBoundingClientRect(); p.lx = (x - (r.left + r.width / 2)) * 0.33; p.ly = (y - (r.top + r.height / 2)) * 0.33;
    gsap.to(p, { hover: 1, duration: RM ? 0 : 0.7, ease: 'expo.out', overwrite: 'auto' });
  }
}
addEventListener('pointermove', e => hoverPills(e.clientX, e.clientY));
// per frame: the hovered chips' rects, in the .pl plane's own units (world, origin bottom-left), into the plane's uniforms
function syncPills(R, w, u) {
  const k = w.sx / R.width, dt = gsap.ticker.deltaRatio(60) / 60;
  for (let i = 0; i < 2; i++) {
    const p = pills[i], A = u.uPillA.value[i];
    if (!p || p.hover < 0.001 || !p.el.isConnected) { A.set(0, 0); continue; }
    const r = p.el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const f = 1 - Math.exp(-11 * dt);                                              // the lens follows the pointer at the reference's rate
    p.lx += ((p.px - cx) * 0.33 - p.lx) * f; p.ly += ((p.py - cy) * 0.33 - p.ly) * f;
    const rad = Math.min(parseFloat(getComputedStyle(p.el).borderRadius) || 0, r.height / 2, r.width / 2);
    const corner = Math.hypot(r.width / 2 - rad, r.height / 2 - rad) + rad;        // disc radius: past the far corner from the lens centre
    const disc = corner + Math.hypot(p.lx, p.ly) + (p.round ? 0 : 0.1 * Math.max(r.width, r.height) * 0.5);
    u.uPillBox.value[i].set((cx - R.left) * k, (R.bottom - cy) * k, r.width / 2 * k, r.height / 2 * k);
    u.uPillDisc.value[i].set((cx + p.lx - R.left) * k, (R.bottom - cy - p.ly) * k, disc * k, rad * k);
    A.set(p.hover, p.round ? 0 : 1);
  }
}
function clearPills() { for (const p of pills) if (p) gsap.killTweensOf(p); pills[0] = pills[1] = null; pillNow = null; }
window.__pills = pills; window.__pplanes = () => pplanes; window.__bulge = () => bulge; window.__lenis = () => lenis; window.__loopFree = () => loopFree;

// panel scroll: Lenis on the gallery column, but it listens on the whole panel, so the wheel works over the text column too (like the reference)
let bulge = 0, lastScroll = 0;
const IMG_BULGE = 1;   // measured on the reference mid-scroll: image edges bow exactly as much as the sheet's (the trace's larger value belongs elsewhere)
const IMG_OWN = 2;     // and the gallery column bends sideways as one as well (Luka, 2026-11-17: the reference's images bend while scrolling): its edges curve by about as much as the sheet's
const IMG_BLEED = 0.75;   // px: gallery planes overlap their neighbours by a hairline, so touching images never show a seam
function startLenis() {
  if (S.mobile || RM || !window.Lenis) return;
  lenis = new Lenis({ wrapper: pr, content: prc, eventsTarget: panel, lerp: 0.1, smoothWheel: true, infinite: !!prc.querySelector('.dup'),
    // before the first pass through the loop an upward gesture stops at the top instead of wrapping to the end of the project
    virtualScroll: ({ deltaY, event }) => {
      if (loopFree || deltaY >= 0 || lenis.targetScroll + deltaY >= 0) return true;
      event.preventDefault();
      if (lenis.targetScroll > 0) lenis.scrollTo(0, { programmatic: false });
      return false;
    } });
  lastScroll = 0; let lastProg = 0;
  lenis._raf = (t, dms) => {
    lenis.raf(t * 1000);
    // the sheet's bow follows the scroll speed (reference setScroll: i = tanh(v / 900 px/s), bulge = i|i| x 0.22 x frustum half-height)
    const dt = Math.min(0.05, (dms || 16.7) / 1000), sc = lenis.scroll ?? 0, lim = lenis.limit || 1;   // lenis.scroll is the wrapped value; animatedScroll only wraps once the motion ends
    let dsc = sc - lastScroll; if (Math.abs(dsc) > lim / 2) dsc -= Math.sign(dsc) * lim;   // the loop's seam is not a jump
    if (!loopFree && ((lastScroll > lim / 2 && sc - lastScroll < -lim / 2) || lenis.animatedScroll >= lim)) loopFree = true;   // the seam passed going down: from here the gallery scrolls either way
    const v = dsc / dt; lastScroll = sc;
    // progress ring: the arc fills over one period; at the seam the full ring fades out as the new one starts (reference "rings")
    if (!spin.classList.contains('on')) {
      const prog = clamp(sc / lim, 0, 1);
      if (Math.abs(prog - lastProg) > 0.5) {
        ringGho.style.strokeDashoffset = RING_C * (1 - lastProg);
        gsap.fromTo(ringGho, { opacity: 1 }, { opacity: 0, duration: 0.45, ease: 'power2.out', overwrite: true });
      }
      ringArc.style.strokeDashoffset = RING_C * (1 - prog); lastProg = prog;
    }
    const i = Math.tanh(v / 4700);                     // 4700 (not the reference's 900, whose velocity is in other units): one 300 px notch peaks at ~2.75% of Hh, as in the reference trace
    const raw = i * Math.abs(i) * 0.15 * S.Hh;       // reference 0.22; Luka: "good but too much, a little more subtle"
    // never into the side sheets (23 px gap): the mid-height edge may travel at most 19 px, so cap the depth that perspective turns into that width
    const T = targetRect(), m = 19 / (T.width / 2), cap = CAMZ * m / (1 + m);
    const target = cap * Math.tanh(raw / cap);
    bulge += (target - bulge) * (1 - Math.exp(-dt / 0.06));
  };
  gsap.ticker.add(lenis._raf);
}
function stopLenis() {
  if (!lenis) return;
  gsap.ticker.remove(lenis._raf); lenis.destroy(); lenis = null; bulge = 0;
}
// world transform that makes a unit plane fill rect T (px) on the z = 0 plane
function worldRect(T) {
  return {
    x: ((T.x + T.width / 2) / innerWidth * 2 - 1) * S.Wh,
    y: -((T.y + T.height / 2) / innerHeight * 2 - 1) * S.Hh,
    sx: (T.width / innerWidth) * 2 * S.Wh, sy: (T.height / innerHeight) * 2 * S.Hh,
  };
}
function placeAsPanel(c, T) {
  const r = worldRect(T), u = c.mesh.material.uniforms;
  c.mesh.position.set(r.x, r.y, 0); c.mesh.scale.set(r.sx, r.sy, 1);
  u.uP.value = 0; u.uWhite.value = 1; u.uDim.value = 0; u.uHover.value = 0; u.uAspect.value.set(r.sx, r.sy);
  u.uBulgeH.value = S.Hh;
  c.mesh.renderOrder = 10; c.mesh.visible = true;
}
function restoreCard(c) {
  const u = c.mesh.material.uniforms;
  c.mesh.scale.set(S.W, S.H, 1); u.uP.value = 1; u.uWhite.value = 0; u.uAspect.value.set(S.W, S.H);
  u.uDim.value = S.dim; u.uHover.value = 0; u.uBulgeA.value = 0; u.uBulgeH.value = 0;
  c.mesh.renderOrder = 0;
}
const slotX = c => { let x = c.i * S.pitch - S.s; return ((x + S.L / 2) % S.L + S.L) % S.L - S.L / 2; };
function sideCards(i) { const L = cards.length; return L < 3 ? {} : { prev: cards[(i - 1 + L) % L], next: cards[(i + 1) % L] }; }
function sidePose(r, dir) {                  // a side sheet sits beside the panel with a 23 px gap, 81% of its size
  const gap = 0.0327 * innerHeight * pxToWorld();   // 23 px at 703 tall, scaling with the viewport like the reference's gaps
  return { x: dir * (r.sx / 2 + SIDE_SCALE * r.sx / 2 + gap), y: r.y, sx: SIDE_SCALE * r.sx, sy: SIDE_SCALE * r.sy };
}
// tween a card to a pose on the panel row (position, size, sheet off, white wash, dim)
function toPose(tl, c, pose, { white = 1, dim = 0, order = 5, dur = 1, at = 0, D = 1, ease = 'expo.out' } = {}) {
  const u = c.mesh.material.uniforms;
  c.mesh.renderOrder = order; c.mesh.visible = true; held.add(c);
  tl.to(c.mesh.position, { x: pose.x, y: pose.y, z: 0, duration: dur * D, ease }, at * D)
    .to(c.mesh.scale, { x: pose.sx, y: pose.sy, duration: dur * D, ease, onUpdate: () => u.uAspect.value.set(c.mesh.scale.x, c.mesh.scale.y) }, at * D)
    .to(u.uP, { value: 0, duration: 0.7 * D, ease: 'expo.out' }, at * D)
    .to(u.uHover, { value: 0, duration: 0.3 * D }, at * D)
    .to(u.uWhite, { value: white, duration: 0.5 * D, ease: 'power3.out' }, (at + 0.1) * D)
    .to(u.uDim, { value: dim, duration: 0.6 * D, ease: 'power2.out' }, (at + 0.1) * D);
}
// tween a card back to its slot on the strip
function toSlot(tl, c, { at = 0.05, D = 1 } = {}) {
  const u = c.mesh.material.uniforms;
  tl.to(c.mesh.position, { x: slotX(c), y: 0, z: 0, duration: 1.0 * D, ease: 'expo.inOut' }, at * D)
    .to(c.mesh.scale, { x: S.W, y: S.H, duration: 1.0 * D, ease: 'expo.inOut', onUpdate: () => u.uAspect.value.set(c.mesh.scale.x, c.mesh.scale.y) }, at * D)
    .to(u.uP, { value: 1, duration: 0.9 * D, ease: 'power2.inOut' }, (at + 0.1) * D)
    .to(u.uWhite, { value: 0, duration: 0.5 * D, ease: 'power1.out' }, (at + 0.15) * D)
    .to(u.uDim, { value: 0, duration: 0.6 * D }, (at + 0.25) * D);
}

let busy = false;
async function openProject(i, fromRect) {
  if (busy || S.open !== null) return; busy = true;
  const p = items()[i];
  S.open = i;
  syncUrl();
  fill(p);
  const T = targetRect();
  const D = RM ? 0 : 1;
  document.body.classList.add('lock');

  if (S.mobile) {                                   // phones: the card itself lifts out and grows into the sheet (reference)
    const el = stackEl(i); if (el) el.style.visibility = 'hidden';
    const g = liftCard(el, fromRect || el?.getBoundingClientRect());
    panel.classList.add('on'); setRect(panel, T); panel.style.opacity = 0; panel.scrollTop = 0; pr.scrollTop = 0;   // reset once shown (see the desktop branch)
    const parts = [$('#pTitle'), $('#pBlurb'), $('#pChips'), ...$('#pContent').children].filter(Boolean).slice(0, 5);
    gsap.set(fades, { opacity: 1 }); gsap.set(parts, { opacity: 0, y: 18 });
    dimEl.style.pointerEvents = 'auto';
    const tl = gsap.timeline({ onComplete: () => { g.remove(); if (el) el.style.visibility = ''; busy = false; if (items().length > 1) slivers.forEach(s => s.classList.add('on')); } });
    tl.to(g, { left: T.x, top: T.y, width: T.width, height: T.height, borderRadius: 15, duration: 0.8 * D, ease: 'expo.out' }, 0)
      .to(g.querySelectorAll('.nm, i'), { opacity: 0, duration: 0.18 * D }, 0)
      .to(g.querySelector('img'), { scale: 1.08, duration: 0.8 * D, ease: 'expo.out' }, 0)
      .to(g.querySelector('.wash'), { opacity: 1, duration: 0.42 * D, ease: 'power2.inOut' }, 0.1 * D)       // the image washes to white as it grows
      .to(dimEl, { opacity: 0.62, duration: 0.6 * D }, 0)
      .to('.nav', { opacity: 0, duration: 0.3 * D }, 0)
      .set(panel, { opacity: 1 }, 0.52 * D)
      .to(g, { opacity: 0, duration: 0.15 * D }, 0.56 * D)
      .to(parts, { opacity: 1, y: 0, duration: 0.65 * D, ease: 'power3.out', stagger: 0.06 }, 0.5 * D)
      .fromTo('#close', { scale: 0, rotation: -90 }, { scale: 1, rotation: 0, duration: 0.55 * D, ease: 'back.out(2)' }, 0.62 * D);
    if (RM) tl.progress(1);
    return;
  }
  // desktop (measured on the reference): the card grows into the white panel (sheet expo.out 0.7 s, white power3.out 0.5 s from 0.13 s);
  // prev/next wash to grey, scale up and park beside it as side sheets; the rest of the strip fades; content shows at ~1.0 s
  const c = cards[i]; openCard = c;
  if (S.hover >= 0) setHover(-1, $('#gl'));
  const r = worldRect(T);
  panel.classList.add('on'); setRect(panel, T); panel.style.opacity = 0; gsap.set(fades, { opacity: 1, x: 0 });
  pr.scrollTop = 0; panel.scrollTop = 0;             // now that the panel is shown: a reset while it was hidden is ignored, and the browser would bring back the last position (Luka: a reopened project must start at the top)   // the GL planes do their own entrance
  sizeLoop();                                        // the panel has its size now
  buildPanelPlanes();
  startLenis();
  sides = sideCards(i);
  const tl = gsap.timeline({ onComplete: () => { busy = false; slivers.forEach(s => s.classList.add('on')); } });
  toPose(tl, c, { x: r.x, y: r.y, sx: r.sx, sy: r.sy }, { white: 1, dim: 0, order: 10, D });
  if (sides.prev) toPose(tl, sides.prev, sidePose(r, -1), { white: 1, dim: SIDE_DIM, D });
  if (sides.next) toPose(tl, sides.next, sidePose(r, 1), { white: 1, dim: SIDE_DIM, D });
  tl.to(S, { dim: 1, duration: 0.5 * D, ease: 'power2.out' }, 0)
    .to(grid.material.uniforms.uDimF, { value: 0, duration: 0.5 * D }, 0)
    .to('.nav', { opacity: 0, duration: 0.4 * D }, 0)
    .to(panel, { opacity: 1, duration: 0.3 * D }, 0.85 * D)
    .fromTo('#close', { scale: 0, rotation: -90 }, { scale: 1, rotation: 0, duration: 0.6 * D, ease: 'back.out(2)' }, 1.05 * D);
  enterPlanes(tl, 0.75, D, null);                     // images at ~0.85 s, title 1.0, blurb 1.1, chips 1.25 (content shows at ~1 s like the reference)
  if (RM) tl.progress(1);
}

function closeProject() {
  if (busy || S.open === null) return; busy = true;
  const i = S.open, D = RM ? 0 : 1;
  slivers.forEach(s => s.classList.remove('on'));
  const done = () => {
    disposePanelPlanes(); disposeGhosts(); muteAll();
    panel.classList.remove('on'); panel.style.opacity = ''; ghost.style.opacity = 0;
    document.body.classList.remove('lock'); dimEl.style.pointerEvents = 'none';
    if (openCard) { restoreCard(openCard); openCard = null; }
    S.open = null; busy = false;
  };
  S.open = null; syncUrl(); S.open = i;              // the address goes back to the list as soon as the panel starts closing

  if (S.mobile) {                                   // phones: the sheet turns back into the card (white -> image) and lands in its slot
    const T = targetRect(), el = stackEl(i), src = el?.getBoundingClientRect();
    const onScreen = src && src.bottom > 0 && src.top < innerHeight;
    const parts = [$('#pTitle'), $('#pBlurb'), $('#pChips'), ...$('#pContent').children].filter(Boolean);
    const tl = gsap.timeline({ onComplete: () => { gsap.set(parts, { clearProps: 'opacity,transform' }); done(); } });
    tl.to(parts, { opacity: 0, y: -10, duration: 0.2 * D, ease: 'power2.in' }, 0)
      .to('#close', { scale: 0, rotation: 90, duration: 0.3 * D, ease: 'power2.in' }, 0)
      .to(dimEl, { opacity: 0, duration: 0.7 * D }, 0.15 * D)
      .to('.nav', { opacity: 1, duration: 0.5 * D }, 0.35 * D);
    if (onScreen) {
      const g = liftCard(el, T, true);
      gsap.set(g, { opacity: 0, borderRadius: 15 }); gsap.set(g.querySelectorAll('.nm, i'), { opacity: 0 }); gsap.set(g.querySelector('.wash'), { opacity: 1 }); gsap.set(g.querySelector('img'), { scale: 1.08 });
      el.style.visibility = 'hidden';
      tl.set(g, { opacity: 1 }, 0.2 * D).set(panel, { opacity: 0 }, 0.21 * D)
        .to(g, { left: src.x, top: src.y, width: src.width, height: src.height, borderRadius: 20, duration: 0.75 * D, ease: 'expo.inOut' }, 0.21 * D)
        .to(g.querySelector('img'), { scale: 1, duration: 0.75 * D, ease: 'expo.inOut' }, 0.21 * D)
        .to(g.querySelector('.wash'), { opacity: 0, duration: 0.4 * D, ease: 'power2.inOut' }, 0.45 * D)
        .to(g.querySelectorAll('.nm, i'), { opacity: 1, duration: 0.25 * D }, 0.8 * D)
        .add(() => { el.style.visibility = ''; g.remove(); }, 0.98 * D);
    } else {
      tl.to(panel, { opacity: 0, y: 30, duration: 0.45 * D, ease: 'power2.in', onComplete: () => gsap.set(panel, { y: 0 }) }, 0.15 * D);
    }
    if (RM) tl.progress(1);
    return;
  }
  stopLenis();
  const c = openCard;
  S.open = -1;                                        // not null yet: input stays locked while the strip comes back
  const release = [c, ...Object.values(sides)];
  const tl = gsap.timeline({ onComplete: () => { for (const x of release) { restoreCard(x); held.delete(x); } sides = {}; done(); } });
  tl.to(fades, { opacity: 0, duration: 0.2 * D }, 0)
    .to('#close', { scale: 0, rotation: 90, duration: 0.3 * D, ease: 'power2.in' }, 0)
    .to(panel, { opacity: 0, duration: 0.25 * D }, 0.05 * D);
  for (const x of release) toSlot(tl, x, { D });
  tl.to(S, { dim: 0, duration: 0.8 * D, ease: 'power2.out' }, 0.25 * D)
    .to(grid.material.uniforms.uDimF, { value: 1, duration: 0.8 * D }, 0.25 * D)
    .to('.nav', { opacity: 1, duration: 0.5 * D }, 0.4 * D);
  if (RM) tl.progress(1);
}

// prev / next while a project is open (the slivers at the edges, or arrow keys)
function switchProject(dir) {
  if (S.mobile) {                                     // phones: the content slides out, the next project's slides in (the sheet stays)
    if (busy || S.open === null || S.open < 0) return; busy = true;
    const L = items(), N = L.length, ni = (S.open + dir + N) % N, D = RM ? 0 : 1;
    gsap.timeline({ onComplete: () => { busy = false; } })
      .to(panel, { opacity: 0, x: -dir * 28, duration: 0.25 * D, ease: 'power2.in' })
      .add(() => { S.open = ni; syncUrl(false); fill(L[ni]); gsap.set(fades, { opacity: 1 }); })
      .fromTo(panel, { x: dir * 28 }, { opacity: 1, x: 0, duration: 0.5 * D, ease: 'power3.out' });
    return;
  }
  if (busy || S.open === null || !sides.next) return; busy = true;
  const L = items(), N = L.length, ni = (S.open + dir + N) % N, D = RM ? 0 : 1;
  const T = targetRect(), r = worldRect(T);
  const old = openCard, incoming = dir > 0 ? sides.next : sides.prev, outgoing = dir > 0 ? sides.prev : sides.next;
  const fresh = cards[(ni + dir + N) % N];
  S.s = S.sT = ni * S.pitch; S.vel = 0;             // park the strip on the new project, so closing lands there
  const tl = gsap.timeline({ onComplete: () => { busy = false; } });
  // the whole row slides one step (reference: settled in ~0.5 s): old panel becomes a side sheet with its content still on it,
  // the clicked side becomes the panel with its images on board, the far side leaves, a fresh one arrives from beyond the edge
  const SW = 0.6;
  toPose(tl, old, sidePose(r, -dir), { white: 1, dim: SIDE_DIM, order: 5, dur: SW, D });
  toPose(tl, incoming, { x: r.x, y: r.y, sx: r.sx, sy: r.sy }, { white: 1, dim: 0, order: 10, dur: SW, D });
  if (outgoing && outgoing !== fresh) {
    const far = sidePose(r, -dir), u = outgoing.mesh.material.uniforms;
    tl.to(outgoing.mesh.position, { x: far.x * 2.2, duration: SW * D, ease: 'expo.out' }, 0)
      .to(u.uDim, { value: 1, duration: 0.35 * D }, 0)
      .add(() => { restoreCard(outgoing); held.delete(outgoing); outgoing.mesh.visible = false; }, SW * D);
  }
  if (fresh !== old && fresh !== incoming) {
    const p = sidePose(r, dir), u = fresh.mesh.material.uniforms;
    fresh.mesh.position.set(p.x * 2.2, p.y, 0); fresh.mesh.scale.set(p.sx, p.sy, 1);
    u.uAspect.value.set(p.sx, p.sy); u.uWhite.value = 1; u.uDim.value = 1; u.uP.value = 0;
    toPose(tl, fresh, p, { white: 1, dim: SIDE_DIM, order: 5, dur: SW, D });
  }
  sides = dir > 0 ? { prev: old, next: fresh } : { prev: fresh, next: old };
  openCard = incoming; S.open = ni;
  syncUrl(false);                                     // prev / next replaces the address (back still returns to the list)
  // the old content rides out on the old sheet and fades; the new content is built now and enters with the reference's stagger
  disposeGhosts();
  ghosts = pplanes; pplanes = [];
  for (const g of ghosts) {                            // frozen at their last layout: fill() is about to swap the DOM under them
    g.frozen = g.el.getBoundingClientRect(); g.fop = g.fader ? op(g.fader) : 1; g.ride = old;
    tl.to(g, { k: 0, duration: 0.35 * D, ease: 'power1.out' }, 0.05 * D);
  }
  tl.add(() => disposeGhosts(), (SW + 0.05) * D);
  fill(L[ni]);
  enterPlanes(tl, 0, D, incoming);
  tl.add(() => { for (const p of pplanes) p.ride = null; }, SW * D);   // landed: the planes follow the panel rects directly again
  if (RM) tl.progress(1);
}
// hovering a side sheet lifts its wash a little
for (const [el, key] of [[slivers[0], 'prev'], [slivers[1], 'next']]) {
  el.addEventListener('pointerenter', () => sides[key] && gsap.to(sides[key].mesh.material.uniforms.uDim, { value: 0.5, duration: 0.4, ease: 'power2.out' }));
  el.addEventListener('pointerleave', () => sides[key] && gsap.to(sides[key].mesh.material.uniforms.uDim, { value: SIDE_DIM, duration: 0.5, ease: 'power2.out' }));
}
$('#close').addEventListener('click', closeProject);
dimEl.addEventListener('click', closeProject);
$('#prevP').addEventListener('click', () => switchProject(-1));
$('#nextP').addEventListener('click', () => switchProject(1));

// ---------------------------------------------------------------- close button, measured on the reference: a light pill grows from the centre
// in ~350 ms (eased out) while the mark slides out and a new one slides in ~60 ms behind; everything returns in ~300 ms
function bindCloseFx(b) {
  const pill = b.querySelector('.pill'), mk = b.querySelector('.mk'), [m1, m2] = mk.querySelectorAll('i');
  gsap.set(m2, { yPercent: 260 });                  // parked outside the 40 px button (the mark is 12 px tall, the button clips)
  let hov = null;
  const d = (v) => (RM ? 0 : v);
  b.addEventListener('pointermove', e => {      // the pill is centred on the pointer (u_pillDisc), so it grows from where you enter and follows
    const r = b.getBoundingClientRect(), rad = r.width / 2;
    let dx = e.clientX - r.left - rad, dy = e.clientY - r.top - rad;
    const len = Math.hypot(dx, dy); if (len > rad) { dx *= rad / len; dy *= rad / len; }
    gsap.to(pill, { x: dx, y: dy, duration: 0.25, ease: 'power2.out' });
  });
  b.addEventListener('pointerenter', e => {
    if (e.pointerType !== 'mouse') return;
    hov?.kill();
    hov = gsap.timeline()
      .to(pill, { scale: 1, duration: d(0.35), ease: 'power2.out' }, 0)
      .to(m1, { yPercent: -260, duration: d(0.35), ease: 'power2.out' }, 0)
      .to(m2, { yPercent: 0, duration: d(0.35), ease: 'power2.out' }, d(0.06))
      .to(mk, { scale: 1.12, duration: d(0.35), ease: 'power2.out' }, 0);
  });
  b.addEventListener('pointerleave', e => {
    if (e.pointerType !== 'mouse') return;
    hov?.kill();
    hov = gsap.timeline()
      .to(pill, { scale: 0, duration: d(0.3), ease: 'power2.out' }, 0)
      .to(m2, { yPercent: 260, duration: d(0.35), ease: 'power2.out' }, 0)
      .to(m1, { yPercent: 0, duration: d(0.35), ease: 'power2.out' }, d(0.06))
      .to(mk, { scale: 1, duration: d(0.3), ease: 'power2.out' }, 0);
  });
}
bindCloseFx($('#close')); bindCloseFx($('#storyClose')); bindCloseFx($('#slistClose'));

// ---------------------------------------------------------------- mode toggle: Featured <-> Blog. The hole swallows the strip (the reference's
// Featured / Full switch opens the hole over the centre card), the strip is rebuilt while the frame is dark, and the hole lets go again
let swapping = false;
function setMode(m) {
  if (m === mode || S.open !== null || swapping || (typeof story !== 'undefined' && story.open)) return;
  const apply = () => {
    mode = m;
    $('#mF').setAttribute('aria-pressed', m === 'featured');
    $('#mS').setAttribute('aria-pressed', m === 'stories');
    if (S.mobile) buildStack(); else buildRing();
    syncUrl();
  };
  if (S.mobile || RM || hole.open) return apply();
  swapping = true;
  hole.what = 'swap'; hole.from = null; hole.m = 1;
  gsap.timeline({ onComplete: () => { swapping = false; hole.what = null; } })
    .to(hole, { p: 1, duration: 0.7, ease: 'power3.in' }, 0)
    .to(hole, { s: 0.06, duration: 0.4, ease: 'power2.out' }, 0)
    .add(apply, 0.72)
    .to(hole, { p: 0, duration: 0.8, ease: 'power3.out' }, 0.85)
    .to(hole, { s: -0.1, duration: 0.5, ease: 'power2.out' }, 0.85);
}
// ---------------------------------------------------------------- the hole: Profile and Contact overlays (reference: openHole .85 s in / .65 s out,
// squash -0.1 -> 0 in .3 s; the disc element gives the lens its centre and radius; the text rises once the hole is open)
const L = v => (v && typeof v === 'object' && !Array.isArray(v)) ? (v[lang] || v.en) : v;
function fillDisc(what) {
  const o = overlays?.[what]; if (!o) return;
  const withForm = what === 'contact' && !!o.form;      // Contact carries the message form (the same one as at the end of a project)
  disc.classList.toggle('withform', withForm);
  if (withForm) fillAsk({ slug: 'contact' }, true); else if (ask.parentNode !== prc) ask.hidden = true;
  if (withForm) { const f = o.form; cfToggle.textContent = L(f.open) || 'Write to me'; cfHide.textContent = L(f.hide) || 'Hide the form'; discOr.textContent = L(f.direct) || ''; }
  discOr.hidden = !withForm || !discOr.textContent;
  setCF(withForm && cfOpen);
  $('#discLead').textContent = L(o.lead); $('#discMeta').textContent = L(o.meta);
  const isCv = l => /\.pdf(\?|#|$)/i.test(L(l.href) || '');   // the CV (a PDF) is its own accent button above the row of contact links
  const cvl = o.links.find(isCv), cva = $('#discCv');
  cva.hidden = !cvl;
  if (cvl) { cva.textContent = L(cvl.label); cva.href = L(cvl.href); cva.target = '_blank'; cva.rel = 'noopener'; }
  $('#discLinks').innerHTML = o.links.filter(l => l !== cvl).map(l => { const h = L(l.href) || ''; return `<li><a href="${h}"${/^(mailto|tel):/i.test(h) ? '' : ' target="_blank" rel="noopener"'}>${L(l.label)}</a></li>`; }).join('');
  if (S.mobile) fitDisc();
}
// the contact form at the end of a project page: texts from Contact > Form in the current language; a fresh form per project,
// what was typed survives a language switch; posted to contact.php on the host (the dev server answers it locally)
const ask = $('#ask'), cform = $('#cform'), cnote = cform.querySelector('.note'), cbtn = cform.querySelector('button[type="submit"]');
let cfTexts = null, cfFor = null;
// Contact: the form stays behind one button (cfToggle) and a hide button inside it (cfHide); the state lives in cfOpen and on .disc / #discForm as .fopen
const cfToggle = $('#cfToggle'), cfHide = $('#cfHide'), discOr = $('#discOr');
let cfOpen = false;
function setCF(open, focus = false) {
  cfOpen = open;
  const dform = $('#discForm'), formOn = hole.open && hole.what === 'contact' && open;
  disc.classList.toggle('fopen', open); dform.classList.toggle('fopen', open);
  dform.classList.toggle('on', formOn); dform.toggleAttribute('inert', !formOn); dform.setAttribute('aria-hidden', String(!formOn));
  cfToggle.hidden = open || !disc.classList.contains('withform'); cfToggle.setAttribute('aria-expanded', String(open));
  cfHide.hidden = !open;
  if (S.mobile && hole.open) fitDisc();
  if (focus) (open ? cform.elements.name : cfToggle).focus({ preventScroll: true });
}
cfToggle.addEventListener('click', () => setCF(true, true));
cfHide.addEventListener('click', () => setCF(false, true));
function fillAsk(p, inDisc = false) {
  const t = !p.story && overlays?.contact?.form;
  cfTexts = t || null; ask.hidden = !t;
  if (!t) return;
  // one form, two homes: the end of a project panel (before the loop's copy) or the Contact circle (on phones its own sheet under the circle)
  const host = inDisc ? $(S.mobile ? '#discForm .dfs' : '.discIn') : prc;
  if (ask.parentNode !== host) host.insertBefore(ask, inDisc ? null : prc.querySelector('.dup'));
  $('#askTitle').textContent = L(t.title) || ''; $('#askText').textContent = L(t.text) || '';
  for (const k of ['name', 'email', 'message']) { const f = cform.elements[k]; f.placeholder = L(t[k]) || ''; f.setAttribute('aria-label', f.placeholder); }
  cbtn.textContent = L(t.send) || 'Send';
  if (cfFor !== p.slug) { cfFor = p.slug; cform.reset(); cform.classList.remove('sent'); cbtn.disabled = false; cnote.textContent = ''; cform.dataset.t = Date.now(); }
}
cform.addEventListener('submit', async e => {
  e.preventDefault();
  const t = cfTexts || {}, d = Object.fromEntries(new FormData(cform));
  const ok = d.name.trim() && d.message.trim() && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email.trim());
  if (!ok) { cnote.textContent = L(t.fill) || 'Please fill in your name, email and message.'; cform.querySelector(':invalid')?.focus(); return; }
  cbtn.disabled = true; cnote.textContent = L(t.sending) || 'Sending';
  try {
    const r = await fetch('contact.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...d, lang, page: location.href, t: +cform.dataset.t || 0 }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) throw new Error(j.error || r.status);
    cform.classList.add('sent'); cnote.textContent = L(t.sent) || 'Thanks, your message is on its way.';
  } catch (err) {
    cbtn.disabled = false;
    const rate = err.message === 'rate';                 // the hourly limit for this network, say so instead of a generic failure
    cnote.textContent = rate ? (L(t.rate) || (lang === 'ge' ? 'ამ ქსელიდან ბოლო საათში ბევრი შეტყობინება გაიგზავნა. სცადე მოგვიანებით ან მომწერე chat@bitz.ge-ზე.' : 'Too many messages from this network in the last hour. Try later or email chat@bitz.ge.'))
      : (L(t.error) || 'Could not send. Email chat@bitz.ge directly.');
  }
});
// phones: shrink the circle's text until the whole block (text, meta, links) fits inside the round shape: (w/2)^2 + (h/2)^2 <= r^2
function fitDisc() {
  const inn = $('.discIn'), lead = $('#discLead');
  lead.style.fontSize = '';
  const r = disc.getBoundingClientRect().width / 2, w = inn.getBoundingClientRect().width / 2;
  const hMax = 2 * Math.sqrt(Math.max(0, r * r - w * w)) - 12;
  let fs = parseFloat(getComputedStyle(lead).fontSize);
  while (inn.scrollHeight > hMax && fs > 11) { fs -= 0.5; lead.style.fontSize = fs + 'px'; }
}
addEventListener('resize', () => { if (S.mobile && hole.open) { fitDisc(); if (ML.r) { ML.r.setSize(innerWidth, innerHeight, false); mlensSnap(); } } });

// ---------------------------------------------------------------- phones: the Profile / Contact lens (reference: the same glass hole as desktop).
// The phone list is DOM, so when the circle opens the list is drawn once into a canvas (it cannot move while the circle is open), and a small
// WebGL layer runs the desktop post shader (POST_FRAG: black inside, the rim drags, splits and slowly turns the picture) over that snapshot.
const ML = { r: null, mat: null, scene: null, cam: null, tex: null, cvs: null, snap: null, run: false, last: 0 };
function mlensInit() {
  if (ML.r !== null) return !!ML.r;
  try {
    const cvs = document.createElement('canvas'); cvs.id = 'mlens'; cvs.setAttribute('aria-hidden', 'true'); document.body.append(cvs);
    const r = new THREE.WebGLRenderer({ canvas: cvs, antialias: false, alpha: false, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.setSize(innerWidth, innerHeight, false);
    ML.snap = document.createElement('canvas');
    ML.tex = new THREE.CanvasTexture(ML.snap); ML.tex.colorSpace = THREE.SRGBColorSpace; ML.tex.minFilter = THREE.LinearFilter; ML.tex.generateMipmaps = false;
    const none = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); none.needsUpdate = true;
    ML.mat = new THREE.ShaderMaterial({ vertexShader: QUAD_VERT, fragmentShader: POST_FRAG, depthTest: false, depthWrite: false, uniforms: {
      u_scene: { value: ML.tex }, u_trail: { value: none }, u_trailTexel: { value: new THREE.Vector2(1, 1) }, u_ballEdge: { value: new THREE.Vector2(0.2, 0.5) },
      u_aspect: { value: new THREE.Vector2(1, 1) }, u_ballA: { value: 0 }, u_ballWarp: { value: 0 }, u_ballShade: { value: 0 },
      u_hp: { value: 0 }, u_hr: { value: 0.5 }, u_hs: { value: -0.1 }, u_hc: { value: new THREE.Vector2(0.5, 0.5) }, u_time: { value: 0 } } });
    ML.scene = new THREE.Scene(); ML.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), ML.mat));
    ML.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    ML.r = r; ML.cvs = cvs;
  } catch { ML.r = false; document.body.classList.add('nolens'); }   // no WebGL: the plain black circle over dimmed cards
  return !!ML.r;
}
const rrect = (x, l, t, w, h, r) => { x.beginPath(); x.moveTo(l + r, t); x.arcTo(l + w, t, l + w, t + h, r); x.arcTo(l + w, t + h, l, t + h, r); x.arcTo(l, t + h, l, t, r); x.arcTo(l, t, l + w, t, r); x.closePath(); };
function drawCover(x, im, r) {                         // object-fit: cover into rect r
  const nw = im.naturalWidth, nh = im.naturalHeight; if (!nw || !nh) return;
  const k = Math.max(r.width / nw, r.height / nh), sw = r.width / k, sh = r.height / k;
  x.drawImage(im, (nw - sw) / 2, (nh - sh) / 2, sw, sh, r.x, r.y, r.width, r.height);
}
function drawText(x, el, align = 'left') {
  const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
  x.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
  try { x.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing; } catch {}
  x.textBaseline = 'middle'; x.textAlign = align;
  const t = cs.textTransform === 'uppercase' ? el.textContent.toUpperCase() : el.textContent;
  x.fillText(t, align === 'center' ? r.x + r.width / 2 : r.x, r.y + r.height / 2);
  x.textAlign = 'left';
}
function mlensSnap() {
  const dpr = Math.min(devicePixelRatio, 2), W = innerWidth, H = innerHeight, c = ML.snap;
  c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
  const x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0);
  x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
  for (const li of $('#stack').children) {
    const R = li.getBoundingClientRect(); if (R.bottom < 0 || R.top > H) continue;
    if (li.classList.contains('srow')) {               // the stories row: round previews, rims, labels
      for (const b of li.querySelectorAll('.bub')) {
        const br = b.getBoundingClientRect(), f = b.querySelector('.face'), fr = f.getBoundingClientRect(), im = f.querySelector('img');
        x.save(); x.beginPath(); x.arc(fr.x + fr.width / 2, fr.y + fr.height / 2, fr.width / 2, 0, Math.PI * 2); x.clip();
        x.fillStyle = '#111'; x.fill();
        if (im && im.complete) { x.globalAlpha = b.classList.contains('seen') ? 0.75 : 1; drawCover(x, im, fr); }
        x.restore();
        x.strokeStyle = b.classList.contains('seen') ? 'rgba(255,255,255,.28)' : '#fff'; x.lineWidth = 1.5;
        x.beginPath(); x.arc(br.x + br.width / 2, br.y + br.height / 2, br.width / 2 * 0.97, 0, Math.PI * 2); x.stroke();
        const lb = b.querySelector('.lbl'); if (lb) { x.globalAlpha = 0.62; x.fillStyle = '#fff'; drawText(x, lb, 'center'); x.globalAlpha = 1; }
      }
      continue;
    }
    const sc = li.querySelector('.sc'); if (!sc) continue;
    const cr = sc.getBoundingClientRect();
    x.save(); rrect(x, cr.x, cr.y, cr.width, cr.height, 20); x.clip();
    x.fillStyle = '#111'; x.fillRect(cr.x, cr.y, cr.width, cr.height);
    const im = sc.querySelector('img'); if (im && im.complete) drawCover(x, im, im.getBoundingClientRect());
    const t = sc.querySelector('.nm b');
    if (t) { x.fillStyle = '#fff'; x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = 14; drawText(x, t); x.shadowBlur = 0; }
    const a = sc.querySelector('i');
    if (a) { const ar = a.getBoundingClientRect(); x.fillStyle = '#000'; x.beginPath(); x.arc(ar.x + ar.width / 2, ar.y + ar.height / 2, ar.width / 2, 0, Math.PI * 2); x.fill(); x.fillStyle = '#fff'; drawText(x, a, 'center'); }
    x.restore();
  }
  const top = x.createLinearGradient(0, 0, 0, 130);     // the list's fades (#stack::before / ::after)
  [[0, 1], [0.44, 1], [0.7, 0.5], [1, 0]].forEach(([o, al]) => top.addColorStop(o, 'rgba(0,0,0,' + al + ')'));
  x.fillStyle = top; x.fillRect(0, 0, W, 130);
  const bot = x.createLinearGradient(0, H - 120, 0, H);
  [[0, 0], [0.4, 0.5], [0.72, 0.88], [1, 1]].forEach(([o, al]) => bot.addColorStop(o, 'rgba(0,0,0,' + al + ')'));
  x.fillStyle = bot; x.fillRect(0, H - 120, W, 120);
  ML.tex.needsUpdate = true;
}
function mlensFrame(now) {
  if (!ML.run) return;
  const dt = Math.min(0.05, (now - ML.last) / 1000 || 0.016); ML.last = now;
  const u = ML.mat.uniforms, w = innerWidth, h = innerHeight, r = disc.getBoundingClientRect();
  u.u_aspect.value.set(w / h, 1); u.u_hp.value = hole.p; u.u_hs.value = hole.s; u.u_time.value += dt;
  u.u_hc.value.set((r.left + r.width / 2) / w, 1 - (r.top + r.height / 2) / h); u.u_hr.value = r.width / 2 / w;
  ML.r.render(ML.scene, ML.cam);
  if (!hole.open && hole.p < 0.002) { ML.run = false; ML.cvs.style.visibility = 'hidden'; document.body.classList.remove('mlens'); return; }   // closed: the live list again
  requestAnimationFrame(mlensFrame);
}
function mlens() {
  if (!mlensInit()) return;
  ML.r.setSize(innerWidth, innerHeight, false);
  mlensSnap();
  ML.cvs.style.visibility = 'visible'; document.body.classList.add('mlens');
  if (!ML.run) { ML.run = true; ML.last = performance.now(); requestAnimationFrame(mlensFrame); }
}
function openHole(on, what = hole.what || 'profile') {
  if (on && !overlays) return;
  if (on && hole.open && hole.what === what) return openHole(false);
  if (on) { hole.what = what; cfOpen = false; fillDisc(what); if (S.hover >= 0) setHover(-1, $('#gl')); }
  if (on && S.mobile) mlens();                          // phones: the same glass lens as desktop, over a snapshot of the list
  hole.open = on;
  disc.toggleAttribute('inert', !on); disc.setAttribute('aria-hidden', String(!on)); disc.classList.toggle('on', on);
  const dform = $('#discForm'), formOn = on && hole.what === 'contact' && cfOpen;
  dform.toggleAttribute('inert', !formOn); dform.setAttribute('aria-hidden', String(!formOn)); dform.classList.toggle('on', formOn);
  const D = RM ? 0 : 1;
  hole.from = null; hole.m = 1;                        // (m / from: kept for a hole that grows out of another element)
  gsap.to(hole, { p: on ? 1 : 0, duration: (on ? 0.85 : 0.65) * D, ease: on ? 'power3.inOut' : 'power3.in', overwrite: 'auto' });
  gsap.to(hole, { s: on ? 0 : -0.1, duration: (on ? 0.3 : 0.25) * D, ease: 'power2.out', overwrite: 'auto' });
  if (on && hole.from) gsap.to(hole, { m: 1, duration: 0.85 * D, ease: 'power3.inOut', overwrite: 'auto' });
  gsap.to('#shotsNav', { autoAlpha: on ? 0 : 1, duration: (on ? 0.3 : 0.5) * D, delay: on ? 0 : 0.3 * D, overwrite: 'auto' });   // the bubbles sit where the rim passes
  applyLang();                                        // the active corner label reads "Close"
  syncUrl();                                          // /about/ and /contact/ while open
}
UI.en.close = 'Close'; UI.ge.close = 'დახურვა';
for (const [sel, what] of [['a[data-ui="profile"]', 'profile'], ['a[data-ui="contact"]', 'contact']]) {
  $(sel).addEventListener('click', e => { e.preventDefault(); if (S.open !== null) return; openHole(!(hole.open && hole.what === what), what); });
}
addEventListener('click', e => {                     // a click outside the disc closes it (links and the corner labels keep working)
  if (!hole.open || e.target.closest('.nav, .disc a, .ask')) return;
  const r = disc.getBoundingClientRect(); if (Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)) <= r.width / 2) return;
  openHole(false);
});
// language toggle: relabel the corners, rebake the card titles, refill an open project (its planes rebuild from the new DOM)
function setLang(L) {
  if (L === lang) return;
  lang = L;
  try { localStorage.setItem('lang', lang); } catch {}
  applyLang();
  if (S.mobile) { buildStack(); if (S.open !== null) fill(items()[S.open]); if (hole.open && ML.run) { stackFrame(performance.now()); mlensSnap(); } return; }
  if (hole.open) fillDisc(hole.what);
  if (story.open) showShot(story.g, story.i, true);
  for (const c of cards) if (c.img !== undefined) bake(c);
  if (S.open !== null && S.open >= 0) fill(items()[S.open]);
}
// the switch moves to the same page in the other language (/portfolio/brace/ <-> /ge/portfolio/brace/); a post without a translation keeps its address
$('#langBtn').addEventListener('click', () => { setLang(lang === 'en' ? 'ge' : 'en'); syncUrl(false); });
$('#mF').addEventListener('click', () => setMode('featured'));
$('#mS').addEventListener('click', () => setMode('stories'));
$('#home').addEventListener('click', e => {             // the logo reloads the site on its home page (in the current language)
  e.preventDefault();
  location.assign(new URL(pre() || './', document.baseURI).href);
});

// the address the current state stands for, and following an address (first load, back / forward)
function currentRoute() {
  if (slist.open) return { kind: 'shots' };
  if (S.open !== null && S.open >= 0) { const p = items()[S.open]; if (p) return { kind: p.story ? 'post' : 'project', p }; }
  if (hole.open && (hole.what === 'profile' || hole.what === 'contact')) return { kind: hole.what === 'profile' ? 'about' : 'contact' };
  return { kind: mode === 'stories' ? 'blog' : 'home' };
}
const idle = () => new Promise(res => { const t = () => (busy || swapping || story.busy || slist.busy || gsap.isTweening(hole) ? requestAnimationFrame(t) : res()); t(); });
const wait = ms => new Promise(r => setTimeout(r, RM ? 0 : ms));
async function follow(r) {
  routing = true;
  try {
    if (r.lang && r.lang !== lang) setLang(r.lang);
    await idle();
    if (story.open) { closeStory(); await idle(); }
    if (slist.open && r.kind !== 'shots') { openList(false); await idle(); }
    const same = (S.open !== null && S.open >= 0 && (r.kind === 'project' || r.kind === 'post') && items()[S.open] === r.p);
    if (S.open !== null && !same) { closeProject(); await idle(); }
    const holeWant = r.kind === 'about' ? 'profile' : r.kind === 'contact' ? 'contact' : null;
    if (hole.open && hole.what !== holeWant) { openHole(false); await idle(); }
    const m = r.kind === 'blog' || r.kind === 'post' ? 'stories' : r.kind === 'about' || r.kind === 'contact' || r.kind === 'shots' ? mode : 'featured';
    if (r.kind === 'project' && !r.p.featured && !extra.has(r.p.slug)) { extra.add(r.p.slug); if (m === mode) { if (S.mobile) buildStack(); else buildRing(); } }
    if (m !== mode) { setMode(m); await idle(); }
    if ((r.kind === 'project' || r.kind === 'post') && !same) {
      const i = items().indexOf(r.p);
      if (i >= 0) {
        if (S.mobile) { const e = M.els.find(x => +x.li.dataset.i === i); if (e) M.s = M.sT = e.y0 - 140; await wait(60); openProject(i, stackRect(i)); }
        else { S.sT = i * S.pitch; await wait(450); openProject(i); }
        await idle();
      }
    }
    if (holeWant && !(hole.open && hole.what === holeWant)) openHole(true, holeWant);
    if (r.kind === 'shots' && !slist.open) openList(true);
  } finally { routing = false; setHead(currentRoute()); }
}
addEventListener('popstate', () => follow(parseRoute(here())));

// ---------------------------------------------------------------- shots: the four group rings as bubbles (top centre). A bubble opens a white GL
// sheet that grows out of the bubble like a project opening (drawn over everything: no depth test, so it never cuts through the 3D cards).
// The 4:5 clip is a plain <video> laid on the sheet: native colours, untouched by the cursor lens or the shading (Luka: no extra effect on shots).
// A dark-ink HUD on the sheet's bottom band carries segments, group, title and mute; tap left / right, arrows, auto-advance, Escape / X to close
const story = { open: false, g: 0, i: 0, muted: false, busy: false, sheet: null, rad: 0 };
const storyEl = $('#story'), storyHud = $('#storyHud'), vid = $('#shotVid'), bar = $('#storyBar');
const STORY = { h: 0.88, inset: 0.024, band: 0.08, aspect: 0.8 };     // of vh: sheet height, side / top inset, bottom band; the clip is 4:5
// Bubbles (Instagram-like): a still from the group's first clip inside a thin rim; the rim is bright while the group has clips this
// browser has not watched and dims once they are seen (a new clip makes it bright again); hovering plays a 3 s silent loop of the clip.
const SEEN_KEY = 'bitz.shots.seen';
const shotSig = g => g.items.map(it => it.id).join('|');
const seenMap = () => { try { return JSON.parse(localStorage.getItem(SEEN_KEY)) || {}; } catch { return {}; } };
function markSeen(gi) {
  const g = shotsData.groups[gi]; if (!g) return;
  const m = seenMap(); if (m[g.title.en] === shotSig(g)) return;
  m[g.title.en] = shotSig(g); try { localStorage.setItem(SEEN_KEY, JSON.stringify(m)); } catch {}
  document.querySelector(`.bub[data-g="${gi}"]`)?.classList.add('seen');
}
function buildShotNav() {
  const nav = $('#shotsNav'), seen = seenMap();
  nav.innerHTML = shotsData.groups.map((g, i) => `<button type="button" class="bub${seen[g.title.en] === shotSig(g) ? ' seen' : ''}" data-g="${i}">`
    + `<svg class="rim" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="48.5" pathLength="100"/></svg>`
    + `<span class="face">${g.bubble?.img ? `<img src="${g.bubble.img}" alt="">` : ''}${g.bubble?.loop ? `<video muted loop playsinline preload="none" data-src="${g.bubble.loop}"></video>` : ''}</span>`
    + `<span class="lbl" data-shot-label="${i}">${g.label.en}</span></button>`).join('')
    + `<button type="button" class="bub all" data-all="1" aria-label="All shots">`
    + `<svg class="rim" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="48.5" pathLength="100"/></svg>`
    + `<span class="face"><i class="gr"><b></b><b></b><b></b><b></b></i></span><span class="lbl" data-ui="shotsAll">${UI[lang].shotsAll}</span></button>`;   // the last bubble: every clip on one sheet
  for (const b of nav.querySelectorAll('.bub')) {
    const v = b.querySelector('video'); if (!v) continue;
    b.addEventListener('pointerenter', e => {
      if (e.pointerType !== 'mouse' || RM) return;
      if (!v.src) v.src = v.dataset.src;
      v.currentTime = 0; v.play().then(() => b.classList.add('live')).catch(() => {});
    });
    b.addEventListener('pointerleave', () => { b.classList.remove('live'); setTimeout(() => { if (!b.classList.contains('live')) v.pause(); }, 400); });
  }
  // the rims draw in one after another once the page is up
  if (!RM) gsap.fromTo('.bub .rim circle', { strokeDashoffset: 100 }, { strokeDashoffset: 0, duration: 1.1, ease: 'power3.inOut', stagger: 0.12, delay: 0.6 });
}
buildShotNav();
$('#shotsNav').addEventListener('click', e => { const b = e.target.closest('.bub'); if (!b || S.open !== null || hole.open || swapping) return; if (b.dataset.all) return openList(true); openStory(+b.dataset.g, b); });
function shotLabels() { for (const el of document.querySelectorAll('[data-shot-label]')) el.textContent = L(shotsData.groups[+el.dataset.shotLabel].label); }
// the sheet's target rect in CSS px, centred; the clip rect inside it
function storyRects() {
  if (S.mobile) {                                      // phones: the clip nearly full width, the HUD band under it, clear of the close button
    const inset = 10, band = 74, room = innerHeight - 15 - 85;
    let cw = innerWidth - 40 - 2 * inset, ch = cw * 1.25;
    if (ch + inset + band > room) { ch = room - inset - band; cw = ch * 0.8; }
    const W = cw + 2 * inset, H = ch + inset + band, x = (innerWidth - W) / 2, y = Math.max(15, (innerHeight - 85 - H) / 2 + 8);
    return storyBox(snapRect({ x: x + inset, y: y + inset, width: cw, height: ch }), inset, band);
  }
  const vh = innerHeight, H = STORY.h * vh, inset = STORY.inset * vh, band = STORY.band * vh;
  const vidH = H - inset - band, vidW = vidH * STORY.aspect, W = vidW + 2 * inset;
  const x = (innerWidth - W) / 2, y = (vh - H) / 2;
  return storyBox(snapRect({ x: x + inset, y: y + inset, width: vidW, height: vidH }), inset, band);
}
const storyBox = (clip, inset, band) => ({ clip, sheet: { x: clip.x - inset, y: clip.y - inset, width: clip.width + 2 * inset, height: clip.height + inset + band } });
// The clip's edges must sit exactly on device pixels: its rounded-corner mask is anti-aliased, and an edge that misses the pixel by a
// fraction blends the last column with the white behind it into a thin line (seen at 125 % scaling). Layout keeps CSS lengths on a
// 1/64 px grid, so the snap uses the coarsest step that is whole on both grids (4 px at 1.25, 2 px at 1.5, 0.5 px at 2).
function snapRect(r) {
  const k = devicePixelRatio || 1;
  let g = 1 / k; for (let n = 1; n <= 16; n++) { const c = n / k; if (Math.abs(c * 64 - Math.round(c * 64)) < 1e-6) { g = c; break; } }
  const s = v => Math.round(v / g) * g, x = s(r.x), y = s(r.y);
  return { x, y, width: s(r.x + r.width) - x, height: s(r.y + r.height) - y };
}
function storyGL() {
  if (story.sheet || S.mobile) return;
  const mat = cardMaterial(); mat.depthTest = false; mat.depthWrite = false;   // an overlay sheet: never intersects the strip
  story.sheet = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 8, 8), mat);
  const su = mat.uniforms; su.uP.value = 0; su.uWhite.value = 1; su.uArrow.value = 0; su.uShade.value = 0;
  story.sheet.renderOrder = 30; story.sheet.frustumCulled = false; story.sheet.visible = false; scene.add(story.sheet);
}
function syncSheet() { const m = story.sheet, su = m.material.uniforms; su.uAspect.value.set(m.scale.x, m.scale.y); su.uRadius.value = story.rad * pxToWorld(); }
function placeDom() {                                   // HUD and the clip onto their rects
  const { sheet, clip } = storyRects();
  Object.assign(storyHud.style, { left: sheet.x + 'px', top: sheet.y + 'px', width: sheet.width + 'px', height: sheet.height + 'px' });
  Object.assign(vid.style, { left: clip.x + 'px', top: clip.y + 'px', width: clip.width + 'px', height: clip.height + 'px' });
}
function placeStory() {                                 // sheet onto its final rect (end of the open tween, and on resize)
  if (S.mobile) { if (story.open && !story.busy) { setRect($('#storySheet'), storyRects().sheet); placeDom(); } return; }
  if (!story.sheet || !story.open || story.busy) return;
  const ws = worldRect(storyRects().sheet);
  story.sheet.position.set(ws.x, ws.y, 0); story.sheet.scale.set(ws.sx, ws.sy, 1); syncSheet(); placeDom();
}
function showShot(gi, ii, keepTime = false) {
  const G = shotsData.groups, g = G[gi]; if (!g) return;
  if (ii >= g.items.length) { if (gi + 1 < G.length) return showShot(gi + 1, 0); return closeStory(); }   // past the group's last shot: next group, or done
  if (ii < 0) { if (gi > 0) return showShot(gi - 1, G[gi - 1].items.length - 1); ii = 0; }
  const same = story.g === gi && story.i === ii && keepTime;
  story.g = gi; story.i = ii; const it = g.items[ii];
  if (!same) {
    vid.innerHTML = ['webm', 'mp4'].filter(k => it.video[k]).map(k => `<source src="${it.video[k]}" type="video/${k}">`).join('');
    vid.load(); vid.muted = story.muted;
    vid.play().catch(() => { vid.muted = true; story.muted = true; $('#shotMute').setAttribute('aria-pressed', 'true'); vid.play().catch(() => {}); });
  }
  $('#shotTitle').textContent = L(it.title); $('#storyGroup').textContent = L(g.label); $('#storyRing').src = g.bubble?.img || '';
  markSeen(gi);
  bar.innerHTML = g.items.map((_, k) => `<i style="--p:${k < ii ? 1 : 0}"></i>`).join('');
  document.querySelectorAll('.bub').forEach(b => b.classList.toggle('on', +b.dataset.g === gi));
}
vid.addEventListener('timeupdate', () => { const seg = bar.children[story.i]; if (seg && vid.duration) seg.style.setProperty('--p', (vid.currentTime / vid.duration).toFixed(3)); });
vid.addEventListener('ended', () => { if (story.open) showShot(story.g, story.i + 1); });
function bubbleRect(gi) { return document.querySelector(`.bub[data-g="${gi}"]`)?.getBoundingClientRect(); }
function openStory(gi, fromEl, ii = 0) {
  if (story.busy) return;
  if (story.open) return showShot(gi, ii);
  if (S.mobile) return openStoryM(gi, fromEl, ii);
  storyGL(); if (!story.sheet) return;
  story.open = true; story.busy = true;
  if (S.hover >= 0) setHover(-1, $('#gl'));
  document.body.classList.add('lock'); storyEl.classList.add('on'); storyEl.removeAttribute('inert'); storyEl.setAttribute('aria-hidden', 'false');
  const D = RM ? 0 : 1, f = (fromEl || document.querySelector(`.bub[data-g="${gi}"]`)).getBoundingClientRect();
  const wf = worldRect(f), ws = worldRect(storyRects().sheet);
  const radEnd = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--r')) || 24;
  placeDom();
  // the strip steps back first (dims and fades), then the sheet grows out of the bubble: a circle (radius = half its size) into the card
  story.rad = f.width / 2;
  story.sheet.position.set(wf.x, wf.y, 0); story.sheet.scale.set(wf.sx, wf.sy, 1); story.sheet.visible = true; syncSheet();
  const su = story.sheet.material.uniforms; su.uAlpha.value = 1; su.uDim.value = 0;
  gsap.set(vid, { opacity: 0, scale: 0.97 });
  const tl = gsap.timeline({ onComplete: () => { story.busy = false; placeStory(); } });
  tl.to(S, { dim: 1, duration: 0.45 * D, ease: 'power2.out' }, 0)
    .to(grid.material.uniforms.uDimF, { value: 0, duration: 0.45 * D }, 0)
    .to('.nav', { opacity: 0, duration: 0.35 * D }, 0)
    .to(story.sheet.position, { x: ws.x, y: ws.y, duration: 0.8 * D, ease: 'expo.out' }, 0.08 * D)
    .to(story.sheet.scale, { x: ws.sx, y: ws.sy, duration: 0.8 * D, ease: 'expo.out', onUpdate: syncSheet }, 0.08 * D)
    .to(story, { rad: radEnd, duration: 0.8 * D, ease: 'expo.out' }, 0.08 * D)
    .to(vid, { opacity: 1, scale: 1, duration: 0.5 * D, ease: 'power2.out' }, 0.5 * D)
    .fromTo('#storyClose', { scale: 0, rotation: -90 }, { scale: 1, rotation: 0, duration: 0.6 * D, ease: 'back.out(2)' }, 0.5 * D);
  showShot(gi, ii);
  if (RM) tl.progress(1);
}
// phones: a DOM sheet grows out of the bubble (a circle) into the white card, and goes back into it on close
function openStoryM(gi, fromEl, ii = 0) {
  story.open = true; story.busy = true;
  document.body.classList.add('lock'); storyEl.classList.add('on'); storyEl.removeAttribute('inert'); storyEl.setAttribute('aria-hidden', 'false');
  const D = RM ? 0 : 1, f = (fromEl || document.querySelector(`.bub[data-g="${gi}"]`)).getBoundingClientRect(), { sheet } = storyRects(), sh = $('#storySheet');
  placeDom(); setRect(sh, f); gsap.set(sh, { borderRadius: f.width / 2, opacity: 1 });
  gsap.set(vid, { opacity: 0, scale: 0.97 });
  gsap.timeline({ onComplete: () => { story.busy = false; placeStory(); } })
    .to(sh, { left: sheet.x, top: sheet.y, width: sheet.width, height: sheet.height, borderRadius: 15, duration: 0.75 * D, ease: 'expo.out' }, 0)
    .to(vid, { opacity: 1, scale: 1, duration: 0.45 * D, ease: 'power2.out' }, 0.38 * D)
    .fromTo('#storyClose', { scale: 0, rotation: -90 }, { scale: 1, rotation: 0, duration: 0.55 * D, ease: 'back.out(2)' }, 0.45 * D);
  showShot(gi, ii);
}
function closeStoryM() {
  story.busy = true; vid.pause();
  const D = RM ? 0 : 1, f = bubbleRect(story.g), sh = $('#storySheet');
  storyEl.classList.remove('on'); storyEl.style.display = 'block';      // keep the layer up while the sheet travels back
  const tl = gsap.timeline({ onComplete: () => {
    story.open = false; story.busy = false; storyEl.style.display = ''; gsap.set(sh, { opacity: 0 });
    storyEl.setAttribute('inert', ''); storyEl.setAttribute('aria-hidden', 'true'); document.body.classList.remove('lock');
    document.querySelectorAll('.bub.on').forEach(b => b.classList.remove('on'));
  } });
  tl.to('#storyClose', { scale: 0, rotation: 90, duration: 0.3 * D, ease: 'power2.in' }, 0)
    .to(vid, { opacity: 0, duration: 0.2 * D }, 0);
  if (f && f.bottom > 0 && f.top < innerHeight) tl.to(sh, { left: f.x, top: f.y, width: f.width, height: f.height, borderRadius: f.width / 2, duration: 0.6 * D, ease: 'expo.inOut' }, 0.08 * D);
  else tl.to(sh, { opacity: 0, scale: 0.96, duration: 0.35 * D }, 0.08 * D);
}
function closeStory() {
  if (!story.open || story.busy) return;
  if (S.mobile) return closeStoryM();
  story.busy = true;
  vid.pause();
  const D = RM ? 0 : 1, f = bubbleRect(story.g), wf = f ? worldRect(f) : null, su = story.sheet.material.uniforms;
  storyEl.classList.remove('on');
  const tl = gsap.timeline({ onComplete: () => {
    story.open = false; story.busy = false; story.sheet.visible = false; su.uAlpha.value = 1;
    storyEl.setAttribute('inert', ''); storyEl.setAttribute('aria-hidden', 'true'); document.body.classList.remove('lock');
    document.querySelectorAll('.bub.on').forEach(b => b.classList.remove('on'));
  } });
  tl.to('#storyClose', { scale: 0, rotation: 90, duration: 0.3 * D, ease: 'power2.in' }, 0)
    .to(vid, { opacity: 0, scale: 0.97, duration: 0.22 * D, ease: 'power2.in' }, 0);
  if (wf) tl.to(story.sheet.position, { x: wf.x, y: wf.y, duration: 0.65 * D, ease: 'expo.inOut' }, 0.12 * D)
            .to(story.sheet.scale, { x: wf.sx, y: wf.sy, duration: 0.65 * D, ease: 'expo.inOut', onUpdate: syncSheet }, 0.12 * D)
            .to(story, { rad: f.width / 2, duration: 0.65 * D, ease: 'expo.inOut' }, 0.12 * D);
  else tl.to(su.uAlpha, { value: 0, duration: 0.4 * D }, 0.1 * D);
  tl.to(S, { dim: 0, duration: 0.6 * D, ease: 'power2.out' }, 0.55 * D)        // the strip comes back only once the sheet has gone into the bubble
    .to(grid.material.uniforms.uDimF, { value: 1, duration: 0.6 * D }, 0.55 * D)
    .to('.nav', { opacity: 1, duration: 0.5 * D }, 0.6 * D);
  if (RM) tl.progress(1);
}
$('#shotPrev').addEventListener('click', () => showShot(story.g, story.i - 1));
$('#shotNext').addEventListener('click', () => showShot(story.g, story.i + 1));
prc.addEventListener('click', e => {                    // the sound button of a gallery video (original or its copy in the loop)
  const btn = e.target.closest('.vsnd'); if (!btn) return;
  e.preventDefault(); e.stopPropagation();
  const fig = btn.closest('figure'), dup = fig.closest('.dup'), k = (dup ? [...dup.querySelectorAll('figure.vid')] : origFigs()).indexOf(fig), vids = soundVids(), v = vids[k];
  if (!v) return;
  const on = v.muted;                                    // switching this one on silences the others
  vids.forEach(o => { o.muted = o !== v || !on; });
  if (on && v.paused) v.play().catch(() => {});
  syncSound();
});
$('#shotMute').addEventListener('click', e => { story.muted = !story.muted; vid.muted = story.muted; e.currentTarget.setAttribute('aria-pressed', String(story.muted)); });
$('#storyClose').addEventListener('click', closeStory);
applyLang();

// ---------------------------------------------------------------- boot
// the address may ask for the blog, a post, a project (one not on the strip joins it), Profile or Contact
if (route0.kind === 'blog' || route0.kind === 'post') { mode = 'stories'; $('#mF').setAttribute('aria-pressed', 'false'); $('#mS').setAttribute('aria-pressed', 'true'); }
if (route0.kind === 'project' && !route0.p.featured) extra.add(route0.p.slug);
if (S.mobile) buildStack(); else initGL();
if (route0.kind === 'project' || route0.kind === 'post') { const i = items().indexOf(route0.p); if (i >= 0 && !S.mobile) S.s = S.sT = i * S.pitch; }
if (!route0.unknown) setHead(route0);
MQ.addEventListener('change', () => location.reload());

// ---------------------------------------------------------------- all shots: a white sheet listing every clip by group (a still, a silent loop
// on hover); a tile opens the viewer on that clip. Its own address (/shots/, /ge/shots/). Two doors: the last bubble and the grid button in the viewer.
const slistEl = $('#shotsList');
const escA = v => String(v ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');   // for an attribute
function fillList() {
  const G = shotsData.groups, n = G.reduce((a, g) => a + g.items.length, 0);
  const gl = slist.view === 'globe';
  $('#slistTitle').textContent = UI[lang].shotsAll; $('#slistKicker').textContent = gl ? `${globeItems().length} ${UI[lang].moments}` : `${n} ${UI[lang].clips}`;
  for (const b of $$('.slistSwitch button')) b.classList.toggle('on', b.dataset.view === slist.view);
  globe?.words({ open: UI[lang].open });
  $('#slistBody').innerHTML = G.flatMap((g, gi) => g.items.map((it, ii) => `<li><button type="button" class="tile${story.open && story.g === gi && story.i === ii ? ' now' : ''}" data-g="${gi}" data-i="${ii}" aria-label="${escA(L(it.title) || L(g.title))}" title="${escA(L(it.title) || L(g.title))}">`
    + `<span class="tv">${it.tile?.img ? `<img src="${it.tile.img}" alt="" loading="lazy">` : ''}${it.tile?.loop ? `<video muted loop playsinline preload="none" data-src="${it.tile.loop}"></video>` : ''}</span>`
    + `</button></li>`)).join('');
  for (const b of slistEl.querySelectorAll('.tile')) {                 // the still gives way to the loop on hover, as on the bubbles
    const v = b.querySelector('video'); if (!v) continue;
    b.addEventListener('pointerenter', e => { if (e.pointerType !== 'mouse' || RM) return; if (!v.src) v.src = v.dataset.src; v.currentTime = 0; v.play().then(() => b.classList.add('live')).catch(() => {}); });
    b.addEventListener('pointerleave', () => { b.classList.remove('live'); setTimeout(() => { if (!b.classList.contains('live')) v.pause(); }, 400); });
  }
}
function openList(on = true, then = null) {                             // then: what opens next (a clip), so the corners stay away in between
  if (on === slist.open || slist.busy) return;
  const D = RM ? 0 : 1;
  if (on) {
    slist.open = true; fillList();
    if (S.hover >= 0) setHover(-1, $('#gl'));
    if (story.open) vid.pause();
    slistEl.classList.add('on'); slistEl.removeAttribute('inert'); slistEl.setAttribute('aria-hidden', 'false'); document.body.classList.add('lock');
    $('#slistBody').scrollTop = 0;
    gsap.fromTo(slistEl, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.5 * D, ease: 'power2.out', overwrite: 'auto' });
    if (!RM && slist.view !== 'globe') gsap.fromTo('#slistBody .tile', { y: 30, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.7, ease: 'expo.out', stagger: 0.03, delay: 0.1, overwrite: 'auto' });
    setView(slist.view, true);
    gsap.fromTo('#slistClose', { scale: 0, rotation: -90 }, { scale: 1, rotation: 0, duration: 0.6 * D, ease: 'back.out(2)', delay: 0.2 * D, overwrite: 'auto' });
    gsap.to('.nav', { opacity: 0, duration: 0.35 * D, overwrite: 'auto' });
    syncUrl();
    return;
  }
  slist.busy = true;
  gsap.to('#slistClose', { scale: 0, rotation: 90, duration: 0.3 * D, ease: 'power2.in', overwrite: 'auto' });
  gsap.to(slistEl, { autoAlpha: 0, duration: 0.35 * D, ease: 'power2.in', overwrite: 'auto', onComplete: () => {
    slist.open = false; slist.busy = false;
    slistEl.classList.remove('on'); slistEl.setAttribute('inert', ''); slistEl.setAttribute('aria-hidden', 'true'); document.body.classList.toggle('lock', story.open);
    for (const v of slistEl.querySelectorAll('video')) v.pause();
    globe?.hide(); $('#globeHost').hidden = true;
    if (then) { if (S.mobile) gsap.set('.nav', { opacity: 1 }); then(); return; }
    if (story.open) vid.play().catch(() => {});
    gsap.to('.nav', { opacity: story.open ? 0 : 1, duration: 0.5 * D, overwrite: 'auto' });
    syncUrl();
  } });
}
function pickShot(gi, ii) {                                             // a tile: the viewer on that clip (jump when it is already open)
  if (story.open) { openList(false); showShot(gi, ii); return; }
  openList(false, () => { if (S.open === null && !hole.open) openStory(gi, undefined, ii); syncUrl(); });   // the address goes back to the page under the viewer
}
$('#slistBody').addEventListener('click', e => { const t = e.target.closest('.tile'); if (t) pickShot(+t.dataset.g, +t.dataset.i); });
$('#slistClose').addEventListener('click', () => openList(false));
slistEl.addEventListener('click', e => { if (e.target === slistEl) openList(false); });   // the dimmed ground around the sheet closes it
$('#shotGrid').addEventListener('click', () => openList(true));
// GLOBE: the clips on one sphere, five moments of each as its own card (ten clips alone make a bare ball). Hover plays the card's
// 3 s loop on the card, a tap turns the sphere to the card and plays the clip there from that moment, a second tap opens the viewer.
// The list (grid) and the globe are two views of the same overlay; the choice is remembered
let globe = null;
function globeItems() {
  const out = [], seed = s => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };
  shotsData.groups.forEach((g, gi) => g.items.forEach((it, ii) => {
    const title = L(it.title) || L(g.title), clip = it.video?.mp4 || it.video?.webm, loop = it.tile?.loop, open = () => pickShot(gi, ii);
    for (const m of (it.moments?.length ? it.moments : it.tile?.img ? [{ img: it.tile.img, at: 0 }] : [])) out.push({ src: m.img, at: m.at || 0, title, clip, loop, open });
  }));
  return out.sort((a, b) => seed(a.src) - seed(b.src));                   // one fixed mix, so a clip's moments are spread over the sphere
}
function setView(v, silent = false) {
  slist.view = v; try { localStorage.setItem('bitz.shots.view', v); } catch {}
  slistEl.classList.toggle('globe', v === 'globe');
  for (const b of $$('.slistSwitch button')) b.classList.toggle('on', b.dataset.view === v);
  const host = $('#globeHost');
  if (v === 'globe') {
    if (!globe) { globe = createGlobe({ gsap, RM, host, tip: $('#globeTip'), lang }); globe.words({ open: UI[lang].open }); globe.build(globeItems()); }
    host.hidden = false; globe.show();
    if (!silent) fillList();
  } else {
    globe?.hide(); host.hidden = true;
    if (!silent) { fillList(); if (!RM) gsap.fromTo('#slistBody .tile', { y: 30, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.7, ease: 'expo.out', stagger: 0.03, overwrite: 'auto' }); }
  }
}
for (const b of $$('.slistSwitch button')) b.addEventListener('click', () => { if (b.dataset.view !== slist.view) setView(b.dataset.view); });

if (PREVIEW) {                                            // the admin's draft changed: show it in place, a moment after the last change
  let t = 0, last = null;
  previewHandlers.push(m => { last = m; clearTimeout(t); t = setTimeout(() => {
    const r = mergeDraft(last); if (!r) return;
    if (r.kind === 'project' || r.kind === 'post') { if (S.open !== null && items()[S.open]?.slug === r.p.slug) { fill(r.p); setHead(r); } else follow(r); }
    else if (r.kind === 'about' || r.kind === 'contact') { const what = r.kind === 'about' ? 'profile' : 'contact'; if (hole.open && hole.what === what) fillDisc(what); else follow(r); }
    else if (r.shots != null) { buildShotNav(); shotLabels(); if (story.open) showShot(r.shots, 0); else openStory(r.shots); }
  }, 500); });
}
