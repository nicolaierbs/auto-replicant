// Automations for devices without orders, each can be switched off: explore, clear sites, give up sites, repair, salvage, bring home.
// Devices the user has placed, or that keep a useful site open, are left alone.
import { chosen, leaving } from './foothold.js';
import { taken } from './delivery.js';
import * as M from './dashboard/model.js';
import { amount, amounts, free as freeAt, incoming, missing, isTransporter, canReach, interstellar, resupply, move, largeLoad, freightersFirst } from './transport.js';
import { hubs, upkeepStatus } from './upkeep.js';
import { running } from './hub-move.js';
import { frontIndex, choose } from './printer.js';

// Key in the plan, command word, description
export const AUTO = [
  ['explore', 'explore', 'Idle Survey Drones scan and search in every system that supplies your base, keep new sites open and scan planets again: daily where intelligent life may ask for help, the others every 3 days'],
  ['clearSites', 'finish sites', 'Idle Mining Drones mine what you have least of, and empty the smallest belt site when there is no room for a new one'],
  ['dropSites', 'drop sites', 'Survey Drones give up belt sites that hold nothing you lack, as long as something else is missing, and look for new ones. One site stays open for the Mining Drones there'],
  ['printSearchers', 'print searchers', 'When material is missing, your base belt has room for another site and no Survey Drone there is free, a new one is printed'],
  ['repairWorn', 'auto repair', 'whatever is at 90% or less at your base gets repaired, one at a time, and freighters, Surge Plates and vessels stay there until it is done. In other systems the Maintenance Drones on patrol do it'],
  ['salvaging', 'auto salvage', 'Spare Mining Drones empty new salvage sites'],
  ['awake', 'stay awake', 'Your Mac stays awake while materials for the print list are being searched for, mined or fetched'],
  ['fetch', 'auto transport', 'Salvaged material is brought to your base, except what a species has asked for'],
  ['supply', 'auto supply', 'What your print list and goals lack is fetched from your other star systems, by a Cargo Freighter, a Transport Hauler on a Surge Plate or a Cargo Vessel that has no drones to carry'],
  ['gather', 'consolidate', 'Everything else in your other star systems is brought to your base too, except what a species has asked for and the upkeep stock of your System Hubs. What your print list and goals lack comes first'],
  ['maintain', 'auto upkeep', 'Your System Hubs keep Structural and Carbon in stock and a Maintenance Drone on patrol in their system'],
  ['guard', 'auto maintenance', 'Every system with a foothold gets a Maintenance Drone on patrol, printed and delivered before any Mining Drones'],
  ['beacons', 'auto beacons', 'Every populated planet in reach of your FTL Relays gets an FTL Beacon that reports when its inhabitants ask for help'],
  ['miners', 'auto mining drones', 'Every system with a foothold always has at least one Mining Drone. One without gets a spare one from another system, or a new one'],
  ['recall', 'auto recall', 'A foothold without an open site for three hours keeps one Survey Drone, one Mining Drone and one Maintenance Drone. Its other drones come back to your base, in a Cargo Vessel if you have one, whenever nothing else is to be delivered'],
  ['divert', 'auto asteroids', 'Every asteroid on its way to a planet in reach of your FTL Relays gets diverted, before anything else: Propulsors go to the front of the print list, and a Cargo Vessel or Surge Plate takes them there'],
  ['reserve', 'auto reserve', 'Once you have ordered a reserve of Propulsors, those that asteroids use up are printed again after everything else on the list, as far as your stock pays for it. Those that come home count'],
  ['help', 'auto help', 'Everyone who asks for help gets it: the materials a request names are brought there, devices are printed and delivered too, and a free vessel hands everything over and comes back'],
  ['observatory', 'auto observatory', 'Whenever a Galactic Observatory has nothing to do, a Surge Plate takes it to the foothold with the emptiest sky, and it looks for new stars there. Each star can only be searched from once, so several go to different ones'],
  ['vessels', 'auto vessels', 'When a request, a foothold or a delivery has waited an hour for a free vessel, and your base has the materials twice over, another one is printed: a HEAVEN Vessel with a new replicant, and every third one a Cargo Vessel'],
  ['footholds', 'auto footholds', 'Your vessels set up one foothold after the other, two at once if a second one is free and the materials last, wherever your relays reach: first where there is a belt, then it scouts unexplored stars, then the systems without a belt. It waits while your vessels have other orders'],
  ['worlds', 'auto terraforming', 'While the station tour waits at a colony station for its next job, its replicant terraforms the world that station was built for, one per station, once your base has the materials for everything including the Atmospheric Regulator. Never where somebody lives or another player is at work']
];
const BELT = /-BELT-\d+$/, LOW = 10, MAX_SITES = 5; // the server allows no more open sites per belt
export const openSites = placeInfo => ((placeInfo && placeInfo.resource_sites) || []).filter(x => x.site_type !== 'salvage').length;
export const full = placeInfo => openSites(placeInfo) >= MAX_SITES;

