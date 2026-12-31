// Order “run the simulations”: a replicant with a vessel flies to the datacentre at MIRFAKA-OBJ-1, plugs into the replicant interface there and plays one timed scenario after another (simulation-player.js decides the moves).
// Each entry costs Compute Cores, which lie next to the interface and are used up. The score is the time until the goal is met, an attempt that is given up or times out scores nothing (guide).
// While it is plugged in, the server reports the virtual star cluster under the replicant's own paths. So store.js keeps what was known about it before (run.real), and nothing from in there gets into the stock, the star chart or the plan.
// It cannot steer anything outside meanwhile, and nothing of its own is in range. That is why everything it owns at the base goes to another replicant there before it leaves.
import * as M from './dashboard/model.js';
import { kindOf, keyOf, nextMoves, progress } from './simulation-player.js';
import { conditions, effort, goalOf, inside, isGear, isTool, nextSettings } from './terraform-player.js';
import { ventures } from './pilots.js';
import { contracted } from './station-jobs.js';

export const PLACE = 'MIRFAKA-OBJ-1', CORE = 'compute_core';
export const SCENARIOS = { mining_rush: ['Mining Rush', 1], resource_hunter: ['Resource Hunter', 1], hunter_gatherer: ['Hunter Gatherer', 1], mining_sprint: ['Mining Sprint', 2], terraforming_training_1: ['Terraforming Training', 0] }; // entry cost in Compute Cores (guide), the short ones first, and the training last. What the interface asks for counts.
const body = (a, now) => ({ scanned: !!(a.planet || a.moon || {}).scanned, seen: now, sites: (a.resource_sites || []).filter(x => x.site_type === 'salvage' || /-SAL-/.test(x.designation)).map(x => ({ id: x.designation, name: x.name, pct: x.resources_remaining_pct || {} })) });
const TRIES = 3, MIN = 60000, PLACES = 12000, WRECK = 20000, code = d => d.device_code, plain = t => /^[\w-]{1,60}$/.test(t || ''), short = (t, n) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n), upper = t => t.charAt(0).toUpperCase() + t.slice(1);
// What a replicant plays that has yet to be copied stands with the order for the copy (p.clone.sim) and becomes an order of its own as soon as it is there (replicate.js)
export const namesOf = l => l.map(c => (SCENARIOS[c] || [M.typeName(c)])[0]).join(', '), playsNext = p => p.clone && p.clone.sim ? ', then it plays ' + namesOf(p.clone.sim) : '';
export const newSim = (who, name, list, home, now) => ({ who, name, home, list, since: now, site: null, offers: null, run: null, done: [], logs: [] });
const goal = x => (x.travel || {}).final_destination || (x.travel || {}).destination || x.location, cores = n => n + (n === 1 ? ' Compute Core' : ' Compute Cores'), gone = e => e.status >= 400 && e.status < 500 && e.status !== 429;
export const title = (u, c) => (((u.offers || []).find(o => o.code === c) || {}).name) || (SCENARIOS[c] || [M.typeName(c)])[0];
const price = (u, c) => ((u.offers || []).find(o => o.code === c) || { n: (SCENARIOS[c] || [0, 1])[1] }).n, clock = s => s < 5400 ? Math.floor(s / 60) + ' min ' + Math.round(s % 60) + ' s' : Math.floor(s / 3600) + ' h ' + Math.round(s % 3600 / 60) + ' min';
// Its vessel takes nothing else from the order until it is over, and at the base it only prints the Compute Cores it still lacks
export const plugged = (p, c) => !!p.sim && p.sim.who === c;
export const mayPrint = (p, c) => p.sim.ready ? [] : [CORE];

