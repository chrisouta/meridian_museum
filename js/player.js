// The visitor: walking, looking, stepping up to a work, and moving around it
import * as T from '../vendor/three.js'; import { Picker } from './pick.js';
// where the front steps of a house lie: half their width with the walls at their sides, and where they begin to go down (the first piece of ground before a house, see garden.mjs)
const stepsOf = L => { const s = L.find(q => q.t === 'r' && (!q.z || q.z === 'P')); return s ? { w: s.a[2] + .05, a: s.a[1] - .3, z: s.a[3] - 3.6 } : { w: 16, a: 22, z: 28 }; }; // a: where the terrace begins, before that only the entrance itself lies as high
const FORE = [[52, 9, 38], [46, 38, 49.4], [20, 47, 57.2]]; // paving and lawns before the main house: half width, from, to
const V3 = T.Vector3, EYE = 1.62, R = .3, UP = new V3(0, 1, 0);
// works that look best from a particular side: a = compass angle, b = height angle, k = distance factor
const SIDE = { m316611: { a: -1.98, b: .1 }, 'bell-x1': { a: -1.75, b: -.2, k: .9 }, chandra: { a: 2.2, b: -.25, k: .62 }, discovery: { a: -.5, b: -.16, k: .85 }, 'wright-flyer': { a: .5, b: -.1, k: .85 }, hotei: { k: 1.15, b: .12 }, columbia: { a: -.5, b: .1 }, triceratops: { a: 1.0, b: .1 }, mammoth: { a: .45 } };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
const wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));

// how far a flat work stands out from its wall; and the picture side of standing works: width, height, lean
const RISE = { disc: .42, relief2d: .07 }, FACE = { urbox: [.495, .216, .12], slab: [.871, 1.123, .18] };
export class Player {
  constructor(world, dom) {
    this.w = world; this.dom = dom; this.pos = new V3(0, -1.5, 79); this.yaw = 0; this.pitch = .06; this.vel = new V3(); this.eye = EYE; this.keys = new Set(); this.stick = { x: 0, y: 0 }; this.look = 1; this.mode = 'walk'; this.fov = 62; this.step = 0; this.enabled = false; this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.onStep = () => {}; this.onPick = () => {}; this.onHover = () => {}; this.onZone = () => {}; this.onLeave = () => {}; this.moved = 1; this.panel = { x: 0, y: 0 };
    this.shapes = world.man.walk.map(s => this.prepare(s)); this.join(); this.bounds = world.man.colliders; this.doors = Object.fromEntries(world.man.portals.map(p => [p.id, p])); this.zone = 'P'; this.steps = stepsOf(world.man.walk); this.measure(); this.bind();
  }

  // exact bounds of every scanned object, so small things fill the view
  measure() {
    for (const m of this.w.man.models) { const id = m.id in this.w.man.itemIx ? m.id : m.id.replace(/\d$|-(baluster|beaker)$/, ''); const e = this.w.man.items[this.w.man.itemIx[id]]; if (!e || e.kind === 'garden') continue; const M = new T.Matrix4(); if (m.rot) M.makeRotationFromEuler(new T.Euler(...m.rot, 'XYZ')); else M.makeRotationY(m.ry || 0); if (m.s) M.scale(new V3(m.s, m.s, m.s)); M.setPosition(...m.p); const b = new T.Box3(new V3(...m.q[0]), new V3(...m.q[0]).add(new V3(...m.q[1]))).applyMatrix4(M); e.box = e.box ? e.box.union(b) : b; }
    this.cameraBounds();
  }

  // Keep inspection rays inside the gallery. Model boxes include their true height,
  // so a camera can pass above a low case or under a suspended aircraft.
  cameraBounds() {
    const rooms = this.obstacles = new Map();
    const add = (z, box, e) => {
      if (!rooms.has(z)) rooms.set(z, []);
      rooms.get(z).push({ box, e });
    };
    for (const e of this.w.man.items) {
      if (e.box) add(e.z, e.box, e);
      else if (e.kind === 'screen') {
        const across = Math.abs(e.n[2]) > .7;
        // Leave space for the freestanding caption and rail in front of each screen.
        const size = new V3(across ? e.w : 2, e.h + .2, across ? 2 : e.w);
        add(e.z, new T.Box3().setFromCenterAndSize(new V3(...e.c), size), e);
      }
    }
    for (const {t,z,a:[x,w,u,v,r]} of this.bounds) {
      // The long narrow colliders in the wings and cinema are dividing walls.
      if (t !== 'b' || Math.min(u,v) > .2 || Math.max(u,v) < 1.7) continue;
      const box = new T.Box3(new V3(-u,0,-v), new V3(u,3.1,v));
      add(z, box.applyMatrix4(new T.Matrix4().makeRotationY(r).setPosition(x,0,w)));
    }
  }

  clearance(z, start, direction, length, own) {
    for (const {box,e} of this.obstacles?.get(z) || []) {
      if (e && e === own) continue;
      const {min, max} = box;
      if (max.x < start.x - length || min.x > start.x + length ||
          max.z < start.z - length || min.z > start.z + length) continue;
      const distance = slab(start, direction, min.x, min.y, min.z, max.x, max.y, max.z);
      if (distance > .12) length = Math.min(length, Math.max(.12, distance - .24));
    }
    return length;
  }

  crossesDisplay(destination) {
    const start = this.w.cam.position, distance = destination.distanceTo(start);
    if (distance <= .12) return false;
    const direction = destination.clone().sub(start).normalize();
    return this.clearance(this.zone, start, direction, distance) < distance;
  }

  needsTransfer(e) {
    if (this.I?.e === e) return false;
    const s = this.standAt(e);
    const eye = new V3(s.x, this.ground(s.x, s.z) + EYE, s.z);
    return this.w.cam.position.distanceTo(eye) > 3.5 || this.crossesDisplay(eye);
  }