// Planets and moons of this star without a scan. Moons are only known from the report of their planet.
export async function unknown(sp, system) {
  const out = []; for (const x of (system || {}).planets || []) {
    if (x.scanned === false) { out.push({ code: x.designation, au: x.orbital_distance_au || 0, habitable: !!x.in_habitable_zone }); continue; }
    if (x.moon_count > 0) for (const m of ((await sp.get('/locations/' + x.designation).catch(() => null)) || {}).moons || []) if (m.scanned === false) out.push({ code: m.designation, au: x.orbital_distance_au || 0, habitable: false, moon: true });
  }
  return out;
}
// Planets worth another look. According to the guide, species from “intelligent” up ask for help about once a day, and without an FTL Beacon only a new scan reveals it.
// p.scans remembers time and life stage per place. When a place was last scanned before that is unknown: inhabited ones are due at once, the others after the full interval.
const DAY = 86400000, INHABITED = /^(intelligent|spacefaring)$/, deadline = e => INHABITED.test(e.level) ? DAY : 3 * DAY;
export function learnScans(p, events) {
  const l = p.scans ||= {}; for (const e of events) if (e.event === 'scan.completed') { const r = (e.payload || {}).report || {}, x = r.planet || r.moon || {}, t = Date.parse(e.created_at); if (!x.designation || (r.moon && !r.planet && !INHABITED.test(x.life_stage))) continue; const v = l[x.designation]; if (!v || t > v.t || !v.level) l[x.designation] = { t: Math.max(t, (v || {}).t || 0), level: x.life_stage || 'none' }; }
}
export async function overdue(planner, system, now) {
  const l = planner.p.scans ||= {}, out = [], planets = (system || {}).planets || [];
  for (const x of planets) if (x.scanned !== false && !l[x.designation]) { const o = await planner.sp.get('/locations/' + x.designation).catch(() => null), level = ((o || {}).planet || {}).life_stage; if (o) l[x.designation] = { t: INHABITED.test(level) ? 0 : now, level: level || 'none' }; }
  for (const c in l) { const x = planets.find(q => q.scanned !== false && (c === q.designation || c.startsWith(q.designation + '-'))); if (x && now - l[c].t >= deadline(l[c])) out.push({ code: c, au: x.orbital_distance_au || 0, inhabited: INHABITED.test(l[c].level), t: l[c].t }); }
  return out.sort((a, b) => b.inhabited - a.inhabited || a.t - b.t);
}
export async function explore(planner, s, now, shortage, pressing = false, remote = false) {
  const p = planner.p, belt = remote ? s.here : 'the belt', star = M.starOf(s.here), where = d => d.travel ? d.travel.destination : d.location;
  const all = s.devices.filter(d => d.device_type === 'survey_drone' && !d.stowed_in_device_code && !d.attached_to_device_code && where(d) && M.starOf(where(d)) === star && !leaving(p, d.device_code));
  const free = all.filter(d => d.status === 'idle' && !d.travel && !d.tracking_site && (p.running || {}).code !== d.device_code && now - (planner.movedAt[d.device_code] || 0) > 30000); if (!free.length) return;
  const newlyAssigned = new Set(), act = async (d, x, text, reason) => { free.splice(free.indexOf(d), 1); if (x.destination !== s.here) newlyAssigned.add(d.device_code); planner.movedAt[d.device_code] = now; await planner.sp.act('POST', '/devices/' + d.device_code, x, reason); planner.note(d.device_code + text); };
  const assigned = new Set(all.filter(d => !free.includes(d)).map(where)), goals = (await unknown(planner.sp, s.system)).filter(z => !assigned.has(z.code));
  const au = d => ((s.system || {}).planets || []).concat({ designation: d.location, orbital_distance_au: s.belt ? s.belt.au : 0 }).find(x => d.location === x.designation || d.location.startsWith(x.designation + '-')).orbital_distance_au || 0;
  const scanPlaces = async fits => {
    for (const d of [...free].sort((a, b) => goals.some(z => z.code === b.location) - goals.some(z => z.code === a.location))) { // whoever is there already goes first, otherwise a second one flies in
      const z = goals.filter(fits).sort((a, b) => (b.code === d.location) - (a.code === d.location) || b.habitable - a.habitable || Math.abs(a.au - au(d)) - Math.abs(b.au - au(d)))[0]; if (!z) return;
      goals.splice(goals.indexOf(z), 1); await (z.code === d.location ? act(d, { command: 'scan' }, ' scans ' + z.code, 'Not scanned yet') : act(d, { command: 'travel', destination: z.code }, ' travels to ' + z.code + ' to scan it', 'Not scanned yet, and the drone was free'));
    }
  };
  // In another system planets come first: so far all salvage sites were found there, none at moons, and a scan is much shorter than a search
  if (remote) await scanPlaces(z => !z.moon);
  // Then another look at known planets, only one drone per system so that searching goes on. The time counts from the command, otherwise it would scan again until the report arrives.
  if (free.length && !all.some(d => !free.includes(d) && !d.tracking_site && where(d) !== s.here)) {
    const old = (await overdue(planner, s.system, now)).filter(z => !assigned.has(z.code)), present = free.find(d => old.some(z => z.code === d.location)), z = present ? old.find(q => q.code === present.location) : old[0], d = present || (z && [...free].sort((a, b) => Math.abs(z.au - au(a)) - Math.abs(z.au - au(b)))[0]);
    if (z) { const since = z.t ? 'Last scanned ' + Math.round((now - z.t) / 3600000) + ' h ago' : 'It has not been scanned for a while', reason = since + (z.inhabited ? ', and its inhabitants may ask for help again' : ', so something new may have turned up'); if (present) { p.scans[z.code].t = now; await act(d, { command: 'scan' }, ' scans ' + z.code + ' again', reason); } else await act(d, { command: 'travel', destination: z.code }, ' travels to ' + z.code + ' to scan it again', reason); }
  }
  // As many search at the belt as there are free sites, because searching takes much longer than mining and the user wants no drone idle. While places are still unknown and nothing important is missing, only one searches and the others scan first. Whoever stands at an unknown place scans it first. If it finds something, it keeps it open.
  const searchBelt = all.filter(d => /^search/.test(d.status) || (d.travel && d.travel.destination === s.here) || (!free.includes(d) && !newlyAssigned.has(d.device_code) && d.status === 'idle' && d.location === s.here && !d.tracking_site)).length, freeSlots = Math.min(pressing || !goals.length ? MAX_SITES : 1, MAX_SITES - openSites(s.placeInfo));
  for (let n = searchBelt; s.belt && n < freeSlots && (shortage.length || !goals.length); n++) {
    const reason = shortage.length ? 'The open belt sites are short of ' + shortage.map(r => M.RES_NAME[r]).join(', ') : 'Every planet and moon is scanned', d = free.find(x => x.location === s.here) || free.find(x => !goals.some(z => z.code === x.location)); if (!d) break;
    await (d.location === s.here ? act(d, { command: 'search' }, ' searches ' + belt + ' for a new site', reason) : act(d, { command: 'travel', destination: s.here }, ' returns to ' + belt + ' to search for a new site', reason));
  }
  await scanPlaces(() => true);
}

