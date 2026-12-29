// Loading: progress-aware fetch, geometry decoder (counterpart of tools/pack/codec.mjs), textures
import TONES from './tones.js'; import * as T from '../vendor/three.js'; import { inflate, index, ints, shape } from './codec.js'; export { index, ints };
export const BASE = new URL('../data/', import.meta.url);
export const progress = { got: 0, want: 0, on: () => {} };
// For hosting, the shapes of a room travel in one bundle and small pictures on image sheets (tools/pack/bundle.mjs). `raw` and `bitmap` hide the difference.
const inside = {}, open = {}, cut = {}, sheets = {}; export function bundles(B = {}, C = {}) { for (const name in B) { let off = 0; for (const [path, len] of B[name]) { inside[path] = { name, off, len, n: B[name].length }; off += len; } } for (const name in C) for (const [path, x, y, w, h, len] of C[name]) cut[path] = { name, x, y, w, h, len, n: C[name].length }; }
// Reads a file. A slow line may take as long as it needs: only when nothing has arrived for a while is the attempt given up and made again.
const QUIET = 25000; export const flow = new Map(); // bytes that have arrived of the files on their way
async function get(path) {
  for (let i = 0; ; i++) {
    const controller = new AbortController(); let timer;
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => controller.abort(), QUIET); };
    alive();
    try {
      const r = await fetch(new URL(path, BASE), {
        signal: controller.signal,
        cache: path.endsWith('.json') ? 'no-cache' : 'default'
      });
      if (!r.ok) throw new Error(path + ' ' + r.status);
      if (!r.body) return await r.arrayBuffer();
      const parts = [], reader = r.body.getReader(); let n = 0;
      for (;;) {
        alive();
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value); flow.set(path, n += value.byteLength);
      }
      const all = new Uint8Array(n); n = 0;
      for (const p of parts) { all.set(p, n); n += p.byteLength; }
      return all.buffer;
    } catch (e) {
      if (i >= 2) throw e;
    } finally {
      clearTimeout(timer);
      flow.delete(path);
    }
    await new Promise(resolve => setTimeout(resolve, 600 * (i + 1) ** 2));
  }
}
async function raw(path) { const e = inside[path]; let b; if (!e) b = await get(path); else { const o = open[e.name] ||= { left: e.n, seen: new Set(), b: get(e.name) }; try { b = (await o.b).slice(e.off, e.off + e.len); } catch (x) { delete open[e.name]; throw x; } if (!o.seen.has(path)) { o.seen.add(path); if (!--o.left) delete open[e.name]; } } progress.got += b.byteLength; progress.on(); return b; }
const TYPE = { webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png' };
export const bin = async path => inflate(await raw(path));
// Shapes are unpacked by a helper thread. Where a page may not start one, the same work is done here in short turns.
let hand; const asked = new Map(); let ticket = 0;
const helper = () => { if (hand !== undefined) return hand; try { hand = new Worker(new URL('./decoder.js', import.meta.url), { type: 'module' }); hand.onmessage = ({ data: d }) => { const c = asked.get(d.id); asked.delete(d.id); d.err ? c?.no(new Error(d.err)) : c?.ok(d.out); }; hand.onerror = e => { e.preventDefault?.(); hand = null; for (const c of asked.values()) c.no(new Error('no helper thread')); asked.clear(); }; } catch { hand = null; } return hand; };
const ask = m => new Promise((ok, no) => { asked.set(++ticket, { ok, no }); hand.postMessage({ id: ticket, ...m }); });
export async function shapes(path, list, model, expected) {
  let buf = await raw(path);
  // A previous Pages release may still be in the HTTP cache. Never send a
  // mismatched room to the decoder with the new manifest's byte offsets.
  if (expected && buf.byteLength !== expected) {
    progress.got -= buf.byteLength;
    buf = await raw(path + '?size=' + expected);
    if (buf.byteLength !== expected) throw new Error('Room data out of date: ' + path);
  }
  if (helper()) try { return await ask({ buf, list, model }); } catch (e) { console.warn(e.message); } const u8 = await inflate(buf), out = []; let t = performance.now(); for (const e of list) { out.push(shape(u8, e, model)); if (performance.now() - t > 5) { await new Promise(r => setTimeout(r)); t = performance.now(); } } return out; }
export const json = async path => JSON.parse(new TextDecoder().decode(await get(path)));
// While a visitor waits at a door, work less urgent than `only` is not started: the room gets the whole line.
const queue = []; let busy = 0, only = Infinity; export const first = pri => { only = pri; pump(); }; const pump = () => { while (busy < 6 && queue.length && queue[0].pri <= only) { const q = queue.shift(); busy++; q.run().then(q.ok, q.no).finally(() => { busy--; pump(); }); } };
function enqueue(job) {
  let i = queue.length;
  while (i && queue[i-1].pri > job.pri) i--;
  queue.splice(i, 0, job);
  pump();
}
export const later = (pri, run, owner) => new Promise((ok, no) => enqueue({pri, run, owner, ok, no}));
// Reorder waiting work. In-flight requests keep their promise and are never restarted.
export function promote(owner, pri) {
  const i = queue.findIndex(q => q.owner === owner && q.pri > pri);
  if (i < 0) return;
  const [job] = queue.splice(i, 1);
  job.pri = pri;
  enqueue(job);
}
export const idle = () => busy + queue.length;
const PLAIN = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }, whole = async path => createImageBitmap(new Blob([await get(path)], { type: TYPE[path.split('.').pop()] }), PLAIN);
// one picture from a sheet; the sheet is let go once each of its pictures has been taken
async function snip(path, c, again = 1) { const o = sheets[c.name] ||= { seen: new Set(), im: whole(c.name) }; let im; try { im = await createImageBitmap(await o.im, c.x, c.y, c.w, c.h, PLAIN); } catch (e) { if (sheets[c.name] === o) delete sheets[c.name]; if (again) return snip(path, c, 0); throw e; } if (!o.seen.has(path)) { o.seen.add(path); progress.got += c.len; progress.on(); if (o.seen.size === c.n) { delete sheets[c.name]; o.im.then(b => b.close()); } } return im; }
async function bitmap(path, max) { const o = PLAIN, c = cut[path]; const im = c ? await snip(path, c) : await createImageBitmap(new Blob([await raw(path)], { type: TYPE[path.split('.').pop()] }), o); const k = (max || 1e9) / Math.max(im.width, im.height); if (k >= 1) return im; const sm = await createImageBitmap(im, { ...o, resizeWidth: Math.round(im.width * k), resizeHeight: Math.round(im.height * k), resizeQuality: 'high' }); im.close(); return sm; }
export const gfx = { aniso: 8 }; // World adds the renderer (r) and the feed
// Sends a decoded picture to the graphics card when its turn comes, large ones in strips; the decoded copy is let go at once. `on` tells whether it is still wanted.
const STRIP = 1.1e6;
// Can this browser send some rows of a picture without copying them out first? That halves the work. Tried once on two rows, black and white.
const band = (from, to, w) => ({ min: { x: 0, y: from }, max: { x: w, y: to } });
let able; const skips = () => able ||= (async () => { try { const g = gfx.r.getContext(), P = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]), im = await createImageBitmap(new ImageData(P, 1, 2), PLAIN), s = new T.Texture(im), t = new T.Texture(), out = new Uint8Array(4); s.flipY = t.flipY = t.generateMipmaps = false; t.isFramebufferTexture = true; t.minFilter = t.magFilter = T.NearestFilter; t.image = { width: 1, height: 1 }; t.needsUpdate = true; gfx.r.initTexture(t); gfx.r.copyTextureToTexture(s, t, band(1, 2, 1), new T.Vector2(0, 0)); const f = g.createFramebuffer(), was = g.getParameter(g.FRAMEBUFFER_BINDING); g.bindFramebuffer(g.FRAMEBUFFER, f); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, gfx.r.properties.get(t).__webglTexture, 0); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, out); g.bindFramebuffer(g.FRAMEBUFFER, was); g.deleteFramebuffer(f); t.dispose(); im.close(); return out[0] === 255; } catch { return false; } })();
async function send(t, im, mips, pri, on) { const { r, feed } = gfx, w = im.width, h = im.height; const mb = n => n * 4 / 1e6; try {
  if (w * h <= STRIP * 1.3) await feed.add(pri, mb(w * h), () => { if (!on()) return; t.image = im; t.needsUpdate = true; r.initTexture(t); });
  else { await feed.add(pri, 1, () => { if (!on()) return; t.isFramebufferTexture = true; /* room on the card, nothing in it yet */ t.generateMipmaps = false; t.image = { width: w, height: h }; t.needsUpdate = true; r.initTexture(t); }); const rows = Math.max(1, Math.floor(STRIP / w)), whole = await skips() ? new T.Texture(im) : null; for (let y = 0; y < h && on(); y += rows) { const n = Math.min(rows, h - y), part = whole ? null : await createImageBitmap(im, 0, y, w, n, PLAIN); await feed.add(pri, mb(w * n), () => { if (on()) { const s = whole || new T.Texture(part); s.flipY = false; if (y + n >= h) t.generateMipmaps = mips; r.copyTextureToTexture(s, t, whole ? band(y, y + n, w) : null, new T.Vector2(0, y)); } part?.close(); }); } }
  if (on()) { t.bytes = w * h * (mips ? 5.33 : 4); feed.held += t.bytes; } } finally {
    im.close();
    if (on()) {
      t.generateMipmaps = mips;
      t.isFramebufferTexture = false;
      if (t.image) t.image = { width: w, height: h };
    }
  }
}
// A picture that loads itself. release() takes it off the card, fetch() brings it back; onload runs each time it is ready.
// A surface whose picture is still on its way shows its mean colour instead of black. The renderer looks up the picture on the card by this entry and writes its own there as soon as the real one is sent.
const veils = {}; function veil(t, path, srgb) { const m = /(?:^|\/)t\/([^/]+)_([cn])\.\w+$/.exec(path), h = m && TONES[m[1]], p = h && gfx.r?.properties; if (!p) return; const o = m[2] === 'c' ? 0 : 6, k = h.slice(o, o + 6) + +srgb, v = veils[k] ||= (() => { const c = [0, 2, 4].map(i => parseInt(k.slice(i, i + 2), 16)), q = px(...c, 255, srgb); gfx.r.initTexture(q); return q; })(); p.get(t).__webglTexture = p.get(v).__webglTexture; }
export function texture(path, { srgb = false, repeat = false, mips = true, pri = 5, max = gfx.max, onload } = {}) { const t = new T.Texture(); t.name = path; t.flipY = false; t.generateMipmaps = mips; t.minFilter = mips ? T.LinearMipmapLinearFilter : T.LinearFilter; t.magFilter = T.LinearFilter; t.wrapS = t.wrapT = repeat ? T.RepeatWrapping : T.ClampToEdgeWrapping; t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace; t.anisotropy = mips ? gfx.aniso : 1; veil(t, path, srgb); let turn = 0, tries = 0;
  let retry;
  t.fetch = (p = pri) => {
    if (t.loaded) return t.ready;
    if (t.pending) {
      promote(t, p);
      return t.ready;
    }
    t.pending = true;
    const me = ++turn, on = () => me === turn;
    clearTimeout(retry);
    return t.ready = later(p, async () => {
      if (on()) await send(t, await bitmap(path, /^(l\/|sky)/.test(path) ? 0 : max), mips, p, on);
    }, t).then(() => {
      if (on()) {
        tries = 0;
        t.pending = t.failed = false;
        t.loaded = true;
        onload?.(t);
      }
      return t;
    }, e => {
      if (!on()) return;
      console.warn(path, e.message);
      t.pending = false;
      t.failed = true;
      if (tries++ < 4) retry = setTimeout(() => { if (on()) t.fetch(p); }, 4000 * tries);
    });
  };
  t.release = () => {
    clearTimeout(retry);
    turn++;
    tries = 0;
    t.loaded = t.failed = t.pending = false;
    t.dispose();
    t.version = 0;
    t.image = null;
    t.generateMipmaps = mips;
    t.isFramebufferTexture = false;
    if (t.bytes) gfx.feed.held -= t.bytes;
    t.bytes = 0;
  };
  t.fetch();
  return t;
}
const px = (r, g, b, a = 255, srgb) => { const t = new T.DataTexture(new Uint8Array([r, g, b, a]), 1, 1); t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace; t.needsUpdate = true; return t; };
export const WHITE = px(255, 255, 255, 255, true), FLAT = px(128, 128, 255), GREY = px(150, 146, 138, 255, true), BLACK = px(0, 0, 0), LIT = px(90, 88, 84), UP = px(128, 200, 128), CLEAR = px(128, 124, 116, 0, true);
