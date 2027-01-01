// Order “deliver … to …”: new prints, with “from STAR” existing drones too, fly to a foothold on a Surge Plate or in a Cargo Vessel, without needing the replicant's vessel. A Cargo Freighter carries only materials, no devices.
// If a transporter normally hangs on the plate, it waits at the base meanwhile and is attached again afterwards. Every step follows what the server reports, so the order survives restarts and lost replies.
import * as M from './dashboard/model.js';
import { isTransporter, largeLoad } from './transport.js';
import { pushes } from './divert.js';
import { ventures } from './pilots.js';
import { movesIn } from './replicate.js';

const code = d => d.device_code, name = d => M.typeName(d.device_type) + ' ' + code(d), can = (d, ...f) => f.every(x => (d.features || []).includes(x));
const piece = (t, n) => n + ' ' + M.typeName(t) + (n === 1 ? '' : 's');
export const toGoText = open => Object.entries(open).filter(([, n]) => n > 0).map(([t, n]) => piece(t, n)).join(', ').replace(/, (?!.*, )/, ' and ');

// A Cargo Vessel takes up to 50 drones in its hold, with or without a replicant aboard: each is stowed and deployed by itself. If the server refuses three times to load or fly it, it stays out and Surge Plates take over, until the next order.
// The one the replicant of the plan lives in is left alone, and so is one with an Empty Replicant Matrix aboard, where a replicant is about to move in.
const SOON = 3 * 60000; // Propulsors are in a hurry: a flight waits only for one that is printed within this time
export const holds = d => d.device_type === 'cargo_vessel', grounded = (p, d) => ((p.grounded || {})[code(d)] || 0) >= 3, onlyPrints = e => /while .*printing/i.test(e.message); // a refusal because of a print says nothing about whether it may fly
const vacant = d => !(d.stowed_devices || []).some(x => x.device_type === 'empty_replicant_matrix'), usable = (p, d) => holds(d) && !d.own && vacant(d) && !grounded(p, d) && !(d.cargo_used > 0) && !((p.freight || {})[code(d)] && d.location !== p.place);
// A Cargo Vessel that could carry drones once it is free, even if it carries material or prints right now
export const mightCarry = (p, d) => holds(d) && !d.own && vacant(d) && !grounded(p, d) && !p.pinned[code(d)];
// Drones come before materials: whether a Cargo Vessel has to stay ready, so that no transport may send it away. For a delivery under way, for Propulsors that are being printed, or for the replicant that moves in as soon as its matrix is there.
export function keepsReady(p, d, devices, now) {
  const c = code(d), u = p.clone, home = p.place; if (!holds(d) || d.cargo_used > 0) return false; if (d.own || !vacant(d) || grounded(p, d) || carriedBy(p, c) || orders(p).some(a => a.recall)) return true;
  if (pushes(p).some(k => k.star !== M.starOf(home) && k.status !== 'off_target' && !(k.likelihood <= 1) && k.eta - now > 70 * 60000 && devices.filter(x => x.device_type === 'propulsor' && x.location === k.object).length < (k.count || Infinity))) return true;
  return !!u && !d.hosting_replicant && (u.goal ? u.goal === c : u.want === d.device_type) && devices.some(x => x.device_type === 'empty_replicant_matrix' && x.location === home && !x.travel && !x.stowed_in_device_code);
}

export const aboard = (d, carrier) => !!carrier && (d.attached_to_device_code === carrier || d.stowed_in_device_code === carrier);
export const capacity = d => holds(d) ? d.stow_capacity || 50 : d.attach_capacity || 1;
// Everything that could carry something between stars. Beacons go with a Surge Plate, that is faster, and so does a single Propulsor. Several Propulsors go together in a Cargo Vessel, because a plate takes only one.
export const carriers = (p, devices, beacon = false) => devices.filter(d => can(d, 'surge', 'attach') && (!can(d, 'cradle') || (!beacon && usable(p, d) && (d.available_commands || ['travel']).includes('travel')))).sort((x, y) => capacity(y) - capacity(x));

