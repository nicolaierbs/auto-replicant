// Order “find Bill”: a replicant tracks down Bill, who keeps the place of his shop, the Skunkworks, a secret and moves on about once a day.
// The guide says how: an FTL Beacon at SOL logs everything that passes, with the direction it left in, and Bill’s route leads through there. The star catalogue tells which star lies in that direction. He stays for about a day (his announcements on BobNet, 18 to 31 December 2026), so there is time to follow him.
// “Follow Bill’s direction vector from system to system” (guide): behind SOL he changes direction at a star close by. On 2027-01-01 that was ISTRIBOR and on 2027-01-02 DABAH, 7 and 5 light years from SOL, and nobody found him there. So a ring of beacons stands at the stars around SOL (ring), and the plan goes from log to log (chase).
// The vessel brings what he trades for: FTL Beacons, Maintenance Drones and Compute Cores. Materials he gives are fetched by a Cargo Freighter, because a HEAVEN Vessel has no room for them. At home an Autofactory takes one of each new device apart and learns its blueprint (guide).
// Every step follows what the server reports, so it survives restarts and lost replies. How he trades is from the guide, not seen yet.
import * as M from './dashboard/model.js';
import { amount, amounts } from './transport.js';
import { flies, view, ventures, mainFoothold, mainOnly } from './pilots.js';
import { vesselWaits, LIMIT } from './wear.js';
import { active as onTrail } from './trail.js';

export const KEEPER = 'A8F48B26', SHOP = '3BF0ED09', PIN = 'bill', KIT = ['ftl_beacon', 'maintenance_drone', 'maintenance_drone', 'compute_core', 'ftl_beacon', 'compute_core', 'compute_core', 'ftl_beacon']; // KEEPER and SHOP: Bill and the controller of his shop, as the list of all shops names them. KIT: the most important first, a Racing Vessel only has room for four
const HOUR = 3600000, MIN = 60000, SOL = 'SOL', BEACON = 'ftl_beacon', BOT = 'maintenance_drone', CORE = 'compute_core', FREIGHT = 'cargo_freighter', TRIES = 3, EVERY = 10 * MIN, STAYS = 20 * HOUR, ARRIVES = 90 * MIN, LONG = 26 * HOUR, ENOUGH = 4 * 24 * HOUR, COPY = 4 * HOUR, PATIENCE = 2 * MIN, LEAST = 400, TURN = 1, EXACT = .55, FAR = 400, RING = 7, MOST = 8, HOPS = 5, USUAL = [25, 65]; // LEAST: so many units have to lie there before a freighter flies for hours to fetch them. RING: light years around SOL. USUAL: so far from SOL are the stars he stays at, the four he named from 24 December to 2 January were 35 to 56 light years away
const code = d => d.device_code, name = d => M.typeName(d.device_type) + ' ' + code(d), can = (d, x) => (d.features || []).includes(x), plain = t => /^[\w-]{1,60}$/.test(t || ''), gone = e => e.status >= 400 && e.status < 500 && e.status !== 429, tally = (l, t) => l.filter(x => x === t).length;
const goal = r => (r.travel || {}).final_destination || (r.travel || {}).destination || null, due = r => Date.parse((r.travel || {}).final_arrives_at || (r.travel || {}).arrives_at) || null, idle = d => /^(idle|inactive|deployed|monitoring|reserved)?$/.test(d.status || ''), list = l => l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l.at(-1) : l[0] || '';
const loose = (d, at) => !!at && d.location === at && !d.travel && !d.stowed_in_device_code && !d.attached_to_device_code && idle(d), things = l => list([...new Set(l)].map(t => tally(l, t) + ' ' + M.typeName(t) + (tally(l, t) > 1 ? 's' : '')));
// From the order on its vessel does nothing else, and it only prints what comes along
export const hunts = (p, c) => !!p.hunt && p.hunt.who === c;
export const mayPrint = p => p.hunt.started || p.hunt.over ? [] : [BEACON, CORE, BOT];

// The stars around one, each the closest to the one before
export function ring({ names, positions }, from, ly = RING) {
  const at = names.indexOf(from), gap = (i, j) => Math.hypot(...[0, 1, 2].map(k => positions[i * 3 + k] - positions[j * 3 + k])), l = [], out = []; if (at < 0) return out;
  for (let i = 0; i < names.length; i++) if (i !== at && gap(i, at) <= ly) l.push(i); l.sort((a, b) => gap(a, at) - gap(b, at)).splice(MOST);
  for (let x = at; l.length; out.push(names[x])) { l.sort((a, b) => gap(a, x) - gap(b, x)); x = l.shift(); } return out;
}
// Our beacons that are set down, by star: each logs who passes through its system
const posts = fleet => Object.fromEntries(fleet.filter(d => d.device_type === BEACON && d.location && !d.travel && !d.stowed_in_device_code && !d.attached_to_device_code).map(d => [M.starOf(d.location), d]));
const roomy = v => (v.stow_capacity ?? 5) >= 8; // a Racing Vessel has no room for a ring
// What goes along. For a ring its beacons come first, but two Maintenance Drones and a Compute Core always have room
export const packing = (n, places) => n ? [...Array(Math.max(1, Math.min(n, places - 3))).fill(BEACON), BOT, BOT, CORE, CORE, CORE, BEACON, BEACON] : KIT;

