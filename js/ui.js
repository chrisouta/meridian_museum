// Panels, floor plan, catalogue, tour, settings. All wording comes from content.json in three languages.
import { size, byline, bits } from './labels.js'; import { speech } from './audio.js';
export const LANG = ['en', 'ja', 'zh-Hans'], LNAME = ['English', '日本語', '中文'];
const $ = id => document.getElementById(id), el = (tag, props = {}, ...kids) => { const n = document.createElement(tag); for (const k in props) { const v = props[k]; if (k === 'on') for (const e in v) n.addEventListener(e, v[e]); else if (k === 'class') n.className = v; else if (k === 'html') n.innerHTML = v; else if (v === true) n.setAttribute(k, ''); else if (v !== false && v != null) n.setAttribute(k, v); } n.append(...kids.flat().filter(k => k != null && k !== false)); return n; };
const ICON = { map: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/>', list: '<rect x="4" y="4" width="7" height="7"/><rect x="13" y="4" width="7" height="7"/><rect x="4" y="13" width="7" height="7"/><rect x="13" y="13" width="7" height="7"/>', tour: '<circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="6" r="2.2"/><path d="M8.2 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.8"/>', evening: '<path d="M19.5 14.2A8 8 0 1 1 9.8 4.5a6.4 6.4 0 0 0 9.7 9.7z"/>', settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>', prev: '<path d="M14 6l-6 6 6 6"/>', next: '<path d="M10 6l6 6-6 6"/>', note: '<circle cx="7.5" cy="17.5" r="2.6"/><circle cx="17" cy="15.5" r="2.6"/><path d="M10.1 17.5V6.2L19.6 4v11.5M10.1 9.6l9.5-2.2"/>', door: '<path d="M5 21V8a7 7 0 0 1 14 0v13M3 21h18M9 21V9.5a3 3 0 0 1 6 0V21"/>', listen: '<path d="M4 10v4h3.5L12 18V6L7.5 10z"/><path d="M15.5 9.2a4 4 0 0 1 0 5.6M18 6.8a7.4 7.4 0 0 1 0 10.4"/>', stop: '<rect x="7" y="7" width="10" height="10"/>', back: '<path d="M10 7l-5 5 5 5M5 12h14"/>' };
const icon = n => { const s = document.createElement('span'); s.className = 'i'; s.style.display = 'contents'; s.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`; return s; };
// catalogue pictures lie in sheets of a room or two, eight to a row
const SHEET = {}, CELLS = {}; const thumb = (e, items, node) => { if (!CELLS.n) { for (const i of items) { const k = SHEET[i.z]; CELLS[i.id] = [k, CELLS['#' + k] = (CELLS['#' + k] ?? -1) + 1]; } CELLS.n = 1; } const [k, i] = CELLS[e.id], rows = Math.ceil((CELLS['#' + k] + 1) / 8); node.style.backgroundImage = `url(${new URL(`../data/th/${k}.webp`, import.meta.url).href})`; node.style.backgroundSize = `800% ${rows * 100}%`; node.style.backgroundPosition = `${(i % 8) / 7 * 100}% ${rows > 1 ? (i / 8 | 0) / (rows - 1) * 100 : 0}%`; return node; };

export class UI {
  constructor(content, lang, act) { this.c = content; this.lang = lang; this.act = act; this.items = content.items; this.ix = Object.fromEntries(this.items.map((e, i) => [e.id, i])); Object.assign(SHEET, content.sheets); this.order = [...content.order].filter(z => content.zones[z]); this.byRoom = new Map(this.order.map(z => [z, []]));
    for (const item of this.items) this.byRoom.get(item.z).push(item);
    this.seq = this.order.flatMap(z => this.byRoom.get(z)); this.filter = { q: '', z: '' };
    $('room').addEventListener('click', () => this.openMap()); $('nearbtn').addEventListener('click', () => this.nearItem && act.open(this.nearItem)); for (const d of document.querySelectorAll('dialog')) { d.addEventListener('click', e => { if (e.target === d) d.close(); }); d.addEventListener('close', () => { if (!d.open && (d.id === 'list' || d.id === 'credits')) d.replaceChildren(); if (document.querySelector('dialog[open]')) return; act.busy(false); $('view').focus({ preventScroll: true }); }); } this.setLang(lang); }
  t(k) { return this.c.ui[k]?.[this.lang] ?? k; }
  langButtons(on) { return LNAME.map((n, i) => el('button', { type: 'button', lang: LANG[i], 'aria-pressed': String(i === this.lang), on: { click: () => (on || this.act.lang)(i) } }, n)); }
  setLang(l) { this.lang = l; document.documentElement.lang = LANG[l]; $('startlang').replaceChildren(...this.langButtons()); $('tag').textContent = this.t('tag'); $('how').textContent = this.t(matchMedia('(pointer: coarse)').matches ? 'touch' : 'desk'); $('neargo').textContent = this.t('details'); this.enterState(this.entered); this.tools(); this.zone(this.z || 'P'); if (this.open) this.panel(this.open); if (this.nearItem) { const n = this.nearItem; this.nearItem = null; this.near(n); } if ($('more').open) this.openMore(); if (this.tour != null) this.tourBar(); }
  enterState(ready) { this.entered = ready; const b = $('enter'); b.textContent = this.t(ready ? 'enter' : 'loading'); b.disabled = !ready; if (ready) $('loadtext').textContent = this.t('ready'); }
  loading(f) { const p = Math.round(f * 100); $('loadbar').firstElementChild.style.width = p + '%'; $('loadbar').setAttribute('aria-valuenow', p); if (!this.entered) $('loadtext').textContent = p + '%'; }
  tools() { const B = (k, fn, label = this.t(k), pressed) => el('button', { type: 'button', 'aria-label': label, title: label, 'aria-pressed': pressed == null ? null : String(pressed), on: { click: fn } }, icon(k), el('span', {}, label)); $('tools').replaceChildren(B('map', () => this.openMap()), B('list', () => this.openList()), B('tour', () => this.tour == null ? this.openTours() : this.act.tour(null), this.t('tour'), this.tour != null), B('evening', () => this.act.night(), this.t(this.night ? 'day' : 'evening'), !!this.night), B('settings', () => this.openMore())); }
  zone(z) { this.z = z; const n = this.c.zones[z]; $('roomname').textContent = n[this.lang]; $('roomsub').replaceChildren(...[0, 1, 2].filter(i => i !== this.lang).flatMap((i, k) => [k ? '  ' : '', el('span', { lang: LANG[i], style: 'display:inline;font:inherit' }, n[i])])); }
  hint(text, ms = 7000) { const h = $('hint'); clearTimeout(this.ht); if (!text) { h.hidden = true; return; } h.textContent = text; h.hidden = false; this.ht = setTimeout(() => h.hidden = true, ms); }
  tip(e, x, y) { const t = $('tip'); if (!e) { t.hidden = true; return; } t.textContent = this.items[this.ix[e.id]].t[this.lang]; t.hidden = false; t.style.left = Math.min(x, innerWidth - t.offsetWidth - 30) + 'px'; t.style.top = Math.min(y, innerHeight - t.offsetHeight - 30) + 'px'; }
  near(e) { if (e === this.nearItem) return; this.nearItem = e; $('near').hidden = !e; if (!e) return; const d = this.items[this.ix[e.id]]; thumb(d, this.items, $('nearimg')); $('neartitle').textContent = d.t[this.lang]; $('nearsub').textContent = byline(d, this.lang); }

  // ---- description of a work
  panel(id) {
    speech.stop(); if (id !== this.open && this.playing) this.playing(); this.open = id; if (id) this.act.saw(id); const P = $('panel'); if (!id) { P.hidden = true; document.body.classList.remove('reading'); return; } document.body.classList.add('reading'); const e = this.items[this.ix[id]], l = this.lang, was = P.hidden; const stop = this.tour;
    const tour = stop == null ? null : this.trail();
    const prompt = tour?.notes?.[id]?.[l];
    const narration = [e.t[l], prompt, e.x[l]].filter(Boolean).map((text, i) =>
      i === 0 ? text + (l ? '。' : '.') : text).join(' ');
    const row = (k, v) => v && el('div', {}, el('dt', {}, this.t(k)), el('dd', {}, v)); const listen = el('button', { type: 'button', on: { click: () => { if (listen.dataset.on) { speech.stop(); say(false); } else if (speech.say(narration, l, () => say(false))) say(true); else this.hint(this.t('voice')); } } }); const say = on => { listen.dataset.on = on ? '1' : ''; listen.replaceChildren(icon(on ? 'stop' : 'listen'), this.t(on ? 'stop' : 'listen')); }; say(false);
    const sd = this.c.sounds?.[id], tone = sd && el('button', { type: 'button', class: 'tone', on: { click: () => { if (this.playing) this.playing(); else { speech.stop(); say(false); ring(true); this.act.hear(id, bad => { ring(false); if (bad) this.hint(this.t('nosound')); }); } } } }); const ring = on => { this.playing = on ? () => this.act.hear(id) : null; tone.dataset.on = on ? '1' : ''; tone.replaceChildren(icon(on ? 'stop' : 'note'), this.t(on ? 'stop' : 'hearit')); }; if (sd) ring(false);
    const src = [...(e.img || []).map(s => el('span', {}, el('a', { href: s.u, target: '_blank', rel: 'noopener' }, s.a || s.f.replace(/\.\w+$/, '')), ` (${s.l}) `)), ...(e.src ? [el('span', {}, el('a', { href: e.src.u, target: '_blank', rel: 'noopener' }, e.src.a), ` (${e.src.l})`)] : [])];
    P.replaceChildren(el('div', { class: 'top' }, el('div', { class: 'langs' }, this.langButtons()), el('button', { type: 'button', class: 'ic', 'aria-label': this.t('back'), title: this.t('back'), on: { click: () => this.act.close() } }, icon('close'))),
      el('div', { class: 'scroll', tabindex: '-1' }, el('h2', {}, e.t[l]), el('p', { class: 'also' }, [0, 1, 2].filter(i => i !== l).map(i => el('span', { lang: LANG[i] }, e.t[i]))), el('p', { class: 'by' }, [e.a[l], e.d?.[l]].filter(Boolean).map(x => el('span', {}, x))),
        prompt ? el('p', { class: 'prompt', lang: LANG[l] }, el('b', {}, tour.name[l]), prompt) : null,
        el('p', { class: 'text', lang: LANG[l] }, e.x[l]), sd ? el('section', { class: 'sound' }, tone, el('p', {}, sd.t[l], el('small', {}, el('a', { href: sd.u, target: '_blank', rel: 'noopener' }, sd.by), ` (${sd.l})`))) : null, this.closer(e), this.links(e), el('dl', {}, row('medium', e.m?.[l]), row('dims', size(e)), row('home', e.l[l]), src.length ? el('div', {}, el('dt', {}, this.t(e.src ? 'model' : 'source')), el('dd', {}, src)) : null), el('p', { class: 'way' }, this.t(this.act.kind(id) === 'flat' ? 'zoom' : 'turn'))),
      el('div', { class: 'foot' }, el('button', { type: 'button', disabled: stop === 0, on: { click: () => this.act.step(-1) } }, icon('prev'), this.t('prev')), speech.ok ? listen : null, el('button', { type: 'button', disabled: stop != null && stop === this.trail().stops.length - 1, on: { click: () => this.act.step(1) } }, this.t('next'), icon('next')))); P.hidden = false; if (was) { P.style.animation = 'none'; void P.offsetWidth; P.style.animation = ''; } this.near(null); }
  // works in other rooms that belong with this one
  links(e) { const l = this.lang; if (!e.rel && !e.far) return null; return el('section', { class: 'links' }, el('h3', {}, this.t('links')), (e.far || []).map(r => { const m = this.c.museums.find(m => m.id === r.m); return m && el('a', { class: 'far', href: `${m.url}?enter#item-${r.id}` }, icon('door'), el('span', {}, el('b', {}, r.n[l]), el('small', {}, r.t[l], ' · ', m.name[l]))); }), (e.rel || []).map(r => { const o = this.items[this.ix[r.id]]; return el('button', { type: 'button', on: { click: () => this.act.open(o) } }, thumb(o, this.items, el('i', { class: 'th' })), el('span', {}, el('b', {}, o.t[l]), el('small', {}, r.t[l]))); })); }
  // details worth walking up to; for the Bayeux Tapestry, its scenes
  closer(e) { const l = this.lang, L = e.id === 'bayeux' ? this.c.bx?.map(b => ({ at: b.at, t: b.t })) : e.look; if (!L) return null; const list = el('ol', { class: 'look' }); const pick = i => { [...list.children].forEach((n, k) => { n.classList.toggle('on', k === i); n.firstChild.setAttribute('aria-pressed', String(k === i)); }); whole.hidden = i < 0; this.act.look(e, i < 0 ? null : L[i]); }; L.forEach((d, i) => list.append(el('li', {}, el('button', { type: 'button', 'aria-pressed': 'false', on: { click: () => pick(list.children[i].classList.contains('on') ? -1 : i) } }, el('i', {}, String(i + 1)), el('span', { lang: LANG[l] }, d.t[l]))))); const whole = el('button', { type: 'button', class: 'plain', hidden: true, on: { click: () => pick(-1) } }, this.t('whole')); return el('section', { class: 'closer' }, el('h3', {}, this.t(e.id === 'bayeux' ? 'scenes' : 'closer')), list, whole); }
  // share of the screen the panel covers, as (x, y)
  covered() { if (!this.open) return { x: 0, y: 0 }; const r = $('panel').getBoundingClientRect(); return r.width > innerWidth * .8 ? { x: 0, y: r.height / innerHeight } : { x: Math.min(.55, r.width / innerWidth), y: 0 }; }

  // ---- dialogs
  head(d, title) { return el('div', { class: 'head' }, el('h2', { tabindex: -1, autofocus: true }, title), el('button', { type: 'button', class: 'ic', 'aria-label': this.t('close'), on: { click: () => d.close() } }, icon('close'))); }
  show(d) { this.act.busy(true); if (!d.open) d.showModal(); }
  // Wide screens: the plan lies on its side, entrance left, names in the rooms. Tall screens: north up, numbered rooms and a list.
  openMap() {
    const d = $('map'), Z = this.act.zones(), l = this.lang, me = this.act.where(), side = innerWidth > innerHeight * 1.1 && innerWidth > 720, plan = this.c.plan, turned = plan.turn ? side : !side; const NS = 'http://www.w3.org/2000/svg', s = (t, a, ...k) => { const n = document.createElementNS(NS, t); for (const q in a) n.setAttribute(q, a[q]); n.append(...k); return n; }; const go = z => { d.close(); this.act.room(z); };
    const rooms = this.order.map((z, no) => {
      let [a, b, c, e] = z === 'P' ? [-31, 24, 31, 44] : Z[z].rect; if (turned) [a, b, c, e] = [-e, a, -b, c]; const cx = (a + c) / 2, cy = (b + e) / 2, w = c - a, h = e - b; const shape = z === 'R' ? s('circle', { cx: 0, cy: 0, r: 11 }) : z === 'W' ? s('ellipse', { cx, cy, rx: w / 2, ry: h / 2 }) : s('rect', { x: a, y: b, width: w, height: h }); const name = this.c.zones[z][l], count = this.count(this.byRoom.get(z).length); const g = s('g', { class: 'rm' + (z === this.z ? ' now' : ''), tabindex: 0, role: 'button', 'aria-label': name }, s('title', {}, name), shape); g.addEventListener('click', () => go(z)); g.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); go(z); } });
      if (!side) { g.append(s('text', { x: cx, y: (z === 'N' || z === 'G' ? cy + 5 : cy) + 1.9, 'font-size': 5.4 }, String(no + 1))); return g; }
      const wOf = t => [...t].reduce((q, ch) => q + (ch.charCodeAt(0) > 0x2e80 ? 1 : .53), 0), fit = L => Math.min(3.6, (w * (z === 'W' ? .86 : 1) - 1.2) / Math.max(...L.map(wOf)), (h - 4) / L.length / 1.2); const splits = [[name]]; { const cjk = /[\u3000-\u9fff]/.test(name), p = bits(name), and = (q, x) => cjk || q.endsWith('-') ? q + x : q + ' ' + x; for (let n = 2; n <= Math.min(3, p.length); n++) { const L = [], avg = name.length / n; let q = ''; for (const x of p) { if (q && L.length < n - 1 && and(q, x).length > avg + (cjk ? 1.6 : 3)) { L.push(q); q = x; } else q = q ? and(q, x) : x; } L.push(q); splits.push(L); } } const lines = splits.reduce((best, L) => fit(L) > fit(best) * 1.2 ? L : best), fs = fit(lines), mid = (z === 'N' || z === 'G' ? cy + 6 : cy) - (lines.length - 1) * fs * .6 - (count ? .2 : -.9); lines.forEach((t, i) => g.append(s('text', { x: cx, y: mid + i * fs * 1.15, 'font-size': fs.toFixed(2) }, t))); if (count) g.append(s('text', { class: 'sub', x: cx, y: mid + (lines.length - 1) * fs * 1.15 + 3, 'font-size': 2.1 }, count)); return g; });
    const x = !turned ? me.x : -Math.min(me.z, 43), y = !turned ? Math.min(me.z, 43) : me.x, line = turned ? plan.line[1] : plan.line[0]; const svg = s('svg', { viewBox: turned ? plan.view[1] : plan.view[0], class: 'plan', role: 'group', 'aria-label': this.t('pick') }, ...rooms, s('path', { class: 'mer', d: line, fill: 'none' }), s('path', { class: 'me', d: 'M0 -2.6L1.7 1.9L0 .9L-1.7 1.9Z', transform: `translate(${x} ${y}) rotate(${-me.yaw * 180 / Math.PI + (turned ? 90 : 0)})` }));
    d.classList.toggle('side', side); d.replaceChildren(this.head(d, this.t('map')), el('div', { class: 'body' }, svg, side ? null : el('ol', { class: 'rooms' }, this.order.map((z, i) => el('li', {}, el('button', { type: 'button', on: { click: () => go(z) } }, el('i', {}, String(i + 1)), el('span', {}, this.c.zones[z][l]))))), this.sisters())); this.show(d); }
  // the other museums of the Meridian: one collection in many houses
  sisters() { const M = this.c.museums; return M && el('nav', { class: 'sisters' }, el('h3', {}, this.t('sisters')), el('ul', {}, M.map(m => el('li', {}, m.here ? el('b', { 'aria-current': 'page' }, m.name[this.lang]) : el('a', { href: m.url, on: { click: ev => { if (ev.ctrlKey || ev.metaKey || ev.shiftKey) return; ev.preventDefault(); $('map').close(); this.act.visit(m.url); } } }, m.name[this.lang])))));  }
  // The catalogue of all museums together, fetched when somebody searches: { m: [folder…], w: [[museum, id, English, 日本語, 中文, maker]…] }
  others() { return this.all ||= fetch(new URL(this.c.museums.find(m => m.id === 'museum').url + 'data/all.json', location.href)).then(r => r.ok ? r.json() : Promise.reject(new Error(r.status))).catch(() => { this.all = null; }); }
  count(n) { return n ? `${n} ${this.t(n === 1 ? 'work' : 'works')}` : ''; }
  openList() {
    const d = $('list'), l = this.lang, body = el('div', { class: 'body' }); const norm = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f’']/g, ''); const text = this.text ||= new Map(this.items.map(e => [e.id, norm([e.t, e.a, e.l, e.d, e.m].flat().filter(Boolean).join(' '))]));
    const age = y => y < -1e5 ? 0 : y < -3000 ? 1 : y < -500 ? 2 : y < 500 ? 3 : y < 1400 ? 4 : y < 1600 ? 5 : y < 1800 ? 6 : y < 1900 ? 7 : 8; const AGE = [['Before people', '人類以前', '人类之前'], ['Before 3000 BCE', '紀元前3000年以前', '公元前3000年以前'], ['3000–500 BCE', '紀元前3000–500年', '公元前3000–前500年'], ['500 BCE–500 CE', '紀元前500年–紀元500年', '公元前500–公元500年'], ['500–1400', '500–1400年', '500–1400年'], ['1400–1600', '1400–1600年', '1400–1600年'], ['1600–1800', '1600–1800年', '1600–1800年'], ['1800–1900', '1800–1900年', '1800–1900年'], ['Since 1900', '1900年以降', '1900年以后']];
    const makeCard = e => el('button', { type: 'button', on: { click: () => { d.close(); this.act.open(e); } } }, thumb(e, this.items, el('i', { class: 'th' })), el('b', {}, e.t[l]), el('small', {}, byline(e, l)), this.act.seen(e.id) ? el('small', { class: 'seen' }, this.t('seen')) : null);
    // Reuse thumbnails and their buttons while typing or switching the grouping.
    const cards = new Map();
    const card = e => {
      if (!cards.has(e)) cards.set(e, makeCard(e));
      return cards.get(e);
    };
    const tally = L => { const s = L.filter(e => this.act.seen(e.id)).length; return el('small', {}, this.count(L.length) + (s ? [', ', '、', '，'][l] + this.t('seen').toLowerCase() + ' ' + s : '')); };
    const group = (h, L) => { const per = Math.max(2, Math.floor((Math.min(innerWidth, 1080) - 40) / 180)); return el('div', { class: 'grid', style: `contain-intrinsic-size: auto ${60 + Math.ceil(L.length / per) * 260}px` }, el('h3', {}, h, tally(L)), L.map(card)); };
    const fill = () => {
      const q = norm(this.filter.q.trim()).split(/\s+/).filter(Boolean);
      const matches = e => q.every(w => text.get(e.id).includes(w));
      const rooms = this.filter.z ? [this.filter.z] : this.order;
      const out = [];
      body.replaceChildren();
      if (this.filter.by) {
        const groups = AGE.map(() => []);
        for (const e of this.items) {
          if ((!this.filter.z || e.z === this.filter.z) && matches(e)) groups[age(e.y)].push(e);
        }
        groups.forEach((items, i) => {
          if (items.length) out.push(group(AGE[i][l], items.sort((a, b) => a.y - b.y)));
        });
      } else {
        for (const z of rooms) {
          const items = this.byRoom.get(z).filter(matches);
          if (items.length) out.push(group(this.c.zones[z][l], items));
        }
      }
      const none = out.length ? null : el('p', {}, this.t('none')), more = el('section', { class: 'others' });
      body.append(...(none ? [none] : out), more);
      body.scrollTop = 0;
      // the same words in the other museums
      const turn = this.asked = (this.asked || 0) + 1;
      if (q.join('').length > (/[\u3000-\u9fff]/.test(q[0] || '') ? 0 : 2)) setTimeout(() => { if (turn === this.asked) this.others().then(all => {
        if (!all || turn !== this.asked) return;
        const M = this.c.museums, me = M.findIndex(m => m.here), hit = all.w.filter(w => M[w[0]] && w[0] !== me && (w.s ||= norm(w.slice(2).join(' '))) && q.every(x => w.s.includes(x)));
        if (!hit.length) return;
        if (none) none.hidden = true;
        more.append(el('h3', {}, this.t('others'), el('small', {}, this.count(hit.length))), el('ul', {}, hit.slice(0, 120).map(w => el('li', {}, el('a', { href: M[w[0]].url + '?enter#item-' + w[1] }, el('b', {}, w[2 + l] || w[2]), el('small', {}, [M[w[0]].name[l], w[5 + l] || w[5]].filter(Boolean).join(' · ')))))));
      }); }, 250);
    };
    const inp = el('input', { type: 'search', placeholder: this.t('search'), 'aria-label': this.t('search'), on: { input: () => { this.filter.q = inp.value; fill(); } } }); inp.value = this.filter.q; const sel = el('select', { 'aria-label': this.t('all'), on: { change: () => { this.filter.z = sel.value; fill(); } } }, el('option', { value: '' }, this.t('all')), this.order.filter(z => this.byRoom.get(z).length).map(z => el('option', { value: z }, this.c.zones[z][l]))); sel.value = this.filter.z; const by = el('select', { 'aria-label': this.t('sort'), on: { change: () => { this.filter.by = by.value; fill(); } } }, el('option', { value: '' }, this.t('byroom')), el('option', { value: '1' }, this.t('bydate'))); by.value = this.filter.by || ''; fill(); d.replaceChildren(this.head(d, this.t('list')), el('div', { class: 'find' }, inp, sel, by), body); this.show(d); }
  openMore() {
    const d = $('more'), S = this.act.settings(); const sel = (opts, v, on) => { const x = el('select', { on: { change: () => on(x.value) } }, opts.map(([a, b]) => el('option', { value: a }, b))); x.value = v; return x; }; const row = (k, c) => el('label', { class: 'row' }, el('span', {}, this.t(k)), c); const rng = el('input', { type: 'range', min: .4, max: 2, step: .1, on: { input: () => this.act.set('look', +rng.value) } }); rng.value = S.look;
    d.replaceChildren(this.head(d, this.t('settings')), el('div', { class: 'body' }, el('div', { class: 'langs', style: 'margin:0 0 8px -12px' }, this.langButtons()), row('quality', sel([['auto', this.t('qauto')], ['low', this.t('qlow')], ['high', this.t('qhigh')]], S.quality, v => this.act.set('quality', v))), row('sound', sel([['1', this.t('on')], ['', this.t('off')]], S.sound ? '1' : '', v => this.act.set('sound', !!v))), row('look', rng), el('p', {}, this.t('desk')), matchMedia('(pointer: fine)').matches && el('p', {}, this.t('keys')), el('p', {}, this.t('touch')), el('button', { type: 'button', class: 'plain', on: { click: () => { d.close(); this.openCredits(); } } }, this.t('credits')))); this.show(d); }
  openCredits() { const d = $('credits'), l = this.lang, C = this.c.credits; const list = f => el('ul', {}, this.items.flatMap(f)); d.replaceChildren(this.head(d, this.t('credits')), el('div', { class: 'body' }, C.notes.map(s => el('section', {}, el('h3', {}, s.h[l]), s.p.map(p => el('p', {}, p[l])))), el('section', {}, el('h3', {}, this.t('model')), list(e => e.src ? [el('li', {}, e.t[l], el('br'), el('small', {}, el('a', { href: e.src.u, target: '_blank', rel: 'noopener' }, e.src.a), ` ${e.src.l}`))] : [])), el('section', {}, el('h3', {}, this.t('source')), list(e => (e.img || []).map(s => el('li', {}, e.t[l], el('br'), el('small', {}, el('a', { href: s.u, target: '_blank', rel: 'noopener' }, s.f), ` ${s.a ? s.a + ', ' : ''}${s.l}`))))), el('section', {}, el('h3', {}, C.toolsTitle[l]), el('ul', {}, C.tools.map(t => el('li', {}, el('a', { href: t.u, target: '_blank', rel: 'noopener' }, t.n), el('br'), el('small', {}, `${t.w} ${t.l}`))))))); this.show(d); }

  // ---- guided tours
  trail() { return this.c.tours[this.which || 0]; }
  openTours() { const d = $('more'), l = this.lang; d.replaceChildren(this.head(d, this.t('tours')), el('div', { class: 'body trails' }, this.c.tours.map((t, i) => el('button', { type: 'button', class: 'trail', on: { click: () => { d.close(); this.act.tour(0, i); } } }, el('span', { class: 'strip' }, [0, 1, 2, 3, 4].map(k => t.stops[Math.floor((k + .3) * t.stops.length / 5)]).map(id => thumb(this.items[this.ix[id]], this.items, el('i', { class: 'th' })))), el('b', {}, t.name[l]), el('small', {}, `${t.about[l]} ${l ? '' : ' '}${t.stops.length}${l ? '' : ' '}${this.t('stops')}`))))); this.show(d); }
  setTour(i, which = this.which || 0) {
    if ((this.which || 0) === which && (this.tour === i || (this.tour == null && i == null))) return;
    this.which = which;
    this.tour = i;
    this.tourBar();
  }
  tourBar() { const b = $('tourbar'), n = this.trail().stops.length, i = this.tour; document.body.classList.toggle('touring', i != null); b.hidden = i == null; this.tools(); if (i == null) return; const B = (k, fn, off) => el('button', { type: 'button', disabled: !!off, on: { click: fn } }, this.t(k)); b.replaceChildren(el('span', {}, `${i + 1} / ${n}`), B('prev', () => this.act.tour(i - 1), i === 0), ...(i === n - 1 ? [] : [B('next', () => this.act.tour(i + 1))]), B('end', () => this.act.tour(null))); }
}
