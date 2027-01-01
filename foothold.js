// Order “foothold”: a vessel takes an FTL Relay, Survey Drones, a Maintenance Drone and Mining Drones to another star system, switches the relay on at an L4 or L5 point, sets the drones down at the belt and flies back.
// It prints what is missing first. Otherwise it takes drones with nothing to do, from other systems on the way too. Every step follows what the server reports, so the order survives restarts and lost replies.
import * as M from './dashboard/model.js';
import { running } from './hub-move.js';
import { orders, owed, everyDevice, footholdWaits, forFoothold } from './delivery.js';
import { view, vessel, upper, unitOf, ventures, dropVenture } from './pilots.js';
import { vesselWaits } from './wear.js';

export const KIT = { ftl_relay: 1, survey_drone: 3, maintenance_drone: 1, mining_drone: 4 }, RANGE = 7.5; // light years between two FTL Relays
const TYPES = Object.keys(KIT), PATIENCE = 5 * 60000, code = d => d.device_code, name = d => M.typeName(d.device_type) + ' ' + code(d);
export const piece = (t, n) => n + ' ' + (n === 1 ? M.typeName(t) : M.typeName(t).replace(/y$/, 'ie').replace(/x$/, 'xe') + 's');
const onBoard = (s, t) => s.devices.filter(d => d.device_type === t && d.stowed_in_device_code === s.E.rep.hosted_device_code);
const missing = (k, s, t) => Math.max(0, (k.kit[t] || 0) - onBoard(s, t).length);