// The stars in a direction. The log gives it with two decimals, so it is off by half a degree at most (EXACT). Those that fit that well come first, and among them the closest: about 0.004 stars per cubic light year make one 7 light years away turn up there by chance only once in several thousand times.
export function along({ names, positions }, from, v, turn = TURN) {
  const at = names.indexOf(from), n = Math.hypot(...v), out = []; if (at < 0 || !(n > 0)) return out; const [x, y, z] = positions.subarray(at * 3, at * 3 + 3);
  for (let i = 0; i < names.length; i++) {
    const a = positions[i * 3] - x, b = positions[i * 3 + 1] - y, c = positions[i * 3 + 2] - z, ly = Math.hypot(a, b, c); if (i === at || !(ly > .1) || ly > FAR) continue;
    const off = Math.acos(Math.min(1, (a * v[0] + b * v[1] + c * v[2]) / ly / n)) * 180 / Math.PI; if (off <= turn) out.push({ star: names[i], ly: Math.round(ly * 10) / 10, off: Math.round(off * 100) / 100, late: off > EXACT ? 1 : 0 });
  }
  return out.sort((a, b) => a.late - b.late || a.ly - b.ly).slice(0, 4).map(({ star, ly, off }) => ({ star, ly, off }));
}
// If no star fits well, the one he flew to may be newer than the catalogue, which is kept for a week and grows whenever any player finds stars. Then a new one is fetched.
async function aim(planner, from, v, now) { const l = along(await planner.sky(), from, v); return l.length && l[0].off <= EXACT ? l : along(await planner.sky(now - HOUR), from, v); }
const entries = audit => ((audit || {}).audit || []).filter(x => x.replicant_code === KEEPER).map(x => ({ t: Date.parse(x.logged_at), away: x.travel_type === 'departure', v: x.vector ? (Array.isArray(x.vector) ? x.vector : String(x.vector).split(',')).map(Number) : null })), leads = x => x.away && !!x.v && x.v.length === 3 && x.v.every(Number.isFinite);
// What the log of a beacon says about him: his last departure to another star, or stays, if he arrived and did not leave again. A flight within the system has no direction.
export function track(audit, after, now) {
  const l = entries(audit).filter(x => x.t > after).sort((a, b) => b.t - a.t), out = l.find(leads), into = l.find(x => !x.away); return out ? { t: out.t, v: out.v } : into && now - into.t > 2 * EVERY ? { t: into.t, stays: true } : null;
}
// The same for a beacon further along his way: the first time he came by after that
export function passed(audit, after, now) {
  const l = entries(audit).filter(x => x.t > after - MIN).sort((a, b) => a.t - b.t || a.away - b.away), into = l.find(x => !x.away), out = l.find(x => leads(x) && (!into || x.t >= into.t)); return out ? { t: out.t, v: out.v } : into ? { t: into.t, stays: true, soon: now - into.t <= 2 * EVERY } : null;
}
// Where he flew on to, from one of our beacons to the next, as far as they reach. null while he may still be between two of them
async function chase(planner, s, from, now) {
  const post = posts([...s.devices, ...s.remote]), via = []; let x = from;
  for (;;) {
    const l = await aim(planner, x.star, x.v, now), close = via.length < HOPS ? l.filter(q => q.off <= EXACT && post[q.star] && q.star !== from.star && !via.includes(q.star)) : []; let hop = null;
    for (const q of close) { const y = passed(await planner.sp.get(logOf(post[q.star])), x.t, now); if (y) { hop = { ...y, star: q.star, ly: q.ly }; break; } }
    if (hop ? hop.soon : close.some(q => q.ly < 30 && now < x.t + q.ly * MIN / 2 + 15 * MIN)) return null;
    if (!hop) { // where a beacon stands and logged nothing he hardly is
      const sky = await planner.sky(), i = sky.names.indexOf(SOL), far = star => { const j = sky.names.indexOf(star); return i < 0 || j < 0 ? 0 : Math.hypot(...[0, 1, 2].map(k => sky.positions[i * 3 + k] - sky.positions[j * 3 + k])); }, odd = q => close.includes(q) ? 3 : q.off > EXACT ? 2 : via.length && !(far(q.star) >= USUAL[0] && far(q.star) <= USUAL[1]) ? 1 : 0;
      return { t: x.t, v: x.v, from: x.star, via, stars: l.map(q => [odd(q), q]).sort((a, b) => a[0] - b[0]).map(a => a[1]) };
    }
    via.push(hop.star); if (hop.stays) return { t: hop.t, v: x.v, from: x.star, via: via.slice(0, -1), first: from, stays: true, stars: [{ star: hop.star, ly: hop.ly, off: 0 }] }; x = hop;
  }
}
// One offer of the shop as the plan reads it
export function offer(t) {
  const c = t.criteria || {}, r = t.rewards || {}, few = o => Object.fromEntries(Object.entries(o || {}).filter(([k, n]) => /^[a-z_]{1,40}$/.test(k) && n > 0)); return plain(t.trade_code) && t.current_stock > 0 ? { code: t.trade_code, stock: t.current_stock, wants: few(c.devices), pays: few(c.resources), gives: few(r.devices), brings: few(r.resources) } : null;
}
const goods = (d, m) => list([...Object.entries(d).map(([t, n]) => n + ' ' + M.typeName(t) + (n > 1 ? 's' : '')), ...(amount(m) ? [amounts(m)] : [])]) || 'nothing', tells = o => goods(o.gives, o.brings) + ' for ' + goods(o.wants, o.pays);

