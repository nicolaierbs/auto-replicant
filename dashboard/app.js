import { createApi, lockedOut } from './api.js';
import { createDemo } from './demo.js';
import { layout, systems, brief } from './star-chart.js';
import { Space, unpack, typeOf } from './space.js';
import { devices, groups, isIn, STATES, WAY, WORN } from './fleet-view.js';
import { READINGS, reads, goalText, drift, verdict, plot, nearest } from './world-view.js';
import { isPrinting, RES, RES_NAME, LEVEL, items, inventory, everywhere, total, stations, stationOf, starOf, rates, shortfall, eta, distribute, commands, fleet, typeName, printRuns, reserveText, stopwatch } from './model.js';

const $ = id => document.getElementById(id);
const KEY = 'control-room.key', PIN = 'control-room.goal', TAB = 'control-room.tab', LOOK = 'control-room.layers', DEPTH = 'control-room.space';
const store = { get: (s, k) => { try { return s.getItem(k); } catch { return null; } }, set: (s, k, v) => { try { v === null ? s.removeItem(k) : s.setItem(k, v); } catch { /* blocked */ } } };

// Everything from the API is text: html`` escapes every value, only nested html`` stays markup.
class Raw { constructor(s) { this.s = s; } }
const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const part = v => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(part).join('') : v === null || v === undefined || v === false ? '' : esc(v);
const html = (s, ...v) => new Raw(s.reduce((a, x, i) => a + part(v[i - 1]) + x));

const SIMPLE = new Set(['deploy', 'stow', 'recall', 'deactivate', 'scan', 'search', 'activate', 'launch', 'withdraw', 'compact', 'unfurl', 'clear_queue', 'clear_directive', 'decommission']); // Commands without further details
const RISKY = new Set(['decommission', 'deactivate', 'withdraw', 'clear_directive', 'compact']);
// The server describes tutorial steps as API calls; this says where the matching button is.
const HINT = { scan_system: 'Press “Scan system” at the top.', check_vessel: 'This happens by itself while the page loads.', travel_to_belt: 'Select the asteroid belt on the system map, check the travel time, then depart.', deploy_mining_drone: 'Tick a Mining Drone in the fleet and deploy it.', start_mining: 'Tick the deployed drone, pick a resource and start mining.', check_location_inventory: 'After about a minute of mining, select the belt on the system map.', print_mining_drone: 'Set the Mining Drone as your goal in the printer section and print it once everything is there.' };
const words = s => String(s || '').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
const nf = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 });
const num = n => nf.format(n);
const span = s => { s = Math.max(0, Math.round(s)); return s < 90 ? s + ' s' : s < 5400 ? Math.round(s / 60) + ' min' : s < 172800 ? num(s / 3600) + ' h' : Math.round(s / 86400) + ' days'; };
const clock = t => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const enc = encodeURIComponent;

let local = false; // with the service from control.js running, all data comes from its store
let api = null, stop = null, S = null, armed = null, timers = [];
const fresh = () => ({ me: null, code: null, rep: null, host: null, sys: null, sysState: 'loading', view: null, viewSys: null, loc: null, place: null, devs: [], inv: {}, hist: [], bps: [], tut: null, msgs: [], log: [], stars: null, sel: new Set(), fold: new Map(), link: 'connecting', pin: store.get(localStorage, PIN), route: null, mineRes: 'structural', unread: 0, seenLoc: null, plan: null, ask: null, reply: null, boards: null, boardsAt: 0, boardsErr: '', asking: false });

// --- Loading -------------------------------------------------------------
async function pages(path, key, max = 6) {
  let out = [], cur = null;
  for (let i = 0; i < max; i++) {
    const r = await api.get(path + (cur !== null ? '&cursor=' + enc(cur) : ''));
    out = out.concat(r[key] || []);
    if (r.next_cursor === null || r.next_cursor === undefined || r.next_cursor === '' || !(r[key] || []).length) break;
    cur = r.next_cursor;
  }
  return out;
}
const mapSystem = () => S.view ? S.viewSys : S.sys; // the system on the map: a clicked foothold, otherwise the one of the vessel
const LOAD = {
  async me() { S.me = await api.get('/accounts/me'); S.unread = S.me.unread_message_count || 0; if (!S.code) S.code = (S.me.replicants[0] || {}).replicant_code; },
  async rep() {
    S.rep = await api.get('/replicants/' + enc(S.code));
    const loc = S.rep.location;
    if (loc && loc !== S.seenLoc) { const first = !S.seenLoc || starOf(S.seenLoc) !== starOf(loc); S.seenLoc = loc; if (S.view === starOf(loc)) S.view = S.viewSys = null; if (!S.view) S.loc = loc; if (first) { S.sys = null; await LOAD.sys(); } await LOAD.place(); }
  },
  async sys() {
    const star = starOf(S.rep && S.rep.location) || (S.me.replicants.find(r => r.replicant_code === S.code) || {}).current_star;
    if (!star) { S.sysState = 'underway'; return; }
    try { const r = await api.get('/locations/' + enc(star)); S.sys = r.star && r.system_scanned !== false ? r : null; S.sysState = S.sys ? 'ready' : 'new'; }
    catch (e) { if (e.status !== 404 && e.status !== 403 && e.status !== 400) throw e; S.sys = null; S.sysState = 'new'; }
    await LOAD.view();
  },
  async view() {
    const v = S.view; if (!v) return; const r = await api.get('/locations/' + enc(v)); if (S.view === v) S.viewSys = r.star && r.system_scanned !== false ? r : null;
  },
  async place() {
    const l = S.loc; S.place = null; if (!l || l === starOf(l)) return;
    try {
      const [r, i] = await Promise.all([api.get('/locations/' + enc(l)), api.get('/locations/' + enc(l) + '/inventory').catch(() => null)]);
      if (S.loc === l) S.place = r;
      if (i) S.inv = { ...S.inv, ...inventory(i) };
    } catch (e) { if (e.status === 429 || e.status === 401) throw e; }
  },
  async devs() {
    const l = await pages('/devices?limit=200&replicant_code=' + enc(S.code), 'devices'), h = S.rep && S.rep.hosted_device_code;
    S.host = l.find(d => d.device_code === h) || (h && S.me.replicants.length > 1 ? await api.get('/devices/' + enc(h)).catch(() => null) : null); // a clone can live in a device of another replicant
    S.devs = !l.length && S.host && S.host.replicant_code !== S.code ? [] : fleet(l, S.rep); for (const c of S.sel) if (!S.devs.some(d => d.device_code === c)) S.sel.delete(c);
  },
  async inv() { S.inv = inventory({ locations: await pages('/inventory?limit=50', 'locations') }); S.hist.push({ t: Date.now(), inv: S.inv }); while (S.hist.length > 2 && Date.now() - S.hist[0].t > 600000) S.hist.shift(); },
  async bps() { S.bps = (await api.get('/blueprints')).blueprints || []; },
  async tut() {
    const r = await api.get('/tutorials'), cur = (r.tutorials || []).filter(t => !t.completed && t.available !== false).sort((a, b) => a.order - b.order)[0];
    S.tut = { graduated: r.graduated, count: (r.tutorials || []).length, done: (r.tutorials || []).filter(t => t.completed).length, now: cur ? await api.get('/tutorials/' + enc(cur.slug)) : null };
  },
  async msgs() { const r = await api.get('/messages?limit=15&latest=true'); S.msgs = r.messages || []; S.unread = r.unread_message_count ?? S.unread; },
  async log() { S.log = (await api.get('/events?limit=30')).events || []; },
  async plan() { if (api.local) S.plan = await api.plan(); }, // only the service knows the print list, schedule and recommendations
  async stars() { S.stars = (await api.get('/replicants/' + enc(S.code) + '/stars?per_page=50')).stars || []; }
};
async function load(...keys) {
  const me = S;
  const r = await Promise.allSettled(keys.map(k => LOAD[k]()));
  if (me !== S) return;
  const bad = r.find(x => x.status === 'rejected');
  if (bad) fail(bad.reason);
  draw();
}
// Bundle events: reload each kind at most every few seconds, so the limit of 120 reads is enough.
const due = new Set(), last = {};
let pending = null;
function want(...keys) { keys.forEach(k => due.add(k)); if (!pending) pending = setTimeout(flush, 900); }
function flush() {
  pending = null; if (!S || document.hidden) return;
  const now = Date.now(), go = [...due].filter(k => now - (last[k] || 0) > (k === 'rep' ? 1500 : 5000));
  go.forEach(k => { due.delete(k); last[k] = now; });
  if (go.length) load(...go);
  if (due.size) pending = setTimeout(flush, 2500);
}
const BY_EVENT = { mining: ['inv', 'devs'], salvage: ['inv', 'devs'], travel: ['rep', 'devs'], print: ['rep', 'devs', 'inv'], blueprint: ['bps'], message: ['msgs'], experience: ['me', 'tut'], scan: ['sys', 'place', 'devs'], search: ['place', 'devs'], transport: ['inv', 'devs'], teleport: ['me', 'rep'], story: ['me', 'rep', 'devs'] };
function onEvent(e) {
  if (e.event === 'state.stream') { S.link = e.payload.state; if (S.me) drawHead(); return; }
  if (S.log.some(x => x.id === e.id)) return;
  S.log.unshift(e); S.log.length = Math.min(S.log.length, 60); if (tabNow() === 'log') drawLog();
  want('plan', ...(BY_EVENT[(e.category || e.event || '').split('.')[0]] || ['devs']));
}

// --- Acting --------------------------------------------------------------
function say(text, bad) { const n = $('note'); n.innerHTML = text ? html`<p class="${bad ? 'bad' : ''}"><span>${text}</span><button data-a="quiet">Close</button></p>`.s : ''; clearTimeout(say.t); if (text && !bad) say.t = setTimeout(() => say(''), 5000); }
function fail(e) { if (e.locked) { unlock(); return; } if (e.status === 401) { leave('The API key was not accepted.'); return; } say(e.message === 'Failed to fetch' ? 'The game server cannot be reached right now.' : e.message, true); }
async function act(fn, ok, ...then) { try { const r = await fn(); if (ok) say(typeof ok === 'function' ? ok(r) : ok); await load(...then); return r; } catch (e) { fail(e); } }
async function many(list, fn, label) {
  let ok = 0; const bad = [];
  for (const x of list) try { await fn(x); ok++; } catch (e) { bad.push(e.message); if (e.status === 429 || e.status === 401) { if (e.status === 401) return fail(e); break; } }
  say(bad.length ? ok + ' of ' + list.length + ' done. ' + [...new Set(bad)].join('; ') : label + ': ' + ok + (ok === 1 ? ' device' : ' devices'), bad.length > 0);
  await load('devs', 'inv', 'rep', 'plan');
}
const cmd = (d, body) => api.post('/devices/' + enc(d.device_code), body);
const chosen = () => S.devs.filter(d => S.sel.has(d.device_code));
const here = () => S.rep && S.rep.location;

const ACT = {
  quiet: () => say(''),
  boards: () => { if (!S.asking) { askBoards(); draw(); } },
  unask: () => { S.ask = S.reply = null; drawAnswer(); },
  layer: v => { off.has(v) ? off.delete(v) : off.add(v); store.set(localStorage, LOOK, [...off].join(',')); draw(); },
  mode: v => { deep.on = v === '3d'; deep.save(); point(null); drawChart(); },
  stars: () => { deep.all = !deep.all; deep.save(); allStars(); drawChart(); },
  zoom: v => deep.shown ? { '+': () => space.zoom(1 / 1.5), '-': () => space.zoom(1.5), '0': () => space.reset(), all: () => space.whole() }[v]() : zoomTo(v === '0' ? 1 : zoom * (v === '+' ? 1.4 : 1 / 1.4)),
  fly: v => { if (space) { space.focus(v); point(v); } },
  only: v => { look.only = look.only === v ? null : v; draw(); },
  by: v => { look.by = v; draw(); },
  state: v => { look.state = look.state === v ? null : v; draw(); },
  unfold: v => { const l = v.split(','), all = l.every(k => isOpen(k, false)); for (const k of l) S.fold.set(k, !all); draw(); },
  chart: v => { location.hash = '/map'; ACT.view(v); },
  leave: () => leave(),
  view: v => {
    const own = v === starOf(here()) || !v; S.view = own ? null : v; S.viewSys = null; S.route = null; S.shown = null; S.loc = own ? here() : null; draw(); centre(v || starOf(here()));
    LOAD.view().then(() => { if (S.view === v && S.viewSys && !S.loc) S.loc = (stations(S.viewSys).find(s => s.belt) || stations(S.viewSys)[0] || {}).code || null; draw(); return LOAD.place(); }).then(draw, fail);
  },
  loc: v => { S.loc = v; S.route = null; draw(); LOAD.place().then(draw, fail); },
  scan: () => act(async () => { const r = await api.post('/replicants/' + enc(S.code) + '/scan'); if (r && r.star && r.planets) { S.sys = r; S.sysState = 'ready'; } return r; }, 'System scanned', 'tut', 'me'),
  route: async v => { const r = await act(() => api.post('/replicants/' + enc(S.code) + '/travel', { destination: v, dry_run: true })); if (r) { S.route = { at: Date.now(), to: v, s: r.total_time_seconds, ly: r.total_distance_ly, legs: (r.route || []).length }; draw(); } },
  go: v => {
    if (!S.route || S.route.to !== v || Date.now() - S.route.at < 1200) return; // The departure button appears where “Check route” was: a double click must not launch
    S.route = null; return act(() => api.post('/replicants/' + enc(S.code) + '/travel', { destination: v }), 'Travelling to ' + v, 'rep', 'devs'); },
  noroute: () => { S.route = null; draw(); },
  back: () => act(() => api.del('/replicants/' + enc(S.code) + '/travel'), 'Travel cancelled', 'rep', 'devs'),
  all: v => { const ids = v.split(','); const on = ids.every(i => S.sel.has(i)); ids.forEach(i => on ? S.sel.delete(i) : S.sel.add(i)); draw(); },
  none: () => { S.sel.clear(); draw(); },
  cmd: v => many(chosen().filter(d => commands(d).includes(v)), d => cmd(d, { command: v }), words(v)),
  mine: v => many(chosen().filter(d => commands(d).some(c => c === 'start_mining' || c === 'retarget')), d => cmd(d, { command: d.mining && commands(d).includes('retarget') ? 'retarget' : 'start_mining', resource_type: v }), 'Mining ' + RES_NAME[v]),
  send: v => many(chosen().filter(d => commands(d).includes('travel')), d => cmd(d, { command: 'travel', destination: v }), 'Travelling to ' + v),
  give: v => { const w = chosen().filter(d => !isHost(d)); return w.length ? many(w, d => cmd(d, { command: 'change_owner', target: v }), 'Handed over') : say('A device with a replicant in it stays with that replicant.', true); },
  print: v => act(() => api.post('/replicants/' + enc(S.code) + '/print', { device_type: v }), typeName(v) + ' queued', 'rep', 'inv'),
  clearq: () => act(() => api.post('/replicants/' + enc(S.code) + '/print', { command: 'clear_queue' }), 'Print queue cleared', 'rep'),
  cancel: () => act(() => api.post('/replicants/' + enc(S.code) + '/print', { command: 'cancel' }), 'Print cancelled', 'rep', 'inv'),
  pin: v => { S.pin = S.pin === v ? null : v; if (api.local) api.goal(S.pin).catch(fail); else store.set(localStorage, PIN, S.pin); draw(); },
  spread: () => { const p = planFor(); if (p.moves.length) many(p.moves, m => cmd(m.d, { command: m.d.mining && commands(m.d).includes('retarget') ? 'retarget' : 'start_mining', resource_type: m.to }), 'Retargeted'); },
  read: () => act(() => api.post('/messages/read', { mark_all: true }), 'All messages read', 'msgs'),
  near: () => load('stars'),
  ask: v => ask(v),
  yes: () => { const q = S.ask; S.ask = null; if (q) ask(q.text, true); },
  no: () => { S.ask = S.reply = null; drawAnswer(); }
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b || !S) return;
  const a = b.dataset.a, v = b.dataset.v;
  if (b.dataset.sure) { const k = a + v; if (armed !== k) { armed = k; const t = b.textContent; b.textContent = 'Sure? ' + t.trim(); setTimeout(() => { if (armed === k) { armed = null; if (b.isConnected) b.textContent = t; } }, 4000); return; } armed = null; }
  if (a === 'mine') return ACT.mine($('mineres').value);
  if (a === 'send') return ACT.send($('sendto').value.trim());
  if (a === 'give') return ACT.give(others().length > 1 ? $('giveto').value : v);
  ACT[a](v);
});
document.addEventListener('keydown', e => { // the stars on the chart are drawn, not real buttons
  const b = (e.key === 'Enter' || e.key === ' ') && e.target.closest && e.target.closest('g[data-a]'); if (b) { e.preventDefault(); b.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
});
// Whoever points at a foothold in the list sees it on the chart, and the other way round
document.addEventListener('pointerover', e => { const x = e.target.closest && e.target.closest('[data-star]'), n = x ? x.dataset.star : null; if (S && n !== (S.hot || null)) point(n); });
document.addEventListener('focusin', e => { const x = e.target.closest('[data-star]'); if (S && x && e.target.matches(':focus-visible')) point(x.dataset.star); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && S && S.hot) point(null); });
document.addEventListener('toggle', e => { const d = e.target.dataset || {}; if (!S || !d.fold || e.target.open === isOpen(d.fold, d.def === '1')) return; S.fold.set(d.fold, e.target.open); draw(); }, true);
document.addEventListener('change', e => {
  if (!S) return;
  if (e.target.dataset.dev) { e.target.checked ? S.sel.add(e.target.dataset.dev) : S.sel.delete(e.target.dataset.dev); draw(); }
  if (e.target.id === 'mineres') S.mineRes = e.target.value;
  if (e.target.id === 'who') { const m = S.me; S.log = []; Object.assign(S, fresh(), { me: m, code: e.target.value, link: S.link }); start(); }
});

