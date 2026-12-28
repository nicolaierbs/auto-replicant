import { createApi } from './api.js';
import { createDemo } from './demo.js';
import { layout } from './star-chart.js';
import { isPrinting, RES, RES_NAME, LEVEL, items, inventory, everywhere, total, stations, stationOf, starOf, rates, shortfall, eta, distribute, commands, fleet, typeName, printRuns, reserveText } from './model.js';

const $ = id => document.getElementById(id);
const KEY = 'control-room.key', PIN = 'control-room.goal';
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
const fresh = () => ({ me: null, code: null, rep: null, host: null, sys: null, sysState: 'loading', view: null, viewSys: null, loc: null, place: null, devs: [], inv: {}, hist: [], bps: [], tut: null, msgs: [], log: [], stars: null, sel: new Set(), link: 'connecting', pin: store.get(localStorage, PIN), route: null, mineRes: 'structural', unread: 0, seenLoc: null, plan: null, ask: null });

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
    const l = await pages('/devices?limit=100&replicant_code=' + enc(S.code), 'devices'), h = S.rep && S.rep.hosted_device_code;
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
  S.log.unshift(e); S.log.length = Math.min(S.log.length, 60); drawLog();
  want('plan', ...(BY_EVENT[(e.category || e.event || '').split('.')[0]] || ['devs']));
}

// --- Acting --------------------------------------------------------------
function say(text, bad) { const n = $('note'); n.innerHTML = text ? html`<p class="${bad ? 'bad' : ''}"><span>${text}</span><button data-a="quiet">Close</button></p>`.s : ''; clearTimeout(say.t); if (text && !bad) say.t = setTimeout(() => say(''), 5000); }
function fail(e) { if (e.status === 401) { leave('The API key was not accepted.'); return; } say(e.message === 'Failed to fetch' ? 'The game server cannot be reached right now.' : e.message, true); }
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
  leave: () => leave(),
  view: v => {
    const own = v === starOf(here()) || !v; S.view = own ? null : v; S.viewSys = null; S.route = null; S.shown = null; S.loc = own ? here() : null; draw();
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
  no: () => { S.ask = null; drawAsk(); }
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
document.addEventListener('change', e => {
  if (!S) return;
  if (e.target.dataset.dev) { e.target.checked ? S.sel.add(e.target.dataset.dev) : S.sel.delete(e.target.dataset.dev); draw(); }
  if (e.target.id === 'mineres') S.mineRes = e.target.value;
  if (e.target.id === 'who') { const m = S.me; S.log = []; Object.assign(S, fresh(), { me: m, code: e.target.value, link: S.link }); start(); }
});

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
  const mark = inside && (f.id ? '#' + CSS.escape(f.id) : f.dataset.a ? '[data-a="' + CSS.escape(f.dataset.a) + '"][data-v="' + CSS.escape(f.dataset.v || '') + '"]' : f.dataset.dev ? '[data-dev="' + CSS.escape(f.dataset.dev) + '"]' : null);
  const sc = [...el.querySelectorAll('.track,.scrolly')].map(x => [x.scrollLeft, x.scrollTop]);
  el.innerHTML = cache[id] = h.s;
  el.querySelectorAll('.track,.scrolly').forEach((x, i) => { if (sc[i]) [x.scrollLeft, x.scrollTop] = sc[i]; });
  if (mark) { const n = el.querySelector(mark); if (n) n.focus({ preventScroll: true }); }
}
const btn = (a, v, t, o = {}) => html`<button data-a="${a}" data-v="${v ?? ''}" class="${o.c || ''}" ${o.off ? html`disabled` : ''} ${o.sure ? html`data-sure="1"` : ''}>${t}</button>`;
const prog = (a, b) => a && b ? html`<div class="bar"><i data-t0="${Date.parse(a)}" data-t1="${Date.parse(b)}" style="width:0"></i></div>` : '';
const left = t => t ? html`<span data-left="${Date.parse(t)}"></span>` : '';