// The plan as one of several footholds sees it: only this order counts, and what belongs to the others is out of bounds. k null: for an order that is about to be given.
export function focus(p, k, devices) {
  const whole = p.whole || p, others = ventures(whole).filter(x => x !== k); if (!others.length && whole.foothold === k) return p; const bare = { ...whole, whole, foothold: null, footholds: others };
  return { ...whole, whole, foothold: k, footholds: [], foreign: new Set([...others.flatMap(x => x.fetch || []), ...TYPES.flatMap(t => forFoothold(bare, devices, t)).map(code)]) };
}
// What nobody needs may come along: nothing the user has placed, an AMI steers, keeps a site open or is being repaired
export function free(p, d, who) {
  const c = code(d), k = p.foothold || {}; if (!KIT[d.device_type] || (d.replicant_code && d.replicant_code !== who && !d.shared) || !d.location || d.travel || d.delivery || d.stowed_in_device_code || d.attached_to_device_code || d.controller_device_code || d.tracking_site || p.pinned[c] || p.repairs.includes(c) || (p.running || {}).code === c || (p.salvage && p.salvage.codes.includes(c)) || ((k.refused || {})[c] || 0) >= 3) return false;
  if ((p.foreign && p.foreign.has(c)) || (d.reserved && d.reserved !== k.star)) return false; // belongs to another foothold
  if (d.stays) return false; // part of the minimum its system keeps
  if (d.device_type === 'maintenance_drone' && !(k.since && Date.parse(d.created_at) >= k.since)) return false; // the others look after their own system, or the base
  return isIdle(d) || (d.device_type === 'mining_drone' && !!d.mining);
}
// The server reports an FTL Relay that is not running as “inactive”. If it stands at an L point, someone switched it off on purpose.
const isIdle = d => d.status === 'idle' || d.status === 'reserved' || (d.device_type === 'ftl_relay' && d.status === 'inactive' && !/-L\d$/.test(d.location || ''));
// What was picked stays picked, even while it is flying: the vessel waits for it instead of taking busy ones from elsewhere
export const chosen = (p, c) => ventures(p).some(k => (k.fetch || []).includes(c));
const incoming = (p, d, who) => !!d.travel && chosen(p, code(d)) && free(p, { ...d, travel: null, status: 'idle', location: d.travel.final_destination || d.travel.destination }, who);
// With the order they are picked where most of a kind are, so that no belt ends up empty (fetch). Free ones before busy ones.
export function pickDrones(p, s, t, n) {
  const count = {}; for (const d of s.devices) if (d.device_type === t && d.location) count[d.location] = (count[d.location] || 0) + 1;
  return s.devices.filter(d => d.device_type === t && free(p, d, s.E.code)).sort((a, b) => count[b.location] - count[a.location] || isIdle(b) - isIdle(a)).slice(0, Math.max(0, n));
}
// The minimum every system keeps (p.minimum, the user's wish): these many of a kind are never taken to another system. Whoever is busy or was there first stays, so that free and new ones can go. What is printed for a foothold or belongs to a delivery does not count.
export const MINIMUM = { survey_drone: 2, mining_drone: 2, maintenance_drone: 1 };
// Where no site has been open for three hours, a small crew is enough (p.crew, the user's wish since 2026-12-28): the others are free for footholds and deliveries and come back to the base (recall.js). A search takes little more than an hour, so a belt that still yields something never counts.
export const CREW = { survey_drone: 1, mining_drone: 1, maintenance_drone: 1 }, QUIET = 3 * 3600000;
export const isQuiet = (p, star, now) => !!(p.auto || {}).recall && !(p.noRecall || []).includes(star) && (p.quiet || {})[star] != null && (now - p.quiet[star] >= QUIET || (p.quietNow || []).includes(star));
export const leaving = (p, c) => Object.values(p.recall || {}).some(x => c in x.codes); // comes back to the base with the next flight
export function minimumAt(p, star, now) { const min = p.minimum || {}, crew = { ...CREW, ...p.crew }; return isQuiet(p, star, now) ? Object.fromEntries(Object.keys(crew).map(t => [t, Math.min(min[t] ?? Infinity, crew[t])])) : min; }
export function staying(p, devices, now = 0) {
  const out = new Set(), groups = {}, printed = new Set(Object.keys(MINIMUM).flatMap(t => forFoothold(p, devices, t)).map(code));
  for (const d of devices) { const place = d.travel ? d.travel.final_destination || d.travel.destination : d.location; if (d.device_type in MINIMUM && place && !d.delivery && !printed.has(code(d)) && !d.stowed_in_device_code && !d.attached_to_device_code) ((groups[M.starOf(place)] ||= {})[d.device_type] ||= []).push(d); }
  const last = d => (chosen(p, code(d)) || leaving(p, code(d)) ? 2 : 0) + (d.device_type !== 'maintenance_drone' && isIdle(d) ? 1 : 0);
  for (const [star, types] of Object.entries(groups)) { const min = minimumAt(p, star, now); for (const t in types) for (const d of types[t].sort((a, b) => last(a) - last(b) || String(a.created_at || '').localeCompare(String(b.created_at || ''))).slice(0, min[t] || 0)) out.add(code(d)); }
  return out;
}
export const minimumText = p => Object.keys(MINIMUM).filter(t => (p.minimum || {})[t] > 0).map(t => piece(t, p.minimum[t])).join(', ').replace(/, (?!.*, )/, ' and ');
// What gets no other order meanwhile: here, what is loaded in a moment, and in other systems the picked Survey Drones, because a search once started would hold them for over an hour. Picked Mining Drones keep mining until the vessel comes.
// If the picked ones are not enough, what stands free here is added, such as new prints, and busy ones last.
export function earmark(p, E, devices) {
  const k = p.foothold, place = E.rep.location, out = new Set(); if (!k || !place || M.starOf(place) === k.star) return out;
  for (const t of TYPES) {
    const w = devices.filter(d => d.device_type === t && free(p, d, E.code)), n = (k.kit[t] || 0) - devices.filter(d => d.device_type === t && d.stowed_in_device_code === E.rep.hosted_device_code).length; if (n <= 0) continue;
    const flying = devices.filter(d => d.device_type === t && incoming(p, d, E.code)).length, pinned = w.filter(d => (k.fetch || []).includes(code(d))).slice(0, n), rest = w.filter(d => !pinned.includes(d)), here = rest.filter(d => d.location === place), idleOnes = here.filter(isIdle).slice(0, Math.max(0, n - pinned.length - flying)), elsewhere = rest.filter(d => isIdle(d) && open(k, d, place)).length;
    for (const d of pinned) if (d.location === place || (t === 'survey_drone' && isIdle(d))) out.add(code(d)); for (const d of [...idleOnes, ...here.filter(d => !isIdle(d)).slice(0, Math.max(0, n - pinned.length - flying - idleOnes.length - elsewhere - footholdWaits(p, devices, t)))]) out.add(code(d));
  }
  return out;
}
// For all footholds, the one ordered first chooses first: device code and the star it goes to
export function earmarks(p, s, devices) { const out = new Map(); for (const k of ventures(p)) for (const c of earmark(focus(p, k, devices), unitOf(s, k), devices.filter(d => !out.has(code(d))))) out.set(c, k.star); return out; }
const open = (k, d, place) => d.location !== place && (!k.visited.includes(d.location) || d.device_type === 'ftl_relay' || (k.fetch || []).includes(code(d))) && M.starOf(d.location) !== k.star; // a stop that is still worth it
// Prints the order is still waiting for. What was picked counts, otherwise prints the user ordered for something else would hold it up too. Only for these does the vessel's printer keep running.
const present = (p, s, t) => s.devices.filter(d => d.device_type === t && (d.reserved === p.foothold.star || (chosen(p, code(d)) && (free(p, d, s.E.code) || incoming(p, d, s.E.code))))).length;
// What runs or is on the print list belongs to all footholds. waitsBefore: what the ones ordered earlier still get of it, waitsBeside: what all others get.
const waitsFor = (p, devices, t, l) => l.reduce((n, k) => n + footholdWaits({ ...(p.whole || p), whole: p.whole || p, foothold: k, footholds: [] }, devices, t), 0);
const waitsBeside = (p, devices, t) => waitsFor(p, devices, t, ventures(p.whole || p).filter(k => k !== p.foothold)), waitsBefore = (p, devices, t) => { const l = ventures(p.whole || p); return waitsFor(p, devices, t, l.slice(0, Math.max(0, l.indexOf(p.foothold)))); };
const stillRunning = (p, s, t) => Math.max(0, s.running.filter(x => x.type === t).length - waitsBefore(p, s.devices, t));
const expected = (p, s, t) => p.prints.filter(x => x === t).length + s.running.filter(x => x.type === t).length - owed(p, everyDevice(s), t) - waitsBeside(p, s.devices, t); // what is printed for a delivery does not count
export const isPrinting = (p, s) => TYPES.filter(t => missing(p.foothold, s, t) > present(p, s, t) && expected(p, s, t) > 0);
// FTL Beacons on the print list that have their material. They take under two minutes, so the vessel prints them before it leaves: the Autofactory can be busy for hours.
export function beaconsNow(p, s) {
  const rest = { ...s.stock }; let n = 0; for (const t of p.prints) { const k = (s.costs || {})[t] || {}, enough = M.RES.every(r => (k[r] || 0) <= (rest[r] || 0)); for (const r of M.RES) rest[r] = (rest[r] || 0) - (k[r] || 0); if (t === 'ftl_beacon' && enough) n++; } return n;
}
// What the vessel's printer may still start for it, each kind as often as it is missing, and Maintenance Drones for other systems too, because each system should have one. Everything else waits until it is back.
export const stillToPrint = (p, s) => TYPES.flatMap(t => Array(Math.max(0, missing(p.foothold, s, t) - present(p, s, t) - stillRunning(p, s, t) + (t === 'maintenance_drone' ? owed(p, everyDevice(s), t) : 0))).fill(t)).concat(Array(beaconsNow(p, s)).fill('ftl_beacon'));

