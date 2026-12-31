// Order “terraform PLANET”: makes a real planet fit for humans, so that settlers can move in. A Survey Drone flies ahead and measures it, the base prints the devices, Surge Carriers bring them, and a replicant in the system steers them.
// How strongly each device runs is worked out like in the training (terraform-player.js), once for every report of the Terraform Monitor.
// Terraforming devices can't be stowed (no feature “stow”), so they hang on something with a surge drive and several places. Nothing reaches a system without a relay from home, so the replicant has to be there and also sends the carriers back.
// What every barren planet needs gets printed at once, the rest once the planet is measured: as much as makes the slowest attribute faster and leaves the base part of its stock. If an attribute doesn't move later on, another device follows.
// The Atmospheric Regulator, which ends it, takes one of each device as a component, and a Processing Array. As long as nobody knows how to make that one, the devices hold the planet where it is.
// It is too large for any carrier, so it flies folded like a System Hub and is unfolded on site (seen on 2026-12-31: “Cannot attach a large device”). What is refused three times rests until the user says “go on”, and only that: until 1.12.0 everything stood still then, and the planet drifted off.
import * as M from './dashboard/model.js';
import { HUMANS, TOOLS, conditions, inside, isGear, isMonitor, isRegulator, level, nextSettings } from './terraform-player.js';
import { largeLoad } from './transport.js';
import { aboard, orders } from './delivery.js';
import { things } from './contribute.js';
import { form } from './hub-move.js';

export const BASIC = { terraform_monitor: 1, atmo_processor: 1, gas_separator: 1, filtration_array: 1, aquifer_tap: 1, bio_seeder: 1 }, REGULATOR = 'atmospheric_regulator';
const MIN = 60000, HOUR = 60 * MIN, PIN = 'terraforming', DRONE = 'survey_drone', KEEPER = 'maintenance_drone', CARRIER = 'surge_carrier', PLACES = 4, LIFTS = 3, MOST = 13, EACH = 3, SHARE = .6, QUICK = 40, AHEAD = 24, AGAIN = 6, TRIES = 3, BATCH = 8, LATE = 45000;
const REVERSIBLE = ['atmo_processor', 'gas_separator', 'aquifer_tap'], code = d => d.device_code, name = d => M.typeName(d.device_type) + ' ' + code(d), can = (d, x) => (d.features || []).includes(x), sum = o => Object.values(o).reduce((a, b) => a + b, 0), gone = err => err.status >= 400 && err.status < 500 && err.status !== 429, short = (t, n = 160) => String(t || '').slice(0, n);
const idle = d => !d.travel && /^(idle|reserved|inactive|deployed)?$/.test(d.status || ''), loose = d => idle(d) && !d.stowed_in_device_code && !d.attached_to_device_code, goal = d => (d.travel || {}).final_destination || (d.travel || {}).destination, due = d => Date.parse((d.travel || {}).final_arrives_at || (d.travel || {}).arrives_at) || null, places = d => d.attach_capacity || 1, reach = d => d.in_control_range !== false, bare = d => !d.travel && !d.stowed_in_device_code && !d.attached_to_device_code;
// flat: flies as it is. open, compact or changing: what has to be folded for a flight and unfolded before it works
export const shape = (u, d, now) => can(d, 'modular') ? form(d, (u.folds || {})[code(d)] || {}, now) : 'flat', keyOf = (path, b) => path + ' ' + b.command + (b.device || b.destination || '');
const offline = f => f === 'compact' || f === 'changing';
const list = l => l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l.at(-1) : l[0] || '', counted = l => l.reduce((o, t) => ({ ...o, [t]: (o[t] || 0) + 1 }), {}), kinds = o => list(Object.entries(o).filter(([, n]) => n > 0).map(([t, n]) => things(t, n)));
// No other automation uses what belongs to it, and its pilot takes no other orders: the devices only listen to somebody on site
export const joins = (p, d) => !!p.world && [...p.world.codes, ...p.world.parts, ...p.world.lifts, p.world.drone].includes(code(d));
export const tends = (p, c) => !!p.world && p.world.who === c;
// The regulator with everything it is made of, down to the Compute Cores of its Processing Array, one entry per device
export function regulatorSet(s) { const made = t => [t, ...Object.entries((((s.L || {}).plans || []).find(b => b.device_type === t) || {}).components || {}).flatMap(([c, n]) => Array(n).fill(c).flatMap(made))]; return made(REGULATOR); }
// Only an Autofactory can print them (guide)
export const factoryOnly = t => isGear({ device_type: t });

