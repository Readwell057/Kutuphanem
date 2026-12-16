// Kütüphanem — 3B okuma salonu. (Folio © 2026 Guldeniz Bektas, MIT)
// Folio — the 3D reading hall. Ported from the Claude Design mockup (Library.dc.html),
// with extra depth: intro fly-in, window light shafts, floating dust, drag-to-look in
// the wide view, and a book that slides off the shelf when you pick it.
import * as T from 'three';

// Mobil cihazlar için hafif malzeme: fiziksel tabanlı yerine Lambert.
const lit = ({ roughness, metalness, ...o }) => new T.MeshLambertMaterial(o);
const SLOT_PICK_OUT = 0.16;
const SLOT_PICK_TURN = -0.55;

export class LibraryScene {
  constructor(host, { onHover, onPick, onWideChange, onFoundClear, onFreeChange } = {}) {
    this.onFreeChange = onFreeChange || (() => {});
    this.free = null; // serbest yakınlaştırma: { x, y, dist }
    this.host = host;
    this.onFoundClear = onFoundClear || (() => {});
    this.found = null;
    this.shelves = []; this.shelfNames = {}; this.plates = [];
    this.onHover = onHover || (() => {});
    this.onPick = onPick || (() => {});
    this.onWideChange = onWideChange || (() => {});
    this.phase = 'intro';
    this.modalOpen = false;
    this.wide = false;
    this.hover = null;
    this.day = false;
    // Dokunmatik ekranda kamera parmağı takip etmesin.
    this.touch = window.matchMedia('(pointer: coarse)').matches;
    this.parallax = !this.touch;
    this.imgs = {};
  }