// Mining Drones come aboard last: until the vessel has finished printing they go on mining
export const boarding = (p, s) => !(s.E.rep.printing || (s.E.rep.print_queue || []).length || isPrinting(p, s).length);

// What comes next: { text, act: [[path, command, message], …] }, or only { text } while waiting
export function nextStep(p, all, now) {
  const k = p.foothold, s = view(all, k), { rep } = s.E, place = s.place, ship = vessel(s, k), Ship = upper(ship), device = (d, b, text) => ['/devices/' + code(d), b, text], flight = (goal, why = '') => ({ text: 'next: fly to ' + goal + why, act: [['/replicants/' + s.E.code + '/travel', { destination: goal }, Ship + ' flies to ' + goal + why]] });
  // Another replicant takes the devices over first: then it can steer them where no relay reaches yet. Without a target the server loads into the vessel of the owner (guide).
  const board = d => d.mining ? device(d, { command: 'deactivate' }, code(d) + ' stops mining, it moves to ' + k.star) : foreign(d) && !(k.kept || {})[code(d)] ? device(d, { command: 'change_owner', target: s.E.code }, name(d) + ' belongs to ' + s.E.rep.name + ' now') : device(d, k.who || foreign(d) ? { command: 'stow', target: rep.hosted_device_code } : { command: 'stow' }, name(d) + ' is on board for ' + k.star), foreign = d => !!d.replicant_code && d.replicant_code !== s.E.code;
  if (rep.travel || !place) return { text: ship + ' is on its way to ' + ((rep.travel || {}).final_destination || (rep.travel || {}).destination || k.star) };
  if (M.starOf(place) === k.star) {
    const network = s.devices.filter(d => /^(ftl_relay|system_hub)$/.test(d.device_type) && M.starOf(d.location) === k.star), parked = network.find(d => d.device_type === 'ftl_relay' && !d.travel), [relays] = onBoard(s, 'ftl_relay'), at = network.some(running);
    if (!at && parked) return { present: true, text: 'next: activate the FTL Relay', act: [device(parked, { command: 'activate' }, name(parked) + ' is switched on at ' + parked.location)] };
    if (!at && relays) return place !== k.point ? { ...flight(k.point, ' to place the FTL Relay'), present: true } : { present: true, text: 'next: place the FTL Relay', act: [device(relays, { command: 'deploy' }, name(relays) + ' is placed at ' + place)] };
    const drones = [...onBoard(s, 'survey_drone'), ...onBoard(s, 'maintenance_drone'), ...onBoard(s, 'mining_drone')];
    if (drones.length) return k.belt && place !== k.belt ? { ...flight(k.belt, ' to set down the drones'), present: true } : { present: true, text: 'next: set down the drones', act: drones.map(d => device(d, { command: 'deploy' }, name(d) + ' is set down at ' + place)) };
    const bot = s.devices.find(d => d.device_type === 'maintenance_drone' && d.location && M.starOf(d.location) === k.star && d.status === 'idle' && !d.travel && !d.stowed_in_device_code && !d.attached_to_device_code && !(d.ami_directive || {}).name && !p.pinned[code(d)]); if (bot) return { present: true, text: 'next: put the Maintenance Drone on patrol', act: [device(bot, { command: 'set_directive', directive: 'patrol' }, code(bot) + ' goes on patrol in ' + k.star)] };
    // One searches at once, so that the Mining Drones soon have something to do. The others explore the planets first.
    const searchers = s.devices.find(d => d.device_type === 'survey_drone' && d.location === k.belt && d.status === 'idle' && !d.tracking_site); if (k.belt && !k.searching && searchers) return { present: true, searching: true, text: 'next: search the belt', act: [device(searchers, { command: 'search' }, code(searchers) + ' searches ' + k.belt + ' for a site')] };
    const away = d => d.location && M.starOf(d.location) !== k.star, connected = k.who && ![...s.devices, ...s.remote].some(d => away(d) && !foreign(d)) ? true : s.devices.some(d => away(d) && !(k.who && foreign(d))); if (!connected && now - (k.present || now) < PATIENCE) return { present: true, text: 'waits until the FTL Relay is linked to your other systems' };
    return { present: true, finished: true, connected, text: 'is set up' };
  }
  const hold = s.devices.find(d => code(d) === rep.hosted_device_code) || {}, room = hold.stow_capacity ? hold.stow_capacity - (hold.stow_used || 0) : Infinity, here = s.devices.filter(d => d.reserved === k.star && d.location === place && (d.device_type !== 'mining_drone' || boarding(p, s))).sort((a, b) => TYPES.indexOf(a.device_type) - TYPES.indexOf(b.device_type));
  if (here.length && room > 0) return { text: 'next: take ' + here.slice(0, room).map(name).join(', ') + ' on board', act: here.slice(0, room).map(board) };
  const printJob = isPrinting(p, s); if (printJob.length && room > 0) return place === k.home ? { text: 'waits until the ' + printJob.map(M.typeName).join(' and the ') + (printJob.length > 1 ? ' are' : ' is') + ' printed' } : flight(k.home, ' to pick up what is being printed');
  if (rep.printing || (rep.print_queue || []).length) return { text: 'leaves once ' + ship + ' has finished printing' };
  if (place === k.home && vesselWaits(p, s, now)) return { text: 'leaves once ' + ship + ' is repaired' };
  if (!k.who && place === k.home && s.present !== false && beaconsNow(p, s) && now - (k.beacon || now) < 10 * 60000) return { beacon: true, text: 'leaves once the FTL Beacon is printed' }; // not forever, if the server refuses that print
  const count = {}, pendingTypes = []; if (room > 0) for (const t of TYPES) { const flying = s.devices.filter(d => d.device_type === t && incoming(p, d, s.E.code)), n = missing(k, s, t) - flying.length; if (missing(k, s, t)) pendingTypes.push(...flying); if (n <= 0 && !missing(k, s, t)) continue; const w = s.devices.filter(d => d.device_type === t && free(p, d, s.E.code) && open(k, d, place)), pinned = w.filter(d => (k.fetch || []).includes(code(d))); for (const d of pinned.length >= n ? pinned : [...pinned, ...w.filter(d => !pinned.includes(d) && isIdle(d))]) count[d.location] = (count[d.location] || 0) + 1; }
  // Without a relay the trip is not worth it: one has to be there before it sets off
  const relayMissing = k.kit.ftl_relay && !onBoard(s, 'ftl_relay').length; if (relayMissing && !s.devices.some(d => d.device_type === 'ftl_relay' && free(p, d, s.E.code))) return { text: 'waits for a free FTL Relay', stuck: true };
  const [halt] = Object.keys(count).sort((a, b) => (b === k.home) - (a === k.home) || count[b] - count[a]); if (halt) return { ...flight(halt, ' to pick up free drones for ' + k.star) };
  if (pendingTypes.length) return { text: 'waits until ' + pendingTypes.map(code).join(', ') + (pendingTypes.length > 1 ? ' have' : ' has') + ' arrived at ' + [...new Set(pendingTypes.map(d => d.travel.final_destination || d.travel.destination))].join(', ') };
  if (relayMissing) return { text: 'waits for a free FTL Relay', stuck: true };
  if (!onBoard(s, 'survey_drone').length) return { text: 'waits for a free Survey Drone', stuck: true };
  return flight(k.kit.ftl_relay ? k.point : k.belt || k.point, ' to set up the foothold');
}

