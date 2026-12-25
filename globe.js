// globe.js - the GLOBE view of the shots overlay: every visual on the site (project covers and gallery images, blog headers, clip
// stills) as a flat card on a sphere, spread evenly (Fibonacci spiral), each facing outward. Drag to turn it, wheel or pinch to come
// closer, hover lifts a card and names it, a click turns the sphere to the card and dims the others, a second click opens the thing.
// Its own small three.js scene on its own canvas: the home strip underneath keeps its renderer and never knows about this one.
import * as THREE from 'three';

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAG = `uniform sampler2D map; uniform float uO, uR, uA; varying vec2 vUv;
  void main(){
    vec2 p = (vUv - 0.5) * vec2(uA, 1.0); vec2 h = vec2(uA, 1.0) * 0.5 - uR;           // rounded corners, radius uR in card-height units
    float d = length(max(abs(p) - h, 0.0)) - uR; float a = 1.0 - smoothstep(-0.004, 0.004, d);
    vec4 c = texture2D(map, vUv); gl_FragColor = vec4(c.rgb, c.a * a * uO);
  }`;

export function createGlobe({ gsap, RM, host, tip, lang }) {
  const canvas = host.querySelector('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0, 0); renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
  const group = new THREE.Group(); group.rotation.order = 'XYZ'; scene.add(group);
  const ray = new THREE.Raycaster(), ptr = new THREE.Vector2(-9, -9);
  const G = { on: false, items: [], tiles: [], hovered: null, focused: null, R: 9, lang, raf: 0 };
  const rot = { x: 0, y: 0, vx: 0, vy: 0 }, cam = { d: 28, dT: 28, min: 14, max: 40 };
  const drag = { on: false, moved: 0, x: 0, y: 0, id: null, pinch: 0 };
  const D = RM ? 0 : 1;
  const H = 2;                                                              // card height in scene units; width follows the image
  const geo = new THREE.PlaneGeometry(1, 1);

  // the layout: n points spread evenly on a sphere, the radius from the count so the cards sit close but never touch
  function place(mesh, i, n) {
    const y = 1 - 2 * (i + 0.5) / n, r = Math.sqrt(1 - y * y), phi = i * Math.PI * (3 - Math.sqrt(5));
    const d = new THREE.Vector3(r * Math.cos(phi), y, r * Math.sin(phi));
    mesh.position.copy(d).multiplyScalar(G.R); mesh.lookAt(d.clone().multiplyScalar(G.R * 2));   // the face outward
    mesh.userData.lat = Math.asin(y); mesh.userData.lon = Math.atan2(d.x, d.z);
  }
  // a texture from a small copy of the image (the gallery files are big; 384 px on the long side is plenty on a sphere)
  function load(item) {
    return new Promise(res => {
      const im = new Image(); im.decoding = 'async';
      im.onload = () => {
        const k = 384 / Math.max(im.naturalWidth, im.naturalHeight, 1), c = document.createElement('canvas');
        c.width = Math.max(2, Math.round(im.naturalWidth * k)); c.height = Math.max(2, Math.round(im.naturalHeight * k));
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        const t = new THREE.CanvasTexture(c); t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
        res({ t, a: c.width / c.height });
      };
      im.onerror = () => res(null); im.src = item.src;
    });
  }
  async function build(items) {
    G.items = items; const n = items.length;
    G.R = Math.max(7, Math.sqrt(n * 11 / (4 * Math.PI)));                  // ~11 units of sphere per card
    cam.min = G.R + 5; cam.max = G.R * 4.2; cam.d = cam.dT = G.R * 3.1;
    items.forEach(async (item, i) => {
      const got = await load(item); if (!got) return;
      const a = Math.min(1.9, Math.max(0.6, got.a));
      const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
        uniforms: { map: { value: got.t }, uO: { value: 1 }, uR: { value: 0.09 }, uA: { value: a } } });
      const m = new THREE.Mesh(geo, mat); m.scale.set(a * H, H, 1); m.userData.item = item; m.userData.a = a; m.userData.still = got.t;
      place(m, i, n); group.add(m); G.tiles.push(m);
      if (G.on) { m.scale.set(0, 0, 1); gsap.to(m.scale, { x: a * H, y: H, duration: 0.6 * D, ease: 'back.out(1.7)', delay: (i % 12) * 0.03 * D }); }
    });
  }
  function resize() {
    const w = host.clientWidth || innerWidth, h = host.clientHeight || innerHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  function frame() {
    if (!G.on) return;
    G.raf = requestAnimationFrame(frame);
    if (!drag.on && !G.focused) { rot.vy += (0.0022 - rot.vy) * 0.02; rot.vx *= 0.92; }   // left alone it turns slowly
    else if (!drag.on) { rot.vx *= 0.9; rot.vy *= 0.9; }
    if (!G.tween) { rot.y += rot.vy; rot.x = Math.max(-1.2, Math.min(1.2, rot.x + rot.vx)); }
    group.rotation.set(rot.x, rot.y, 0);
    cam.d += (cam.dT - cam.d) * 0.08; camera.position.set(0, 0, cam.d); camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
  }
  // a <video> drawn onto the card instead of its still. Hover: the 3 s loop, muted. Tap: the loop first (small, usually cached, so the
  // card moves at once), then the clip itself with sound from the card's own second as soon as it can play; the clip comes round again
  // from that second. play() is called inside the tap, so the phones allow the sound
  function useTex(m, v) {
    m.userData.vt?.dispose();
    const t = new THREE.VideoTexture(v); t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true;
    m.userData.vt = t; m.material.uniforms.map.value = t;
  }
  function playOn(m, { loop, clip, at = 0, sound = false }) {
    stopOn(m);
    const vids = [], mk = (src, muted, looping) => { const v = document.createElement('video'); v.muted = muted; v.loop = looping; v.playsInline = true; v.preload = 'auto'; v.src = src; vids.push(v); return v; };
    m.userData.vids = vids; m.userData.clipOn = false;
    if (loop && !clip) {
      const lv = mk(loop, true, true);
      lv.addEventListener('loadeddata', () => { if (m.userData.vids === vids && !m.userData.clipOn) useTex(m, lv); }, { once: true });
      lv.play().catch(() => {});
    }
    if (clip) {
      const cv = mk(clip + (at ? `#t=${at}` : ''), !sound, false);
      m.userData.pulse = gsap.to(m.material.uniforms.uO, { value: 0.45, duration: 0.6, ease: 'sine.inOut', yoyo: true, repeat: -1, delay: 0.25 });
      cv.addEventListener('playing', () => { if (m.userData.vids !== vids) return; m.userData.clipOn = true; useTex(m, cv); m.userData.pulse?.kill(); m.userData.pulse = null; gsap.to(m.material.uniforms.uO, { value: 1, duration: 0.25, overwrite: 'auto' }); }, { once: true });
      cv.addEventListener('ended', () => { if (m.userData.vids !== vids) return; try { cv.currentTime = at || 0; } catch {} cv.play().catch(() => {}); });
      cv.play().catch(() => { cv.muted = true; cv.play().catch(() => {}); });     // a browser that refuses the sound still shows the motion
    }
  }
  function stopOn(m) {
    const vids = m.userData.vids; if (!vids) return;
    m.material.uniforms.map.value = m.userData.still; m.userData.vt?.dispose(); m.userData.vt = null; m.userData.vids = null; m.userData.clipOn = false;
    if (m.userData.pulse) { m.userData.pulse.kill(); m.userData.pulse = null; }
    for (const v of vids) { v.pause(); v.removeAttribute('src'); v.load(); }
  }
  const hit = () => { ray.setFromCamera(ptr, camera); const h = ray.intersectObjects(G.tiles, false); return h.length ? h[0].object : null; };
  const scaleTo = (m, k, dur = 0.3) => gsap.to(m.scale, { x: m.userData.a * H * k, y: H * k, duration: dur * D, ease: 'power2.out', overwrite: 'auto' });
  function setHover(m) {
    if (m === G.hovered) return;
    if (G.hovered && G.hovered !== G.focused) { scaleTo(G.hovered, 1); gsap.to(G.hovered.material.uniforms.uO, { value: G.focused ? 0.12 : 1, duration: 0.3 * D }); stopOn(G.hovered); }
    G.hovered = m; host.style.cursor = m ? 'pointer' : 'grab';
    if (m && m !== G.focused) { scaleTo(m, 1.1); gsap.to(m.material.uniforms.uO, { value: 1, duration: 0.3 * D }); if (!RM) playOn(m, { loop: m.userData.item.loop }); }
    tipFor(m);
  }
  function tipFor(m) {
    if (!m) { tip.classList.remove('on'); return; }
    const it = m.userData.item; tip.textContent = (m === G.focused ? (G.words.open + ' · ') : '') + (it.title || ''); tip.classList.add('on');
  }
  function focus(m) {
    const old = G.focused; if (old && old !== m) { stopOn(old); scaleTo(old, 1, 0.4); }
    G.focused = m; G.tween = true;
    const ty = -m.userData.lon, tx = m.userData.lat;
    const cur = ((rot.y % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2); let dy = ((ty - cur) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
    rot.y = cur; rot.vx = rot.vy = 0;
    gsap.to(rot, { x: tx, y: cur + dy, duration: 1.2 * D, ease: 'power3.inOut', overwrite: 'auto', onComplete: () => { G.tween = false; } });
    cam.dT = G.R + 6;
    for (const t of G.tiles) gsap.to(t.material.uniforms.uO, { value: t === m ? 1 : 0.12, duration: 0.5 * D, overwrite: 'auto' });
    scaleTo(m, 1.25, 0.6); tipFor(m);
    playOn(m, { loop: m.userData.item.loop, clip: m.userData.item.clip, at: m.userData.item.at, sound: true });
  }
  function unfocus() {
    const m = G.focused; if (!m) return; G.focused = null; G.tween = false;
    cam.dT = G.R * 3.1; scaleTo(m, 1, 0.5); stopOn(m);
    for (const t of G.tiles) gsap.to(t.material.uniforms.uO, { value: 1, duration: 0.5 * D, overwrite: 'auto' });
    tipFor(G.hovered);
  }
  function pointerPos(e) { const r = host.getBoundingClientRect(); ptr.x = ((e.clientX - r.left) / r.width) * 2 - 1; ptr.y = -((e.clientY - r.top) / r.height) * 2 + 1; }
  host.addEventListener('pointerdown', e => { if (e.button !== undefined && e.button !== 0) return; drag.on = true; drag.moved = 0; drag.x = e.clientX; drag.y = e.clientY; drag.id = e.pointerId; host.setPointerCapture?.(e.pointerId); host.style.cursor = 'grabbing'; });
  host.addEventListener('pointermove', e => {
    pointerPos(e);
    if (drag.on && e.pointerId === drag.id) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
      if (drag.moved > 4) { G.tween = false; gsap.killTweensOf(rot); rot.vy = dx * 0.0045; rot.vx = dy * 0.0035; if (G.focused && drag.moved > 10) unfocus(); }
      return;
    }
    if (e.pointerType === 'mouse') { setHover(hit()); tip.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 18}px)`; }
  });
  const up = e => {
    if (!drag.on || e.pointerId !== drag.id) return; drag.on = false; host.style.cursor = G.hovered ? 'pointer' : 'grab';
    if (drag.moved > 6) return;                                             // a drag, not a tap
    pointerPos(e); const m = hit();
    if (!m) { if (G.focused) unfocus(); return; }
    if (m === G.focused) { m.userData.item.open?.(); return; }             // the second tap opens it
    focus(m);
  };
  host.addEventListener('pointerup', up); host.addEventListener('pointercancel', () => { drag.on = false; });
  host.addEventListener('pointerleave', () => { if (!drag.on) setHover(null); });
  host.addEventListener('wheel', e => { e.preventDefault(); cam.dT = Math.max(cam.min, Math.min(cam.max, cam.dT + e.deltaY * 0.02)); }, { passive: false });
  // pinch on phones: the distance between two touches sets the camera distance
  host.addEventListener('touchmove', e => { if (e.touches.length === 2) { const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY); if (drag.pinch) cam.dT = Math.max(cam.min, Math.min(cam.max, cam.dT * drag.pinch / d)); drag.pinch = d; drag.on = false; e.preventDefault(); } }, { passive: false });
  host.addEventListener('touchend', () => { drag.pinch = 0; });
  addEventListener('resize', () => { if (G.on) resize(); });

  return {
    build,
    words(w) { G.words = w; },
    show() {
      if (G.on) return; G.on = true; resize();
      if (G.focused) unfocus();
      G.tiles.forEach((m, i) => { m.scale.set(0, 0, 1); gsap.to(m.scale, { x: m.userData.a * H, y: H, duration: 0.7 * D, ease: 'back.out(1.6)', delay: Math.min(0.5, i * 0.012) * D, overwrite: 'auto' }); });
      frame();
    },
    hide() { if (!G.on) return; G.on = false; cancelAnimationFrame(G.raf); setHover(null); if (G.focused) unfocus(); for (const t of G.tiles) stopOn(t); gsap.killTweensOf(rot); G.tween = false; },
    get focused() { return !!G.focused; },
    unfocus,
    get count() { return G.items.length; },
  };
}