// Which attribute takes longest with these devices, in ticks. base: what the planet does by itself per tick, once that is known
export function slowest(x, range, count, base = {}) {
  const off = (a, y) => y < range[a][0] ? range[a][0] - y : y > range[a][1] ? range[a][1] - y : 0; let worst = { a: null, up: 0, ticks: 0 };
  for (const a in range) {
    const now = off(a, x[a]), miss = now || off(a, x[a] + AHEAD * (base[a] || 0)); if (!miss) continue; const up = Math.sign(miss);
    const power = Object.entries(TOOLS).reduce((s, [t, e]) => s + (Object.keys(e)[0] === a && (Math.sign(e[a]) === up || REVERSIBLE.includes(t)) ? Math.abs(e[a]) * level(count[t] || 0) : 0), 0), net = now ? power + up * (base[a] || 0) : power, ticks = net > 1e-6 ? (now ? Math.abs(now) / net : 0) : 1e6; if (ticks > worst.ticks) worst = { a, up, ticks };
  }
  return worst;
}
// The next device that is worth it: the strongest one for the slowest attribute that the stock pays for. What no known device can change is left out. null: nothing more
export function extra(x, range, count, { base, costs, stock, open = {} }) {
  if (sum(count) >= MOST) return null; const mends = (t, a, up) => Object.keys(TOOLS[t])[0] === a && (Math.sign(TOOLS[t][a]) === up || REVERSIBLE.includes(t)), known = Object.fromEntries(Object.entries(range).filter(([a]) => Object.keys(TOOLS).some(t => costs[t] && Object.keys(TOOLS[t])[0] === a))), { a, up, ticks } = slowest(x, known, count, base); if (!a || ticks <= QUICK) return null;
  const pays = t => M.RES.every(r => (costs[t][r] || 0) + Object.entries(open).reduce((q, [k, n]) => q + n * ((costs[k] || {})[r] || 0), 0) <= SHARE * (stock[r] || 0)), gain = t => Math.abs(TOOLS[t][a]) * (level((count[t] || 0) + 1) - level(count[t] || 0));
  return Object.keys(TOOLS).filter(t => costs[t] && mends(t, a, up) && (count[t] || 0) < EACH && !(TOOLS[t].tectonic > 0 && x.tectonic > 20) && pays(t)).sort((q, r) => gain(r) - gain(q))[0] || null;
}