// What goes along: what hangs on a carrier of the order already, what the order picked elsewhere (fetch: code and type), then what was printed at the base since the order and has nothing to do yet. Never more than ordered.
// Several orders run at once, each with a carrier of its own (the user's wish since 2027-01-01). Only one of them at a time may take a plate from its transporter, so that materials keep flying; the others take what is free, or wait. p.delivery is the one whose carrier passes on to the next (rotate), the others stand in p.deliveries.
export const orders = p => [p.delivery, ...(p.deliveries || [])].filter(Boolean);
export const carriedBy = (p, c) => orders(p).find(a => a.carrier && a.carrier === c) || null;
const ready = (s, x, type) => s.devices.some(d => d.delivery === x.star && !d.attached_to_device_code && !d.stowed_in_device_code && !d.travel && (!type || d.device_type === type));
// Propulsors go first, then beacons, they are placed quickly, then Maintenance Drones, then any other order that has something ready, and among equals the asteroid that hits first
const rank = (s, x) => !ready(s, x) ? 0 : x.recall ? .5 : x.what ? 4 : x.beacon ? 3 : ready(s, x, 'maintenance_drone') ? 2 : 1, sooner = s => (x, y) => rank(s, y) - rank(s, x) || (x.until || Infinity) - (y.until || Infinity) || 0;
// Prints that go along with the vessel to a foothold: the first ones of a kind since that order, as many as it counts on. So a delivery and a foothold never wait for the same drone.
// Of several footholds the one ordered first gets the first print. What stands in another system by now went along with an earlier trip. p can be the view of one foothold (focus in foothold.js), then only its own count.
const printedFor = (p, devices, t) => {
  const taken = new Set(), out = new Map(), born = d => Date.parse(d.created_at); for (const k of ventures(p.whole || p)) {
    const n = (k.print || {})[t] || 0, l = n ? devices.filter(d => d.device_type === t && !taken.has(code(d)) && born(d) >= k.since && (!d.location || !k.home || [M.starOf(k.home), k.star].includes(M.starOf(d.location)))).sort((x, y) => born(x) - born(y)).slice(0, n) : []; for (const d of l) taken.add(code(d)); out.set(k, l);
  } return out;
};
export const forFoothold = (p, devices, t) => { const l = printedFor(p, devices, t); return ventures(p).flatMap(k => l.get(k)); };
export const footholdWaits = (p, devices, t) => { const l = printedFor(p, devices, t); return ventures(p).reduce((n, k) => n + ((k.print || {})[t] || 0) - l.get(k).length, 0); };
// Prints of a kind that the deliveries still wait for: without what is assigned, picked or hanging on a carrier already. What is between the stars is out of reach but on its way, so this needs all devices (everyDevice), otherwise a second one would be printed meanwhile.
export const everyDevice = s => [...s.devices, ...(s.remote || [])];
export const owed = (p, devices, t) => orders(p).reduce((n, a) => n + Math.max(0, (a.open[t] || 0) - new Set([...Object.keys(a.fetch || {}).filter(c => a.fetch[c] === t), ...devices.filter(d => d.device_type === t && (d.delivery === a.star || aboard(d, a.carrier))).map(code)]).size), 0);
// devices: all of them. What is between the stars with an order counts for it, otherwise the order would take the next one meanwhile, which is meant for another delivery. Only what is in reach gets assigned.
export function assignedDevices(p, devices) {
  const out = new Map(), picked = new Set(orders(p).flatMap(a => Object.keys(a.fetch || {}))); for (const a of [...orders(p)].sort((x, y) => (x.until || 0) - (y.until || 0))) for (const t in a.open) { // the asteroid that hits first gets the next Propulsor
    const toFetch = a.fetch || {}, near = devices.filter(d => d.in_control_range !== false), promised = new Set(forFoothold(p, near, t).map(code)), loaded = devices.filter(d => d.device_type === t && aboard(d, a.carrier)).map(code);
    const w = near.filter(d => d.device_type === t && !out.has(code(d)) && (!d.stowed_in_device_code || aboard(d, a.carrier)) && !d.controller_device_code && !d.travel), attached = w.filter(d => aboard(d, a.carrier)), loose = d => !d.attached_to_device_code && !d.stowed_in_device_code;
    const choice = w.filter(d => toFetch[code(d)] && loose(d) && d.location), open = Object.keys(toFetch).filter(c => toFetch[c] === t && !loaded.includes(c)).length;
    const fresh = w.filter(d => !picked.has(code(d)) && !promised.has(code(d)) && loose(d) && d.location === a.home && (d.status === 'idle' || d.mining || a.beacon) && !d.tracking_site && !p.pinned[code(d)] && !p.repairs.includes(code(d)) && Date.parse(d.created_at) >= a.since).sort((x, y) => Date.parse(x.created_at) - Date.parse(y.created_at));
    for (const d of [...attached, ...choice, ...fresh.slice(0, Math.max(0, a.open[t] - loaded.length - open))]) out.set(code(d), a.star);
  }
  return out;
}