// The two search fields: a list under the chart's one, a filter for the fleet
document.addEventListener('input', e => { if (!S) return; if (e.target.id === 'findstar') { look.star = e.target.value.trim(); drawHolds(); drawChart(); } if (e.target.id === 'findfleet') { look.find = e.target.value.trim(); drawFleet(); } });
$('findstar').addEventListener('keydown', e => { if (e.key !== 'Enter' || !S) return; e.preventDefault(); const [x] = listed(); if (x) ACT[x.far ? 'fly' : 'view'](x.star); });

// --- Planning ------------------------------------------------------------
const isHost = d => !!d.hosting_replicant || isShip(d);
const others = () => ((S.me && S.me.replicants) || []).filter(r => r.replicant_code !== S.code);
const home_ = () => S.host && S.host.device_type !== 'heaven_vessel' ? typeName(S.host.device_type) : 'vessel';
const isShip = d => d.device_code === (S.rep && S.rep.hosted_device_code);
const minersAt = loc => S.devs.filter(d => !isShip(d) && d.location === loc && !d.travel && commands(d).some(c => c === 'start_mining' || c === 'retarget'));
function planFor() {
  const bp = S.bps.find(b => b.device_type === S.pin), loc = here();
  if (!bp || !loc) return { bp, moves: [] };
  const missing = shortfall(bp.resources, S.inv[loc]), rate = rates(S.hist, loc), miners = minersAt(loc);
  const belt = beltAt(loc);
  return { bp, loc, missing, rate, miners, wait: eta(missing, rate), moves: belt ? distribute(miners, missing, belt) : [] };
}
const beltAt = loc => { const s = stations(S.sys).find(x => x.code === loc && x.belt); return s && s.belt.resources; };

// --- Drawing -------------------------------------------------------------
const cache = {};
function put(id, h) {
  const el = $(id); if (cache[id] === h.s) return;
  const f = document.activeElement, inside = f && el.contains(f);
  if (inside && f.matches('select,input:not([type=checkbox])')) return; // do not interrupt typing
  const mark = inside && (f.id ? '#' + CSS.escape(f.id) : f.dataset.a ? '[data-a="' + CSS.escape(f.dataset.a) + '"][data-v="' + CSS.escape(f.dataset.v || '') + '"]' : f.dataset.dev ? '[data-dev="' + CSS.escape(f.dataset.dev) + '"]' : f.matches('summary') && f.parentNode.dataset.fold ? '[data-fold="' + CSS.escape(f.parentNode.dataset.fold) + '"]>summary' : null);
  const sc = [...el.querySelectorAll('.track,.scrolly')].map(x => [x.scrollLeft, x.scrollTop]);
  el.innerHTML = cache[id] = h.s;
  el.querySelectorAll('.track,.scrolly').forEach((x, i) => { if (sc[i]) [x.scrollLeft, x.scrollTop] = sc[i]; });
  if (mark) { const n = el.querySelector(mark); if (n) n.focus({ preventScroll: true }); }
}
const btn = (a, v, t, o = {}) => html`<button data-a="${a}" data-v="${v ?? ''}" class="${o.c || ''}" ${o.off ? html`disabled` : ''} ${o.sure ? html`data-sure="1"` : ''}>${t}</button>`;
const prog = (a, b) => a && b ? html`<div class="bar"><i data-t0="${Date.parse(a)}" data-t1="${Date.parse(b)}" style="width:0"></i></div>` : '';
// Long lists stay folded until opened, and the page remembers which ones are open when it is drawn again. What is folded is not drawn at all.
const isOpen = (key, open) => S.fold.has(key) ? S.fold.get(key) : open;
const fold = (key, title, body, open = false) => html`<details data-fold="${key}" data-def="${open ? 1 : 0}" ${isOpen(key, open) ? html`open` : ''}><summary>${title}</summary>${isOpen(key, open) ? body() : ''}</details>`;
const counted = (n, one, more = one + 's') => num(n) + ' ' + (n === 1 ? one : more);
const left = t => t ? html`<span data-left="${Date.parse(t)}"></span>` : '';

