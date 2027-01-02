// Plan: print list, repairs and distribution of the Mining Drones. Runs in the service, even when nobody is watching.
// Acts only while the plan is on and a replicant is in the system of the base. Touches only printers, Mining Drones, transporters and the Maintenance Drone.
import * as M from './dashboard/model.js';
import { runAs } from './decisions.js';
import { amounts, amount, isTransporter, isStray, incoming, runTransports, learnRequests, learnRequest, assist, requestTips, interstellar, move, helping, helpOut, helpStatus, promised, wanted } from './transport.js';
import { meetRequests, requestList, handled } from './requests.js';
import { replicate, readyToClone, waitsFor, into } from './replicate.js';
import { addVessels } from './fleet.js';
import { mainOnly, others, unitOf, shares, ventures, dropVenture, mainFoothold } from './pilots.js';
import { runScouting, tourStatus } from './scout.js';
import { nextStep, moveHub, swapBack } from './hub-move.js';
import { runObservatory, nextSearch, redeploy, searches } from './observatory.js';
import { deposits } from './sites.js';
import { buildFoothold, nextStep as nextFootholdStep, earmarks, focus, boarding, footholdList, staying, MINIMUM } from './foothold.js';
import { seekFoothold, keepExpanding, seekStatus, startQueued, queue, due, queueStatus } from './next-foothold.js';
import { travelToSol, nextStep as nextSolStep, away, busy as solWork, keeps as solKeeps } from './sol.js';
import { goShopping, nextStep as nextShopStep, hired } from './shop.js';
import { doJobs, loadJobs, jobsView, engaged } from './station-jobs.js';
import { runTour, tourView } from './station-tour.js';
import { settle } from './station-worlds.js';
import { runSimulations, playRound, playsNext, nextStep as nextSimStep } from './simulate.js';
import { chartData } from './stars.js';
import { defense } from './defense.js';
import { worlds } from './worlds.js';
import { guard } from './guard.js';
import { maintainWorn, awaits, giveUp, WAITS } from './wear.js';
import { provideBeacons } from './beacons.js';
import { provideMiners } from './miners.js';
import { recallDrones } from './recall.js';
import { divert, nextDivert, asteroids, reachable, holds, pushes, watchAsteroids, arrange, reserveView } from './divert.js';
import { active as onTrail, underway, followTrail, nextStep as nextTrailStep } from './trail.js';
import { deliver, nextDelivery, assignedDevices, boards, orders, carriedBy, holds as isCarrier, keepsReady } from './delivery.js';
import { hubs, learnUpkeep, upkeepStatus, maintain, upkeepTips } from './upkeep.js';
import { runPrinters, lackingParts, crossOff, printer, limits, factorySoon, ongoing, ship, alreadyThere, frontIndex, choose, assignment } from './printer.js';
import { contribute, things, nextStep as nextGiftStep } from './contribute.js';
import { explore as goExploring, joins, view as questView } from './expedition.js';
import { terraform, joins as terraforms, view as worldView } from './terraform.js';
import { goStudying, studyStatus } from './study.js';
import { goTrip, tripStatus, isTrip } from './project-trip.js';
import { findBill, hunts, nextStep as nextBillStep } from './bill.js';
import { full, explore, clearSites, salvage, bringHome, supply, remoteSearch, remoteMining, release, learnScans, findGaps, dropSites, printSearchers, shortName, AUTO } from './automation.js';
export { amounts };

const MIN = 60000, CYCLE = 66000; // measured length of a mining cycle
const YIELD = { scarce: 2, low: 3, moderate: 5, medium: 5, high: 7, rich: 9 }; // low, moderate, high measured; scarce and rich estimated
const EMPTY = { on: false, reason: '', place: null, replicant: null, prints: [], repairs: [], running: null, printer: {}, failures: 0, pinned: {}, totals: {}, tempo: null, finds: {}, salvage: null, transports: [], freight: {}, lastTransportId: 0, helpRequests: {}, scans: {}, auto: { explore: true, clearSites: true, dropSites: false, printSearchers: true, repairWorn: true, salvaging: true, fetch: true, supply: true, gather: true, maintain: true, guard: true, beacons: true, miners: true, recall: true, help: true, divert: true, reserve: true, observatory: true, vessels: true, footholds: false, worlds: true, awake: true }, clearing: {}, dropped: [], printPlace: null, onsite: null, departure: null, scouting: null, foothold: null, footholds: [], nextFoothold: null, footholdQueue: [], noFoothold: [], sim: null, hunt: null, bill: null, sol: null, solTrip: null, trail: null, minimum: { ...MINIMUM }, crew: null, quiet: {}, quietNow: [], recall: {}, noRecall: [], noWorld: [], delivery: null, deliveries: [], assist: null, clone: null, hubMove: null, observatories: [], watched: {}, divert: null, diverts: [], noDivert: [], tooLate: [], upkeep: {}, remote: [], goalSince: 0, recs: {}, dismissed: [], log: [] };

// --- Calculating ---
// What is left in all open sites. If none is open, there is nothing to mine; without information about the place the amount stays unknown. The server gives percentages, the totals come from scan and search reports.
export function remainingAmounts(placeInfo, totals) {
  const v = (placeInfo && placeInfo.resource_sites) || [], empty = placeInfo && placeInfo.resource_sites ? 0 : Infinity, out = {};
  for (const r of M.RES) out[r] = v.length ? v.reduce((a, s) => a + ((s.resources_remaining_pct || {})[r] || 0) / 100 * ((totals[s.designation] || {})[r] ?? 100), 0) : empty;
  return out;
}
// If a place has several salvage sites, the server wants to know which one is meant: the one with the most left
export function richestSite(placeInfo, r, totals) {
  const v = ((placeInfo && placeInfo.resource_sites) || []).filter(s => s.site_type === 'salvage'), rest = s => ((s.resources_remaining_pct || {})[r] || 0) / 100 * ((totals[s.designation] || {})[r] ?? 100);
  return v.length > 1 ? { target: v.reduce((a, b) => rest(b) > rest(a) ? b : a).designation } : {};
}
export function demand(prints, costs, stock) {
  const b = {}; for (const r of M.RES) b[r] = prints.reduce((a, t) => a + ((costs[t] || {})[r] || 0), 0) - (stock[r] || 0); return b;
}
// With stock given, whatever is lowest comes first. Whoever mines something needed only switches if there is more than twice as much of it, or if the other drones there are enough.
// Without stock (salvage): a drone stays as long as its resource is missing for the next print. Otherwise it goes where most is open per drone.
export function distribute(drones, t1, t2, rest, yields, locked = () => false, stock = null) {
  const ok = (t, r) => r && t[r] > 0 && rest[r] > 0, where = Object.fromEntries(drones.map(d => [d.code, d.r])), moves = [], present = r => stock[r] || 0;
  if (stock) {
    for (const d of drones) {
      if (d.pinned || locked(d.code)) continue;
      const r0 = where[d.code], placeInfo = r => ok(t2, r) && drones.filter(x => x.code !== d.code && where[x.code] === r).length < Math.ceil(Math.min(t2[r], rest[r]) / yields[r]);
      const to = M.RES.filter(placeInfo).sort((a, b) => present(a) - present(b))[0]; if (!to || to === r0 || (placeInfo(r0) && present(to) * 2 >= present(r0))) continue;
      moves.push({ code: d.code, from: r0, to }); where[d.code] = to;
    }
    return moves;
  }
  for (const d of drones) {
    const r0 = where[d.code]; if (d.pinned || ok(t1, r0) || locked(d.code)) continue;
    const n = r => drones.filter(x => x.code !== d.code && where[x.code] === r).length;
    const best = t => { let b = null, w = 0; for (const r of M.RES) { if (!ok(t, r)) continue; const z = Math.ceil(Math.min(t[r], rest[r]) / yields[r]), v = z / (n(r) + .001); if (n(r) < z && v > w) { w = v; b = r; } } return b; };
    const to = best(t1) || (ok(t2, r0) ? null : best(t2));
    if (to && to !== r0) { moves.push({ code: d.code, from: r0, to }); where[d.code] = to; }
  }
  return moves;
}
// Plays the plan through cycle by cycle: expected print times and tasks per drone
// prints: types or { type, code } if the printer is already settled. printer: { code, factory, type, until }, type and until for what is running there.
export function forecast({ now, drones, stock, rest, prints, costs, duration, ongoingPrint = null, printer = [{ code: null, factory: false, ...ongoingPrint }], yields, limit = 300 }) { // only: what this printer may still start on its own
  stock = { ...stock }; rest = { ...rest };
  const all = prints.map(d => ({ code: null, ...(typeof d === 'string' ? { type: d } : d), from: null, until: null, ready: null })), pr = printer.map(d => ({ ...d, free: d.until || now }));
  const ds = drones.map(d => ({ ...d, parts: [{ r: d.r, from: now, until: null }] })), newMiners = pr.filter(d => d.type === 'mining_drone').map(d => d.free), long = d => duration[d.type] || 0;
  for (let i = 0, t = now, open = all.slice(); i < limit && open.length; i++) {
    newMiners.sort((a, b) => a - b); while (newMiners.length && t >= newMiners[0]) { newMiners.shift(); ds.push({ code: 'new' + i, r: null, parts: [] }); }
    const supplies = { ...stock }; // what is further up keeps its material
    for (const d of open) {
      const k = costs[d.type] || {}; if (M.RES.some(r => (k[r] || 0) > (supplies[r] || 0))) d.ready = null; else d.ready ??= t;
      const free = pr.filter(x => t >= x.free && !open.some(o => o !== d && o.from === null && o.code && o.code === x.code)), x = d.ready === null ? null : d.code ? free.find(q => q.code === d.code) : choose(pr, free.filter(q => !q.only || q.only.includes(d.type)), long(d), d.type);
      if (x) { if (x.only) x.only = x.only.filter((_, j) => j !== x.only.indexOf(d.type)); d.code = x.code; d.from = Math.max(x.free, d.ready); d.until = x.free = d.from + long(d) * 1000; if (d.type === 'mining_drone') newMiners.push(d.until); for (const r of M.RES) stock[r] = (stock[r] || 0) - (k[r] || 0); }
      for (const r of M.RES) supplies[r] = (supplies[r] || 0) - (k[r] || 0);
    }
    open = open.filter(d => d.from === null); if (!open.length) break;
    // If all material is there, only the printers matter: jump straight to the next free one
    const step = open.every(d => d.ready !== null) ? Math.max(CYCLE, Math.min(...pr.map(x => x.free).filter(f => f > t)) - t) : CYCLE, whereTo = open.map(d => d.type);
    for (const z of distribute(ds, null, demand(whereTo, costs, stock), rest, yields, undefined, stock)) {
      const d = ds.find(x => x.code === z.code), l = d.parts[d.parts.length - 1]; d.r = z.to;
      if (l && t - l.from < 1000) l.r = z.to; else { if (l) l.until = t; d.parts.push({ r: z.to, from: t, until: null }); }
    }
    for (const d of ds) if (d.r) { const m = Math.min(yields[d.r], Math.max(0, rest[d.r])); rest[d.r] -= m; stock[d.r] = (stock[d.r] || 0) + m; }
    t += Number.isFinite(step) ? step : CYCLE;
  }
  return { prints: all.map(({ type, code, from, until }) => ({ type, code, from, until })), drones: Object.fromEntries(ds.map(d => [d.code, d.parts])) };
}