  sightline(I, target, n) {
    const e = I.e, room = this.w.man.zones[e.z];
    const reach = I.d + (I.type === 'flat' ? RISE[e.kind] ?? (e.flat ? .04 : 0) : 0);
    const p = target.clone().addScaledVector(n, reach);
    I.fit = 1;
    if (e.long || e.path || e.ceil || I.near || (I.type === 'flat' && reach < .45)) return p;

    // Shorten the arm along the viewing axis. Clamping x and z independently
    // used to slide the camera sideways into an adjacent screen or column.
    let arm = this.clearance(e.z, target, n, reach, e);
    const [x0,z0,x1,z1] = room.rect;
    const margin = Math.min(.38, reach * .22);
    for (const [v,d,min,max] of [[target.x,n.x,x0,x1],[target.z,n.z,z0,z1]]) {
      if (Math.abs(d) < 1e-6) continue;
      const limit = ((d > 0 ? max - margin : min + margin) - v) / d;
      if (limit > 0) arm = Math.min(arm,limit);
    }
    // An obstacle behind the work must never push the camera into the work itself.
    if (I.type === 'orbit') arm = Math.max(arm, Math.min(I.min,reach));
    p.copy(target).addScaledVector(n, arm);
    p.x = clamp(p.x,x0 + .085,x1 - .085);
    p.z = clamp(p.z,z0 + .085,z1 - .085);
    if (room.circle || e.z === 'W') {
      const [x,z] = this.confine(p.x,p.z,e.z,-.12);
      p.x = x; p.z = z;
    }
    if (I.type === 'orbit') {
      const floor = this.ground(p.x,p.z);
      const high = room.open ? 40 : Math.min(room.h - .35, e.kind === 'colossus' ? 4.6 : 99);
      const low = e.box && !e.hung && !e.floor ? Math.min(target.y,e.box.min.y + .04) : floor + .25;
      p.y = clamp(p.y,Math.max(floor + .25,low),Math.max(floor + 1,high));
      if (e.box && e.box.containsPoint(p)) {
        // Exit through the nearest available face, including the top of a pedestal piece.
        let best = Infinity, side, edge;
        for (const [axis,lo,hi] of [['x',x0+.085,x1-.085],['y',low,high],['z',z0+.085,z1-.085]]) {
          for (const v of [e.box.min[axis]-.06,e.box.max[axis]+.06]) {
            const distance = Math.abs(p[axis] - v);
            if (v >= lo && v <= hi && distance < best) {
              side = axis; edge = v; best = distance;
            }
          }
        }
        if (side) p[side] = edge;
      }
    }
    // Widen the field of view when a portrait screen needs more space than
    // the room allows. Keep the lens bounded on particularly wide works.
    I.fit = clamp(p.distanceTo(target) / reach, .49, 1);
    return p;
  }

