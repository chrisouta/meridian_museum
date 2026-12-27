// Builds the museum from packed data, decides what is visible through the doorways, and draws it.
import * as T from '../vendor/three.js'; import * as D from './data.js'; import { Feed } from './feed.js'; import { G, make, zoneUniforms, skyMaterial, depthMaterial } from './shading.js'; import { ARTKIND, MODELMAT } from './looks.js';
const V3 = T.Vector3, BALL = { center: new T.Vector3(.5, .5, .5), radius: .87 }; const STOP = { R: .5, V: .74, A: .84, S: .82 }, HUE = { kylix: [1.34, 1, 1.02] }; // the kylix scan has an uncorrected green cast // brighter rooms are exposed a little lower
export class World {
  constructor(canvas, man, q) { this.man = man; this.q = q; const r = this.r = new T.WebGLRenderer({ canvas, antialias: q.aa !== false, powerPreference: 'high-performance', stencil: false, alpha: false }); r.toneMapping = T.NoToneMapping; r.outputColorSpace = T.LinearSRGBColorSpace; r.info.autoReset = false; r.sortObjects = true; D.gfx.aniso = Math.min(q.aniso || 8, r.capabilities.getMaxAnisotropy()); D.gfx.r = r; this.feed = D.gfx.feed = new Feed(); r.debug.checkShaderErrors = location.search.includes('dbg'); /* asking for errors makes the page wait for the driver */ this.waiting = 0; this.tidyAt = 0; this.scene = new T.Scene(); this.scene.matrixWorldAutoUpdate = false; this.cam = new T.PerspectiveCamera(62, 1, .06, 400); this.zones = {}; this.tex = {}; this.items = new Map(); this.texts = new Map(); this.k = new T.Vector2(1, 1); this.night = 0; this.exp = 1; this.onItem = () => {}; this.doors = man.portals;
    this.portals = {};
    for (const p of man.portals) {
      (this.portals[p.a] ||= []).push(p);
      (this.portals[p.b] ||= []).push(p);
    }
    for (const id in man.zones) { const z = man.zones[id]; const g = new T.Group(); g.matrixAutoUpdate = false; g.visible = false; this.scene.add(g); this.zones[id] = { id, z, g, u: zoneUniforms(z), meshes: [], state: 0, models: [], pics: [], tex: [] }; }
    const sky = this.sky = new T.Mesh(new T.SphereGeometry(1, 48, 24), skyMaterial()); sky.frustumCulled = false; sky.renderOrder = 5; this.scene.add(sky); G.uSkyRot.value = man.sun.rot; G.uSun.value.fromArray(man.sun.sun); G.uSunE.value.fromArray(man.sun.SUN); G.uSkyTex.value = D.texture('sky.webp', { mips: false, repeat: true, pri: 0, onload: () => this.probesDirty() });
    this.blankCube = new T.CubeTexture(); this.depthMat = depthMaterial(); this.cube = new T.WebGLCubeRenderTarget(q.probe || 128, { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter }); this.mirrorCam = new T.PerspectiveCamera(); this.probeQ = []; this.stats = {}; }
  surf(m) { const d = this.man.mats[m]; if (!d.t) return null; return this.tex[d.t] ||= { c: D.texture(`t/${d.t}_c.webp`, { srgb: true, repeat: true, pri: 2, max: D.gfx.surf }), n: D.texture(`t/${d.t}_n.jpg`, { repeat: true, pri: 3, max: D.gfx.surf }) }; }
  // ---- loading
  // A room is unpacked by the helper thread, built and sent to the graphics card in portions (feed.js), and shown once all of it is there.
  load(id, pri = 1) {
    const Z = this.zones[id];
    if (Z.state) return Z.wait;
    Z.state = 1;
    const batches = this.man.batches.filter(b => b.z === id);
    const light = ['d.webp', 'e.webp', 'n.jpg'].map(f =>
      D.texture('l/' + id + '_' + f, { mips: false, pri }));
    const made = [];
    return Z.wait = (async () => {
      const shapes = await D.later(pri, () => D.shapes('g/' + id + '.bin', batches, false, Z.z.bytes));
      await Promise.all(light.map(t => t.ready));
      const missing = light.find(t => !t.loaded);
      if (missing) throw new Error('Missing light map ' + missing.name);
      Z.u.uLd.value = light[0];
      Z.u.uLe.value = light[1];
      Z.u.uLn.value = light[2];
      await Promise.all(batches.map((b, i) => this.feed.add(pri, .4, () => {
        if (Z.state === 1) made.push(this.batch(Z, b, shapes[i]));
      })));
      await this.warm(made, pri);
      Z.g.add(...made);
      Z.meshes.push(...made);
      this.count(made);
      Z.light = light;
      this.trimAll(made);
      Z.state = 2;
      Z.retryAt = 0;
      this.shadowDirty = Z.z.open || this.shadowDirty;
      this.probe(id);
      const surfaces = [...new Set(batches.map(b => this.tex[this.man.mats[b.m]?.t]).filter(Boolean))].flatMap(t => [t.c, t.n]);
      if (surfaces.some(t => !t.loaded)) Promise.all(surfaces.map(t => t.ready)).then(() => {
        if (Z.light === light) this.probe(id);
      });
      this.loadModels(Z, pri);
    })().catch(error => {
      // Geometry and lighting arrive independently. Neither may survive a failed attempt.
      for (const t of light) t.release();
      for (const m of made) { m.geometry.dispose(); m.material.dispose(); }
      for (const e of Z.tex) e.t.release();
      for (const [k, t] of this.texts) if (t.Z === Z) { this.onDrop?.(k); this.texts.delete(k); }
      if (this.film?.Z === Z) this.film = null;
      // Keep shared uniforms used by the plants in this room.
      const defaults = zoneUniforms(Z.z);
      for (const key of ['uLd', 'uLe', 'uLn']) Z.u[key].value = defaults[key].value;
      Object.assign(Z, { state: 0, wait: null, pics: [], tex: [] });
      throw error;
    });
  }