// What comes next: { text } and at most one of acts: [[path, body, message]], print: [types], hire, see, look, ask, buy, leave, finished. held: only the user can go on.
export function nextStep(p, s, now) {
  const u = p.hunt, e = s.all.find(x => x.code === u.who); if (!e) return { text: 'waits until its replicant reports again' }; if (u.held) return { text: 'stands still: ' + u.held + '. Type “go on with the search for Bill”', held: true };
  const who = e.rep.name, ship = e.rep.hosted_device_code, fleet = [...s.devices, ...s.remote], v = fleet.find(d => code(d) === ship) || {}, flight = !!e.rep.travel, at = flight ? null : e.rep.location, star = at ? M.starOf(at) : null, aboard = fleet.filter(d => d.stowed_in_device_code === ship && !/replicant_matrix$/.test(d.device_type));
  const no = (path, b) => ((u.no || {})[path + ' ' + (b.command || '')] || 0) >= TRIES, on = (d, b, text) => ['/devices/' + code(d), b, text], few = (text, l) => ({ text: 'next: ' + text, acts: l }), open = l => l.filter(([path, b]) => !no(path, b)), fly = to => few(who + ' flies to ' + to, [['/replicants/' + u.who + '/travel', { destination: to }, who + ' flies to ' + to]]), here = fleet.filter(d => loose(d, at) && d.in_control_range !== false);
  const stow = l => open(l.map(d => on(d, { command: 'stow', target: ship }, name(d) + ' comes aboard'))), f = u.freight ? fleet.find(d => code(d) === u.freight) : null, travels = { text: who + ' is on its way to ' + goal(e.rep), until: due(e.rep) };
  const spot = u.spot && fleet.some(d => code(d) === u.spot.code && !d.stowed_in_device_code) ? u.spot : null, post = posts(fleet), lack = u.over || u.done ? [] : (u.ring || []).filter(x => !post[x]);

  if (!u.started) { // at the base: everything is printed and loaded, also while the vessel is still on its way there
    if (u.over) { const l = open(aboard.map(d => on(d, { command: 'deploy' }, name(d) + ' is unloaded'))); return at === u.home && l.length ? few('unload what was meant for Bill', l) : { text: 'is called off', finished: true }; }
    const strangers = aboard.filter(d => !KIT.includes(d.device_type)), out = at === u.home ? open(strangers.map(d => on(d, { command: 'deploy' }, name(d) + ' is unloaded'))) : []; if (out.length) return few('unload what the search does not need', out); // Nico-3 took it over on 2027-01-01 with the drones and the relay of a foothold aboard, and no Compute Core had room
    const mine = aboard.filter(d => KIT.includes(d.device_type)), places = mine.length + strangers.length + Math.max(0, (v.stow_capacity ?? 5) - (v.stow_used ?? 1)), want = packing(lack.length && lack.length + (spot ? 0 : 1), places).slice(0, places), spare = p.sim || (p.clone || {}).sim ? 2 : 0, take = [], lacks = []; // spare: the Compute Cores a simulation needs
    for (const t of new Set(want)) {
      const n = tally(want, t) - mine.filter(d => d.device_type === t).length, pool = fleet.filter(d => d.device_type === t && loose(d, u.home) && d.in_control_range !== false && !d.delivery && !d.reserved && !d.stays && !(d.ami_directive || {}).name && code(d) !== code(s.bot || {}) && !p.repairs.includes(code(d)) && !no('/devices/' + code(d), { command: 'stow' })).sort((a, b) => (b.operational_capacity ?? 100) - (a.operational_capacity ?? 100)), l = pool.slice(t === CORE ? spare : 0).slice(0, Math.max(0, n));
      take.push(...l); for (let i = l.length; i < n; i++) lacks.push(t);
    }
    const coming = t => tally(p.prints, t) + s.running.filter(x => x.type === t).length + s.printer.reduce((a, x) => a + tally(x.waitingPrints, t), 0), print = [...new Set(lacks)].flatMap(t => Array(Math.max(0, tally(lacks, t) - coming(t))).fill(t)), wait = { text: 'waits until ' + things(lacks) + (lacks.length > 1 ? ' are' : ' is') + ' printed for the trip' };
    if (print.length) return { ...wait, print }; if (flight) return travels;
    if (onTrail(p) && e === s.E) return { text: 'leaves once ' + who + ' is back from the trail' }; if (at !== u.home) return e.rep.printing ? { text: 'comes home once its vessel has finished printing' } : fly(u.home);
    const strange = take.filter(d => d.replicant_code && d.replicant_code !== u.who && !no('/devices/' + code(d), { command: 'change_owner' })); if (strange.length) return few('hand over to ' + who + ' what Bill trades for', strange.map(d => on(d, { command: 'change_owner', target: u.who }, name(d) + ' now belongs to ' + who)));
    if (take.length) return few('take ' + things(take.map(d => d.device_type)) + ' aboard', stow(take)); if (lacks.length) return wait;
    if (e.rep.printing || (e.rep.print_queue || []).length) return { text: 'leaves once its vessel has finished printing' }; if (vesselWaits(p, view(s, { who: u.who }), now)) return { text: 'leaves once its vessel is repaired' };
    if (p.clone && e === s.E && now - u.since < COPY) return { text: 'is loaded and leaves once the new replicant is copied, but does not wait longer than until', until: u.since + COPY };
    if (!spot) return fly(SOL);
  } else if (flight) return travels;

  const stray = l => l.filter(d => d.replicant_code === u.who && can(d, 'stow') && code(d) !== (u.spot || {}).code && (KIT.includes(d.device_type) || (u.got || []).includes(d.device_type)) && !(d.device_type === BEACON && (u.ring || []).includes(star)) && (d.operational_capacity ?? 100) > 0), pack = u.started && at !== u.home ? stow(stray(here)) : [], leave = to => pack.length ? few('take everything back aboard', pack) : fly(to);
  const busy = fleet.find(d => d.device_type === BOT && d.location === at && d.replicant_code === u.who && !d.stowed_in_device_code && !idle(d) && now - (u.mended || 0) < HOUR); if (busy && u.started && at !== u.home) return { text: name(busy) + ' repairs the vessel of ' + who + ' at ' + at };

  if (u.over || u.done) { // back home
    if (u.goods && amount(u.goods) && u.done && star === M.starOf((u.shop || {}).at || '')) { // what he gave in materials lies there until a freighter takes it along
      const left = Object.fromEntries(M.RES.map(r => [r, Math.min(u.goods[r] || 0, Math.floor((s.L.inv[u.shop.at] || {})[r] || 0))]).filter(([, n]) => n > 0));
      if (!u.freight) { const x = s.devices.find(d => d.device_type === FREIGHT && loose(d, u.home) && d.status === 'idle' && !(d.cargo_used > 0) && !p.pinned[code(d)] && !(p.freight || {})[code(d)]); return x ? { text: 'next: send ' + name(x) + ' for ' + amounts(u.goods), hire: code(x) } : now - u.done > HOUR ? { text: 'leaves the materials there', leave: true } : { text: 'waits until a Cargo Freighter is free at ' + u.home + ' for ' + amounts(u.goods) }; }
      if (f && f.location === u.home && !f.travel) { const l = open([on(f, { command: 'travel', destination: u.shop.at }, name(f) + ' flies to ' + u.shop.at + ' for the materials')]); return l.length ? few('send ' + name(f) + ' to ' + u.shop.at, l) : { text: 'leaves the materials there', leave: true }; }
      if (f && f.travel && M.starOf(goal(f)) === star) return { text: who + ' waits at ' + at + ' for ' + name(f), until: due(f) };
      if (f && f.location === u.shop.at && !(f.cargo_used > 0) && amount(left)) { let room = f.cargo_capacity ?? 500; const l = open([on(f, { command: 'collect_resources', resources: Object.fromEntries(Object.entries(left).map(([r, n]) => { const x = Math.min(n, room); room -= x; return [r, x]; }).filter(([, n]) => n > 0)) }, name(f) + ' loads ' + amounts(left))]); return l.length ? few('load ' + amounts(left), l) : { text: 'leaves the materials there', leave: true }; }
      if (f && f.location === u.shop.at && !f.travel) return few('send ' + name(f) + ' home', [on(f, { command: 'travel', destination: u.home }, name(f) + ' flies home with ' + amounts(u.goods))]);
    }
    if (at !== u.home) return leave(u.home);
    const l = open(aboard.map(d => on(d, { command: 'deploy' }, name(d) + ' is unloaded'))); if (l.length) return few('unload the vessel', l);
    const fresh = (u.got || []).filter(t => !(u.apart || []).includes(t) && !s.L.plans.some(b => b.device_type === t)).map(t => fleet.find(d => d.device_type === t && loose(d, at))).filter(Boolean), g = open(fresh.map(d => on(d, { command: 'decommission' }, name(d) + ' is taken apart, that brings its blueprint'))); if (g.length) return few('take ' + list(fresh.map(name)) + ' apart to learn the blueprint', g.slice(0, 1));
    if (f && p.pinned[code(f)] === PIN) { if (f.travel && M.starOf(goal(f)) === M.starOf(u.home)) return { text: who + ' is back, ' + name(f) + ' is still on the way', until: due(f) }; if (f.location === u.home && f.cargo_used > 0) { const l = open([on(f, { command: 'deposit_resources' }, name(f) + ' is unloaded')]); if (l.length) return few('unload ' + name(f), l); } }
    return { text: 'is done', finished: true };
  }

  if (u.shop) { // he is found: everything he trades for is set down, then each offer that is worth it
    if (at !== u.shop.at) return leave(u.shop.at); if (!u.offers) return { text: u.empty ? who + ' waits at ' + at + ' until Bill opens his shop' : 'next: read what Bill offers at ' + at, ask: true };
    const x = choose(p, s, u, [...aboard, ...here]), out = x ? Object.entries(x.wants).flatMap(([t, n]) => aboard.filter(d => d.device_type === t).slice(0, Math.max(0, n - here.filter(d => d.device_type === t).length))) : [];
    const l = open(out.map(d => on(d, { command: 'deploy' }, name(d) + ' is set down for Bill'))); if (l.length) return few('set down what Bill gets', l); if (x && !out.length) return { text: 'next: trade ' + tells(x), buy: x };
    if ((u.got || []).some(t => !fleet.some(d => d.device_type === t)) && now - (u.bought || 0) < PATIENCE) return { text: who + ' waits for the delivery at ' + at };
    return pack.length ? few('take everything back aboard', pack) : { text: 'is done at Bill’s shop', close: true };
  }
  if (u.trace) return star === u.trace.stars[0].star ? { text: 'next: look for Bill in ' + star, look: true } : leave(u.trace.stars[0].star);
  if (!spot) {
    if (star !== SOL) return leave(SOL); const lying = here.find(d => d.device_type === BEACON && d.replicant_code === u.who); if (lying) return { text: 'next: read the log of ' + name(lying), spot: code(lying) };
    const b = aboard.find(d => d.device_type === BEACON); return b ? few('set down an FTL Beacon at SOL', open([on(b, { command: 'deploy' }, name(b) + ' is set down at ' + at + ', it logs who passes and which way they leave')])) : { text: 'has no FTL Beacon left for SOL', give: 'There is no FTL Beacon aboard to log Bill’s route' };
  }
  // The ring around SOL: one beacon after the other, and a single trip home if many are missing
  if (lack.length) {
    const left = aboard.filter(d => d.device_type === BEACON && !no('/devices/' + code(d), { command: 'deploy' }));
    if (left.length) return lack.includes(star) ? few('set down an FTL Beacon in ' + star, [on(left[0], { command: 'deploy' }, name(left[0]) + ' is set down at ' + at + ', it logs which way Bill flies on')]) : { ...leave(lack[0]), ring: lack[0] };
    if (u.started && !u.again && lack.length > 2) return { text: 'next: fetch FTL Beacons at ' + u.home + ' for ' + list(lack), again: true };
  }
  if (u.started && star !== spot.star && at !== u.home) return leave(spot.star);
  // While it waits at Sol, a Maintenance Drone from the hold repairs the vessel
  if (u.started && (v.operational_capacity ?? 100) <= LIMIT && now - (u.mended || 0) > HOUR) {
    const m = here.find(d => d.device_type === BOT && d.replicant_code === u.who), a = aboard.find(d => d.device_type === BOT), l = m ? open([on(m, { command: 'repair', target: ship }, name(m) + ' repairs the vessel, it is at ' + Math.round(v.operational_capacity) + '%')]) : a ? open([on(a, { command: 'deploy' }, name(a) + ' is set down to repair the vessel')]) : []; if (l.length) return { ...few('repair the vessel', l), mends: !!m };
  }
  if (pack.length) return few('take everything back aboard', pack);
  return { text: (u.started ? who + ' waits at ' + at : 'is loaded and waits at ' + at) + ' until the beacon at ' + spot.star + ' logs which way Bill leaves' + ((u.ring || []).some(x => post[x]) ? ', and those at ' + list(u.ring.filter(x => post[x])) + ' log where he flies on to' : ''), see: true };
}