// --- Acting ---
export class Planner {
  constructor(sp) { this.sp = sp; sp.d.plan = { ...structuredClone(EMPTY), ...(sp.d.plan || {}) }; sp.d.plan.auto = { ...EMPTY.auto, ...sp.d.plan.auto }; for (const h of Object.values(sp.d.plan.helpRequests)) h.devices = wanted(h.devices); if ('observatory' in sp.d.plan) { if (sp.d.plan.observatory) sp.d.plan.observatories.push(sp.d.plan.observatory); delete sp.d.plan.observatory; } /* until 2026-12-29 there was one order for one Observatory */ this.movedAt = {}; this.lock = {}; this.complaints = {}; this.occupied = false; this.hasWork = false; this.playing = false; this.stumbled = 0; }
  get p() { return this.sp.d.plan; }
  note(text, who = 'plan') { this.p.log.unshift({ t: this.sp.now(), who, text }); this.p.log.length = Math.min(this.p.log.length, 40); this.sp.save(); }
  // A decision without a command to the server, such as a pause
  decision(text, reason = null, automation = null) { this.note(text); if (this.sp.decisionLog) runAs(automation ? { source: 'automation', automation } : {}, () => this.sp.decisionLog.record({ command: text, reason: reason })); }
  halt(reason) { if (!this.p.on) return; this.p.on = false; this.hasWork = false; this.p.reason = reason; this.decision('Plan paused', reason); }

  async state() {
    // The plan belongs to one replicant: its vessel prints and flies. The devices of the others work along while they are in range.
    const L = await this.sp.situation(), p = this.p, E = L.units.find(e => e.code === p.replicant) || L.units[0], place = E.rep.location, here = p.place || place; if (!p.replicant) p.replicant = E.code;
    const all = [E, ...L.units.filter(e => e !== E)], everything = [...new Map(all.flatMap(e => e.devices).reverse().map(d => [d.device_code, all.length > 1 && shares({ L, E }) ? { ...d, shared: true } : d])).values()].reverse(), reservedFor = assignedDevices(p, everything), raw = everything.map(d => reservedFor.has(d.device_code) ? { ...d, delivery: reservedFor.get(d.device_code), status: d.status === 'idle' && boards(p, everything, d, reservedFor.get(d.device_code)) ? 'reserved' : d.status } : d), stay = staying(p, raw, this.sp.now()), known = raw.map(d => stay.has(d.device_code) ? { ...d, stays: true } : d), inReach = known.filter(d => d.in_control_range !== false), earmarked = earmarks(p, { E, all }, inReach), marked = known.map(d => earmarked.has(d.device_code) ? { ...d, reserved: earmarked.get(d.device_code) } : d), inRange = marked.filter(d => d.in_control_range !== false), printing = ongoing(marked, ...all.map(e => e.rep)), leaving = new Set(ventures(p).filter(k => boarding(focus(p, k, inRange), { E: unitOf({ E, all }, k), all, devices: inRange, running: printing })).map(k => k.star)), sight = marked.map(d => d.reserved && d.status === 'idle' && (d.device_type !== 'mining_drone' || leaving.has(d.reserved)) ? { ...d, status: 'reserved' } : d).map(d => solKeeps(p, d) ? { ...d, kept: true, status: d.status === 'idle' ? 'reserved' : d.status } : d).map(d => promised(p, d) ? { ...d, kept: true, status: d.status === 'idle' ? 'reserved' : d.status } : d).map(d => hired(p, d) ? { ...d, busy: true } : d).map(d => engaged(p, d) || joins(p, d) || terraforms(p, d) ? { ...d, busy: true, kept: true, status: d.status === 'idle' ? 'reserved' : d.status } : d).map(d => !isCarrier(d) ? d : (x => ({ ...x, busy: keepsReady(p, x, marked, this.sp.now()) }))({ ...d, own: d.device_code === E.rep.hosted_device_code })).map((d, _, l) => awaits(p, d, l, all, this.sp.now()) ? { ...d, status: WAITS, worn: true } : d), devices = sight.filter(d => d.in_control_range !== false), star = M.starOf(here);
    // If no replicant is in the system of the base, control over FTL Relays is enough: the server reports which devices are in range
    const near = all.some(e => star && M.starOf(e.rep.location) === star), present = near || devices.some(d => d.location === here && d.in_control_range === true), own = all.find(e => e.system && e.star === star);
    const system = own ? own.system : (present && await this.sp.get('/locations/' + star).catch(() => null)) || E.system, ownerOf = c => all.find(e => e.code === c);
    // May one device work on another? Always within one replicant, otherwise only if the account or the other replicant allows it.
    const may = (a, b) => a.replicant_code === b.replicant_code || L.account.replicant_cooperation === 'shared' || ((ownerOf(b.replicant_code) || { rep: {} }).rep.cohort_permission === 'public');
    if ('stamp' in p) { p.printer[E.rep.hosted_device_code] ??= { stamp: p.stamp, order: p.order || null, sent: p.sent || 0 }; delete p.stamp; delete p.order; delete p.sent; } // older saved states only knew the vessel
    for (const e of this.sp.d.events) { // learn totals from reports
      const b = (e.payload || {}).report || {};
      if (b.site && b.resources && !p.totals[b.site]) p.totals[b.site] = b.resources;
      for (const s of (b.belt && b.belt.resource_sites) || []) if (!p.totals[s.designation]) p.totals[s.designation] = Object.fromEntries(Object.entries(s.resources).map(([r, x]) => [r, x.original]));
    }
    for (const e of this.sp.d.events.slice().reverse()) { // Salvage sites: find, what is left, depletion
      const b = e.payload || {}, fresh = e.event === 'salvage.discovered' ? [b] : ((b.report || {}).salvage || []);
      for (const f of fresh) if (!p.finds[f.designation]) { const m = f.resources || f.resources_remaining || {}; p.finds[f.designation] = { place: f.location, name: f.name, amounts: m, empty: !!f.depleted }; p.totals[f.designation] = m; }
      if (e.event === 'salvage.depleted' && p.finds[b.site]) p.finds[b.site].empty = true;
    }
    // An FTL Beacon reports a new request only as an in-game message, so each new message makes the plan look at the list of active requests once
    const post = Math.max(0, ...this.sp.d.events.filter(e => e.event === 'message.new').map(e => Date.parse(e.created_at))); if (post > (p.mailSince || 0) && raw.some(d => d.device_type === 'ftl_beacon')) { const r = await this.sp.get('/accounts/events?status=active&limit=20').catch(() => null); if (r) { for (const g of r.events || []) learnRequest(p, g); p.mailSince = post; } }
    learnRequests(p, this.sp.d.events); learnScans(p, this.sp.d.events); learnUpkeep(p, this.sp.d.events);
    const belt = system ? M.stations(system).find(s => s.code === here && s.belt) : null, placeInfo = belt ? await this.sp.get('/locations/' + here).catch(() => null) : null;
    const yields = Object.fromEntries(M.RES.map(r => [r, YIELD[belt && belt.belt.resources[r]] || 5]));
    const costs = Object.fromEntries(L.plans.map(b => [b.device_type, b.resources || {}])), duration = Object.fromEntries(L.plans.map(b => [b.device_type, b.print_time || 0]));
    const drones = devices.filter(d => d.device_type === 'mining_drone' && d.location === here && !d.travel && !d.stowed_in_device_code && (d.mining || d.status === 'idle') && d.device_code !== (p.running || {}).code && !(p.salvage && p.salvage.codes.includes(d.device_code)))
      .map(d => ({ code: d.device_code, r: d.mining ? d.mining.resource_type : null, pinned: !!(d.mining && p.pinned[d.device_code] === d.mining.resource_type) }));
    const bots = devices.filter(d => d.device_type === 'maintenance_drone' && d.location === here && !d.travel && !d.stowed_in_device_code && !d.delivery && !d.reserved && !(d.ami_directive || {}).name), bot = bots.find(d => d.device_code === (p.running || {}).bot) || bots.find(d => p.repairs.some(c => { const x = devices.find(q => q.device_code === c); return x && x !== d && x.location === here && may(d, x); })) || bots[0]; // a running repair belongs to its bot
    const running = ongoing(sight, ...all.map(e => e.rep)), dr = printer(devices, E.rep, here, place === here && E.isPrinting, others({ L, E, all }).filter(e => e.isPrinting && !e.rep.travel && e.rep.location === here));
    return { now: this.sp.now(), L, E, all, system, present, may, rep: E.rep, devices, remote: sight.filter(d => !devices.includes(d)), printer: dr, running, soon: dr.some(d => d.factory) ? null : factorySoon(running, this.sp.d.events, this.sp.now()), place, here, belt, placeInfo, yields, costs, duration, components: Object.fromEntries(L.plans.map(b => [b.device_type, Array.isArray(b.components) ? {} : b.components || {}])), drones, bot, stock: L.inv[here] || {}, incoming: incoming(p, here), rest: remainingAmounts(placeInfo, p.totals) };
  }