  async init({ goalN = 0, books = {} } = {}) {
    try {
      // Türkçe harfler (ş, ğ, İ) ayrı bir yazı tipi alt kümesinde; örnek metinle yüklet.
      const tr = 'AaÇçĞğİıÖöŞşÜü';
      await Promise.all([
        document.fonts.load('600 40px "Cormorant Garamond"', tr),
        document.fonts.load('400 30px "Cormorant Garamond"', tr),
        document.fonts.load('italic 400 20px "Lora"', tr),
      ]);
    } catch (e) { /* fonts optional */ }
    this.books = books;
    const host = this.host;
    const R = this.renderer = new T.WebGLRenderer({ antialias: true });
    R.setPixelRatio(Math.min(window.devicePixelRatio, 1.6));
    R.shadowMap.enabled = false;
    R.toneMapping = T.ACESFilmicToneMapping; R.outputColorSpace = T.SRGBColorSpace;
    host.appendChild(R.domElement); R.domElement.style.display = 'block';
    R.domElement.style.touchAction = 'none';
    this.scene = new T.Scene(); this.scene.background = new T.Color('#120e0b'); this.scene.fog = new T.Fog('#120e0b', 10, 22);
    const cam = this.cam = new T.PerspectiveCamera(42, 1, 0.03, 60);
    this.rnd = this.seeded(11);
    this.unit = new T.BoxGeometry(1, 1, 1);
    this.pageMat = lit({ color: '#e4dac2', roughness: .95 });
    this.makePool();
    this.slotGeo = this.unit.clone();
    // Alt ve arka yüzler hiç görünmez.
    this.slotGeo.groups = this.slotGeo.groups.filter((_, i) => i !== 3 && i !== 5);
    this.decor = [];
    this.buildHall(); this.buildLights(); this.buildAtmosphere();
    this.bakeStatic();
    this.rebuildDecor();
    document.addEventListener('visibilitychange', () => { this.dirty = true; });
    this.slots = []; this.reserved = [];
    this.overview = { pos: new T.Vector3(0, 1.72, 7.4), look: new T.Vector3(0, 2.05, 0) };
    // Intro fly-in starts high in the gallery and glides down to the overview.
    this.camPos = new T.Vector3(0, 3.9, 9.6); this.camLook = new T.Vector3(0, 3.4, 0);
    this.dim = 1; this.spotI = 0; this.tweens = []; this.mouse = { x: 0, y: 0 };
    this.look = { yaw: 0, pitch: 0, ty: 0, tp: 0 };
    this.applyTime();
    const resize = () => {
      const w = host.clientWidth, h = host.clientHeight;
      R.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); this.fitOverview(); this.dirty = true;
      if (!this.free && this.found != null && this.slots[this.found]) { const view = this.slotView(this.found); this.camPos.copy(view.pos); this.camLook.copy(view.look); }
    };
    this.ro = new ResizeObserver(resize); this.ro.observe(host); resize();
    this.bindInput();
    if (goalN > 0) { this.reserve(goalN); this.phase = 'shelf'; this.focusZone(3.4); }
    else this.moveCam(this.overview, 3400);
    const loop = (t) => { if (this.dead) return; this.raf = requestAnimationFrame(loop); this.tick(t); };
    this.raf = requestAnimationFrame(loop);
  }

  dispose() {
    this.dead = true; cancelAnimationFrame(this.raf);
    if (this.ro) this.ro.disconnect();
    if (this.renderer) { this.renderer.dispose(); this.renderer.domElement.remove(); }
  }

  bindInput() {
    const R = this.renderer, cam = this.cam;
    const ray = new T.Raycaster(), v = new T.Vector2();
    const pick = (e) => {
      const r = R.domElement.getBoundingClientRect();
      v.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      this.mouse.x = v.x; this.mouse.y = v.y;
      if (this.phase !== 'shelf' || this.modalOpen) return null;
      ray.setFromCamera(v, cam);
      const hit = ray.intersectObjects(this.slots, false)[0];
      if (hit) return hit.object.userData.slot;
      return this.touch && !this.wide ? nearest(e.clientX - r.left, e.clientY - r.top, r) : null;
    };
    // Kitap sırtları ince: parmak biraz kaçarsa en yakın yeri seç.
    const nearest = (px, py, r) => {
      const p = new T.Vector3(); let best = null, bestD = 28;
      this.slots.forEach(m => {
        const sx = (x, y) => { p.set(x, y, m.position.z + m.scale.z / 2).project(cam); return [(p.x + 1) / 2 * r.width, (1 - p.y) / 2 * r.height]; };
        const [cx, top] = sx(m.position.x, m.position.y + m.scale.y / 2);
        const [, bottom] = sx(m.position.x, m.position.y - m.scale.y / 2);
        const d = Math.abs(px - cx);
        if (d < bestD && py > top - 16 && py < bottom + 16) { bestD = d; best = m.userData.slot; }
      });
      return best;
    };
    const canvas = R.domElement;
    const fingers = new Map(); let drag = null, last = null;
    const two = () => {
      const [a, b] = [...fingers.values()];
      return { gap: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    };
    const active = () => this.phase === 'shelf' && !this.modalOpen;

    canvas.addEventListener('pointerdown', (e) => {
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size === 1) drag = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, yaw: this.look.ty, pitch: this.look.tp, moved: false };
      else { if (drag) drag.moved = true; last = two(); }
    });
    canvas.addEventListener('pointermove', (e) => {
      const f = fingers.get(e.pointerId);
      if (f) { f.x = e.clientX; f.y = e.clientY; }
      // İki parmak: parmakların ortasındaki noktaya doğru yakınlaş / uzaklaş.
      if (fingers.size >= 2) {
        const now = two();
        if (active() && last && now.gap > 10 && last.gap > 10) {
          this.enterFree();
          this.zoomAt(last.gap / now.gap, now.x, now.y);
          this.panBy(now.x - last.x, now.y - last.y);
        }
        last = now; return;
      }
      // Tek parmak: geniş görünümde etrafa bak, diğer durumda raflar arasında gez.
      if (f && drag && active()) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) > 9) { drag.moved = true; drag.lx = e.clientX; drag.ly = e.clientY; }
        if (drag.moved) {
          if (this.wide) {
            this.look.ty = Math.max(-1.0, Math.min(1.0, drag.yaw - dx * .0035));
            this.look.tp = Math.max(-.35, Math.min(.5, drag.pitch + dy * .0028));
          } else {
            this.enterFree();
            this.panBy(e.clientX - drag.lx, e.clientY - drag.ly);
          }
          drag.lx = e.clientX; drag.ly = e.clientY;
          return;
        }
      }
      const s = pick(e);
      if (s !== this.hover) { this.hover = s; this.onHover(s); }
      canvas.style.cursor = s != null ? 'pointer' : 'grab';
    });
    const lift = (e) => {
      if (!fingers.delete(e.pointerId)) return;
      last = fingers.size >= 2 ? two() : null;
      // Bir parmak kaldı: görüntü sıçramasın.
      if (fingers.size === 1 && drag) {
        const [f] = fingers.values();
        Object.assign(drag, { x: f.x, y: f.y, lx: f.x, ly: f.y, yaw: this.look.ty, pitch: this.look.tp, moved: true });
      }
    };
    window.addEventListener('pointerup', lift); window.addEventListener('pointercancel', lift);
    canvas.addEventListener('pointerleave', () => { if (this.hover != null) { this.hover = null; this.onHover(null); } });
    canvas.addEventListener('click', (e) => {
      if (drag && drag.moved) return;
      const s = pick(e);
      if (s == null) { if (this.found != null) { this.clearHighlight(); this.onFoundClear(); } return; }
      if (this.touch) this.hover = null;
      if (this.wide) this.setWide(false); else this.onPick(s);
    });
    canvas.addEventListener('wheel', (e) => {
      if (!active()) return;
      e.preventDefault(); this.enterFree(); this.zoomAt(Math.exp(e.deltaY * .0015), e.clientX, e.clientY);
    }, { passive: false });
  }

  // ───────────────────────────── serbest yakınlaştırma
  clampFree(f) {
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    f.x = clamp(f.x, -5.9, 5.9); f.y = clamp(f.y, .2, 4.9);
    // Üst katta balkon var; oraya fazla sokulup duvarın içine girme.
    const min = .28 + .57 * clamp((f.y - 2.2) / .3, 0, 1);
    f.dist = clamp(f.dist, min, Math.max(1.5, this.overview.pos.z - this.D));
    return f;
  }
  enterFree() {
    if (this.free) return;
    this.tweens = this.tweens.filter(t => t.tag !== 'cam');
    this.free = this.clampFree({ x: this.camLook.x, y: this.camLook.y, dist: this.camPos.z - this.D });
    this.look.ty = this.look.tp = this.look.yaw = this.look.pitch = 0;
    if (this.wide) { this.wide = false; this.onWideChange(false); }
    // Diğer raflar da görünsün diye salonu aydınlat.
    const d0 = this.dim; this.tween(700, (e) => { this.dim = d0 + (.85 - d0) * e; }, 'light');
    this.applyFree(); this.onFreeChange(true);
  }
  leaveFree() {
    if (!this.free) return;
    this.free = null; this.tweens = this.tweens.filter(t => t.tag !== 'zoom'); this.onFreeChange(false);
  }
  applyFree() {
    const f = this.free; if (!f) return;
    this.camPos.set(f.x, f.y, this.D + f.dist); this.camLook.set(f.x, f.y, 0);
    this.dirty = true;
  }
  // factor < 1 yakınlaştırır. (px, py) ekrandaki sabit kalacak nokta.
  zoomAt(factor, px, py) {
    const f = this.free; if (!f) return;
    const r = this.renderer.domElement.getBoundingClientRect(), tv = Math.tan(this.cam.fov * Math.PI / 360);
    const nx = px == null ? 0 : ((px - r.left) / r.width) * 2 - 1, ny = py == null ? 0 : 1 - ((py - r.top) / r.height) * 2;
    const before = f.dist;
    f.dist *= factor; this.clampFree(f);
    f.x += nx * tv * this.cam.aspect * (before - f.dist); f.y += ny * tv * (before - f.dist);
    this.clampFree(f); this.applyFree();
  }
  panBy(dx, dy) {
    const f = this.free; if (!f) return;
    const unit = 2 * f.dist * Math.tan(this.cam.fov * Math.PI / 360) / this.renderer.domElement.clientHeight;
    f.x -= dx * unit; f.y += dy * unit;
    this.clampFree(f); this.applyFree();
  }
  // + ve − düğmeleri
  zoomStep(factor) {
    if (this.phase !== 'shelf') return;
    this.enterFree();
    const d0 = this.free.dist, d1 = this.clampFree({ ...this.free, dist: d0 * factor }).dist;
    this.tween(500, (e) => { if (!this.free) return; this.free.dist = d0 + (d1 - d0) * e; this.clampFree(this.free); this.applyFree(); }, 'zoom');
  }
  resetView() { this.leaveFree(); this.focusZone(2); }

  // ───────────────────────────── helpers
  seeded(s) { return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
  cv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
  tex(c, rx = 1, ry = 1, rot = 0) {
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = 4;
    if (rot) { t.center.set(.5, .5); t.rotation = rot; }
    return t;
  }
  noise(g, w, h, n, a, light) {
    for (let i = 0; i < n; i++) {
      g.fillStyle = light && Math.random() < .5 ? `rgba(255,240,220,${Math.random() * a})` : `rgba(0,0,0,${Math.random() * a})`;
      g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random());
    }
  }
  wood(base, dark, w = 512, h = 512, lines = 170) {
    const [c, g] = this.cv(w, h);
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < lines; i++) {
      const y0 = Math.random() * h, amp = 1 + Math.random() * 7, f = .004 + Math.random() * .02, ph = Math.random() * 9;
      g.strokeStyle = `rgba(${dark},${.04 + Math.random() * .16})`; g.lineWidth = .5 + Math.random() * 2.6; g.beginPath();
      for (let x = 0; x <= w; x += 8) { const y = y0 + Math.sin(x * f + ph) * amp + Math.sin(x * .0021 + i) * 4; x ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
    }
    for (let i = 0; i < 6; i++) {
      const x = Math.random() * w, y = Math.random() * h;
      const gr = g.createRadialGradient(x, y, 0, x, y, 40 + Math.random() * 80);
      gr.addColorStop(0, `rgba(${dark},.12)`); gr.addColorStop(1, `rgba(${dark},0)`);
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }
    this.noise(g, w, h, 5000, .07);
    return c;
  }
  box(w, h, d, mat, x, y, z, parent, cast = true) {
    const m = new T.Mesh(this.unit, mat);
    m.scale.set(w, h, d); m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = true;
    (parent || this.scene).add(m); return m;
  }

  // ───────────────────────────── books
  makePool() {
    const pal = ['#6b2a22', '#2f4a3a', '#1f2d44', '#8a6a3a', '#d9cfb8', '#4a3a5a', '#7a3d2a', '#2a2622', '#a7814a', '#5c6b4a', '#9b3b2f', '#3c5560', '#e6dcc5', '#3a2a20', '#7d6a4e', '#243a3a', '#b8a888', '#5a2a2e'];
    this.pool = [];
    for (let i = 0; i < 16; i++) {
      const color = pal[i % pal.length];
      this.pool.push({
        spine: lit({ map: this.spine({ color, w: 64, h: 448 }), roughness: .72 }),
        cover: lit({ color, roughness: .75 }),
      });
    }
  }
  spine({ color, title, author, num, w = 48, h = 320, ghost }) {
    const [c, g] = this.cv(w, h), r = this.rnd;
    g.fillStyle = color; g.fillRect(0, 0, w, h);
    this.noise(g, w, h, w * h / 6, .1, true);
    const gr = g.createLinearGradient(0, 0, w, 0);
    gr.addColorStop(0, 'rgba(0,0,0,.45)'); gr.addColorStop(.18, 'rgba(0,0,0,.08)'); gr.addColorStop(.45, 'rgba(255,240,220,.1)'); gr.addColorStop(.8, 'rgba(0,0,0,.1)'); gr.addColorStop(1, 'rgba(0,0,0,.5)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    const lum = parseInt(color.slice(1, 3), 16) * .3 + parseInt(color.slice(3, 5), 16) * .59 + parseInt(color.slice(5, 7), 16) * .11;
    const gold = lum > 150 ? '#5a4220' : '#d2b072';
    if (ghost) {
      g.strokeStyle = 'rgba(160,111,36,.5)'; g.lineWidth = 2; g.setLineDash([6, 6]); g.strokeRect(5, 5, w - 10, h - 10); g.setLineDash([]);
      g.fillStyle = '#a06f24'; g.font = `600 ${w * .44}px "Cormorant Garamond"`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(num).padStart(2, '0'), w / 2, h * .86); g.fillRect(w * .3, h * .1, w * .4, 2);
      return this.tex(c);
    }
    const style = title ? 1 : Math.floor(r() * 4);
    g.fillStyle = gold;
    if (style <= 1) [.06, .075, .92, .935].forEach(p => g.fillRect(0, h * p, w, Math.max(1.5, h * .006)));
    if (style === 2) { g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, h * .12, w, h * .22); g.fillStyle = gold; g.fillRect(0, h * .12, w, 2); g.fillRect(0, h * .34, w, 2); }
    if (style === 3) { g.fillStyle = 'rgba(240,230,210,.85)'; g.fillRect(w * .12, h * .1, w * .76, h * .16); }
    if (title) {
      g.save(); g.translate(w / 2, h / 2); g.rotate(-Math.PI / 2);
      g.fillStyle = gold; g.textBaseline = 'middle'; g.textAlign = 'center';
      let fs = w * .44; g.font = `600 ${fs}px "Cormorant Garamond"`;
      const maxL = h * .6; let t = title;
      while (g.measureText(t).width > maxL && fs > w * .28) { fs -= 1; g.font = `600 ${fs}px "Cormorant Garamond"`; }
      while (g.measureText(t).width > maxL && t.length > 3) t = t.slice(0, -2) + '…';
      g.fillText(t, -h * .06, -w * .02);
      if (author) {
        g.font = `italic 400 ${w * .26}px "Lora"`;
        let a = author.split(' ').slice(-1)[0];
        while (g.measureText(a).width > h * .2 && a.length > 3) a = a.slice(0, -2) + '…';
        g.fillText(a, h * .34, 0);
      }
      g.restore();
    } else if (style !== 3 && r() < .8) {
      g.fillStyle = gold; const len = h * (.15 + r() * .25); g.fillRect(w * .44, h * .42 - len / 2, w * .12, len);
      if (r() < .6) g.fillRect(w * .46, h * .7, w * .08, h * .06);
    } else if (style === 3) { g.fillStyle = 'rgba(40,30,20,.6)'; g.fillRect(w * .45, h * .13, w * .1, h * .1); }
    return this.tex(c);
  }
  poolMats(p) { const q = this.pool[p]; return [q.cover, q.cover, this.pageMat, this.pageMat, q.spine, this.pageMat]; }

  fillDecor(row, xs, sink) {
    const r = this.rnd, D = row.D, P = this.pool.length;
    let x = xs; const x1 = row.x1 - .004; let guard = 0;
    while (guard++ < 200) {
      const p = r();
      if (p < .05 && x + .32 < x1) {
        const n = 2 + Math.floor(r() * 3); let yy = row.y, maxH = 0;
        for (let k = 0; k < n; k++) {
          const t = .025 + r() * .03, h = .2 + r() * .08, d = .15 + r() * .06;
          sink({ t, h, d, x: x + .15 + (r() - .5) * .02, y: yy + t / 2, z: D - .025 - d / 2, rz: Math.PI / 2 + (r() - .5) * .06, p: Math.floor(r() * P) });
          yy += t; maxH = Math.max(maxH, h);
        }
        x += maxH + .015; continue;
      }
      if (p < .09) { x += .02 + r() * .05; continue; }
      const t = .02 + Math.pow(r(), 1.6) * .045, h = Math.min(row.clear - .02, .19 + r() * .14), d = Math.min(D - .04, .14 + r() * .1);
      const pi = Math.floor(r() * P);
      if (x + t > x1) {
        const rem = x1 - x;
        if (rem > .07) {
          const lt = .028, lh = Math.min(.26, row.clear - .04), a = Math.min(.42, Math.asin(Math.min(.9, (rem - lt) / lh)));
          const s = Math.sin(a), c = Math.cos(a);
          sink({ t: lt, h: lh, d: .18, x: x + lt / 2 * c + lh / 2 * s, y: row.y + lt / 2 * s + lh / 2 * c, z: D - .025 - .09, rz: a, p: pi });
        }
        break;
      }
      sink({ t, h, d, x: x + t / 2, y: row.y + h / 2, z: D - .018 - d / 2 - r() * .012, rz: (r() - .5) * .012, p: pi });
      x += t + (r() < .2 ? .002 : 0);
    }
  }
  bookMesh(b) {
    const m = new T.Mesh(this.unit, this.poolMats(b.p));
    m.scale.set(b.t, b.h, b.d); m.position.set(b.x, b.y, b.z); m.rotation.z = b.rz;
    return m;
  }
  rowSink(row) { return (b) => row.records.push(b); }
  clearRow(row) {
    row.records = [];
    row.meshes.forEach(m => {
      this.scene.remove(m);
      m.material.forEach(mt => { if (mt.map) mt.map.dispose(); if (mt !== this.pageMat) mt.dispose(); });
    });
    row.meshes = [];
  }

  // Aynı malzemeyi kullanan bütün kutuları tek geometride toplar.
  // Binlerce çizim çağrısı birkaç düzineye iner.
  merge(meshes) {
    const base = this.flatUnit || (this.flatUnit = this.unit.toNonIndexed());
    const buckets = new Map();
    const v = new T.Vector3(), nm = new T.Matrix3();
    meshes.forEach(m => {
      m.updateWorldMatrix(true, false);
      nm.getNormalMatrix(m.matrixWorld);
      const many = Array.isArray(m.material);
      base.groups.forEach((g, face) => {
        if (many && !m.userData.full && (face === 3 || face === 5)) return;
        const mt = many ? m.material[face] : m.material;
        let bk = buckets.get(mt);
        if (!bk) buckets.set(mt, bk = { position: [], normal: [], uv: [] });
        const P = base.attributes.position, N = base.attributes.normal, U = base.attributes.uv;
        for (let i = g.start; i < g.start + g.count; i++) {
          v.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld); bk.position.push(v.x, v.y, v.z);
          v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); bk.normal.push(v.x, v.y, v.z);
          bk.uv.push(U.getX(i), U.getY(i));
        }
      });
    });
    return [...buckets].map(([mt, bk]) => {
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.Float32BufferAttribute(bk.position, 3));
      geo.setAttribute('normal', new T.Float32BufferAttribute(bk.normal, 3));
      geo.setAttribute('uv', new T.Float32BufferAttribute(bk.uv, 2));
      const mesh = new T.Mesh(geo, mt);
      mesh.matrixAutoUpdate = false;
      return mesh;
    });
  }
  bakeStatic() {
    this.scene.updateMatrixWorld(true);
    const list = [];
    this.scene.traverse(o => { if (o.isMesh && !o.isInstancedMesh && o.geometry === this.unit) list.push(o); });
    const merged = this.merge(list);
    list.forEach(m => m.removeFromParent());
    merged.forEach(m => this.scene.add(m));
  }
  // Ayrılan rafların süs kitapları hedef değiştikçe yeniden birleştirilir.
  rebuildDecor() {
    this.decor.forEach(m => { this.scene.remove(m); m.geometry.dispose(); });
    this.decor = this.merge(this.rows.flatMap(r => r.records.map(b => this.bookMesh(b))));
    this.decor.forEach(m => this.scene.add(m));
    this.dirty = true;
  }

  // ───────────────────────────── architecture
  buildCase({ parent, W, H, D, L, B = 3, plinth = .12, crown = .1, interactive, shadows = true }) {
    const side = .05, div = .035, board = .028;
    const mat = this.woodMat, vmat = this.woodMatV, back = this.backMat;
    const bayW = (W - 2 * side - (B - 1) * div) / B, clear = (H - plinth - crown - (L - 1) * board) / L;
    const bx = (w, h, d, m, x, y, z) => this.box(w, h, d, m, x, y, z, parent, shadows);
    bx(side, H, D + .01, vmat, -W / 2 + side / 2, H / 2, D / 2);
    bx(side, H, D + .01, vmat, W / 2 - side / 2, H / 2, D / 2);
    const bx0 = (b) => -W / 2 + side + b * (bayW + div);
    for (let b = 0; b < B - 1; b++) bx(div, H - plinth - crown, D - .01, vmat, bx0(b) + bayW + div / 2, plinth + (H - plinth - crown) / 2, D / 2);
    bx(W, plinth, D, mat, 0, plinth / 2, D / 2);
    bx(W + .06, crown, D + .04, mat, 0, H - crown / 2, D / 2 + .01);
    bx(W + .08, .02, .02, mat, 0, H - crown - .01, D + .02);
    bx(W - 2 * side, H - plinth - crown, .014, back, 0, plinth + (H - plinth - crown) / 2, .007);
    for (let l = 1; l < L; l++) {
      const yc = plinth + l * clear + (l - 1) * board + board / 2;
      bx(W - 2 * side, board, D - .012, mat, 0, yc, D / 2);
      bx(W - 2 * side, .034, .016, mat, 0, yc - .003, D - .006);
    }
    const rows = [];
    for (let b = 0; b < B; b++) for (let l = 0; l < L; l++) rows.push({ b, l, x0: bx0(b), x1: bx0(b) + bayW, y: plinth + l * (clear + board), clear, D, meshes: [], records: [] });
    if (interactive) { this.rows = rows; this.D = D; rows.forEach(row => this.fillDecor(row, row.x0 + .006, this.rowSink(row))); return; }
    rows.forEach(row => this.fillDecor(row, row.x0 + .006, (b) => parent.add(this.bookMesh(b))));
  }

  buildHall() {
    const S = this.scene;
    const wc = this.wood('#4a2e1c', '22,10,4');
    this.woodMat = lit({ map: this.tex(wc), roughness: .5 });
    this.woodMatV = lit({ map: this.tex(wc, 1, 1, Math.PI / 2), roughness: .5 });
    this.backMat = lit({ map: this.tex(this.wood('#2a1a10', '10,5,2'), 3, 1, Math.PI / 2), roughness: .7 });
    const mat = this.woodMat, vmat = this.woodMatV;
    const HW = this.HW = 6.6, DEP = this.DEP = 10, CEIL = this.CEIL = 5.7;
    const plane = (w, h, m, x, y, z, rx, ry) => { const p = new T.Mesh(new T.PlaneGeometry(w, h), m); p.position.set(x, y, z); p.rotation.set(rx || 0, ry || 0, 0); p.receiveShadow = true; S.add(p); return p; };
    // plaster
    const [pc, pg] = this.cv(1024, 1024);
    pg.fillStyle = '#4b4034'; pg.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 40; i++) {
      const x = Math.random() * 1024, y = Math.random() * 1024, r = 60 + Math.random() * 200;
      const gr = pg.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, Math.random() < .5 ? 'rgba(110,96,78,.16)' : 'rgba(10,8,6,.16)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      pg.fillStyle = gr; pg.fillRect(0, 0, 1024, 1024);
    }
    this.noise(pg, 1024, 1024, 26000, .06, true);
    const wall = lit({ map: this.tex(pc, 3, 1.5), roughness: .92 });
    plane(HW * 2, CEIL, wall, 0, CEIL / 2, -.02);
    plane(DEP, CEIL, wall, -HW, CEIL / 2, DEP / 2, 0, Math.PI / 2);
    plane(DEP, CEIL, wall, HW, CEIL / 2, DEP / 2, 0, -Math.PI / 2);
    plane(HW * 2, CEIL, wall, 0, CEIL / 2, DEP, 0, Math.PI);
    // marble floor
    const [fc, fg] = this.cv(1024, 1024), ts = 128;
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
      const dark = (i + j) % 2; const l = dark ? 14 + Math.random() * 3 : 74 + Math.random() * 5;
      fg.fillStyle = `hsl(${dark ? 20 : 38},${dark ? 8 : 14}%,${l}%)`; fg.fillRect(i * ts, j * ts, ts, ts);
    }
    for (let k = 0; k < 260; k++) {
      fg.strokeStyle = `rgba(${Math.random() < .5 ? '255,250,240' : '40,30,20'},${.03 + Math.random() * .08})`; fg.lineWidth = .5 + Math.random() * 1.5; fg.beginPath();
      let x = Math.random() * 1024, y = Math.random() * 1024; fg.moveTo(x, y);
      for (let s = 0; s < 6; s++) { x += (Math.random() - .3) * 60; y += (Math.random() - .5) * 60; fg.lineTo(x, y); }
      fg.stroke();
    }
    fg.strokeStyle = 'rgba(20,14,10,.5)'; fg.lineWidth = 1.5;
    for (let i = 0; i <= 8; i++) { fg.beginPath(); fg.moveTo(i * ts, 0); fg.lineTo(i * ts, 1024); fg.stroke(); fg.beginPath(); fg.moveTo(0, i * ts); fg.lineTo(1024, i * ts); fg.stroke(); }
    this.noise(fg, 1024, 1024, 18000, .05, true);
    plane(HW * 2, DEP, lit({ map: this.tex(fc, HW * 2 / 5.2, DEP / 5.2), roughness: .3, metalness: .05 }), 0, 0, DEP / 2, -Math.PI / 2, 0);
    // ceiling + beams
    const dark = lit({ color: '#1e140d', roughness: .8 });
    plane(HW * 2, DEP, dark, 0, CEIL, DEP / 2, Math.PI / 2, 0);
    for (let x = -HW + .9; x < HW; x += 1.65) this.box(.22, .32, DEP, mat, x, CEIL - .16, DEP / 2, S, false);
    for (let z = 1.4; z < DEP; z += 2.2) this.box(HW * 2, .26, .2, mat, 0, CEIL - .13, z, S, false);
    // back wall: 3 lower cases, gallery, 3 upper cases
    const xs = [-4.3, 0, 4.3];
    xs.forEach(x => {
      if (x === 0) { this.buildCase({ parent: S, W: 3.9, H: 2.55, D: .34, L: 6, interactive: true }); return; }
      const g = new T.Group(); g.position.set(x, 0, 0); S.add(g);
      this.buildCase({ parent: g, W: 3.9, H: 2.55, D: .34, L: 6 });
    });
    [-6.45, -2.15, 2.15, 6.45].forEach(x => {
      const w = Math.abs(x) > 6 ? .3 : .4;
      this.box(w, 2.6, .46, vmat, x, 1.3, .23);
      this.box(w + .08, .18, .52, mat, x, .09, .26); this.box(w + .08, .12, .52, mat, x, 2.6, .26);
      for (let f = -1; f <= 1; f++) this.box(.03, 2.1, .02, this.backMat, x + f * w * .28, 1.3, .465, S, false);
    });
    const ux = 2.78;
    this.box(HW * 2, .12, 1.0, mat, 0, 2.72, .5);
    this.box(HW * 2, .24, .05, vmat, 0, 2.7, 1.0);
    this.box(HW * 2, .05, .06, mat, 0, 2.84, .96);
    this.box(HW * 2, .06, .1, mat, 0, 3.7, .96);
    const bal = new T.InstancedMesh(new T.CylinderGeometry(.018, .024, .82, 10), mat, 82), dm = new T.Object3D();
    for (let i = 0; i < 82; i++) { dm.position.set(-HW + .1 + i * .16, 3.27, .96); dm.updateMatrix(); bal.setMatrixAt(i, dm.matrix); }
    bal.castShadow = bal.receiveShadow = true; S.add(bal);
    xs.forEach(x => { const g = new T.Group(); g.position.set(x, ux, 0); S.add(g); this.buildCase({ parent: g, W: 3.9, H: 2.25, D: .3, L: 5, plinth: .08, shadows: false }); });
    [-6.45, -2.15, 2.15, 6.45].forEach(x => this.box(Math.abs(x) > 6 ? .3 : .36, 2.25, .36, vmat, x, ux + 1.125, .18, S, false));
    this.box(HW * 2, .22, .5, mat, 0, 5.14, .25, S, false);
    // left wall tall cases
    [2.6, 6.8].forEach(z => { const g = new T.Group(); g.position.set(-HW, 0, z); g.rotation.y = Math.PI / 2; S.add(g); this.buildCase({ parent: g, W: 3.9, H: 4.9, D: .34, L: 12, shadows: false }); });
    [.55, 4.7, 8.9].forEach(z => { this.box(.46, 5.0, .4, vmat, -HW + .23, 2.5, z, S, false); });
    this.box(.5, .25, DEP, mat, -HW + .25, 5.02, DEP / 2, S, false);
    // ladder against left lower case
    const brass = this.brass = lit({ color: '#a88550', metalness: .85, roughness: .32 });
    this.box(3.8, .025, .025, brass, -4.3, 2.36, .52);
    const lad = new T.Group(); lad.position.set(-3.5, 0, 1.24); lad.rotation.x = -.32; S.add(lad);
    this.box(.045, 2.62, .035, mat, -.23, 1.31, 0, lad); this.box(.045, 2.62, .035, mat, .23, 1.31, 0, lad);
    for (let y = .28; y < 2.5; y += .3) this.box(.42, .028, .06, mat, 0, y, 0, lad);
    // right wall windows
    const frame = lit({ color: '#cfc6b4', roughness: .6 });
    this.glass = new T.MeshBasicMaterial({ color: '#8fa3b5' });
    this.windows = [];
    [2.7, 6.6].forEach(wz => {
      const wy = 2.75, ww = 1.5, wh = 3.6;
      this.windows.push({ x: HW - .02, y: wy, z: wz, w: ww, h: wh });
      plane(ww, wh, this.glass, HW - .01, wy, wz, 0, -Math.PI / 2);
      this.box(.12, wh + .14, .1, frame, HW - .05, wy, wz - ww / 2, S, false); this.box(.12, wh + .14, .1, frame, HW - .05, wy, wz + ww / 2, S, false);
      this.box(.12, .1, ww + .1, frame, HW - .05, wy + wh / 2, wz, S, false); this.box(.18, .1, ww + .3, frame, HW - .08, wy - wh / 2, wz, S, false);
      this.box(.06, wh, .04, frame, HW - .04, wy, wz, S, false);
      for (let k = -1; k <= 2; k++) this.box(.06, .04, ww, frame, HW - .04, wy + k * .8, wz, S, false);
    });
    this.box(.03, .95, DEP, lit({ color: '#2a1d14', roughness: .6 }), HW - .015, .475, DEP / 2, S, false);
    // reading table + banker's lamps
    const tz = 3.9;
    this.box(3.4, .06, 1.1, mat, 0, .76, tz);
    this.box(3.2, .1, .96, vmat, 0, .68, tz);
    for (const [x, z] of [[-1.55, -.45], [1.55, -.45], [-1.55, .45], [1.55, .45]]) this.box(.09, .66, .09, vmat, x, .33, tz + z);
    this.lampMat = lit({ color: '#1d5236', roughness: .25, metalness: .2, emissive: '#0c3a20', emissiveIntensity: .4, side: T.DoubleSide });
    this.glowMat = new T.MeshBasicMaterial({ color: '#ffe2b0' });
        [-.85, .85].forEach(x => {
      const z = tz - .15;
      const base = new T.Mesh(new T.CylinderGeometry(.07, .08, .025, 32), brass); base.position.set(x, .8, z); base.castShadow = true; S.add(base);
      const stem = new T.Mesh(new T.CylinderGeometry(.008, .008, .34, 12), brass); stem.position.set(x, .97, z); S.add(stem);
      const sh = new T.Mesh(new T.CylinderGeometry(.075, .075, .32, 32, 1, true, 0, Math.PI), this.lampMat); sh.rotation.z = Math.PI / 2; sh.position.set(x, 1.15, z); sh.castShadow = true; S.add(sh);
      const gl = new T.Mesh(new T.PlaneGeometry(.3, .1), this.glowMat); gl.rotation.x = Math.PI / 2; gl.position.set(x, 1.152, z); S.add(gl);
      
    });
    for (let k = 0; k < 3; k++) {
      const b = { t: .035 + k * .006, h: .22 + k * .02, d: .16 };
      const m = new T.Mesh(this.unit, this.poolMats((k * 7) % this.pool.length)); m.scale.set(b.t, b.h, b.d); m.rotation.z = Math.PI / 2; m.rotation.y = .3 + k * .15;
      m.userData.full = true; m.position.set(.35, .79 + .02 + k * .04, tz + .1); m.castShadow = m.receiveShadow = true; S.add(m);
    }
    // pendants
    this.globeMat = lit({ color: '#fff1d8', emissive: '#ffcf8f', emissiveIntensity: 1.4, roughness: .3 });
        [-3.2, 0, 3.2].forEach(x => {
      const z = 4.6, y = 4.15;
      const gl = new T.Mesh(new T.SphereGeometry(.17, 32, 16), this.globeMat); gl.position.set(x, y, z); S.add(gl);
      const ch = new T.Mesh(new T.CylinderGeometry(.006, .006, CEIL - y - .17, 6), brass); ch.position.set(x, (CEIL + y + .17) / 2, z); S.add(ch);
      
    });
  }

  // Window light shafts + floating dust: the air of the room.
  buildAtmosphere() {
    const S = this.scene;
    const sunPos = new T.Vector3(14, 6.5, 6), sunTarget = new T.Vector3(0, 1.2, 1.2);
    const dir = sunTarget.clone().sub(sunPos).normalize();
    const L = 8.5;
    this.shaftMat = new T.ShaderMaterial({
      uniforms: { uI: { value: .1 }, uColor: { value: new T.Color('#fff1d6') } },
      vertexShader: `
        attribute float fade; varying float vFade; varying vec3 vN; varying vec3 vV;
        void main(){ vFade = fade; vN = normalize(normalMatrix * normal);
          vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `
        uniform float uI; uniform vec3 uColor; varying float vFade; varying vec3 vN; varying vec3 vV;
        void main(){ float a = uI * pow(1.0 - vFade, 1.7) * abs(dot(normalize(vN), normalize(vV)));
          gl_FragColor = vec4(uColor * a, a); }`,
      transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
    });
    this.windows.forEach(w => {
      // Split each window into its two panes so the mullion leaves a darker seam in the beam.
      [-1, 1].forEach(side => {
        const z0 = w.z + (side < 0 ? -w.w / 2 + .03 : .03), z1 = w.z + (side < 0 ? -.03 : w.w / 2 - .03);
        const y0 = w.y - w.h / 2 + .06, y1 = w.y + w.h / 2 - .06;
        const near = [new T.Vector3(w.x, y0, z0), new T.Vector3(w.x, y1, z0), new T.Vector3(w.x, y1, z1), new T.Vector3(w.x, y0, z1)];
        const far = near.map(p => p.clone().addScaledVector(dir, L));
        const pos = [], fade = [];
        for (let i = 0; i < 4; i++) {
          const a = near[i], b = near[(i + 1) % 4], c = far[(i + 1) % 4], d = far[i];
          [[a, 0], [b, 0], [c, 1], [a, 0], [c, 1], [d, 1]].forEach(([p, f]) => { pos.push(p.x, p.y, p.z); fade.push(f); });
        }
        const geo = new T.BufferGeometry();
        geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
        geo.setAttribute('fade', new T.Float32BufferAttribute(fade, 1));
        geo.computeVertexNormals();
        const m = new T.Mesh(geo, this.shaftMat); m.renderOrder = 2; m.frustumCulled = false; S.add(m);
      });
    });
  }

  buildLights() {
    const S = this.scene;
    this.hemi = new T.HemisphereLight('#ffe6c8', '#2a1c12', .5); S.add(this.hemi);
    this.front = new T.DirectionalLight('#ffdcb4', .6); this.front.position.set(-1, 3.5, 9); S.add(this.front);
    const sun = this.sun = new T.DirectionalLight('#c9d8ea', 1.2); sun.position.set(14, 6.5, 6); sun.target.position.set(0, 1.2, 1.2);
    S.add(sun); S.add(sun.target);
    const spot = this.spot = new T.SpotLight('#ffd49a', 0, 0, .3, .55, 1.6);
    S.add(spot); S.add(spot.target);
  }

  setDay(day) { this.day = day; this.applyTime(); }
  applyTime() {
    const day = this.day;
    this.lv = day
      ? { hemi: 1.7, front: 1.3, sun: 3.2, glow: .5, glass: '#e6eef2', exp: 1.0, shaft: .42, shaftC: '#fff1d6', dust: .7 }
      : { hemi: 1.25, front: 1.2, sun: .9, glow: 1.4, glass: '#6f8396', exp: 1.12, shaft: .16, shaftC: '#a9bedb', dust: .4 };
    this.glass.color.set(this.lv.glass); this.sun.color.set(day ? '#fff4e2' : '#b9cce2');
    this.renderer.toneMappingExposure = this.lv.exp;
    this.shaftMat.uniforms.uColor.value.set(this.lv.shaftC);
    this.shaftMat.visible = day; this.dirty = true;
  }

  // ───────────────────────────── reserved shelf
  reserve(N) {
    this.reserved.forEach(row => { this.clearRow(row); this.fillDecor(row, row.x0 + .006, this.rowSink(row)); });
    this.reserved = []; this.slots = []; this.found = null; this.leaveFree();
    this.clearPlates();
    const order = [[1, 3], [1, 2], [1, 4], [1, 1], [0, 3], [2, 3], [0, 2], [2, 2], [1, 5], [1, 0], [0, 4], [2, 4], [0, 1], [2, 1], [0, 5], [2, 5], [0, 0], [2, 0]];
    let rem = N, idx = 0;
    for (const [b, l] of order) {
      if (rem <= 0) break;
      const row = this.rows.find(r => r.b === b && r.l === l);
      const cap = Math.floor((row.x1 - row.x0 - .02) / .04), n = Math.min(cap, rem);
      this.clearRow(row);
      const start = row.x0 + .012;
      row.first = idx; row.count = n;
      for (let k = 0; k < n; k++) {
        const h = .25 + ((idx * 7919) % 5) * .009, d = .2;
        const cover = lit({ color: '#e9dfc9', roughness: .7 });
        const coverPx = lit({ color: '#e9dfc9', roughness: .6 });
        const sp = lit({ map: this.spine({ color: '#ece3cf', w: 48, h: 320, ghost: true, num: idx + 1 }), roughness: .68, emissive: '#ffcf86', emissiveIntensity: 0 });
        const m = new T.Mesh(this.slotGeo, [coverPx, cover, this.pageMat, this.pageMat, sp, this.pageMat]);
        m.scale.set(.035, h, d); m.castShadow = m.receiveShadow = true;
        m.position.set(start + k * .04 + .0175, row.y + h / 2, this.D - .02 - d / 2);
        m.userData = { slot: idx, basePos: m.position.clone(), pick: 0, hov: 0, glow: 0 };
        this.scene.add(m); row.meshes.push(m); this.slots.push(m);
        const bk = this.books[idx]; if (bk) this.applyBook(m, bk);
        idx++;
      }
      this.fillDecor(row, start + n * .04 + .008, this.rowSink(row));
      this.reserved.push(row); rem -= n;
    }
    this.shelves = this.reserved.map(r => ({ first: r.first, count: r.count, row: r }));
    this.buildPlates();
    this.rebuildDecor();
    let a = 1e9, bx = -1e9, c = 1e9, d = -1e9;
    this.slots.forEach(m => { a = Math.min(a, m.position.x); bx = Math.max(bx, m.position.x); c = Math.min(c, m.position.y - m.scale.y / 2); d = Math.max(d, m.position.y + m.scale.y / 2); });
    this.zone = { cx: (a + bx) / 2, cy: (c + d) / 2, w: bx - a + .1, h: d - c + .06 };
  }

  // ───────────────────────────── raf adları
  clearPlates() {
    this.plates.forEach(m => { this.scene.remove(m); if (m.material.map) m.material.map.dispose(); m.material.dispose(); });
    this.plates = [];
  }
  setShelfNames(names) { this.shelfNames = names || {}; if (this.shelves.length) { this.buildPlates(); this.dirty = true; } }
  buildPlates() {
    this.clearPlates();
    this.shelves.forEach((sh, k) => {
      const row = sh.row, name = ((this.shelfNames[k] || {}).name || '').trim();
      const text = name ? `${k + 1}. Raf · ${name}` : `${k + 1}. Raf`;
      const [c, g] = this.cv(1024, 80);
      const gr = g.createLinearGradient(0, 0, 0, 80); gr.addColorStop(0, '#d8b878'); gr.addColorStop(1, '#9a7840');
      g.fillStyle = gr; g.fillRect(0, 0, 1024, 80); g.strokeStyle = 'rgba(60,40,15,.6)'; g.lineWidth = 4; g.strokeRect(5, 5, 1014, 70);
      g.fillStyle = '#3a2810'; g.textAlign = 'center'; g.textBaseline = 'middle';
      let size = 52; g.font = `600 ${size}px "Cormorant Garamond"`;
      while (g.measureText(text).width > 960 && size > 20) { size -= 2; g.font = `600 ${size}px "Cormorant Garamond"`; }
      g.fillText(text, 512, 42);
      const w = Math.min(.36, row.x1 - row.x0 - .04);
      const m = this.box(w, w * 80 / 1024, .004, lit({ map: this.tex(c) }), row.x0 + .012 + w / 2, row.y - .02, this.D + .004);
      this.plates.push(m);
    });
  }
  shelfOf(i) { return this.shelves.findIndex(s => i >= s.first && i < s.first + s.count); }
  // Kamerayı bir rafa götürür; sonra istediğiniz kadar yakınlaşıp uzaklaşabilirsiniz.
  focusShelf(k) {
    const sh = this.shelves[k]; if (!sh || this.phase !== 'shelf') return;
    const row = sh.row, tv = Math.tan(this.cam.fov * Math.PI / 360);
    const w = row.x1 - row.x0, tgt = {
      x: (row.x0 + row.x1) / 2, y: row.y + row.clear / 2,
      dist: Math.max((row.clear / 2 + .07) / tv, (w / 2 + .05) / (tv * this.cam.aspect)),
    };
    this.enterFree(); const f = this.free, from = { ...f }; this.clampFree(tgt);
    this.tween(900, (e) => { if (!this.free) return; f.x = from.x + (tgt.x - from.x) * e; f.y = from.y + (tgt.y - from.y) * e; f.dist = from.dist + (tgt.dist - from.dist) * e; this.clampFree(f); this.applyFree(); }, 'zoom');
  }

  coverCanvas(f, i) {
    const [c, g] = this.cv(400, 540);
    const img = f.cover && this.imgs[f.cover];
    if (f.cover && img === undefined) {
      this.imgs[f.cover] = null;
      const im = new Image(); im.crossOrigin = 'anonymous';
      im.onload = () => { this.imgs[f.cover] = im; const m = this.slots[i]; if (m && m.userData.form && m.userData.form.cover === f.cover) this.setCover(m, m.userData.form); };
      im.onerror = () => { this.imgs[f.cover] = false; };
      im.src = f.cover;
    }
    if (img) {
      const s = Math.max(400 / img.width, 540 / img.height), w = img.width * s, h = img.height * s;
      g.drawImage(img, (400 - w) / 2, (540 - h) / 2, w, h);
    } else {
      g.fillStyle = f.color || '#6b2a22'; g.fillRect(0, 0, 400, 540); this.noise(g, 400, 540, 9000, .08, true);
      g.strokeStyle = 'rgba(225,173,102,.6)'; g.lineWidth = 2; g.strokeRect(40, 22, 338, 496);
      g.fillStyle = '#ecd3a0'; g.font = '600 46px "Cormorant Garamond"'; g.textBaseline = 'top';
      const words = (f.title || 'İsimsiz').split(' '); let line = '', y = 74;
      words.forEach(wd => { const t = line ? line + ' ' + wd : wd; if (g.measureText(t).width > 290 && line) { g.fillText(line, 66, y); y += 50; line = wd; } else line = t; });
      if (line) g.fillText(line, 66, y);
      g.font = 'italic 400 24px "Lora"'; g.fillStyle = 'rgba(236,211,160,.85)'; g.fillText(f.author || '', 66, 466);
    }
    const gr = g.createLinearGradient(0, 0, 34, 0); gr.addColorStop(0, 'rgba(0,0,0,.45)'); gr.addColorStop(.5, 'rgba(255,255,255,.1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 34, 540);
    return c;
  }
  setCover(m, f) {
    m.userData.form = f;
    const mt = m.material[0]; if (mt.map) mt.map.dispose();
    mt.map = this.tex(this.coverCanvas(f, m.userData.slot)); mt.color.set('#ffffff'); mt.needsUpdate = true; this.dirty = true;
  }
  applyBook(m, b) {
    const col = b.color || '#6b2a22', sp = m.material[4];
    if (sp.map) sp.map.dispose();
    sp.map = this.spine({ color: col, title: b.title || 'İsimsiz', author: b.author, w: 128, h: 896 });
    sp.emissiveIntensity = 0; sp.needsUpdate = true;
    m.material[1].color.set(col); this.setCover(m, b);
    m.userData.filled = true;
  }
  resetSlot(m) {
    const sp = m.material[4]; if (sp.map) sp.map.dispose();
    sp.map = this.spine({ color: '#ece3cf', w: 48, h: 320, ghost: true, num: m.userData.slot + 1 }); sp.needsUpdate = true;
    m.material[1].color.set('#e9dfc9');
    const c = m.material[0]; if (c.map) { c.map.dispose(); c.map = null; } c.color.set('#e9dfc9'); c.needsUpdate = true;
    m.userData.filled = false; m.userData.form = null; this.dirty = true;
  }

  // Public slot API used by the UI.
  setBooks(books) { this.books = books; }
  fillSlot(i, b) { const m = this.slots[i]; if (!m) return; this.applyBook(m, b); this.glowSlot(m); }
  emptySlot(i) { const m = this.slots[i]; if (m) this.resetSlot(m); }
  restoreSlot(i) { const m = this.slots[i]; if (!m) return; const b = this.books[i]; if (b) this.applyBook(m, b); else this.resetSlot(m); }
  previewSlot(i, f) { const m = this.slots[i]; if (m) this.setCover(m, f); }
  glowSlot(m) { const g0 = 1; this.tween(1600, (e) => { m.userData.glow = g0 * (1 - e); }, 'glow' + m.userData.slot); }
  pickSlot(i) {
    const m = this.slots[i]; if (!m) return;
    const p0 = m.userData.pick; this.tween(700, (e) => { m.userData.pick = p0 + (1 - p0) * e; }, 'pick' + i);
  }
  returnSlot(i) {
    const m = this.slots[i]; if (!m) return;
    const p0 = m.userData.pick; this.tween(650, (e) => { m.userData.pick = p0 * (1 - e); }, 'pick' + i);
  }

  // ───────────────────────────── camera
  fitOverview() {
    const cam = this.cam, tv = Math.tan(cam.fov * Math.PI / 360);
    const z = Math.min(9.3, Math.max(6.4, 4.7 / (tv * cam.aspect)));
    this.overview.pos.set(0, 1.72, z);
  }
  zoneView() {
    const z = this.zone, cam = this.cam, tv = Math.tan(cam.fov * Math.PI / 360);
    const dist = Math.max(.85, Math.max((z.h / 2 + .14) / tv, (z.w / 2 + .16) / (tv * cam.aspect)) * 1.12);
    return { pos: new T.Vector3(z.cx, z.cy + .02, this.D + dist), look: new T.Vector3(z.cx, z.cy - .03, this.D * .3) };
  }
  tween(dur, fn, tag) { dur *= .45; this.tweens = this.tweens.filter(t => !tag || t.tag !== tag); this.tweens.push({ t0: performance.now(), dur, fn, tag }); }
  ease(x) { return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; }
  moveCam(to, dur) {
    const fp = this.camPos.clone(), fl = this.camLook.clone();
    this.tween(dur, (e) => { this.camPos.lerpVectors(fp, to.pos, e); this.camLook.lerpVectors(fl, to.look, e); }, 'cam');
  }
  focusZone(dur = 2.6) {
    const z = this.zone;
    this.spot.position.set(z.cx, z.cy + 1.3, this.D + 1.7); this.spot.target.position.set(z.cx, z.cy, .05);
    this.spot.angle = Math.atan(Math.max(z.w, z.h) * .62 / this.spot.position.distanceTo(this.spot.target.position)) + .04;
    this.moveCam(this.zoneView(), dur * 1000);
    const d0 = this.dim, s0 = this.spotI;
    this.tween(dur * 1000, (e) => { this.dim = d0 + (.3 - d0) * e; this.spotI = s0 + (1 - s0) * e; }, 'light');
  }
  unfocus() {
    this.leaveFree();
    this.wide = false; this.look.ty = this.look.tp = 0;
    this.moveCam(this.overview, 2000);
    const d0 = this.dim, s0 = this.spotI;
    this.tween(2000, (e) => { this.dim = d0 + (1 - d0) * e; this.spotI = s0 * (1 - e); }, 'light');
  }
  setWide(w) {
    if (!this.zone || w === this.wide) return;
    if (w && this.found != null) { this.returnSlot(this.found); this.found = null; this.onFoundClear(); }
    this.leaveFree();
    this.wide = w; this.hover = null; this.onHover(null);
    this.look.ty = this.look.tp = 0;
    if (w) {
      this.moveCam(this.overview, 2000);
      const d0 = this.dim; this.tween(2000, (e) => { this.dim = d0 + (.75 - d0) * e; }, 'light');
    } else this.focusZone(2);
    this.renderer.domElement.style.cursor = w ? 'grab' : 'default';
    this.onWideChange(w);
  }

  // ───────────────────────────── aranan kitap
  slotView(i) {
    const p = this.slots[i].userData.basePos, tv = Math.tan(this.cam.fov * Math.PI / 360);
    const dist = Math.max(.27 / tv, .24 / (tv * this.cam.aspect));
    return { pos: new T.Vector3(p.x, p.y + .02, this.D + dist), look: new T.Vector3(p.x, p.y - .02, this.D * .3) };
  }
  // Kitabı raftan yarıya kadar çıkarır, parlatır ve kamerayı ona yaklaştırır.
  highlight(i) {
    const m = this.slots[i]; if (!m) return false;
    if (this.found != null && this.found !== i) this.returnSlot(this.found);
    if (this.wide) this.setWide(false);
    this.leaveFree();
    this.found = i; this.look.ty = this.look.tp = 0;
    const p0 = m.userData.pick; this.tween(1400, (e) => { m.userData.pick = p0 + (.7 - p0) * e; }, 'pick' + i);
    this.moveCam(this.slotView(i), 2200);
    this.dirty = true;
    return true;
  }
  clearHighlight({ keep } = {}) {
    const i = this.found; if (i == null) return;
    this.found = null;
    if (keep !== i) this.returnSlot(i);
    // Kullanıcı kendisi geziniyorsa kamerayı elinden alma.
    if (!this.free) this.moveCam(this.zoneView(), 1600);
    this.dirty = true;
  }

  // ───────────────────────────── frame
  tick(now) {
    const moving = this.tweens.length > 0
      || Math.abs(this.look.ty - this.look.yaw) > 1e-3 || Math.abs(this.look.tp - this.look.pitch) > 1e-3
      || this.slots.some((m, i) => Math.abs((this.hover === i ? 1 : 0) - m.userData.hov) > .01);
    if (!moving && !this.dirty) return;
    this.dirty = false;
    this.tweens = this.tweens.filter(t => { const p = Math.min(1, (now - t.t0) / t.dur); t.fn(this.ease(p)); return p < 1; });
    const L = this.lv, dm = this.dim;
    this.hemi.intensity = L.hemi * dm; this.front.intensity = L.front * (.4 + .6 * dm); this.sun.intensity = L.sun * (.45 + .55 * dm);
    this.globeMat.emissiveIntensity = L.glow * (.6 + .4 * dm);
    this.spot.intensity = this.spotI * 28;
    this.shaftMat.uniforms.uI.value = L.shaft * (.35 + .65 * dm);
    const hov = this.hover;

    // Slots: hover nudge + tilt, the pick slide-out, the glow after filing a book.
    this.slots.forEach((m, i) => {
      const u = m.userData;
      u.hov += ((hov === i ? 1 : 0) - u.hov) * .16;
      const p = u.pick;
      // Raftaki kitabın yan kapakları görünmez; çizme.
      m.material[0].visible = m.material[1].visible = p > .001 || u.hov > .01;
      m.position.set(u.basePos.x, u.basePos.y + p * .025, u.basePos.z + u.hov * .045 + p * SLOT_PICK_OUT);
      m.rotation.set(u.hov * .06 * (1 - p), p * SLOT_PICK_TURN, 0);
      const sp = m.material[4];
      if (!u.filled) sp.emissiveIntensity = this.spotI * .08 + u.hov * .12;
      else sp.emissiveIntensity = this.found === i ? .35 : u.glow * .5;
    });

    // Camera: base path, mouse parallax, and drag-to-look in the wide view.
    const lk = this.look; lk.yaw += (lk.ty - lk.yaw) * .08; lk.pitch += (lk.tp - lk.pitch) * .08;
    const par = !this.parallax || this.modalOpen ? 0 : 1, sc = this.phase === 'shelf' ? (this.wide ? .5 : .25) : 1;
    const cam = this.cam;
    cam.position.set(this.camPos.x + this.mouse.x * .14 * sc * par, this.camPos.y + this.mouse.y * .07 * sc * par, this.camPos.z);
    const dir = this.camLook.clone().sub(this.camPos);
    if (Math.abs(lk.yaw) > 1e-4 || Math.abs(lk.pitch) > 1e-4) {
      dir.applyAxisAngle(new T.Vector3(0, 1, 0), -lk.yaw);
      const right = new T.Vector3().crossVectors(dir, new T.Vector3(0, 1, 0)).normalize();
      dir.applyAxisAngle(right, lk.pitch);
    }
    cam.lookAt(cam.position.clone().add(dir));
    this.renderer.render(this.scene, cam);
  }
}