// What comes next: { text } with act: [path, body, message], or find, offers, enter, finished, print
export function nextStep(p, s, now) {
  const u = p.sim, e = s.all.find(x => x.code === u.who); if (!e) return { text: 'waits until its replicant reports again' }; const who = e.rep.name, k = u.run; if (k) return { text: who + ' plays “' + title(u, k.scenario) + '”' + (k.text ? ': ' + k.text : ''), until: null };
  if (u.entering) return { text: who + ' enters “' + title(u, u.entering.scenario) + '”', check: true };
  if (u.held) return { text: u.held + ' Type “go on with the simulations” for the next one', held: true };
  const ship = e.rep.hosted_device_code, fleet = [...s.devices, ...s.remote], host = fleet.find(d => code(d) === ship) || {}, flight = e.rep.travel, at = flight ? null : e.rep.location, mine = fleet.filter(d => d.device_type === CORE && !(u.no || {})[code(d)]), aboard = mine.filter(d => d.stowed_in_device_code === ship);
  if (flight) return { text: who + ' is on its way to ' + goal(e.rep), until: flight.arrives_at ? Date.parse(flight.arrives_at) : null };
  const fly = to => ({ text: 'next: ' + who + ' flies to ' + to, act: ['/replicants/' + u.who + '/travel', { destination: to }, who + ' flies to ' + to + ' for the simulations'], key: u.who }), order = (d, b, text) => ({ text: 'next: ' + text, act: ['/devices/' + code(d), b, upper(text)], key: code(d) });

  // An order it is out for already gets finished first, also the way home
  const other = (p.helps || {})[u.who] || (p.departures || {})[u.who] || [...ventures(p), p.scouting].some(o => o && o.who === u.who) || (p.shop || {}).who === u.who || contracted(p, u.who);
  // What it owns at the base goes to another replicant there, best to the one in the System Hub, which never leaves
  const handOver = () => {
    const home = M.starOf(u.home), near = s.all.filter(x => x.code !== u.who && !x.rep.travel && M.starOf(x.rep.location) === home), keeper = near.find(x => x.host && x.host.device_type === 'system_hub') || near[0], d = keeper && s.devices.find(d => d.replicant_code === u.who && code(d) !== ship && M.starOf(d.location) === home && !d.travel && !d.stowed_in_device_code && !d.attached_to_device_code && !(u.kept || []).includes(code(d)));
    return d ? order(d, { command: 'change_owner', target: keeper.code }, 'hand ' + M.typeName(d.device_type) + ' ' + code(d) + ' over to ' + keeper.rep.name + ', because ' + who + ' can’t steer it from there') : null;
  };
  if (at !== PLACE && M.starOf(at) === M.starOf(u.home)) {
    const room = Math.max(0, (host.stow_capacity ?? 5) - (host.stow_used ?? 0)), need = u.list.reduce((a, c) => a + price(u, c), 0), want = Math.min(need, aboard.length + room), lacks = want - aboard.length;
    if (lacks > 0) {
      const d = mine.find(d => d.location === at && !d.travel && !d.stowed_in_device_code && !d.delivery && /^(idle|inactive|deployed)$/.test(d.status || 'idle'));
      if (d) return d.replicant_code !== u.who && !(u.kept || []).includes(code(d)) ? order(d, { command: 'change_owner', target: u.who }, 'hand a Compute Core over to ' + who) : order(d, { command: 'stow', target: ship }, 'take Compute Core ' + (aboard.length + 1) + ' of ' + want + ' aboard');
      if (u.home && at !== u.home) return other ? { text: 'comes after the other order of ' + who } : fly(u.home); // copied at the System Hub, for example: the Compute Cores and the materials for them are at the base
      const coming = p.prints.filter(t => t === CORE).length + s.running.filter(x => x.type === CORE).length + s.printer.reduce((a, x) => a + x.waitingPrints.filter(t => t === CORE).length, 0);
      return { text: 'waits until ' + cores(lacks) + (lacks === 1 ? ' is' : ' are') + ' printed', ...(coming < lacks ? { print: lacks - coming } : {}) };
    }
    if (need && !want) return { text: 'finds no room for a Compute Core aboard', finished: true };
    if (!u.ready) return { text: 'has everything aboard', ready: true }; // from now on the vessel starts no print any more
    if (other) return { text: 'comes after the other order of ' + who };
    if (e.rep.printing || (e.rep.print_queue || []).length) return { text: who + ' leaves once its vessel has finished printing' };
    return handOver() || fly(PLACE);
  }
  if (at !== PLACE) return other ? { text: 'comes after the other order of ' + who } : fly(PLACE);
  if (!u.site) return { text: who + ' looks for the replicant interface at ' + PLACE, find: true };
  const left = handOver(); if (left) return left; if (!u.offers || u.offers.some(o => o.long === undefined)) return { text: who + ' looks at the scenarios', offers: true };
  const loose = mine.filter(d => d.location === PLACE && !d.travel && !d.stowed_in_device_code), have = aboard.length + loose.length, next = u.list.find(c => u.offers.some(o => o.code === c && (o.type === CORE || !o.n) && o.n <= have));
  if (!next) return { text: 'is done', finished: true };
  if (loose.length < price(u, next)) return order(aboard[0], { command: 'deploy' }, 'set a Compute Core down at ' + PLACE + ' for “' + title(u, next) + '”');
  return { text: 'next: ' + who + ' enters “' + title(u, next) + '”', enter: next };
}