// Mining Drones never stand idle: while they wait for a delivery they go on mining where they are, until the carrier has come for them. Everything else stays ready.
export const boards = (p, devices, d, star) => d.device_type !== 'mining_drone' || orders(p).some(a => a.star === star && a.carrier && devices.some(x => code(x) === a.carrier && !x.travel && x.location === d.location));

// Survey Drones that search or keep a site open. A delivery only takes them if the user agrees, because the search or the site is lost: first the ones whose search started last, those with a site at the end.
export const busySearcher = d => d.device_type === 'survey_drone' && (/^search/.test(d.status) || !!d.tracking_site);
export function interruptible(p, devices, count, min = p.minimum || {}) {
  const present = devices.filter(d => d.device_type === 'survey_drone' && d.location && !d.travel && !d.stowed_in_device_code && !d.attached_to_device_code), started = d => Date.parse((d.scan || d.search || {}).started_at) || 0;
  return present.filter(d => busySearcher(d) && !p.pinned[code(d)] && !p.repairs.includes(code(d)) && !ventures(p).some(k => (k.fetch || []).includes(code(d)))).sort((x, y) => !!x.tracking_site - !!y.tracking_site || started(y) - started(x)).slice(0, Math.max(0, Math.min(count, present.length - (min.survey_drone || 0))));
}