// Which offer comes next: one of each device nobody of ours can print first, then materials that are worth at least half of what they cost us. One Maintenance Drone always stays with the vessel.
export function choose(p, s, u, own) {
  const have = t => own.filter(d => d.device_type === t && d.replicant_code === u.who).length - (t === BOT ? 1 : 0), known = t => s.L.plans.some(b => b.device_type === t), times = o => (u.trades || {})[o.code] || 0, pays = o => Object.entries(o.wants).every(([t, n]) => have(t) >= n) && !amount(o.pays) && Object.keys(o.wants).length > 0, worth = o => amount(o.brings) >= Object.entries(o.wants).reduce((a, [t, n]) => a + n * amount(s.costs[t] || {}), 0) / 2, most = o => Math.min(o.stock, ...Object.entries(o.wants).map(([t, n]) => Math.floor(have(t) / n))) * amount(o.brings) + amount(u.goods || {});
  const l = (u.offers || []).filter(o => pays(o) && !(u.shut || []).includes(o.code));
  return l.find(o => !times(o) && Object.keys(o.gives).some(t => !known(t) && !(u.got || []).includes(t))) || l.filter(o => !Object.keys(o.gives).length && times(o) < o.stock && worth(o) && most(o) >= LEAST).sort((a, b) => amount(b.brings) - amount(a.brings))[0] || null;
}

