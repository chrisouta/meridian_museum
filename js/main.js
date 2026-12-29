// Opens the museum: loads the rooms in walking order, runs the frame loop, joins player, labels, sound and panels
import { World } from './world.js'; import * as D from './data.js'; import { G } from './shading.js'; import { grow, valley } from './greenery.js'; import { Labels } from './labels.js'; import { Player } from './player.js'; import { Pictures } from './pictures.js'; import { Sound, speech } from './audio.js'; import { UI, LANG, LNAME } from './ui.js'; import { Cinema } from './cinema.js';
const $ = id => document.getElementById(id), view = $('view'); const mem = { read() { try { return JSON.parse(localStorage.getItem('meridian') || '{}'); } catch { return {}; } }, write(o) { try { localStorage.setItem('meridian', JSON.stringify(o)); } catch { /* private window */ } } };
const S = { quality: 'auto', sound: true, look: 1, ...mem.read() }; const save = () => mem.write(S); if (!Array.isArray(S.seen)) S.seen = [];
if (!Number.isFinite(S.look) || S.look < .4 || S.look > 2) S.look = 1;
if (!['auto', 'low', 'high'].includes(S.quality)) S.quality = 'auto';
const seen = new Set(S.seen);
if (!Number.isInteger(S.lang) || !LANG[S.lang]) { const n = (navigator.languages || [navigator.language]).map(x => x.slice(0, 2)).find(x => ['en', 'ja', 'zh'].includes(x)); S.lang = Math.max(0, ['en', 'ja', 'zh'].indexOf(n)); }
const phone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820; const query = new URLSearchParams(location.search);
const START = { L: [0, 203.4, 0, -.05], P: [0, 52.8, 0, .05], V: [0, 20, 0], R: [0, 9.2, 0, .12], A: [-15, 0, Math.PI / 2], X: [-38, -10.6, 0], C: [-25, -25.6, 0], J: [-39, -40.6, 0], E1: [15, 0, -Math.PI / 2], E2: [31.2, 0, -Math.PI / 2], I: [38, -10.6, 0], W: [32, -26, 0], M: [32, -41.6, 0], N: [0, -57, 0], G: [0, -15.6, 0], H: [-32.8, -71, Math.PI / 2], S: [35.9, -56.9, 0] };
// Even when the catalogue is unavailable, leave a working language selector and a way back in.
function failed(error, webgl) {
  console.error(error);
  const start = $('start'), enter = $('enter');
  start.hidden = false;
  start.classList.remove('gone', 'live');
  document.querySelector('.load').hidden = true;
  $('bar').hidden = $('panel').hidden = $('tourbar').hidden = true;
  document.querySelector('dialog[open]')?.close();
  const message = webgl || ['The museum could not load. Check your connection and try again.', '博物館を読み込めませんでした。通信状況を確かめて、もう一度お試しください。', '展馆加载失败，请检查网络连接后重试。'];
  const show = l => {
    document.documentElement.lang = LANG[l];
    $('tag').textContent = message[l];
    $('how').textContent = '';
    enter.textContent = ['Retry', '再試行', '重试'][l];
    $('startlang').replaceChildren(...LNAME.map((name, i) => {
      const b = document.createElement('button');
      b.textContent = name;
      b.lang = LANG[i];
      b.setAttribute('aria-pressed', String(i === l));
      b.onclick = () => { S.lang = i; save(); show(i); };
      return b;
    }));
  };
  show(S.lang);
  enter.disabled = false;
  enter.onclick = () => location.reload();
}

Promise.all([D.json('content.json'), D.json('manifest.json')])
  .then(([content, man]) => startMuseum(content, man))
  .catch(error => failed(error));