const FACE = [[/lava|molten/i, '#d8432b', '#7c1f16'], [/ocean|water/i, '#2f86d6', '#16508f'], [/gas/i, '#e2a765', '#a9682f'], [/ice/i, '#69c3cf', '#2c7f92'], [/frozen/i, '#cfe3ee', '#8aa9bd'], [/garden|earth/i, '#4d9a58', '#275e35'], [/terr/i, '#c98f5e', '#85532f'], [/desert|arid/i, '#dbb06a', '#a2763a'], [/belt/i, '#a59b8f', '#6b6258'], [/./, '#a79d95', '#6d645d']];
const SUN = { red: '#e8502e', orange: '#ff9330', yellow: '#ffcf33', white: '#f1f3f8', blue: '#73a8ff' };
function glyph(s) {
  if (s.kind === 'star') return html`<svg viewBox="0 0 90 90"><circle cx="45" cy="45" r="42" fill="${SUN[String(s.color || '').toLowerCase()] || '#ffb52e'}" stroke="var(--ink)" stroke-width="5"/><path d="M20 32a29 29 0 0 1 18-14" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".7"/></svg>`;
  if (s.kind !== 'planet') return html`<svg viewBox="0 0 90 90"><rect x="14" y="25" width="62" height="40" rx="20" fill="var(--bg)" stroke="var(--ink)" stroke-width="5"/>${[[29, 40, 5], [42, 50, 6], [54, 38, 5], [62, 51, 4], [32, 53, 3], [45, 36, 3]].map(([x, y, r]) => html`<circle cx="${x}" cy="${y}" r="${r}" fill="${s.kind === 'belt' ? '#8c8176' : '#7fb6cf'}"/>`)}</svg>`;
  const [, a, b] = FACE.find(f => f[0].test(s.type)), r = /gas/i.test(s.type) ? 33 : /giant/i.test(s.type) ? 28 : 20;
  return html`<svg viewBox="0 0 90 90"><circle cx="45" cy="45" r="${r}" fill="${a}"/><path d="M45 ${45 - r}a${r} ${r} 0 0 1 0 ${2 * r}a${r * 1.5} ${r * 1.5} 0 0 0 0 ${-2 * r}" fill="${b}"/><circle cx="45" cy="45" r="${r}" fill="none" stroke="var(--ink)" stroke-width="5"/></svg>`;
}
// --- Tabs: each shows one thing, the address names the one that is open, and the browser remembers it. What belongs to the plan is only there with the service.
const TABS = [['map', 'Star map', () => [drawHolds, drawLine, drawPlace, drawStars, drawChart]], ['fleet', 'Fleet', () => [drawFleet]], ['plan', 'Orders', () => [drawNext, drawRecs, drawJobs, drawAuto], true], ['defense', 'Defense', () => [drawShield, drawThreats, drawPushers, drawFended], true], ['terraforming', 'Terraforming', () => [drawPlanet, drawSteps, drawGauges, drawCrew, drawLifts, drawEarlier], true], ['print', 'Printing', () => [drawQueue, drawMake]], ['stock', 'Resources', () => [drawTiles, drawStock, drawSites]], ['log', 'Log', () => [drawTalk, drawLog, drawMail, drawGoal]], ['leaderboards', 'Leaderboards', () => [drawRuns, drawJobbers, drawBuilders], true]];
const tabs = () => TABS.filter(([, , , plan]) => !plan || S.plan), tabNow = () => { const l = tabs(), k = [location.hash.slice(2), store.get(localStorage, TAB)].find(k => l.some(x => x[0] === k)); return k || 'map'; };
// Counts that are worth a look, next to the name of the tab
const tabCount = { defense: () => dangers().length, terraforming: () => { const w = worldNow(); return w && !w.done && w.readings.length ? w.readings.length - w.right : 0; }, plan: () => S.plan.recommendations.length, log: () => S.unread };
function drawTabs() {
  const now = tabNow(), stopped = S.plan && (!S.plan.on || S.plan.waiting); put('tabs', html`${tabs().map(([k, t]) => { const n = tabCount[k] ? tabCount[k]() : 0; return html`<a href="#/${k}" ${k === now ? html`aria-current="page"` : ''}>${t}${k === 'plan' && stopped ? html` <b class="n stop">${S.plan.on ? 'waits' : 'paused'}</b>` : n ? html` <b class="n">${n}</b>` : ''}</a>`; })}`);
  for (const el of document.querySelectorAll('.tab')) el.hidden = el.dataset.tab !== now;
}
addEventListener('hashchange', () => { if (!S || !S.me) return; const k = location.hash.slice(2); if (TABS.some(x => x[0] === k)) store.set(localStorage, TAB, k); S.boardsErr = ''; point(null); scrollTo(0, 0); draw(); });
function drawHead() {
  const m = S.me, r = S.rep || {}, reps = m.replicants || [];
  put('who_', html`${reps.length > 1 ? html`<select id="who" aria-label="Replicant">${reps.map(x => html`<option value="${x.replicant_code}" ${x.replicant_code === S.code ? html`selected` : ''}>${x.name}</option>`)}</select>` : html`<span class="stat"><b>${r.name || m.name}</b></span>`}
    <span class="stat">${r.travel ? html`to <b>${r.travel.destination}</b>, ${left(r.travel.arrives_at)}` : html`at <b>${r.location || 'unknown'}</b>`}${S.host && S.host.device_type !== 'heaven_vessel' ? ', in a ' + home_() : ''}</span>
    <span class="stat"><b>${num(m.experience_points_total || 0)}</b> XP</span>
    <span class="stat"><i class="dot ${S.link === 'live' ? '' : 'off'}"></i>${api.demo ? 'Practice mode' : S.link === 'live' ? 'Live' : S.link}</span>${api.local ? '' : btn('leave', '', api.demo ? 'Exit' : 'Sign out')}`); tick();
}
// What the plan knows about each system, once per plan
let known = { plan: null, map: new Map() }; const about = () => { if (known.plan !== S.plan) known = { plan: S.plan, map: systems(S.plan) }; return known.map; };
const until = t => { const h = (t - Date.now()) / 3600000; return h < 1 / 60 ? 'any moment' : 'in ' + (h >= 9.5 && h < 48 ? Math.round(h) + ' h' : span(h * 3600)); };
// A foothold on the chart and in the list: the number is its Mining Drones, the yellow part the share of them that is mining
const disc = (h, x, y, r) => { const { count = 0, atWork = 0 } = h.miner || {}, c = Math.PI * r; return html`<circle class="disc ${h.planned ? 'plan' : ''}" cx="${x}" cy="${y}" r="${r}"/>${atWork ? html`<circle class="share" cx="${x}" cy="${y}" r="${r / 2}" stroke-width="${r}" stroke-dasharray="${Math.round(Math.min(1, atWork / count) * c * 10) / 10} ${Math.round(c * 10) / 10}" transform="rotate(-90 ${x} ${y})"/>` : ''}<circle class="rim ${h.planned ? 'plan' : ''}" cx="${x}" cy="${y}" r="${r}"/><text class="nr ${h.planned ? 'plan' : ''}" x="${x}" y="${y + r * .4}" text-anchor="middle">${count}</text>`; };
const badge = (x, px, py) => x && (x.asteroids.length || x.requests.length) ? html`<g class="${x.asteroids.length ? 'hit' : 'ask'}"><circle cx="${px}" cy="${py}" r="6"/><text x="${px}" y="${py + 3.8}" text-anchor="middle">${x.asteroids.length ? '!' : '?'}</text></g>` : '';
// All there is to say about a system, for the box on the chart and the line above the system map
function facts(star) {
  const c = (((S.plan || {}).chart || {}).stars || []).find(q => q.star === star), far = !c && fromCatalogue(star); if (far) return far; return factsOf(star, c || {});
}
// A star that only the catalogue knows
function fromCatalogue(star) {
  const a = deep.file, i = a ? a.names.indexOf(star) : -1; if (i < 0) return null; const base = (((S.plan || {}).chart || {}).stars || []).find(q => q.kind === 'base'), ly = base && Math.hypot(...base.position.map((v, k) => v - a.positions[i * 3 + k])), n = a.info[i * 3 + 1];
  return { what: 'only in the catalogue' + (base ? ', ' + num(ly) + ' light years from ' + base.star : ''), lines: [[typeOf(a.info[i * 3]) ? 'Star ' + typeOf(a.info[i * 3]) : '', n ? 'about ' + counted(n, 'planet') : ''].filter(Boolean).join(', '), a.info[i * 3 + 2] ? 'A System Hub runs there' : ''].filter(Boolean) };
}
function factsOf(star, c) {
  const x = about().get(star) || {}, h = x.hold, base = (S.plan || {}).place, m = h && h.miner;
  const what = [h ? h.planned ? 'being set up' : h.base ? 'home base' : 'foothold' : c.explored ? 'no foothold' : 'not explored yet', c.ly ? num(c.ly) + ' light years from ' + starOf(base) : ''].filter(Boolean).join(', ');
  return { what, lines: [
    ...(x.asteroids || []).map(k => html`<b>${k.object} hits ${k.target} ${until(k.until)}.</b> ${k.text.replace(/^./, q => q.toUpperCase())}`), ...(x.requests || []).map(q => html`<b>“${q.title}” at ${q.place}:</b> ${q.text}`), h && h.planned ? 'Setting it up: ' + h.planned : '',
    h && h.who.length ? h.who.join(', ') + (h.who.length > 1 ? ' are here' : ' is here') : '', m ? counted(m.count, 'Mining Drone') + [m.count ? ', ' + (m.atWork === m.count ? 'all' : m.atWork || 'none') + ' mining' : '', m.incoming ? ', ' + m.incoming + ' to come' : ''].join('') : '', h && h.devices.length ? h.devices.join(', ') : '', h && h.more.length ? h.more.join(', ') : '', h && h.arriving ? h.arriving + ' to come' : '',
    h && !h.planned ? [x.sites ? counted(x.sites, 'open site') : 'No open site', x.searching ? x.searching + ' searching' : '', h.quiet ? 'small crew' : ''].filter(Boolean).join(', ') : '', h && h.network.length ? h.network.join(', ') : '', h && !h.contact ? 'Out of control range' : '', ...(x.observatories || []).map(u => 'Galactic Observatory' + (x.observatories.length > 1 ? ' ' + u.code : '') + ': ' + u.text),
    [c.type ? 'Star ' + c.type : '', c.planets === undefined ? '' : counted(c.planets, 'planet'), c.belt ? 'belt' : c.belt === false ? 'no belt' : '', c.life ? 'life detected' : ''].filter(Boolean).join(', ')].filter(q => q && q !== '') };
}
const plain = l => l.map(q => q instanceof Raw ? q.s.replace(/<[^>]+>/g, '') : q).join('. ');
// The systems in numbers, at the very top
function drawSum() {
  const p = S.plan || {}, l = [...about().values()], holds = l.filter(x => x.hold && !x.hold.planned), add = f => l.reduce((n, x) => n + f(x), 0), drones = add(x => x.hold && x.hold.miner ? x.hold.miner.count : 0), n = add(x => x.requests.length), k = (p.diverts || []).length, stat = (v, t) => html`<span><b>${v}</b> ${t}</span>`;
  put('sum', holds.length ? html`${stat(holds.length, holds.length === 1 ? 'foothold' : 'footholds')}${stat(add(x => x.hold && x.hold.miner ? x.hold.miner.atWork : 0) + ' of ' + drones, 'Mining Drones at work')}${stat(add(x => x.sites), 'open sites')}${stat(add(x => x.searching), 'searches')}${k ? stat(k, k === 1 ? 'asteroid to divert' : 'asteroids to divert') : ''}${n ? stat(n, n === 1 ? 'request for help' : 'requests for help') : ''}` : html``);
}
// What the chart and the list next to it show. off: layers that are switched off, kept in the browser
const off = new Set((store.get(localStorage, LOOK) || '').split(',').filter(Boolean)), look = { star: '', only: null, by: 'system', find: '', state: null };
const LAYERS = [['links', 'Relay links'], ['traffic', 'Flights'], ['looks', 'Observatories'], ['unseen', 'Other stars'], ['notes', 'Details'], ['rings', 'Distances', true]]; // the last one only in 3D
const ONLY = [['asteroid', 'Asteroid', x => x.asteroids.length], ['request', 'Request', x => x.requests.length], ['idle', 'Idle miners', x => x.hold && x.hold.miner && x.hold.miner.count > x.hold.miner.atWork], ['closed', 'No open site', x => x.hold && !x.hold.planned && !x.sites]];
const only = () => (ONLY.find(([k]) => k === look.only) || [])[2];
// All systems with an FTL Relay of ours or a running System Hub, plus the base and what is being set up, one line each. A search also finds other stars.
function listed() {
  const l = about(), q = look.star.toUpperCase(), f = only(), holds = ((S.plan || {}).footholds || []).filter(h => h.star.includes(q) && (!f || f(l.get(h.star))));
  return [...holds, ...(q && !f ? (((S.plan || {}).chart || {}).stars || []).filter(x => x.star.includes(q) && !(l.get(x.star) || {}).hold).map(x => ({ star: x.star, other: true, explored: x.explored, ly: x.ly })) : []), ...(q.length > 1 && !f && deep.shown && deep.all && deep.file ? distant(q) : [])];
}
// A search in 3D also finds stars that only the catalogue knows, those that begin with the text first. A click flies there.
function distant(q) {
  const mine = new Set((((S.plan || {}).chart || {}).stars || []).map(x => x.star)), out = [[], []]; for (const n of deep.file.names) { if (out[0].length > 24) break; const i = n.indexOf(q); if (i >= 0 && !mine.has(n)) out[i ? 1 : 0].push({ star: n, other: true, far: true }); }
  return [...out[0], ...out[1]].slice(0, 25);
}
function drawHolds() {
  const all = (S.plan || {}).footholds || [], l = listed(), sel = S.view || starOf(here()), n = f => all.filter(h => f(about().get(h.star))).length;
  put('holds', html`<h2>Footholds <small>${l.length === all.length ? all.length : l.length + ' of ' + all.length}</small></h2><div class="row chips">${ONLY.map(([k, t, f]) => { const m = n(f); return m || look.only === k ? html`<button class="tog" data-a="only" data-v="${k}" aria-pressed="${look.only === k}">${t} <b>${m}</b></button>` : ''; })}</div>
    <div class="holds">${l.map(h => { if (h.other) return html`<button class="hold" data-a="${h.far ? 'fly' : 'view'}" data-v="${h.star}" data-star="${h.star}" ${h.explored || h.far ? '' : html`disabled`}><svg viewBox="0 0 20 20" aria-hidden="true"><circle class="${h.explored ? 'seen' : 'unseen'}" cx="10" cy="10" r="4"/></svg><span>${h.star}</span><small>${h.far ? 'in the catalogue' : h.explored ? 'no foothold' : 'not explored'}${h.ly ? ', ' + num(h.ly) + ' ly' : ''}</small></button>`; const x = about().get(h.star), text = brief(x, until) || (h.quiet ? 'small crew' : ''); return html`<button class="hold" data-a="view" data-v="${h.star}" data-star="${h.star}" aria-pressed="${sel === h.star}" aria-label="${h.star}, ${facts(h.star).what}. ${plain(facts(h.star).lines)}"><svg viewBox="0 0 20 20" aria-hidden="true">${disc(h, 10, 10, 8.5)}</svg><span>${h.star}${h.base ? html` <i>base</i>` : ''}</span><small class="${x && (x.asteroids.length || x.requests.length) ? 'now' : ''}">${text}</small></button>`; })}${l.length ? '' : html`<p><small>Nothing matches.</small></p>`}</div>`);
  const fly = [...((S.plan || {}).chart || {}).traffic || []].sort((a, b) => a.end - b.end), ships = (((S.plan || {}).chart || {}).vessels || []).filter(v => v.from); $('flights').hidden = !fly.length && !ships.length;
  put('flights', html`<h2>On the way <small>${fly.length + ships.length}</small></h2><div class="ways">${ships.map(v => html`<p data-star="${v.to}"><b>${v.name}</b> to ${v.to} <small>${until(v.end)}</small></p>`)}${fly.map(v => html`<p data-star="${v.to}">${typeName(v.type)} to ${v.to} <small>${until(v.end)}${v.load ? ', with ' + v.load : ', empty'}</small></p>`)}</div>`);
}
// Star chart: a large station for every foothold, with its Mining Drones and below the name what matters most there. A click shows the system below. It fills the window, and enlarged there is room for more names.
let drawn = { key: null, m: null }, zoom = 1, dragged = false;
function drawChart() {
  const c = (S.plan || {}).chart; $('chart').hidden = $('side').hidden = $('overview').hidden = !c || !c.stars.length; if ($('chart').hidden || !$('chart').clientWidth) return;
  const in3d = deep.shown = deep.on; $('sky').hidden = in3d; $('space').hidden = !in3d;
  put('layers', html`<span class="row modes">${[['3d', '3D'], ['flat', 'Flat']].map(([k, t]) => html`<button class="tog" data-a="mode" data-v="${k}" aria-pressed="${in3d === (k === '3d')}">${t}</button>`)}</span>${LAYERS.filter(q => in3d || !q[2]).map(([k, t]) => html`<button class="tog" data-a="layer" data-v="${k}" aria-pressed="${!off.has(k)}">${t}</button>`)}${in3d ? html`<button class="tog" data-a="stars" aria-pressed="${deep.all}">All stars</button>` : ''}
    <span class="row zoom">${in3d ? html`<button data-a="zoom" data-v="-" aria-label="Zoom out">−</button>${btn('zoom', '0', 'My systems')}${deep.all && deep.file ? btn('zoom', 'all', 'Whole catalogue') : ''}<button data-a="zoom" data-v="+" aria-label="Zoom in">+</button>` : html`${btn('zoom', '-', '−', { off: zoom <= 1 })}${btn('zoom', '0', Math.round(zoom * 100) + '%', { off: zoom === 1 })}${btn('zoom', '+', '+', { off: zoom >= 4 })}`}</span>`);
  const seen = Math.max(300, Math.round($('chart').clientWidth - 32)), small = seen < 560, tall = Math.round(small ? seen * 1.35 : Math.min(1100, Math.max(440, innerHeight - $('head').offsetHeight - $('menu').offsetHeight - 285))), width = Math.round(seen * zoom), height = Math.round(tall * zoom), l = about(); // room for the system map below it, always the same, so that the stars stay put when one is selected
  const f = only(), q = look.star.toUpperCase(), hit = x => (!f || (l.get(x.star) && f(l.get(x.star)))) && (!q || x.star.includes(q)), stars = c.stars.filter(x => !off.has('unseen') || x.kind || (l.get(x.star) || {}).hold || (q && x.star.includes(q))).map(x => ({ ...x, kind: x.kind || ((l.get(x.star) || {}).hold ? 'planned' : null), sub: small || off.has('notes') ? '' : brief(l.get(x.star), until) }));
  const now = Math.floor(Date.now() / 20000) * 20000, show = { stars, links: off.has('links') ? [] : c.links, vessels: c.vessels, traffic: off.has('traffic') ? [] : c.traffic || [], searches: off.has('looks') ? [] : c.searches, observatories: off.has('looks') ? [] : c.observatories }, key = JSON.stringify([show, width, height, show.traffic.length || c.vessels.some(v => v.from) ? now : 0]); if (!in3d && drawn.key !== key) drawn = { key, m: layout(show, { width, height, now, small, margin: small ? 16 : 26 }) };
  if (in3d) return drawSpace(show, seen, tall, x => !hit(x)); const m = drawn.m, sel = S.view || starOf(here()), n = v => Math.round(v * 10) / 10, sky = $('sky'); if (!m) return;
  sky.classList.toggle('small', small); sky.classList.toggle('large', zoom > 1); sky.style.height = tall + 'px'; put('sky', html`<svg viewBox="0 0 ${m.width} ${m.height}" width="${m.width}" height="${m.height}" role="group" aria-label="Star chart with your footholds, seen from outside">
    ${m.links.map(l => html`<line class="link" x1="${n(l.x1)}" y1="${n(l.y1)}" x2="${n(l.x2)}" y2="${n(l.y2)}"/>`)}
    ${m.traffic.map(v => html`<line class="lane" x1="${n(v.x)}" y1="${n(v.y)}" x2="${n(v.x2)}" y2="${n(v.y2)}"/>`)}
    ${m.vessels.filter(v => !v.star).map(v => html`<line class="way" x1="${n(v.x1)}" y1="${n(v.y1)}" x2="${n(v.x2)}" y2="${n(v.y2)}"/>`)}
    ${m.searches.map(q => html`<g class="look"><line x1="${n(q.x1)}" y1="${n(q.y1)}" x2="${n(q.x2)}" y2="${n(q.y2)}"/><path d="M0 0l-9 -5v10z" transform="translate(${n(q.x2)} ${n(q.y2)}) rotate(${n(q.angle)})"/></g>`)}
    ${m.stars.map(x => { const i = l.get(x.star), h = i && i.hold, px = n(x.x), py = n(x.y), f = h ? null : facts(x.star); return html`<g class="spot ${h ? 'big' : ''} ${hit(x) ? '' : 'faint'}" data-star="${x.star}" ${x.explored ? html`data-a="view" data-v="${x.star}"` : ''} ${h ? html`aria-hidden="true"` : html`${x.explored ? html`role="button" tabindex="0" aria-pressed="${sel === x.star}"` : html`role="img"`} aria-label="${x.star}, ${f.what}. ${plain(f.lines)}"`}><circle class="aim" cx="${px}" cy="${py}" r="${x.r + 6}"/>
      ${x.kind === 'base' ? html`<circle class="home" cx="${px}" cy="${py}" r="${x.ring}"/>` : ''}${h ? disc(h, px, py, x.r) : html`<circle class="${x.explored ? 'seen' : 'unseen'}" cx="${px}" cy="${py}" r="${x.r}"/>`}${badge(i, n(x.x + x.r * .85), n(x.y - x.r * .85))}
      <rect class="${sel === x.star ? 'sel' : ''}" x="${n(x.label.x - 3)}" y="${n(x.label.y - 1)}" width="${n(x.label.w + 6)}" height="15" rx="3"/><text class="${sel === x.star ? 'name sel' : 'name'}" x="${n(x.label.tx)}" y="${n(x.label.ty)}" text-anchor="${x.label.anchor}">${x.star}</text>${x.sub ? html`<text class="sub" x="${n(x.label.tx)}" y="${n(x.label.ty + 12)}" text-anchor="${x.label.anchor}">${x.sub}</text>` : ''}</g>`; })}
    ${m.traffic.map(v => html`<path class="ferry ${v.load ? '' : 'void'}" d="M7 0l-11 -5.5v11z" transform="translate(${n(v.x)} ${n(v.y)}) rotate(${n(v.angle)})"><title>${typeName(v.type)} ${v.code} to ${v.goal}, ${until(v.end)}${v.load ? ', with ' + v.load : ', empty'}</title></path>`)}
    ${m.vessels.map(v => html`<g>${v.star ? '' : html`<circle class="sign" cx="${n(v.x)}" cy="${n(v.y)}" r="4"/>`}<rect class="${v.scope ? 'scope' : 'sign'}" x="${n(v.box.x)}" y="${n(v.box.y)}" width="${n(v.box.w)}" height="15" rx="3"/><text class="tag" x="${n(v.box.x + v.box.w / 2)}" y="${n(v.box.y + 11.5)}" text-anchor="middle">${v.text}</text></g>`)}</svg>`);
  drawLegend(m);
}
function drawLegend(m) {
  const key_ = (svg, t) => html`<span><svg viewBox="0 0 20 20">${svg}</svg>${t}</span>`;
  put('legend', html`<p class="legend">${key_(disc({ miner: { count: 3, atWork: 2 } }, 10, 10, 8.5), 'foothold with its Mining Drones, yellow: how many are mining')}${key_(badge({ asteroids: [1], requests: [] }, 10, 10), 'asteroid coming')}${key_(badge({ asteroids: [], requests: [1] }, 10, 10), 'request for help')}${off.has('unseen') ? '' : html`${key_(html`<circle class="seen" cx="10" cy="10" r="4"/>`, 'no foothold')}${m.stars.some(x => !x.explored) ? key_(html`<circle class="unseen" cx="10" cy="10" r="4"/>`, 'not explored') : ''}`}${off.has('links') ? '' : key_(html`<line class="link" x1="1" y1="10" x2="19" y2="10"/>`, 'relay link')}${m.traffic.length ? html`${key_(html`<path class="ferry" d="M17 10l-13 -6v12z"/>`, 'loaded flight')}${key_(html`<path class="ferry void" d="M17 10l-13 -6v12z"/>`, 'empty flight')}` : ''}${m.searches.length ? html`<span><svg viewBox="0 0 20 20" class="look"><line x1="1" y1="10" x2="19" y2="10"/></svg>${m.searches.length > 1 ? 'Observatories look there, the first until ' : 'an Observatory looks there until '}${clock(Math.min(...m.searches.map(q => q.until)))}</span>` : ''}</p>`);
  point(S.hot);
}
// The same in 3D (space.js), which is turned by dragging, enlarged with the wheel, and shows all stars of the catalogue if wanted. That file comes from the service, once the switch is on.
let space = null; const deep = { on: innerWidth > 720, all: false, shown: false, file: null, note: '', loading: false, save: () => store.set(localStorage, DEPTH, (deep.on ? '3d' : 'flat') + (deep.all ? ' all' : '')) }; { const v = store.get(localStorage, DEPTH); if (v) { deep.on = v.startsWith('3d'); deep.all = / all$/.test(v); } }
function drawSpace(show, width, height, faint) {
  const l = about(), sel = S.view || starOf(here()), box = $('space'); box.style.height = height + 'px'; box.style.width = width + 'px';
  space ||= new Space(box, $('cloud'), $('marks'), { hover: star => point(star), pick: (star, cloud) => cloud && !known3d(star) ? space.focus(star) : ACT.view(star), change: () => S && S.hot && place(S.hot) });
  const stars = show.stars.map(x => { const i = l.get(x.star), h = i && i.hold; return { ...x, sel: x.star === sel, faint: faint(x), hold: h ? { count: (h.miner || {}).count || 0, atWork: (h.miner || {}).atWork || 0, planned: !!h.planned } : null, badge: i ? i.asteroids.length ? '!' : i.requests.length ? '?' : '' : '' }; });
  space.set({ ...show, stars, rings: !off.has('rings') }, width, height); allStars();
  drawLegend({ stars: show.stars, traffic: show.traffic, searches: show.searches }); $('spacenote').textContent = !space.gl ? 'This browser shows no 3D graphics, so all stars stay hidden here.' : deep.note; point(S.hot);
}
const known3d = star => (((S.plan || {}).chart || {}).stars || []).some(x => x.star === star && x.explored);
async function allStars() {
  if (!space) return; if (!deep.all) { deep.note = ''; if (space.all) space.load(null); return; } if (deep.file) { deep.note = num(deep.file.count) + ' stars, as of ' + new Date(deep.file.t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }); if (!space.all) space.load(deep.file); return; } if (deep.loading || !S || !api || !api.local) return;
  deep.loading = true; deep.note = 'Loading all stars. The first time this takes up to two minutes.'; $('spacenote').textContent = deep.note;
  try { deep.file = unpack(await api.file('/state/stars')); }
  catch (e) { deep.all = false; deep.note = 'The stars could not be loaded: ' + e.message; } finally { deep.loading = false; } if (S && tabNow() === 'map') drawChart(); 
}
// Larger or smaller around the middle of what is seen
function zoomTo(z) {
  z = Math.min(4, Math.max(1, z)); if (z < 1.05) z = 1; if (!S || z === zoom) return; const sky = $('sky'), k = z / zoom, x = (sky.scrollLeft + sky.clientWidth / 2) * k, y = (sky.scrollTop + sky.clientHeight / 2) * k; zoom = z; drawChart(); sky.scrollLeft = x - sky.clientWidth / 2; sky.scrollTop = y - sky.clientHeight / 2; point(null);
}
// Enlarged: brings a star that was chosen from the list into view
function centre(star) { if (deep.shown) return space && space.focus(star); const x = zoom > 1 && drawn.m && drawn.m.stars.find(q => q.star === star), sky = $('sky'); if (x && (x.x < sky.scrollLeft + 40 || x.x > sky.scrollLeft + sky.clientWidth - 40 || x.y < sky.scrollTop + 40 || x.y > sky.scrollTop + sky.clientHeight - 40)) { sky.scrollLeft = x.x - sky.clientWidth / 2; sky.scrollTop = x.y - sky.clientHeight / 2; } }
$('sky').addEventListener('wheel', e => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); zoomTo(zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)); }, { passive: false });
$('sky').addEventListener('pointerdown', e => { // enlarged, the chart is moved by dragging
  dragged = false; if (zoom === 1 || e.button || e.pointerType === 'touch') return; const sky = $('sky'), x = e.clientX, y = e.clientY, sx = sky.scrollLeft, sy = sky.scrollTop;
  const go = q => { if (!dragged && Math.hypot(q.clientX - x, q.clientY - y) < 5) return; dragged = true; sky.classList.add('drag'); sky.scrollLeft = sx - (q.clientX - x); sky.scrollTop = sy - (q.clientY - y); }, end = () => { removeEventListener('pointermove', go); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); sky.classList.remove('drag'); };
  addEventListener('pointermove', go); addEventListener('pointerup', end); addEventListener('pointercancel', end);
});
$('sky').addEventListener('click', e => { if (dragged) { dragged = false; e.stopPropagation(); e.preventDefault(); } }, true);
// The box on the chart with everything about the system someone points at
function point(star) {
  S.hot = star || null; for (const el of document.querySelectorAll('#overview [data-star]')) el.classList.toggle('hot', el.dataset.star === star);
  const tip = $('tip'); if (deep.shown && space) space.mark(star || null); if (!star || $('chart').hidden) { tip.hidden = true; return; }
  const f = facts(star); tip.innerHTML = html`<b>${star}</b> <small>${f.what}</small>${f.lines.map(q => html`<p>${q}</p>`)}`.s; place(star);
}
// Puts the box next to its star, on the flat chart or in 3D, where the star may move or be out of sight
function place(star) {
  const tip = $('tip'), sky = $(deep.shown ? 'space' : 'sky'), x = deep.shown ? space && space.spot(star) : drawn.m && drawn.m.stars.find(q => q.star === star); tip.hidden = !x; if (!x) return; const w = tip.offsetWidth, h = tip.offsetHeight, W = sky.clientWidth, px = Math.min(W, Math.max(0, x.x - sky.scrollLeft)), py = Math.min(sky.clientHeight, Math.max(0, x.y - sky.scrollTop)); tip.style.left = sky.offsetLeft + Math.max(0, Math.min(W - w, px + 18 + w > W ? px - w - 18 : px + 18)) + 'px'; tip.style.top = sky.offsetTop + Math.max(0, Math.min(sky.clientHeight - h, py - 12)) + 'px';
}
let size = ''; new ResizeObserver(() => { const now = $('chart').clientWidth + ' ' + innerHeight; if (S && S.me && S.plan && !$('chart').hidden && now !== size) { size = now; drawChart(); } }).observe($('overview')); addEventListener('resize', () => { if (S && S.me && S.plan && tabNow() === 'map') drawChart(); });
new ResizeObserver(() => document.documentElement.style.setProperty('--bar', $('bar').offsetHeight + 'px')).observe($('bar')); // what sticks below the bar needs its height
function drawLine() {
  const sys = mapSystem(), st = stations(sys), r = S.rep || {}, t = r.travel, present = x => stationOf(st, x) >= 0, back = S.view ? btn('view', '', 'Back to your vessel', { c: 'link' }) : '';
  if (S.view && !st.length) { put('line', html`<div class="top"><h2>${S.view}</h2>${back}</div><div class="track"><p>Loading the system map.</p></div>`); return; }
  if (!st.length) {
    put('line', html`<div class="top"><h2>${starOf(r.location) || 'Between the stars'}</h2></div><div class="track"><p>${S.sysState === 'new' ? 'This system has not been scanned yet. A scan draws the system map.' : t ? 'The system map appears on arrival.' : 'Loading the system map.'}</p>${S.sysState === 'new' ? html`<p style="margin-top:12px">${btn('scan', '', 'Scan system', { c: 'main', off: !!t })}</p>` : ''}</div>`); return;
  }
  const at = loc => (stationOf(st, loc) + .5) / st.length * 100;
  const sel = stationOf(st, S.loc), on = d => d.location ? stationOf(st, d.location) : -1;
  put('line', html`<div class="top"><h2>${sys.star.name || sys.star.designation}</h2><small>${st[0].type}${sys.star.temperature_k ? ', ' + num(sys.star.temperature_k) + ' K' : ''}${sys.life_detected ? ', life detected' : ''}. ${st.some(s => s.hz) ? 'The habitable zone is shaded green.' : ''}</small>${back}</div>
  ${about().has(sys.star.designation) ? html`<p class="facts">${facts(sys.star.designation).lines.slice(0, -1).map(q => html`<span>${q}</span>`)}</p>` : ''}
  <div class="track"><div class="stops">${t && present(t.origin) && present(t.destination) ? html`<span class="ship" data-from="${at(t.origin)}" data-to="${at(t.destination)}" data-t0="${Date.parse(t.departed_at)}" data-t1="${Date.parse(t.arrives_at)}">${r.name}</span>` : r.location && present(r.location) ? html`<span class="ship" style="left:${at(r.location)}%">${r.name}</span>` : ''}
  ${st.map((s, i) => {
    const n = S.devs.filter(d => !isShip(d) && on(d) === i).length, q = Object.entries(S.inv).filter(([l]) => stationOf(st, l) === i).reduce((a, [, x]) => a + RES.reduce((b, k) => b + (x[k] || 0), 0), 0);
    return html`<button class="stop ${s.hz ? 'hz' : ''}" data-a="loc" data-v="${s.code}" aria-pressed="${sel === i}">${glyph(s)}<b>${s.name || (!i ? s.code : (s.kind === 'planet' ? 'Planet ' : '') + s.code.slice(st[0].code.length + 1))}</b><small>${words(s.type)}${s.au ? ', ' + num(s.au) + ' AU' : ''}</small>${n || q ? html`<small class="has">${n ? html`<span>${n} ${n === 1 ? 'device' : 'devices'}</span>` : ''} ${q ? html`<span>${num(q)} in stock</span>` : ''}</small>` : ''}</button>`;
  })}</div></div>`);
  if (r.location && !S.view && S.shown !== r.location) { // bring our own place into view, after that scrolling is free
    S.shown = r.location; const tr = $('line').querySelector('.track'), el = $('line').querySelectorAll('.stop')[stationOf(st, r.location)];
    if (tr && el) tr.scrollLeft = el.offsetLeft + el.offsetWidth / 2 - tr.clientWidth / 2;
  }
}
function drawPlace() {
  const l = S.loc, st = stations(mapSystem()), s = st[stationOf(st, l)], p = S.place || {}, belt = (s && s.code === l && s.belt && s.belt.resources) || (p.belt && p.belt.resources);
  const body = p.planet || p.moon || {}, t = S.rep && S.rep.travel;
  if (!l) return put('place', html`<h2>Location</h2><p>Select a stop on the system map.</p>`);
  put('place', html`<div><h2>${l}</h2><small>${s ? words(s.type) : ''}${s && s.moons ? ', ' + s.moons + (s.moons === 1 ? ' moon' : ' moons') : ''}${s && s.salvage ? ', salvage' : ''}${body.surface_temp_c !== undefined && body.surface_temp_c !== null ? ', ' + num(body.surface_temp_c) + ' °C' : ''}</small></div>
    ${t ? html`<div class="box"><span>Travelling to <b>${t.destination}</b>, ${left(t.arrives_at)}</span>${prog(t.departed_at, t.arrives_at)}${btn('back', '', 'Cancel travel', { sure: 1 })}</div>`
      : l === here() ? html`<p><b>You are here.</b></p>`
      : S.route && S.route.to === l ? html`<div class="box"><span>Travel time <b>${span(S.route.s)}</b>${S.route.ly ? ', ' + num(S.route.ly) + ' light years' : ''}</span><div class="row">${btn('go', l, 'Depart', { c: 'main' })}${btn('noroute', '', 'Stay')}</div></div>`
      : btn('route', l, 'Check travel time', { c: 'main' })}
    ${belt ? html`<div class="res">${RES.map(r => html`<div><span>${RES_NAME[r]}</span><span class="pips">${[1, 2, 3, 4, 5].map(i => html`<i class="${i <= (LEVEL[belt[r]] || 0) ? 'on' : ''}"></i>`)}</span><span>${belt[r] || 'unknown'}</span></div>`)}</div>` : ''}`);
}
function devState(d) {
  if (d.travel) return html`Travelling to ${d.travel.destination}, ${left(d.travel.arrives_at)}`;
  if (d.mining) return 'Mining ' + (RES_NAME[d.mining.resource_type] || d.mining.resource_type);
  if (d.scan) return html`Scanning, ${left(d.scan.completes_at)}`;
  if (d.printing) return html`Printing ${typeName(d.printing.device_type)}, ${left(d.printing.completes_at)}`;
  return words(d.status);
}
// One line: what it is doing now, and behind it what the plan has in mind next
const job = j => html`${j.now.text}${j.now.until ? html`, until ${when(j.now.until, j.now.approx)}` : ''}${j.afterwards.map(q => html`<small>then ${q.text}${q.start ? html` ${when(q.start, q.approx)}` : q.to ? ' after ' + q.to : ''}</small>`)}`;
const worn = n => n < 100 ? html`<em class="${n < WORN ? 'low' : ''}">${Math.floor(n)}%</em>` : html`<em></em>`;
// Every device once, sorted by system or by kind. A filter opens what it finds. Only those of the replicant on show can be ticked, the others say whose they are.
function drawFleet() {
  const all = devices(S.devs, (S.plan || {}).devices), base = (S.plan || {}).place ? starOf(S.plan.place) : starOf(here()), l = groups(all, { ...look, base }), narrow = !!(look.find || look.state), key = g => (narrow ? 'found-' : look.by + '-') + g.key, shown = l.reduce((n, g) => n + g.list.length, 0);
  put('fleetby', html`${[['system', 'By system'], ['kind', 'By kind']].map(([k, t]) => html`<button class="tog" data-a="by" data-v="${k}" aria-pressed="${look.by === k}">${t}</button>`)}`);
  put('fleetstates', html`${STATES.map(([k, t]) => { const n = all.filter(x => isIn(x, k)).length; return n || look.state === k ? html`<button class="tog" data-a="state" data-v="${k}" aria-pressed="${look.state === k}">${t.replace(/^./, c => c.toUpperCase())} <b>${n}</b></button>` : ''; })}`);
  const sel = chosen(), can = [...new Set(sel.flatMap(commands))], simple = can.filter(c => SIMPLE.has(c)), other = can.filter(c => !SIMPLE.has(c) && !['start_mining', 'retarget', 'travel', ...(others().length ? ['change_owner'] : [])].includes(c)); $('orders').hidden = !sel.length;
  put('orders', sel.length ? html`<div class="row between"><b>${sel.length} selected</b>${btn('none', '', 'Clear selection', { c: 'link' })}</div>
      ${can.includes('start_mining') || can.includes('retarget') ? html`<div class="row"><select id="mineres" aria-label="Resource">${RES.map(r => html`<option value="${r}" ${r === S.mineRes ? html`selected` : ''}>${RES_NAME[r]}</option>`)}</select>${btn('mine', '', 'Start mining', { c: 'main' })}</div>` : ''}
      ${can.includes('travel') ? html`<div class="row"><input id="sendto" list="dests" value="${S.loc || ''}" aria-label="Destination"><datalist id="dests">${stations(mapSystem()).map(s => html`<option value="${s.code}">`)}</datalist>${btn('send', '', 'Travel')}</div>` : ''}
      <div class="row">${simple.map(c => btn('cmd', c, words(c), { c: c === 'decommission' ? 'warn' : '', sure: RISKY.has(c) || (c !== 'scan' && sel.some(d => d.device_type === 'system_ward')) }))}</div>
      ${others().length ? html`<div class="row">${others().length > 1 ? html`<select id="giveto" aria-label="New owner">${others().map(r => html`<option value="${r.replicant_code}">${r.name}</option>`)}</select>` : ''}${btn('give', others()[0].replicant_code, others().length > 1 ? 'Hand over' : 'Hand over to ' + others()[0].name, { sure: 1 })}</div>` : ''}
      ${other.length ? html`<small>Also available as a direct API call: ${other.join(', ')}</small>` : ''}` : html``);
  const line = (x, g) => { const t = x.j ? job(x.j) : devState(x.d), said = t instanceof Raw ? t.s : t, spot = x.at && !said.includes(x.at) && !x.aboard ? html` <small>at ${look.by === 'system' && x.at.startsWith(g.key + '-') ? x.at.slice(g.key.length + 1) : x.at}</small>` : '', what = html`<code>${x.code}</code><span>${look.by === 'system' ? html`<b>${typeName(x.type)}</b> ` : ''}${t}${spot}${x.carrier && !x.depth ? html` <small>in ${typeName(x.carrier.type)} ${x.aboard}</small>` : ''}${x.from && x.from !== (S.rep || {}).name ? html` <small>${x.from}</small>` : ''}</span>${worn(x.capacity)}`, deep = x.depth ? html`style="padding-left:${x.depth * 18}px"` : '';
    return x.d ? html`<label class="dev" ${deep}><input type="checkbox" data-dev="${x.code}" ${S.sel.has(x.code) ? html`checked` : ''}>${what}</label>` : html`<div class="dev" ${deep}><i></i>${what}</div>`; };
  const keys = l.map(key), open = keys.length && keys.every(k => isOpen(k, narrow));
  put('fleet', html`<div class="row between"><h2>Fleet <small>${shown === all.length ? counted(all.length, 'device') : shown + ' of ' + counted(all.length, 'device')}${look.by === 'system' ? ' in ' + counted(l.filter(g => g.key !== WAY && g.key !== 'Unknown').length, 'system') : ', ' + counted(l.length, 'kind')}</small></h2>${narrow || !l.length ? '' : btn('unfold', keys.join(','), open ? 'Close all' : 'Open all', { c: 'link' })}</div>
    ${all.length ? l.length ? '' : html`<p>Nothing matches.</p>` : html`<p>No devices yet.</p>`}
    <div class="types">${l.map(g => { const mine = g.list.filter(x => x.d); return fold(key(g), html`<b>${g.title}</b> <b class="n">${g.list.length}</b> <small>${g.text}${g.worn ? html`, <em>${g.worn} worn</em>` : ''}</small>`, () => html`${narrow && mine.length < 2 ? '' : html`<div class="row links">${mine.length > 1 ? btn('all', mine.map(x => x.code).join(','), mine.every(x => S.sel.has(x.code)) ? 'Select none' : 'Select all ' + mine.length + (mine.length < g.list.length ? ' of ' + (S.rep || {}).name : ''), { c: 'link' }) : ''}${!narrow && look.by === 'system' && about().has(g.key) ? btn('chart', g.key, 'Show on the star map', { c: 'link' }) : ''}</div>`}${g.list.map(x => line(x, g))}`, narrow || all.length <= 12); })}</div>`);
}
function drawMake() {
  // While your vessel travels, the stock at the base counts: that is where it prints again
  const loc = here(), store = loc || (S.plan && S.plan.place), stock = S.inv[store] || {}, all = everywhere(S.inv), r = S.rep || {}, P = planFor(), miners = loc ? minersAt(loc).filter(d => d.mining) : [];
  const rate = loc && rates(S.hist, loc), sum = rate ? RES.reduce((a, k) => a + rate[k], 0) : 0;
  const drone = S.bps.find(b => b.device_type === 'mining_drone'), back = drone && miners.length && sum > 0 ? Object.values(drone.resources).reduce((a, b) => a + b, 0) / (sum / miners.length) : null;
  const row = b => { const miss = shortfall(b.resources, stock), n = Object.keys(miss).length, pin = b.device_type === S.pin; return html`<tr class="${pin ? 'pin' : ''}"><th>${typeName(b.device_type)}</th>${RES.map(k => html`<td class="${miss[k] ? 'no' : ''}">${(b.resources || {})[k] ? num(b.resources[k]) : ''}</td>`)}<td>${span(b.print_time || 0)}</td><td class="do">${btn('print', b.device_type, n ? 'Queue' : 'Print', { off: !loc })}${btn('pin', b.device_type, pin ? 'No goal' : 'Goal', { c: 'link' })}</td></tr>`; };
  const goal = b => { const miss = shortfall(b.resources, stock), n = Object.keys(miss).length, w = n ? eta(miss, rate) : 0; return html`<p><b>Goal ${typeName(b.device_type)}</b>: ${!n ? 'everything is in stock, ready to print.' : 'missing ' + Object.entries(miss).map(([k, v]) => num(v) + ' ' + (RES_NAME[k] || k)).join(', ') + '. ' + (w !== null ? 'At the current mining rate, ready in about ' + span(w * 60) + '.' : !rate ? 'Measuring the mining rate.' : 'Not being mined here: ' + Object.keys(miss).filter(k => !(rate[k] > 0)).map(k => RES_NAME[k] || k).join(', ') + '.')}${P.moves.length && !S.plan ? html` <small>Suggestion: ${P.moves.map(m => m.d.device_code + ' to ' + RES_NAME[m.to]).join(', ')}</small> ${btn('spread', '', P.moves.length === 1 ? 'Retarget 1 drone' : 'Retarget ' + P.moves.length + ' drones')}` : ''}</p>`; };
  const list = S.bps.slice().sort((a, b) => (b.device_type === S.pin) - (a.device_type === S.pin) || Object.keys(shortfall(a.resources, stock)).length - Object.keys(shortfall(b.resources, stock)).length);
  const amounts = (title, m) => html`<tr class="sum"><th>${title}</th>${RES.map(k => html`<td>${num(Math.floor(m[k] || 0))}</td>`)}<td colspan="2">${num(total(m))} in total</td></tr>`;
  if (!isPrinting(S.host)) return put('make', html`<h2>Printer</h2><p>${r.name} lives in a ${home_()}, which has no printer. The print list in the schedule runs on your other printers.</p>`);
  put('make', html`<div class="row between"><h2>Printer</h2><small>${store ? num(total(stock)) + ' units in stock at ' + store : ''}${loc ? '' : (store ? '. ' : '') + 'The printer rests while travelling'}</small></div>
    ${r.printing ? html`<div class="box"><span>Printing <b>${typeName(r.printing.device_type)}</b>, ${left(r.printing.completes_at)}</span>${prog(r.printing.started_at, r.printing.completes_at)}${btn('cancel', '', 'Cancel', { sure: 1 })}</div>` : ''}
    ${(r.print_queue || []).length ? html`<div class="box"><span>Print queue: ${r.print_queue.map(q => typeName(q.device_type)).join(', ')}</span>${btn('clearq', '', 'Clear queue', { sure: 1 })}</div>` : ''}
    ${back ? html`<p><small>Another Mining Drone would pay for itself here in about ${span(back * 60)}, at ${num(sum)} per minute from ${miners.length} working ${miners.length === 1 ? 'drone' : 'drones'}.</small></p>` : ''}
    ${P.bp ? goal(P.bp) : ''}
    ${list.length ? html`<div class="scrolly"><table>${heads('Blueprint', html`<th>Time</th><th></th>`)}<tbody>${amounts('In stock', stock)}${total(all) > total(stock) ? amounts('In stock everywhere', all) : ''}${list.map(row)}</tbody></table></div>` : html`<p>No blueprints yet.</p>`}`);
}
const heads = (first, more = '') => html`<thead><tr><th>${first}</th>${RES.map(r => html`<th>${RES_NAME[r]}</th>`)}${more}</tr></thead>`;
// The stock at the base at a glance, and what the print list still lacks
function drawTiles() {
  const base = (S.plan && S.plan.place) || here(), m = S.inv[base] || {}, need = ((S.plan || {}).deposits || {}).missing || {}, all = everywhere(S.inv); $('tiles').hidden = !base;
  put('tiles', html`${RES.map(r => html`<div class="tile"><small>${RES_NAME[r]}</small><b>${num(Math.floor(m[r] || 0))}</b><small class="${need[r] > 0 ? 'err' : ''}">${need[r] > 0 ? num(Math.ceil(need[r])) + ' missing' : (all[r] || 0) - (m[r] || 0) >= 1 ? '+ ' + num(Math.floor((all[r] || 0) - (m[r] || 0))) + ' elsewhere' : ''}</small></div>`)}<div class="tile"><small>At ${base || 'your place'}</small><b>${num(Math.floor(total(m)))}</b><small>in total</small></div>`);
}
function drawStock() { drawStockAndSites('stock'); }
function drawSites() { drawStockAndSites('sites'); }
function drawStockAndSites(part) {
  const v = (S.plan || {}).deposits, base = (S.plan && S.plan.place) || here(), rate = here() && rates(S.hist, here()), cells = (m, no = () => false) => RES.map(r => html`<td class="${no(r) ? 'no' : ''}">${m[r] ? num(Math.floor(m[r])) : ''}</td>`), sum = l => l.reduce((a, m) => { for (const r in m) a[r] = (a[r] || 0) + m[r]; return a; }, {});
  const stock = Object.entries(S.inv).filter(([, m]) => RES.some(r => m[r] >= 1)).sort(([a], [b]) => (b === base) - (a === base) || a.localeCompare(b));
  const places = v ? v.places : ((S.place || {}).resource_sites || []).length ? [{ place: S.loc, minedBy: {}, sites: S.place.resource_sites.map(x => ({ name: x.name || x.designation, rest: x.resources_remaining_pct || {}, percent: true })) }] : [], left_ = sum(places.flatMap(o => o.sites).filter(x => !x.percent).map(x => x.rest)), need = v ? v.missing : {}, n = places.reduce((a, o) => a + o.sites.length, 0);
  const about = o => [...Object.entries(o.minedBy).map(([r, k]) => k + ' mining ' + RES_NAME[r]), o.searching ? o.searching + ' searching' : '', o.asOf && Date.now() - o.asOf > 900000 ? 'as of ' + clock(o.asOf) : ''].filter(Boolean).join(', ');
  const [own, far] = [stock.filter(([l]) => l === base), stock.filter(([l]) => l !== base)], open = places.filter(o => o.sites.length), shut = places.filter(o => !o.sites.length), hunting = shut.filter(o => o.searching), line = ([l, m]) => html`<tr><th>${l}</th>${cells(m)}</tr>`;
  const each = () => open.map(o => html`<tbody><tr class="place"><th colspan="7">${o.place} <small>${about(o)}</small></th></tr>${o.sites.map(x => html`<tr><th>${x.name}</th>${x.percent ? RES.map(r => html`<td>${x.rest[r] ? num(x.rest[r]) + '%' : ''}</td>`) : cells(x.rest)}</tr>`)}</tbody>`);
  if (part === 'stock') return put('stock', html`<h2>In stock</h2><div class="wide"><table>${heads('Place')}<tbody>${stock.length ? own.map(line) : html`<tr><td colspan="7">Nothing stored yet.</td></tr>`}
    ${rate && RES.some(r => rate[r] > .05) ? html`<tr class="dim"><th>Mined per minute</th>${RES.map(r => html`<td>${rate[r] > .05 ? '+' + num(rate[r]) : ''}</td>`)}</tr>` : ''}
    ${Object.keys(need).length ? html`<tr><th>Print list lacks</th>${cells(need, r => need[r] > 0)}</tr>` : ''}</tbody>
    ${far.length ? html`<tbody><tr class="place"><th colspan="7">${counted(far.length, 'other place')} <small>${num(Math.floor(total(sum(far.map(([, m]) => m)))))} units wait there</small></th></tr>${far.map(line)}</tbody>` : ''}</table></div>`);
  put('sites', html`<h2>${n ? 'Left in ' + counted(n, 'open site') : 'No open sites known'}</h2><div class="wide"><table>${heads('Place')}

    ${v ? html`<tbody>${open.map(o => { const vague = o.sites.filter(x => x.percent).length; return html`<tr><th>${o.place} <small>${[counted(o.sites.length, 'site'), about(o), vague ? vague + ' not measured' : ''].filter(Boolean).join(', ')}</small></th>${cells(sum(o.sites.filter(x => !x.percent).map(x => x.rest)))}</tr>`; })}</tbody>` : each()}
    ${v ? html`<tbody><tr class="sum"><th>All sites</th>${RES.map(r => html`<td class="${need[r] > (left_[r] || 0) ? 'no' : ''}">${num(left_[r] || 0)}</td>`)}</tr></tbody>` : ''}</table></div>
    ${v && n ? fold('each', 'Every open site', () => html`<div class="wide"><table>${heads('Left')}${each()}</table></div>`) : ''}
    ${shut.length ? fold('shut', counted(shut.length, 'belt') + ' without an open site' + (hunting.length ? ', ' + hunting.length + ' being searched' : ''), () => html`<p><small>${shut.map(o => o.place + (o.searching ? ' (' + o.searching + ' searching)' : '')).join(', ')}</small></p>`) : ''}
    ${v && v.empty.length ? fold('empty', v.empty.reduce((a, o) => a + o.names.length, 0) + ' closed sites', () => v.empty.map(o => html`<p><small>${o.place}: ${o.names.join(', ')}</small></p>`)) : ''}`);
}
function drawGoal() {
  const t = S.tut; $('goal').hidden = !!t && !t.now; if ($('goal').hidden) return;
  put('goal', html`<h2>Tutorial</h2>${!t ? html`<p>Loading.</p>` : t.now ? html`<h3>${t.now.name} <small>${(t.now.steps || []).filter(s => s.completed).length} of ${(t.now.steps || []).length}</small></h3><div class="scrolly"><ul class="steps">${(t.now.steps || []).map(s => html`<li class="${s.completed ? 'done' : s.current ? 'now' : ''}"><span>${s.description}${s.current && (HINT[s.key] || s.hint) ? html` <small>${HINT[s.key] || s.hint}</small>` : ''}</span></li>`)}</ul></div>` : html`<p>${t.graduated || t.done ? 'All tutorials are complete.' : 'No tutorial is open right now.'}</p>`}`);
}
const evText = e => { const p = e.payload || {}; return [typeName(e.device_type || ''), p.device_type && p.device_type !== e.device_type ? typeName(p.device_type) : '', RES_NAME[p.resource_type] || p.resource_type, p.destination || p.target || p.site, p.amount && '+' + p.amount, p.title].filter(x => x && typeof x !== 'object').join(', '); };
function drawLog() { put('log', html`<h2>Events</h2><div class="scrolly">${S.log.length ? S.log.map(e => html`<p><small>${clock(e.created_at)}</small> <b>${words(String(e.event).replace(/[._]/g, ' '))}</b> ${evText(e)}</p>`) : html`<p>Quiet so far.</p>`}</div>`); }
function drawStars() { $('stars').hidden = !!S.view; if (S.view) return; put('stars', html`<h2>Nearby stars</h2>${S.stars ? html`<div class="scrolly">${S.stars.map(s => { const cur = s.designation === starOf(here()); return html`<div class="star"><span><b>${s.designation}</b> <small>${num(s.distance_from_replicant)} ly, ${span(s.estimated_travel_time || 0)}, about ${s.estimated_planets ?? '?'} ${s.estimated_planets === 1 ? 'planet' : 'planets'}</small></span>${cur ? html`<small>here</small>` : S.route && S.route.to === s.designation ? html`<span class="row">${btn('noroute', '', 'Stay')}${btn('go', s.designation, 'Leave system: ' + span(S.route.s), { c: 'main', sure: 1 })}</span>` : btn('route', s.designation, 'Check route')}</div>`; })}</div>` : btn('near', '', 'Look around')}`); }
function drawMail() { put('mail', html`<div class="row between"><h2>Messages</h2>${S.unread ? html`<small>${S.unread} unread</small>` : ''}</div><div class="scrolly">${S.msgs.length ? S.msgs.map(m => html`<details ${m.is_read ? '' : html`open`}><summary><b>${m.title}</b> <small>${new Date(m.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</small></summary><p>${m.body}</p></details>`) : html`<p>No messages.</p>`}</div>${S.unread ? btn('read', '', 'Mark all as read') : ''}`); }
// --- Prompt box, recommendations, schedule (only with the service) ---
let busy = false;
async function ask(text, ok = false) {
  if (busy || !text) return;
  const b = $('prompt').querySelector('button'); busy = true; b.disabled = true; b.textContent = 'Working …';
  try { const r = await api.ask(text, ok); if (!S) return; S.ask = r.question ? { text: r.command || text, label: r.question, note: r.hint || r.text } : null; S.reply = { text, answer: r.text || 'Done.' }; await load('plan', 'rep', 'devs', 'inv'); }
  catch (e) { if (e.locked && !$('say').value) $('say').value = text; fail(e); } finally { busy = false; b.disabled = false; b.textContent = 'Send'; } // it never arrived, so it can be sent again
}
$('prompt').addEventListener('submit', e => {
  e.preventDefault(); const f = $('say'), v = f.value.trim(); if (!v || busy || !S) return; f.value = '';
  if (S.ask && /^(yes|y|ok|do it)$/i.test(v)) return ACT.yes();
  if (S.ask && /^(no|n|cancel)$/i.test(v)) return ACT.no();
  ask(v);
});
const when = (t, about) => html`<time datetime="${new Date(t).toISOString()}">${about ? '~' : ''}${clock(t)}</time>`;
// The answer to the last command stays below the field on every tab until it is closed. The Log tab keeps the whole conversation.
function drawAnswer() {
  const q = S.ask, a = S.reply; put('answer', q || a ? html`<div class="box"><span>${a ? html`<b>${a.text}</b> ` : ''}${q ? q.note : a.answer}</span><span class="row">${q ? html`${btn('yes', '', q.label, { c: 'main' })}${btn('no', '', 'Cancel')}` : btn('unask', '', 'Close')}</span></div>` : html``);
}
function drawTalk() {
  $('talk').hidden = !S.plan; if (!S.plan) return; const l = S.plan.log.slice(0, 80); // Newest on top, but every question above its answer
  for (let i = 0; i < l.length - 1; i++) if (l[i].who === 'room' && l[i + 1].who === 'you') { [l[i], l[i + 1]] = [l[i + 1], l[i]]; i++; }
  put('talk', html`<h2>Plan and commands</h2>${l.length ? html`<div class="scrolly">${l.map(x => html`<p class="${x.who}"><small>${when(x.t)}${x.who === 'you' ? ' You' : x.who === 'plan' ? ' Plan' : ''}</small> ${x.text}</p>`)}</div>` : html`<p>Quiet so far.</p>`}`);
}
// What is finished or happens next, whatever it is, the soonest first
function drawNext() {
  const p = S.plan, now = Date.now(), l = [...p.ongoing.map(x => [x.until, typeName(x.type) + ' is printed', x.where]), ...(p.diverts || []).map(x => [x.until, x.object + ' reaches ' + x.target, 'asteroid', true]), ...((p.chart || {}).vessels || []).filter(v => v.from).map(v => [v.end, v.name + ' reaches ' + v.to, 'vessel']), ...(p.observatories || []).filter(u => u.until).map(u => [u.until, 'Observatory at ' + starOf(u.goal), u.text]), ...(p.sim && p.sim.until ? [[p.sim.until, 'Simulations', p.sim.text]] : []), ...(p.jobs && p.jobs.until ? [[p.jobs.until, p.jobs.station, p.jobs.text]] : []), ...(p.jobs && p.jobs.job && p.jobs.job.until ? [[p.jobs.job.until, 'Deadline of “' + p.jobs.job.title + '”', p.jobs.station]] : []), ...(p.shop && p.shop.until ? [[p.shop.until, 'Shopping at Sol', p.shop.text]] : []), ...p.recommendations.filter(e => e.dueAt).map(e => [e.dueAt, e.text, 'possible then'])].filter(([t]) => t > now - 60000).sort((a, b) => a[0] - b[0]);
  put('next', html`<h2>Next up</h2>${l.length ? html`<div>${l.slice(0, 14).map(([t, what, more, bad]) => html`<div class="job"><span>${bad ? html`<i class="alarm" aria-hidden="true">!</i> ` : ''}<b>${what}</b> <small>${more || ''}</small></span><span>${left(new Date(t).toISOString())} <small>${when(t)}</small></span></div>`)}</div>` : html`<p>Nothing with a known end is under way.</p>`}`);
}
function drawRecs() {
  const l = S.plan.recommendations;
  put('recs', html`<h2>Recommendations</h2><div>${l.length ? l.map(e => html`<div class="job"><span><small>${when(e.t)}</small> ${e.text}${e.dueAt ? html` <small>Possible from ${when(e.dueAt, true)}</small>` : ''}</span><span class="row">${e.command && !(e.dueAt > Date.now()) ? btn('ask', e.command, 'Do it') : ''}${btn('ask', 'dismiss ' + e.id, 'Dismiss', { c: 'link' })}</span></div>`) : html`<p>Nothing to recommend right now.</p>`}</div>`);
}
function drawJobs() {
  const p = S.plan, order = (title, text, v, label) => html`<div class="job"><span><b>${title}</b> <small>${text}</small></span>${btn('ask', v, label, { c: 'link' })}</div>`;
  const hits = [...(p.diverts || [])].sort((a, b) => a.until - b.until), brought = new Set(hits.map(x => x.object)), supply = o => (p.deliveries || []).find(x => x.what && x.star === o), drops = (p.deliveries || []).filter(x => !(x.what && brought.has(x.star))), group = (key, title, n, more, body, most = 3) => n ? fold(key, html`<h3>${title}</h3> <b class="n">${n}</b> <small>${more}</small>`, body, n <= most) : '';
  const day = t => new Date(t).toDateString() === new Date().toDateString() ? '' : new Date(t).toLocaleDateString('en-GB', { weekday: 'short' }) + ' ';
  put('jobs', html`<div class="row between"><h2>Orders</h2>${p.on ? btn('ask', 'pause', 'Pause plan') : p.prints.length || p.transports.length || p.devices.some(d => d.afterwards.some(q => q.text === 'Repair')) ? btn('ask', 'resume', 'Resume plan', { c: 'main' }) : ''}</div>
    ${!p.on && p.reason ? html`<p class="err">Paused: ${p.reason}</p>` : p.waiting ? html`<p class="err">${p.waiting}</p>` : ''}
    ${p.clone ? order('Copy your replicant into ' + (p.cloneInto || 'the System Hub'), p.clone, 'cancel replicate', 'Cancel') : ''}
    ${p.hubMove ? order('Move the System Hub to ' + p.hubMove.goal + ' and activate it', p.hubMove.text, 'cancel hub move', 'Cancel') : ''}
    ${(p.observatories || []).map(u => order('Galactic Observatory to ' + u.goal, html`${u.text}${u.until ? html` until ${when(u.until)}` : ''}`, 'cancel observatory to ' + starOf(u.goal), 'Cancel'))}
    ${p.reserve ? order('Reserve of Propulsors', reserveText(p.reserve, p.place), 'cancel reserve', 'Cancel') : ''}
    ${group('hits', 'Asteroids', hits.length, hits.length ? html`next impact ${day(hits[0].until)}${when(hits[0].until)}` : '', () => hits.map(x => { const y = supply(x.object); return order(x.object, html`would hit ${x.target} ${day(x.until)}${when(x.until)}: ${x.text}${y ? '. ' + y.text.replace(/^./, c => c.toUpperCase()) : ''}`, 'cancel divert ' + x.object, 'Cancel'); }))}
    ${(p.requests || []).map(h => order('Request “' + h.title + '” at ' + h.place, h.text, 'cancel complete ' + h.id, 'Leave it'))}
    ${(p.helps || []).map(h => order(h.name + ' completes “' + h.title + '” at ' + h.place, h.text, h.name + ': cancel complete', 'Cancel'))}
    ${(p.departures || []).map(d => order(d.name + ' departs to ' + d.to, 'once its printer is done', d.name + ': stay', 'Stay here'))}
    ${p.departure ? order('Departure to ' + p.departure, 'once the printer is done', 'stay', 'Stay here') : ''}
    ${p.assist ? order('Complete “' + p.assist.title + '” at ' + p.assist.place, 'once your vessel and the materials are there', 'cancel complete', 'Cancel') : ''}
    ${p.scouting ? order('Scouting tour', p.scouting, 'cancel scouting', 'Cancel') : ''}
    ${group('drops', 'Deliveries', drops.length, '', () => drops.map(x => order((x.what ? typeName(x.what) + 's for ' : x.help ? 'Devices for ' : x.beacon ? 'FTL Beacon for ' : 'Drones for ') + x.star, x.text, 'cancel delivery to ' + x.star, 'Cancel')))}
    ${(p.ventures || []).map(k => order('Foothold at ' + k.star + (k.by ? ', set up by ' + k.by : ''), k.text, 'cancel foothold ' + k.star, 'Cancel'))}
    ${(p.footholdQueue || []).map(q => order('Foothold at ' + q.star, q.text, 'cancel foothold ' + q.star, 'Cancel'))}
    ${p.nextFoothold ? order('Next foothold', p.nextFoothold, 'cancel next foothold', 'Cancel') : ''}
    ${p.sol ? order('Trip to Sol', p.sol.text, p.sol.stay ? 'come back from Sol' : 'cancel trip to Sol', p.sol.stay ? 'Come back' : p.sol.away ? 'Stay there' : 'Cancel') : ''}
    ${p.shop ? order('Shopping at Sol', html`${p.shop.text}${p.shop.until ? html` until ${when(p.shop.until)}` : ''}`, 'cancel shopping', 'Cancel') : ''}
    ${p.study ? order('Research at ' + p.study.star, p.study.name + ' ' + p.study.text, 'cancel research', 'Cancel') : ''}
    ${p.hunt ? order('Search for Bill', html`${p.hunt.by}: ${p.hunt.text}${p.hunt.until ? html`${/until$/.test(p.hunt.text) ? '' : ' until'} ${when(p.hunt.until)}` : ''}`, p.hunt.held ? 'go on with the search for Bill' : 'cancel search for Bill', p.hunt.held ? 'Go on' : 'Cancel') : ''}
    ${p.world ? order('Terraforming of ' + p.world.body, html`${p.world.text}${p.world.until ? html` until ${when(p.world.until)}` : ''}`, p.world.held ? 'go on with the terraforming' : 'cancel terraforming', p.world.held ? 'Go on' : 'Cancel') : ''}
    ${p.quest ? order('Expedition for blueprints', html`${p.quest.text}${p.quest.until ? html` until ${when(p.quest.until)}` : ''}`, p.quest.held ? 'go on with the expedition' : 'cancel expedition', p.quest.held ? 'Go on' : 'Cancel') : ''}
    ${p.gift ? order(p.gift.what + ' for ' + p.gift.title, html`${p.gift.text}${p.gift.until ? html` until ${when(p.gift.until)}` : ''}`, 'cancel contribution', 'Cancel') : ''}
    ${p.sim ? order('Simulations', html`${p.sim.text}${p.sim.until ? html` until ${when(p.sim.until)}` : ''}`, p.sim.held ? 'go on with the simulations' : 'cancel simulations', p.sim.held ? 'Go on' : p.sim.running ? 'Give up' : 'Cancel') : ''}
    ${p.tour ? order('Station tour', html`${p.tour.name}: ${p.tour.text}; leading ${num(p.tour.leads)} of ${num(p.tour.of)} stations${p.tour.lacks ? html`, ${num(p.tour.lacks)} jobs missing for the rest` : ''}`, 'cancel station tour', 'Cancel') : ''}
    ${p.jobs ? order('Jobs at ' + p.jobs.station + (p.jobs.done ? ', ' + p.jobs.done + ' done' : ''), html`${p.jobs.text}${p.jobs.until ? html` until ${when(p.jobs.until)}` : ''}${p.jobs.freight ? html`; ${p.jobs.freight}${p.jobs.freightUntil ? html` until ${when(p.jobs.freightUntil)}` : ''}` : ''}`, p.jobs.held ? 'go on with the station jobs' : 'cancel station jobs', p.jobs.held ? 'Go on' : 'Cancel') : ''}
    ${p.trail ? order('Trail “The Long Way Home”', html`${p.trail.text}${p.trail.until ? html` until ${when(p.trail.until)}` : ''}`, 'cancel trail', p.trail.started ? 'Come home' : 'Cancel') : ''}
    ${group('moves', 'Transports', p.transports.length, '', () => p.transports.map(a => html`<div class="job"><span>${a.from} to ${a.to} <small>${[a.remote ? 'automatic supply' : a.upkeep ? 'hub upkeep' : '', a.delivered ? 'delivered ' + a.delivered : ''].filter(Boolean).join(', ')}</small></span><span>${a.open ? a.open + ' to load' : 'last load on the way'}</span></div>`), 5)}
    ${(p.replicants || []).length > 1 ? html`<div><h3>Replicants</h3>${p.replicants.map(r => html`<div class="job"><span><b>${r.name}</b> <small>${[r.prints ?? r.plan ? 'its vessel helps with the print list' : '', r.plan ? '' : r.devices + (r.devices === 1 ? ' device' : ' devices'), r.host ? 'in ' + typeName(r.host.type) + ' ' + r.host.code : ''].filter(Boolean).join(', ')}</small></span><span>${(r.driving ? 'to ' : 'at ') + (r.place || 'an unknown place')}</span></div>`)}</div>` : ''}`);
}
// Defense: asteroids on their way, what pushes them aside, and the Propulsors in reserve
const dangers = () => S.plan.defense.coming.filter(o => o.state === 'pushed' || o.state === 'open');
function drawShield() {
  const d = S.plan.defense, q = d.propulsors, l = dangers(), next = l[0], hit = d.past.filter(o => o.hit).length, weak = l.filter(o => !o.clear).length, tile = (t, v, more, bad) => html`<div class="tile"><small>${t}</small><b>${v}</b><small class="${bad ? 'err' : ''}">${more}</small></div>`;
  put('shield', html`${tile('Next impact', next ? left(new Date(next.until).toISOString()) : 'none', next ? html`${next.target} at ${when(next.until)}` : 'nothing is on its way')}${tile('Asteroids to divert', l.length, l.length ? weak ? weak + ' not pushed hard enough yet' : 'all off course before the impact' : 'all clear', weak)}${tile('Propulsors at work', q.pushing, q.going ? q.going + ' more on the way there' : 'none on the way there')}${tile('Ready at the base', q.base, d.reserve ? 'reserve of ' + d.reserve.n : 'no reserve ordered')}${tile('Being printed', q.printing, q.listed ? q.listed + ' more on the print list' : 'none on the print list')}${tile('Diverted so far', d.past.length - hit, hit ? counted(hit, 'impact') : 'no impact', hit)}`);
}
function drawThreats() {
  const d = S.plan.defense, l = dangers(), safe = d.coming.filter(o => o.state === 'safe'), far = d.coming.filter(o => o.state === 'far'), line = (o, more) => html`<div class="job"><span><b>${o.object}</b> <small>${o.target}${o.size ? ', ' + o.size : ''}${more || ''}</small></span><span><small>${when(o.until)}</small></span></div>`, head = ['Asteroid', 'Impact', 'Pushed aside', 'Propulsors', 'What happens'];
  put('threats', html`<h2>On their way <small>${l.length}</small></h2>${l.length ? html`<div class="wide"><table class="rocks"><thead><tr>${head.map(t => html`<th>${t}</th>`)}<th></th></tr></thead><tbody>${l.map(o => { const done = Math.max(0, 100 - o.likely), called = o.text === 'you leave it alone';
    return html`<tr><th><button class="link" data-a="chart" data-v="${o.star}">${o.object}</button><small>hits ${o.target}</small><small>${[o.size, o.made].filter(Boolean).join(', ')}</small></th><td><b>${left(new Date(o.until).toISOString())}</b><small>${when(o.until)}</small></td>
      <td class="push"><span>${o.likely}% to hit</span><div class="bar"><i style="width:${done}%"></i></div><small>${o.clear ? html`clear by ${when(o.clear, true)}` : o.pushing ? html`<em>too slow so far</em>` : html`<em>nobody pushes yet</em>`}</small></td>
      <td><b>${o.pushing}</b><small>${[o.there > o.pushing ? o.there - o.pushing + ' waiting' : '', o.coming ? o.coming + ' on the way' : '', o.open ? o.open + ' missing' : ''].filter(Boolean).join(', ')}</small></td><td>${o.state === 'open' ? html`<span class="state bad">Open</span> ` : ''}${o.text}</td>
      <td>${o.state === 'pushed' ? btn('ask', 'cancel divert ' + o.object, 'Leave alone', { c: 'link' }) : o.state === 'open' && (called || !(S.plan.auto.find(a => /^auto asteroids/.test(a.command)) || {}).on) ? btn('ask', 'divert ' + o.object, 'Divert') : ''}</td></tr>`; })}</tbody></table></div>` : html`<p>No asteroid threatens a planet in your systems, as far as your star maps show.</p>`}
    ${safe.length ? fold('rocks-safe', html`<b>Off their course</b> <b class="n">${safe.length}</b> <small>your planets are safe from them</small>`, () => safe.map(o => line(o, o.there ? ', ' + counted(o.there, 'Propulsor') + ' there' : ''))) : ''}
    ${far.length ? fold('rocks-far', html`<b>In systems without a relay of yours</b> <b class="n">${far.length}</b> <small>nothing of yours is there</small>`, () => far.map(o => line(o, ', ' + o.likely + '% to hit'))) : ''}`);
}
function drawPushers() {
  const p = S.plan, d = p.defense, q = d.propulsors, e = d.each, switches = p.auto.filter(a => /^auto (asteroids|reserve)/.test(a.command)), row = (t, n, more) => n ? html`<div class="job"><span>${t} <small>${more || ''}</small></span><b>${n}</b></div>` : '';
  put('pushers', html`<h2>Propulsors <small>${q.total}</small></h2><div>${row('Pushing', q.pushing)}${row('At an asteroid', q.there, 'switched off or done')}${row('On the way to an asteroid', q.going)}${row('Ready at the base', q.base, d.base)}${row('Elsewhere', q.total - q.pushing - q.there - q.going - q.base, 'on the way home or in another system')}${row('Being printed', q.printing)}${row('On the print list', q.listed)}</div>
    ${d.reserve ? html`<p>${reserveText(d.reserve, d.base)}</p>` : html`<p>No reserve is ordered. What the plan prints goes straight to an asteroid.</p>`}
    ${e ? html`<div class="row">${[5, 10, 20].map(n => btn('ask', 'build ' + n + ' propulsors', 'Print ' + n + ' more', { off: e.affordable < n }))}${d.reserve ? btn('ask', 'cancel reserve', 'Cancel reserve', { c: 'link' }) : ''}</div><small>Each takes ${RES.filter(r => e.cost[r] > 0).map(r => num(e.cost[r]) + ' ' + RES_NAME[r]).join(', ')}${e.seconds ? ' and ' + span(e.seconds) : ''}. Your stock is enough for ${num(e.affordable)}.</small>` : html`<small>The blueprint of the Propulsor is not known yet.</small>`}
    ${switches.map(a => html`<div class="autom"><button class="switch" data-a="ask" data-v="${a.command}" role="switch" aria-checked="${!!a.on}">${words(a.command.replace(/ (on|off)$/, ''))}</button><small>${a.text}</small></div>`)}`);
}
function drawFended() {
  const l = S.plan.defense.past; $('fended').hidden = !l.length; put('fended', html`<h2>How it ended <small>${l.length}</small></h2><div class="scrolly">${l.map(o => html`<div class="job"><span><b>${o.object}</b> <small>${o.hit ? 'hit' : 'missed'} ${o.target}${o.size ? ', ' + o.size : ''}</small></span><span>${o.hit ? html`<span class="state bad">Impact</span>` : html`<span class="state ok">Diverted</span>`} <small>${new Date(o.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${when(o.at)}</small></span></div>`)}</div>`);
}
// --- Terraforming: the planet that is being made fit for humans, or the last one that was
const worldNow = () => (S.plan.terraforming || [])[0] || null, dayTime = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ', ' + clock(t), stamp = t => Date.now() - t < 20 * 3600000 ? clock(t) : dayTime(t);
const kindsText = l => l.map(x => x.n > 1 ? x.n + ' ' + typeName(x.type) + 's' : typeName(x.type)).join(', ');
function drawPlanet() {
  const w = worldNow(), tile = (t, v, more, bad) => html`<div class="tile"><small>${t}</small><b>${v}</b><small class="${bad ? 'err' : ''}">${more}</small></div>`; $('planet').classList.toggle('none', !w);
  if (!w) return put('planet', html`<h2>Terraforming</h2><p>No planet is being terraformed. “NAME: terraform PLANET” orders one: a Survey Drone measures it, the base prints the devices, and a replicant with a vessel steers them on site.</p>`);
  const n = w.readings.length, wrong = w.readings.filter(x => !x.right), slow = Math.max(0, ...wrong.map(x => x.eta || 0)), next = w.steps.find(x => x.now) || {};
  put('planet', html`<div class="tile world">${glyph({ kind: 'planet', type: w.type || '' })}<span><b>${w.body}</b><small>${[w.type, w.gravity === null ? '' : w.gravity.toFixed(2) + ' g', w.moons ? counted(w.moons, 'moon') : ''].filter(Boolean).join(', ')}</small></span></div>
    ${tile('Suits humans', n ? w.right + ' of ' + n : 'not known yet', !n ? 'the planet is not measured yet' : wrong.length ? 'not yet: ' + wrong.map(x => READINGS[x.key][0].toLowerCase()).join(', ') : 'all readings are right', wrong.length)}
    ${w.done ? tile('Finished', new Date(w.done).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), 'at ' + clock(w.done)) : tile('Next step', next.until ? left(new Date(next.until).toISOString()) : slow ? span(slow / 1000) : next.text ? 'under way' : 'done', next.until ? html`${next.text}, at ${when(next.until)}` : slow ? 'until all is right at this pace' : next.text || '')}
    ${tile('Reports so far', num(w.ticks), w.tick ? 'one every ' + span(w.tick / 1000) : w.ticks ? 'until it was finished' : 'none yet')}${tile('Last report', w.seen ? clock(w.seen) : 'none', w.seen && !w.done && Date.now() - w.seen > Math.max(1800000, 4 * (w.tick || 0)) ? 'the monitor is silent' : w.watched ? 'the Terraform Monitor reports' : 'no monitor there yet', w.seen && !w.done && Date.now() - w.seen > Math.max(1800000, 4 * (w.tick || 0)))}
    ${tile('Steered by', w.by || 'nobody', w.since ? (w.done ? 'took ' + span((w.done - w.since) / 1000) : 'since ' + stamp(w.since)) : '')}`);
}
function drawSteps() {
  const w = worldNow(); $('steps').hidden = !w || !w.steps.length; if ($('steps').hidden) return;
  put('steps', html`<ol class="stages">${w.steps.map(x => html`<li class="${x.done ? 'did' : x.now ? 'now' : ''}" ${x.now ? html`aria-current="step"` : ''}><b>${x.text}</b><small>${x.done ? 'done' : x.until ? html`${when(x.until)}` : x.now ? 'now' : 'later'}</small></li>`)}</ol>
    <div class="job"><span>${w.text.replace(/^./, c => c.toUpperCase())}${w.until ? html` <small>until ${when(w.until)}</small>` : ''}</span><span>${w.held ? btn('ask', 'go on with the terraforming', 'Try again') : ''} ${w.ending ? '' : btn('ask', 'cancel terraforming', 'Cancel', { c: 'link', sure: true })}</span></div>
    ${w.anomaly || w.warnings.length ? html`<p class="warned"><b>The monitor warns:</b> ${[...(w.anomaly && !w.warnings.some(x => x.includes(w.anomaly.label)) ? [w.anomaly.label + (w.anomaly.severity ? ', ' + w.anomaly.severity : '') + (w.anomaly.ahead ? ', in ' + counted(w.anomaly.ahead, 'report') : '')] : []), ...w.warnings].join('. ')}</p>` : ''}`);
}
// Each reading by itself, because every one has its own scale. The green band is where it has to be.
const plots = new Map();
function gauge(w, x, i) {
  const g = plot(w.course, i, { ...x, seen: w.seen }, w.seen || Date.now()), name = READINGS[x.key][0], v = verdict(x); plots.set(x.key, g);
  return html`<article class="gauge" data-gauge="${x.key}"><header><h3>${name}</h3><span class="state ${x.right ? 'ok' : x.flood ? '' : 'bad'}">${v}</span></header>
    <p><b>${reads(x.key, x.value)}</b> <small>needs ${goalText(x.key, x.range)}</small></p>
    ${g ? html`<div class="plot" tabindex="0" role="img" aria-label="${name}, course since ${stamp(g.from)}: now ${reads(x.key, x.value)}, lowest ${reads(x.key, x.least)}, highest ${reads(x.key, x.most)}, needs ${goalText(x.key, x.range)}">
      <i class="band" style="top:${g.high}%;height:${Math.round((g.low - g.high) * 100) / 100}%"></i><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="${g.line}" vector-effect="non-scaling-stroke"/></svg><i class="spot" style="left:${g.last.x}%;top:${g.last.y}%"></i>
      ${g.low - g.high < 28 ? html`<small class="mid" style="top:${(g.high + g.low) / 2}%">${x.range.join(' to ')}</small>` : html`<small style="top:${g.high}%">${x.range[1]}</small><small class="below" style="top:${g.low}%">${x.range[0]}</small>`}<i class="cross" hidden></i><i class="spot at" hidden></i><output hidden></output></div>
      <div class="axis"><small>${stamp(g.from)}</small><small>${clock(g.to)}</small></div>` : html`<p><small>No report yet.</small></p>`}
    <small>${[drift(x), x.eta ? 'right in about ' + span(x.eta / 1000) : x.flood ? 'the ocean calms the crust' : '', x.before !== null && x.before !== undefined ? 'was ' + reads(x.key, x.before) + ' at first' : ''].filter(Boolean).join(', ')}</small></article>`;
}
function drawGauges() {
  const w = worldNow(); $('gauges').hidden = !w || !w.readings.length; if ($('gauges').hidden) return; plots.clear();
  put('gauges', html`<h2>Readings <small><i class="key"></i> where humans can live</small></h2><div class="gauges">${w.readings.map((x, i) => gauge(w, x, i))}</div>
    ${fold('readings', html`<b>As a table</b>`, () => html`<div class="wide"><table class="ranks"><thead><tr><th>Reading</th>${['Now', 'Needs', 'At first', 'Lowest', 'Highest', 'Per report'].map(t => html`<th>${t}</th>`)}</tr></thead><tbody>${w.readings.map(x => html`<tr><th>${READINGS[x.key][0]}</th><td>${reads(x.key, x.value)}</td><td>${goalText(x.key, x.range)}</td><td>${reads(x.key, x.before)}</td><td>${reads(x.key, x.least)}</td><td>${reads(x.key, x.most)}</td><td>${drift(x).replace(' per report', '')}</td></tr>`)}</tbody></table></div>${w.course.length ? html`<small>Lowest and highest since ${stamp(w.course[0][0])}.</small>` : ''}`)}`); hover();
}
// Pointing at a line shows what it was then, with the arrow keys too. The page draws the tab again with every report, so where you point is remembered.
let pointed = null; function hover() {
  for (const el of document.querySelectorAll('.gauge .plot')) {
    const key = el.closest('.gauge').dataset.gauge, g = plots.get(key), on = pointed && g && tabNow() === 'terraforming', [cross, spot, out] = [el.querySelector('.cross'), el.querySelector('.at'), el.querySelector('output')]; for (const x of [cross, spot, out]) x.hidden = !on; if (!on) continue;
    const q = nearest(g.points, pointed.x); cross.style.left = spot.style.left = q.x + '%'; spot.style.top = q.y + '%'; out.replaceChildren(Object.assign(document.createElement('b'), { textContent: reads(key, q.v) }), ' ' + stamp(q.t)); out.style.left = q.x + '%'; out.className = q.x > 50 ? 'before' : '';
  }
}
$('gauges').addEventListener('pointermove', e => { const el = e.target.closest('.plot'); if (!el) { if (pointed) { pointed = null; hover(); } return; } const b = el.getBoundingClientRect(); pointed = { x: (e.clientX - b.left) / b.width * 100 }; hover(); });
$('gauges').addEventListener('pointerleave', () => { pointed = null; hover(); });
$('gauges').addEventListener('focusout', () => { pointed = null; hover(); });
$('gauges').addEventListener('keydown', e => { const el = e.target.closest('.plot'), step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!el || !step) return; e.preventDefault(); const g = plots.get(el.closest('.gauge').dataset.gauge), i = g.points.indexOf(nearest(g.points, pointed ? pointed.x : 100)); pointed = { x: g.points[Math.max(0, Math.min(g.points.length - 1, pointed ? i + step : i))].x }; hover(); });
function drawCrew() {
  const w = worldNow(); $('crew').hidden = !w; if (!w) return; const busy = w.crew.filter(x => x.share !== null), other = w.crew.filter(x => x.share === null);
  put('crew', html`<h2>Devices there <small>${w.crew.reduce((a, x) => a + x.n, 0)}</small></h2>${busy.length ? html`<div>${busy.map(x => html`<div class="job"><span>${x.n > 1 ? x.n + ' × ' : ''}${typeName(x.type)} <small>${x.on ? (x.up ? 'raises ' : 'lowers ') + READINGS[x.moves][0].toLowerCase() : 'switched off for now'}${x.worn < 90 ? ', worn, ' + num(x.worn) + '%' : ''}</small></span><b>${x.on ? Math.max(1, Math.round(x.share * 100)) + '%' : 'off'}</b><div class="bar"><i style="width:${Math.round(x.share * 100)}%"></i></div></div>`)}</div>` : html`<p>Nothing is there yet.</p>`}
    ${other.length || w.keepers ? html`<p><small>${[kindsText(other), w.keepers ? kindsText([{ type: 'maintenance_drone', n: w.keepers }]) + ' in the system for repairs' : ''].filter(Boolean).join('. ')}.</small></p>` : ''}`);
}
function drawLifts() {
  const w = worldNow(); $('lifts').hidden = !w || !w.lifts.length; if ($('lifts').hidden) return;
  put('lifts', html`<h2>Carriers <small>${w.lifts.length}</small></h2><div>${w.lifts.map(x => html`<div class="job"><span><b>${typeName(x.type)}</b> <small>${x.code}${x.load.length ? ', carries ' + kindsText(x.load) : ', empty'}</small></span><span>${x.to ? html`to ${x.to}, ${when(x.until || Date.now())}` : 'at ' + (x.at || 'an unknown place')}</span></div>`)}</div>`);
}
function drawEarlier() {
  const l = (S.plan.terraforming || []).slice(1); $('earlier').hidden = !l.length; if (l.length) put('earlier', html`<h2>Done before <small>${l.length}</small></h2><div>${l.map(w => html`<div class="job"><span><b>${w.body}</b> <small>${w.ticks ? counted(w.ticks, 'report') : ''}</small></span><span>${w.done ? dayTime(w.done) : ''}</span></div>`)}</div>`);
}
// --- Leaderboards: fetched when the tab opens and at most once an hour; the service answers from its memory and asks the game server after six hours
async function askBoards() {
  const me = S; S.asking = true; S.boardsErr = '';
  try { const b = await api.boards(); if (me === S) { S.boards = b; S.boardsAt = Date.now(); } } catch (e) { if (me !== S) return; if (e.locked || e.status === 401) fail(e); S.boardsErr = e.message === 'Failed to fetch' ? 'The Control Room does not answer.' : e.message; }
  if (me === S) { S.asking = false; if (tabNow() === 'leaderboards') draw(); }
}
const board = (list, head, cells) => html`<div class="wide"><table class="ranks"><thead><tr><th></th>${head.map(t => html`<th>${t}</th>`)}</tr></thead><tbody>${list.map(x => html`<tr class="${x.mine ? 'mine' : ''}"><td>${x.rank}</td><th>${x.name}${x.mine ? html` <small>you</small>` : ''}</th>${cells(x).map(c => html`<td>${c}</td>`)}</tr>`)}</tbody></table></div>`;
const day = t => t ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
// What stands in a column while there is nothing to show yet, or if the server left something out
const gap = failed => !S.boards ? S.boardsErr ? html`<p class="err">${S.boardsErr}</p><div class="row">${btn('boards', '', 'Try again')}</div>` : html`<p><small>Asking the game server …</small></p>` : S.boards.failed[failed] ? html`<p class="err">The game server did not send everything here.</p><div class="row">${btn('boards', '', 'Try again')}</div>` : '';
function drawRuns() {
  if (!S.asking && !S.boardsErr && !(Date.now() - S.boardsAt < 3600000)) askBoards();
  const b = S.boards, l = b ? b.simulations : [];
  put('runs', html`<h2>Simulations <small>fastest time</small></h2>${gap('simulations')}${l.map(x => html`<div><h3>${x.name} <small>finished ${x.finished === 1 ? 'once' : num(x.finished) + ' times'}</small></h3>${board(x.entries, ['Replicant', 'Time', 'Finished'], e => [stopwatch(e.seconds), day(e.at)])}${x.entries.some(e => e.mine) ? '' : html`<p>${x.best ? 'Your best time is ' + stopwatch(x.best) + ', the list shows the ten fastest.' : 'You have not finished this one yet.'}</p>`}</div>`)}
    ${b && b.untried.length ? html`<p>Nobody has finished ${b.untried.join(', ')} yet.</p>` : ''}${b ? html`<small>A simulation starts at the replicant interface of a datacentre. Each player counts once per simulation.</small>` : ''}`);
}
function drawJobbers() {
  const b = S.boards; $('jobbers').hidden = !b; if (!b) return; const l = b.helpers, busy = b.stations.filter(x => x.entries.length), idle = b.stations.filter(x => x.known && !x.entries.length);
  put('jobbers', html`<h2>Colony stations <small>completed jobs</small></h2>${gap('stations')}${l.length ? board(l, ['Replicant', 'Jobs', 'Stations'], e => [num(e.jobs), e.stations]) : ''}${!l.some(e => e.mine) ? html`<p>None of your replicants has completed a job yet.</p>` : ''}
    ${busy.length ? html`<div><h3>By station</h3>${busy.map(x => fold('station-' + x.slug, html`<b>${x.name}</b> <small>${x.star}, ${x.entries[0].name} leads with ${num(x.entries[0].jobs)}</small>`, () => board(x.entries, ['Replicant', 'Jobs'], e => [num(e.jobs)])))}</div>` : ''}${idle.length ? html`<p>Nobody has helped ${idle.map(x => x.name).join(', ')} yet.</p>` : ''}`);
}
function drawBuilders() {
  const b = S.boards; $('builders').hidden = !b; if (!b) return; const l = b.megastructures;
  put('builders', html`<h2>Megastructures <small>contributed value</small></h2>${gap('megastructures')}${l.length ? board(l, ['Player', 'Value', 'Contributions'], e => [num(e.value), num(e.times)]) : !b.failed.megastructures ? html`<p>Nobody has contributed anything yet.</p>` : ''}${l.length && !l.some(e => e.mine) ? html`<p>You are not on this list yet. Players get on it by giving devices to a megastructure.</p>` : ''}
    <small>The game has no ranking by experience. The Control Room asks for these lists only while this tab is open, and for each at most every six hours.</small>`);
}
// Each automation with what it does. A click switches it.
function drawAuto() {
  const p = S.plan; put('auto', html`<h2>Automatic${p.on ? '' : html` <small>waits while the plan is paused</small>`}</h2><div>${p.auto.map(a => html`<div class="autom"><button class="switch" data-a="ask" data-v="${a.command}" role="switch" aria-checked="${!!a.on}">${words(a.command.replace(/ (on|off)$/, ''))}</button><small>${a.text}</small></div>`)}</div>${p.awake ? html`<small>Your Mac stays awake while the plan has work.</small>` : ''}`);
}
function drawQueue() {
  const p = S.plan; $('queue').hidden = !p; if (!p) return; const full = p.prints.length || p.ongoing.length;
  put('queue', html`<h2>Printer queue</h2><div>
      ${p.ongoing.map(l => html`<div class="job"><span><b>${typeName(l.type)}</b> <small>${l.where || ''}</small></span><span>until ${when(l.until)}</span><div class="bar"><i data-t0="${l.from}" data-t1="${l.until}" style="width:0"></i></div></div>`)}
      ${printRuns(p.prints).map(d => html`<div class="job"><span><b>${d.count ? d.count + ' × ' : ''}${typeName(d.type)}</b> <small>${[d.where, d.from ? '' : d.reason.replace(/^./, c => c.toLowerCase()), d.status === 'planned' ? '' : d.status].filter(Boolean).join(', ')}</small></span><span>${d.from ? html`${when(d.from, true)} to ${when(d.until, true)}` : ''}</span></div>`)}
      ${full ? '' : html`<p><small>Nothing to print. Type “print mining drone” to add something.</small></p>`}</div>
    ${(p.goals || []).length > 1 ? html`<div><h3>Goals</h3>${p.goals.map((z, i) => html`<div class="job"><span><b>${typeName(z.type)}</b> <small>${z.isPrinting ? html`Being printed until ${when(z.isPrinting)}` : z.missing ? (i ? 'With the goals above, still missing: ' : 'Still missing: ') + z.missing : 'All materials are here'}</small></span></div>`)}</div>` : ''}
    <small>Times with ~ are estimates.</small>`);
}
function draw() {
  if (!S || !S.me) return; const now = tabNow(); $('prompt').hidden = !S.plan; drawTabs(); drawHead(); drawSum(); drawAnswer();
  for (const part of TABS.find(([k]) => k === now)[2]()) part(); tick();
}
function tick() {
  const now = Date.now(); let over = false;
  document.querySelectorAll('[data-t0]').forEach(el => { const f = Math.min(1, Math.max(0, (now - el.dataset.t0) / (el.dataset.t1 - el.dataset.t0))); if (el.dataset.from) el.style.left = +el.dataset.from + (el.dataset.to - el.dataset.from) * f + '%'; else el.style.width = f * 100 + '%'; });
  document.querySelectorAll('[data-left]').forEach(el => { const s = (el.dataset.left - now) / 1000; el.textContent = s > 0 ? span(s) : 'any moment'; if (s < -1 && s > -4) over = true; });
  if (over) want('rep', 'devs', 'plan');
}

// --- Signing in ----------------------------------------------------------
async function start() {
  await load('rep'); // the place first, everything else depends on it
  await load('devs', 'inv', 'bps', 'tut', 'msgs', 'log', 'plan');
}
function listen() { if (stop) stop(); stop = api.stream(onEvent, st => { if (S) { S.link = st; if (S.me) drawHead(); } }); }
// Home Assistant renews its login by itself within a minute, for example after the computer slept. Until then the page waits, and then it goes on where it was.
let locked = false;
async function unlock() {
  if (locked) return; const me = S; locked = true; S.link = 'offline'; if (S.me) drawHead(); say('Home Assistant is renewing the login. This page goes on by itself.', true);
  try {
    for (let n = 0; ; n++) { await new Promise(r => setTimeout(r, Math.min(15, 2 + n) * 1000)); if (S !== me) return; const r = await fetch(ROOT + '/state/status', { headers: { 'X-Control-Room': '1' }, cache: 'no-store' }).catch(() => null); if (r && r.ok) break; }
  } finally { locked = false; }
  say(''); listen(); await start();
}
async function enter(a) {
  api = a; S = fresh(); if (a.local) S.pin = a.pin; Object.keys(cache).forEach(k => delete cache[k]);
  await LOAD.me();
  $('login').hidden = true; $('app').hidden = false;
  if (!S.code) { say('This account has no replicant yet.', true); draw(); return; }
  listen();
  timers = [setInterval(tick, 1000), setInterval(() => want('rep', 'devs', 'inv', 'plan'), 20000), setInterval(() => want('tut', 'me'), 90000)];
  await start();
}
function quit() { if (stop) stop(); timers.forEach(clearInterval); stop = null; api = null; S = null; due.clear(); say(''); }
function leave(msg) {
  quit(); if (local) return home();
  store.set(localStorage, KEY, null); store.set(sessionStorage, KEY, null);
  $('app').hidden = true; $('login').hidden = false; $('loginerr').textContent = msg || ''; $('key').value = '';
}
async function connect(key) {
  $('loginerr').textContent = '';
  try { await enter(createApi(key, { onUnread: n => { if (S && S.unread !== n) { S.unread = n; want('msgs'); } } })); return true; }
  catch (e) { leave(e.status === 401 || e.status === 403 ? 'The API key was not accepted.' : 'No connection: ' + e.message); return false; }
}
$('connect').addEventListener('submit', async e => {
  e.preventDefault(); const key = $('key').value.trim(), keep = $('keep').checked;
  if (key && await connect(key)) { store.set(keep ? localStorage : sessionStorage, KEY, key); $('key').value = ''; }
});
const practice = () => enter(createDemo({ onUnread: n => { if (S) S.unread = n; } })).catch(fail);
$('demo').addEventListener('click', practice);
$('raw').addEventListener('submit', async e => {
  e.preventDefault(); const out = $('rawout'), m = $('rawm').value, p = '/' + $('rawp').value.trim().replace(/^\/?(v1\/)?/, '');
  try { const b = $('rawb').value.trim(); out.textContent = 'Running …'; const r = m === 'GET' ? await api.get(p) : await api[m === 'POST' ? 'post' : 'patch'](p, b ? JSON.parse(b) : {}); out.textContent = JSON.stringify(r, null, 2); if (m !== 'GET') want('rep', 'devs', 'inv'); }
  catch (x) { out.textContent = x instanceof SyntaxError ? 'The body is not valid JSON.' : x.message; }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && S) want('rep', 'devs', 'inv', 'msgs'); });
// Local service: no key in the browser, memory shared with the command line. In Home Assistant the page lies below a longer address, so the service is found relative to the page.
const ROOT = new URL('.', location.href).href.replace(/\/$/, '');
async function home() {
  const headers = { 'X-Control-Room': '1' };
  let st = null;
  try { const r = await fetch(ROOT + '/state/status', { headers }); if (r.ok) st = await r.json(); } catch { /* opened without the service */ }
  if (!st || st.service !== 'control-room') { local = false; return false; }
  local = true; store.set(localStorage, KEY, null); store.set(sessionStorage, KEY, null);
  const a = createApi(null, { base: ROOT, headers });
  const goal = v => fetch(ROOT + '/state/goal', { method: 'POST', headers, body: JSON.stringify({ device_type: v }) });
  const file = async path => { const r = await fetch(ROOT + path, { headers, cache: 'no-store' }); if (!r.ok) throw new Error(((await r.json().catch(() => null)) || {}).error || 'Error ' + r.status); return r.arrayBuffer(); };
  const json = async r => { const x = await r.json().catch(() => null); if (!r.ok || !x) throw Object.assign(new Error((x && x.error) || 'Error ' + r.status), { status: r.status, locked: lockedOut(r.status, x) }); return x; };
  const plan = () => fetch(ROOT + '/state/plan', { headers }).then(json), boards = () => fetch(ROOT + '/state/leaderboards', { headers }).then(json), ask = (text, ok) => fetch(ROOT + '/state/prompt', { method: 'POST', headers, body: JSON.stringify({ text, ok }) }).then(json);
  try { await enter({ ...a, local: true, pin: st.goal, goal, plan, boards, ask, file }); }
  catch (e) { quit(); $('app').hidden = true; $('login').hidden = false; $('loginerr').textContent = 'The game server does not answer: ' + e.message; }
  return true;
}
if (!await home()) { const saved = store.get(sessionStorage, KEY) || store.get(localStorage, KEY); if (saved) connect(saved); }