// What comes next, several things at once: { text, until } with acts [[path, body, message]], pick, print, release, lacks and finished for the plan. recipe: the components of the regulator
export function nextStep(p, s, recipe = {}, now = Date.now()) {
  const u = p.world, e = s.all.find(x => x.code === u.who); if (!e) return { text: 'waits until its replicant reports again' };
  const fleet = [...s.devices, ...s.remote], find = c => fleet.find(d => code(d) === c), mine = l => l.map(find).filter(Boolean), gear = mine(u.codes), lifts = mine(u.lifts), drone = u.drone ? find(u.drone) : null, load = t => fleet.filter(d => aboard(d, code(t))), there = d => !d.travel && M.starOf(d.location) === u.star, atHome = d => d.location === u.home && !d.travel;
  const rests = u.rests || [], alone = rests.includes('pilot'), out = { text: '', acts: [], print: [], pick: {}, release: [] }, say = [], tell = (d, b, text) => out.acts.push(['/devices/' + code(d), b, text]), pend = t => Math.max(p.prints.filter(x => x === t).length, s.printer.reduce((a, x) => a + x.waitingPrints.filter(q => q === t).length, 0)) + s.running.filter(x => x.type === t).length, spare = t => fleet.filter(d => d.device_type === t && atHome(d) && reach(d) && loose(d) && !d.stays && !d.delivery && !d.reserved && !d.kept && !d.busy && !d.tracking_site && !p.pinned[code(d)] && !p.repairs.includes(code(d)) && !joins(p, d));
  // On site: carriers unload at the planet and fly home, the drone measures it
  for (const t of lifts.filter(d => there(d) && reach(d) && idle(d))) { const l = load(t); if (!l.length) tell(t, { command: 'travel', destination: u.home }, name(t) + ' flies home empty'); else if (t.location !== u.body) tell(t, { command: 'travel', destination: u.body }, name(t) + ' flies on to ' + u.body); else tell(t, { command: 'detach' }, 'set down ' + kinds(counted(l.map(d => d.device_type))) + ' at ' + u.body); }
  for (const d of [...gear, drone].filter(d => d && there(d) && reach(d) && bare(d))) {
    const f = shape(u, d, now); if (f === 'compact') { if (!u.ending) tell(d, { command: 'unfurl' }, 'unfold ' + name(d)); } else if (f === 'changing') { say.push(name(d) + ' is being unfolded'); out.until = u.folds[code(d)]?.until || null; } else if (idle(d) && d.location !== u.body) tell(d, { command: 'travel', destination: u.body }, name(d) + ' flies to ' + u.body);
  }
  if (drone && !u.x && drone.location === u.body && !drone.travel && !drone.attached_to_device_code) { if (loose(drone) && reach(drone)) tell(drone, { command: 'scan' }, name(drone) + ' measures ' + u.body); else say.push(name(drone) + ' measures ' + u.body); }
  // At the base
  if (!u.ending) {
    const strayed = drone && !u.x && atHome(drone) && !loose(drone) && !drone.attached_to_device_code; if (strayed) say.push(name(drone) + ' has something else to do'); // it searches the belt: another one goes
    if (!u.x && (!drone || strayed)) { const near = fleet.find(d => d.device_type === DRONE && there(d) && reach(d) && loose(d) && !d.stowed_in_device_code), l = near ? [near] : spare(DRONE); if (l.length) out.pick.drone = code(l[0]); else if (!pend(DRONE)) out.print.push(DRONE); if (!l.length) say.push('waits for a Survey Drone'); }
    const need = { ...u.kit, ...(fleet.some(d => d.device_type === KEEPER && !u.codes.includes(code(d)) && M.starOf(goal(d) || d.location) === u.star) ? {} : { [KEEPER]: 1 }) }, have = counted(gear.map(d => d.device_type)), missing = {};
    for (const [t, n] of Object.entries(need)) { const lack = n - (have[t] || 0); if (lack <= 0) continue; const l = spare(t).slice(0, lack); if (l.length) (out.pick.codes ||= []).push(...l.map(code)); const open = lack - l.length; if (open > 0) missing[t] = open; for (let i = pend(t); i < open; i++) out.print.push(t); }
    // The regulator once everything else is printed: first one of each component, then itself
    const parts = mine(u.parts), done = u.x && !sum(missing) && !out.pick.codes; let coming = false;
    if (done && !gear.some(isRegulator)) {
      const l = spare(REGULATOR); if (l.length) (out.pick.codes ||= []).push(code(l[0])); else if (pend(REGULATOR)) { missing[REGULATOR] = 1; coming = true; } else {
        const held = counted(parts.map(d => d.device_type)), lack = Object.entries(recipe).flatMap(([t, n]) => { const q = n - (held[t] || 0), x = q > 0 ? spare(t).slice(0, q) : []; if (x.length) (out.pick.parts ||= []).push(...x.map(code)); return q > x.length ? [[t, q - x.length]] : []; }), unknown = s.costs[REGULATOR] ? lack.map(([t]) => t).filter(t => !s.costs[t]) : [REGULATOR];
        if (unknown.length) { out.lacks = unknown; say.push('the Atmospheric Regulator still needs ' + list(unknown.map(t => t === REGULATOR ? 'its blueprint' : 'a ' + M.typeName(t) + ', whose blueprint is unknown'))); }
        else { for (const [t, n] of lack) for (let i = pend(t); i < n; i++) out.print.push(t); if (!lack.length && !out.pick.parts && Object.keys(recipe).length) out.print.push(REGULATOR); if (lack.length) say.push('the parts of the Atmospheric Regulator get printed, ' + kinds(Object.fromEntries(lack)) + ' to go'); }
      }
    }
    // Loading: the drone first and at once, then the monitor. A carrier waits for what is being printed or can be, but not for materials.
    const rank = d => d === drone ? 0 : isMonitor(d) ? 1 : isRegulator(d) ? 3 : 2, here = [...(drone && !u.x ? [drone] : []), ...gear].filter(d => atHome(d) && reach(d) && bare(d)), wait = here.filter(d => { const f = shape(u, d, now); return f === 'compact' || (f === 'flat' && idle(d)); }).sort((a, b) => rank(a) - rank(b)), folding = here.filter(d => ['open', 'changing'].includes(shape(u, d, now)));
    for (const d of folding) if (shape(u, d, now) === 'changing') { say.push(name(d) + ' is being folded for the flight'); out.until = ((u.folds || {})[code(d)] || {}).until || null; } else if (idle(d)) tell(d, { command: 'compact' }, 'fold ' + name(d) + ' for the flight');
    const soon = !u.x || coming || folding.length > 0 || Object.keys(missing).some(t => s.running.some(x => x.type === t) || M.RES.every(r => ((s.costs[t] || {})[r] || 0) <= (s.stock[r] || 0))); const base = lifts.filter(d => atHome(d) && reach(d) && idle(d)).sort((a, b) => load(b).length - load(a).length);
    for (const t of base) {
      const l = load(t), next = wait.splice(0, places(t) - l.length); for (const d of next) tell(t, { command: 'attach', device: code(d) }, 'attach ' + name(d) + ' to ' + name(t));
      if (!next.length && l.length && (l.some(d => code(d) === u.drone) || l.length >= places(t) || !soon)) tell(t, { command: 'travel', destination: u.body }, name(t) + ' flies to ' + u.body + ' with ' + kinds(counted(l.map(d => d.device_type)))); else if (!next.length && !l.length && u.x && !sum(missing) && !folding.length && !out.pick.codes) out.release.push(code(t));
    }
    const free = s.devices.filter(d => can(d, 'surge') && can(d, 'attach') && !can(d, 'cradle') && atHome(d) && d.status === 'idle' && !d.busy && !d.worn && !d.delivery && !d.stowed_in_device_code && !d.attached_to_device_code && !load(d).length && !p.pinned[code(d)] && !largeLoad(p, code(d), true) && !orders(p).some(a => a.carrier === code(d)) && !joins(p, d)).sort((a, b) => places(a) - places(b)), fit = free.filter(d => places(d) >= PLACES || (wait.length === 1 && wait[0] === drone));
    if (wait.length && u.lifts.length < LIFTS && fit.length) out.pick.lift = code(wait[0] === drone && wait.length === 1 ? fit[0] : fit.find(d => places(d) >= wait.length + sum(missing)) || fit.at(-1));
    const left = wait.length + sum(missing), room = [...lifts, ...fit].reduce((a, d) => a + places(d) - (atHome(d) ? load(d).length : 0), 0); if (left > room && !pend(CARRIER) && s.costs[CARRIER]) out.print.push(CARRIER);
    if (wait.length && !base.length && !out.pick.lift) say.push(name(wait[0]) + ' waits for a carrier'); if (sum(missing)) say.push((soon && u.x ? 'still to print: ' : 'to print: ') + kinds(missing)); if (!u.x && !sum(missing) && !out.acts.length) say.push('the devices wait for the measurement');
  } else for (const t of lifts.filter(d => atHome(d) && reach(d) && idle(d))) if (load(t).length) tell(t, { command: 'detach' }, 'unload ' + name(t)); else out.release.push(code(t));
  // Somebody has to be there as soon as something is on its way
  const here = M.starOf(e.rep.location) === u.star && !e.rep.travel, sent = [...lifts, ...(u.ending ? [] : [...gear, drone])].filter(d => d && M.starOf(goal(d) || d.location) === u.star), blind = sent.length && !here && !sent.some(d => there(d) && reach(d));
  if (blind) { const other = (p.jobs || {}).who === u.who || (p.sim || {}).who === u.who || (p.departures || {})[u.who]; if (e.rep.travel || other) say.push('waits until ' + e.rep.name + ' is at ' + u.star); else out.acts.push(['/replicants/' + u.who + '/travel', { destination: u.body }, e.rep.name + ' flies to ' + u.body]); }
  const flight = lifts.filter(d => d.travel).sort((a, b) => due(a) - due(b))[0]; if (flight) { say.unshift(name(flight) + ' is on its way ' + (M.starOf(goal(flight)) === u.star ? 'to ' + u.body : 'home')); out.until = due(flight); }
  if (u.ending && !lifts.length) return { text: 'is over', finished: true }; if (finished(p)) say.unshift(u.body + ' is terraformed'); else if (u.run && u.run.text) say.unshift(u.run.text); else if (u.x && gear.some(d => d.location === u.body && loose(d))) say.unshift('waits for the first report about ' + u.body);
  out.acts = out.acts.filter(([path, b]) => !rests.includes(keyOf(path, b)) && !(alone && path.startsWith('/replicants/'))).slice(0, BATCH); if (u.held && !u.ending) return { ...out, text: (alone ? 'its replicant is not sent anywhere. ' : 'one step does not work. ') + u.held + ' Everything else goes on. Type “go on with the terraforming” ' + (alone ? 'to change that' : 'to try it again'), held: true }; out.text = [out.acts.length ? 'next: ' + out.acts[0][2] : '', ...say].filter(Boolean).slice(0, 3).join('; ') || 'waits'; return out;
}