// What comes next: { text, act: [device, command, message] }, or only { text } while waiting
export function nextDelivery(p, s, a = p.delivery) {
  const others = orders(p).filter(x => x !== a), used = new Set(others.map(x => x.carrier).filter(Boolean)), free = d => !used.has(code(d)), all = [...s.devices, ...s.remote], lookup = c => all.find(d => code(d) === c), last = t => holds(t) ? all.filter(d => d.stowed_in_device_code === code(t) && d.device_type in a.open) : (t.attached_devices || []).map(x => lookup(code(x)) || x), launch = (d, x, text, more) => ({ text: 'next: ' + text, act: [code(d), x, text], ...more });
  const borrows = !others.some(x => (x.borrowed || []).length || (x.carrier && s.devices.some(d => d.attached_to_device_code === x.carrier && isTransporter(d))));
  // A Maintenance Drone goes on patrol at its destination right away: there it finds and repairs worn devices itself, the plan only repairs at the base
  const w = (a.patrol || []).map(lookup).find(d => d && d.status === 'idle' && !d.travel && !d.attached_to_device_code && !(d.ami_directive || {}).name); if (w) return launch(w, { command: 'set_directive', directive: 'patrol' }, 'put ' + name(w) + ' on patrol in ' + a.star, { guard: code(w) });
  // If there is a second, empty Surge Plate at the base, the transporter no longer waits but flies on with that one
  const parked = (a.borrowed || []).map(lookup).find(d => d && !d.attached_to_device_code && !d.travel && d.status === 'idle' && !p.pinned[code(d)]), spare = parked && s.devices.find(x => can(x, 'surge', 'attach') && !can(x, 'cradle') && code(x) !== a.carrier && free(x) && !largeLoad(p, code(x)) && !last(x).length && !x.travel && x.status === 'idle' && !x.stowed_in_device_code && !x.attached_to_device_code && !p.pinned[code(x)] && x.location === parked.location);
  if (spare) return { text: 'next: attach ' + name(parked) + ' to ' + name(spare), act: [code(spare), { command: 'attach', device: code(parked) }, name(parked) + ' flies with ' + name(spare) + ' from now on'], rehomed: code(parked) };
  const stop = d => (a.stops || []).indexOf(M.starOf(d.location)); // a round trip keeps its order
  const open = toGoText(a.open), ready = s.devices.filter(d => d.delivery === a.star && d.device_type in a.open && !d.attached_to_device_code && !d.stowed_in_device_code && !d.travel && !others.some(x => (x.fetch || {})[code(d)])).sort((x, y) => (y.device_type === 'maintenance_drone') - (x.device_type === 'maintenance_drone') || (a.recall ? stop(x) - stop(y) : 0)), toFetch = a.fetch || {};
  let t = a.carrier && lookup(a.carrier); if (a.carrier && !t) return { text: 'waits until its carrier ' + a.carrier + ' is in contact again' };
  if (t && holds(t) && grounded(p, t) && !t.travel) { const [d] = last(t); if (d) return launch(d, { command: 'deploy' }, 'unload ' + name(d) + ', because ' + name(t) + ' can’t fly'); t = null; }
  // whoever is still mining, searching or keeping a site open stops first, and only now that the carrier is there
  const at = (t, d, more) => d.mining || busySearcher(d) ? launch(d, { command: 'deactivate' }, 'stop ' + name(d) + ' for its flight', more) : holds(t) ? launch(d, { command: 'stow', target: code(t) }, 'take ' + name(d) + ' aboard ' + name(t), { ...more, vessel: code(t) }) : launch(t, { command: 'attach', device: code(d) }, 'attach ' + name(d) + ' to ' + name(t), more);
  // A flight with a large hold should be worth it: it waits for the ordered drone that is being printed at the base right now
  const patient = a.calm && !orders(p).some(x => x !== a && x.until < a.until); // hours are left, so all Propulsors for this asteroid fly together
  const printing = t => holds(t) && t.location === a.home && s.running.find(x => (!a.what || patient || x.until - s.now < SOON) && a.open[x.type] > s.devices.filter(d => d.device_type === x.type && d.delivery === a.star).length && s.printer.some(d => d.code === x.code) && !footholdWaits(p, s.devices, x.type)), waiting = (t, x) => ({ text: name(t) + ' waits for the ' + M.typeName(x.type) + ' that is being printed, ' + open + ' to go' });
  // A free Cargo Vessel takes over from a Surge Plate that is back at the base with nothing on it, for Propulsors also from one that is still flying home empty
  const vessel = (a.what ? patient || ready.length > 1 : !a.beacon) && ready.length && open && carriers(p, s.devices).find(x => holds(x) && free(x) && !x.travel && x.status === 'idle' && x.location && !p.pinned[code(x)]), back = t && !holds(t) && !last(t).length && (t.travel ? !!a.what && (t.travel.final_destination || t.travel.destination) === a.home : t.location === a.home);
  if (vessel && (!t || back) && !(t && largeLoad(p, code(t)))) t = vessel;
  if (t && t.travel) return { text: name(t) + ' is on its way to ' + (t.travel.final_destination || t.travel.destination) + (last(t).length ? ' with ' + last(t).map(name).join(', ') : '') };
  // No vessel flies while it prints (seen 2026-12-28). Loading goes on, the flight waits for the print
  const prints = t && holds(t) && (t.printing || /^printing/.test(t.status || '')), go = (x, destination, text, more) => prints && x === t ? { text: name(t) + ' leaves as soon as the ' + M.typeName((t.printing || {}).device_type || String(t.status).replace(/^\w+ \(|\)$/g, '')) + ' in it is printed, ' + open + ' to go', carrier: code(t), prints: true } : launch(x, { command: 'travel', destination }, text, more);
  const loaded = t ? last(t).filter(d => d.device_type in a.open) : [], slots = t ? capacity(t) - (holds(t) ? t.stow_used ?? last(t).length : last(t).length) : 0;
  if (loaded.length) {
    if (t.location === a.goal && holds(t)) return launch(loaded[0], { command: 'deploy' }, 'set down ' + name(loaded[0]) + ' at ' + a.goal, { present: [loaded[0]] });
    if (t.location === a.goal) return launch(t, { command: 'detach' }, 'set down ' + loaded.map(name).join(', ') + ' at ' + a.goal, { present: loaded });
    const also = slots > 0 && ready.find(d => d.location === t.location); if (also) return at(t, also); const x = printing(t); if (x) return waiting(t, x);
    const next = slots > 0 && ready.find(d => toFetch[code(d)] && d.location !== a.goal); if (next) return go(t, next.location, 'fly to ' + next.location + ' for ' + name(next));
    return go(t, a.goal, 'fly to ' + a.goal + ' with ' + loaded.map(name).join(', '), holds(t) ? { vessel: code(t) } : {});
  }
  if (t && largeLoad(p, code(t))) return { text: 'waits until ' + name(t) + ' has moved the ' + largeLoad(p, code(t)) };
  const borrowed = (a.borrowed || []).map(lookup).filter(d => d && !d.attached_to_device_code);
  if (!ready.length || !open) {
    if (t && t.location !== a.home) return go(t, a.home, 'bring ' + name(t) + ' back to ' + a.home);
    if (t && holds(t) && borrowed.length && !open) { if (all.some(x => can(x, 'surge', 'attach') && !can(x, 'cradle'))) return { text: 'waits for a free Surge Plate for ' + name(borrowed[0]) }; }
    else if (t && borrowed.length && !last(t).length) return borrowed[0].location === a.home && borrowed[0].status === 'idle' ? launch(borrowed[0], null, 'attach ' + name(borrowed[0]) + ' to ' + name(t) + ' again', { act: [code(t), { command: 'attach', device: code(borrowed[0]) }, name(borrowed[0]) + ' is back on ' + name(t)], back: true }) : borrowed[0].status === 'idle' && !borrowed[0].travel && !p.freight[code(borrowed[0])] ? launch(borrowed[0], { command: 'travel', destination: a.home }, 'bring ' + name(borrowed[0]) + ' back to ' + a.home) : { text: 'waits until ' + name(borrowed[0]) + ' is back at ' + a.home };
    return open ? { text: 'waits until ' + (Object.keys(toFetch).length ? Object.keys(toFetch).join(', ') + ' can be picked up, ' : a.beacon ? 'it is printed, ' : 'the next drone is printed, ') + open + ' to go' } : { text: 'is done', finished: true };
  }
  // The carrier with the most slots that is empty or only carries transporters that can wait meanwhile. What the user has placed, or the System Hub needs, is left alone.
  // Spare drones are in no hurry: they wait for the Cargo Vessel, and otherwise only take a plate that nothing hangs on
  const later = !t && a.recall && all.find(x => mightCarry(p, x)); if (later) return { text: 'waits until ' + name(later) + ' is free, ' + open + ' to go' };
  t ||= s.devices.filter(x => can(x, 'surge', 'attach') && !can(x, 'cradle') && free(x) && !x.worn && (borrows || (!last(x).length && !x.travel && x.status === 'idle')) && !(a.recall && (last(x).length || x.busy)) && !x.stowed_in_device_code && !p.pinned[code(x)] && !largeLoad(p, code(x), true) && last(x).every(d => isTransporter(d) && !p.pinned[code(d)])).sort((x, y) => !!x.travel - !!y.travel || (y.attach_capacity || 1) - (x.attach_capacity || 1) || (y.location === a.home) - (x.location === a.home) || last(x).length - last(y).length)[0];
  if (!t) return { text: 'waits for a free Surge Plate, ' + open + ' to go', busy: true }; const patch = { carrier: code(t) }, attachedNow = holds(t) ? [] : last(t);
  if (t.travel || (t.status !== 'idle' && !prints) || attachedNow.some(d => d.travel || d.cargo_used > 0 || d.status !== 'idle' || (p.freight[code(d)] && t.location !== a.home))) return { text: 'waits until ' + name(t) + ' is free, ' + open + ' to go', busy: true, ...patch };
  if (largeLoad(p, code(t)) || attachedNow.some(d => !isTransporter(d))) return { text: 'waits until ' + name(t) + ' is free, ' + open + ' to go', busy: true }; // for the System Hub, for example
  if (attachedNow.length && t.location !== a.home) return go(t, a.home, 'bring ' + name(t) + ' to ' + a.home, patch);
  if (attachedNow.length) return launch(t, { command: 'detach' }, attachedNow.map(name).join(', ') + ' makes room on ' + name(t), { ...patch, borrow: attachedNow.map(code) });
  // First what is at the same place, then picked drones waiting elsewhere, then new prints
  const d = ready.find(d => d.location === t.location) || ready.find(d => toFetch[code(d)]) || ready[0];
  const x = d.location === t.location && printing(t); if (x) return { ...waiting(t, x), ...patch };
  return d.location === t.location ? at(t, d, patch) : go(t, d.location, 'fly to ' + d.location + ' for ' + name(d), patch);
}