async function startMuseum(content, man) {
  Object.assign(START, man.start); D.bundles(man.bundles, man.sheets);
  let world, player, labels, pictures, sound = new Sound(), ui, night = false, entered = false, busy = false, dirty = 1, last = performance.now(), scale = 1, slow = [];
  let transition = 0, modal = false;
  function syncInput() {
    player.enabled = entered && !modal && !busy;
    if (!player.enabled) player.resetInput();
  }
  function cancelTrip() {
    transition++;
    busy = false;
    world.goalWork = null;
    $('veil').classList.remove('on');
    syncInput();
  }

  let aerial = null; const long = {}; const act = {
    lang(l) { S.lang = l; save(); ui.setLang(l); labels?.setLang(l); touch(); },
    zones: () => man.zones, where: () => ({ x: player.pos.x, z: player.pos.z, yaw: player.yaw }),
    settings: () => S, seen: id => seen.has(id),
    more: e => (long[e.z] ||= D.json(`more/${e.z}.json`).catch(() => { delete long[e.z]; return {}; })).then(t => t[e.id]),
    saw(id) { if (!seen.has(id)) { seen.add(id); S.seen.push(id); save(); } },
    busy(b) { modal = b; syncInput(); },
    kind: id => { const e = man.items[man.itemIx[id]]; return e.flat || e.long ? 'flat' : 'orbit'; },
    film: () => world.cinema?.now,
    hear: (id, done) => { const e = man.items[man.itemIx[id]]; if (e && done) sound.play(content.sounds[id].f, e.c, done); else sound.hush(); },
    set(k, v) { S[k] = v; save(); if (k === 'sound') { sound.set(v); if (v) sound.start(); } if (k === 'look') player.look = v; if (k === 'quality') { tune(); resize(); } touch(); },
    async open(c, stop = null, which) {
      const e = man.items[man.itemIx[c?.id]];
      if (!e) return false;
      ui.tip(null);
      const show = () => {
        ui.hint(null);
        ui.setTour(stop, which);
        ui.panel(e.id);
        if (e.film) world.cinema?.show(e.id);
        player.panel = ui.covered();
        player.inspect(e);
        pictures.focus(e.id);
        hash('item-' + e.id);
        touch();
      };
      const Z = world.zones[e.z];
      const pickedNearby = c === e && world.vis?.has(e.z) && player.mode === 'walk';
      // Reuse the room fade for distant or obstructed jumps within one gallery.
      if (Z.state !== 2 || Z.asleep || (e.z !== player.zone && !pickedNearby) || player.needsTransfer(e)) {
        return trip(e.z, () => { player.goTo(e); player.update(0); show(); }, e.id);
      }
      cancelTrip();
      show();
      return true;
    },
    close() {
      cancelTrip();
      ui.setTour(null);
      if (!ui.open) {
        if (location.hash.startsWith('#item-')) hash('');
        return;
      }
      ui.panel(null);
      player.panel = { x: 0, y: 0 };
      pictures.focus(null);
      player.leave();
      hash('');
      touch();
    },
    room(z) {
      const s = START[z];
      if (!s) return;
      return trip(z, () => {
        ui.hint(null);
        ui.setTour(null);
        if (ui.open) {
          ui.panel(null);
          player.panel = { x: 0, y: 0 };
          pictures.focus(null);
          hash('');
        }
        player.teleport(s[0], s[1], s[2], s[3] || 0);
        player.update(0);
      });
    },
    night() {
      if (busy) return;
      return trip(null, () => {
        night = !night;
        ui.night = sound.night = labels.night = night;
        ui.tools();
        world.setNight(night ? 1 : 0);
      });
    },
    tour(i, which = ui.which || 0) {
      if (i == null) return act.close();
      const id = content.tours[which]?.stops[i];
      if (id) return act.open({ id }, i, which);
    },
    step(delta) {
      if (ui.tour != null) return act.tour(ui.tour + delta);
      const i = ui.seq.findIndex(e => e.id === ui.open);
      return act.open(ui.seq[(i + delta + ui.seq.length) % ui.seq.length]);
    },
    look(e, d) { player.detail(player.I?.e.id === e.id ? player.I.e : e, d); touch(); },
    visit: url => visit(url),
    // the aerial map: its picture, where the houses stand in it, and where the visitor is (m: the camera that took the picture)
    valley: () => { const v = world.land; if (!v?.J) return null; const base = new URL('data/' + v.base, location.href).href; return { base, map: aerial ||= fetch(base + 'map.json').then(r => r.json()), at: m => { const p = player.pos, z = player.zone, [x, y] = v.main || z === 'L' ? [p.x, p.z] : v.toValley(p.x, p.z), h = v.heightAt(x, y) + 1; if (v.main && z !== 'L' && z !== 'P') return null; const w = m[3] * x + m[7] * h + m[11] * y + m[15]; return [(m[0] * x + m[4] * h + m[8] * y + m[12]) / w / 2 + .5, .5 - (m[1] * x + m[5] * h + m[9] * y + m[13]) / w / 2]; } }; },
    // to the garden gate of a house
    gate(id) { const v = world.land, main = id === 'museum'; if (id === v.here) return act.room('P'); const H = v.J.houses[id], q = main ? START.L.map((a, i) => i === 0 ? 0 : a) : [...v.of(id, 0, 73), H.t, .04]; if (v.main) { const near = !main && v.homes?.[id] && v.far?.[id]; world.soon = near ? id : null; /* its real front is fetched before anything else */ return trip('L', () => { act.close(); player.teleport(...q); player.update(0); }, null, near && world.guest(id, v.homes[id], v.far[id].M, 1)).finally(() => { if (world.soon === id) world.soon = null; }); } return leave({ id: 'museum', there: q, back: [player.pos.x, player.pos.z, player.yaw, 0] }); } };
  ui = new UI(content, S.lang, act); const touch = () => { dirty = performance.now() + 500; };
  const hash = h => { try { history.replaceState(null, '', h ? '#' + h : location.pathname + location.search); } catch { /* embedded */ } };
  const frames = n => new Promise(r => { const f = () => { dirty = performance.now() + 200; n-- > 0 ? requestAnimationFrame(f) : r(); }; f(); }); const snap = () => { world.adapt = undefined; touch(); };
  // Only the latest destination can move the visitor or unlock the controls.
  // Leave the current work and tour intact until the destination is ready.
  async function trip(z, arrive, work, also) {
    const ticket = ++transition;
    busy = true;
    world.goal = z;
    world.goalWork = work;
    syncInput();
    $('veil').classList.add('on');
    try {
      await pause(player.reduced ? 20 : 260);
      if (ticket !== transition) return false;
      if (z) await ready(z, ticket, work); if (also) await Promise.race([also, pause(2500)]);
      if (ticket !== transition) return false;
      arrive();
      snap();
      await frames(3);
      return ticket === transition;
    } catch (error) {
      if (ticket === transition) {
        console.warn(error.message);
        hash(ui.open ? 'item-' + ui.open : '');
        ui.hint(ui.t('gone'), 9000);
      }
      return false;
    } finally {
      if (ticket === transition) cancelTrip();
    }
  }

  // ---- loading, nearest rooms first
  const bytes = man.bytes || {}, zoneBytes = z => ['g/' + z + '.bin', ...['d.webp', 'e.webp', 'n.jpg'].map(f => `l/${z}_${f}`)].reduce((a, f) => a + (bytes[f] || 0), 0); const FIRST = ['P', 'L'];
  const pause = ms => new Promise(r => setTimeout(r, ms));
  async function ready(z, ticket, work) {
    const Z = world.zones[z];
    for (let n = 0; Z.state !== 2; n++) {
      if (ticket !== transition) return;
      try { await world.load(z, 0); }
      catch (e) {
        if (n > 1) throw e;
        await pause(800);
      }
    }
    if (ticket !== transition) return;
    world.wake(Z, 0);
    const selected = pictures.prepare(Z, work);
    const pending = selected.length ? selected : Z.tex.filter(e => !e.t.loaded).map(e => e.t.ready);
    if (pending.length) await Promise.race([Promise.all(pending), pause(1200)]);
    await frames(2);
  }
  const AHEAD = +query.get('ahead') || 2;
  const away = () => world.land && world.out(player.zone) && !world.land.near(world.land.here);
  async function rest() {
    for (;;) {
      const far = world.steps(player.zone);
      const nearby = Object.keys(far).filter(id => far[id] <= AHEAD || world.vis?.has(id)); // also rooms seen through several doors in a row
      if (away()) { const L = nearby.filter(id => world.out(id)); nearby.length = 0; nearby.push(...L); } // on the far side of the lake the rooms can wait
      const now = performance.now();
      for (const id of nearby) {
        const Z = world.zones[id];
        if (Z.state === 2 && Z.whole && Z.missing?.length && now >= Z.retryAt) {
          world.loadModels(Z, far[id], Z.missing);
        }
      }
      // A single broken room must not prevent preloading all the other doors.
      const next = nearby.find(id => !world.zones[id].state && !(world.zones[id].retryAt > now));
      if (!next || (far[next] > 2 && world.feed.held > world.budget * .8)) {
        await pause(500);
        continue;
      }
      try {
        await world.load(next, far[next] < 2 ? 2 : 3);
      } catch (e) {
        console.warn(e.message);
        world.zones[next].retryAt = performance.now() + 4000;
      }
      while (D.idle() > 24) await pause(80);
    }
  }

  // ---- picture quality
  let mirror = .5; function tune() { const low = S.quality === 'low' || S.quality === 'auto' && phone; mirror = low ? 0 : S.quality === 'high' ? .75 : .5; world.q.mirror = mirror; world.room = phone ? 110 : (navigator.deviceMemory || 8) <= 4 ? 260 : 700; world.budget = (phone ? 380 : S.quality === 'high' ? 1800 : (navigator.deviceMemory || 8) <= 4 ? 700 : 1300) * 1e6; if (!mirror) G.uMirrorOn.value = 0; scale = +query.get('scale') || (low ? .8 : 1); slow = []; }
  let framed = '';
  function resize() { const w = innerWidth, h = innerHeight, max = S.quality === 'high' ? 2 : phone ? 1.6 : 1.5; const dpr = Math.max(.5, Math.min(devicePixelRatio || 1, max) * scale); world.resize(w, h, dpr); if (player) { const c = ui.covered(), k = [w, h, c.x, c.y].join(); player.panel = c; /* a change of sharpness alone leaves the view where it is */ if (k !== framed) { framed = k; player.reframe(); } } touch(); }
  // Sharpness follows the speed of the machine. After a step up that proved too much it waits longer and longer before trying again.
  let refit = false, grew = 0, hold = 0, wait = 20000; function pace(ms, now, fed) { if (S.quality !== 'auto' || ms > 400 || fed && ms < 60) return; slow.push(ms); if (slow.length < 60) return; slow.sort((a, b) => a - b); const m = slow[30]; slow = [];
    if (m > 24 && scale > .5) { if (now - grew < 15000) wait = Math.min(wait * 4, 6e5); hold = now + wait; if (m > 34 && world.q.mirror > .3) world.q.mirror = .3; else if (m > 45 && world.q.mirror) { world.q.mirror = 0; G.uMirrorOn.value = 0; } else scale = Math.max(.5, scale * (m > 40 ? .75 : .87)); refit = true; } else if (m < 17.4 && scale < 1 && now > hold) { scale = Math.min(1, scale * 1.15); grew = now; refit = true; } }

  let atDoor = null, look = 0; const PLACE = 'meridian_';
  const ARRIVING = ['# is still loading', '「#」を読み込んでいます', '「#」正在载入'];
const SOON = ['This museum opens soon.', 'この館はまもなく開館します。', '本馆即将开放。']; function note(t) { let n = $('note'); if (!n) { n = document.createElement('p'); n.id = 'note'; n.setAttribute('role', 'status'); document.body.append(n); } n.lang = LANG[S.lang]; n.textContent = t; n.classList.add('on'); clearTimeout(note.t); note.t = setTimeout(() => n.classList.remove('on'), 4000); }
  // ---- a door to another museum opens its page; whoever comes back stands in front of the door again
  const online = async url => { try { return (await fetch(new URL(url, location.href), { method: 'HEAD' })).status !== 404; } catch { return true; /* no network: the browser says so itself */ } };
  async function visit(url) { if (await online(url)) location.assign(new URL(url, location.href)); else note(SOON[S.lang]); }
  // an address of a work that now lives in another museum leads there
  async function elsewhere(id) { const A = await ui.others(), M = content.museums, [mu, to] = (A?.a?.[id] || '').split(':'), w = mu ? [M.findIndex(m => m.id === mu), to || id] : A?.w.find(w => w[1] === id && M[w[0]] && !M[w[0]].here); if (w && M[w[0]] && await online(M[w[0]].url)) location.replace(new URL(M[w[0]].url + '?enter#item-' + w[1], location.href)); }
  { const m = /^#item-([a-z0-9-]+)$/.exec(location.hash); if (m && !Object.hasOwn(man.itemIx, m[1])) elsewhere(m[1]); }
  // ---- from one museum into the next, on foot: at the front doors of the houses in the valley, and at the garden gate of a house. The other page begins at the same spot, looking the same way
  function passage() { const l = world.land, p = player.pos; if (!l) return; if (l.main) { const g = player.zone === 'L' && player.garden(p.x, p.z); if (!g) return; const d = g.f.door; return { id: g.f.id, far: g.z - d.z, on: g.z < d.z + 1.25 && d.x.some(([a, b]) => g.x > a && g.x < b), there: [g.x, d.z - 1.3, player.yaw - g.f.t, player.pitch], back: [...player.from(g.f, g.x, d.z + 3), player.yaw + Math.PI, 0] }; }
    if (player.zone === 'P') { const z = l.gateZ, [x, y] = l.toValley(p.x, z + 2.2); return { id: 'museum', far: z - p.z, on: p.z > z, there: [x, y, player.yaw + l.t, player.pitch], back: [p.x, z - 3, player.yaw + Math.PI, 0] }; } }
  // what the next page needs first is fetched while the visitor walks up to the door
  const sent = new Map(); function ahead(id) { if (sent.has(id)) return sent.get(id); const url = `../${PLACE}${id}/`, get = f => fetch(new URL(url + 'data/' + f, location.href), { priority: 'low' }); const job = (async () => { const r = await get('manifest.json').catch(() => null); if (r && r.status === 404) return false; if (r?.ok) { const m = await r.json(); get('content.json').then(r => r.blob()).catch(() => {}); for (const z of id === 'museum' ? ['P', 'L'] : m.site.first) for (const f of [`g/${z}.bin`, `l/${z}_d.webp`, `l/${z}_e.webp`, `l/${z}_n.jpg`]) await get(f).then(r => r.blob()).catch(() => {}); } return true; })(); sent.set(id, job); job.then(ok => { if (!ok) sent.delete(id); }); return job; }
  function keep(id) { try { world.frame(player.zone, .016, player.reduced ? 1 : performance.now() / 1000); const k = Math.min(1, 1440 / view.width), c = document.createElement('canvas'); c.width = Math.round(view.width * k); c.height = Math.round(view.height * k); c.getContext('2d').drawImage(view, 0, 0, c.width, c.height); const m = content.museums?.find(m => m.id === id || m.url?.includes(PLACE + id)); sessionStorage.setItem('meridian-view', JSON.stringify({ at: Date.now(), src: c.toDataURL('image/jpeg', .82), name: m?.t?.[S.lang] || m?.name?.[S.lang] || '' })); } catch { /* no room or private window: the page then changes without a picture */ } }
  async function leave(g) { busy = true; syncInput(); /* a museum that is not online yet keeps its door shut */ if (await Promise.race([ahead(g.id), pause(2500).then(() => 1)]) === false) { busy = false; syncInput(); note(SOON[S.lang]); return; } keep(g.id); try { const at = (q, n) => JSON.stringify({ n, at: Date.now(), on: true, x: q[0], z: q[1], yaw: q[2], pitch: q[3] || 0 }); sessionStorage.setItem(BACK, at(g.there, 0)); sessionStorage.setItem(DOOR, at(g.back, 0)); } catch { /* private window */ } player.teleport(...g.back); location.assign(new URL(`../${PLACE}${g.id}/`, location.href)); }
  addEventListener('pageshow', e => { if (e.persisted && busy) { try { sessionStorage.removeItem(BACK); sessionStorage.removeItem(DOOR); } catch { /* private window */ } cancelTrip(); } });

  // ---- frame loop
  let nearAt = 0, ran = false;
  function loop(now) {
    requestAnimationFrame(loop); const dt = Math.min(.1, (now - last) / 1000); const gap = now - last; last = now; if (document.hidden) return; if (refit) { refit = false; resize(); } /* before drawing, as it empties the picture */ world.hurry = busy; const fed = world.feed.q.length ? busy ? world.feed.step(40, 16) : entered ? world.zones[player.zone].state === 2 ? world.feed.step() : world.feed.step(20, 10) : world.feed.step(12, 6) : 0; if (fed) dirty = Math.max(dirty, now + 300); if (!entered) { const t = now / 1000; player.yaw = (innerWidth > 900 ? .26 : 0) + Math.sin(t * .08) * .05; player.moved = 1; }
    player.update(dt); if (entered && !busy && !modal && player.mode === 'walk') { const g = passage(); if (g && g.far < 24) ahead(g.id); const at = g?.on ? g.id : null; if (at !== atDoor) { atDoor = at; if (at) leave(g); } } if (world.cinema.update(world.vis)) { dirty = now + 300; } sound.hear(player.pos, player.yaw); if (world.land && player.zone === 'L' && now > look) { look = now + 400; const p = player.pos, g = player.garden(p.x, p.z)?.f.id || null; if (g !== ui.at) ui.zone('L', g); let w = 0; for (const r of [3, 7, 12]) for (let i = 0; i < 8 && !w; i++) if (world.land.heightAt(p.x + r * Math.cos(i * .785), p.z + r * Math.sin(i * .785)) < world.land.J.water) w = 1 - r / 16; sound.lap(w); } sound.reel(world.cinema.on && world.cinema.v && !world.cinema.v.paused ? (player.zone === 'F' ? 1 : .25) : 0); if (!entered) player.moved = 1; const open = world.vis && [...world.vis.keys()].some(k => world.zones[k]?.z.open) && !player.reduced; if (player.moved) { dirty = now + 700; player.moved = 0; } /* cleared only here: the mouse and fingers set it between two frames */
    if (entered) pictures.update(world.cam.position, now);
    if (now > dirty && !open && !world.probeQ.length && !world.probing) {
      // Old rooms still need to release resources when the camera stops moving.
      world.tidy(player.zone, now);
      ran = false;
      return;
    }
    if (labels.update(world.cam.position, now / 1000)) dirty = now + 500; /* banners and lettering outside are drawn while the start page is still up */ world.frame(player.zone, dt || .016, player.reduced ? 1 : now / 1000); if (ran && entered) pace(gap, now, fed); ran = true;
    if (entered && now > nearAt && player.mode === 'walk') { nearAt = now + 160; ui.near(player.facing()); } const st = $('stick'), s = player.stick; if (s.on) { st.hidden = false; st.style.left = s.on.x0 + 'px'; st.style.top = s.on.y0 + 'px'; st.firstElementChild.style.transform = `translate(${s.x * 38}px,${s.y * 38}px)`; } else st.hidden = true;
  }

  // The browser can lose the graphics card: a driver restart, a laptop waking up. Everything on the card is gone then, so the page starts again and takes the visitor back to where they stood.
  const BACK = 'meridian-back', DOOR = 'meridian-door:' + location.pathname; let back = null; try { back = JSON.parse(sessionStorage.getItem(BACK)); sessionStorage.removeItem(BACK); if (!back && performance.getEntriesByType('navigation')[0]?.type === 'back_forward') back = JSON.parse(sessionStorage.getItem(DOOR)); sessionStorage.removeItem(DOOR); } catch { /* private window */ }
  view.addEventListener('webglcontextlost', e => { e.preventDefault(); const n = back && Date.now() - back.at < 30000 ? back.n + 1 : 1; if (n > 3) return failed(new Error('WebGL context lost repeatedly'), content.ui.fail); /* it keeps happening */ try { sessionStorage.setItem(BACK, JSON.stringify({ n, at: Date.now(), on: entered, x: player?.pos.x, z: player?.pos.z, yaw: player?.yaw, pitch: player?.pitch })); } catch { if (!entered) return failed(new Error('WebGL context lost'), content.ui.fail); } if (entered) ui.hint('WebGL', 4000); setTimeout(() => location.reload(), entered ? 600 : 50); });

  try {
    if (!document.createElement('canvas').getContext('webgl2')) throw new Error('webgl2'); if (phone) { D.gfx.max = 1024; D.gfx.surf = 512; } const q = { aniso: phone ? 4 : 8, mirror: .5, probe: phone ? 64 : 128, shadow: phone ? 2048 : 4096, wide: phone ? 0 : 4096, aa: true }; world = new World(view, man, q); window.museum = { world, D, act, get player() { return player; }, get labels() { return labels; }, get ui() { return ui; } }; player = new Player(world, view); labels = new Labels(world, content, S.lang); world.onDrop = k => labels.drop(k); pictures = new Pictures(world); world.onSleep = z => pictures.release(z); new Cinema(world, content.reel); player.look = S.look; const first = START[man.zones.L ? 'L' : 'P']; world.cam.position.set(first[0], .2, first[1]);
    tune(); player.teleport(...first); resize(); addEventListener('resize', resize); const need = FIRST.reduce((a, z) => a + zoneBytes(z), 0) + (bytes['sky.webp'] || 0) + 6e6; D.progress.on = () => { touch(); if (!entered) ui.loading(Math.min(.99, D.progress.got / need)); };
    const faces = ['400 20px Marcellus', '400 16px "Noto Sans JP"', '400 16px "Noto Sans SC"', '400 20px "Noto Serif JP"', '400 20px "Noto Serif SC"'].map(f => document.fonts.load(f, 'Aa子館中').catch(() => 0)); labels.faces = Promise.all(faces);
    // First what a visitor sees at once: this garden, the ground, the sky. Trees, plants and the other houses follow; on a slow line nobody waits for them longer than some seconds.
    let begun; world.first = new Promise(r => begun = r); const garden = Promise.all(FIRST.map(z => world.load(z, 1))), land = valley(world, garden); await garden; await Promise.all([faces[0], faces[S.lang === 2 ? 2 : 1], land, G.uSkyTex.value.ready]);
    const more = Promise.all([grow(world, q), world.land?.rest()]).catch(e => console.warn('garden', e)), since = performance.now(); await Promise.race([Promise.all([more, labels.faces, new Promise(r => { const f = () => D.idle() < 3 || performance.now() - since > 4000 ? r() : setTimeout(f, 80); f(); })]), new Promise(r => setTimeout(r, 4000))]); begun(); world.first = null;
    if (!G.uSkyTex.value.loaded) throw new Error('Missing sky texture');
    if (world.land) { if (world.land.main) world.land.homes = Object.fromEntries(Object.keys(world.land.J.houses).filter(id => id !== 'museum').map(id => [id, `../../${PLACE}${id}/data/`])); player.valley(world.land); player.teleport(...first); if (back?.on) { const z = player.zoneAt(back.x, back.z); if (world.zones[z]?.state !== 2 && !ui.open) await world.load(z, 0).catch(() => {}); } }
    let doorway = null;
    player.onWait = id => {
      const Z = world.zones[id];
      if (doorway === id) return;
      if (Z.retryAt > performance.now()) {
        if ($('hint').hidden) ui.hint(ui.t('gone'));
        return;
      }
      doorway = id;
      // The room comes before everything else now, and the visitor sees how far it is.
      const file = 'g/' + id + '.bin', size = bytes[file] || Z.z.bytes; let text = '', far = 0;
      const tell = () => { if (text && $('hint').textContent !== text) return; far = Math.max(far, D.flow.get(file) / size || 0); const s = ARRIVING[S.lang].replace('#', content.zones[id].name?.[S.lang] || content.zones[id][S.lang]) + (far ? ` … ${Math.min(99, Math.floor(far * 100))} %` : ' …'); if (s !== text || $('hint').hidden) { ui.hint(s); text = $('hint').textContent; } };
      const timer = setInterval(tell, 400); tell(); D.first(1);
      world.load(id, 0).then(() => {
        if (doorway === id && $('hint').textContent === text) ui.hint(null);
      }, () => {
        Z.retryAt = performance.now() + 4000;
        if (doorway === id && !ui.open && !busy) ui.hint(ui.t('gone'));
      }).finally(() => { clearInterval(timer); D.first(Infinity); if (doorway === id) doorway = null; });
    };
    sound.places = content.places; sound.place(player.zone); world.setNight(0); player.onZone = z => { ui.zone(z, null); sound.room(z); }; player.onStep = (z, r) => sound.step(z, r); player.onPick = e => { if (e) act.open(e); }; player.onHover = (h, aim) => { view.classList.toggle('over', !!h); $('aim').style.background = aim && h ? 'var(--blue)' : ''; if (aim) return; h && player.hover ? ui.tip(h.e, (player.hover[0] + 1) / 2 * innerWidth, (1 - player.hover[1]) / 2 * innerHeight) : ui.tip(null); };
    requestAnimationFrame(loop); await frames(4); if (!world.land?.main) $('start').classList.add('live'); /* the valley keeps its picture from the lake shore until the visitor enters */ ui.loading(1); ui.enterState(true); world.feed.live = true; world.prime(() => entered).catch(console.warn); rest();
    $('enter').addEventListener('click', enter); if (query.has('enter') || back?.on) { enter(); if (back?.on && !ui.open && !/^#item-/.test(location.hash)) { const z = player.zoneAt(back.x, back.z); const go = () => { player.teleport(back.x, back.z, back.yaw, back.pitch); player.update(0); }; if (world.zones[z]?.state === 2 && !world.zones[z].asleep) { go(); snap(); } else await trip(z, go); } }
    if (document.documentElement.classList.contains('through')) { await frames(3); document.documentElement.classList.add('arrived'); setTimeout(() => document.documentElement.classList.remove('through', 'arrived'), 1000); }
  } catch (e) { D.progress.on = () => {}; failed(e, /webgl/i.test(e.message) && content.ui.fail); return; }

  function enter() {
    if (entered) return; entered = true; $('start').classList.add('gone'); setTimeout(() => { if ($('start').classList.contains('gone')) $('start').hidden = true; }, 900); document.body.classList.remove('starting'); $('bar').hidden = false; player.enabled = true; player.yaw = 0; if (S.sound) sound.start(); view.focus({ preventScroll: true }); ui.zone(player.zone); const m = /^#item-([a-z0-9-]+)$/.exec(location.hash); if (m && Object.hasOwn(man.itemIx, m[1])) act.open({ id: m[1] }); else ui.hint(ui.t(phone ? 'touch' : 'desk'), 9000); touch(); }
  addEventListener('hashchange', () => { const m = /^#item-([a-z0-9-]+)$/.exec(location.hash); if (!entered) return; if (m && Object.hasOwn(man.itemIx, m[1])) act.open({ id: m[1] }); else { act.close(); if (m) elsewhere(m[1]); } });
  addEventListener('keydown', e => { if (!entered || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]') || /INPUT|SELECT/.test(e.target.tagName)) return; const k = e.key.toLowerCase(); if (e.key === 'Escape' && (ui.open || busy)) act.close(); else if (busy || e.repeat) return; else if ((e.key === 'Enter' || e.key === ' ') && e.target === view && ui.nearItem && !ui.open) { e.preventDefault(); act.open(ui.nearItem); } else if (k === 'm') ui.openMap(); else if (k === 'c') ui.openList(); else if (k === 'n') act.night(); else if (k === 't') ui.tour == null ? ui.openTours() : act.tour(null); else if (k === 'f' && player.mode === 'walk') { if (document.pointerLockElement) document.exitPointerLock(); else view.requestPointerLock?.()?.catch?.(() => {}); } else if (ui.open && k === '.') act.step(1); });
  document.addEventListener('pointerlockchange', () => { const on = document.pointerLockElement === view; $('aim').hidden = !on; ui.tip(null); }); addEventListener('pagehide', () => speech.stop()); document.addEventListener('visibilitychange', () => { last = performance.now(); touch(); });
}