// The setting of the devices, once per report. Without a Harmonic Dampener only an ocean over more than 90% calms the crust (guide), so the water rises first in that case and is drained afterwards.
function sea(u, x, gear) {
  const [lo, hi] = u.range.tectonic; if (!x || gear.some(d => d.device_type === 'harmonic_dampener')) return u.range; if (x.tectonic > hi) u.flood = true; else if (x.tectonic < lo + (hi - lo) * .4) u.flood = false; return u.flood ? { ...u.range, hydrosphere: [94, 100] } : u.range;
}
async function steer(planner, s, now) {
  const p = planner.p, u = p.world, sp = planner.sp, fleet = [...s.devices, ...s.remote], gear = fleet.filter(d => u.codes.includes(code(d)) && d.location === u.body && !d.travel && !d.attached_to_device_code && reach(d) && !offline(shape(u, d, now))); if (!gear.some(isMonitor)) return;
  const t = u.run ||= { body: u.body, range: u.range, holds: true, on: {}, set: {} }, no = u.no ||= {}, last = (sp.d.terraform || {})[u.body]; u.began ||= now; let report = null;
  if (last && last.t > (u.reported || 0)) { if (u.reported) u.tick = last.t - u.reported; u.reported = last.t; report = last.payload; }
  else if (now - Math.max(u.reported || 0, u.began, u.asked || 0) > Math.max(2 * HOUR, 3 * (u.tick || 0))) { // silent for long: the map says where the planet stands, and the monitor gets switched on once more
    u.asked = now; const b = await sp.get('/locations/' + u.body).catch(() => null), x = conditions((b || {}).planet || (b || {}).moon); for (const d of gear.filter(isMonitor)) delete t.on[code(d)]; if (x) report = { attributes: Object.fromEntries(Object.entries(x).map(([a, value]) => [a, { value, ...(t.x ? { delta: value - t.x[a] } : {}) }])) };
  }
  if (report) { const x = Object.fromEntries(Object.entries(report.attributes).map(([a, y]) => [a, Number(y.value)])); t.range = sea(u, x, gear); }
  const n = nextSettings(t, { now, devices: u.flood ? gear.filter(d => !isRegulator(d)) : gear, report });
  const put = async (path, body, text, done, method = 'POST') => {
    const k = path + ' ' + (body.command || method); if ((no[k] || {}).until > now) return;
    try { await sp.act(method, path, body, 'Terraforming ' + u.body + ': ' + text); done(); delete no[k]; }
    catch (err) { if (!gone(err)) throw err; if (/already/i.test(err.message)) { done(); return; } const x = no[k] ||= { n: 0 }; x.until = now + MIN * Math.min(60, 2 ** ++x.n); if (x.n === TRIES) planner.decision('The server refuses “' + text + '” at ' + u.body + ': ' + short(err.message), 'It was refused ' + TRIES + ' times'); }
  };
  try { for (const a of n.acts) await put(a.path, a.body, a.text, a.done, a.method); const keeper = fleet.find(d => d.device_type === KEEPER && M.starOf(d.location) === u.star && reach(d) && loose(d) && !u.patrol); if (keeper) await put('/devices/' + code(keeper), { command: 'set_directive', directive: 'patrol' }, name(keeper) + ' goes on patrol', () => { u.patrol = code(keeper); }); } finally { if (n.acts.length) sp.expire(['devices']); sp.save(); }
  if (!report) return; const right = inside(t.x, u.range).length === 7; if (right && !u.right) { u.right = now; planner.decision('Everything at ' + u.body + ' suits humans after ' + t.ticks + ' reports', 'The Terraform Monitor reports it'); }
  const lock = gear.find(d => isRegulator(d) && t.on[code(d)]); if (right && lock && !u.ending && t.ticks - (t.locked || 0) >= TRIES) return finish(planner, u, now);
  if (t.ticks % AGAIN === 0 && !u.ending) grow(planner, s, t.x, t.base);
}
function finish(planner, u, now) {
  const p = planner.p; (p.worlds ||= []).push({ body: u.body, at: now, ticks: u.run.ticks, name: u.name, since: u.since, x: u.x }); u.ending = true; delete u.held; delete u.rests; planner.sp.save(); planner.decision(u.body + ' is terraformed: everything suits humans, and the Atmospheric Regulator holds it', u.auto ? 'The tour of the stations had the time for it' : 'You ordered it');
}
// More devices, as long as they make it faster and leave enough in stock
function grow(planner, s, x, base) {
  const u = planner.p.world, add = {}, gear = [...s.devices, ...s.remote].filter(d => u.codes.includes(code(d))), have = counted(gear.map(d => d.device_type)), range = sea(u, x, gear); let t; const open = () => Object.fromEntries(Object.entries(u.kit).map(([k, n]) => [k, n - (have[k] || 0)]).filter(([, n]) => n > 0));
  // What the regulator still takes stays out of it, otherwise the planet would be right and nothing could end it (Volatiles are scarce)
  const set = gear.some(isRegulator) ? [] : regulatorSet(s); for (const d of [...s.devices, ...s.remote]) if (u.parts.includes(code(d)) && set.includes(d.device_type)) set.splice(set.indexOf(d.device_type), 1); const held = set.every(t => s.costs[t]) ? set : [], stock = Object.fromEntries(M.RES.map(r => [r, Math.max(0, (s.stock[r] || 0) - held.reduce((a, t) => a + (s.costs[t][r] || 0), 0))]));
  while ((t = extra(x, range, u.kit, { base, costs: s.costs, stock, open: open() }))) { u.kit[t] = (u.kit[t] || 0) + 1; add[t] = (add[t] || 0) + 1; }
  if (sum(add)) { planner.sp.save(); planner.decision(u.body + ' gets ' + kinds(add) + (u.run ? ' more' : ' on top of the devices every planet needs'), 'That makes what takes longest there faster, and enough stays in stock'); } return add;
}