export async function buildFoothold(planner, all, now, k = planner.p.foothold) {
  const p = planner.p, sp = planner.sp; if (!k || (!k.who && (p.departure || p.assist)) || (p.scouting && (p.scouting.who || null) === (k.who || null))) return;
  const s = view(all, k), order = k.auto ? 'The automation for footholds chose ' + k.star : 'You ordered a foothold at ' + k.star;
  const n = nextStep(focus(p, k, all.devices), s, now); if (n.present) k.present ??= now; if (n.beacon) k.beacon ??= now;
  if (n.stuck && k.reported !== n.text) { k.reported = n.text; planner.note('The foothold at ' + k.star + ' ' + n.text); sp.save(); } // otherwise nobody notices that it is stuck
  if (n.finished) {
    dropVenture(p, k); sp.save(); planner.decision('The foothold at ' + k.star + ' is set up' + (n.connected ? '' : ', but its FTL Relay has no link to your other systems yet'), order);
    if (k.home && k.home !== s.place) { await sp.act('POST', '/replicants/' + s.E.code + '/travel', { destination: k.home }, 'The foothold at ' + k.star + ' is set up, back to the base'); sp.expire(['replicant', 'devices']); planner.note(upper(vessel(s, k)) + ' flies to ' + k.home); }
    return;
  }
  for (const [path, b, text] of n.act || []) {
    const c = path.split('/')[2]; if (now - (planner.movedAt[c] || 0) < 9000) continue; planner.movedAt[c] = now;
    try { await sp.act('POST', path, b, order); } catch (e) { if (b.command === 'change_owner' && !sp.outage()) (k.kept ??= {})[c] = true; if (b.command === 'stow' && !sp.outage()) (k.refused ??= {})[c] = (k.refused[c] || 0) + 1; throw e; } finally { sp.expire(['replicant', 'devices']); }
    if (b.destination && !k.visited.includes(s.place)) k.visited.push(s.place); if (n.searching) k.searching = true; planner.note(text); sp.save();
  }
}