// Whose turn is it? It only changes while nothing of this order hangs on the carrier, and only orders without a carrier of their own are asked. Carrier and waiting transporter pass on to the next one.
export function rotate(p, s) {
  const l = p.deliveries ||= [], a = p.delivery, idle = l.filter(x => !x.carrier); if (!idle.length) return null;
  const t = a && a.carrier && [...s.devices, ...s.remote].find(d => code(d) === a.carrier), finished = a && !toGoText(a.open);
  if (a && (((a.patrol || []).length) || (a.carrier && (!t || t.travel || s.devices.some(d => aboard(d, a.carrier) && d.device_type in a.open))))) return null;
  const best = idle.sort(sooner(s))[0], n = ready(s, best) || !a || finished ? best : null; if (!n || (a && !finished && rank(s, n) <= rank(s, a))) return null;
  l.splice(l.indexOf(n), 1); if (a) { n.carrier = n.beacon && !n.what && t && holds(t) ? null : a.carrier; n.borrowed = a.borrowed || []; a.carrier = null; a.borrowed = []; if (!finished) l.unshift(a); } p.delivery = n; return finished ? a : null;
}
const logFinished = (planner, a) => toGoText(a.delivered) && planner.decision('Delivery to ' + a.star + ' finished: ' + toGoText(a.delivered), 'The order is complete');
// One step for every order that has something to do, the most urgent first, so that it picks its carrier first. What one of them can't do does not hold up the others.
export async function deliver(planner, s, now) {
  // Whoever is on patrol already is done, even if “auto maintenance” was quicker: otherwise the order would keep the carrier and hold up all others
  const p = planner.p, all = [...s.devices, ...s.remote]; for (const a of orders(p)) if (a.patrol) a.patrol = a.patrol.filter(c => !((all.find(d => code(d) === c) || {}).ami_directive || {}).name);
  const finishedOrder = rotate(p, s); if (finishedOrder) { logFinished(planner, finishedOrder); planner.sp.save(); }
  for (const a of orders(p).sort(sooner(s))) { if (planner.sp.outage()) return; await planner.attempt('The delivery to ' + a.star, 60000, () => step(planner, s, now, a)); }
}
async function step(planner, s, now, a) {
  const p = planner.p, n = nextDelivery(p, s, a), t = a !== p.delivery && a.carrier && !(a.borrowed || []).length && s.devices.find(d => code(d) === a.carrier);
  // Nothing to take along yet, or its carrier has to be repaired first: at the base it gives it back, somebody else may need it, and another one may be free
  if (t && !n.act && !n.finished && !t.travel && t.location === a.home && (!ready(s, a) || t.worn) && !s.devices.some(d => aboard(d, a.carrier) && d.device_type in a.open)) { a.carrier = null; planner.sp.save(); return; }
  if (n.carrier && n.carrier !== a.carrier) { a.carrier = n.carrier; planner.sp.save(); }
  if (n.prints && p.grounded) delete p.grounded[n.carrier];
  if (n.finished) { if (a === p.delivery) p.delivery = null; else p.deliveries = p.deliveries.filter(x => x !== a); logFinished(planner, a); planner.sp.save(); return; }
  if (!n.act || now - (planner.movedAt[n.act[0]] || 0) < 9000) return; const [c, x, text] = n.act;
  if (x.command === 'travel' && movesIn(p, s, c) && now - (a.copies ??= now) < 90000) return; planner.movedAt[c] = now; // a copy takes two rounds, and an asteroid can wait that long; on 2027-01-01 the vessel left in between, with the empty matrix aboard
  // Nobody has seen yet how such a device travels. If the server refuses, the carrier must not be tied up for good.
  const gaveUp = e => { if (!a.help || planner.sp.outage() || !(e.status >= 400 && e.status < 500) || e.status === 429 || onlyPrints(e) || (a.refused = (a.refused || 0) + 1) < 3) return false; const h = p.helpRequests[a.help]; if (h) h.stuck = e.message; a.open = {}; a.fetch = {}; planner.sp.save(); planner.decision('“' + (h || {}).title + '” at ' + a.star + ' is up to you: ' + toGoText(a.wished) + ' can’t be brought there', 'The server refused three times: ' + e.message); return true; }; if (a.help) a.wished ??= { ...a.open };
  if (n.borrow) { a.borrowed = n.borrow; for (const q of p.transports) if (q.remote && q.codes.some(y => n.borrow.includes(y))) q.open = {}; for (const y of n.borrow) { delete p.freight[y]; planner.movedAt[y] = now; } planner.sp.save(); }
  try { await planner.sp.act('POST', '/devices/' + c, x, n.guard ? 'It looks after your devices in ' + a.star : n.rehomed ? 'A second Surge Plate is free, so it need not wait for the delivery' : a.what ? 'It is needed to divert the asteroid' : a.recall ? 'No site is open in its system, so it is not needed there' : a.help ? 'The inhabitants of ' + a.star + ' have asked for it' : 'You ordered ' + (a.beacon ? 'an FTL Beacon' : 'drones') + ' for ' + a.star); if (n.vessel && p.grounded) delete p.grounded[n.vessel]; } catch (e) {
    if (gaveUp(e)) return; if (!n.vessel || planner.sp.outage() || e.status === 429 || onlyPrints(e)) throw e; const k = (p.grounded ??= {})[n.vessel] = ((p.grounded || {})[n.vessel] || 0) + 1; planner.sp.save(); if (k < 3) throw e;
    planner.note('Cargo Vessel ' + n.vessel + ' stays where it is, the server refused three times: ' + e.message + '. Surge Plates take the drones instead.'); return;
  }
  if (n.rehomed) a.borrowed = a.borrowed.filter(y => y !== n.rehomed);
  if (n.guard) a.patrol = a.patrol.filter(y => y !== n.guard);
  if (n.present) for (const d of n.present) { if (a.fetch) delete a.fetch[code(d)]; if (d.device_type === 'maintenance_drone' && !a.help) a.patrol = [...(a.patrol || []), code(d)]; a.open[d.device_type]--; a.delivered[d.device_type] = (a.delivered[d.device_type] || 0) + 1; } if (n.back) { a.borrowed = []; if (!toGoText(a.open)) a.carrier = null; }
  planner.note('Delivery to ' + a.star + ': ' + text); planner.sp.save();
}
// “deliver 3 survey drones and 5 mining drones to ALUBIANA”, “print 5 mining drones for ALUBIANA”, “at ALUBIANA, print …” or “build a maintenance drone and deliver it to ALUBIANA”
// With “from CERKEUS” existing drones come from there, and nothing is printed
export function parseDelivery(text) {
  let from = null; const sentence = String(text).replace(/\s+from\s+(?:the\s+)?([a-z][a-z0-9_]*)(?:-[a-z0-9-]*)?(?=[\s.!?]|$)/i, (_, x) => { from = x.toUpperCase(); return ''; });
  const m = (from ? sentence.replace(/^\s*(?:collect|fetch|get|grab|pick up)\s+(.+?)[,\s]+(?:and|then)\s+(?:then\s+)?(?:deliver|bring|send|take|fly|move)\s+(?:it|them|those)\s+(?:back\s+)?to\s+/i, 'deliver $1 to ').replace(/^\s*(?:move|take|transfer|transport|carry|fly)\s/i, 'deliver ') : sentence).trim().replace(/[.!?]+$/, '').replace(/^(?:print|build)\s+(.+?)[,\s]+(?:and|then)\s+(?:then\s+)?(?:deliver|bring|send|ship|take)\s+(?:it|them|those)\s+to\s+/i, 'deliver $1 to ').match(/^(?:at\s+([a-z][a-z0-9_]*)\s*,?\s+)?(deliver|bring|send|ship|print|build)\s+(.+?)(?:\s+(?:to|for|at|in)\s+([a-z][a-z0-9_]*))?$/i); if (!m || !!m[1] === !!m[4]) return null;
  const WORD = { a: 1, on: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }, what = {}; let rest = m[3];
  rest = rest.replace(/(\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten)?\s*(?:more\s+|new\s+)?(survey|mining|maintenance)\s+dr\w+/gi, (_, n, t) => { what[t.toLowerCase() + '_drone'] = Math.min(20, (what[t.toLowerCase() + '_drone'] || 0) + (Number(n) || WORD[String(n).toLowerCase()] || 1)); return ''; });
  return Object.values(what).some(n => n > 0) && !rest.replace(/\band\b|[,&+\s]/gi, '') ? { what, star: (m[1] || m[4]).toUpperCase(), ...(from ? { from } : {}), printJob: /^(print|build)$/i.test(m[2]) } : null;
}
// “place FTL Beacons at HALPLON-4 and CERKEUS-3”: the places just as written
export function parseBeacons(text) {
  const m = String(text).trim().replace(/[.!?]+$/, '').match(/^(?:place|put|drop|deploy|deliver|bring|send|print|build|set up)\s+(?:(?:\d|an?|the|one|two|three)\s+)?(?:new\s+)?(?:ftl\s+)?beacons?(?:\s+and\s+(?:place|put|drop|deploy|deliver|bring|send)\s+(?:it|them|one))?\s+(?:at|to|in|on|for)\s+(.+)$/i);
  return m ? m[1].split(/\s*,\s*(?:and\s+)?|\s+and\s+/i).map(x => x.replace(/^(?:at|to|on)\s+/i, '').trim()).filter(Boolean) : null;
}
// A known star, even slightly misspelled (Cerkus for CERKEUS), if only one can be meant
export function starName(word, known) {
  const w = String(word).toUpperCase(); if (known.includes(w) || w.length < 4) return w;
  const distance = (a, b) => { let z = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { const n = [i]; for (let j = 1; j <= b.length; j++) n[j] = Math.min(n[j - 1] + 1, z[j] + 1, z[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); z = n; } return z[b.length]; };
  const near = known.filter(b => distance(w, b) <= 2); return near.length === 1 ? near[0] : w;
}
// While something is to go along or hangs on it already, a transporter on this carrier gets no new trip
export const taken = (p, devices, carrier) => !!carriedBy(p, carrier) && devices.some(d => d.delivery);