const words = x => ['temperature ' + Math.round(x.temperature) + ' K', 'pressure ' + x.pressure + ' atm', 'oxygen ' + x.oxygen + '%', 'toxicity ' + x.toxicity, 'water ' + x.hydrosphere + '%', 'tectonics ' + x.tectonic, 'biosphere ' + x.biosphere].join(', ');
const recipeOf = sp => { const c = (sp.costsNow('components') || {})[REGULATOR]; return c && !Array.isArray(c) ? c : {}; };
export async function terraform(planner, s, now) {
  const p = planner.p, u = p.world, sp = planner.sp; if (!u) return; const e = s.all.find(x => x.code === u.who); if (e) u.name = e.rep.name; for (const c of u.lifts) p.pinned[c] = PIN;
  if (!u.x && !u.held) { const b = await sp.get('/locations/' + u.body).catch(() => null), x = conditions((b || {}).planet || (b || {}).moon); if (x) { u.x = x; u.drone = null; sp.save(); planner.decision(u.body + ' is measured: ' + words(x), 'The terraforming needs it'); grow(planner, s, x); } }
  for (const d of [...s.devices, ...s.remote]) if (u.codes.includes(code(d)) && /^(compact|unfurl)/.test(d.status || '')) ((u.folds ||= {})[code(d)] ||= {}).form = /^compact/.test(d.status) ? 'compact' : 'open'; // even if the reply to the command was lost
  await steer(planner, s, now); const n = nextStep(p, s, recipeOf(sp), now), short_ = u.short ||= {};
  if (n.finished) { p.world = null; for (const c in p.pinned) if (p.pinned[c] === PIN) delete p.pinned[c]; sp.save(); planner.note('The terraforming of ' + u.body + ' is over, all carriers are home'); return; }
  // What is picked gets marked at once, otherwise another automation takes it in the same round (seen on 2026-12-30: the drone went to search the belt)
  for (const c of n.release) { u.lifts = u.lifts.filter(x => x !== c); delete p.pinned[c]; } if (n.pick.drone) u.drone = n.pick.drone; for (const c of [n.pick.drone, n.pick.lift, ...(n.pick.codes || []), ...(n.pick.parts || [])]) { const d = s.devices.find(x => code(x) === c); if (d) Object.assign(d, { kept: true, busy: true, status: 'reserved' }); } if (n.pick.codes) { u.codes.push(...n.pick.codes); if (n.pick.codes.some(c => s.devices.some(d => code(d) === c && isRegulator(d)))) u.parts = []; } if (n.pick.parts) u.parts.push(...n.pick.parts); if (n.pick.lift) { u.lifts.push(n.pick.lift); p.pinned[n.pick.lift] = PIN; } if (n.release.length || Object.keys(n.pick).length) sp.save();
  // Something just printed can be missing in the list for a moment, so nothing is ordered before it was missing for a while
  for (const t in short_) if (!n.print.includes(t)) delete short_[t]; const go = n.print.filter(t => now - (short_[t] ||= now) >= LATE); if (go.length) { for (const t of go) await planner.addPrint(t, t === DRONE); for (const t of go) delete short_[t]; planner.decision(kinds(counted(go)) + (go.length === 1 ? ' goes' : ' go') + ' on the print list', 'For the terraforming of ' + u.body); return; }
  if (n.lacks && String(u.lacks) !== String(n.lacks)) { u.lacks = n.lacks; sp.save(); planner.decision('The Atmospheric Regulator for ' + u.body + ' has to wait: nobody knows the blueprint of ' + list(n.lacks.map(M.typeName)), 'Until then the devices hold the planet where it is'); }
  if (!n.acts.length || now - (planner.movedAt.world || 0) < 9000) return; planner.movedAt.world = now;
  for (const [path, b, text] of n.acts) {
    const k = keyOf(path, b), turned = r => { if (b.command === 'compact' || b.command === 'unfurl') { (u.folds ||= {})[path.split('/')[2]] = { form: b.command === 'compact' ? 'compact' : 'open', until: Date.parse((r || {}).completes_at) || now + MIN }; planner.note(text[0].toUpperCase() + text.slice(1)); } };
    try { turned(await sp.act('POST', path, b, (u.auto ? 'The tour of the stations has the time for the terraforming of ' : 'You ordered the terraforming of ') + u.body)); if (b.destination) planner.note(text); if (u.stumbled) delete u.stumbled[k]; }
    catch (err) { sp.expire(['devices', 'replicant']); if (gone(err)) { const c = (u.stumbled ||= {}); c[k] = (c[k] || 0) + 1; if (c[k] >= TRIES) { delete c[k]; (u.rests ||= []).push(k); u.held = 'The server refused “' + text + '”: ' + short(err.message) + '.'; planner.decision('One step of the terraforming does not work. ' + u.held, 'It was refused ' + TRIES + ' times'); } sp.save(); } throw err; }
  }
  sp.expire(['devices', 'replicant']); sp.save();
}