const refused = e => { if (gone(e)) return null; throw e; }, logOf = d => '/devices/' + code(d) + '/audit?latest=true&limit=50&replicant_code=' + KEEPER;
// The log of the beacon, every ten minutes, and what lies in the direction he took
async function see(planner, s, u, now) {
  const sp = planner.sp; if (now - (u.asked || 0) < EVERY) return; u.asked = now; sp.save(); const r = await sp.get(logOf({ device_code: u.spot.code })), x = track(r, u.last ? u.last + HOUR : 0, now); // his vessel and what flies with him leave within the same hour
  if (x && now - x.t > STAYS) { u.last = x.t; sp.save(); return; }
  if (x) {
    const y = x.stays ? { t: x.t, v: null, from: u.spot.star, via: [], stars: [{ star: u.spot.star, ly: 0, off: 0 }] } : await chase(planner, s, { star: u.spot.star, t: x.t, v: x.v }, now); if (!y) { u.asked = now - EVERY + 3 * MIN; return; } const l = y.stars; u.last = x.t; if (l.length) u.trace = y; sp.save(); const when = new Date(x.t).toISOString().slice(11, 16) + ' UTC'; if (x.stays) return planner.decision('Bill arrived at ' + u.spot.star + ' at ' + when + ' and has not left again, ' + u.name + ' looks for him there', 'The FTL Beacon there logged it');
    const on = y.via.length ? ', changed direction at ' + list(y.via) + ' and flew on' : ''; if (!l.length) return planner.decision('Bill left ' + u.spot.star + ' at ' + when + on + ', but no known star lies in that direction', 'His direction was ' + y.v.join(', '));
    return planner.decision('Bill left ' + u.spot.star + ' at ' + when + on + ' towards ' + l[0].star + ', ' + l[0].ly + ' light years away. ' + u.name + ' follows' + (l.length > 1 ? ', and looks in ' + list(l.slice(1).map(q => q.star)) + ' if he is not there' : ''), (y.via.length ? 'Your FTL Beacons logged his direction, the last one ' : 'The FTL Beacon there logged his direction, ') + y.v.join(', '));
  }
  const t = now - Math.max(u.spot.t || 0, u.last || 0, u.since); if (t > LONG && !u.told) { u.told = true; sp.save(); planner.decision('Bill has not passed ' + u.spot.star + ' for a day, ' + u.name + ' keeps waiting', 'His announcements on BobNet say that he moves about once a day'); }
  if (t > ENOUGH) { if (u.started) u.done = now; else u.over = true; sp.save(); planner.decision('The search for Bill ends, he has not passed ' + u.spot.star + ' for four days', 'The beacon stays there and keeps its log'); }
}
// The vessel can be there before him, so nobody counts as missing until he has had the time to arrive
async function look(planner, s, u, now) {
  if (now < (u.trace.next || 0)) return; const p = planner.p, sp = planner.sp, star = u.trace.stars[0].star, fits = l => (l || []).find(x => x.owner_replicant_code === KEEPER && plain(x.controller_code) && /^[A-Z0-9-]+$/.test(x.location || '') && M.starOf(x.location) === star), key = '/locations/' + star; let x = fits(((await sp.get('/replicants/' + u.who + '/traders').catch(refused)) || {}).traders);
  if (!x) { await sp.act('POST', '/replicants/' + u.who + '/scan', {}, 'Bill flew in this direction, and a scan shows shops'); if (sp.d.responses[key]) sp.d.responses[key].t = 0; x = fits(((await sp.get(key).catch(refused)) || {}).shops); }
  if (!x && await sp.get('/devices/' + SHOP + '/trades').catch(refused)) x = { controller_code: SHOP, location: s.all.find(q => q.code === u.who).rep.location }; // his place stays hidden, but the server only answers this to somebody in the same system
  if (x) { u.shop = { code: x.controller_code, at: x.location, star, t: now }; u.empty = 0; u.asked = 0; sp.save(); return planner.decision('Bill is found, his shop is at ' + x.location, 'It lies in the direction he left ' + (u.trace.from || u.spot.star) + ' in'); }
  if (now < u.trace.t + (u.trace.stays ? STAYS : ARRIVES)) { u.trace.next = now + EVERY; sp.save(); return; } return elsewhere(planner, u, star, now);
}
async function elsewhere(planner, u, star, now) {
  const empty = u.trace.empty = [...(u.trace.empty || []), star], l = u.trace.v ? await aim(planner, u.trace.from || u.spot.star, u.trace.v, now) : [], known = u.trace.stars.map(q => q.star), place = q => known.includes(q.star) ? known.indexOf(q.star) : 99; u.trace.next = 0; u.trace.stars = l.filter(q => !empty.includes(q.star)).sort((a, b) => place(a) - place(b)); const next = u.trace.stars[0]; if (!next) u.trace = null; planner.sp.save();
  planner.decision('Bill is not in ' + star + (next ? ', next is ' + next.star : ', ' + u.name + ' goes back to ' + u.spot.star + ' and waits for his next move'), 'Neither the list of shops nor a scan shows him there');
}
// Right after his arrival the shop answers but offers nothing. On 2027-01-01 Nico-1 was there 10 minutes after he had passed SOL, got an empty list four times and flew home, and minutes later Bill announced that he had settled in. So it waits as long as he usually stays.
async function ask(planner, u, now) {
  const p = planner.p, sp = planner.sp; if (now - (u.asked || 0) < EVERY && u.empty) return; u.asked = now; const r = await sp.get('/devices/' + u.shop.code + '/trades').catch(refused), unread = t => t.current_stock !== 0 && !offer(t);
  if (!r) { const star = u.shop.star; u.shop = null; u.empty = 0; return elsewhere(planner, u, star, now); } const l = r.trades || [];
  if (!l.length && now < u.trace.t + STAYS) { u.empty = (u.empty || 0) + 1; sp.save(); if (u.empty === 1) planner.decision(u.name + ' waits at ' + u.shop.at + ' until Bill opens his shop', 'The server answers about his shop only in the same system, so he is there, but he offers nothing yet'); return; }
  if (l.some(unread)) planner.note('Bill has an offer the plan can’t read: ' + JSON.stringify(l.find(unread)).slice(0, 300));
  u.offers = l.map(offer).filter(Boolean); p.bill = { ...(p.bill || {}), star: u.shop.star, at: u.shop.at, t: now, offers: u.offers }; sp.save(); planner.decision('Bill offers: ' + (u.offers.map(tells).join('; ') || 'nothing right now'), 'You had ' + u.name + ' track him down');
}
async function trade(planner, u, o, now) {
  const sp = planner.sp, had = u.got || [], goods = u.goods; (u.trades ||= {})[o.code] = (u.trades[o.code] || 0) + 1; u.bought = now; u.got = [...new Set([...had, ...Object.keys(o.gives)])]; u.goods = { ...goods }; for (const [r, n] of Object.entries(o.brings)) u.goods[r] = (u.goods[r] || 0) + n; sp.save(); // before the command: a lost reply must not buy it twice
  try { await sp.act('POST', '/devices/' + u.shop.code + '/trades/' + o.code, {}, Object.keys(o.gives).length ? 'You can’t print it yet, and taking one apart brings its blueprint' : 'It is worth more than it costs'); }
  catch (e) { if (!gone(e)) { u.lost = o; sp.save(); throw e; } u.trades[o.code]--; Object.assign(u, { got: had, goods }); (u.shut ||= []).push(o.code); sp.save(); return planner.decision('Bill does not trade ' + tells(o) + ': ' + e.message, 'The server refused'); } finally { sp.expire(['devices', 'supplies', 'blueprints']); }
  planner.decision('Traded with Bill: ' + tells(o), 'You had ' + u.name + ' track him down');
}

