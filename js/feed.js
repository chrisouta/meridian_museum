// Hands pictures and shapes to the graphics card a little at a time, so that no single frame has to wait for a whole room.
export class Feed {
  constructor() { this.q = []; this.last = 0; this.timer = 0; this.held = 0; /* bytes of pictures on the card */ this.live = false; /* set once the frame loop takes over */ }
  // `mb` is the size of the job, a lower `pri` goes first; resolves with what `run` returns once its turn has come
  add(pri, mb, run) { return new Promise((ok, no) => { let i = this.q.length; while (i && this.q[i - 1].pri > pri) i--; this.q.splice(i, 0, { pri, mb, run, ok, no }); this.kick(); }); }
  // while nothing is being drawn (start-up, a hidden tab) the work goes on by itself, in larger portions
  kick() { this.timer ||= setTimeout(() => { this.timer = 0; if (!this.q.length) return; if (!this.last || performance.now() - this.last > 250 || !this.live) this.step(48, 24); this.kick(); }, this.last ? 30 : 0); }
  // at least one job, then more while they fit: megabytes and milliseconds of this frame
  step(mb = 5, ms = 3) { const t = this.last = performance.now(); let sum = 0, n = 0; while (this.q.length && (!n || sum + this.q[0].mb <= mb && performance.now() - t < ms)) { const j = this.q.shift(); sum += j.mb; n++; try { j.ok(j.run()); } catch (e) { j.no(e); } } this.last = performance.now(); return n; }
}