// Sites stay open, and each one ties up a Survey Drone. If material is missing, the base belt has room for another site and none is free there, a new one goes to the front of the print list.
export function printSearchers(planner, s, now, shortage) {
  const p = planner.p, T = 'survey_drone', costs = s.costs[T]; if (!shortage.length || !s.placeInfo || !costs || p.foothold || p.departure || p.scouting || p.prints.includes(T) || s.running.some(x => x.type === T)) return;
  const where = d => d.travel ? d.travel.destination : d.location, here = s.devices.filter(d => d.device_type === T && !d.stowed_in_device_code && M.starOf(where(d)) === M.starOf(s.here)), searchBelt = here.filter(d => !d.tracking_site && /^search/.test(d.status)); if (here.some(d => !d.tracking_site && !searchBelt.includes(d)) || openSites(s.placeInfo) + searchBelt.length >= MAX_SITES) return;
  if (!choose(s.printer, s.printer.filter(d => !d.waitingPrints.length), s.duration[T] || 0) || M.RES.some(r => (costs[r] || 0) > (s.stock[r] || 0))) return; // only if its turn comes right away, otherwise it would hold back material others need
  p.prints.splice(frontIndex(p, s.printer, s.duration[T] || 0, now), 0, T); planner.decision('Survey Drone added to the print list', 'The open belt sites are short of ' + shortage.map(r => M.RES_NAME[r]).join(', ') + ', there is room for another site, and all ' + here.length + ' Survey Drones here are busy', 'print searchers');
}