const own = (l, u) => (l || []).find(x => x.is_mine && x.replicant_name === u.name) || (l || []).find(x => x.is_mine) || null;
// What was known before plugging in stands in for what the server reports from in there. Kept before the command is sent, because its reply can get lost.
function plugIn(s, u, scenario, now) {
  const e = s.all.find(x => x.code === u.who), ship = e.rep.hosted_device_code, keep = [...s.devices, ...s.remote].filter(d => code(d) === ship || d.stowed_in_device_code === ship || (d.replicant_code === u.who && d.location !== PLACE));
  return { who: u.who, scenario, since: now, star: null, stars: [], real: { rep: e.rep, devices: keep.map(({ shared, stays, reserved, delivery, busy, ...d }) => d) } };
}
function begin(planner, u, r, now) {
  const { scenario, real } = u.entering, o = u.offers.find(x => x.code === scenario);
  u.run = { id: r.simulation_id, scenario, kind: kindOf(o), target: o.target, who: u.who, ship: ((r.devices || []).find(d => /_vessel$/.test(d.device_type)) || {}).device_code || null, star: r.starting_star || null, since: r.started_at ? Date.parse(r.started_at) : now, hours: r.timeout_hours || o.hours, real, stars: [], maps: {}, used: [], camp: null, stock: {}, totals: {}, spent: 0, printed: 0, turned: {}, dry: {}, no: {}, log: [] };
  u.entering = null; planner.sp.simEvents = []; planner.sp.save(); planner.decision(real.rep.name + ' entered “' + title(u, scenario) + '”: ' + short(o.description, 160), 'You ordered the simulations');
}

const readOffers = r => (r.scenarios || []).filter(x => plain(x.code)).map(x => ({ code: x.code, name: short(x.name || M.typeName(x.code), 40), description: short(x.description, 300), long: short(x.long_description, 4000), goal: short(x.objective_type, 60), target: Number(x.objective_target) || 0, type: (x.entry_cost || {}).device_type || null, n: Number((x.entry_cost || {}).quantity) || 0, hours: Number(x.timeout_hours) || 8 }));
// “scenarios”: what the interface offers, in full, also while a run is under way. “simulation log”: how the runs went, minute by minute.
export async function scenarios(planner) {
  const u = planner.p.sim; if (!u || !u.site) return 'The scenarios can only be read once a replicant has found the interface at ' + PLACE + '.';
  const l = await planner.sp.peek('/devices/' + u.site + '/simulate').then(readOffers).catch(() => []); // while it is plugged in the interface doesn’t answer, then what it said before counts
  if (l.length) { u.offers = l; planner.sp.save(); }
  return (u.offers || []).map(o => o.name + ' (' + o.code + '): ' + (o.n ? o.n + ' × ' + M.typeName(o.type) : 'costs nothing') + ', ' + o.hours + ' h, goal ' + (o.goal ? o.goal + ' ' : '') + o.target + '\n' + (o.long || o.description)).join('\n\n') || 'The interface offers nothing.';
}
export function journal(planner) {
  const u = planner.p.sim; if (!u) return 'No simulation is ordered.'; const lines = l => (l || []).map(x => clock(x[0]) + ': ' + (x[1] === null ? x[5] : x[1] + ', ' + x[2] + ' mining, ' + x[3] + ' searching, belt ' + (x[4] + 1) + ', ' + x[5])).join('\n');
  return [...(u.run ? [title(u, u.run.scenario) + ', under way\n' + lines(u.run.log) + (u.run.kind === 'terraform' && u.first ? '\nFirst report: ' + u.first : '')] : []), ...(u.logs || []).map(x => title(u, x.code) + ', ' + (x.failed || 'finished in ' + clock(x.seconds)) + '\n' + lines(x.log))].join('\n\n') || 'Nothing has been played yet.';
}