// Finished, and only its carriers are still on the way home. The replicant has left by then, so nothing at the planet reports any more.
export const finished = p => (p.world && p.world.ending && (p.worlds || []).find(w => w.body === p.world.body && w.since === p.world.since)) || null;
export function callOff(p) {
  const u = p.world, s = u.lifts.length; if (u.auto) p.noWorld = [...new Set([...(p.noWorld || []), u.star])]; for (const c of [...u.codes, ...u.parts]) delete p.pinned[c]; if (!s) { p.world = null; return 'The terraforming is called off. What is printed stays where it is.'; }
  u.ending = true; delete u.held; delete u.rests; return 'The terraforming is called off. Its carriers come home, what is at ' + u.body + ' stays there.';
}
export const newWorld = (p, s, e, body, now) => ({ who: e.code, name: e.rep.name, body, star: M.starOf(body), home: p.place || s.place, range: structuredClone(HUMANS), kit: { ...BASIC }, codes: [], parts: [], lifts: [], drone: null, x: null, since: now });
// For the dashboard and the prompt box, from memory only
export const view = (p, s, sp) => ({ ...nextStep(p, s, recipeOf(sp), sp.now()), body: p.world.body, name: p.world.name });
export const status = (p, s, sp, clock) => { const u = p.world, n = view(p, s, sp); if (finished(p)) return n.text.replace('; ', ', and the Atmospheric Regulator holds it. ') + (n.until ? ' until ' + clock(n.until) : '') + '.'; return 'Terraforming of ' + u.body + ', steered by ' + u.name + '. Now: ' + n.text.replace(/^next: /, 'next, ') + (n.until ? ' until ' + clock(n.until) : '') + '.' + (u.x ? ' Measured before it began: ' + words(u.x) + '.' : '') + ' Devices: ' + kinds(u.kit) + '.' + (u.tick ? ' The planet changes every ' + Math.max(1, Math.round(u.tick / MIN)) + ' min.' : ''); };