  // ---- floor plan geometry
  prepare(s, all = this.w.man.walk) {
    const o = { ...s, m: [R, R, R, R] }; if (s.t === 'd') { o.m = s.ax === 'z' ? [R, 0, R, 0] : [0, R, 0, R]; return o; }
    if (s.t !== 'r') return o; const [a, b, c, d] = s.a; const inside = (x, z) => all.some(q => q !== s && q.z === s.z && q.t === 'r' && x > q.a[0] && x < q.a[2] && z > q.a[1] && z < q.a[3]); const mx = (a + c) / 2, mz = (b + d) / 2, e = .15;
    if (inside(a - e, mz)) o.m[0] = 0; if (inside(mx, b - e)) o.m[1] = 0; if (inside(c + e, mz)) o.m[2] = 0; if (inside(mx, d + e)) o.m[3] = 0; return o;
  }
  // A doorway must reach onto the floor of both rooms over its whole width. Where a round wall draws back from it there would be a crack a few centimetres wide, which nobody can cross who walks in small steps (a fast screen).
  join() {
    const on = (x, z) => this.shapes.some(s => s.t !== 'd' && (q => Math.abs(q[0] - x) + Math.abs(q[1] - z) < 1e-6)(this.nearest(s, x, z)));
    for (const s of this.shapes) { if (s.t !== 'd') continue; const k = s.ax === 'z' ? 1 : 0, lo = s.a[1 - k] + R, hi = s.a[3 - k] - R, a = s.a = [...s.a];
      for (const [i, way] of [[k, -1], [k + 2, 1]]) for (let e = 0; e <= 1; e += .05) { const v = a[i] + way * (e - .12); if (![0, .25, .5, .75, 1].every(u => { const w = lo + (hi - lo) * u; return k ? on(w, v) : on(v, w); })) continue; a[i] += way * e; break; } }
  }
  // ---- the valley: ground, bridge, steps and quay from land.js, and the gardens of the other houses, each in its own measures
  valley(land) {
    this.land = land; const J = land.J, all = [...this.bounds]; if (!land.main) return; this.shapes.push({ t: 'g', z: 'L', a: [] }); for (let i = 0; i < land.solid.length; i += 3) all.push({ t: 'c', z: 'L', a: [land.solid[i] / 100, land.solid[i + 1] / 100, land.solid[i + 2] / 100] });
    this.gardens = []; for (const id in land.gardens) { const H = J.houses[id], G = land.gardens[id], c = Math.cos(H.t), s = Math.sin(H.t), f = { id, c, s, t: H.t, x: H.o[0], y: H.o[1], z: H.o[2], pit: G.pit, steps: stepsOf(G.walk), door: G.door, box: G.walk.reduce((b, w) => w.t === 'r' ? [Math.min(b[0], w.a[0]), Math.min(b[1], w.a[1]), Math.max(b[2], w.a[2]), Math.max(b[3], w.a[3])] : b, [1e9, 1e9, -1e9, -1e9]) }; this.gardens.push(f); const to = (x, z) => [f.x + c * x + s * z, f.z - s * x + c * z];
      for (const w of G.walk) if (w.t !== 'd') this.shapes.push({ ...this.prepare(w, G.walk), z: 'L', f }); for (const { t, a } of G.colliders) { if (t === 'c') all.push({ t, z: 'L', a: [...to(a[0], a[1]), a[2]] }); else if (t === 's') all.push({ t, z: 'L', a: [...to(a[0], a[1]), ...to(a[2], a[3]), a[4] || 0] }); else all.push({ t, z: 'L', a: [...to(a[0], a[1]), a[2], a[3], a[4] + H.t] }); } }
    for (const l of J.fence || []) for (let i = 1; i < l.length; i++) all.push({ t: 's', z: 'L', a: [...l[i - 1], ...l[i], .06] }); // the fence round the park
    // solid things by squares of 8 metres, so that a step looks at a few of them only
    this.near = new Map(); for (const c of all) { const a = c.a, m = c.t === 'c' ? a[2] : c.t === 'b' ? a[2] + a[3] : a[4] || 0, q = c.t === 's' ? [Math.min(a[0], a[2]) - m, Math.min(a[1], a[3]) - m, Math.max(a[0], a[2]) + m, Math.max(a[1], a[3]) + m] : [a[0] - m, a[1] - m, a[0] + m, a[1] + m]; for (let i = Math.floor((q[0] - 1) / 8); i <= Math.floor((q[2] + 1) / 8); i++) for (let j = Math.floor((q[1] - 1) / 8); j <= Math.floor((q[3] + 1) / 8); j++) { const k = i * 4096 + j; if (!this.near.has(k)) this.near.set(k, []); this.near.get(k).push(c); } }
  }
  from(f, x, z) { return [f.x + f.c * x + f.s * z, f.z - f.s * x + f.c * z]; }
  garden(x, z, m = 0) { for (const f of this.gardens || []) { const a = x - f.x, b = z - f.z; if (Math.abs(a) + Math.abs(b) > 140) continue; const u = f.c * a - f.s * b, v = f.s * a + f.c * b; /* the side walls run together towards the gate */ const w = f.box[2] - .2; if (Math.abs(u) < (v < 32 ? w : w + (11.1 - w) * (v - 32) / 34) + m && v > f.box[1] - m && v < 66 + m) return { f, x: u, z: v }; } }
  // metres to the edge of the ground one can walk on, above 0 inside
  edge(x, z) { const { x: X, z: Z, w, h, s } = this.land.J.walk, d = this.land.sd, u = clamp((x - X) / s, 0, w - 1.001), v = clamp((z - Z) / s, 0, h - 1.001), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, o = j * w + i; return ((d[o] * (1 - a) + d[o + 1] * a) * (1 - b) + (d[o + w] * (1 - a) + d[o + w + 1] * a) * b) * .05; }
  height(x, z) { const l = this.land, g = this.garden(x, z); if (g) return g.f.y + this.court(g.x, g.z, g.f.pit, g.f.steps); let y = null; for (const d of l.J.decks) { if (d.t === 'e') { if (Math.hypot((x - d.c[0]) / d.r[0], (z - d.c[1]) / d.r[1]) < 1) y = Math.max(y ?? -99, d.y); } else { const dx = d.b[0] - d.a[0], dz = d.b[1] - d.a[1], L = Math.hypot(dx, dz), t = ((x - d.a[0]) * dx + (z - d.a[1]) * dz) / L, u = Math.abs((x - d.a[0]) * dz - (z - d.a[1]) * dx) / L; if (t >= -.3 && t <= L + .3 && u < d.w / 2 + .25) { const k = clamp(t / L, 0, 1) * (d.y.length - 1), i = Math.min(d.y.length - 2, Math.floor(k)); y = Math.max(y ?? -99, d.y[i] + (d.y[i + 1] - d.y[i]) * (k - i)); } } } let e = l.heightAt(x, z); /* up to the paving and the lawns of the forecourt */ const u = Math.abs(x), d = Math.min(...FORE.map(([a, b, c]) => Math.hypot(Math.max(0, u - a), Math.max(0, b - z, z - c)))); if (d < 3) e = Math.max(e, -1.5 - d * .2); return y == null ? e : Math.max(y, e); }
  court(x, z, pit, st = this.steps) { if (pit) { const [a, b, c, d, e] = pit, q = Math.hypot(x - a, z - b); if (q < c) return -1.5 - e * clamp((c - q) / (c - d), 0, 1); } return Math.abs(x) < (z < st.a ? st.w - 3.1 : st.w) ? -1.5 * clamp((z - st.z) / 3.5, 0, 1) : -1.5; }
  nearest(s, x, z, extra = 0) {
    if (s.f) { const f = s.f, a = x - f.x, b = z - f.z; if (Math.abs(a) + Math.abs(b) > 160) return [x + 1e4, z]; const [u, v] = this.nearest({ ...s, f: null }, f.c * a - f.s * b, f.s * a + f.c * b, extra); return [f.x + f.c * u + f.s * v, f.z - f.s * u + f.c * v]; }
    if (s.t === 'g') { let e = this.edge(x, z); const r = R + extra; if (e >= r) return [x, z]; for (let i = 0; i < 8 && e < r; i++) { const h = .3, gx = this.edge(x + h, z) - this.edge(x - h, z), gz = this.edge(x, z + h) - this.edge(x, z - h), l = Math.hypot(gx, gz); if (l < 1e-4) return [x + 1e4, z]; x += gx / l * (r - e + .004); z += gz / l * (r - e + .004); e = this.edge(x, z); } return e >= r - .02 ? [x, z] : [x + 1e4, z]; }
    if (s.t === 'c') { const dx = x - s.a[0], dz = z - s.a[1], l = Math.hypot(dx, dz), r = s.a[2] - R - extra; return l <= r ? [x, z] : [s.a[0] + dx / l * r, s.a[1] + dz / l * r]; }
    if (s.t === 'e') { const a = s.a[2] - R - extra, b = s.a[3] - R - extra, dx = (x - s.a[0]) / a, dz = (z - s.a[1]) / b, l = Math.hypot(dx, dz); return l <= 1 ? [x, z] : [s.a[0] + dx / l * a, s.a[1] + dz / l * b]; }
    return [clamp(x, s.a[0] + s.m[0], s.a[2] - s.m[2]), clamp(z, s.a[1] + s.m[1], s.a[3] - s.m[3])];
  }
  confine(x, z, zone, extra) { let best = null, bd = 1e9; for (const s of this.shapes) { if (zone && s.z !== zone) continue; const p = this.nearest(s, x, z, extra), d = (p[0] - x) ** 2 + (p[1] - z) ** 2; if (d < bd) { bd = d; best = p; if (!d) break; } } return best || [x, z]; }
  push(x, z, r = R) {
    for (let it = 0; it < 3; it++) {
      const beforeX = x, beforeZ = z;
      for (const c of this.near ? this.near.get(Math.floor(x / 8) * 4096 + Math.floor(z / 8)) || [] : this.bounds) {
        if (c.t === 'c') { const dx = x - c.a[0], dz = z - c.a[1], q = c.a[2] + r, l2 = dx * dx + dz * dz; if (l2 < q * q) { const l = Math.sqrt(l2); x = c.a[0] + (l > 1e-4 ? dx / l : 1) * q; z = c.a[1] + (l > 1e-4 ? dz / l : 0) * q; } }
        else if (c.t === 's') { const [x0, z0, x1, z1, w] = c.a, q = r + (w || 0), ex = x1 - x0, ez = z1 - z0, t = clamp(((x - x0) * ex + (z - z0) * ez) / (ex * ex + ez * ez), 0, 1), dx = x - x0 - ex * t, dz = z - z0 - ez * t, l = Math.hypot(dx, dz); if (l < q) { x += dx / (l || 1) * (q - l); z += dz / (l || 1) * (q - l); } }
        else {
          // A rotated box cannot reach farther on either axis than the sum of its half-sizes.
          const [cx, cz, hw, hd, ry] = c.a, dx = x - cx, dz = z - cz, reach = hw + hd + r;
          if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
          const co = Math.cos(ry), si = Math.sin(ry);
          let u = dx * co - dz * si, v = dx * si + dz * co; const pu = clamp(u, -hw, hw), pv = clamp(v, -hd, hd); let nu = u - pu, nv = v - pv, l = Math.hypot(nu, nv); if (l >= r) continue; if (l > 1e-5) { u = pu + nu / l * r; v = pv + nv / l * r; } else if (hw - Math.abs(u) < hd - Math.abs(v)) u = Math.sign(u || 1) * (hw + r); else v = Math.sign(v || 1) * (hd + r); x = cx + u * co + v * si; z = cz - u * si + v * co; }
      }
      if (x === beforeX && z === beforeZ) break;
    }
    return [x, z];
  }
  settle(x, z, zone) {
    for (let i = 0; i < 6; i++) {
      const [px, pz] = this.push(x, z);
      const [nx, nz] = this.confine(px, pz, i < 4 ? zone : undefined);
      if (x === px && z === pz && x === nx && z === nz) break;
      x = nx;
      z = nz;
    }
    return [x, z];
  }
  zoneAt(x, z) {
    for (const s of this.shapes) if (s.t === 'd' && x >= s.a[0] && x <= s.a[2] && z >= s.a[1] && z <= s.a[3]) { const p = this.doors[s.z]; if (!p) continue; const k = p.ax === 'z' ? 1 : 0, pl = p.q[0][k ? 2 : 0], v = k ? z : x; const ra = this.w.man.zones[p.a].rect, ca = k ? (ra[1] + ra[3]) / 2 : (ra[0] + ra[2]) / 2; return (v < pl) === (ca < pl) ? p.a : p.b; }
    let best = 'P', bd = 1e9; for (const s of this.shapes) { if (s.t === 'd') continue; const p = this.nearest(s, x, z, -R), d = (p[0] - x) ** 2 + (p[1] - z) ** 2; if (d < bd - 1e-9) { bd = d; best = s.z; if (!d) break; } } return best;
  }
  // rooms lie at 0; before the house the floor goes down the steps to the garden; in the valley it follows the land
  ground(x, z) { const zone = this.zoneAt(x, z); return zone === 'L' && this.land?.main ? this.height(x, z) : zone === 'P' ? this.land?.main && z > 57 && Math.abs(x) < 13.9 ? -1.5 - clamp(Math.floor((z - 57) / .33), 0, 11) * .15 /* the steps of the quay, down to the water */ : this.court(x, z) : 0; }