export async function runSimulations(planner, s, now) {
  const p = planner.p, u = p.sim, sp = planner.sp; if (!u || u.run) return; const n = nextStep(p, s, now), e = s.all.find(x => x.code === u.who); if (e) u.name = e.rep.name;
  if (n.ready) { u.ready = true; sp.save(); return; }
  if (n.print) { for (let i = 0; i < n.print; i++) await planner.addPrint(CORE, true); planner.decision(cores(n.print) + ' go to the front of the print list', 'Each simulation costs some'); return; }
  if (n.finished) {
    const done = u.done || [], rest = u.list.map(c => title(u, c)); p.sim = null; sp.save();
    return planner.decision('The simulations are over' + (done.length ? ': ' + done.map(x => title(u, x.code) + ' in ' + clock(x.seconds)).join(', ') : '') + (rest.length ? '. Too few Compute Cores were left for ' + rest.join(' and ') : '') + '. ' + (e ? e.rep.name : 'Its replicant') + ' stays where it is', 'You ordered them');
  }
  if (n.find) {
    const r = await sp.get('/replicants/' + u.who + '/scan/devices?device_type=replicant_interface'), d = (r.devices || []).find(d => d.device_type === 'replicant_interface' && d.location === PLACE && plain(d.device_code)); if (d) { u.site = code(d); sp.save(); return; }
    if ((u.looks = (u.looks || 0) + 1) >= TRIES) { p.sim = null; planner.decision('No replicant interface is to be found at ' + PLACE + ', the simulations are off', 'Without one there are none'); } return;
  }
  if (n.offers) {
    const r = await sp.get('/devices/' + u.site + '/simulate'); u.offers = readOffers(r); sp.save();
    planner.decision('The interface at ' + PLACE + ' offers ' + u.offers.map(o => o.name + ' (' + (o.n ? o.n + ' × ' + M.typeName(o.type) : 'costs nothing') + ', ' + o.hours + ' h)').join(', '), 'You ordered the simulations'); return;
  }
  if (n.check) { const r = own((await sp.peek('/devices/' + u.site + '/simulate/active')).simulations, u); if (r && r.scenario_code === u.entering.scenario) return begin(planner, u, r, now); u.entering = null; sp.save(); return; } // the reply got lost: is it in?
  if (n.enter) {
    u.entering = plugIn(s, u, n.enter, now); sp.save();
    try { begin(planner, u, await sp.act('POST', '/devices/' + u.site + '/simulate', { scenario: n.enter, replicant_code: u.who }, 'You ordered the simulations'), now); }
    catch (err) { if (gone(err)) { u.entering = null; if ((u.tries = (u.tries || 0) + 1) >= TRIES) { u.tries = 0; u.held = 'The interface refused “' + title(u, n.enter) + '”: ' + short(err.message, 160) + '.'; planner.decision(u.held, 'It was refused ' + TRIES + ' times'); } sp.save(); } throw err; }
    finally { sp.expire(['devices']); }
    return;
  }
  if (!n.act || now - (planner.movedAt[n.key] || 0) < 9000) return; const [path, b, text] = n.act; planner.movedAt[n.key] = now;
  try { await sp.act('POST', path, b, 'You ordered the simulations'); }
  catch (err) { if (gone(err) && b.command) { const l = u.tired ||= {}; if ((l[n.key] = (l[n.key] || 0) + 1) >= TRIES) { if (b.command === 'change_owner') (u.kept ||= []).push(n.key); else (u.no ||= {})[n.key] = true; } } sp.save(); throw err; }
  finally { sp.expire(['devices', 'replicant']); }
  planner.note(text);
}