export async function findBill(planner, s, now) {
  const p = planner.p, u = p.hunt, sp = planner.sp, e = s.all.find(x => x.code === u.who); if (!e) return; u.name = e.rep.name; const at = e.rep.travel ? goal(e.rep) : e.rep.location;
  if (!u.started && u.flown && at && at !== u.home) { u.started = now; sp.save(); }
  if (!u.ring && now - (u.mapped || 0) > HOUR) { u.mapped = now; const v = [...s.devices, ...s.remote].find(d => code(d) === e.rep.hosted_device_code), sky = v && roomy(v) ? await planner.sky().catch(() => null) : null; if (v && (sky || !roomy(v))) u.ring = sky ? ring(sky, SOL) : []; sp.save(); }
  if (u.trace && u.trace.stays && !u.shop && now - (u.asked || 0) >= EVERY) { u.asked = now; const y = await chase(planner, s, u.trace.first, now); if (y && !y.stays && y.stars.length) { u.trace = y; planner.decision('Bill has left ' + y.via.at(-1) + ' towards ' + y.stars[0].star + ', ' + u.name + ' follows', 'Your FTL Beacon there logged his direction, ' + y.v.join(', ')); } sp.save(); }
  if (u.lost && now - u.bought > PATIENCE) { const o = u.lost, l = Object.keys(o.gives); u.lost = null; if (l.length && !l.some(t => [...s.devices, ...s.remote].some(d => d.device_type === t))) { u.trades[o.code]--; u.got = u.got.filter(t => !l.includes(t)); } sp.save(); } // the reply was lost, and nothing came of it
  const n = nextStep(p, s, now); if (n.held) return;
  if (n.finished) { if (u.freight && p.pinned[u.freight] === PIN) delete p.pinned[u.freight]; p.hunt = null; sp.save(); return planner.decision(u.over && !u.started ? 'The search for Bill is called off' : u.shop ? u.name + ' is back from Bill’s shop' + ((u.got || []).length ? ' with ' + list(u.got.map(M.typeName)) : '') : u.name + ' is back from the search for Bill', 'You ordered it'); }
  if (n.print) { for (const t of n.print) await planner.addPrint(t, true); return planner.decision(things(n.print) + ' go to the front of the print list', 'Bill trades for them, and one FTL Beacon has to log his route'); }
  if (n.spot) { u.spot = { code: n.spot, star: SOL, t: now }; p.bill = { ...(p.bill || {}), beacon: u.spot }; u.asked = 0; sp.save(); return; } if (n.give) { u.done = now; sp.save(); return planner.decision('The search for Bill ends', n.give); }
  if (n.close) { u.done = now; sp.save(); return; } if (n.leave) { const left = u.goods; u.goods = null; sp.save(); return planner.decision(amounts(left) + ' stay at ' + u.shop.at, 'No Cargo Freighter could fetch them'); }
  if (n.hire) { u.freight = n.hire; p.pinned[n.hire] = PIN; sp.save(); return; }
  if (n.again) { u.again = now; u.started = u.flown = null; sp.save(); return planner.decision(u.name + ' fetches more FTL Beacons at ' + u.home, 'Bill changes direction at a star close to ' + SOL + ', and a beacon there logs where he flies on to'); }
  if (n.see) return see(planner, s, u, now); if (n.look) return look(planner, s, u, now); if (n.buy) return trade(planner, u, n.buy, now);
  if (n.ask) return ask(planner, u, now);
  if (!n.acts) return; let failed = null;
  for (const [path, b, text] of n.acts) {
    const key = path + ' ' + (b.command || ''); if (now - (planner.movedAt[key] || 0) < 9000) continue; planner.movedAt[key] = now;
    try { await sp.act('POST', path, b, 'You had ' + u.name + ' track down Bill'); if (u.no) delete u.no[key]; planner.note(text); if (b.command === 'repair') u.mended = now; if (b.command === 'decommission') (u.apart ||= []).push((s.devices.find(d => path.endsWith(code(d))) || {}).device_type); if (path.endsWith('/travel') && b.destination !== u.home) u.flown = now; }
    catch (err) { if (gone(err)) { const x = (u.no ||= {})[key] = (u.no[key] || 0) + 1; if (x >= TRIES && n.ring) { delete u.no[key]; u.ring = u.ring.filter(q => q !== n.ring); planner.decision('The ring around ' + SOL + ' goes without ' + n.ring, 'The server refused the flight there three times: ' + String(err.message).slice(0, 120)); } else if (x >= TRIES && path.endsWith('/travel')) { u.held = 'the flight to ' + b.destination + ' was refused three times, ' + String(err.message).slice(0, 120); planner.decision('The search for Bill stands still: ' + u.held); } } failed ||= err; }
  }
  sp.save(); sp.expire(['devices', 'replicant', 'supplies']); if (failed) throw failed;
}