  async tick() {
    if (!this.p.on) this.hasWork = false;
    if (!this.p.on || this.occupied) return;
    const isDown = () => { const w = this.sp.outage(); if (w && !this.serverDown) this.note('The game server is not available. The plan waits and tries again by itself.'); if (!w && this.serverDown) this.note('The game server is back, the plan goes on.'); this.serverDown = !!w; return w; };
    const before = isDown(); if (before && before.wait > 0) return; // do not knock while the server is down
    this.occupied = true;
    try { await runAs({ source: 'plan', automation: null, reason: null, actions: null }, async () => { const s = await this.state(); if (!isDown()) await this.step(s); }); this.p.failures = 0; } // decide nothing on old data
    catch (e) { if (isDown()) return; if (++this.p.failures >= (away(this.p) ? 60 : 5)) this.halt('the game server refused several times: ' + e.message); else if (this.p.failures === 1) this.note('Will try again: ' + e.message); }
    finally { this.occupied = false; }
  }
  // The server accepts a specific site only with start_mining, and that only while the drone stands still. A site that ran out in the same second leaves nothing to stop, and that is fine
  // Inside a simulation everything runs faster, so it is played next to the plan, every few seconds
  async play() {
    if (this.playing || !this.p.on || !(this.p.sim || {}).run || this.sp.now() < (this.playAgain || 0)) return; this.playing = true;
    try { await runAs({ source: 'plan', automation: null, reason: null, actions: null }, () => playRound(this)); this.stumbled = 0; }
    catch (e) { if (!this.sp.outage() && ++this.stumbled === 5) this.decision('The simulation had a problem, it goes on: ' + e.message); this.playAgain = this.sp.now() + Math.min(30000, 3000 * (this.stumbled || 1)); }
    finally { this.playing = false; }
  }
  async startMining(code, soFar, r, target, reason = null) {
    const act = x => this.sp.act('POST', '/devices/' + code, x, reason); if (!target) return act({ command: soFar ? 'retarget' : 'start_mining', resource_type: r });
    if (soFar) await act({ command: 'deactivate' }).catch(e => { if (!/nothing to deactivate/i.test(e.message)) throw e; }); return act({ command: 'start_mining', resource_type: r, target });
  }
  // Side jobs do not hold up the plan: after an error only they rest for a while
  async attempt(what, pause, act, automation = null) { const t = this.sp.now(); if (t < (this.lock[what] || 0)) return; try { await runAs(automation ? { source: 'automation', automation } : {}, act); } catch (e) { this.lock[what] = t + pause; if (this.complaints[what] !== e.message) this.decision(what + ' had a problem and tries again in ' + pause / MIN + ' min: ' + e.message); this.complaints[what] = e.message; } }
  async step(s) {
    const p = this.p, now = this.sp.now(), { rep } = s;
    // Is there anything that would be left undone without the computer awake? Prints that the known sites cannot cover only count while someone searches or mines for them.
    const open = demand(p.prints, s.costs, s.stock), gathering = p.auto.awake && s.printer.length && M.RES.some(r => open[r] > 0) && s.devices.some(d => (d.location === s.here || (this.fetches(s) && M.starOf(d.location) !== M.starOf(s.here))) && (d.mining ? open[d.mining.resource_type] > 0 : /^search/.test(d.status)));
    this.hasWork = !!(gathering || (p.onsite && p.onsite.list.length && s.place === p.onsite.place) || s.running.length || p.departure || Object.keys(p.departures || {}).length || p.scouting || p.foothold || p.shop || p.sim || p.jobs || (p.tour && !(p.tour.next > now)) || p.gift || p.quest || p.world || p.study || p.hunt || solWork(p) || (onTrail(p) && !nextTrailStep(p, s).wait) || due(p, s).length || orders(p).some(a => (a.borrowed || []).length || (a.patrol || []).length) || s.devices.some(d => d.delivery) || p.assist || Object.keys(p.helps || {}).some(c => helping(p, s, c)) || readyToClone(p, s) || (p.hubMove && (p.hubMove.borrowed || !nextStep(p, s, now).dormant)) || p.observatories.some(u => u.borrowed || !nextSearch(p, s, now, u).dormant) || pushes(p).some(k => nextDivert(p, s, now, k).busy) || p.running || p.salvage || (p.transports.some(a => !a.remote || (p.auto.awake && !a.gather)) && s.devices.some(isTransporter)) || (s.bot && p.repairs.some(c => s.devices.some(d => d.device_code === c && d.location === s.here))) || (s.printer.length && p.prints.length && !Object.entries(demand([p.prints[0]], s.costs, s.stock)).some(([r, n]) => n > 0 && n > s.rest[r])));
    // What the user had taken to another place for the vessel to print is free again once it has finished printing there
    const isPrinting = !!(rep.printing || (rep.print_queue || []).length || (p.onsite && p.onsite.list.length)); if (isPrinting && s.place && s.place !== s.here && p.dropped.includes(s.place)) p.printPlace = s.place; else if (!isPrinting && p.printPlace) { p.dropped = p.dropped.filter(o => o !== p.printPlace); p.printPlace = null; this.sp.save(); }
    if (p.onsite) await this.attempt('Printing on your vessel', MIN, () => this.runOnsite(s, now));
    crossOff(this, s, now); this.advanceGoal(s); if (p.auto.fetch && s.belt) bringHome(this, s); if (p.place) supply(this, s);
    if (p.auto.maintain && p.place) await this.attempt('The hub upkeep', 5 * MIN, () => maintain(this, s, now), 'auto upkeep');
    if (p.salvage) await this.attempt('The salvage', MIN, () => this.salvaging(s, now));
    if (p.auto.guard && p.place) await this.attempt('Providing Maintenance Drones', 5 * MIN, () => guard(this, s, now), 'auto maintenance');
    if (p.auto.miners && p.place) await this.attempt('Providing Mining Drones', 5 * MIN, () => provideMiners(this, s, now), 'auto mining drones');
    if (p.auto.beacons && p.place) await this.attempt('Providing FTL Beacons', 5 * MIN, () => provideBeacons(this, s, now), 'auto beacons');
    if (p.auto.divert && p.place) await this.attempt('Watching for asteroids', MIN, () => watchAsteroids(this, s, now), 'auto asteroids'); else if (p.reserve) arrange(this, s, now);
    for (const k of pushes(p)) await this.attempt('Diverting ' + k.object, MIN, () => divert(this, s, now, k), k.auto ? 'auto asteroids' : null);
    if (p.shop) await this.attempt('The shopping at Sol', MIN, () => goShopping(this, s, now)); // before deliveries and transports, so that it gets a new carrier and a freighter that has just been unloaded
    if (p.gift) await this.attempt('The contribution to a megastructure', MIN, () => contribute(this, s, now)); // before deliveries and transports as well, so that its vessel is out of their reach once it loads
    if (p.quest) await this.attempt('The expedition', MIN, () => goExploring(this, s, now)); // before transports, so that it gets a freighter that is free
    if (p.study) await this.attempt(isTrip(p) ? 'The switch to another project' : 'The research', MIN, () => isTrip(p) ? goTrip(this, s, now) : goStudying(this, s));
    if (p.hunt) await this.attempt('The search for Bill', MIN, () => findBill(this, s, now)); // before deliveries and transports, so that it gets the drones and the freighter it needs
    if (p.world) await this.attempt('The terraforming', MIN, () => terraform(this, s, now)); // before deliveries, so that it gets a carrier that is free
    if (p.sim) await this.attempt('The simulations', 15000, () => runSimulations(this, s, now));
    if (p.tour) await this.attempt('The tour of the stations', 5 * MIN, () => runTour(this, s, now));
    if (p.jobs) await this.attempt('The station jobs', MIN, () => doJobs(this, s, now)); if (p.jobs) await this.attempt('The freighter of the station jobs', MIN, () => loadJobs(this, s, now)); // each on its own, the replicant doesn't wait for a freighter that has a problem
    if (p.auto.worlds && p.tour && p.jobs && p.place) await this.attempt('Terraforming near a station', 5 * MIN, () => settle(this, s, now), 'auto terraforming');
    if ((p.auto.recall || Object.keys(p.recall || {}).length) && p.place) await this.attempt('Bringing spare drones home', 5 * MIN, () => recallDrones(this, s, now), 'auto recall'); // after everything that orders deliveries, because they come first. Switched off, it still lets go of those that were to leave
    if (orders(p).length) await deliver(this, s, now);
    if (p.transports.length || s.devices.some(d => isStray(p, s, d))) await this.attempt('The transport', MIN, () => runTransports(this, s, now, p.prints.length ? demand([p.prints[0]], s.costs, s.stock) : {}));
    let missingList; const gaps = async () => missingList ??= await findGaps(this, s);
    if (p.auto.dropSites && p.auto.explore) await this.attempt('Giving up a site', 10 * MIN, async () => dropSites(this, s, now, await gaps()), 'drop sites');
    if (p.auto.explore && s.belt && s.present) await this.attempt('Exploring', 10 * MIN, () => explore(this, s, now, this.shortage(s), this.shortOf(s).length > 0), 'explore');
    if (p.auto.printSearchers && p.auto.explore && s.belt && s.present) printSearchers(this, s, now, this.shortage(s));
    if (p.auto.explore && p.auto.supply) await this.attempt('Searching in another system', 10 * MIN, async () => remoteSearch(this, s, now, await gaps()), 'explore');
    if (p.auto.clearSites) await this.attempt('Taking over idle drones', 5 * MIN, () => release(this, s, now), 'finish sites');
    if (p.auto.clearSites && p.auto.supply) await this.attempt('Mining in another system', 5 * MIN, () => remoteMining(this, s, now), 'finish sites');
    if (p.clone) await this.attempt('Replicating', 5 * MIN, () => replicate(this, s, now));
    if (p.hubMove) await this.attempt('Moving the System Hub', 5 * MIN, () => moveHub(this, s, now));
    if (p.hubMove) await this.attempt('Reuniting the Surge Plate with its transporter', 5 * MIN, () => swapBack(this, s, now));
    if (p.auto.observatory && p.place) await this.attempt('Moving a Galactic Observatory on', 5 * MIN, () => redeploy(this, s, now), 'auto observatory');
    for (const u of [...p.observatories]) { // each on its own, so that a problem with one doesn't hold up the others
      await this.attempt('Galactic Observatory' + (u.hub ? ' ' + u.hub : ''), 5 * MIN, () => runObservatory(this, s, now, u), u.auto ? 'auto observatory' : null);
      if (u.borrowed && p.observatories.includes(u)) await this.attempt('Reuniting the Surge Plate of Observatory ' + u.hub + ' with its transporter', 5 * MIN, () => swapBack(this, s, now, u));
    }
    const gone = away(p) || underway(p) || hunts(p, s.E.code); // the vessel at home is empty, or it follows the trail or Bill: what was ordered for it waits until the replicant is back
    if (p.departure && !gone && !rep.printing && !rep.travel && !(p.onsite && p.onsite.place === s.place)) { // ordered departure, as soon as the printer is done
      const goal = p.departure; if (s.place === goal) p.departure = null; else { await this.attempt('The departure', MIN, async () => { await this.sp.act('POST', '/replicants/' + s.E.code + '/travel', { destination: goal }, 'You ordered this departure for after the print'); p.departure = null; this.note('Your vessel departs to ' + goal); }); return; }
    }
    for (const [c, goal] of Object.entries(p.departures || {})) { // the same for another replicant, as soon as its vessel is done with the running print
      const e = s.all.find(x => x.code === c), r = (e || {}).rep || {}; if (!e || r.location === goal) { delete p.departures[c]; this.sp.save(); continue; } if (r.printing || (r.print_queue || []).length || r.travel) continue;
      await this.attempt('The departure of ' + r.name, MIN, async () => { await this.sp.act('POST', '/replicants/' + c + '/travel', { destination: goal }, goal === p.place ? 'Back to the base, there it prints along and flies footholds' : 'You ordered this departure for after the print'); delete p.departures[c]; s.printer = s.printer.filter(d => d.unit !== c); this.note(r.name + ' departs to ' + goal); });
    }
    if (p.assist && !gone) await this.attempt('The request', MIN, () => assist(this, s));
    if (Object.keys(p.helps || {}).length) await this.attempt('The request', MIN, () => helpOut(this, s, now, gone));
    if (p.auto.help && p.place) await this.attempt('Meeting requests', MIN, () => meetRequests(this, s, now, gone), 'auto help'); // right after a handover, so that a vessel flies straight on to the next one
    if (queue(p).length) await this.attempt('The queued foothold', 5 * MIN, () => startQueued(this, s));
    keepExpanding(this, s);
    if (p.nextFoothold) await this.attempt('Looking for the next foothold', 5 * MIN, () => seekFoothold(this, s), p.nextFoothold.auto ? 'auto footholds' : null);
    if (p.scouting && (p.scouting.who || !gone) && !helping(p, s, p.scouting.who || s.E.code)) await this.attempt('The scouting tour', MIN, () => runScouting(this, s, now));
    for (const k of ventures(p)) if ((k.who || !gone) && !helping(p, s, k.who || s.E.code)) await this.attempt('The foothold' + (ventures(p).length > 1 ? ' at ' + k.star : ''), MIN, () => buildFoothold(this, s, now, k)); // each on its own, so that a problem with one doesn't hold up the other
    const busy = helping(p, s, s.E.code); // the vessel of the plan completes a request first
    if (p.sol && !busy) await this.attempt('The trip to Sol', MIN, () => travelToSol(this, s, now));
    if (onTrail(p) && !busy) await this.attempt('The trail', 2 * MIN, () => followTrail(this, s, now));
    // Only the vessel's printer needs it at the base. Autofactory, Mining Drones and repairs there go on while any replicant is in the same system or relays keep them in reach.
    if (!p.place || !s.present) return;
    if (p.auto.vessels) await this.attempt('Adding a vessel', 5 * MIN, () => addVessels(this, s, now), 'auto vessels');
    s.hold = holds(p, s, this.sp.d.events, now); await runPrinters(this, s, now);
    if (p.auto.repairWorn) maintainWorn(this, s, now);
    await this.attempt('The repair', MIN, () => this.repairWorn(s, now));
    const dr1 = s.drones.filter(d => d.code !== (p.running || {}).code), isIdle = c => now - (this.movedAt[c] || 0) < 70000;
    const moves = p.prints.length ? distribute(dr1, null, demand(p.prints, s.costs, s.stock), s.rest, s.yields, isIdle, s.stock) : [];
    // Whoever the print list does not need and who does nothing gathers for the goal
    const to = Object.fromEntries(moves.map(z => [z.code, z.to])), z3 = this.forGoal(s);
    // All places at the belt taken and still short: empty the smallest site first, so that searching is possible again
    const clearFirst = p.auto.clearSites && full(s.placeInfo) && this.shortage(s).length;
    if (!clearFirst) moves.push(...distribute(dr1.map(d => ({ ...d, r: to[d.code] || d.r })), null, z3, s.rest, s.yields, c => isIdle(c) || !!to[c] || (!!dr1.find(d => d.code === c).r && !p.clearing[c]), s.stock));
    for (const z of moves) {
      this.movedAt[z.code] = now; delete p.pinned[z.code]; delete p.clearing[z.code];
      await this.sp.act('POST', '/devices/' + z.code, { command: z.from ? 'retarget' : 'start_mining', resource_type: z.to }, to[z.code] && demand(p.prints, s.costs, s.stock)[z.to] > 0 ? 'The print list still needs ' + Math.ceil(demand(p.prints, s.costs, s.stock)[z.to]) + ' ' + M.RES_NAME[z.to] : 'The drone was free, and the goal ' + M.typeName(this.sp.d.goal || 'none') + ' still needs ' + M.RES_NAME[z.to]); this.note(z.code + ' now mines ' + M.RES_NAME[z.to]);
    }
    // Whoever mines something nobody ordered switches to what is less than half as plentiful
    const b2 = demand(p.prints, s.costs, s.stock), needless = r => !(b2[r] > 0 || z3[r] > 0) && M.RES.some(x => s.rest[x] > 0 && (s.stock[x] || 0) * 2 < (s.stock[r] || 0));
    // First the prints, then the salvage, then everything else at the belt
    const leftover = () => dr1.filter(d => !moves.some(z => z.code === d.code) && !(p.salvage && p.salvage.codes.includes(d.code)));
    const staysHere = c => s.devices.some(d => d.device_code === c && (d.delivery || d.reserved)); // someone comes to pick it up
    if (p.auto.salvaging && s.placeInfo) salvage(this, s, leftover().filter(d => !staysHere(d.code)));
    if (p.auto.clearSites && s.placeInfo) await this.attempt('Finishing sites', 10 * MIN, () => clearSites(this, s, now, leftover().filter(d => !d.pinned && (!d.r || p.clearing[d.code] || needless(d.r))), isIdle, !!clearFirst), 'finish sites');
  }
  // If the vessel is not at the base, it prints its own list there from the stock of that place. Its printer only ever takes one job.
  async runOnsite(s, now) {
    const p = this.p, v = p.onsite, { rep } = s, l = rep.printing; if (v.unclear && l && l.device_type === v.unclear.type && Date.parse(l.started_at) > v.unclear.t - 5000) v.list.shift(); // the reply was lost, but the print is running
    delete v.unclear; if (!v.list.length) { p.onsite = null; this.sp.save(); return; }
    const type = v.list[0], present = s.L.inv[v.place] || {}; if (rep.travel || s.place !== v.place || l || (rep.print_queue || []).length || M.RES.some(r => ((s.costs[type] || {})[r] || 0) > (present[r] || 0))) return;
    v.unclear = { type, t: now }; await this.sp.act('POST', '/replicants/' + s.E.code + '/print', { device_type: type }, 'You ordered it for your vessel at ' + v.place); delete v.unclear; v.list.shift(); this.note('Your vessel prints ' + M.typeName(type) + ' at ' + v.place);
  }
  onsiteView(s, now) {
    const v = this.p.onsite; if (!v) return []; const present = { ...(s.L.inv[v.place] || {}) }, l = s.rep.printing; let t = s.place === v.place ? Math.max(now, l ? Date.parse(l.completes_at) : 0) : null;
    return v.list.map(type => {
      const k = s.costs[type] || {}, enough = M.RES.every(r => (k[r] || 0) <= (present[r] || 0)); if (enough) for (const r of M.RES) present[r] = (present[r] || 0) - (k[r] || 0); else t = null; const from = t; if (t !== null) t += (s.duration[type] || 0) * 1000;
      return { type, code: s.rep.hosted_device_code, where: 'Your vessel at ' + v.place, onsite: true, status: this.p.on ? 'planned' : 'paused', from, until: t, ...(from === null ? { reason: s.place !== v.place ? 'Waits for your vessel' : enough ? 'Waits for the print before it' : 'Waits for materials there' } : {}) };
    });
  }
  // What the print list or every print needs, but the open sites at the belt no longer yield
  shortage(s) { const k = this.shortOf(s); return s.placeInfo ? M.RES.filter(r => (['structural', 'conductive', 'carbon'].includes(r) && !(s.rest[r] > 0)) || k.includes(r)) : []; }
  // Of that, what is really missing for orders and long-term goals
  shortOf(s) { const n = this.p.remote.length ? this.forGoal(s) : demand(this.p.prints, s.costs, s.stock); return s.placeInfo ? M.RES.filter(r => n[r] > 0 && n[r] > s.rest[r] + (s.incoming[r] || 0)) : []; }
  // Goals in order: the current one, then the long-term ones. What is on the print list does not count twice, and what is being printed is paid for.
  goals(s) { return [this.sp.d.goal, ...this.p.remote].filter(t => s.costs[t]); }
  wishlist(s, count = Infinity) { const l = [...this.p.prints, ...s.running.map(x => x.type)], z = this.goals(s).slice(0, count).filter(t => { const i = l.indexOf(t); if (i >= 0) l.splice(i, 1); return i < 0; }); return [...this.p.prints, ...z]; }
  forGoal(s, count) { return demand(this.wishlist(s, count), s.costs, s.stock); }
  // What is missing up to the first, second, third … item of the list
  levels(s) { return this.wishlist(s).map((_, i, l) => demand(l.slice(0, i + 1), s.costs, s.stock)); }
  // Is someone bringing material from another star system on their own?
  fetches(s) { return this.p.on && this.p.auto.supply && s.devices.some(d => isTransporter(d) && !this.p.pinned[d.device_code] && interstellar(d, s.devices)) && Object.entries(s.L.inv).some(([o, m]) => M.starOf(o) !== M.starOf(s.here) && amount(m)); }
  setGoals(types) { this.sp.d.goal = types[0] || null; this.p.remote = types.slice(1); this.p.goalSince = this.sp.now(); this.sp.save(); }
  advanceGoal(s) { // Goal printed: the next one moves up
    const p = this.p, z = this.sp.d.goal; if (!p.remote.length || !this.sp.d.events.some(e => e.event === 'print.completed' && (e.payload || {}).device_type === z && Date.parse(e.created_at) > p.goalSince)) return;
    this.setGoals(p.remote.slice()); this.decision('Next goal: ' + M.typeName(this.sp.d.goal), M.typeName(z) + ' is printed');
  }
  // Salvage: send them there, mine everything, bring them back. Every drone gets at most one command per step.
  async salvaging(s, now) {
    const p = this.p, b = p.salvage, act = async (c, x) => { this.movedAt[c] = now; await this.sp.act('POST', '/devices/' + c, x, b.back ? 'The salvage at ' + b.place + ' has ended' : 'Salvage order for ' + b.place); };
    if (!b.codes.some(c => s.devices.some(d => d.device_code === c))) { if (b.codes.some(c => s.remote.some(d => d.device_code === c)) || !s.present || now - (b.dismissed ??= now) < 10 * MIN) return; } else delete b.dismissed; // out of range or briefly not reported does not mean lost
    const present = b.codes.map(c => s.devices.find(d => d.device_code === c)).filter(Boolean), placeInfo = present.some(d => d.location === b.place && !d.travel) ? await this.sp.get('/locations/' + b.place) : null;
    const rest = placeInfo ? remainingAmounts(placeInfo, p.totals) : null; if (rest && !(placeInfo.resource_sites || []).length) for (const r of M.RES) rest[r] = 0;
    if (rest && !b.back && !M.RES.some(r => rest[r] > 0)) { b.back = true; for (const f of Object.values(p.finds)) if (f.place === b.place) f.empty = true; this.decision('Salvage at ' + b.place + ' is finished, the drones return to ' + b.home, 'All salvage sites there are empty'); }
    b.codes = present.filter(d => !(b.back && d.location === b.home && !d.travel)).map(d => d.device_code);
    if (!b.codes.length) { p.salvage = null; this.sp.save(); return; }
    const free = present.filter(d => b.codes.includes(d.device_code) && !d.travel && d.device_code !== (p.running || {}).code && now - (this.movedAt[d.device_code] || 0) > 30000), goal = b.back ? b.home : b.place;
    for (const d of free) if (d.location !== goal) { await act(d.device_code, { command: 'travel', destination: goal }); this.note(d.device_code + ' travels to ' + goal); }
    if (b.back || !rest) return;
    const there = present.filter(d => d.location === b.place && !d.travel).map(d => ({ code: d.device_code, r: d.mining ? d.mining.resource_type : null })), e = Object.fromEntries(M.RES.map(r => [r, 5]));
    for (const z of distribute(there, rest, rest, rest, e, c => !free.some(d => d.device_code === c))) { this.movedAt[z.code] = now; await this.startMining(z.code, z.from, z.to, richestSite(placeInfo, z.to, p.totals).target, 'Salvage at ' + b.place + ': ' + Math.floor(rest[z.to]) + ' ' + M.RES_NAME[z.to] + ' left there'); this.note(z.code + ' now salvages ' + M.RES_NAME[z.to] + ' at ' + b.place); }
  }
  async repairWorn(s, now) {
    const p = this.p, lookup = c => s.devices.find(d => d.device_code === c); if (!s.bot) return;
    if (p.running) {
      if (s.bot.status !== 'idle' || now - p.running.since < 20000) return;
      const d = lookup(p.running.code), levelNow = d ? d.operational_capacity : null;
      if (levelNow > p.running.from) p.tempo = (now - p.running.since) / (levelNow - p.running.from);
      this.note(p.running.code + (levelNow > p.running.from ? ' repaired, now at ' + Math.round(levelNow) + '%' : ' was not repaired, still at ' + Math.round(levelNow) + '%')); if (d && d.location === s.here && !(levelNow > p.running.from)) giveUp(p, p.running.code, now); p.running = null;
    }
    while (s.bot.status === 'idle' && p.repairs.length && !p.running) {
      // Whoever is elsewhere keeps their place in the list and gets their turn after coming back
      const code = p.repairs.find(c => { const x = lookup(c); return !x || x.operational_capacity >= 100 || (x.location === s.here && !x.travel && x.device_code !== s.bot.device_code && s.may(s.bot, x)); }), d = lookup(code); if (!code) return;
      const isDown = () => { p.repairs = p.repairs.filter(c => c !== code); };
      if (!d || d.operational_capacity >= 100) { isDown(); this.decision('Repair of ' + code + ' skipped', d ? 'no wear' : 'device not found'); continue; }
      try { await this.sp.act('POST', '/devices/' + s.bot.device_code, { command: 'repair', target: code }, 'Planned repair, ' + code + ' is at ' + Math.round(d.operational_capacity) + '%'); }
      catch (e) { if (this.sp.outage() || !(e.status >= 400 && e.status < 500) || e.status === 429) throw e; isDown(); giveUp(p, code, now); this.decision('Repair of ' + code + ' was refused: ' + e.message, 'It is left out for six hours, so that nothing waits for it'); continue; }
      isDown(); p.running = { code, bot: s.bot.device_code, since: now, from: d.operational_capacity }; this.note('Repair of ' + code + ' started');
    }
  }
  // What the user presses comes first
  manual(path, b) {
    const who = (path.match(/^\/replicants\/(\w+)\/(travel|teleport)$/) || [])[1], flown = o => who && o && (o.who ? o.who === who : !this.p.replicant || who === this.p.replicant); if (flown(this.p.scouting)) { this.p.scouting = null; this.note('The scouting tour ends, because you steer its vessel yourself'); } if (who && (this.p.helps || {})[who]) { delete this.p.helps[who]; this.note('The request will not be completed by itself, because you steer that vessel yourself'); }
    for (const k of ventures(this.p)) if (flown(k)) { this.note('The foothold at ' + k.star + ' is called off, because you steer its vessel yourself'); dropVenture(this.p, k); }
    if (who && this.p.shop && this.p.shop.who === who) { this.note('The shopping at Sol is called off, because you steer that vessel yourself' + (this.p.shop.paid ? '. Cargo Freighter ' + this.p.shop.freight + (this.p.shop.lifted && this.p.shop.lift ? ' and Surge Platform ' + this.p.shop.lift + ' are at Sol and need' : ' is at Sol and needs') + ' a replicant there to come home' : '')); this.p.shop = null; }
    if (who && this.p.sim && this.p.sim.who === who && !this.p.sim.run) { this.p.sim = null; this.note('The simulations are called off, because you steer that vessel yourself'); }
    if (who && this.p.gift && this.p.gift.who === who) { const u = this.p.gift; this.p.gift = null; for (const [c, x] of Object.entries(this.p.pinned)) if (x === 'megastructure') delete this.p.pinned[c]; this.note('The contribution to ' + u.site + ' is called off, because you steer that vessel yourself'); }
    if (who && this.p.quest && this.p.quest.who === who) { const u = this.p.quest; this.p.quest = null; for (const [c, x] of Object.entries(this.p.pinned)) if (x === 'expedition') delete this.p.pinned[c]; this.note('The expedition is called off, because you steer that vessel yourself' + (u.gone && u.freight.length ? '. ' + (u.freight.length === 1 ? 'Cargo Freighter ' + u.freight[0] + ' needs' : 'Cargo Freighters ' + u.freight.join(' and ') + ' need') + ' a replicant in the same system to come home' : '')); }
    if (who && this.p.study && this.p.study.who === who) { const trip = isTrip(this.p); this.p.study = null; this.note((trip ? 'The switch to another project' : 'The research') + ' is called off, because you steer that vessel yourself'); }
    if (who && hunts(this.p, who)) { const u = this.p.hunt; this.p.hunt = null; if (u.freight) delete this.p.pinned[u.freight]; this.note('The search for Bill is called off, because you steer that vessel yourself'); }
    if (who && this.p.world && this.p.world.who === who) { Object.assign(this.p.world, { held: 'You steer the vessel of its replicant yourself.', rests: [...new Set([...(this.p.world.rests || []), 'pilot'])] }); this.note('The terraforming of ' + this.p.world.body + ' leaves that vessel alone, because you steer it yourself'); }
    if (who && this.p.tour && this.p.tour.who === who) { this.p.tour = null; this.note('The tour of the stations ends, because you steer that vessel yourself'); }
    if (who && this.p.jobs && this.p.jobs.who === who) { const u = this.p.jobs; this.p.jobs = null; this.note('The station jobs are called off, because you steer that vessel yourself' + (u.job ? '. “' + u.job.title + '” is still open there, and running out of time costs reputation' : '') + (u.sent && u.freight ? '. Cargo Freighter ' + u.freight + ' needs a replicant at ' + u.station + ' to come home' : '')); }
    if (who && this.p.sol && !this.p.sol.sent && (!this.p.replicant || who === this.p.replicant)) { this.p.sol = null; this.note('The trip to Sol is called off, because you steer your vessel yourself'); }
    if (who && onTrail(this.p) && (!this.p.replicant || who === this.p.replicant)) { this.p.trail.finished = this.sp.now(); this.note('The trail rests, because you steer your vessel yourself. Type “follow the trail” to go on, or “cancel trail” to bring it home'); }
    const host = who && who !== this.p.replicant && ((this.sp.d.responses['/replicants/' + who] || {}).data || {}).hosted_device_code, code = (path.match(/^\/devices\/(\w+)$/) || [])[1] || host || undefined; // whoever steers a replicant steers the vessel it lives in
    const own = code && carriedBy(this.p, code); if (own) { this.note('The delivery to ' + own.star + ' is called off, because you steer its carrier yourself'); if (own === this.p.delivery) this.p.delivery = null; else this.p.deliveries = this.p.deliveries.filter(x => x !== own); }
    if ((['clear_queue', 'cancel', 'dequeue_print'].includes(b.command) || (b.command === 'deactivate' && this.p.printer[code])) && this.p.prints.length) this.halt('you changed the printer by hand');
    if (code && ['start_mining', 'retarget'].includes(b.command)) { this.p.pinned[code] = b.resource_type; delete this.p.clearing[code]; this.sp.save(); }
    if (code && ['travel', 'collect_resources', 'deposit_resources', 'recall'].includes(host ? 'travel' : b.command)) this.self(code);
  }
  // A transporter the user sends or loads only joins in again with the next transport order
  self(code) { const all = Object.values(this.sp.d.responses).filter(a => a.kind === 'devices' && a.data.devices).flatMap(a => a.data.devices).filter(Boolean), d = all.find(x => x.device_code === code); for (const c of [d && isTransporter(d) ? code : null, ...((d || {}).attached_devices || []).filter(x => all.some(y => y.device_code === x.device_code && isTransporter(y))).map(x => x.device_code)]) if (c) { this.p.pinned[c] = 'manual'; delete this.p.freight[c]; this.sp.save(); } }
  async addPrint(type, firstUp, before) { // “before”: ahead of the first print of that type
    const p = this.p, s = await this.state();
    if (unassigned(p)) Object.assign(p, { on: true, reason: '', place: base(p, s) });
    if (!p.prints.length) alreadyThere(p, s.printer);
    const i = before ? p.prints.indexOf(before) : -1; if (i >= 0) p.prints.splice(i, 0, type); else firstUp ? p.prints.splice(frontIndex(p, s.printer, s.duration[type] || 0, this.sp.now()), 0, type) : p.prints.push(type); this.sp.save();
  }