// How a run ended: the server keeps a list of all of them. null while it is still going.
async function ending(sp, k) {
  const l = (await sp.peek('/accounts/simulations')).simulations || [], x = l.find(x => k.id != null && (x.id === k.id || x.simulation_id === k.id)) || l.find(x => x.scenario_code === k.scenario && Date.parse(x.started_at) > k.since - 2 * MIN); if (!x) return null; // the list may count differently, but nobody else of ours plays the same one at that time
  return x.score_seconds > 0 || x.completed_at ? { seconds: x.score_seconds, mined: x.resources_mined, printed: x.devices_printed } : x.abandoned_at ? { failed: 'was given up' } : x.timed_out_at ? { failed: 'ran out of time' } : null;
}
async function finish(planner, u, end) {
  const sp = planner.sp, k = u.run, name = title(u, k.scenario); u.list = u.list.filter(c => c !== k.scenario); u.run = null; (u.logs ||= []).unshift({ code: k.scenario, ...end, log: k.log }); u.logs.length = Math.min(u.logs.length, 8); sp.expire(['replicant', 'devices', 'supplies', 'account', 'boards', ...(k.kind === 'terraform' ? ['blueprints'] : [])]); sp.save();
  if (end.failed) { u.held = '“' + name + '” ' + end.failed + ' at ' + (k.text || 'the start') + '.'; sp.save(); return planner.decision(u.held + ' The remaining Compute Cores stay aboard', 'An attempt without a score is worth a look before the next one'); }
  (u.done ||= []).push({ code: k.scenario, ...end }); sp.save(); const board = await sp.get('/leaderboards/simulations/' + k.scenario).catch(() => null), rank = ((board || {}).entries || []).find(x => x.replicant_code === u.who);
  planner.decision(u.name + ' finished “' + name + '” in ' + clock(end.seconds) + (rank ? ', place ' + rank.rank + ' on the leaderboard' : '') + (k.kind === 'terraform' ? '. That unlocks the terraforming devices for real planets' : ': ' + end.mined + ' mined, ' + end.printed + ' printed'), 'You ordered the simulations');
}