const ORDER = /^(?:please\s+)?(?:find|follow|visit|look\s+for|search\s+for|hunt(?:\s+for|\s+down)?|track(?:\s+down)?|shop\s+at)\s+(?:the\s+)?(?:bill(?:[’']?s)?(?:\s+(?:shop|skunkworks))?|skunkworks)$/i, STATUS = /^(?:where\s+is\s+|the\s+search\s+for\s+)?(?:the\s+)?(?:bill|skunkworks)(?:[’']s\s+shop)?$/i, CANCEL = /^(?:cancel|stop|end)\s+(?:the\s+)?(?:search\s+for|hunt\s+for|looking\s+for|tracking(?:\s+down)?)?\s*(?:bill|skunkworks)$/i, GO = /^go\s+on\s+with\s+the\s+(?:search|hunt)(?:\s+for\s+bill)?$/i;
const last = (p, clock) => p.bill && p.bill.at ? ' He was last seen at ' + p.bill.at + ', ' + clock(p.bill.t) + '.' + ((p.bill.offers || []).length ? ' His offers there: ' + p.bill.offers.map(tells).join('; ') + '.' : '') : '';
// For “Bill”: what lies in his direction, and how old the catalogue is
async function around(planner, u, now) {
  if (!u.trace || !u.trace.v || u.shop) return ''; const sky = await planner.sky().catch(() => null), from = u.trace.from || u.spot.star, l = sky ? along(sky, from, u.trace.v) : []; if (!l.length) return '';
  return ' In his direction from ' + from + (l.length > 1 ? ' lie ' : ' lies ') + list(l.map(x => x.star + ' (' + x.ly + ' light years, ' + x.off + '° beside it)')) + ', by a catalogue of ' + sky.names.length + ' stars that is ' + Math.round(Math.max(0, now - sky.t) / HOUR) + ' h old.';
}
const taken = (p, s, e) => e === s.E ? mainFoothold(p) || mainOnly(p.scouting) || p.departure || p.assist || p.sol || (onTrail(p) && !p.trail.over) || (p.helps || {})[e.code] : [p.shop, p.sim, p.jobs, p.tour, p.gift, p.quest, p.world, p.study, p.scouting, ...ventures(p)].some(o => (o || {}).who === e.code) || (p.helps || {})[e.code] || (p.departures || {})[e.code];
export async function billCommand(raw, { sp, planner, s, who, ok, pausedNote, clock }) {
  const p = planner.p, u = p.hunt, t = raw.trim().replace(/[.!?]+$/, ''), say = text => ({ text }); if (![ORDER, STATUS, CANCEL, GO].some(r => r.test(t))) return null; const now = sp.now();
  if (STATUS.test(t)) { if (!u) return say('Nobody looks for Bill right now. “find Bill” sends a replicant after him.' + last(p, clock)); const n = nextStep(p, s, now); return say('The search for Bill, by ' + u.name + ': ' + n.text + (n.until ? ' ' + (/until$/.test(n.text) ? '' : 'until ') + clock(n.until) : '') + '.' + last(p, clock) + await around(planner, u, now)); }
  if (GO.test(t)) { if (!u) return say('Nobody looks for Bill right now.'); u.held = null; u.no = {}; sp.save(); return say('The search for Bill goes on.' + pausedNote); }
  if (CANCEL.test(t)) { if (!u) return say('Nobody looks for Bill right now.'); u.held = null; if (u.started || u.flown || u.again) Object.assign(u, { started: u.started || now, done: now, trace: null }); else u.over = true; sp.save(); return say('The search for Bill is called off' + (u.started ? ', ' + u.name + ' comes home.' : '.')); }
  if (u) return say(u.name + ' looks for Bill already. Type “Bill” to see how far it is.');
  const free = e => flies(e) && !!e.rep.name && !taken(p, s, e), named = who && who !== s.E ? who : null, e = named || (free(s.E) ? s.E : s.all.find(x => x !== s.E && free(x) && M.starOf(x.rep.location || '') === M.starOf(p.place || s.here)) || s.E);
  if (!flies(e)) return say(e.rep.name + ' has no vessel for this, it takes a HEAVEN Vessel or a Racing Vessel.'); if (!free(e)) return say(e.rep.name + ' has another order that needs its vessel. Name another replicant, for example “NAME: find Bill”.');
  const v = [...s.devices, ...s.remote].find(d => code(d) === e.rep.hosted_device_code) || {}, beacon = (p.bill || {}).beacon, there = beacon && [...s.devices, ...s.remote].some(d => code(d) === beacon.code && !d.stowed_in_device_code), sky = roomy(v) && planner.sky ? await planner.sky().catch(() => null) : null, post = posts([...s.devices, ...s.remote]), lack = sky ? ring(sky, SOL).filter(x => !post[x]) : [], places = Math.max(0, (v.stow_capacity ?? 5) - 1), kit = packing(lack.length && lack.length + (there ? 0 : 1), places).slice(0, places);
  if (!ok) return { text: e.rep.name + ' takes ' + things(kit) + ' along' + (lack.length ? ', sets beacons down ' + (there ? '' : 'at SOL and ') + 'at the stars around SOL (' + list(lack) + '), because Bill changes direction there, and waits until one logs him' : there ? ' and waits at the base until your beacon at ' + beacon.star + ' logs which way Bill leaves' : ', flies to SOL and sets a beacon down there, because Bill’s route leads through it') + '. Then it follows him, trades for what you can’t print yet and comes home. He moves about once a day, so this can take a day or two, and the vessel does nothing else meanwhile. At home one of each new device is taken apart to learn its blueprint. Go ahead?', question: 'Find Bill' };
  p.hunt = { who: e.code, name: e.rep.name, home: p.place || s.here, since: now, started: null, spot: there ? beacon : null, trace: null, shop: null, offers: null, got: [] }; sp.save(); return say(e.rep.name + ' looks for Bill. Type “Bill” to follow it.' + pausedNote);
}
