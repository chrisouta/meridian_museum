// Swaps in the large picture files near the visitor and lets go of them again
import * as T from '../vendor/three.js'; import { gfx, texture } from './data.js';
export class Pictures {
  constructor(world) { this.w = world; this.live = new Map(); this.keep = gfx.max ? 3 : 7; this.at = 0; this.max = world.r.capabilities.maxTextureSize; }
  focus(id) { this.id = id; this.at = 0; }
  update(eye, now) { if (now < this.at) return; this.at = now + 280; const L = []; for (const id in this.w.zones) { const Z = this.w.zones[id]; if (Z.state !== 2 || !Z.g.visible) continue; for (const p of Z.pics) { if (!p.lo || !p.mesh) continue; const d = p.id === this.id ? 0 : p.mesh.bb.distanceToPoint(eye); const s = p.mesh.bb.getSize(this.v ||= new T.Vector3()).length(); if (d < Math.max(1.6, s * 1.25)) L.push([d / (s + .4), p]); } } L.sort((a, b) => a[0] - b[0]); const want = L.slice(0, this.keep).map(x => x[1]); for (const p of want) { const v = this.live.get(p); if (v) { v.t = now; continue; } if ([...this.live.values()].some(x => x.busy)) break; const e = { t: now, busy: true }; this.live.set(p, e); e.tex = texture(`p/${p.key}_l.webp`, { srgb: true, pri: 0, max: this.max, onload: t => { e.busy = false; p.hi = t; p.u.uMap.value = t; } }); e.tex.ready.then(() => { e.busy = false; }); break; }
    if (this.live.size > this.keep) for (const [p, e] of this.live) if (!want.includes(p) && !e.busy && now - e.t > 1500) { p.hi = null; if (p.lo) p.u.uMap.value = p.lo; e.tex.dispose(); e.tex.image?.close?.(); this.live.delete(p); } }
}