// One round of the training: get the devices to the planet, then set them after every report of the monitor (terraform-player.js)
const PLACED = /^[A-Z]+-\d+(-\d+)?$/, EVENT = 'terraform.status';
async function findPlanet(sp, k, t, gear, ship) {
  const o = (gear.find(d => PLACED.test(d.location || '')) || ship).location || '', here = PLACED.test(o) ? o : null, star = M.starOf(ship.location || k.star || ''); if (here && conditions(((await sp.peek('/locations/' + here)) || {}).planet)) return here;
  const r = await sp.act('POST', '/replicants/' + k.who + '/scan', {}, 'Simulation: scans ' + star, true).catch(err => { if (!gone(err)) throw err; return null; }), map = r && r.planets ? r : (await sp.peek('/locations/' + star).catch(() => null)) || {}, count = {}; for (const d of gear) count[d.device_type] = (count[d.device_type] || 0) + 1;
  const names = (map.planets || []).flatMap(x => [x.designation, ...(Array.isArray(x.moons) ? x.moons.map(m => m.designation) : [])]).filter(n => PLACED.test(n || '')).slice(0, 30), list = []; for (const n of names) { const b = (await sp.peek('/locations/' + n).catch(() => null)) || {}, x = conditions(b.planet || b.moon); if (x) list.push({ n, cost: effort(x, t.range, count) }); }
  return (list.sort((a, b) => a.cost - b.cost)[0] || {}).n || here || names[0] || null;
}
async function trainRound(planner, u, k, devices, ship, now) {
  const sp = planner.sp, t = k.training ||= {}, gear = devices.filter(isGear), events = (sp.simEvents || []).filter(e => e.event === EVENT && (e.payload || {}).attributes); sp.simEvents = [];
  // What is refused rests, each time twice as long, up to a quarter of an hour: there are two dozen devices, and the server takes only 60 commands a minute
  const put = async (path, body, text, method = 'POST') => { const what = path + ' ' + (body.command || method); if ((k.no[what] || {}).until > now) return false; try { await sp.act(method, path, body, 'Simulation: ' + text, true); delete k.no[what]; return true; } catch (err) { if (!gone(err)) throw err; if (/already/i.test(err.message)) return true; const x = k.no[what] ||= { n: 0 }; if (++x.n % TRIES === 0) { x.until = now + MIN * Math.min(15, 2 ** (x.n / TRIES - 1)); if (x.n <= TRIES * 2) planner.decision('The simulation refused “' + text + '”: ' + short(err.message, 200)); } return false; } };
  const rests = (path, what) => ((k.no[path + ' ' + what] || {}).until || 0) > now, note = text => { k.text = text; if (!k.log.length || now - k.log[0][0] * 1000 - k.since >= MIN) k.log.unshift([Math.round((now - k.since) / 1000), null, 0, 0, 0, text]); sp.save(); };
  if (!t.range) { const o = (u.offers || []).find(o => o.code === k.scenario) || {}, l = await sp.peek('/species').catch(() => null); Object.assign(t, goalOf([o.long, o.description].join(' '), (l || {}).species || [])); planner.decision('The planet is to suit ' + t.species + ': ' + Object.entries(t.range).map(([a, r]) => a + ' ' + r.join(' to ')).join(', '), 'That is what the scenario asks for'); }
  if (!t.body) { if ((t.next || 0) > now) return; t.body = ship.travel ? null : await findPlanet(sp, k, t, gear, ship); if (!t.body) { t.next = now + MIN; return note('looks for the planet'); } planner.decision('“' + title(u, k.scenario) + '” takes place at ' + t.body, 'The planet the devices are at, or the one closest to the goal'); }
  // The devices come along: those aboard, those that fly by themselves, and the others are fetched
  const away = gear.filter(d => !d.stowed_in_device_code && !d.travel && d.location !== t.body && !rests('/devices/' + code(d), 'travel') && !rests('/devices/' + code(d), 'stow')), flies = d => (d.features || []).includes('cruise') || (d.available_commands || []).includes('travel');
  for (const d of away.filter(flies)) await put('/devices/' + code(d), { command: 'travel', destination: t.body }, M.typeName(d.device_type) + ' flies to ' + t.body);
  if (ship.travel) return note('is on its way to ' + goal(ship)); const fetch = away.filter(d => !flies(d));
  if (fetch.length) { const near = fetch.filter(d => d.location === ship.location); for (const d of near) await put('/devices/' + code(d), { command: 'stow', target: k.ship }, M.typeName(d.device_type) + ' comes aboard'); if (!near.length) await put('/replicants/' + k.who + '/travel', { destination: fetch[0].location }, 'flies to ' + fetch[0].location); return note('fetches the devices for ' + t.body); }
  if (ship.location !== t.body && gear.some(d => d.stowed_in_device_code)) { await put('/replicants/' + k.who + '/travel', { destination: t.body }, 'flies to ' + t.body); return note('flies to ' + t.body); }
  for (const d of gear) if (d.stowed_in_device_code && !rests('/devices/' + code(d), 'deploy') && await put('/devices/' + code(d), { command: 'deploy' }, M.typeName(d.device_type) + ' is set down at ' + t.body)) Object.assign(d, { stowed_in_device_code: null, location: t.body });
  // What the monitor reports, newest first. Before its first report, and if none comes for long, the map says where the planet stands.
  let report = null; const e = events.find(e => !e.payload.body || e.payload.body === t.body);
  if (e) { const at = Date.parse(e.created_at || e.timestamp || '') || now; if (t.reported && at > t.reported) t.tick = Math.min(t.tick || Infinity, (at - t.reported) / events.length); t.reported = at; t.asked = now; report = e.payload; }
  else if (now - (t.asked || 0) > (t.reported ? Math.max(90000, 3 * (t.tick || 0)) : 30000)) {
    t.asked = now; const b = await sp.peek('/locations/' + t.body), x = conditions(b.planet || b.moon); if (x && (!t.x || Object.keys(x).some(a => x[a] !== t.x[a]))) report = { attributes: Object.fromEntries(Object.entries(x).map(([a, value]) => [a, { value, ...(t.x ? { delta: value - t.x[a] } : {}) }])) };
    if (t.reported && now - t.reported > 6 * Math.max(60000, t.tick || 0)) t.on = Object.fromEntries(Object.entries(t.on || {}).filter(([c]) => gear.some(d => code(d) === c && isTool(d)))); // silent for long: the monitor gets switched on again
  }
  if (report && u.traced !== k.id) { u.traced = k.id; u.first = JSON.stringify(report).slice(0, 1500); }
  const n = nextSettings(t, { now, devices: gear, report }); for (const a of n.acts) if (!rests(a.path, a.body.command || a.method) && await put(a.path, a.body, a.text, a.method)) a.done();
  if (report && inside(t.x, t.range).length === 7 && !t.right) { t.right = now; planner.decision('Everything at ' + t.body + ' suits ' + t.species + ' after ' + clock((now - k.since) / 1000), 'The monitor reports it'); }
  note(n.text);
}

