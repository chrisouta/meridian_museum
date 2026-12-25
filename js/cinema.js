// The little cinema in the photography gallery: one silent reel, projected while somebody is near enough to see it
import * as T from '../vendor/three.js'; import { BASE } from './data.js';
export class Cinema {
  constructor(world, films) { this.w = world; this.films = films || []; this.on = false; world.cinema = this; }
  start() { const v = this.v = document.createElement('video'); v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto'; v.setAttribute('playsinline', ''); for (const [f, t] of [['film/reel.mp4', 'video/mp4'], ['film/reel.webm', 'video/webm']]) { const s = document.createElement('source'); s.src = new URL(f, BASE); s.type = t; v.append(s); } const t = this.t = new T.Texture(v); t.flipY = false; t.colorSpace = T.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = t.magFilter = T.LinearFilter; v.addEventListener('playing', () => { v.width = v.videoWidth; v.height = v.videoHeight; t.needsUpdate = true; this.w.film.u.uMap.value = t; }, { once: true }); }
  get now() { const s = this.v ? this.v.currentTime : 0; return (this.films.find(f => s >= f.t0 && s < f.t1) || this.films[0])?.id; }
  // called every frame: true while the picture is moving
  update(vis) { const see = !!this.w.film && vis?.has('F'); if (see && !this.v) this.start(); if (!this.v) return false; if (see !== this.on) { this.on = see; if (see) this.v.play().catch(() => {}); else this.v.pause(); } if (see && this.v.width && this.v.readyState > 1 && this.v.currentTime !== this.at) { this.at = this.v.currentTime; this.t.needsUpdate = true; } return see && !this.v.paused; }
  show(id) { const f = this.films.find(f => f.id === id); if (!f || !this.w.film) return; if (!this.v) this.start(); if (this.now !== id) this.v.currentTime = f.t0 + .02; this.v.play().catch(() => {}); }
}
