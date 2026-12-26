// Swaps in the large picture files and the full surfaces of scans near the visitor, and lets go of them again
import * as T from '../vendor/three.js'; import { gfx, texture, GREY } from './data.js';
export class Pictures {
  constructor(world) { this.w = world; this.live = new Map(); this.near = new Map(); this.keep = gfx.max ? 3 : 7; this.scans = gfx.max ? 2 : 6; this.at = 0; this.max = world.r.capabilities.maxTextureSize; }
  // The selected work can otherwise sit behind dozens of scans in a large hall.
  // Prioritise both halves of a diptych without promoting an entire long frieze.
  prepare(Z, id) {
    const requests = [];
    if (id) for (const p of Z.pics) {
      if (p.id !== id) continue;
      requests.push(p.base.fetch(-1));
      if (requests.length === 2) break;
    }
    return requests;
  }
  focus(id) {
    this.id = id; this.at = 0;
    if (id) {
      const {items,itemIx} = this.w.man;
      this.prepare(this.w.zones[items[itemIx[id]].z], id);
    }
  }
  update(eye, now) { if (now < this.at) return; this.at = now + 280; const L = [], S = [], v = this.v ||= new T.Vector3(), far = p => p.id === this.id ? 0 : p.mesh.bb.distanceToPoint(eye);
    for (const id in this.w.zones) { const Z = this.w.zones[id]; if (Z.state !== 2 || Z.asleep || !Z.g.visible) continue; for (const p of Z.pics) { if (!p.lo || !p.mesh) continue; const d = far(p), s = p.mesh.bb.getSize(v).length(); if (d < Math.max(1.6, s * 1.25)) L.push([d / (s + .4), p]); } for (const p of Z.scans || []) { const d = far(p), s = p.mesh.bb.getSize(v).length(); if (d < Math.max(1.7, s * 1.9)) S.push([d / (s + .4), p]); } }
    this.serve(this.live, L, this.keep, now, p => [texture(`p/${p.key}_l.webp`, { srgb: true, pri: 0, max: this.max, onload: t => { p.hi = t; p.u.uMap.value = t; } })], p => { p.hi = null; p.u.uMap.value = p.lo || GREY; });
    this.serve(this.near, S, this.scans, now, p => { const max = gfx.max || this.max; p.hi = true; return [p.c && texture(p.file + '_c.webp', { srgb: true, pri: 1, max, onload: t => p.own.uMap.value = t }), p.n && texture(p.file + '_n.jpg', { pri: 2, max, onload: t => p.own.uNrm.value = t })].filter(Boolean); }, p => { p.hi = false; if (p.c) p.own.uMap.value = p.c.loaded ? p.c : GREY; if (p.n) p.own.uNrm.value = p.n; }); }
  release(Z) {
    for (const live of [this.live, this.near]) {
      for (const [p, e] of live) {
        if (p.mesh.home !== Z) continue;
        e.back(p);
        for (const t of e.tex) t.release();
        live.delete(p);
      }
    }
  }
  // the nearest `keep` of the list are fetched one after another; what is no longer wanted goes after a while
  serve(live, L, keep, now, get, back) { L.sort((a, b) => a[0] - b[0]); const want = L.slice(0, keep).map(x => x[1]); for (const p of want) { const v = live.get(p); if (v) { v.t = now; continue; } if ([...live.values()].some(x => x.busy)) break; const e = { t: now, busy: true, back }; live.set(p, e); e.tex = get(p); Promise.all(e.tex.map(t => t.ready)).then(() => { e.busy = false; }); break; }
    const stay = live.size > keep ? 1500 : 12000; for (const [p, e] of live) if (!want.includes(p) && !e.busy && now - e.t > stay) { back(p); for (const t of e.tex) t.release(); live.delete(p); } }
}