// One round inside. Called every few seconds next to the plan, because everything runs faster there.
export async function playRound(planner) {
  const p = planner.p, u = p.sim, k = (u || {}).run, sp = planner.sp, now = sp.now(); if (!k || !p.on) return; const outage = sp.outage(); if (outage && outage.wait > 0) return;
  const known = new Set(k.real.devices.map(code)), list = []; for (let c = null, i = 0; i < 5; i++) { const r = await sp.peek('/devices?limit=200&replicant_code=' + k.who + (c ? '&cursor=' + encodeURIComponent(c) : '')); list.push(...(r.devices || [])); c = r.next_cursor; if (!c) break; }
  const devices = list.filter(d => !known.has(code(d)) && !(d.device_type === CORE)), ship = devices.find(d => code(d) === k.ship) || devices.find(d => d.hosting_replicant && d.hosting_replicant.replicant_code === k.who);
  if (ship) k.ship = code(ship); // the real vessel is back in the list once the run is over
  if (!ship || now > k.since + k.hours * 60 * MIN) { const end = await ending(sp, k); if (end) return finish(planner, u, end); if (!ship) { k.text = 'waits for the vessel'; return; } }
  if (!k.stars.length) { const r = await sp.peek('/replicants/' + k.who + '/stars?per_page=50'); k.stars = (r.stars || []).filter(x => plain(x.designation) && x.position).map(x => ({ star: x.designation, pos: x.position })).slice(0, 50); if (u.local) k.lost = k.stars.map(x => x.star); } // in an earlier run no other star could be reached, so this one loses no time over it
  if (k.kind === 'terraform') return trainRound(planner, u, k, devices, ship, now);
  for (const e of sp.simEvents || []) for (const b of [(e.payload || {}).report || {}]) { if (b.site && b.resources) k.totals[b.site] ??= b.resources; for (const x of (b.belt && b.belt.resource_sites) || []) k.totals[x.designation] ??= Object.fromEntries(Object.entries(x.resources || {}).map(([r, y]) => [r, y.original ?? y])); }
  for (const e of sp.simEvents || []) { const b = e.payload || {}; for (const x of e.event === 'salvage.discovered' ? [b] : ((b.report || {}).salvage || [])) if (x.designation) k.totals[x.designation] ??= x.resources || x.resources_remaining || {}; }
  const fresh = (sp.simEvents || []).some(e => /search\.completed|depleted/.test(e.event)); const news = (sp.simEvents || []).filter(e => /salvage|scan\.completed|depleted/.test(e.event)).flatMap(e => [e.location, (e.payload || {}).location, (e.payload || {}).scan_target]); sp.simEvents = [];
  if (k.camp && !ship.travel && M.starOf(ship.location) === M.starOf(k.camp) && (fresh || !k.sites || k.sitesOf !== k.camp || now - k.seen >= PLACES)) {
    const [a, b] = await Promise.all([sp.peek('/locations/' + k.camp), sp.peek('/inventory?location=' + k.camp)]); k.sites = a.resource_sites || []; k.sitesOf = k.camp; k.seen = now; const l = M.inventory(b); if (l[k.camp]) k.stock[k.camp] = l[k.camp];
  }
  const home = M.starOf(ship.location); if (!k.camp && home && k.maps[home] && !k.maps[home].belts.length && !(k.asked ||= {})[home]) { k.asked[home] = true; const b = ((await sp.peek('/locations/' + home + '-BELT-1').catch(() => null)) || {}).belt; if (b) k.maps[home].belts = [{ at: b.designation, density: b.density, resources: b.resources }]; } // a scan that named no belt: is there really none?
  // The planets around the camp: which are there, what lies on them, and how much is left where a drone digs
  if (k.camp && !k.bodies && k.kind !== 'pile') { const l = (k.planets || {})[M.starOf(k.camp)] || [], names = l.length ? l : Array.from({ length: 12 }, (x, i) => M.starOf(k.camp) + '-' + (i + 1)); k.bodies = {}; for (const at of names.slice(0, 20)) { const a = await sp.peek('/locations/' + at).catch(err => { if (!gone(err)) throw err; return null; }); if (a) k.bodies[at] = body(a, now); else if (!l.length) break; } }
  for (const d of devices) if (d.mining && d.mining.quantity_mined > 0 && (k.bodies || {})[d.location]) { // what a cycle brought tells what a wreck held: a twentieth each
    const n = Math.floor((now - Date.parse(d.mining.started_at)) / 40000), l = k.bodies[d.location].sites; if (n > 0 && l.length === 1 && !(k.totals[l[0].id] || {})[d.mining.resource_type]) (k.totals[l[0].id] ||= {})[d.mining.resource_type] = d.mining.quantity_mined / n * 20;
  }
  for (const [at, b] of Object.entries(k.bodies || {})) {
    const there = devices.some(d => d.location === at && d.device_type === 'mining_drone'); if (!(news.includes(at) || (there && now - b.seen >= WRECK) || (b.left && !there))) continue;
    const [a, i] = await Promise.all([sp.peek('/locations/' + at), sp.peek('/inventory?location=' + at)]), l = M.inventory(i); k.bodies[at] = { ...body(a, now), scanned: b.scanned || news.includes(at) || !!(a.planet || a.moon || {}).scanned, left: there }; if (l[at]) k.stock[at] = l[at];
  }
  const n = nextMoves(k, { now, devices, sites: k.sitesOf === k.camp ? k.sites : null, costs: planner.sp.costsNow(), times: planner.sp.costsNow('print_time') }); k.text = n.text;
  if (!k.log.length || now - k.log[0][0] * 1000 - k.since >= MIN) k.log.unshift([Math.round((now - k.since) / 1000), Math.floor(progress(k)), devices.filter(d => d.device_type === 'mining_drone').length, devices.filter(d => d.device_type === 'survey_drone').length, k.used.length, n.text]);
  for (const a of n.acts) {
    try {
      const r = await sp.act(a.method || 'POST', a.path, a.body, 'Simulation: ' + a.text, true);
      if (a.scan) { const m = r && r.asteroid_belt ? r : await sp.peek('/locations/' + a.scan); if (m && (m.asteroid_belt || m.system_scanned)) { (k.planets ||= {})[a.scan] = [...((m || {}).planets || [])].flatMap(x => [x.designation, ...(Array.isArray(x.moons) ? x.moons.map(y => y.designation) : [])]).filter(x => /^[A-Z]+-\d+(-\d+)?$/.test(x || '')); k.maps[a.scan] = { belts: ((m.asteroid_belt || {}).belts || []).map(b => ({ at: b.designation, density: b.density, resources: b.resources })) }; } }
      if (a.print) { k.printed++; const c = sp.costsNow()[a.print] || {}; k.spent += Object.values(c).reduce((x, y) => x + y, 0); if (k.stock[k.camp]) for (const r in c) k.stock[k.camp][r] = Math.max(0, (k.stock[k.camp][r] || 0) - c[r]); k.seen = 0; }
    } catch (err) {
      if (!gone(err)) throw err; if (a.body.resource_type && k.camp) k.dry[((devices.find(d => a.path === '/devices/' + code(d)) || {}).location || k.camp) + ' ' + a.body.resource_type] = now + MIN; if (a.body.destination && /unknown star/i.test(err.message)) { if ((k.lost ||= []).push(a.body.destination) > 1) { k.lost = k.stars.map(x => x.star); u.local = true; } continue; } const what = a.path + ' ' + keyOf(a.body), x = k.no[what] ||= { n: 0 }; if (++x.n % TRIES === 0) { x.until = now + MIN; if (x.n <= TRIES * 2) planner.decision('The simulation refused “' + a.text + '”: ' + short(err.message, 200)); } // three times in a row is worth a rest and a note
    }
  }
  sp.save();
}
// “cancel simulations”. An attempt under way is lost, and so are its Compute Cores.
export async function callOff(planner) {
  const p = planner.p, u = p.sim; if (!u.run) { p.sim = null; planner.sp.save(); return 'The simulations are called off. ' + (u.name || 'The replicant') + ' stays where it is, and its Compute Cores stay aboard.'; }
  await planner.sp.act('DELETE', '/devices/' + u.site + '/simulate/' + u.run.id, {}, 'You gave the simulation up', true); const name = title(u, u.run.scenario); p.sim = null; planner.sp.expire(['replicant', 'devices', 'supplies', 'account']); planner.sp.save(); return '“' + name + '” is given up, and the simulations are called off. An attempt without an end scores nothing.';
}