  // --- Snapshot for dashboard and prompt box ---
  async snapshot() {
    const s = await this.state(), p = this.p, now = this.sp.now(), { rep } = s, time = x => x ? Date.parse(x) : null;
    // If the vessel is away and there is no Autofactory, the schedule calculates as if it were back
    const dr = s.printer.length ? s.printer : printer(s.remote.map(d => ({ ...d, in_control_range: true })), rep, s.here, false), all = [...(dr.length ? dr : [ship(rep)]), ...(s.soon ? [{ code: 'soon', factory: true, printJob: null, waitingPrints: [], until: s.soon }] : [])], factories = all.filter(d => d.factory), who = assignment(p, all, now), where = c => !c || !(factories.length || all.length > 1) ? '' : c === rep.hosted_device_code ? 'Your vessel' : s.all.some(e => e !== s.E && e.rep.hosted_device_code === c) ? s.all.find(e => e.rep.hosted_device_code === c).rep.name : 'Autofactory' + (factories.length > 1 ? ' ' + c : '');
    const ongoing = s.running.map(x => ({ ...x, where: where(x.code) })), ongoingPrint = ongoing.find(x => x.code === rep.hosted_device_code) || null;
    const foreign = all.flatMap(d => { const ownOnes = p.prints.filter((_, i) => who[i] === d.code); return d.waitingPrints.filter(t => { const i = ownOnes.indexOf(t); if (i >= 0) ownOnes.splice(i, 1); return i < 0; }).map(type => ({ type, code: d.code })); }); // queued by hand
    const only = d => { const l = d.code === 'soon' ? null : limits(p, s, d); return l && (d.unit || mainFoothold(p) || factories.length) ? { only: l } : {}; }; // without an Autofactory everything waits for the vessel to come back
    const rows = [...foreign, ...p.prints.map((type, i) => ({ type, code: who[i] }))], v = forecast({ now, drones: s.drones, stock: s.stock, rest: s.rest, prints: rows, costs: s.costs, duration: s.duration, printer: all.map(d => ({ code: d.code, factory: d.factory, until: d.until, ...only(d), ...ongoing.find(x => x.code === d.code) })), yields: s.yields });
    const lack = lackingParts(p, s), prints = v.prints.map((d, i) => {
      const parts = Object.entries(lack[i - foreign.length] || {}).map(([t, n]) => n + ' ' + M.typeName(t) + (n === 1 ? '' : 's')).join(', ');
      const b = demand(v.prints.slice(0, i + 1).map(q => q.type), s.costs, s.stock), can = all.filter(x => choose(all, [x], s.duration[d.type] || 0, d.type)), code = d.code || (can.length === 1 ? can[0].code : null); // a name only if it is certain
      return { ...d, code, where: where(code), status: parts ? 'waits for ' + parts : rows[i].code ? 'waiting for resources' : p.on ? 'planned' : 'paused', ...(d.from ? {} : { reason: M.RES.some(r => b[r] > s.rest[r] + (s.incoming[r] || 0)) ? this.fetches(s) ? 'Waits for materials on the way from another star system' : 'Known sites hold too little' : M.RES.some(r => b[r] > s.rest[r]) ? 'Waits for materials on the way' : mainFoothold(p) && can.some(x => !x.factory) ? 'Once your vessel is back from ' + mainFoothold(p).star : 'More than 5 hours ahead' }) };
    });
    const there = this.onsiteView(s, now), botOff = s.bot ? now : [...ongoing, ...prints].filter(d => d.type === 'maintenance_drone').map(d => d.until)[0] || null;
    // The server reports the end of the running repair, the following ones are estimated from the measured pace
    const rb = s.bot && s.bot.repair, end = !p.running ? null : rb && rb.progress_percent < 100 ? time(rb.started_at) + rb.eta_seconds * 1000 / (1 - rb.progress_percent / 100) : p.tempo ? p.running.since + p.tempo * (100 - p.running.from) : null;
    const tempo = p.tempo || (end && p.running.from < 100 ? (end - p.running.since) / (100 - p.running.from) : null), start = {};
    let upcoming = p.running ? end : botOff;
    for (const c of p.repairs) { if (s.devices.some(x => x.device_code === c && x.location !== s.here)) continue; start[c] = upcoming; const d = s.devices.find(x => x.device_code === c); upcoming = upcoming && tempo && d ? upcoming + tempo * (100 - d.operational_capacity) : null; }
    const rep_ = c => { const i = p.repairs.indexOf(c); return i < 0 ? null : s.devices.some(x => x.device_code === c && x.location !== s.here) ? { text: 'Repair once it is back' } : { text: 'Repair', ...(start[c] ? { start: start[c], approx: true } : i || p.running ? { to: i ? p.repairs[i - 1] : p.running.code } : {}) }; };
    const several = s.all.length > 1, name = c => (s.all.find(e => e.code === c) || { rep: { name: c } }).rep.name;
    const aboard = d => d.stowed_in_device_code || d.attached_to_device_code || null; // the device it travels with
    const devices = [...s.devices, ...s.remote].map(d => {
      const c = d.device_code, host = s.all.find(e => e.rep.hosted_device_code === c), x = { code: c, type: d.device_type, at: d.location || null, ...(aboard(d) ? { aboard: aboard(d) } : {}), ...(d.travel ? { to: d.travel.final_destination || d.travel.destination } : {}), capacity: d.operational_capacity, afterwards: [], ...(several ? { from: name(d.replicant_code) } : {}), ...(several && host ? { inhabited: host.rep.name } : {}) }, parts = v.drones[c];
      if (s.remote.includes(d)) { // what it was doing last goes on at the server
        const f = d.travel || d.printing || d.search || d.scan, doing = d.travel ? 'Travelling to ' + (d.travel.final_destination || d.travel.destination) : d.printing ? 'Printing ' + M.typeName(d.printing.device_type) : d.mining ? 'Mining ' + M.RES_NAME[d.mining.resource_type] + ' at ' + d.location : d.tracking_site ? 'Keeps ' + d.tracking_site.replace(/^.*-SITE-/, 'Site ') + ' open' : d.stowed_in_device_code ? 'On board' : word(d.status) + (d.location ? ' at ' + d.location : '');
        return { ...x, now: { text: doing + ', out of control range', ...(f && (f.final_arrives_at || f.arrives_at || f.completes_at) ? { until: time(f.final_arrives_at || f.arrives_at || f.completes_at) } : {}) } };
      }
      if (d.stowed_in_device_code) return { ...x, now: { text: 'On board' } };
      const fr = p.freight[c], tj = fr && p.transports.find(a => a.id === fr.job), rb_ = rep_(c), nextUp = [...(tj ? [{ text: fr.l ? 'Unload ' + amounts(fr.l) + (d.travel ? '' : ' at ' + tj.to) : 'Load at ' + tj.from }] : []), ...(rb_ ? [rb_] : [])];
      const trip = d.travel && ((move(d, s.devices) || {}).travel || d.travel); // with several legs the final destination counts
      if (trip) return { ...x, now: { text: 'Travelling to ' + (trip.final_destination || trip.destination), until: time(trip.final_arrives_at || trip.arrives_at) }, afterwards: nextUp };
      if (isTransporter(d) && (p.running || {}).code !== c) return { ...x, now: { text: word(d.status) + ' at ' + d.location + (p.pinned[c] ? ' (set by you)' : '') }, afterwards: nextUp };
      if ((p.running || {}).code === c) return { ...x, now: { text: 'Being repaired', ...(end ? { until: end, approx: true } : {}) }, afterwards: d.device_type === 'mining_drone' && p.prints.length ? [{ text: 'Back to mining' }] : [] };
      if (c === rep.hosted_device_code || d.device_type === 'autofactory' || all.some(q => q.code === c)) { const l = ongoing.find(q => q.code === c), y = all.find(q => q.code === c); return { ...x, now: l ? { text: 'Printing ' + M.typeName(l.type), until: l.until } : { text: y && y.waitingPrints.length ? 'Waiting for resources' : word(d.status) }, afterwards: [...there, ...prints].filter(q => q.code === c).slice(0, 1).map(q => ({ text: 'Print ' + M.typeName(q.type), start: q.from, approx: true })) }; }
      if (d.device_type === 'maintenance_drone' && s.bot && c !== s.bot.device_code) return { ...x, now: { text: word(d.status) } };
      if (d.device_type === 'maintenance_drone') return { ...x, now: { text: p.running ? 'Repairing ' + p.running.code : word(d.status), ...(end ? { until: end, approx: true } : {}) }, afterwards: p.repairs.slice(0, 3).map(r => ({ text: 'Repair ' + r, ...(start[r] ? { start: start[r], approx: true } : {}) })) };
      if (d.device_type === 'system_ward') return { ...x, now: { text: d.status === 'warding' ? 'Keeps other players from mining here' : word(d.status) } };
      if (d.device_type === 'system_hub' && hubs(p, s).includes(d)) { const l = upkeepStatus(p, s, d); return { ...x, now: { text: word(d.status) + ' at ' + d.location }, afterwards: [{ text: 'Upkeep stock for ' + l.enough + (l.enough === 1 ? ' service' : ' services') + (l.patrol ? '' : ', no patrol') }] }; }
      if (d.tracking_site) return { ...x, now: { text: 'Keeps ' + d.tracking_site.replace(/^.*-SITE-/, 'Site ') + ' open' } };
      const bg = p.salvage && p.salvage.codes.includes(c) ? p.salvage : null;
      if (d.mining && d.location !== s.here) return { ...x, now: { text: 'Mining ' + M.RES_NAME[d.mining.resource_type] + ' at ' + d.location }, afterwards: bg ? [{ text: 'Back to ' + bg.home }] : [] };
      if (bg) return { ...x, now: { text: word(d.status) }, afterwards: [{ text: 'Salvage at ' + bg.place }] };
      if (parts && parts.length) {
        const miningText = r => r ? 'Mining ' + M.RES_NAME[r] : 'Idle', [a, ...n] = parts, r = rep_(c);
        const dn = n.slice(0, 2).map(q => ({ text: miningText(q.r), start: q.from, approx: true })); if (r) dn.push(r);
        dn.sort((q, w) => (q.start ?? 9e15) - (w.start ?? 9e15)); return { ...x, now: { text: miningText(a.r) + (s.drones.find(q => q.code === c).pinned ? ' (set by you)' : a.r && p.clearing[c] ? ' at ' + shortName(p.clearing[c]) : ''), ...(a.until ? { until: a.until, approx: true } : {}) }, afterwards: dn };
      }
      const f = d.search || d.scan; return { ...x, now: { text: word(d.status), ...(f && f.completes_at ? { until: time(f.completes_at) } : {}) } };
    });
    const openGoals = count => { const l = s.running.map(x => x.type); return this.goals(s).slice(0, count).filter(t => { const i = l.indexOf(t); if (i >= 0) l.splice(i, 1); return i < 0; }); }; // only the goals themselves, the rest of the print list is shown next to it
    return { reserve: reserveView(p, s, now), defense: defense(p, s, this.sp.d.responses, now), terraforming: worlds(p, s, this.sp, now), requests: p.on ? requestList(p, s) : [], departures: Object.entries(p.departures || {}).map(([c, to]) => ({ name: name(c), to })), on: p.on, place: p.place, replicants: s.all.map(e => ({ code: e.code, name: e.rep.name, plan: e === s.E, prints: e === s.E || others(s).includes(e), place: e.rep.location || (e.rep.travel || {}).destination || null, driving: !!e.rep.travel, host: e.host ? { code: e.host.device_code, type: e.host.device_type } : null, devices: e.devices.length })), helps: Object.keys(p.helps || {}).filter(c => p.helpRequests[p.helps[c]] && s.all.some(e => e.code === c)).map(c => ({ name: name(c), title: p.helpRequests[p.helps[c]].title, place: p.helpRequests[p.helps[c]].place, text: helpStatus(p, s, c) })), departure: p.departure, scouting: p.scouting ? tourStatus(p, s) : null, ...(l => ({ foothold: l[0] || null, ventures: l }))(ventures(p).map(k => ({ star: k.star, text: nextFootholdStep(focus(p, k, s.devices), s, now).text, by: k.who ? unitOf(s, k).rep.name : null }))), footholdQueue: queueStatus(p, s), nextFoothold: p.nextFoothold ? seekStatus(p, s, this.sp) : null, shop: p.shop ? (({ text, until }) => ({ text, until: until || null, paid: !!p.shop.paid }))(nextShopStep(p, s, now)) : null, sim: p.sim ? (({ text, until, held }) => ({ text, until: until || null, held: !!held, running: !!p.sim.run }))(nextSimStep(p, s, now)) : null, jobs: p.jobs ? jobsView(p, s, now) : null, tour: p.tour ? tourView(p) : null, study: p.study ? { name: p.study.name, star: p.study.q.star, text: isTrip(p) ? tripStatus(p, s) : studyStatus(p, s), title: isTrip(p) ? 'Switch to another megastructure' : 'Research at ' + p.study.q.star, cancel: isTrip(p) ? 'cancel switch' : 'cancel research' } : null, hunt: p.hunt ? (({ text, until }) => ({ text, until: until || null, by: p.hunt.name, held: !!p.hunt.held }))(nextBillStep(p, s, now)) : null, world: p.world ? (({ text, until, body }) => ({ text, until: until || null, body, by: p.world.name, held: !!p.world.held }))(worldView(p, s, this.sp)) : null, quest: p.quest ? (({ text, until }) => ({ text, until: until || null, title: p.quest.title, held: !!p.quest.held }))(questView(p, s, this.sp)) : null, gift: p.gift ? (({ text, until }) => ({ text, until: until || null, what: things(p.gift.type, p.gift.n), title: p.gift.title || p.gift.site }))(nextGiftStep(p, s)) : null, sol: p.sol ? { text: nextSolStep(p, s, now).text, away: away(p), stay: !!p.sol.stay } : null, trail: onTrail(p) ? (({ text, until }) => ({ text, until: until || null, started: underway(p) }))(nextTrailStep(p, s)) : null, footholds: footholdList(p, s, now), chart: chartData(p, s, this.sp, now), delivery: p.delivery ? { star: p.delivery.star, text: nextDelivery(p, s).text } : null, diverts: pushes(p).map(k => ({ object: k.object, target: k.target, until: k.eta, text: nextDivert(p, s, now, k).text })), deliveries: orders(p).map(a => ({ star: a.star, beacon: !!a.beacon, what: a.what || null, help: !!a.help, text: nextDelivery(p, s, a).text })), assist: p.assist && p.helpRequests[p.assist] ? { title: p.helpRequests[p.assist].title, place: p.helpRequests[p.assist].place } : null, clone: p.clone ? waitsFor(p, s) + playsNext(p) : null, cloneInto: p.clone ? into(p) : null, observatories: searches(p).map(u => ({ code: u.hub, goal: u.goal, text: nextSearch(p, s, now, u).text, until: (u.look || {}).until || null })), hubMove: p.hubMove && !p.hubMove.finished ? { goal: p.hubMove.goal, text: nextStep(p, s, now).text } : null, auto: AUTO.map(([k, word, text]) => ({ text, on: !!p.auto[k], command: word + (p.auto[k] ? ' off' : ' on') })), awake: this.hasWork && !!this.keepAwake, salvage: p.salvage, transports: p.transports.map(a => ({ from: a.from, to: a.to, remote: !!a.remote, upkeep: !!a.upkeep, open: amounts(a.open), delivered: amounts(a.delivered) })), reason: p.reason, waiting: p.on && !dr.length ? 'The printer continues when your vessel is back at ' + p.place : p.on && p.place && !s.present && !rep.travel ? 'The plan waits. None of your replicants is in the system of ' + p.place + '.' : '',
      goals: this.goals(s).map((type, i) => ({ type, isPrinting: (ongoing.find(x => x.type === type) || {}).until || null, missing: amounts(Object.fromEntries(Object.entries(demand(openGoals(i + 1), s.costs, s.stock)).filter(([, n]) => n > 0).map(([r, n]) => [r, Math.ceil(n)]))) })), ongoingPrint, ongoing, prints: [...there, ...prints], devices, deposits: await deposits(this, s, p.prints.length ? demand(p.prints, s.costs, s.stock) : {}), recommendations: this.recommendations(s, { prints, ongoing, botOff, now }), log: p.log };
  }
  recommendations(s, { prints, ongoing, botOff, now }) {
    const p = this.p, fresh = [], add = (id, text, command = null, dueAt = null) => fresh.push({ id, text, command, dueAt });
    if (!p.on && (p.reason || !unassigned(p))) add('resume', 'Resume the plan. It is paused: ' + p.reason, 'resume');
    if (p.place && s.place && !s.printer.length && !p.departure && M.starOf(s.place) === M.starOf(p.place) && !Object.values(p.helpRequests).some(h => !h.settled && h.place === s.place)) add('back', 'Fly back to ' + p.place + '. The printer waits for your vessel there.', 'travel to ' + p.place);
    if (!(p.auto.divert && s.costs.propulsor)) for (const o of asteroids(this.sp.d.responses, now).filter(o => reachable(s, o.star) && !pushes(p).some(k => k.object === o.designation)).slice(0, 1)) add('asteroid-' + o.designation, 'An asteroid, ' + o.designation + ', is on its way to ' + o.impact_target + '. ' + (s.costs.propulsor ? 'Propulsors can divert it.' : 'Diverting it takes Propulsors. A vessel that scans ' + o.star + ' may unlock them.') + ' That brings a lasting mining bonus there.', 'divert ' + o.designation);
    const open = p.prints.length ? demand(p.prints, s.costs, s.stock) : {}, shortOf = M.RES.filter(r => open[r] > 0 && open[r] > s.rest[r] + (s.incoming[r] || 0)), searchers = s.devices.filter(d => d.device_type === 'survey_drone' && !d.stowed_in_device_code && !d.travel);
    // Only a free Survey Drone at the belt can search. If the free one is elsewhere, it has to come back first.
    const onSpot = searchers.some(d => d.location === s.here && d.status === 'idle' && !d.tracking_site), remote = !onSpot && searchers.find(d => d.status === 'idle' && !d.tracking_site && M.starOf(d.location) === M.starOf(s.here)), searchText = remote ? 'travel ' + remote.device_code + ' to ' + s.here : 'search', first = remote ? ' First bring Survey Drone ' + remote.device_code + ' back from ' + remote.location + '.' : onSpot ? '' : ' Your Survey Drones are busy, so this takes another one.', self = p.on && p.auto.explore, searchNow = onSpot || remote ? searchText : 'print survey drone', searchesItself = self && (onSpot || remote);
    const searching = s.devices.some(d => d.device_type === 'survey_drone' && d.location === s.here && /^search/.test(d.status)), missingThere = s.placeInfo ? ['structural', 'conductive', 'carbon'].filter(r => !(s.rest[r] > 0)) : [];
    if (!shortOf.length && missingThere.length && !searching && !searchesItself && (onSpot || remote || !p.prints.includes('survey_drone'))) add('site-empty', 'Search the belt for another site. The open sites have no ' + missingThere.map(r => M.RES_NAME[r]).join(', ').replace(/, ([^,]*)$/, ' or $1') + ' left.' + first, searchNow);
    if (shortOf.length && !searching && !searchesItself && (onSpot || remote || !p.prints.includes('survey_drone'))) add('site-' + shortOf.join('-'), 'Search the belt for another site. The open sites hold too little ' + shortOf.map(r => M.RES_NAME[r]).join(' and ') + ' for your print list.' + first, searchNow);
    for (const [id, text, b] of [...requestTips(p, s, away(p) || underway(p) || hunts(p, s.E.code), p.on ? handled : undefined), ...upkeepTips(p, s)]) add(id, text, b);
    const places = p.salvage ? [] : [...new Set(Object.values(p.finds).filter(f => !f.empty).map(f => f.place))].filter(o => M.starOf(o) === M.starOf(s.here));
    if (s.belt && s.drones.length > 1 && !(p.on && p.auto.salvaging)) for (const o of places) { const f = Object.values(p.finds).filter(x => x.place === o && !x.empty), m = sum(f); add('salvage-' + o, 'Salvage ' + o + ': ' + f.map(x => x.name).join(' and ') + ' hold ' + amounts(m) + '.', 'salvage ' + o + ' with ' + Math.min(3, s.drones.length - 1) + (s.drones.length > 2 ? ' drones' : ' drone')); }
    const planets = ((s.system || {}).planets || []).filter(x => x.scanned === false).sort((a, b) => !!b.in_habitable_zone - !!a.in_habitable_zone), goal = planets[0];
    const free = searchers.find(d => d.status === 'idle' && d.location === s.here), there = searchers.find(d => d.status === 'idle' && planets.some(x => x.designation === d.location));
    if (self) { /* explores on its own */ }
    else if (there) add('scan-' + there.location, 'Scan ' + there.location + ' with Survey Drone ' + there.device_code + '.', 'scan ' + there.device_code);
    else if (goal && free && searchers.some(d => d !== free && d.location === s.here)) add('explore-' + free.device_code, 'Send Survey Drone ' + free.device_code + ' to ' + goal.designation + (goal.in_habitable_zone ? ', the planet in the habitable zone' : '') + ', to look for salvage.', 'travel ' + free.device_code + ' to ' + goal.designation);
    else if (goal) { const n = [...ongoing, ...prints].find(d => d.type === 'survey_drone'); if (n && searchers.length) add('explore', 'Send the new Survey Drone to ' + goal.designation + (goal.in_habitable_zone ? ', the planet in the habitable zone' : '') + ', to look for salvage.', null, n.until); }
    for (const d of s.devices) if (d.device_type === 'mining_drone' && d.operational_capacity < 95 && !(p.on && p.auto.repairWorn) && botOff && !p.repairs.includes(d.device_code) && (p.running || {}).code !== d.device_code) add('repair-' + d.device_code, 'Repair Mining Drone ' + d.device_code + ', it is at ' + Math.round(d.operational_capacity) + '%.', 'repair ' + d.device_code, botOff > now ? botOff : null);
    const quiet = s.drones.filter(d => !d.r).map(d => d.code), z3 = this.forGoal(s), what = M.RES.filter(r => s.rest[r] > 0 && s.rest[r] < Infinity).sort((a, b) => Math.max(0, z3[b]) - Math.max(0, z3[a]) || (s.stock[a] || 0) - (s.stock[b] || 0))[0];
    if (quiet.length && what && s.belt && !(p.on && (p.auto.clearSites || z3[what] > 0))) add('idle', (quiet.length > 1 ? quiet.length + ' Mining Drones are' : 'Mining Drone ' + quiet[0] + ' is') + ' idle. The belt still has ' + M.RES_NAME[what] + '.', 'mine ' + what + ' with ' + quiet.join(' '));
    if (!p.prints.length) { // what is being printed is no longer a suggestion
      const z = this.goals(s).find(t => !ongoing.some(x => x.type === t)), can = s.printer.filter(d => choose(s.printer, [d], z ? s.duration[z] || 0 : 0, z)), dueAt = can.length && can.every(d => d.printJob) ? Math.min(...can.map(d => (ongoing.find(x => x.code === d.code) || {}).until || now)) : null;
      add('next-print', 'Choose the next print, the list is empty.' + (z ? ' Your goal is ' + M.typeName(z) + '.' : ''), z ? 'print ' + M.typeName(z) : null, dueAt);
    }
    const ward = s.devices.find(d => d.device_type === 'system_ward' && d.status !== 'warding' && !d.travel && !d.stowed_in_device_code && !s.devices.some(h => h.device_type === 'system_hub' && M.starOf(h.location) === M.starOf(d.location))); if (ward) add('ward', 'Activate System Ward ' + ward.device_code + ', other players can mine here right now.', 'activate ' + ward.device_code);
    const old = p.recs; p.recs = Object.fromEntries(fresh.map(e => [e.id, old[e.id] || now])); p.dismissed = p.dismissed.filter(id => p.recs[id]);
    if (Object.keys(old).join() !== Object.keys(p.recs).join()) this.sp.save();
    return fresh.filter(e => !p.dismissed.includes(e.id)).map(e => ({ ...e, t: p.recs[e.id] }));
  }
}
export const sum = finds => { const m = {}; for (const f of finds) for (const r in f.amounts) m[r] = (m[r] || 0) + f.amounts[r]; return m; };
// The base stays while the vessel is in the same system. Otherwise an order given on the way would move the whole operation.
// Where a new plan works: at the base as long as a printer there can be reached, also while the vessel is far away. Without one it moves along with the vessel.
export const base = (p, s) => p.place && (s.printer.length || underway(p) || hunts(p, p.replicant) || (s.place && M.starOf(p.place) === M.starOf(s.place))) ? p.place : s.place || p.place;
export const unassigned = p => !p.prints.length && !p.repairs.length && !p.transports.length && !p.salvage;
const word = s => String(s || '').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