// What the prompt box understands about it. null: the text is about something else.
export async function worldCommand(text, { sp, planner, s, who, ok, pausedNote, clock }) {
  const p = planner.p, t = text.replace(/[.!?]+$/, ''), k = t.toLowerCase(), m = t.match(/^terraform (?:the (?:planet|moon|world) )?([A-Z]+-\d+(?:-\d+)?)(?: for (?:the )?humans)?$/i);
  if (/^(?:the |my |show )?terraforming$/.test(k)) return { text: p.world ? status(p, s, sp, clock) : 'No terraforming is ordered. “NAME: terraform PLANET” orders one.' + ((p.worlds || []).length ? ' Done: ' + list(p.worlds.map(w => w.body)) + '.' : '') };
  if (/^(?:cancel|stop|end) (?:the |my )?terraforming$/.test(k)) { if (!p.world) return { text: 'No terraforming is ordered.' }; const u = p.world, r = callOff(p) + (u.auto ? ' The tour of the stations orders no other one at ' + u.star + ', until “auto terraforming on”.' : ''); sp.save(); return { text: r }; }
  if (/^(?:go on|continue|resume)(?: with)?(?: the)? terraforming$/.test(k)) { if (!p.world) return { text: 'No terraforming is ordered.' }; delete p.world.held; delete p.world.rests; delete p.world.stumbled; p.world.no = {}; sp.save(); return { text: status(p, s, sp, clock) }; }
  if (!m) return null; if (p.world) return { text: status(p, s, sp, clock) }; const body = m[1].toUpperCase(), star = M.starOf(body), lack = Object.keys(BASIC).filter(x => !s.costs[x]); if (lack.length) return { text: 'You don’t know the blueprint of ' + list(lack.map(M.typeName)) + ' yet. “Terraforming Training” unlocks them, type “run Terraforming Training”.' };
  const b = await sp.get('/locations/' + body).catch(() => null), q = (b || {}).planet || (b || {}).moon; if (!q) return { text: 'I don’t know the planet or moon “' + body + '”.' }; if (/gas|giant/i.test(q.type || '')) return { text: body + ' is a gas giant, nobody can live there.' }; const x = conditions(q); if (x && inside(x, HUMANS).length === 7) return { text: body + ' suits humans already: ' + words(x) + '.' };
  const pilots = s.all.filter(e => e !== s.E && e.host && /_vessel$/.test(e.host.device_type)), e = who && who !== s.E ? who : pilots.find(e => M.starOf(e.rep.location) === star); if (!e || !pilots.includes(e)) return { text: 'Who steers it on site? Nothing reaches ' + star + ' from home, so another replicant with a vessel has to be there: “NAME: terraform ' + body + '”.' };
  if ([p.quest, p.shop, p.gift].some(o => (o || {}).who === e.code)) return { text: e.rep.name + ' has another order that takes its vessel far away.' };
  const what = (x ? '' : 'A Survey Drone flies to ' + body + ' and measures it. ') + 'Meanwhile the base prints ' + kinds(BASIC) + ', then whatever else the planet needs, and a Surge Carrier to bring them. ' + e.rep.name + ' steers them on site until everything suits humans, and stays there that long. The devices stay at ' + body + '.' + (s.costs.processing_array ? '' : ' The Atmospheric Regulator at the end needs a Processing Array, and nobody knows its blueprint yet.'); if (!ok) return { text: what, question: 'Terraform it' };
  p.world = newWorld(p, s, e, body, sp.now()); sp.save(); return { text: what + ' Type “terraforming” to follow it, “cancel terraforming” to call it off.' + (p.on ? '' : pausedNote) };
}