// All systems with a running FTL Relay or System Hub, plus the base and what is being set up: for the top line of the dashboard
// Mining Drones are listed separately: how many belong to the system (also on their way to a place in it), how many of them are mining and how many the vessel still brings
const IMPORTANT = /^(survey_drone|system_hub|system_ward|autofactory)$/;
export const minerText = m => piece('mining_drone', m.count) + (m.count ? ', ' + (m.atWork === m.count ? 'all' : m.atWork || 'none') + ' mining' : '') + (m.incoming ? ', ' + m.incoming + ' to come' : '');
export function footholdList(p, s, now) {
  const all = [...s.devices, ...s.remote], home = M.starOf(p.place || s.here), l = new Map(), place = d => d.location || (d.travel || {}).final_destination || (d.travel || {}).destination || null;
  const arriving = (star, t) => orders(p).reduce((n, a) => n + (a.star === star ? a.open[t] || 0 : 0), 0); // what the Surge Plate still brings
  const miner = star => { const w = all.filter(d => d.device_type === 'mining_drone' && !d.stowed_in_device_code && M.starOf(place(d)) === star), k = ventures(p).find(x => x.star === star); return { count: w.length, atWork: w.filter(d => d.mining && !d.travel).length, incoming: (k ? Math.max(0, (k.kit.mining_drone || 0) - w.length) : 0) + Math.max(0, arriving(star, 'mining_drone') - w.filter(d => d.attached_to_device_code && d.attached_to_device_code === (p.delivery || {}).carrier).length) }; }; // what is on its way is part of the count already
  if (home) l.set(home, { network: [] }); for (const d of all) if (/^(ftl_relay|system_hub)$/.test(d.device_type) && !d.travel && d.location && running(d)) { const x = M.starOf(d.location); if (!l.has(x)) l.set(x, { network: [] }); l.get(x).network.push(M.typeName(d.device_type) + ' at ' + d.location); }
  const out = [...l].map(([star, x]) => {
    const here = all.filter(d => !d.stowed_in_device_code && !d.travel && M.starOf(d.location) === star), count = { survey_drone: 0 }; for (const d of here) if (!/^(ftl_relay|mining_drone)$/.test(d.device_type) && !s.all.some(e => e.rep.hosted_device_code === d.device_code)) count[d.device_type] = (count[d.device_type] || 0) + 1;
    return { star, base: star === home, quiet: isQuiet(p, star, now), miner: miner(star), arriving: ['survey_drone', 'maintenance_drone'].filter(t => arriving(star, t)).map(t => piece(t, arriving(star, t))).join(' and '), network: x.network, who: s.all.filter(e => M.starOf(e.rep.location) === star).map(e => e.rep.name), devices: Object.entries(count).filter(([t, n]) => n && IMPORTANT.test(t)).map(([t, n]) => piece(t, n)), more: Object.entries(count).filter(([t, n]) => n && !IMPORTANT.test(t)).map(([t, n]) => piece(t, n)), howMany: Object.entries(count).reduce((a, [t, n]) => a + (IMPORTANT.test(t) ? 0 : n), 0), contact: here.some(d => s.devices.includes(d)) };
  }).sort((a, b) => b.base - a.base || a.star.localeCompare(b.star));
  for (const k of ventures(p)) { const x = out.find(q => q.star === k.star), text = nextStep(focus(p, k, s.devices), s, now).text; if (x) x.planned = text; else out.push({ star: k.star, base: false, miner: miner(k.star), network: [], who: [], devices: [], more: [], howMany: 0, contact: true, planned: text }); }
  return out;
}