  // ---- input
  bind() {
    const d = this.dom, ptr = new Map();
    let pinch = 0;
    this.resetInput = () => {
      this.keys.clear();
      this.vel.set(0, 0, 0);
      this.spin = pinch = 0;
      this.stick = { x: 0, y: 0 };
      this.hover = null;
      this.onHover(null);
      for (const id of ptr.keys()) if (d.hasPointerCapture(id)) d.releasePointerCapture(id);
      ptr.clear();
      if (document.pointerLockElement === d) document.exitPointerLock();
      this.moved = 1;
    };
    addEventListener('keydown', e => { if (e.ctrlKey || e.metaKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || !this.enabled) return; if (/^(Key[WASDQE]|Arrow)/.test(e.code)) { this.keys.add(e.code); if (e.code.startsWith('Arrow')) e.preventDefault(); if (this.mode === 'inspect' && /Key[WS]|Arrow(Up|Down)/.test(e.code) === false) return; } if (e.shiftKey) this.keys.add('Shift'); });
    addEventListener('keyup', e => { this.keys.delete(e.code); if (!e.shiftKey) this.keys.delete('Shift'); }); addEventListener('blur', this.resetInput);
    d.addEventListener('contextmenu', e => e.preventDefault());
    d.addEventListener('pointerdown', e => { if (!this.enabled) return; d.focus({ preventScroll: true }); if (document.pointerLockElement === d) { this.pick(0, 0); return; } d.setPointerCapture(e.pointerId); ptr.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: performance.now(), move: 0, stick: e.pointerType === 'touch' && this.mode === 'walk' && e.clientX < innerWidth * .42 && e.clientY > innerHeight * .4 && ![...ptr.values()].some(p => p.stick) }); pinch = 0; });
    d.addEventListener('pointermove', e => {
      if (!this.enabled) return; if (document.pointerLockElement === d) { this.turn(e.movementX * .0022, e.movementY * .0022); return; }
      const p = ptr.get(e.pointerId); if (!p) { if (e.pointerType === 'mouse') { this.hover = [e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2]; } return; }
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; p.move = Math.max(p.move, Math.hypot(p.x - p.x0, p.y - p.y0)); this.moved = 1;
      if (p.stick) { const r = 56, a = p.x - p.x0, b = p.y - p.y0, l = Math.max(r, Math.hypot(a, b)); this.stick = { x: a / l, y: b / l, on: p }; return; }
      if (ptr.size === 2 && this.mode === 'inspect') { const [a, b] = [...ptr.values()], l = Math.hypot(a.x - b.x, a.y - b.y); if (pinch) this.zoom(pinch / l); pinch = l; return; }
      if (p.move < 4) return; if (this.hover) { this.hover = null; this.onHover(null); } /* no name tag while turning */ if (this.mode === 'inspect') this.drag(dx, dy); else this.turn(-dx * .0042, -dy * .0042);
    });
    const up = e => { const p = ptr.get(e.pointerId); if (!p) return; ptr.delete(e.pointerId); pinch = 0; if (p.stick) this.stick = { x: 0, y: 0 }; if (this.enabled && e.type === 'pointerup' && p.move < 7 && performance.now() - p.t < (e.pointerType === 'mouse' ? 4000 : 900)) this.pick(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2); };
    d.addEventListener('pointerup', up); d.addEventListener('pointercancel', up); d.addEventListener('lostpointercapture', up);
    d.addEventListener('pointerleave', () => { this.hover = null; this.onHover(null); });
    d.addEventListener('wheel', e => { if (!this.enabled) return; e.preventDefault(); const k = clamp(e.deltaY * (e.deltaMode ? 18 : 1), -240, 240); if (this.mode === 'inspect') this.zoom(Math.exp(k * .0016)); else { this.fovT = clamp((this.fovT || this.fov) * Math.exp(k * .0009), 26, 72); this.moved = 1; } }, { passive: false });
  }
  turn(a, b) { const k = this.look * (this.fov / 62); this.yaw = wrapA(this.yaw - a * k); this.pitch = clamp(this.pitch - b * k, -1.35, 1.35); this.moved = 1; }

  // ---- choosing a work
  // exactly the work one sees there (pick.js); its card; a work a few pixels beside; then the space a work takes up with its frame, case or pedestal, as far as nothing else stands before it
  hit(nx, ny, far = 30, s = null) {
    const w = this.w, items = w.man.items, vis = w.vis; if (!vis) return null; const c = w.cam, o = c.position, dir = new V3(nx, ny, .5).unproject(c).sub(o).normalize();
    s ||= (this.picker ||= new Picker(w)).at(nx, ny); if (s.n) { const e = items[s.n - 1]; if (e.path) this.space(e, o, dir); return s.d < far ? { e, t: s.d } : null; } let best = null, bt = Math.min(far, s.d + .35);
    for (const e of items) if (e.label && vis.has(e.z)) { const l = e.label.c, x = l[0] - o.x, y = l[1] - o.y, z = l[2] - o.z, q = x * dir.x + y * dir.y + z * dir.z; if (q > 0 && q < Math.min(9, s.d + .25) && x * x + y * y + z * z - q * q < .026 && q < bt) { bt = q; best = e; } }
    if (best) return { e: best, t: bt }; if (s.near && s.nd < far) return { e: items[s.near - 1], t: s.nd };
    for (const e of items) { if (!vis.has(e.z) || e.film && w.cinema?.now !== e.id) continue; const t = this.space(e, o, dir); if (t != null && t > 0 && t < bt) { bt = t; best = e; } }
    if (best) return { e: best, t: bt }; if (this.mode !== 'walk' || s.d > Math.min(far, 9)) return null;
    // the pedestal, the case or the shelf under a work
    const x = o.x + dir.x * s.d, y = o.y + dir.y * s.d, z = o.z + dir.z * s.d; let bd = 1; for (const e of items) { if (!vis.has(e.z) || e.flat || e.path || e.hung || e.long) continue; const b = e.box, r = Math.max(.3, b ? Math.max(b.max.x - b.min.x, b.max.z - b.min.z) / 2 : e.w / 2) + .16, q = Math.hypot(x - e.c[0], z - e.c[2]) / r; if (q < bd && y > .12 && y < (b ? b.max.y : e.c[1] + e.h / 2) + .1) { bd = q; best = e; } }
    return best && { e: best, t: s.d };
  }
  // where a line of sight meets the space of a work, in metres
  space(e, o, dir) { let t = null;
    if (e.path) { for (const g of e.path) { const dn = dir.x * g.n[0] + dir.z * g.n[2]; if (dn > -.03) continue; const q = ((g.c[0] - o.x) * g.n[0] + (g.c[2] - o.z) * g.n[2]) / dn, x = o.x + dir.x * q - g.c[0], y = o.y + dir.y * q - g.c[1], z = o.z + dir.z * q - g.c[2]; if (q > 0 && Math.hypot(x, z) < g.w / 2 && Math.abs(y) < e.h / 2 + .06 && (t == null || q < t)) { t = q; e.at = x * g.r[0] + z * g.r[2] + g.w / 2 + g.s; } } }
    else if (e.flat && !e.curved) { const dn = dir.x * e.n[0] + dir.y * e.n[1] + dir.z * e.n[2]; if (Math.abs(dn) > .03) { const q = ((e.c[0] - o.x) * e.n[0] + (e.c[1] - o.y) * e.n[1] + (e.c[2] - o.z) * e.n[2]) / dn; const x = o.x + dir.x * q - e.c[0], y = o.y + dir.y * q - e.c[1], z = o.z + dir.z * q - e.c[2]; if (q > 0 && Math.hypot(x, z) < e.w / 2 + .08 && Math.abs(y) < e.h / 2 + .08) t = q; } }
    else if (e.box) { const { min: a, max: b } = e.box; t = slab(o, dir, a.x - .05, a.y - .05, a.z - .05, b.x + .05, b.y + .05, b.z + .05); }
    else { const w = e.long && !e.ceil || e.curved || e.floor || e.kind === 'screen' ? 0 : Math.max(e.w, e.kind === 'skeleton' || e.hung ? e.d * .4 : 0) / 2, ax = Math.abs(e.n[0]) > .7; const L = e.w / 2, hy = e.floor ? .1 : e.long ? .12 : e.h / 2, hx = e.ceil ? e.h / 2 : w || (e.floor ? (ax ? e.h / 2 : L) : ax ? .5 : L), hz = e.ceil ? e.w / 2 : w || (e.floor ? (ax ? L : e.h / 2) : ax ? L : .5); t = slab(o, dir, e.c[0] - hx, e.c[1] - hy, e.c[2] - hz, e.c[0] + hx, e.c[1] + hy, e.c[2] + hz); }
    return t; }
  pick(nx, ny) { const h = this.hit(nx, ny, 45); if (this.mode === 'fly') { this.next = h?.e; return; } if (h) this.onPick(h.e); else if (this.mode === 'inspect') this.onPick(null); }

  // ---- stepping up to a work
  frameFor(e) {
    const c = this.w.cam, asp = c.aspect, tan = Math.tan(this.fov0() * Math.PI / 360); const px = this.panel.x, py = this.panel.y; const availW = asp * (1 - px), availH = 1 - py; const need = (w, h, k = 1.16) => Math.max(h * k / (2 * tan * availH), w * k / (2 * tan * availW)); const C = new V3(...e.c), N = new V3(...e.n); const I = { e, c: C, n: N, u: 0, v: 0 }; let W = e.w, H = e.h; if (e.box && !e.flat) { const s = e.box.getSize(new V3()); e.box.getCenter(C); H = s.y; W = Math.abs(N.x) > .7 ? s.z : s.x; if (e.kind === 'case' || e.kind === 'colossus') W = Math.max(W, Math.min(s.x, s.z) + Math.abs(s.x - s.z) * .6); }
    if (e.path) { I.type = 'flat'; I.path = e.path; I.lo = .5; I.hi = e.path.at(-1).s + e.path.at(-1).w - .5; I.hw = 0; I.hh = e.h / 2; I.up = UP.clone(); I.u = clamp(e.at ?? .5, I.lo, I.hi); I.d = clamp(need(1.5, e.h, 1.25), .55, 1.5); I.min = .16; I.max = 3.2; if (e.at == null) I.u = Math.max(I.lo, I.d * tan * availW * .92); }
    else if (e.ceil) { I.type = 'flat'; I.r = new V3(...e.r); I.up = new V3(...e.up); I.n = I.r.clone().cross(I.up); I.hw = e.w / 2; I.hh = e.h / 2; I.d = Math.min(3.3, need(e.w, e.h, 1.08)); I.min = .35; I.max = 3.6; }
    else if (e.long) { I.type = 'flat'; I.r = new V3(...e.r); I.up = new V3(...e.up); I.n = I.r.clone().cross(I.up); I.hw = e.w / 2; I.hh = e.h / 2; I.d = clamp(need(Math.min(e.w, 1.1), e.h, 1.3), .4, 1.2); I.u = e.r ? I.hw - Math.min(I.hw, I.d * tan * availW * .92) : 0; I.min = .12; I.max = 2.4; }
    else if (e.curved) { I.type = 'flat'; I.r = new V3(N.z, 0, -N.x); I.up = UP.clone(); I.hw = e.w * .3; I.hh = e.h / 2; I.d = 4.6; I.min = .5; I.max = 6.4; }
    else if (e.flat) { I.type = 'flat'; I.r = new V3(N.z, 0, -N.x); I.up = UP.clone(); I.hw = e.w / 2; I.hh = e.h / 2; I.max = Math.max(1.6, need(e.w, e.h, 1.7)); I.d = need(e.w, e.h); I.min = Math.max(.1, Math.min(.16, e.h * .3)); }
    else { const small = e.kind === 'case'; I.type = 'orbit'; const dp = e.kind === 'skeleton' || e.hung ? Math.max(W, e.box ? e.box.getSize(new V3()).z * .6 : W) : W; I.d = need(dp, H, small ? 1.45 : 1.2) + dp * .5; I.min = Math.max(H, dp) * (small ? .55 : .5) + (small ? .06 : .12); I.max = Math.max(I.d * 1.7, small ? 1.1 : 0); I.a = Math.atan2(N.x, N.z); I.b = e.hung ? -.12 : e.kind === 'colossus' ? .3 : small ? .16 : .06; if (e.kind === 'screen') { I.min = 1.3; I.max = 8; I.d = need(W, H, H > W * .7 ? 1.32 : 1.12); } if (e.floor) { I.d = need(e.w, e.h * .5, 1.1); I.d = clamp(I.d, 5.5, 8); I.min = 1; I.max = 9; I.b = .85; } const o = SIDE[e.id]; if (o) { I.a = o.a ?? I.a; I.b = o.b ?? I.b; I.d *= o.k || 1; } }
    if (I.type === 'orbit') {
      I.min = Math.min(I.min,I.d);
      // A wall-mounted relief or a screen against a wall has no accessible back.
      const {rect:[x0,z0,x1,z1],circle} = this.w.man.zones[e.z];
      const back = Math.min(
        N.x > .7 ? C.x - x0 : N.x < -.7 ? x1 - C.x : Infinity,
        N.z > .7 ? C.z - z0 : N.z < -.7 ? z1 - C.z : Infinity,
        circle ? circle - Math.hypot(C.x,C.z) : Infinity);
      if (back < (e.kind === 'screen' ? 1.05 : .32)) I.front = Math.atan2(N.x,N.z);
    }
    return I;
  }
  fov0() { return this.w.cam.aspect < .8 ? 58 : 46; }
  pose(I, out = { p: new V3(), q: new T.Quaternion() }) {
    let t = I.c.clone(), n, up = UP;
    if (I.front != null) I.a = I.front + clamp(wrapA(I.a - I.front), -1.27, 1.27);
    if (I.path) { const g = I.path.find(g => I.u <= g.s + g.w) || I.path.at(-1); n = new V3(...g.n); t.set(...g.c).addScaledVector(new V3(...g.r), I.u - g.s - g.w / 2).addScaledVector(UP, I.v); } else if (I.type === 'flat') { t.addScaledVector(I.r, I.u).addScaledVector(I.up, I.v); n = I.n; up = I.up; } else { n = new V3(Math.sin(I.a) * Math.cos(I.b), Math.sin(I.b), Math.cos(I.a) * Math.cos(I.b)); t.y += I.v; if (I.w) { t.x += Math.cos(I.a) * I.w; t.z -= Math.sin(I.a) * I.w; } }
    const p = this.sightline(I, t, n);
    const M = new T.Matrix4().lookAt(p, t, Math.abs(n.y) > .98 ? I.up || new V3(0, 0, -1) : up); out.q.setFromRotationMatrix(M); out.p.copy(p); this.shift = [this.panel.x, this.panel.y]; return out;
  }
  inspect(e) { this.resetInput(); if (this.mode === 'walk') this.home = { pos: this.pos.clone(), yaw: this.yaw, pitch: this.pitch }; this.I = this.frameFor(e); this.fly(() => this.pose(this.I), this.fov0(), 'inspect', true); }
  reframe() { const I = this.I; if (I && this.mode !== 'walk') { const n = this.frameFor(I.e); I.max = n.max;
      I.min = n.min;
      if (this.mode === 'fly') this.F.fov = this.fov0();
      else this.fov = this.fov0();
      if (I.home) I.home.d = n.d; if (I.at) this.detail(I.e, I.at); else I.d = n.d; this.moved = 1; } }
  // go to a detail: u, v from the top left corner of the picture, s = share of its height (or width) to fill the view; null = the whole work again
  detail(e, d) { const I = this.I; if (!I || I.e.id !== e.id) return; I.at = d; const h = I.home ||= { u: I.u, v: I.v, d: I.d, a: I.a, b: I.b, w: 0, near: 0 }; if (!d) { Object.assign(I, h); } else if (I.path) { I.u = clamp(d.at * I.path.reduce((q, g) => q + g.w, 0), I.lo, I.hi); I.v = 0; I.d = Math.min(I.d, 1.1); } else if (I.type === 'flat') { const tan = Math.tan(this.fov0() * Math.PI / 360), H = I.hh * 2 * (d.s || .3), av = 1 - this.panel.y, ah = this.w.cam.aspect * (1 - this.panel.x); I.u = (d.u - .5) * 2 * I.hw; I.v = (.5 - d.v) * 2 * I.hh; I.d = clamp(H / (2 * tan * Math.min(av, ah)), I.min, I.max); } else if (d.u != null) { const tan = Math.tan(this.fov0() * Math.PI / 360), [W, H, b] = FACE[I.e.kind] || [I.e.w, I.e.h, 0]; I.a = Math.atan2(I.n.x, I.n.z); I.b = b; I.v = (.5 - d.v) * H; I.w = (d.u - .5) * W; I.d = Math.max(.2, H * (d.s || .3) / (2 * tan * Math.min(1 - this.panel.y, this.w.cam.aspect * (1 - this.panel.x))) + .04); I.near = 1; } else { I.a = h.a + (d.a || 0); I.b = d.b ?? h.b; I.v = d.y || 0; I.w = d.x || 0; I.d = clamp(h.d * (d.k || .5), I.min * (d.k < .6 ? .5 : 1), I.max); } this.moved = 1; }
  zoom(k) { const I = this.I; if (!I) return; I.at = null; I.d = clamp(I.d * k, Math.min(I.min, I.d), I.max); this.moved = 1; }
  drag(dx, dy) { const I = this.I; if (!I) return; I.at = null; if (I.type === 'flat') { const s = 2 * I.d * Math.tan(this.fov0() * Math.PI / 360) / innerHeight; I.u = I.path ? clamp(I.u - dx * s, I.lo, I.hi) : clamp(I.u - dx * s, -I.hw, I.hw); I.v = clamp(I.v + dy * s, -I.hh, I.hh); } else { I.a -= dx * .006; I.b = clamp(I.b + dy * .005, -1.2, 1.35); } this.moved = 1; }
  leave() { if (!this.I) return; this.resetInput(); const e = this.I.e; const s = this.standAt(e); this.pos.set(s.x, this.ground(s.x, s.z), s.z); this.yaw = s.yaw; this.pitch = s.pitch; this.I = null; this.shift = null; this.fly(() => this.walkPose(), 62, 'walk'); this.onLeave(); }
  standAt(e) { const far = e.kind === 'print' || e.kind === 'case' || e.long ? 1.25 : clamp(Math.max(e.h * 1.05, e.w * .8, 1.5), 1.3, 9); let [x, z] = e.stand ? e.stand : [e.c[0] + e.n[0] * far, e.c[2] + e.n[2] * far]; if (e.path) { const u = this.I?.e === e ? this.I.u : e.path[0].w * .25, g = e.path.find(g => u <= g.s + g.w) || e.path[0], k = u - g.s - g.w / 2; x = g.c[0] + g.r[0] * k + g.n[0] * 1.5; z = g.c[2] + g.r[2] * k + g.n[2] * 1.5; [x, z] = this.settle(x, z, e.z); return { x, z, yaw: Math.atan2(g.n[0], g.n[2]), pitch: 0 }; } if (e.film) { x = e.c[0] + .5; z = e.c[2] + 6.2; } if (e.long && !e.ceil) { x = e.c[0] + e.n[0] * 1.1; z = e.c[2] + e.n[2] * 1.1; } if (e.stand && this.bounds.some(c => c.t === 'c' && Math.hypot(c.a[0] - x, c.a[1] - z) < c.a[2] + R)) { const dx = x - e.c[0], dz = z - e.c[2], l = Math.hypot(dx, dz) || 1; x += dx / l * .8; z += dz / l * .8; } [x, z] = this.settle(x, z, e.z); const y = this.ground(x, z) + EYE; const dx = e.c[0] - x, dz = e.c[2] - z; return { x, z, yaw: Math.atan2(-dx, -dz), pitch: clamp(Math.atan2(e.c[1] - y, Math.hypot(dx, dz)), -.9, e.ceil ? 1.2 : .7) }; }
  walkPose(out = { p: new V3(), q: new T.Quaternion() }) { out.p.set(this.pos.x, this.pos.y + this.eye, this.pos.z); out.q.setFromEuler(new T.Euler(this.pitch, this.yaw, 0, 'YXZ')); return out; }
  fly(to, fov, mode, inspect) { const c = this.w.cam, end = to().p; this.F = { p: c.position.clone(), q: c.quaternion.clone(), zoom: c.zoom, f: this.fov, s: inspect ? [0, 0] : (this.shiftNow || [0, 0]), to, fov, t: 0, T: this.reduced || this.crossesDisplay(end) ? .01 : clamp(.55 + c.position.distanceTo(end) * .09, .6, 1.6), mode }; this.mode = 'fly'; this.moved = 1; }
  teleport(x, z, yaw, pitch = 0) { [x, z] = this.settle(x, z); this.pos.set(x, this.ground(x, z), z); this.yaw = yaw; this.pitch = pitch; this.vel.set(0, 0, 0); this.mode = 'walk'; this.I = null; this.shift = null; this.F = null; this.moved = 1; }
  goTo(e) { const s = this.standAt(e); this.teleport(s.x, s.z, s.yaw, s.pitch); }

  // ---- every frame
  update(dt) {
    const c = this.w.cam; dt = Math.min(dt, .06); const k = this.keys; 
    if (this.mode === 'walk') {
      let f = 0, s = 0; if (this.enabled) { if (k.has('KeyW') || k.has('ArrowUp')) f++; if (k.has('KeyS') || k.has('ArrowDown')) f--; if (k.has('KeyD')) s++; if (k.has('KeyA')) s--; let t = 0; if (k.has('ArrowLeft') || k.has('KeyQ')) t++; if (k.has('ArrowRight') || k.has('KeyE')) t--; if (t) { this.spin = (this.spin || 0) + (t * 1.75 - (this.spin || 0)) * Math.min(1, dt * 9); } else this.spin = (this.spin || 0) * Math.exp(-dt * 12); if (Math.abs(this.spin) > .002) { this.yaw = wrapA(this.yaw + this.spin * dt); this.moved = 1; } f -= this.stick.y; s += this.stick.x; }
      const l = Math.hypot(f, s), sp = (k.has('Shift') ? 5.4 : 2.75) * Math.min(1, l) * (this.zone === 'P' || this.zone === 'N' || this.zone === 'L' ? 1.25 : 1); const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw); const tx = l ? (-sy * f + cy * s) / l * sp : 0, tz = l ? (-cy * f - sy * s) / l * sp : 0; const a = 1 - Math.exp(-dt * (l ? 9 : 12)); this.vel.x += (tx - this.vel.x) * a; this.vel.z += (tz - this.vel.z) * a; const v = Math.hypot(this.vel.x, this.vel.z);
      if (v > .015) { const ox = this.pos.x, oz = this.pos.z; const n = Math.max(1, Math.ceil(v * dt / .12)); for (let i = 0; i < n; i++) { let x = this.pos.x + this.vel.x * dt / n, z = this.pos.z + this.vel.z * dt / n; [x, z] = this.push(x, z); [x, z] = this.confine(x, z); const q = this.push(x, z); if (Math.hypot(q[0] - x, q[1] - z) > .02) break;
        // Stay on the loaded side of a doorway while the next room is arriving.
        const next = this.zoneAt(x, z);
        if (next !== this.zone && this.w.zones && this.w.zones[next].state !== 2) {
          this.onWait?.(next);
          break;
        }
        this.pos.x = x; this.pos.z = z; } const m = Math.hypot(this.pos.x - ox, this.pos.z - oz); this.step += m; if (this.step > .78) { this.step = 0; this.onStep(this.zone, k.has('Shift')); } this.moved = 1; }
      const g = this.ground(this.pos.x, this.pos.z); if (Math.abs(g - this.pos.y) > 1e-4) { this.pos.y += (g - this.pos.y) * Math.min(1, dt * 14); this.moved = 1; }
      const ft = this.fovT || 62; if (Math.abs(ft - this.fov) > .02) { this.fov += (ft - this.fov) * Math.min(1, dt * 10); this.moved = 1; } if (l && this.fovT && this.fovT < 62) this.fovT = Math.min(62, this.fovT + dt * 40);
      const q = this.walkPose(); c.position.copy(q.p); if (!this.reduced && v > .4) c.position.y += Math.sin(this.step / .78 * Math.PI * 2) * .011; c.quaternion.copy(q.q); this.shiftNow = [0, 0];
    } else if (this.mode === 'fly') { const F = this.F; F.t = Math.min(1, F.t + dt / F.T); const e = ease(F.t), g = F.to(); c.position.lerpVectors(F.p, g.p, e); c.quaternion.slerpQuaternions(F.q, g.q, e); this.fov = F.f + (F.fov - F.f) * e; c.zoom = F.zoom + ((this.I?.fit || 1) - F.zoom) * e; const b = this.shift || [0, 0]; this.shiftNow = [F.s[0] + (b[0] - F.s[0]) * e, F.s[1] + (b[1] - F.s[1]) * e]; this.moved = 1; if (F.t >= 1) { this.mode = F.mode; this.fovT = 0; this.F = null; const e = this.next; this.next = null; if (e && e !== this.I?.e) this.onPick(e); } }
    else if (this.mode === 'inspect') { const I = this.I; if (this.enabled) { const kx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0), ky = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0); if (kx) this.drag(-kx * 420 * dt, 0); if (ky) this.zoom(Math.exp(-ky * dt * 1.1)); } const g = this.pose(I), a = this.reduced ? 1 : 1 - Math.exp(-dt * 11); if (Math.abs(c.zoom - I.fit) > .0001 || c.position.distanceToSquared(g.p) > 1e-9 || 1 - Math.abs(c.quaternion.dot(g.q)) > 1e-9) this.moved = 1; c.position.lerp(g.p, this.crossesDisplay(g.p) ? 1 : a); c.zoom += (I.fit - c.zoom) * a; c.quaternion.slerp(g.q, a); const b = this.shift || [0, 0]; this.shiftNow = b; }
    if (this.mode === 'walk') c.zoom = 1;
    c.near = this.I && this.mode !== 'walk' ? clamp(this.I.d * .18, .003, .09) : .10; /* a coin is looked at from a few centimetres away */ if (Math.abs(c.fov - this.fov) > 1e-3) { c.fov = this.fov; } const [sx, sy] = this.shiftNow || [0, 0]; const W = innerWidth, H = innerHeight; if (Math.abs(sx) + Math.abs(sy) > .001) c.setViewOffset(W, H, sx * W / 2, sy * H / 2, W, H); else if (c.view?.enabled) c.clearViewOffset(); c.updateProjectionMatrix();
    const z = this.zoneAt(c.position.x, c.position.z); if (z !== this.zone) { this.zone = z; this.onZone(z); }
    const hand = this.mode === 'walk' ? document.pointerLockElement === this.dom ? 2 : this.hover ? 1 : 0 : 0; if (hand && (this.moved || this.hover !== this.lastHover)) this.stale = 1; if (hand && this.stale && performance.now() > (this.tagAt || 0)) { this.stale = 0; this.tagAt = performance.now() + 110; this.lastHover = this.hover; const [nx, ny] = hand > 1 ? [0, 0] : this.hover; (this.picker ||= new Picker(this.w)).ask(nx, ny).then(s => { if (!s) this.stale = 1; else if (this.mode === 'walk' && (hand > 1 || this.hover)) this.onHover(this.hit(nx, ny, hand > 1 ? 9 : 16, s), hand > 1); }); }
  }
  // the work the visitor is standing in front of
  facing() { const c = this.w.cam, d = new V3(0, 0, -1).applyQuaternion(c.quaternion); let best = null, bs = .55; for (const e of this.w.man.items) { if (e.z !== this.zone || e.path || e.film && this.w.cinema?.now !== e.id) continue; const x = e.c[0] - c.position.x, y = (e.c[1] - c.position.y) * .4, z = e.c[2] - c.position.z, l = Math.hypot(x, y, z), lim = e.hung ? 11 : Math.max(3.2, Math.max(e.w, e.h) * 1.7); if (l > lim) continue; if (e.flat && !e.curved && x * e.n[0] + z * e.n[2] > 0) continue; const s = (x * d.x + y * d.y + z * d.z) / l - l / lim * .28; if (s > bs) { bs = s; best = e; } } return best; }
}
function slab(o, d, x0, y0, z0, x1, y1, z1) { let a = -1e9, b = 1e9; for (const [p, q, l, h] of [[o.x, d.x, x0, x1], [o.y, d.y, y0, y1], [o.z, d.z, z0, z1]]) { if (Math.abs(q) < 1e-8) { if (p < l || p > h) return null; continue; } let t = (l - p) / q, u = (h - p) / q; if (t > u) [t, u] = [u, t]; a = Math.max(a, t); b = Math.min(b, u); } return a <= b && b > 0 ? Math.max(a, 0) : null; }