// Sites by what is left, the smallest first
export const leftovers = (placeInfo, totals) => ((placeInfo && placeInfo.resource_sites) || []).filter(x => x.site_type !== 'salvage').map(x => ({ code: x.designation, rest: Object.fromEntries(M.RES.map(r => [r, ((x.resources_remaining_pct || {})[r] || 0) / 100 * ((totals[x.designation] || {})[r] ?? 100)])) }))
  .map(x => ({ ...x, sum: M.RES.reduce((a, r) => a + x.rest[r], 0) })).filter(x => x.sum > 0).sort((a, b) => a.sum - b.sum);
// Keeps free drones busy: first with whatever is lowest in stock, and there with the smallest site. If the belt has no room for a new site (tight), the smallest one is emptied completely first.
export async function clearSites(planner, s, now, drones, locked, tight = false) {
  const p = planner.p, places = leftovers(s.placeInfo, p.totals), present = {}, z = (o, r) => present[o + r] || 0;
  const open = drones.filter(d => { const o = d.r && places.find(x => x.code === p.clearing[d.code]); if (o && o.rest[d.r] > 0) { present[o.code + d.r] = z(o.code, d.r) + 1; return false; } return !locked(d.code); });
  const st = r => s.stock[r] || 0, pairs = places.flatMap((o, i) => M.RES.map(r => ({ o, r, i }))).sort((a, b) => (tight ? a.i - b.i : 0) || st(a.r) - st(b.r) || a.i - b.i);
  for (const d of open) {
    const x = pairs.find(({ o, r }) => o.rest[r] > 0 && z(o.code, r) < Math.ceil(o.rest[r] / s.yields[r])); if (!x) return; const { o, r } = x;
    present[o.code + r] = z(o.code, r) + 1; if (r === d.r && !p.clearing[d.code]) continue; planner.movedAt[d.code] = now; p.clearing[d.code] = o.code; delete p.pinned[d.code];
    await planner.startMining(d.code, d.r, r, o.code, 'The drone was free, and ' + (tight ? shortName(o.code) + ' has the least left: ' + Math.ceil(o.sum) + ' units' : 'of the open resources you have the least ' + M.RES_NAME[r] + ' in stock: ' + Math.floor(st(r)))); planner.note(d.code + ' now mines ' + M.RES_NAME[r] + ' at ' + shortName(o.code));
  }
}
// Only drones that mine for no print go salvaging, three at most
export function salvage(planner, s, leftover) {
  const p = planner.p; if (p.salvage) return; const f = Object.values(p.finds).find(x => !x.empty && M.starOf(x.place) === M.starOf(s.here)); if (!f) return;
  const capacity = c => s.devices.find(d => d.device_code === c).operational_capacity, w = leftover.filter(d => !d.pinned && !chosen(p, d.code) && (!d.r || p.clearing[d.code]) && !p.repairs.includes(d.code) && d.code !== (p.running || {}).code).sort((a, b) => capacity(b.code) - capacity(a.code)).slice(0, 3).map(d => d.code); if (!w.length) return;
  for (const c of w) { delete p.clearing[c]; delete p.pinned[c]; } p.salvage = { place: f.place, codes: w, home: s.here, since: planner.sp.now(), back: false }; planner.decision(w.join(', ') + ' will salvage ' + f.place, 'New salvage site ' + f.name + ', and these drones were not needed for prints', 'auto salvage');
}
// Brings salvaged goods and rewards to the base. What an open request still needs stays where it is, and so does everything the user has taken somewhere.
export function bringHome(planner, s) {
  const p = planner.p, inv = s.L.inv, w = s.devices.filter(d => isTransporter(d) && !p.pinned[d.device_code] && canReach(d, s.devices, s.here)), near = w.filter(d => !interstellar(d, s.devices)); if (p.transports.some(a => !a.remote && !a.help) || !w.length) return;
  const openRequests = Object.values(p.helpRequests), open = openRequests.filter(h => !h.settled), hold = {};
  for (const h of open) { const present = incoming(p, h.place), f = missing(h, inv); for (const r in f) hold[r] = (hold[r] || 0) + Math.max(0, f[r] - (present[r] || 0)); }
  const places = [...new Set([...Object.values(p.finds).map(f => f.place).filter(o => !p.dropped.includes(o)), ...(p.auto.gather ? Object.keys(inv).filter(o => !p.dropped.includes(o) && ![...s.devices, ...s.remote].some(d => d.device_type === 'system_hub' && d.location === o)) : []), ...openRequests.filter(h => h.settled).map(h => h.place)])].filter(o => o !== s.here && M.starOf(o) === M.starOf(s.here) && !open.some(h => h.place === o) && !(p.salvage && p.salvage.place === o));
  for (const o of places) {
    const l = freeAt(p, inv, o), wanted = {}; for (const r of M.RES) { const stays = Math.min(l[r], hold[r] || 0); hold[r] = (hold[r] || 0) - stays; if (l[r] > stays) wanted[r] = l[r] - stays; }
    if (amount(wanted) >= LOW) { p.transports.push({ id: ++p.lastTransportId, from: o, to: s.here, open: wanted, delivered: {}, codes: near.length && near.length < w.length ? near.map(d => d.device_code) : null }); planner.decision('Material from ' + o + ' will be brought to ' + s.here, 'No open request needs it there', 'auto transport'); return; }
  }
}
// Fetches from other star systems what prints and goals are missing. One order per transporter and flight, then it is decided anew. What the user has taken somewhere, or a request there needs, stays.
export function supply(planner, s) {
  const hubPlaces = [...s.devices, ...s.remote].filter(d => d.device_type === 'system_hub').map(d => d.location); // the hub needs what lies there
  const p = planner.p; if (!p.auto.supply) { for (const a of p.transports) if (a.remote) a.open = {}; return; } // what is loaded still gets delivered
  const network = new Set(s.devices.filter(d => /^(ftl_relay|system_hub)$/.test(d.device_type) && !d.travel && running(d)).map(d => M.starOf(d.location))); // elsewhere, such as at Sol, nobody could steer a transporter
  const places = Object.keys(s.L.inv).filter(o => M.starOf(o) !== M.starOf(s.here) && network.has(M.starOf(o)) && !hubPlaces.includes(o) && !p.dropped.includes(o) && !Object.values(p.helpRequests).some(h => !h.settled && h.place === o)); if (!places.length) return;
  for (const d of freightersFirst(s.devices)) {
    const c = d.device_code; if (!isTransporter(d) || !interstellar(d, s.devices) || d.travel || d.status !== 'idle' || d.cargo_used > 0 || p.pinned[c] || p.freight[c] || largeLoad(p, move(d, s.devices).device_code) || taken(p, s.devices, move(d, s.devices).device_code)) continue;
    if (p.transports.some(a => a.remote ? a.codes.includes(c) : amount(a.open) && (!a.codes || a.codes.includes(c)))) continue; // orders by the user come first
    const first = planner.levels(s)[0] || {}, present = incoming(p, s.here), lacking = (l, m) => Object.fromEntries(M.RES.map(r => [r, Math.min(l[r] || 0, Math.max(0, Math.ceil(m[r] || 0) - (present[r] || 0)))])), all = planner.levels(s).at(-1) || {}, urgent = l => amount(lacking(l, first)), needed = l => amount(lacking(l, all));
    const x = places.map(o => ({ o, l: resupply(planner, s, o, d.cargo_capacity) })).filter(q => amount(q.l)).sort((a, b) => urgent(b.l) - urgent(a.l) || needed(b.l) - needed(a.l) || amount(b.l) - amount(a.l) || (b.o === d.location) - (a.o === d.location))[0]; if (!x) continue;
    p.transports.push({ id: ++p.lastTransportId, from: x.o, to: s.here, open: x.l, delivered: {}, codes: [c], remote: true, ...(needed(x.l) ? {} : { gather: true }) });
    planner.decision(c + ' fetches material from ' + x.o, needed(x.l) ? 'The print list or your goals lack ' + amounts(lacking(x.l, all)) + ', and it is there' : 'All materials are gathered at your base, and ' + amounts(x.l) + ' are there', needed(x.l) ? 'auto supply' : 'consolidate');
  }
}
// Free Survey Drones in another star system explore it and keep searching at its belt. What they find they keep open.
export async function remoteSearch(planner, s, now, shortage) {
  const home = M.starOf(s.here), read = path => planner.sp.get(path).catch(() => null);
  const stars = new Set(s.devices.filter(d => d.device_type === 'survey_drone' && d.status === 'idle' && !d.travel && !d.tracking_site && !d.stowed_in_device_code && !d.attached_to_device_code).map(d => M.starOf(d.location)).filter(x => x && x !== home));
  for (const star of stars) {
    const system = await read('/locations/' + star), st = M.stations(system), places = s.devices.map(d => d.location || '').filter(o => BELT.test(o) && M.starOf(o) === star), count = o => places.filter(x => x === o).length;
    const here = [...new Set(places)].sort((a, b) => count(b) - count(a))[0] || (st.find(x => x.belt) || {}).code; // the belt where work is going on already
    await explore(planner, { ...s, here: here || star, system, belt: here ? st.find(x => x.code === here) || { au: 0 } : null, placeInfo: here ? await read('/locations/' + here) : null }, now, shortage, true, true);
  }
}
// What the print list and goals are missing with no prospect anywhere: not on its way, not stored in another system, in no open site
const rest = (x, r, totals) => ((x.resources_remaining_pct || {})[r] || 0) / 100 * ((totals[x.designation] || {})[r] ?? 100);
export async function findGaps(planner, s) {
  const p = planner.p, n = planner.forGoal(s), present = { ...s.incoming }, addAll = m => { for (const r of M.RES) present[r] = (present[r] || 0) + (m[r] || 0); }; if (!M.RES.some(r => n[r] > 0)) return [];
  const places = new Set([s.placeInfo ? s.here : null, ...s.devices.filter(d => d.mining || d.tracking_site).map(d => d.location), ...Object.values(p.finds).filter(f => !f.empty).map(f => f.place)].filter(Boolean));
  for (const o of places) for (const x of ((o === s.here && s.placeInfo) || await planner.sp.get('/locations/' + o)).resource_sites || []) addAll(Object.fromEntries(M.RES.map(r => [r, rest(x, r, p.totals)])));
  if (planner.fetches(s)) for (const o of Object.keys(s.L.inv)) if (M.starOf(o) !== M.starOf(s.here) && !p.dropped.includes(o)) addAll(freeAt(p, s.L.inv, o));
  return M.RES.filter(r => n[r] > (present[r] || 0));
}
// If a Survey Drone keeps a site open that holds nothing needed any more while other things are missing, it gives it up and is free to search. At most one per step, then it is calculated again.
export async function dropSites(planner, s, now, shortage) {
  if (!shortage.length) return; const p = planner.p, inv = s.L.inv, n = planner.forGoal(s), will = new Set(M.RES.filter(r => n[r] > 0));
  for (const h of Object.values(p.helpRequests)) if (!h.settled) for (const [r, m] of Object.entries(missing(h, inv))) if (m > 0) will.add(r);
  for (const h of hubs(p, s)) { const per = upkeepStatus(p, s, h).per; for (const r in per) if (Object.values(inv).reduce((a, l) => a + (l[r] || 0), 0) < 4 * per[r]) will.add(r); }
  for (const d of s.devices) {
    const c = d.device_code, atHome = d.location === s.here; if (d.device_type !== 'survey_drone' || !d.tracking_site || d.kept || d.travel || !BELT.test(d.location || '') || (p.running || {}).code === c || p.repairs.includes(c) || now - (planner.movedAt[c] || 0) < 30000) continue;
    if (atHome ? !s.present || !s.placeInfo : M.starOf(d.location) === M.starOf(s.here) || !p.auto.supply) continue; // only where searching continues afterwards
    const placeInfo = atHome ? s.placeInfo : await planner.sp.get('/locations/' + d.location), x = ((placeInfo || {}).resource_sites || []).find(q => q.designation === d.tracking_site); if (!x || !x.resources_remaining_pct) continue; // give up nothing without information
    const inside = M.RES.filter(r => rest(x, r, p.totals) >= 1); if (inside.some(r => will.has(r))) continue;
    // Mining Drones should not stand idle: the last site that still yields something stays open as long as some are at the belt
    if (inside.length && s.devices.some(q => q.device_type === 'mining_drone' && q.location === d.location && !q.travel && !q.stowed_in_device_code) && !placeInfo.resource_sites.some(q => q !== x && !q.depleted && M.RES.some(r => rest(q, r, p.totals) >= 1))) continue;
    const searchBelt = s.devices.filter(q => q.device_type === 'survey_drone' && ((q.travel || {}).destination || q.location) === d.location && !q.tracking_site && (q.travel || /^search/.test(q.status))).length; if (openSites(placeInfo) - 1 + searchBelt >= MAX_SITES) continue; // no room for a new one
    await planner.sp.act('POST', '/devices/' + c, { command: 'deactivate' }, (inside.length ? 'It only holds ' + inside.map(r => M.RES_NAME[r]).join(', ') : 'It is empty') + ', and no known source covers the missing ' + shortage.map(r => M.RES_NAME[r]).join(', '));
    planner.note(c + ' gives up ' + shortName(d.tracking_site) + ' at ' + d.location + ', which only had ' + (inside.map(r => M.RES_NAME[r]).join(', ') || 'nothing') + ' left'); return;
  }
}
// Salvage sites of a system that still yield something, with what the server says is left
async function openFinds(planner, star) {
  const l = []; for (const [key, f] of Object.entries(planner.p.finds)) {
    if (f.empty || M.starOf(f.place) !== star) continue; const x = (((await planner.sp.get('/locations/' + f.place)) || {}).resource_sites || []).find(q => q.designation === key), pct = x && x.resources_remaining_pct;
    const present = M.RES.filter(r => (f.amounts[r] || 0) * (pct ? pct[r] || 0 : 100) / 100 >= 1), sum = present.reduce((a, r) => a + f.amounts[r] * (pct ? pct[r] : 100) / 100, 0); if (sum) l.push({ f, present, sum }); else if (pct) f.empty = true;
  }
  return l;
}
// An AMI Mining Controller leaves its drones standing when nothing at their place fits its directive any more. If something else is open in the same system, it releases them and the plan puts them to work.
const REST_MS = 2 * 60000;
export async function release(planner, s, now) {
  const p = planner.p, since = planner.quiet ??= {}, idleList = {};
  for (const d of s.devices) {
    const c = d.device_code, ami = d.controller_device_code; if (d.device_type !== 'mining_drone') continue;
    if (!ami || d.status !== 'idle' || d.mining || d.travel || d.stowed_in_device_code || !d.location || !s.devices.some(x => x.device_code === ami)) { delete since[c]; continue; }
    since[c] ??= now; if (now - since[c] < REST_MS) continue; // between two orders each one stands still briefly
    const here = (((await planner.sp.get('/locations/' + d.location)) || {}).resource_sites || []).some(x => !x.depleted && M.RES.some(r => rest(x, r, p.totals) >= 1));
    if (here || (p.auto.salvaging && (await openFinds(planner, M.starOf(d.location))).length)) (idleList[ami] ??= []).push(c);
  }
  for (const ami in idleList) {
    await planner.sp.act('POST', '/devices/' + ami, { command: 'release', targets: idleList[ami] }, 'These Mining Drones were idle while other sites in their system are still open'); for (const c of idleList[ami]) { delete since[c]; delete p.pinned[c]; }
    planner.sp.expire(['devices']); planner.note('AMI Mining Controller ' + ami + ' hands over ' + idleList[ami].join(', ') + ', the plan uses them to finish open sites');
  }
}
// Free Mining Drones in another star system, after a repair for example, keep mining there: first what is needed, and of that whatever is lowest at the base. If only a new salvage site holds it, up to three fly there. If their place is empty, they fly to the belt being worked there. What an AMI Mining Controller steers is left to it.
export async function remoteMining(planner, s, now) {
  const p = planner.p, z = planner.forGoal(s), st = r => s.stock[r] || 0, dispatched = {};
  for (const d of s.devices) {
    const c = d.device_code, star = M.starOf(d.location); const useless = d.mining && !d.kept && !(z[d.mining.resource_type] > 0) && p.pinned[c] !== d.mining.resource_type; if (d.device_type !== 'mining_drone' || !(useless || (d.status === 'idle' && !d.mining)) || d.travel || !star || star === M.starOf(s.here) || d.stowed_in_device_code || d.attached_to_device_code || d.controller_device_code || now - (planner.movedAt[c] || 0) < 70000) continue;
    const stays = d.delivery || chosen(p, c); // someone comes to pick it up
    if ((p.salvage && p.salvage.codes.includes(c)) || s.devices.some(x => x.repair && x.repair.target_device_code === c && !(x.repair.progress_percent >= 100))) continue;
    const places = ((await planner.sp.get('/locations/' + d.location)) || {}).resource_sites || [];
    const w = places.flatMap(x => M.RES.map(r => ({ x, r }))).filter(q => rest(q.x, q.r, p.totals) >= 1).sort((a, b) => (z[b.r] > 0) - (z[a.r] > 0) || st(a.r) - st(b.r) || rest(b.x, b.r, p.totals) - rest(a.x, a.r, p.totals))[0];
    if (!w && !d.mining) for (const f of Object.values(p.finds)) if (f.place === d.location) f.empty = true;
    const there = o => s.devices.filter(x => x.device_type === 'mining_drone' && ((x.travel || {}).destination || x.location) === o).length + (dispatched[o] || 0), finds = p.auto.salvaging && !stays && !(w && z[w.r] > 0) ? (await openFinds(planner, star)).filter(x => x.f.place !== d.location) : [];
    const lacked = x => x.present.filter(r => z[r] > 0), v = finds.find(x => lacked(x).length && there(x.f.place) < 3), f = v && v.f; // what is left there counts, not what it once held
    // If their own place has nothing left, they empty what else is open in the system, even if nobody needs it right now: wherever most is left per drone
    const q = !f && !w && !d.mining && finds.filter(x => x.sum / (there(x.f.place) + 1) >= 20).sort((a, b) => b.sum / (there(b.f.place) + 1) - a.sum / (there(a.f.place) + 1))[0];
    if (q) { dispatched[q.f.place] = (dispatched[q.f.place] || 0) + 1; planner.movedAt[c] = now; delete p.pinned[c]; await planner.sp.act('POST', '/devices/' + c, { command: 'travel', destination: q.f.place }, 'Nothing is open at ' + d.location + ', and ' + q.f.name + ' at ' + q.f.place + ' still holds ' + q.present.map(r => M.RES_NAME[r]).join(', ')); planner.note(c + ' travels to ' + q.f.place + ' to finish ' + q.f.name); continue; }
    if (f) { dispatched[f.place] = (dispatched[f.place] || 0) + 1; planner.movedAt[c] = now; delete p.pinned[c]; if (useless) await planner.sp.act('POST', '/devices/' + c, { command: 'deactivate' }, 'You have enough ' + M.RES_NAME[d.mining.resource_type]); await planner.sp.act('POST', '/devices/' + c, { command: 'travel', destination: f.place }, 'New salvage site ' + f.name + ' holds ' + lacked(v).map(r => M.RES_NAME[r]).join(', ') + ', which you lack'); planner.note(c + ' travels to ' + f.place + ' to salvage ' + f.name); continue; }
    if (useless) continue; // keeps mining until there is something better
    const belt = !w && s.devices.map(x => x.location || '').find(o => /-BELT-\d+$/.test(o) && M.starOf(o) === star && o !== d.location); if (!w && (!belt || d.delivery)) continue;
    planner.movedAt[c] = now; delete p.pinned[c];
    if (w) { await planner.startMining(c, false, w.r, places.length > 1 ? w.x.designation : undefined, 'The drone was free at ' + d.location + ', and you have ' + Math.floor(st(w.r)) + ' ' + M.RES_NAME[w.r] + ' at your base'); planner.note(c + ' now mines ' + M.RES_NAME[w.r] + ' at ' + d.location); }
    else { await planner.sp.act('POST', '/devices/' + c, { command: 'travel', destination: belt }, 'Nothing is left to mine at ' + d.location); planner.note(c + ' travels to ' + belt + ', nothing is left at ' + d.location); }
  }
}
export const shortName = o => o.replace(/^.*-SITE-/, 'Site ');