const FACE = [[/lava|molten/i, '#d8432b', '#7c1f16'], [/ocean|water/i, '#2f86d6', '#16508f'], [/gas/i, '#e2a765', '#a9682f'], [/ice/i, '#69c3cf', '#2c7f92'], [/frozen/i, '#cfe3ee', '#8aa9bd'], [/garden|earth/i, '#4d9a58', '#275e35'], [/terr/i, '#c98f5e', '#85532f'], [/desert|arid/i, '#dbb06a', '#a2763a'], [/belt/i, '#a59b8f', '#6b6258'], [/./, '#a79d95', '#6d645d']];
const SUN = { red: '#e8502e', orange: '#ff9330', yellow: '#ffcf33', white: '#f1f3f8', blue: '#73a8ff' };
function glyph(s) {
  if (s.kind === 'star') return html`<svg viewBox="0 0 90 90"><circle cx="45" cy="45" r="42" fill="${SUN[String(s.color || '').toLowerCase()] || '#ffb52e'}" stroke="var(--ink)" stroke-width="5"/><path d="M20 32a29 29 0 0 1 18-14" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".7"/></svg>`;
  if (s.kind !== 'planet') return html`<svg viewBox="0 0 90 90"><rect x="14" y="25" width="62" height="40" rx="20" fill="var(--bg)" stroke="var(--ink)" stroke-width="5"/>${[[29, 40, 5], [42, 50, 6], [54, 38, 5], [62, 51, 4], [32, 53, 3], [45, 36, 3]].map(([x, y, r]) => html`<circle cx="${x}" cy="${y}" r="${r}" fill="${s.kind === 'belt' ? '#8c8176' : '#7fb6cf'}"/>`)}</svg>`;
  const [, a, b] = FACE.find(f => f[0].test(s.type)), r = /gas/i.test(s.type) ? 33 : /giant/i.test(s.type) ? 28 : 20;
  return html`<svg viewBox="0 0 90 90"><circle cx="45" cy="45" r="${r}" fill="${a}"/><path d="M45 ${45 - r}a${r} ${r} 0 0 1 0 ${2 * r}a${r * 1.5} ${r * 1.5} 0 0 0 0 ${-2 * r}" fill="${b}"/><circle cx="45" cy="45" r="${r}" fill="none" stroke="var(--ink)" stroke-width="5"/></svg>`;
}
function drawHead() {
  const m = S.me, r = S.rep || {}, reps = m.replicants || [];
  put('head', html`<strong>Control Room</strong>
    ${reps.length > 1 ? html`<select id="who" aria-label="Replicant">${reps.map(x => html`<option value="${x.replicant_code}" ${x.replicant_code === S.code ? html`selected` : ''}>${x.name}</option>`)}</select>` : html`<span class="stat"><b>${r.name || m.name}</b></span>`}
    <span class="stat">${r.travel ? html`travelling, ${left(r.travel.arrives_at)}` : html`at <b>${r.location || 'unknown'}</b>`}${S.host && S.host.device_type !== 'heaven_vessel' ? ', in a ' + home_() : ''}</span>
    <span class="stat"><b>${num(m.experience_points_total || 0)}</b> XP</span>
    <span class="end"><span class="stat"><i class="dot ${S.link === 'live' ? '' : 'off'}"></i>${api.demo ? 'Practice mode' : S.link === 'live' ? 'Live' : S.link}</span>${api.local ? '' : btn('leave', '', api.demo ? 'Exit' : 'Sign out')}</span>`);
}
// At the very top: all systems with an FTL Relay of ours or a running System Hub, plus the base and what is being set up
function drawHolds() {
  const l = (S.plan || {}).footholds || [], places = ((S.plan || {}).deposits || {}).places || []; $('holds').hidden = !l.length; if (!l.length) return;
  put('holds', html`<h2>Footholds</h2><div class="holds">${l.map(x => {
    const there = places.filter(o => starOf(o.place) === x.star), n = there.reduce((a, o) => a + o.sites.length, 0), searching = there.reduce((a, o) => a + o.searching, 0);
    return html`<button class="hold" data-a="view" data-v="${x.star}" aria-pressed="${(S.view || starOf(here())) === x.star}" title="Show ${x.star} on the map"><span><b>${x.star}</b> <small>${[x.planned ? 'being set up' : x.base ? 'home base' : 'foothold', x.who.length ? x.who.join(', ') + (x.who.length > 1 ? ' are here' : ' is here') : '', x.contact ? '' : 'out of control range'].filter(Boolean).join(', ')}</small></span>
      ${x.planned ? html`<span>${x.planned.replace(/^next: /, 'Next: ').replace(/^./, c => c.toUpperCase())}</span>` : ''}
      ${x.miner ? html`<span><b>${x.miner.count}</b> ${x.miner.count === 1 ? 'Mining Drone' : 'Mining Drones'} <small>${[x.miner.count ? (x.miner.atWork === x.miner.count ? 'all' : x.miner.atWork || 'none') + ' mining' : '', x.miner.incoming ? x.miner.incoming + ' to come' : ''].filter(Boolean).join(', ')}</small></span>` : ''}
      ${x.devices.length || x.howMany ? html`<span>${x.devices.join(', ')}${x.howMany ? html` <small title="${x.more.join(', ')}">and ${x.howMany} more</small>` : ''}</span>` : ''}${x.arriving ? html`<span><small>${x.arriving} to come</small></span>` : ''}
      ${x.network.length || n || searching ? html`<span><small>${[n ? n + (n === 1 ? ' open site' : ' open sites') : x.devices.length ? 'no open site' + (x.quiet ? ', small crew' : '') : '', searching ? searching + ' searching' : ''].filter(Boolean).join(', ')}${x.network.map((q, i) => html`${i || x.devices.length ? ', ' : ''}<span class="nb">${q}</span>`)}</small></span>` : ''}</button>`; })}</div>`);
}
// Star chart next to them: footholds large, relay links as lines like on the system map. A click shows the system below.
function drawChart() {
  const c = (S.plan || {}).chart, m = c && layout(c), sel = S.view || starOf(here()), n = v => Math.round(v * 10) / 10; $('chart').hidden = !m; $('overview').hidden = $('holds').hidden && !m; if (!m) return;
  const base = m.stars.find(x => x.kind === 'base') || {}, about = x => [x.star + (x.kind === 'base' ? ', your home base' : x.kind === 'foothold' ? ', foothold' : x.kind === 'planned' ? ', foothold planned' : ''), x.ly ? num(x.ly) + ' light years from ' + base.star : '', x.type ? 'star ' + x.type : '', ...(x.explored ? [x.planets === undefined ? '' : x.planets + (x.planets === 1 ? ' planet' : ' planets'), x.belt ? 'belt' : x.belt === false ? 'no belt' : '', x.life ? 'life detected' : ''] : ['not explored yet'])].filter(Boolean).join(', ');
  put('chart', html`<h2>Star chart</h2><svg viewBox="0 0 ${m.width} ${m.height}" role="group" aria-label="Known stars, seen from outside">
    ${m.links.map(l => html`<line x1="${n(l.x1)}" y1="${n(l.y1)}" x2="${n(l.x2)}" y2="${n(l.y2)}" stroke="var(--ink)" stroke-width="3.5"/>`)}
    ${m.vessels.filter(v => !v.star).map(v => html`<line x1="${n(v.x1)}" y1="${n(v.y1)}" x2="${n(v.x2)}" y2="${n(v.y2)}" stroke="#c4122f" stroke-width="1.5" stroke-dasharray="4 4"/>`)}
    ${m.search ? html`<g><title>The Galactic Observatory looks for new stars in this direction until ${clock(m.search.until)}</title><line x1="${n(m.search.x1)}" y1="${n(m.search.y1)}" x2="${n(m.search.x2)}" y2="${n(m.search.y2)}" stroke="var(--blue)" stroke-width="2" stroke-dasharray="5 4"/><path d="M0 0l-9 -5v10z" fill="var(--blue)" transform="translate(${n(m.search.x2)} ${n(m.search.y2)}) rotate(${n(m.search.angle)})"/></g>` : ''}
    ${m.stars.map(x => html`<g class="spot ${x.kind ? 'big' : ''}" ${x.explored ? html`data-a="view" data-v="${x.star}" role="button" tabindex="0" aria-pressed="${sel === x.star}"` : ''} aria-label="${about(x)}"><title>${about(x)}</title><circle class="aim" cx="${n(x.x)}" cy="${n(x.y)}" r="${x.r + 5}" fill="transparent"/>
      ${x.kind === 'base' ? html`<circle cx="${n(x.x)}" cy="${n(x.y)}" r="${x.ring}" fill="var(--sig)"/>` : ''}<circle cx="${n(x.x)}" cy="${n(x.y)}" r="${x.r}" fill="${x.explored ? SUN[String(x.color || '').toLowerCase()] || '#ffb52e' : 'var(--bg)'}" stroke="var(--ink)" stroke-width="${x.kind ? 2.5 : 1.5}" ${x.explored ? '' : html`stroke-dasharray="2.5 2"`}/>
      <rect x="${n(x.label.x - 3)}" y="${n(x.label.y - 1)}" width="${n(x.label.w + 6)}" height="15" rx="3" fill="none"/><text x="${n(x.label.tx)}" y="${n(x.label.ty)}" text-anchor="${x.label.anchor}">${x.star}</text></g>`)}
    ${m.vessels.map(v => html`<g><rect class="sign" x="${n(v.x - v.w / 2)}" y="${n(v.y - 19)}" width="${n(v.w)}" height="15" rx="3"/><text x="${n(v.x)}" y="${n(v.y - 7.5)}" text-anchor="middle">${v.text}</text></g>`)}</svg>
    <small>Large: footholds, lines: relay links${m.stars.some(x => !x.explored) ? ', hollow: not explored yet' : ''}.${m.search ? html` Arrow: the Observatory looks there until ${clock(m.search.until)}.` : ''} Point at a star for its real distance, the picture is flat.</small>`);
}
function drawLine() {
  const sys = mapSystem(), st = stations(sys), r = S.rep || {}, t = r.travel, present = x => stationOf(st, x) >= 0, back = S.view ? btn('view', '', 'Back to your vessel', { c: 'link' }) : '';
  if (S.view && !st.length) { put('line', html`<div class="top"><h2>${S.view}</h2>${back}</div><div class="track"><p>Loading the system map.</p></div>`); return; }
  if (!st.length) {
    put('line', html`<div class="top"><h2>${starOf(r.location) || 'Between the stars'}</h2></div><div class="track"><p>${S.sysState === 'new' ? 'This system has not been scanned yet. A scan draws the system map.' : t ? 'The system map appears on arrival.' : 'Loading the system map.'}</p>${S.sysState === 'new' ? html`<p style="margin-top:12px">${btn('scan', '', 'Scan system', { c: 'main', off: !!t })}</p>` : ''}</div>`); return;
  }
  const at = loc => (stationOf(st, loc) + .5) / st.length * 100;
  const sel = stationOf(st, S.loc), on = d => d.location ? stationOf(st, d.location) : -1;
  put('line', html`<div class="top"><h2>${sys.star.name || sys.star.designation}</h2><small>${st[0].type}${sys.star.temperature_k ? ', ' + num(sys.star.temperature_k) + ' K' : ''}${sys.life_detected ? ', life detected' : ''}. ${st.some(s => s.hz) ? 'The habitable zone is shaded green.' : ''}</small>${back}</div>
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
const worn = n => n < 100 ? html`<em>${Math.floor(n)}%</em>` : html`<em></em>`;
function drawFleet() {
  const plan = Object.fromEntries(((S.plan || {}).devices || []).map(d => [d.code, d])), more = Object.values(plan).filter(j => !S.devs.some(d => d.device_code === j.code));
  const what = d => { const j = plan[d.device_code], t = j ? job(j) : devState(d); return html`${t}${d.location && !(t instanceof Raw ? t.s : t).includes(d.location) && !d.stowed_in_device_code ? html` <small>at ${d.location}</small>` : ''}`; };
  const g = {}; for (const d of S.devs) (g[d.device_type] = g[d.device_type] || []).push(d);
  const sel = chosen(), can = [...new Set(sel.flatMap(commands))], simple = can.filter(c => SIMPLE.has(c)), other = can.filter(c => !SIMPLE.has(c) && !['start_mining', 'retarget', 'travel', ...(others().length ? ['change_owner'] : [])].includes(c));
  put('fleet', html`<div class="row between"><h2>Fleet</h2><small>${S.devs.filter(d => !isShip(d)).length} devices${S.devs.some(isShip) ? ' and your ' + home_() : ''}. Tick devices to give them commands.</small></div>
    ${sel.length ? html`<div class="box"><div class="row between"><b>${sel.length} selected</b>${btn('none', '', 'Clear selection', { c: 'link' })}</div>
      ${can.includes('start_mining') || can.includes('retarget') ? html`<div class="row"><select id="mineres" aria-label="Resource">${RES.map(r => html`<option value="${r}" ${r === S.mineRes ? html`selected` : ''}>${RES_NAME[r]}</option>`)}</select>${btn('mine', '', 'Start mining', { c: 'main' })}</div>` : ''}
      ${can.includes('travel') ? html`<div class="row"><input id="sendto" list="dests" value="${S.loc || ''}" aria-label="Destination"><datalist id="dests">${stations(mapSystem()).map(s => html`<option value="${s.code}">`)}</datalist>${btn('send', '', 'Travel')}</div>` : ''}
      <div class="row">${simple.map(c => btn('cmd', c, words(c), { c: c === 'decommission' ? 'warn' : '', sure: RISKY.has(c) || (c !== 'scan' && sel.some(d => d.device_type === 'system_ward')) }))}</div>
      ${others().length ? html`<div class="row">${others().length > 1 ? html`<select id="giveto" aria-label="New owner">${others().map(r => html`<option value="${r.replicant_code}">${r.name}</option>`)}</select>` : ''}${btn('give', others()[0].replicant_code, others().length > 1 ? 'Hand over' : 'Hand over to ' + others()[0].name, { sure: 1 })}</div>` : ''}
      ${other.length ? html`<small>Also available as a direct API call: ${other.join(', ')}</small>` : ''}</div>` : S.devs.length ? '' : html`<p>No devices yet.</p>`}
    <div class="types">${Object.entries(g).sort((a, b) => b[1].length - a[1].length).map(([t, list]) => html`<div class="type"><div class="row between"><h3>${typeName(t)}${list.length > 1 ? html` <small>${list.length}</small>` : ''}</h3>${list.length > 1 ? btn('all', list.map(d => d.device_code).join(','), list.every(d => S.sel.has(d.device_code)) ? 'None' : 'All', { c: 'link' }) : ''}</div>
      ${list.map(d => html`<label class="dev"><input type="checkbox" data-dev="${d.device_code}" ${S.sel.has(d.device_code) ? html`checked` : ''}><code>${d.device_code}</code><span>${what(d)}</span>${worn(d.operational_capacity)}</label>`)}</div>`)}
      ${more.length ? html`<div class="type"><h3>${(S.plan.replicants || []).length > 1 ? 'Other replicants' : 'Also yours'}</h3>${more.map(j => html`<div class="dev"><i></i><code>${j.code}</code><span>${typeName(j.type)}${j.from ? ' of ' + j.from : ''}: ${job(j)}</span>${worn(j.capacity)}</div>`)}</div>` : ''}</div>`);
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
function drawSites() {
  const v = (S.plan || {}).deposits, base = (S.plan && S.plan.place) || here(), rate = here() && rates(S.hist, here()), cells = (m, no = () => false) => RES.map(r => html`<td class="${no(r) ? 'no' : ''}">${m[r] ? num(Math.floor(m[r])) : ''}</td>`), sum = l => l.reduce((a, m) => { for (const r in m) a[r] = (a[r] || 0) + m[r]; return a; }, {});
  const stock = Object.entries(S.inv).filter(([, m]) => RES.some(r => m[r] >= 1)).sort(([a], [b]) => (b === base) - (a === base) || a.localeCompare(b));
  const places = v ? v.places : ((S.place || {}).resource_sites || []).length ? [{ place: S.loc, minedBy: {}, sites: S.place.resource_sites.map(x => ({ name: x.name || x.designation, rest: x.resources_remaining_pct || {}, percent: true })) }] : [], left_ = sum(places.flatMap(o => o.sites).filter(x => !x.percent).map(x => x.rest)), need = v ? v.missing : {}, n = places.reduce((a, o) => a + o.sites.length, 0);
  const about = o => [o.sites.length ? '' : 'no open site', ...Object.entries(o.minedBy).map(([r, k]) => k + ' mining ' + RES_NAME[r]), o.searching ? o.searching + ' searching' : '', o.asOf && Date.now() - o.asOf > 900000 ? 'as of ' + clock(o.asOf) : ''].filter(Boolean).join(', ');
  put('sites', html`<h2>Stock and sites</h2><div class="wide"><table>${heads('In stock')}<tbody>${stock.length ? stock.map(([l, m]) => html`<tr><th>${l}</th>${cells(m)}</tr>`) : html`<tr><td colspan="7">Nothing stored yet.</td></tr>`}
    ${rate && RES.some(r => rate[r] > .05) ? html`<tr class="dim"><th>Mined per minute</th>${RES.map(r => html`<td>${rate[r] > .05 ? '+' + num(rate[r]) : ''}</td>`)}</tr>` : ''}
    ${Object.keys(need).length ? html`<tr><th>Print list lacks</th>${cells(need, r => need[r] > 0)}</tr>` : ''}</tbody>
    <thead><tr><th colspan="7">${n ? 'Left in ' + (n === 1 ? '1 open site' : n + ' open sites') : 'No open sites known'}</th></tr></thead>
    ${places.map(o => html`<tbody><tr class="place"><th colspan="7">${o.place} <small>${about(o)}</small></th></tr>${o.sites.map(x => html`<tr><th>${x.name}</th>${x.percent ? RES.map(r => html`<td>${x.rest[r] ? num(x.rest[r]) + '%' : ''}</td>`) : cells(x.rest)}</tr>`)}</tbody>`)}
    ${v ? html`<tbody><tr class="sum"><th>All sites</th>${RES.map(r => html`<td class="${need[r] > (left_[r] || 0) ? 'no' : ''}">${num(left_[r] || 0)}</td>`)}</tr></tbody>` : ''}</table></div>
    ${v && v.empty.length ? html`<details><summary>${v.empty.reduce((a, o) => a + o.names.length, 0)} closed sites</summary>${v.empty.map(o => html`<p><small>${o.place}: ${o.names.join(', ')}</small></p>`)}</details>` : ''}`);
}
function drawGoal() {
  const t = S.tut;
  put('goal', html`<h2>Tutorial</h2>${!t ? html`<p>Loading.</p>` : t.now ? html`<h3>${t.now.name} <small>${(t.now.steps || []).filter(s => s.completed).length} of ${(t.now.steps || []).length}</small></h3><div class="scrolly"><ul class="steps">${(t.now.steps || []).map(s => html`<li class="${s.completed ? 'done' : s.current ? 'now' : ''}"><span>${s.description}${s.current && (HINT[s.key] || s.hint) ? html` <small>${HINT[s.key] || s.hint}</small>` : ''}</span></li>`)}</ul></div>` : html`<p>${t.graduated || t.done ? 'All tutorials are complete.' : 'No tutorial is open right now.'}</p>`}`);
}
const evText = e => { const p = e.payload || {}; return [typeName(e.device_type || ''), p.device_type && p.device_type !== e.device_type ? typeName(p.device_type) : '', RES_NAME[p.resource_type] || p.resource_type, p.destination || p.target || p.site, p.amount && '+' + p.amount, p.title].filter(x => x && typeof x !== 'object').join(', '); };
function drawLog() { put('log', html`<h2>Events</h2><div class="scrolly">${S.log.length ? S.log.map(e => html`<p><small>${clock(e.created_at)}</small> <b>${words(String(e.event).replace(/[._]/g, ' '))}</b> ${evText(e)}</p>`) : html`<p>Quiet so far.</p>`}</div>`); }
function drawStars() { put('stars', html`<h2>Nearby stars</h2>${S.stars ? html`<div class="scrolly">${S.stars.map(s => { const cur = s.designation === starOf(here()); return html`<div class="star"><span><b>${s.designation}</b> <small>${num(s.distance_from_replicant)} ly, ${span(s.estimated_travel_time || 0)}, about ${s.estimated_planets ?? '?'} ${s.estimated_planets === 1 ? 'planet' : 'planets'}</small></span>${cur ? html`<small>here</small>` : S.route && S.route.to === s.designation ? html`<span class="row">${btn('noroute', '', 'Stay')}${btn('go', s.designation, 'Leave system: ' + span(S.route.s), { c: 'main', sure: 1 })}</span>` : btn('route', s.designation, 'Check route')}</div>`; })}</div>` : btn('near', '', 'Look around')}`); }
function drawMail() { put('mail', html`<div class="row between"><h2>Messages</h2>${S.unread ? html`<small>${S.unread} unread</small>` : ''}</div><div class="scrolly">${S.msgs.length ? S.msgs.map(m => html`<details ${m.is_read ? '' : html`open`}><summary><b>${m.title}</b> <small>${new Date(m.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</small></summary><p>${m.body}</p></details>`) : html`<p>No messages.</p>`}</div>${S.unread ? btn('read', '', 'Mark all as read') : ''}`); }
// --- Prompt box, recommendations, schedule (only with the service) ---
let busy = false;
async function ask(text, ok = false) {
  if (busy || !text) return;
  const b = $('prompt').querySelector('button'); busy = true; b.disabled = true; b.textContent = 'Working …';
  try { const r = await api.ask(text, ok); if (!S) return; S.ask = r.question ? { text: r.command || text, label: r.question, note: r.hint || r.text } : null; await load('plan', 'rep', 'devs', 'inv'); }
  catch (e) { fail(e); } finally { busy = false; b.disabled = false; b.textContent = 'Send'; }
}
$('prompt').addEventListener('submit', e => {
  e.preventDefault(); const f = $('say'), v = f.value.trim(); if (!v || busy || !S) return; f.value = '';
  if (S.ask && /^(yes|y|ok|do it)$/i.test(v)) return ACT.yes();
  if (S.ask && /^(no|n|cancel)$/i.test(v)) return ACT.no();
  ask(v);
});
const when = (t, about) => html`<time datetime="${new Date(t).toISOString()}">${about ? '~' : ''}${clock(t)}</time>`;
function drawAsk() {
  put('sure', S.ask ? html`<div class="box"><span>${S.ask.note}</span><div class="row">${btn('yes', '', S.ask.label, { c: 'main' })}${btn('no', '', 'Cancel')}</div></div>` : html``);
  const l = S.plan.log.slice(0, 24); // Newest on top, but every question above its answer
  for (let i = 0; i < l.length - 1; i++) if (l[i].who === 'room' && l[i + 1].who === 'you') { [l[i], l[i + 1]] = [l[i + 1], l[i]]; i++; }
  put('talk', l.length ? html`<div class="scrolly">${l.map(x => html`<p class="${x.who}"><small>${when(x.t)}${x.who === 'you' ? ' You' : x.who === 'plan' ? ' Plan' : ''}</small> ${x.text}</p>`)}</div>` : html``);
}
function drawRecs() {
  const l = S.plan.recommendations;
  put('recs', html`<h2>Recommendations</h2><div>${l.length ? l.map(e => html`<div class="job"><span><small>${when(e.t)}</small> ${e.text}${e.dueAt ? html` <small>Possible from ${when(e.dueAt, true)}</small>` : ''}</span><span class="row">${e.command && !(e.dueAt > Date.now()) ? btn('ask', e.command, 'Do it') : ''}${btn('ask', 'dismiss ' + e.id, 'Dismiss', { c: 'link' })}</span></div>`) : html`<p>Nothing to recommend right now.</p>`}</div>`);
}
function drawJobs() {
  const p = S.plan, full = p.prints.length || p.ongoing.length, order = (title, text, v, label) => html`<div class="job"><span><b>${title}</b> <small>${text}</small></span>${btn('ask', v, label, { c: 'link' })}</div>`;
  put('jobs', html`<div class="row between"><h2>Schedule</h2>${p.on ? btn('ask', 'pause', 'Pause plan') : p.prints.length || p.transports.length || p.devices.some(d => d.afterwards.some(q => q.text === 'Repair')) ? btn('ask', 'resume', 'Resume plan', { c: 'main' }) : ''}</div>
    ${!p.on && p.reason ? html`<p class="err">Paused: ${p.reason}</p>` : p.waiting ? html`<p class="err">${p.waiting}</p>` : ''}
    <div><h3>Printer queue</h3>
      ${p.ongoing.map(l => html`<div class="job"><span><b>${typeName(l.type)}</b> <small>${l.where || ''}</small></span><span>until ${when(l.until)}</span><div class="bar"><i data-t0="${l.from}" data-t1="${l.until}" style="width:0"></i></div></div>`)}
      ${printRuns(p.prints).map(d => html`<div class="job"><span><b>${d.count ? d.count + ' × ' : ''}${typeName(d.type)}</b> <small>${[d.where, d.from ? '' : d.reason.replace(/^./, c => c.toLowerCase()), d.status === 'planned' ? '' : d.status].filter(Boolean).join(', ')}</small></span><span>${d.from ? html`${when(d.from, true)} to ${when(d.until, true)}` : ''}</span></div>`)}
      ${full ? '' : html`<p><small>Nothing to print. Type “print mining drone” to add something.</small></p>`}</div>
    ${p.clone ? order('Copy your replicant into ' + (p.cloneInto || 'the System Hub'), p.clone, 'cancel replicate', 'Cancel') : ''}
    ${p.hubMove ? order('Move the System Hub to ' + p.hubMove.goal + ' and activate it', p.hubMove.text, 'cancel hub move', 'Cancel') : ''}
    ${p.observatory ? order('Galactic Observatory to ' + p.observatory.goal, html`${p.observatory.text}${p.observatory.until ? html` until ${when(p.observatory.until)}` : ''}`, 'cancel observatory', 'Cancel') : ''}
    ${p.reserve ? order('Reserve of Propulsors', reserveText(p.reserve, p.place), 'cancel reserve', 'Cancel') : ''}
    ${(p.diverts || []).map(x => order('Divert ' + x.object + ' from ' + x.target, html`${x.text}. Impact on ${new Date(x.until).toLocaleDateString('en-GB', { weekday: 'long' })} at ${when(x.until)}`, 'cancel divert ' + x.object, 'Cancel'))}
    ${(p.requests || []).map(h => order('Request “' + h.title + '” at ' + h.place, h.text, 'cancel complete ' + h.id, 'Leave it'))}
    ${(p.helps || []).map(h => order(h.name + ' completes “' + h.title + '” at ' + h.place, h.text, h.name + ': cancel complete', 'Cancel'))}
    ${(p.departures || []).map(d => order(d.name + ' departs to ' + d.to, 'once its printer is done', d.name + ': stay', 'Stay here'))}
    ${p.departure ? order('Departure to ' + p.departure, 'once the printer is done', 'stay', 'Stay here') : ''}
    ${p.assist ? order('Complete “' + p.assist.title + '” at ' + p.assist.place, 'once your vessel and the materials are there', 'cancel complete', 'Cancel') : ''}
    ${p.scouting ? order('Scouting tour', p.scouting, 'cancel scouting', 'Cancel') : ''}
    ${(p.deliveries || []).map(x => order((x.what ? typeName(x.what) + 's for ' : x.beacon ? 'FTL Beacon for ' : 'Drones for ') + x.star, x.text, 'cancel delivery to ' + x.star, 'Cancel'))}
    ${p.foothold ? order('Foothold at ' + p.foothold.star + (p.foothold.by ? ', set up by ' + p.foothold.by : ''), p.foothold.text, 'cancel foothold', 'Cancel') : ''}
    ${(p.footholdQueue || []).map(q => order('Foothold at ' + q.star, q.text, 'cancel foothold ' + q.star, 'Cancel'))}
    ${p.nextFoothold ? order('Next foothold', p.nextFoothold, 'cancel next foothold', 'Cancel') : ''}
    ${p.sol ? order('Trip to Sol', p.sol.text, p.sol.stay ? 'come back from Sol' : 'cancel trip to Sol', p.sol.stay ? 'Come back' : p.sol.away ? 'Stay there' : 'Cancel') : ''}
    ${p.shop ? order('Shopping at Sol', html`${p.shop.text}${p.shop.until ? html` until ${when(p.shop.until)}` : ''}`, 'cancel shopping', 'Cancel') : ''}
    ${p.trail ? order('Trail “The Long Way Home”', html`${p.trail.text}${p.trail.until ? html` until ${when(p.trail.until)}` : ''}`, 'cancel trail', p.trail.started ? 'Come home' : 'Cancel') : ''}
    ${(p.goals || []).length > 1 ? html`<div><h3>Goals</h3>${p.goals.map((z, i) => html`<div class="job"><span><b>${typeName(z.type)}</b> <small>${z.isPrinting ? html`Being printed until ${when(z.isPrinting)}` : z.missing ? (i ? 'With the goals above, still missing: ' : 'Still missing: ') + z.missing : 'All materials are here'}</small></span></div>`)}</div>` : ''}
    ${p.transports.length ? html`<div><h3>Transports</h3>${p.transports.map(a => html`<div class="job"><span>${a.from} to ${a.to} <small>${[a.remote ? 'automatic supply' : a.upkeep ? 'hub upkeep' : '', a.delivered ? 'delivered ' + a.delivered : ''].filter(Boolean).join(', ')}</small></span><span>${a.open ? a.open + ' to load' : 'last load on the way'}</span></div>`)}</div>` : ''}
    ${(p.replicants || []).length > 1 ? html`<div><h3>Replicants</h3>${p.replicants.map(r => html`<div class="job"><span><b>${r.name}</b> <small>${[r.prints ?? r.plan ? 'its vessel helps with the print list' : '', r.plan ? '' : r.devices + (r.devices === 1 ? ' device' : ' devices'), r.host ? 'in ' + typeName(r.host.type) + ' ' + r.host.code : ''].filter(Boolean).join(', ')}</small></span><span>${(r.driving ? 'to ' : 'at ') + (r.place || 'an unknown place')}</span></div>`)}</div>` : ''}
    <div><h3>Automatic <small>filled is on${p.on ? '' : ', but waits while the plan is paused'}</small></h3><div class="row togs">${p.auto.map(a => html`<button class="tog" data-a="ask" data-v="${a.command}" aria-pressed="${!!a.on}" title="${a.text}">${words(a.command.replace(/ (on|off)$/, ''))}</button>`)}</div></div>
    <small>Times with ~ are estimates.${p.awake ? ' Your Mac stays awake while the plan has work.' : ''}</small>`);
}
function drawDesk() { $('talkbox').hidden = $('jobs').hidden = !S.plan; $('desk').classList.toggle('solo', !S.plan); drawSites(); if (S.plan) { drawAsk(); drawRecs(); drawJobs(); } }
function draw() { if (!S || !S.me) return; drawDesk(); drawHead(); drawHolds(); drawChart(); drawLine(); drawPlace(); drawFleet(); drawMake(); drawGoal(); drawLog(); drawStars(); drawMail(); tick(); }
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
async function enter(a) {
  api = a; S = fresh(); if (a.local) S.pin = a.pin; Object.keys(cache).forEach(k => delete cache[k]);
  await LOAD.me();
  $('login').hidden = true; $('app').hidden = false;
  if (!S.code) { say('This account has no replicant yet.', true); draw(); return; }
  stop = api.stream(onEvent, st => { if (S) { S.link = st; if (S.me) drawHead(); } });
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
  const json = async r => { const x = await r.json(); if (!r.ok) throw new Error(x.error || 'Error ' + r.status); return x; };
  const plan = () => fetch(ROOT + '/state/plan', { headers }).then(json), ask = (text, ok) => fetch(ROOT + '/state/prompt', { method: 'POST', headers, body: JSON.stringify({ text, ok }) }).then(json);
  try { await enter({ ...a, local: true, pin: st.goal, goal, plan, ask }); }
  catch (e) { quit(); $('app').hidden = true; $('login').hidden = false; $('loginerr').textContent = 'The game server does not answer: ' + e.message; }
  return true;
}
if (!await home()) { const saved = store.get(sessionStorage, KEY) || store.get(localStorage, KEY); if (saved) connect(saved); }