  // Retry only missing scans, without duplicating those that arrived before a disconnect.
  async loadModels(Z, pri, list = this.man.models.filter(m => m.z === Z.id)) {
    Z.whole = false;
    if (Z.z.open) this.waiting += list.length;
    const results = await Promise.allSettled(list.map(async e => {
      try {
        const [o] = await D.later(pri + 1, () => D.shapes('m/' + e.f + '.bin', [e], true));
        const m = await this.feed.add(pri + 1, .4, () => this.model(Z, e, o));
        await this.warm([m], pri + 1);
        Z.g.add(m);
        Z.meshes.push(m);
        Z.models.push(m);
        this.count([m]);
        this.trimAll([m]);
      } finally {
        if (Z.z.open) { this.waiting--; this.shadowDirty = true; }
      }
    }));
    Z.missing = list.filter((_, i) => results[i].status === 'rejected');
    if (Z.missing.length) {
      console.warn('Missing scans in ' + Z.id, Z.missing.map(e => e.id));
      Z.delay = Math.min(60000, (Z.delay || 2000) * 2);
      Z.retryAt = performance.now() + Z.delay;
    } else Z.delay = 0;
    Z.whole = true;
  }
  // light may have changed between day and evening while the shapes were on their way
  trimAll(L) { for (const m of L) { if (m.emitK) this.glow(m); this.trim(m); } }
  glow(m) { const [a, b] = m.emitK; m.material.uniforms.uTint.value.set(a[0] * this.k.x + b[0], a[1] * this.k.x + b[1], a[2] * this.k.x + b[2]); }
  // sends shapes to the card and has the driver finish its programs, by drawing one triangle of each into a single dot
  async warm(L, pri) { await this.compile(L); await Promise.all(L.map(m => this.feed.add(pri, m.weight, () => { const r = this.r, q = m.geometry, v = m.visible; q.setDrawRange(0, 3); m.visible = true; r.setRenderTarget(this.dot ||= new T.WebGLRenderTarget(1, 1)); r.render(m, this.cam); r.setRenderTarget(null); q.setDrawRange(0, Infinity); m.visible = v; }))); }
  // starts the driver on the programs these meshes need and waits without holding up the page
  async compile(L) { const r = this.r, g = new T.Group(), P = new Set(), done = this.compiled ||= new WeakSet(); g.children = L; /* borrowed */ for (const m of r.compile(g, this.cam)) { const p = r.properties.get(m).currentProgram; if (p && !done.has(p)) P.add(p); } while (P.size) { for (const p of P) if (p.isReady()) { P.delete(p); done.add(p); } if (P.size) await new Promise(k => setTimeout(k, 40)); } }
  // Every kind of surface in the whole building, one after the other in the background, so that no room has to wait for its programs. Kinds as in batch() and model(); a kind missing here is simply made when its room loads.
  async prime(stop) { const slow = this.r.extensions.has('KHR_parallel_shader_compile') ? 15 : 120, K = new Map(), add = (o, d) => { d = { ...d, [o ? 'OUTDOOR' : 'BOXED']: 1 }; K.set(Object.keys(d).sort().join(), d); }, { mats, pics, zones } = this.man;
    for (const b of this.man.batches) { const d = mats[b.m] || {}, f = {}, [kind, key] = (b.item || '').split(':'); if (!b.r) f.LM = 1; if (b.m === 'gravel_white') f.RAKE = 1; if (d.e && !b.item) f.EMIT = 1; else if (d.s === 'glass') f.GLASS = 1; else if (d.s === 'water') f.WATER = 1; else if (d.t) f.TEX = f.NRM = f.PACKED = 1; if (d.rf && b.bb[0][1] < .2 && b.bb[0][1] > -.1) f.MIRROR = 1; if (/velvet|damask|silk/.test(b.m)) f.VELVET = 1; if (b.item) { f.TEX = 1; if (kind === 'pic') { if (pics[key]?.n) f.NRM = 1; } else if (kind === 'film') f.FILM = 1; else if (kind !== 'banner') f.PRINT = 1; } add(zones[b.z].open, f); }
    for (const e of this.man.models) { const f = { ...MODELMAT(e).d }; if (e.k) f.VCOL = 1; if (e.tex.c) f.TEX = 1; if (e.tex.n) { f.NRM = 1; if (e.pk) f.MRB = 1; } add(zones[e.z].open, f); }
    const g = new T.BufferGeometry(); for (const d of K.values()) { if (slow > 15 && stop()) return; const m = new T.Mesh(g, make(d, {}, this.zones.P.u ? this.zones.P : this.zones.R)); await this.compile([m]); if (slow > 15) { const p = this.r.properties.get(m.material).currentProgram; p.getUniforms(); p.getAttributes(); } await new Promise(k => setTimeout(k, slow)); } }
  geom(o) { const g = new T.BufferGeometry(); let n = 0; for (const k in o) { const a = new T.BufferAttribute(o[k][0], o[k][1], k !== 'index'); n += o[k][0].byteLength; a.onUpload(function () { this.array = null; }); /* the card has its own copy now */ if (k === 'index') g.setIndex(a); else g.setAttribute(k, a); } g.weight = n / 1e6; g.boundingSphere = BALL; /* packed shapes fill a unit box; without this the library would go through every point */ return g; }
  batch(Z, b, o) { const d = this.man.mats[b.m] || { k: [1, 1, 1], r: .8 }; const g = this.geom(o); const df = {}; const own = { uQo: { value: new V3(...Z.z.q[0]) }, uQs: { value: new V3(...Z.z.q[1]) }, uUV: { value: new T.Vector4(...b.uq[0], ...b.uq[1]) }, uTint: { value: new V3(...d.k) }, uM: { value: new T.Vector4(d.r, d.me || 0, d.ns || 0, d.rf || 0) }, uGrey: { value: d.g ? 1 : 0 } }; if (b.r) { own.uR = { value: new T.Vector2(...b.r) }; } else df.LM = 1; if (Z.z.open) df.OUTDOOR = 1; else df.BOXED = 1; if (b.m === 'gravel_white') { df.RAKE = 1; } const item = b.item; let mat;
    if (d.e && !item) { df.EMIT = 1; } else if (d.s === 'glass') df.GLASS = 1; else if (d.s === 'water') df.WATER = 1; else if (d.t) { df.TEX = df.NRM = df.PACKED = 1; const s = this.surf(b.m); own.uMap = { value: s.c }; own.uNrm = { value: s.n }; } if (d.rf && b.bb[0][1] < .2 && b.bb[0][1] > -.1) df.MIRROR = 1; if (/velvet|damask|silk/.test(b.m)) df.VELVET = 1; let pic = null;
    if (item) { const [kind, ...r] = item.split(':'), key = r.join(':'); df.TEX = 1; own.uMap = { value: D.GREY }; own.uTint.value.set(1, 1, 1); if (kind === 'pic') { const id = key in this.man.itemIx ? key : key.replace(/-(b|r|l|\d+)$/, '') in this.man.itemIx ? key.replace(/-(b|r|l|\d+)$/, '') : key; const look = ARTKIND(this.man.items[this.man.itemIx[id]]?.kind, id); own.uM.value.set(look.r, look.me || 0, 1, 0); own.uTint.value.setScalar(look.k || 1); if (this.man.pics[key]?.n) { df.NRM = 1; own.uNrm = { value: D.texture(`p/${key}_n.webp`, { pri: 6 }) }; Z.tex.push({ t: own.uNrm.value }); } pic = { key, id, Z, u: own }; Z.pics.push(pic);
      pic.base = D.texture(`p/${key}.webp`, {
        srgb: true, pri: id === this.goalWork && !this.man.items[this.man.itemIx[id]]?.path ? -1 : 4,
        onload: t => { pic.lo = t; if (!pic.hi) own.uMap.value = t; }
      });
      Z.tex.push({ t: pic.base, off() { pic.lo = null; if (!pic.hi) own.uMap.value = D.GREY; } }); } else if (kind === 'film') { df.FILM = 1; own.uMap.value = D.BLACK; this.film = { u: own, Z }; } else if (kind === 'banner') { own.uM.value.set(.9, 0, 0, 0); this.texts.set(item, { key: item, Z, u: own, bb: b.bb }); } else { df.PRINT = 1; own.uM.value.set(.95, 0, 0, 0); own.uTint.value.setScalar(1);
        // A direction sign is printed with its destination, but lives in its own room.
        const position = item.startsWith('text:way:') ? item + ':' + Z.id : item;
        this.texts.set(position, { key: item, Z, u: own, bb: b.bb });
      }
    }
    mat = make(df, own, Z); if (df.GLASS) { mat.transparent = true; mat.depthWrite = false; mat.side = T.DoubleSide; } if (b.m === 'sign' && /facade/.test(item || '')) mat.transparent = true; const m = new T.Mesh(g, mat); this.place(m, new T.Matrix4(), Z.z.q); m.bb = new T.Box3(new V3(...b.bb[0]), new V3(...b.bb[0]).add(new V3(...b.bb[1]))); m.emit = d.e; m.nb = !!(d.e || d.s === 'glass'); m.item = item; m.floor = df.MIRROR; m.renderOrder = df.GLASS ? 10 : df.EMIT ? 2 : 0; m.weight = g.weight; if (d.e) { m.emitK = d.e; mat.uniforms.uTint.value.set(0, 0, 0); } if (pic) pic.mesh = m; m.home = Z; if (b.r && !Z.z.open && item && !/^(banner|film)/.test(item)) { const way = /way/.test(item); this.meter(m, g, b.r, own.uTint.value.clone(), pic ? (/print|photo|handscroll/.test(this.man.items[this.man.itemIx[pic.id]]?.kind) ? .85 : 1) : way ? 1.15 : 1.35, .1, pic ? 1.8 : 2.6, pic ? 0 : .7); } return m; }
  place(m, M, q) { m.matrixAutoUpdate = false; m.matrixWorldAutoUpdate = false; m.matrixWorld.copy(M).multiply(new T.Matrix4().makeTranslation(...q[0])).multiply(new T.Matrix4().makeScale(...q[1])); m.matrix.copy(m.matrixWorld); m.frustumCulled = false; }
  model(Z, e, o) { const g = this.geom(o); const L = { ...MODELMAT(e) }; if (HUE[e.id]) L.k = HUE[e.id]; const df = { ...L.d }; const M = new T.Matrix4(); if (e.rot) M.makeRotationFromEuler(new T.Euler(...e.rot, 'XYZ')); else M.makeRotationY(e.ry); const R3 = new T.Matrix3().setFromMatrix4(M); if (e.s) M.scale(new V3(e.s, e.s, e.s)); M.setPosition(...e.p); const own = { uQo: { value: new V3(...e.q[0]) }, uQs: { value: new V3(...e.q[1]) }, uTint: { value: new V3(...L.k) }, uM: { value: new T.Vector4(L.r, L.me, L.ns, 0) }, uR: { value: new T.Vector2(...e.r) }, uNs: { value: 32767 / 511 }, uRot: { value: R3 } }; if (e.uq) own.uUV = { value: new T.Vector4(...e.uq[0], ...e.uq[1]) }; if (Z.z.open) df.OUTDOOR = 1; else df.BOXED = 1; if (e.k) df.VCOL = 1; const small = k => e.tex[k] === 2 && !D.gfx.full, scan = { id: e.id, own, file: `m/${e.tx || e.f}`, more: small('c') || small('n') }; /* seen from across the room a scan needs little; pictures.js brings the rest when somebody comes near */ if (e.tex.c) { df.TEX = 1; own.uMap = { value: D.GREY }; Z.tex.push({ t: scan.c = D.texture(scan.file + (small('c') ? '_c0.webp' : '_c.webp'), { srgb: true, pri: 4, onload: t => { if (!scan.hi) own.uMap.value = t; } }), off() { if (!scan.hi) own.uMap.value = D.GREY; } }); } if (e.tex.n) { df.NRM = 1; if (e.pk) df.MRB = 1; own.uNrm = { value: scan.n = D.texture(scan.file + (small('n') ? '_n0.jpg' : '_n.jpg'), { pri: 6 }) }; Z.tex.push({ t: scan.n }); } const m = new T.Mesh(g, make(df, own, Z)); this.place(m, M, e.q); m.weight = g.weight; const bb = new T.Box3(new V3(...e.q[0]), new V3(...e.q[0]).add(new V3(...e.q[1]))); m.bb = bb.applyMatrix4(M); m.item = 'model:' + e.id; m.home = Z; scan.mesh = m; if (scan.more) (Z.scans ||= []).push(scan);
    // The room may have gone to sleep while the worker was decoding this scan.
    if (Z.asleep) { scan.c?.release(); scan.n?.release(); } if (!Z.z.open) this.meter(m, g, e.r, own.uTint.value.clone(), e.id === 'david' ? .8 : .9, .3, 1.7); return m; }
  // ---- balance the light on every exhibit and card against its room, for day and evening
  meter(m, g, r, base, target, lo, hi, plain = 0) { const a = g.attributes.la?.array, b = g.attributes.lb?.array; if (!a) return; const n = a.length / 4, w = [.2126, .7152, .0722]; let d = 0, e = 0, c = 0; const D3 = [0, 0, 0], E3 = [0, 0, 0]; const st = Math.max(1, n / 4000 | 0); for (let i = 0; i < n; i += st) { for (let k = 0; k < 3; k++) { const p = (a[i * 4 + k] / 255) ** 2, q = (b[i * 4 + k] / 255) ** 2; D3[k] += p; E3[k] += q; d += w[k] * p; e += w[k] * q; } c++; } m.lit = { d: d / c * r[0], e: e / c * r[1], base, target, lo, hi, plain, D3: D3.map(v => v / c * r[0]), E3: E3.map(v => v / c * r[1]) }; this.trim(m); }
  trim(m) { const L = m.lit, Z = m.home; if (!L) return; const x = (L.d * this.k.x + L.e * this.k.y) / Math.PI * 1.95 / Math.pow(Math.max(.05, this.level(Z)), .92) * (STOP[Z.id] || 1); const f = Math.max(L.lo, Math.min(L.hi, Math.pow(L.target / Math.max(x, 1e-3), .92))); const t = m.material.uniforms.uTint.value.copy(L.base).multiplyScalar(f); if (L.plain) { const q = [0, 1, 2].map(k => L.D3[k] * this.k.x + L.E3[k] * this.k.y * G.uWB.value.getComponent(k)), y = .2126 * q[0] + .7152 * q[1] + .0722 * q[2]; for (let k = 0; k < 3; k++) t.setComponent(k, t.getComponent(k) * Math.max(.6, Math.min(1.6, Math.pow(y / Math.max(q[k], 1e-5), L.plain)))); } }
  // ---- light state: 0 day .. 1 evening
  setNight(v) { this.night = v; this.k.set(1 - v, 1); G.uK.value.copy(this.k); G.uNight.value = v; G.uWB.value.set(.80 + .10 * v, 1, 1.32 - .18 * v); for (const id in this.zones) for (const m of this.zones[id].meshes) if (m.emitK) { const [a, b] = m.emitK; const u = m.material.uniforms.uTint.value; u.set(a[0] * this.k.x + b[0], a[1] * this.k.x + b[1], a[2] * this.k.x + b[2]); } for (const id in this.zones) for (const m of this.zones[id].meshes) this.trim(m); this.paintBelt?.(); this.probesDirty(); }
  probesDirty() { for (const id in this.zones) if (this.zones[id].state === 2) this.probe(id); }
  probe(id) { if (!this.probeQ.includes(id)) this.probeQ.push(id); const Z = this.zones[id]; for (const m of Z.meshes) if (m.emitK) this.glow(m); }
  level(Z) { const m = Z.z.lm.mean, l = (a, o) => .2126 * a[o] + .7152 * a[o + 1] + .0722 * a[o + 2]; return l(m, 0) * this.k.x + l(m, 3) * this.k.y + (Z.z.open ? (Z.id === 'G' ? 6 : 13) * this.k.x + .35 : .0); }
  // What polished things in a room reflect: six views from its middle, one per frame. The old set stays in use until the new one is complete.
  probeStep(zone) { this.clear(); let c = this.probing; if (!c) { const Q = this.probeQ, i = Math.max(0, Q.includes(zone) ? Q.indexOf(zone) : Q.findIndex(z => this.vis?.has(z))), id = Q.splice(i, 1)[0], Z = this.zones[id], s = this.q.probe || 128; if (Z.state !== 2) return; if (!Z.rt) { Z.rt = new T.WebGLCubeRenderTarget(s, { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter }); Z.cc = new T.CubeCamera(.1, 200, Z.rt); Z.cc.position.copy(Z.u.uBoxC.value); if (id === 'P') Z.cc.position.set(6, 1.2, 40); if (id === 'G') Z.cc.position.set(0, 2.2, -28); Z.cc.coordinateSystem = this.r.coordinateSystem; Z.cc.updateCoordinateSystem(); Z.cc.updateMatrixWorld(true); } c = this.probing = { id, i: 0 }; }
    const { id, i } = c, Z = this.zones[id], cam = Z.cc.children[i], vis = {}, fr = this.pf ||= new T.Frustum(); fr.setFromProjectionMatrix((this.pm ||= new T.Matrix4()).multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); for (const k in this.zones) { const q = this.zones[k]; vis[k] = q.g.visible; q.g.visible = k === id || !!(Z.z.open && q.z.open && q.state === 2); /* undefined would count as visible */ if (q.g.visible) for (const m of q.meshes) m.visible = !(m.item?.startsWith('model:') || m.material.transparent) && fr.intersectsBox(m.bb); }
    const sky = this.sky.visible, on = G.uMirrorOn.value, env = Z.u.uEnv.value, eye = (this.eye ||= new V3()).copy(G.uEye.value), r = this.r; this.sky.visible = !!Z.z.open || id === 'R'; G.uOut.value = G.uEnvOn.value = G.uMirrorOn.value = 0; Z.u.uEnv.value = this.blankCube; G.uEye.value.copy(Z.cc.position); Z.rt.texture.mipmapsAutoUpdate = i === 5; r.setRenderTarget(Z.rt, i); r.render(this.scene, cam); r.setRenderTarget(null); G.uEye.value.copy(eye); G.uMirrorOn.value = on; G.uOut.value = G.uEnvOn.value = 1; this.sky.visible = sky; for (const k in vis) this.zones[k].g.visible = vis[k]; Z.u.uEnv.value = env;
    if (++c.i > 5) { this.probing = null; Z.u.uEnv.value = Z.rt.texture; Z.u.uEnvMip.value = Math.log2(this.q.probe || 128) - 1; Z.u.uEnvE.value = Math.max(.15, this.level(Z)); } }
  // ---- memory: beyond the budget, the farthest rooms let go of their pictures; they come back before the visitor does
  count(L, sign = 1) { for (const m of L) this.shapes = (this.shapes || 0) + sign * (m.weight || 0); } // megabytes of shapes on the card
  // Beyond that, wings a long walk away give back their shapes as well and are loaded again, from the browser's own store, when the visitor turns towards them.
  leave(far) {
    const overShapes = (this.shapes || 0) >= (this.room || 600);
    const overTextures = this.feed.held > this.budget;
    if (!overShapes && !overTextures) return;
    let L = null; for (const id in this.zones) { const Z = this.zones[id]; if (Z.z.wing && (overShapes || Z.asleep) && Z.state === 2 && Z.whole && far[id] > 3 && !this.vis?.has(id) && this.probing?.id !== id && (!L || far[id] > far[L.id])) L = Z; } if (L) this.drop(L);
  }
  drop(Z) {
    this.onSleep?.(Z);
    for (const [k, t] of this.texts) if (t.Z === Z) { this.onDrop?.(k); this.texts.delete(k); }
    this.count(Z.meshes, -1);
    for (const m of Z.meshes) { m.geometry.dispose(); m.material.dispose(); }
    for (const e of Z.tex) e.t.release();
    for (const t of Z.light) t.release();
    this.probeQ = this.probeQ.filter(id => id !== Z.id);
    Z.rt?.dispose();
    Z.g.clear();
    Object.assign(Z, { state: 0, wait: null, whole: false, asleep: 0, light: null,
      u: zoneUniforms(Z.z), rt: null, cc: null, meshes: [], models: [], pics: [], scans: [], tex: [],
      missing: [], delay: 0, retryAt: 0 });
  }
  tidy(zone, now) { const max = this.budget ||= 1e9; if (now < this.tidyAt || this.hurry && this.feed.held < max * 1.3) return; /* while the visitor is being taken to another room only what cannot wait */ this.tidyAt = now + 700; const far = this.steps(this.hurry && this.goal || zone); if (this.hurry) { const last = Object.values(this.zones).filter(Z => Z.state === 2 && Z.tex.length && !Z.asleep && far[Z.id] > 1 && !this.vis?.has(Z.id)).sort((a, b) => far[b.id] - far[a.id])[0]; this.tidyAt = now + 60; if (last) this.sleep(last); return; } this.leave(far); const L = Object.values(this.zones).filter(Z => Z.state === 2 && Z.tex.length).sort((a, b) => far[a.id] - far[b.id]); const up = L.filter(Z => !Z.asleep && far[Z.id] > 1 && !this.vis?.has(Z.id)), next = L.find(Z => Z.asleep);
    if (next) { const last = up.at(-1), must = far[next.id] < 2 || this.vis?.has(next.id); if (must || this.feed.held + next.asleep < max * .95) { this.wake(next, must ? 1 : 4); this.tidyAt = now + 200; return; } if (last && far[last.id] > far[next.id]) { this.tidyAt = now + 200; return this.sleep(last); } } if (this.feed.held > max && up.length) { this.tidyAt = now + 200; this.sleep(up.at(-1)); } }
  wake(Z, pri) { if (!Z.asleep) return; Z.asleep = 0; for (const e of Z.tex) e.t.fetch(pri); }
  sleep(Z) { this.onSleep?.(Z); let n = 0; for (const e of Z.tex) { n += e.t.bytes || 0; e.t.release(); e.off?.(); } Z.asleep = n || 1; }
  renderShadow() { this.clear(); const n = this.q.shadow || 4096; if (!this.sRT) { this.sRT = new T.WebGLRenderTarget(n, n, { depthBuffer: true, generateMipmaps: false, minFilter: T.NearestFilter, magFilter: T.NearestFilter }); this.sRT.depthTexture = new T.DepthTexture(n, n, T.UnsignedIntType); this.sRT.depthTexture.minFilter = this.sRT.depthTexture.magFilter = T.NearestFilter; } const c = this.sCam ||= new T.OrthographicCamera(-1, 1, 1, -1, 1, 300); const s = G.uSun.value, ctr = new V3(0, 0, 4); c.position.copy(ctr).addScaledVector(s, 150); c.up.set(0, 1, 0); c.lookAt(ctr); c.updateMatrixWorld(true); const inv = c.matrixWorldInverse, b = [1e9, -1e9, 1e9, -1e9]; for (const x of [-69, 61]) for (const y of [-1.5, 14]) for (const z of [-56, 78]) { const p = new V3(x, y, z).applyMatrix4(inv); b[0] = Math.min(b[0], p.x); b[1] = Math.max(b[1], p.x); b[2] = Math.min(b[2], p.y); b[3] = Math.max(b[3], p.y); } c.left = b[0]; c.right = b[1]; c.bottom = b[2]; c.top = b[3]; c.updateProjectionMatrix(); G.uShadowM.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse); G.uShadowPx.value = 1 / n; const vis = {}; for (const k in this.zones) { const Z = this.zones[k]; vis[k] = Z.g.visible; Z.g.visible = !!Z.z.open && Z.state === 2; for (const m of Z.meshes) m.visible = !m.nb; } this.sky.visible = false; const sw = [], out = Object.keys(this.zones).filter(k => this.zones[k].z.open && this.zones[k].state === 2); /* everything under the sky casts shadows */ for (const k of out) for (const m of this.zones[k].meshes) { if (m.nb) continue; if (m.plant) { m.visible = m.cast; m.material = m.depthM; } else { sw.push([m, m.material]); m.material = this.depthMat; } } this.r.setRenderTarget(this.sRT); this.r.clear(); this.r.render(this.scene, c); this.r.setRenderTarget(null); for (const [m, a] of sw) m.material = a; for (const k of out) for (const m of this.zones[k].meshes) if (m.plant) m.material = m.viewM; for (const k in vis) this.zones[k].g.visible = vis[k]; G.uShadow.value = this.sRT.depthTexture; this.shadowDirty = false; this.probe('P'); if (this.zones.G.state === 2) this.probe('G'); }
  // ---- visibility through doorways
  visible(zone, cam) { const out = new Map(); const pv = new T.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse), eye = cam.position; const clip = (q) => { const P = q.map(p => new T.Vector4(p[0], p[1], p[2], 1).applyMatrix4(pv)); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, any = false; const add = v => { const x = v.x / v.w, y = v.y / v.w; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); any = true; }; for (let i = 0; i < 4; i++) { const a = P[i], b = P[(i + 1) % 4], e = .02; if (a.w > e) add(a); if ((a.w > e) !== (b.w > e)) add(a.clone().lerp(b, (e - a.w) / (b.w - a.w))); } return any ? [x0, y0, x1, y1] : null; }; const walk = (id, r, depth, from) => { const o = out.get(id); if (o) { o[0] = Math.min(o[0], r[0]); o[1] = Math.min(o[1], r[1]); o[2] = Math.max(o[2], r[2]); o[3] = Math.max(o[3], r[3]); } else out.set(id, r.slice()); if (depth > 5) return; for (const p of this.portals[id] || []) { if (p === from) continue; const to = p.a === id ? p.b : p.a; const ax = p.ax === 'x' ? 0 : 2; const pl = p.q[0][ax], e = ax ? eye.z : eye.x; const near = Math.abs(e - pl) < 1.8 && Math.hypot(eye.x - p.c[0], eye.z - p.c[1]) < 3.4; let q = near ? [-1, -1, 1, 1] : clip(p.q); if (!q) continue; q = [Math.max(q[0], r[0]), Math.max(q[1], r[1]), Math.min(q[2], r[2]), Math.min(q[3], r[3])]; if (q[0] >= q[2] || q[1] >= q[3]) continue; walk(to, q, depth + 1, p); } }; walk(zone, [-1, -1, 1, 1], 0, null); return out; }
  show(vis, cam) { const fr = new T.Frustum(), pm = new T.Matrix4(), adj = new T.Matrix4(); let n = 0; const open = [...vis.keys()].some(k => this.zones[k].z.open); for (const id in this.zones) { const Z = this.zones[id]; let r = vis.get(id); let part = false; if (!r && Z.state === 2 && open && Z.z.open) { r = [-1, -1, 1, 1]; part = true; } if (!r || Z.state !== 2) { Z.g.visible = false; continue; } Z.g.visible = true; const full = r[0] <= -.999 && r[1] <= -.999 && r[2] >= .999 && r[3] >= .999, e = .004; Z.u.uRect.value.set(full ? -9 : r[0] - e, full ? -9 : r[1] - e, full ? 9 : r[2] + e, full ? 9 : r[3] + e); const sx = 2 / (r[2] - r[0]), sy = 2 / (r[3] - r[1]); adj.set(sx, 0, 0, -(r[0] + r[2]) / 2 * sx, 0, sy, 0, -(r[1] + r[3]) / 2 * sy, 0, 0, 1, 0, 0, 0, 0, 1); pm.multiplyMatrices(adj, cam.projectionMatrix).multiply(cam.matrixWorldInverse); fr.setFromProjectionMatrix(pm); for (const m of Z.meshes) { m.visible = !(part && m.bb.max.y < 7) && fr.intersectsBox(m.bb) && (!m.cull || m.cull(cam)); if (m.visible) n++; } } this.sky.visible = open || vis.has('R'); this.stats.meshes = n; this.haze(vis); }
  // a doorway whose room is still on its way shows soft light instead of a black hole
  haze(vis) { const H = this.hazes ||= new Map(), on = i => vis.has(i) && this.zones[i].state === 2; for (const p of this.doors) { const a = on(p.a), b = on(p.b), want = a !== b && vis.has(a ? p.b : p.a) && p.id !== 'CG'; let m = H.get(p); if (!want) { if (m) m.visible = false; continue; } if (!m) { const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(p.q.flat()), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); m = new T.Mesh(g, this.hazeM ||= new T.RawShaderMaterial({ glslVersion: T.GLSL3, side: T.DoubleSide, uniforms: { c: { value: new V3() } }, vertexShader: 'precision highp float; in vec3 position; uniform mat4 viewMatrix, projectionMatrix; void main() { gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }', fragmentShader: 'precision highp float; uniform vec3 c; out vec4 o; void main() { o = vec4(c, 1.); }' })); H.set(p, m); this.scene.add(m); } m.visible = true; } this.hazeM?.uniforms.c.value.set(...(this.night ? [.20, .19, .185] : [.66, .645, .62])); }
  clear() { for (const m of this.hazes?.values() || []) m.visible = false; }
  resize(w, h, dpr) { this.w = w; this.h = h; this.r.setPixelRatio(dpr); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.mRT?.dispose(); this.mRT = null; }
  // A black collar round every room, below the floor and only for the mirror: without it the sky under the walls shines through at their feet. Gaps where the doors are.
  collar() { const pos = [], ix = [], quad = (ax, c, a, b) => { const n = pos.length / 3; for (const [t, y] of [[a, -3], [b, -3], [b, .012], [a, .012]]) pos.push(...(ax === 'z' ? [t, y, c] : [c, y, t])); ix.push(n, n + 1, n + 2, n, n + 2, n + 3); };
    for (const [id, z] of Object.entries(this.man.zones)) { if (id === 'P') continue; const [x0, z0, x1, z1] = z.rect, doors = this.man.portals.filter(p => p.a === id || p.b === id).map(p => { const k = p.ax === 'z' ? 0 : 2, t = p.q.map(v => v[k]); return { ax: p.ax, c: p.c[p.ax === 'z' ? 1 : 0], a: Math.min(...t), b: Math.max(...t) }; });
      if (z.circle) { const r = z.circle + .02, N = 72, at = i => [Math.cos(i / N * 6.28318531) * r + (x0 + x1) / 2, Math.sin(i / N * 6.28318531) * r + (z0 + z1) / 2]; for (let i = 0; i < N; i++) { const [a, b] = at(i), [c, d] = at(i + 1), mx = (a + c) / 2, mz = (b + d) / 2; if (doors.some(q => { const [u, v] = q.ax === 'z' ? [mx, mz - (z0 + z1) / 2] : [mz, mx - (x0 + x1) / 2]; return u > q.a - .3 && u < q.b + .3 && v * (q.c - (q.ax === 'z' ? z0 + z1 : x0 + x1) / 2) > 0; })) continue; const n = pos.length / 3; pos.push(a, -3, b, c, -3, d, c, .012, d, a, .012, b); ix.push(n, n + 1, n + 2, n, n + 2, n + 3); } continue; }
      const sides = [['z', z0 - .02, x0, x1], ['z', z1 + .02, x0, x1], ['x', x0 - .02, z0, z1], ['x', x1 + .02, z0, z1]].map(s => [...s, []]); if (!doors.every(q => { const s = sides.find(s => s[0] === q.ax && Math.abs(s[1] - q.c) < 1.6); s?.[4].push(q); return s; })) continue;
      for (const [ax, c, a, b, l] of sides) { let t = a; for (const q of l.sort((m, n) => m.a - n.a)) { if (q.a > t) quad(ax, c, t, q.a); t = Math.max(t, q.b); } if (t < b) quad(ax, c, t, b); } }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(pos), 3)); g.setIndex(ix); const black = depthMaterial(); black.fragmentShader = 'precision highp float; out vec4 o; void main() { o = vec4(0., 0., 0., 1.); }'; const m = new T.Mesh(g, black); m.frustumCulled = false; this.scene.add(m); return m; }
  mirror(vis) { const c = this.cam, m = this.mirrorCam; if (!this.q.mirror || c.position.y < .1) { G.uMirrorOn.value = 0; return; } let need = false; for (const id of vis.keys()) if (this.zones[id].meshes.some(x => x.visible && x.floor)) need = true; if (!need) { G.uMirrorOn.value = 0; return; } const s = this.q.mirror, w = Math.max(64, Math.round(this.w * s)), h = Math.max(64, Math.round(this.h * s)); if (!this.mRT) this.mRT = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter }); const f = new V3(0, 0, -1).applyQuaternion(c.quaternion), up = new V3(0, 1, 0).applyQuaternion(c.quaternion); m.position.copy(c.position); m.position.y *= -1; m.up.set(-up.x, up.y, -up.z); const t = m.position.clone().add(new V3(f.x, -f.y, f.z)); m.lookAt(t); m.projectionMatrix.copy(c.projectionMatrix); m.projectionMatrixInverse.copy(c.projectionMatrixInverse); m.updateMatrixWorld(true); m.matrixWorldInverse.copy(m.matrixWorld).invert(); G.uMirrorM.value.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(m.projectionMatrix).multiply(m.matrixWorldInverse); const v2 = new Map([...vis].map(([k]) => [k, [-1, -1, 1, 1]])); this.show(v2, m); for (const id of vis.keys()) for (const x of this.zones[id].meshes) if (x.land || x.item && /^(label|text)/.test(x.item)) x.visible = false; const sky = this.sky.visible; this.sky.visible = sky && [...vis.keys()].some(k => k === 'N' || this.zones[k].z.open); const eye = G.uEye.value.clone(); G.uEye.value.copy(m.position); G.uClipY.value = .01; G.uOut.value = 0; G.uRes.value.set(w, h); G.uMirrorOn.value = 0; G.uMirror.value = D.BLACK; this.r.setRenderTarget(this.mRT); this.r.clear(); (this.under ||= this.collar()).visible = true; this.r.render(this.scene, m); this.under.visible = false; this.sky.visible = sky; this.r.setRenderTarget(null); G.uOut.value = 1; G.uClipY.value = -1e4; G.uRes.value.set(this.r.domElement.width, this.r.domElement.height); G.uEye.value.copy(eye); G.uMirror.value = this.mRT.texture; G.uMirrorOn.value = 1; return true; }
  frame(zone, dt, time) { const r = this.r, c = this.cam; r.info.reset(); G.uTime.value = time; c.updateMatrixWorld(true); c.matrixWorldInverse.copy(c.matrixWorld).invert(); const at = performance.now(); this.tidy(zone, at); /* the sun's shadows wait until everything outside has arrived */ if (this.shadowDirty && this.zones.P.state === 2 && (!this.sRT || !this.waiting)) this.renderShadow(); else if (this.probing || this.probeQ.length && G.uSkyTex.value.loaded) for (let n = this.hurry ? 6 : 1; n-- && (this.probing || this.probeQ.length);) this.probeStep(zone);
    const Z = this.zones[zone]; const tgt = this.level(Z); const E0 = this.adapt ??= tgt; this.adapt = E0 + (tgt - E0) * (1 - Math.exp(-dt * 2.2)); const cur = Math.max(.05, this.adapt); G.uExp.value = 1.95 / Math.pow(cur, .92); for (const id in this.zones) { const q = this.zones[id]; q.u.uG.value = Math.pow(cur / Math.max(.05, this.level(q)), .62) * (STOP[id] || 1); } this.sky.material.uniforms.uG.value = Math.pow(cur / Math.max(.05, this.level(this.zones.P)), .62) * 1.0;
    G.uRes.value.set(this.r.domElement.width, this.r.domElement.height); G.uEye.value.copy(c.position); if (this.film) this.film.u.uTint.value.setScalar(.92 / Math.max(1e-4, G.uExp.value * this.film.Z.u.uG.value)); const vis = this.vis = this.visible(zone, c); this.show(vis, c); if (this.mirror(vis)) this.show(vis, c); r.setRenderTarget(null); r.render(this.scene, c); this.stats.calls = r.info.render.calls; this.stats.tris = r.info.render.triangles; }
  // rooms by the number of doorways between them and `from`
  steps(from) { const d = { [from]: 0 }, q = [from]; while (q.length) { const a = q.shift(); for (const p of this.portals[a] || []) { const b = p.a === a ? p.b : p.a; if (!(b in d)) { d[b] = d[a] + 1; q.push(b); } } } return d; }
  order(from) { return Object.keys(this.steps(from)); }
}
