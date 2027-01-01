// Transports between places and requests by other species. Acts through the planner, only with devices that carry cargo.
import * as M from './dashboard/model.js';
import { taken, holds, grounded, onlyPrints, carriedBy } from './delivery.js';
import { others, flies, ventures } from './pilots.js';

const MIN = 60000, LOW = 10; // less is not worth a flight
export const amounts = m => M.RES.filter(r => m[r] > 0).map(r => Math.floor(m[r]) + ' ' + M.RES_NAME[r]).join(', ');
export const amount = m => M.RES.reduce((a, r) => a + Math.max(0, Math.floor((m || {})[r] || 0)), 0);
// A Cargo Vessel has a hold for materials too. It takes them only while no drones are aboard and nothing needs it (busy, set by the plan from keepsReady), and Cargo Freighters go first, because they are faster and take more.
const cradle = d => (d.features || []).includes('cradle'), empty = d => !(d.stowed_devices || []).some(x => x.device_type !== 'replicant_matrix');
export const isTransporter = d => (d.features || []).includes('transport') && !d.stowed_in_device_code && !d.busy && (!cradle(d) || (holds(d) && empty(d)));
export const freightersFirst = l => [...l].sort((a, b) => cradle(a) - cradle(b));
// Whether a carrier is needed for the System Hub or the Galactic Observatory, and for which. With “later” also while it still has to pick up its own transporter again.
export const largeLoad = (p, c, later = false) => p.hubMove && (p.hubMove.carrier === c || (later && (p.hubMove.borrowed || {}).carrier === c)) ? 'System Hub' : (p.observatories || []).some(u => u.carrier === c || (later && (u.borrowed || {}).carrier === c)) ? 'Galactic Observatory' : p.shop && p.shop.lift === c ? 'purchases from Sol' : null;
// What moves when a transporter travels: itself or the Surge Plate it hangs on. If the carrier holds anything else, it is left alone (null).
export const move = (d, devices) => { if (!d.attached_to_device_code) return d; const t = devices.find(x => x.device_code === d.attached_to_device_code); return t && !cradle(t) && (t.attached_devices || []).length < 2 ? t : null; };
export const interstellar = (d, devices) => ((move(d, devices) || {}).features || []).includes('surge');
// Only what has a surge drive or hangs on one flies between stars
export const canReach = (d, devices, ...places) => { const z = move(d, devices); return !!z && (interstellar(d, devices) || places.every(o => M.starOf(o) === M.starOf(z.travel ? z.travel.final_destination || z.travel.destination : z.location))); };
const plus = (a, b) => { for (const r in b) a[r] = (a[r] || 0) + b[r]; return a; };

// A transporter that stands loaded at the base although no order knows about it and the user has not steered it. On 2026-12-31 a Cargo Vessel stood like that for a whole day.
export const isStray = (p, s, d) => isTransporter(d) && d.cargo_used > 0 && !d.travel && d.location === s.here && !p.pinned[d.device_code] && !p.transports.some(a => a.id === (p.freight[d.device_code] || {}).job);

// Fills the hold, the most urgent first
export function cargoLoad(open, supplies, placeInfo, priority = {}) {
  const l = {}; for (const r of [...M.RES].sort((a, b) => Math.max(0, priority[b] || 0) - Math.max(0, priority[a] || 0))) { const n = Math.min(placeInfo, Math.floor(open[r] || 0), Math.floor(supplies[r] || 0)); if (n > 0) { l[r] = n; placeInfo -= n; } }
  return l;
}
// What orders still bring to this place, and what other orders want to pick up there
export function incoming(p, place) { const m = {}; for (const a of p.transports) if (a.to === place) { plus(m, a.open); for (const f of Object.values(p.freight)) if (f.job === a.id && f.l) plus(m, f.l); } return m; }
export function free(p, inv, place) { const m = {}; for (const r of M.RES) m[r] = Math.max(0, Math.floor((inv[place] || {})[r] || 0) - p.transports.filter(a => a.from === place).reduce((s, a) => s + (a.open[r] || 0), 0)); return m; }

// A load for the base: first what the next print is missing, then the one after that and so on up to the goals. Empty if the flight is not worth it yet.
export function resupply(planner, s, from, placeInfo, storage = s.L.inv[from], own = null) {
  const p = planner.p, q = { transports: p.transports.filter(a => a !== own), freight: p.freight }, present = free(q, { [from]: storage }, from), k = incoming(q, s.here), levels = planner.levels(s), l = {}; let missing = {};
  let enablesPrint = false; // is the load enough for the next print to start?
  for (const [i, b] of levels.entries()) {
    missing = Object.fromEntries(M.RES.map(r => [r, Math.max(0, Math.ceil(b[r]) - (k[r] || 0))]));
    const rest = m => Object.fromEntries(M.RES.map(r => [r, (m[r] || 0) - (l[r] || 0)])); plus(l, cargoLoad(rest(missing), rest(present), placeInfo - amount(l), missing));
    if (!i) enablesPrint = amount(missing) > 0 && M.RES.every(r => (l[r] || 0) >= missing[r]);
  }
  const worthIt = enablesPrint || amount(l) >= Math.max(1, Math.min(placeInfo, amount(missing)) / 2); // half full, half of everything still missing, or enough for the next print
  if (!p.auto.gather) return worthIt ? l : {};
  // “consolidate”: the rest of the hold takes whatever else is there, starting with what the base has least of. Where drones are mining, more keeps coming, so without a need the flight waits for half a load.
  const rest = Object.fromEntries(M.RES.map(r => [r, (present[r] || 0) - (l[r] || 0)])), scarce = Object.fromEntries(M.RES.map(r => [r, 1e9 - (s.stock[r] || 0)])), all = plus({ ...l }, cargoLoad(rest, rest, placeInfo - amount(l), scarce));
  return worthIt || amount(all) >= (s.devices.some(d => d.mining && d.location === from) ? placeInfo / 2 : LOW) ? all : {};
}

// One step for each transporter: deliver, choose an order, fly there or load and set off
export async function runTransports(planner, s, now, priority) {
  const p = planner.p, all = freightersFirst(s.devices.filter(d => isTransporter(d) && move(d, s.devices))), storage = {}, loaded = new Set(), act = async (c, x, a) => { planner.movedAt[c] = now; await planner.sp.act('POST', '/devices/' + c, x, 'Transport from ' + a.from + ' to ' + a.to); };
  const fly = async (d, goal, a) => { planner.movedAt[d.device_code] = now; await act(move(d, s.devices).device_code, { command: 'travel', destination: goal }, a); };
  for (const c of Object.keys(p.freight)) { const f = p.freight[c]; if ([...s.devices, ...s.remote].some(d => d.device_code === c)) delete f.dismissed; else if (!s.present) delete f.dismissed; else if (now - (f.dismissed ??= now) > 600000) delete p.freight[c]; } // briefly not reported does not mean lost
  const release = c => { delete p.freight[c]; for (const a of p.transports) if (a.remote && a.codes.includes(c)) a.open = {}; };
  // A Cargo Vessel that is needed for something else by now, or the freighter of the shopping at Sol. Right after loading the device list may still show the hold empty: then it keeps its order, otherwise nobody would ever unload it.
  for (const d of s.devices) { const f = p.freight[d.device_code]; if (d.busy && !(holds(d) && f && f.l && !(d.cargo_used > 0) && now - f.t < 5 * MIN)) release(d.device_code); }
  const step = async d => {
    const c = d.device_code, z = move(d, s.devices); const held = d.worn || z.worn; /* stays for its repair (wear.js), but unloads before that */ if (d.travel || z.travel || (d.status !== 'idle' && !d.worn) || (z.status !== 'idle' && !z.worn) || p.pinned[c] || now - (planner.movedAt[c] || 0) < 8000 || (cradle(d) && carriedBy(p, c))) return;
    const f = p.freight[c]; let a = f && p.transports.find(x => x.id === f.job);
    if (d.cargo_used > 0) {
      if (!a && isStray(p, s, d)) { const since = (planner.strays ??= {})[c] ??= now; if (now - since < MIN) return; delete planner.strays[c]; planner.movedAt[c] = now; await planner.sp.act('POST', '/devices/' + c, { command: 'deposit_resources' }, 'It stood loaded at the base without an order'); delete p.freight[c]; return; }
      if (!a || !canReach(d, s.devices, a.to)) return; // loaded or detached by hand: do not touch
      if (holds(d) && grounded(p, d) && d.location === a.from) { await act(c, { command: 'deposit_resources' }, a); if (!a.remote) plus(a.open, f.l || {}); return release(c); } // it can’t fly, so the materials go back
      if (d.location !== a.to) { if (!held) await fly(d, a.to, a); return; }
      await act(c, { command: 'deposit_resources' }, a); plus(a.delivered, f.l || {}); delete p.freight[c]; a = null; if (cradle(d) || (p.jobs && p.jobs.seeks) || (p.quest && p.quest.seeks)) return; // whether it is needed for something else is decided anew, also for the station jobs
    }
    if (held) { delete p.freight[c]; return; }
    if (taken(p, s.devices, z.device_code) && d.location === carriedBy(p, z.device_code).home) { delete p.freight[c]; return; } // a drone is about to be attached to it
    if (largeLoad(p, z.device_code) && !(a && amount(a.open))) { delete p.freight[c]; return; } // the carrier is needed for something large
    const promised = x => [...s.devices, ...s.remote.filter(y => y.travel)].filter(y => isTransporter(y) && // those between the stars count too, although nobody can steer them there
       y.device_code !== c && (p.freight[y.device_code] || {}).job === x.id && !(y.cargo_used > 0) && !loaded.has(y.device_code)).reduce((n, y) => n + y.cargo_capacity, 0);
    if (!a || !amount(a.open) || !canReach(d, s.devices, a.from, a.to)) a = p.transports.find(x => amount(x.open) > promised(x) && (!x.codes || x.codes.includes(c)) && canReach(d, s.devices, x.from, x.to));
    if (!a) { delete p.freight[c]; return; }
    p.freight[c] = { job: a.id, l: null };
    if (d.location !== a.from) { await fly(d, a.from, a); return; }
    const here = storage[a.from] ||= { ...(s.L.inv[a.from] || {}) }; if (a.remote) a.open = resupply(planner, s, a.from, d.cargo_capacity, here, a); // demand and stock have changed since departure
    const l = cargoLoad(a.open, here, d.cargo_capacity, a.to === s.here ? priority : {});
    if (!amount(l)) { planner.decision('Transport from ' + a.from + ' to ' + a.to + ' ends early', a.remote ? 'Not enough is there yet' : 'Nothing is left there of ' + amounts(a.open)); a.open = {}; delete p.freight[c]; return; }
    await act(c, { command: 'collect_resources', resources: l }, a); loaded.add(c); Object.assign(p.freight[c], { l, t: now }); for (const r in l) { here[r] -= l[r]; a.open[r] -= l[r]; } planner.sp.save();
    await fly(d, a.to, a);
  };
  for (const d of all) {
    if (!cradle(d)) { await step(d); continue; } const c = d.device_code;
    // It is not known yet whether the server lets a Cargo Vessel fly without a replicant. After three refusals the others go on without it.
    try { await step(d); } catch (e) {
      if (planner.sp.outage() || e.status === 429 || grounded(p, d) || onlyPrints(e)) throw e; const k = (p.grounded ??= {})[c] = ((p.grounded || {})[c] || 0) + 1; planner.sp.save(); if (k < 3) throw e;
      if (!Object.values((p.freight[c] || {}).l || {}).some(n => n > 0)) release(c); planner.note('Cargo Vessel ' + c + ' takes no materials, the server refused three times: ' + e.message + '.' + (d.hosting_replicant ? '' : ' It tries again once a replicant lives in it.'));
    }
  }
  const finished = p.transports.filter(a => !amount(a.open) && !Object.values(p.freight).some(f => f.job === a.id));
  if (finished.length) { p.transports = p.transports.filter(a => !finished.includes(a)); for (const a of finished) if (!a.remote || amount(a.delivered)) planner.decision('Transport finished: ' + (amounts(a.delivered) || 'nothing') + ' brought from ' + a.from + ' to ' + a.to, a.gather ? 'All materials are gathered at your base' : a.remote ? 'The print list or your goals needed it' : 'The order is complete'); }
}

// --- Inputs ---
const FORM = /^(?:transport|bring|haul|carry|deliver)\s+(.+?)\s+from\s+(.+?)\s+to\s+(.+?)(?:\s+(?:with|using)\s+(.+))?$/i;
export function amountsFrom(text) {
  const t = text.trim().toLowerCase(); if (/^(all|everything)( (of )?(the )?(materials?|resources?|stock))?$/.test(t)) return 'everything';
  const out = {}; for (const x of t.split(/\s*,\s*(?:and\s+)?|\s+and\s+/)) { const m = x.match(/^(\d+|all)\s+(?:units? of\s+|the\s+)?([a-z]+)$/), r = m && M.RES.find(q => q.replace(/s$/, '') === m[2].replace(/s$/, '')); if (!r) return null; out[r] = m[1] === 'all' ? Infinity : Number(m[1]); }
  return out;
}
export function parseTransport(text) { const m = String(text).trim().replace(/[.!?]+$/, '').match(FORM), what = m && amountsFrom(m[1]); return what && [m[2], m[3]].every(o => o.split(/\s+/).length < 4) ? { what, from: m[2], to: m[3] } : null; }

// --- Requests by other species ---
// Devices a request asks for, as [{ type, n }]. The guide only shows an empty list, so a list of names, a list of objects and an object with numbers are all understood.
export function wanted(l) {
  const out = {}; for (const x of Array.isArray(l) ? l : Object.entries(l || {}).map(([type, n]) => ({ type, n: typeof n === 'object' ? 1 : n }))) { const own = typeof x === 'string' ? { type: x } : x || {}, type = own.device_type || own.type || own.name, n = Number(own.n ?? own.quantity ?? own.count ?? own.required ?? own.amount ?? 1) || 0; if (type && n > 0) out[type] = (out[type] || 0) + n; }
  return Object.entries(out).map(([type, n]) => ({ type, n }));
}
// Some requests can be met in several ways. One that only takes materials comes first; among those with devices requests.js picks one you can print.
export function learnRequest(p, g) {
  if (!g.designation || p.helpRequests[g.designation]) return; const l = [g.criteria || {}].flat().map(x => ({ needs: x.resources || {}, devices: wanted(x.devices) })), k = l.find(x => !x.devices.length) || l[0] || { needs: {}, devices: [] }, w = g.rewards || {};
  p.helpRequests[g.designation] = { place: g.location, title: g.title, ...k, ...(k.devices.length && l.length > 1 ? { options: l } : {}), reward: [amounts(w.resources || {}), w.xp ? w.xp + ' XP' : ''].filter(Boolean).join(' and '), settled: false };
}
export function learnRequests(p, events) {
  for (const e of events.slice().reverse()) {
    const b = e.payload || {}, g = e.event === 'event.discovered' ? b : (b.report || {}).location_event;
    if (g) learnRequest(p, g);
    if (e.event === 'event.completed' && p.helpRequests[b.designation]) p.helpRequests[b.designation].settled = true;
  }
}
export const missing = (h, inv) => { const m = {}; for (const r in h.needs) { const n = h.needs[r] - Math.floor((inv[h.place] || {})[r] || 0); if (n > 0) m[r] = n; } return m; };
// Devices the request still lacks: those of yours that stand at its place count, whichever replicant they belong to
export const standsAt = (h, d) => d.location === h.place && !d.travel && !d.stowed_in_device_code && !d.attached_to_device_code && h.devices.some(x => x.type === d.device_type);
export const missingDevices = (h, s) => h.devices.map(x => ({ type: x.type, n: x.n - [...s.devices, ...s.remote].filter(d => d.device_type === x.type && standsAt(h, d)).length })).filter(x => x.n > 0);
export const allThere = (h, s) => !amount(missing(h, s.L.inv)) && !missingDevices(h, s).length;
export const devicesText = l => l.map(x => x.n + ' ' + M.typeName(x.type) + (x.n === 1 ? '' : 's')).join(', ');
export const lacksText = (h, s) => [amounts(missing(h, s.L.inv)), devicesText(missingDevices(h, s))].filter(Boolean).join(' and '), needsText = h => [amounts(h.needs), devicesText(h.devices)].filter(Boolean).join(' and ');
// What waits there for the handover: no automation may take it away again
export const promised = (p, d) => Object.values(p.helpRequests).some(h => !h.settled && h.devices.length && standsAt(h, d));
// Promised handover: once vessel and material are there, exactly once
export const handOver = async (planner, s, id, h) => { const p = planner.p; await planner.sp.act('POST', '/locations/' + h.place + '/events/' + id, {}, h.auto ? '“' + h.title + '”: every request is met, as you wish' : 'You agreed to complete “' + h.title + '”'); h.settled = true; if (h.devices.length) planner.sp.expire(['devices']); if (p.assist === id) p.assist = null; p.dropped = p.dropped.filter(o => o !== h.place); planner.sp.save(); }; // the reward lies at that place and may be collected
export async function assist(planner, s) {
  const p = planner.p, id = p.assist, h = p.helpRequests[id]; if (!h || h.settled) { p.assist = null; planner.sp.save(); return; }
  if (s.rep.travel || s.place !== h.place || !allThere(h, s)) return;
  await handOver(planner, s, id, h); planner.note('“' + h.title + '” at ' + h.place + ' is completed.' + (h.reward ? ' You get ' + h.reward : ''));
}
// gone: the vessel of the plan is far away, so another one has to go, if there is one
export function requestTips(p, s, gone = false, handled = () => false) {
  const out = [], inv = s.L.inv, other = gone && others(s).find(e => !(p.helps || {})[e.code]);
  for (const [id, h] of Object.entries(p.helpRequests)) {
    if (h.settled || id === p.assist || Object.values(p.helps || {}).includes(id) || handled(p, id) || M.starOf(h.place) !== M.starOf(s.here)) continue;
    const who = '“' + h.title + '” at ' + h.place, f = missing(h, inv), reward = h.reward ? ' You get ' + h.reward + '.' : '';
    if (missingDevices(h, s).length) { out.push([id, who + ' asks for ' + needsText(h) + '. Type “auto help on” to have the devices printed and brought there.' + reward, null]); continue; }
    if (!amount(f) && gone) { out.push(other ? [id + '-fly', other.rep.name + ' can fly to ' + h.place + ' to complete “' + h.title + '”, the materials are there.' + reward, other.rep.name + ': complete ' + h.place] : [id + '-fly', 'The materials for ' + who + ' are there. A vessel has to fly there to complete it, once yours is back.' + reward, null]); continue; }
    if (!amount(f)) { out.push(s.place === h.place ? [id + '-ready', 'Complete ' + who + ', everything is there.' + reward, 'complete ' + h.place] : [id + '-fly', 'Fly to ' + h.place + ' to complete “' + h.title + '”, the materials are there.' + reward, 'travel to ' + h.place]); continue; }
    if (p.transports.some(a => a.to === h.place)) continue;
    const from = Object.keys(inv).find(o => { const m = free(p, inv, o); return o !== h.place && Object.keys(f).every(r => m[r] >= f[r]); }), hasTransporter = s.devices.some(d => isTransporter(d) && canReach(d, s.devices, ...(from ? [from] : []), h.place));
    out.push([id, who + ' asks for ' + amounts(f) + (from ? ', and ' + from + ' has it.' : '. No place of yours has all of it yet.') + reward + (from && !hasTransporter ? ' You need a Transport Drone first.' : ''), from && hasTransporter ? 'transport ' + M.RES.filter(r => f[r]).map(r => f[r] + ' ' + r).join(' and ') + ' from ' + from + ' to ' + h.place : null]);
  }
  return out;
}

// The same by another replicant with a vessel of its own (p.helps: its code → the request). As soon as the materials are there it flies there, hands them over and comes back to the base. Prints and a foothold it has not left for yet wait that long.
// “fly to HALPLON-4 to complete “Atmospheric Harvest””: names the place and the flight at once
export const GO_COMPLETE = /^(?:please\s+)?(?:fly|travel|go|head)\s+to\s+(\S+(?:\s+\S+)?)\s+(?:to|and)\s+(?:complete|fulfill?|resolve)\b(?:\s+(.+))?$/i;
export const canHelp = flies;
export function helping(p, s, c) {
  const h = p.helpRequests[(p.helps || {})[c]], e = s.all.find(x => x.code === c); if (!h || h.settled || !e || !allThere(h, s)) return false;
  const at = M.starOf(e.rep.location || (e.rep.travel || {}).final_destination || (e.rep.travel || {}).destination), away = [...ventures(p), p.scouting].some(o => o && (o.who || s.E.code) === c); return !away || [M.starOf(p.place || s.here), M.starOf(h.place)].includes(at); // what it has left for already comes first
}
export function helpStatus(p, s, c) {
  const h = p.helpRequests[p.helps[c]], { rep } = s.all.find(x => x.code === c), f = lacksText(h, s); if (f) return 'once ' + f + ' more ' + (/^1 [^,]*$/.test(f) && !/ and /.test(f) ? 'is' : 'are') + ' there';
  if (!helping(p, s, c)) return 'once it is back from ' + ((ventures(p).find(k => (k.who || s.E.code) === c) || {}).star || 'its tour');
  if (rep.travel) return (rep.travel.final_destination || rep.travel.destination) === h.place ? 'on its way there' : 'once it has arrived at ' + (rep.travel.final_destination || rep.travel.destination);
  return rep.printing ? 'once the ' + M.typeName(rep.printing.device_type) + ' on its vessel is printed' : rep.location === h.place ? 'next: hand the materials over' : 'next: fly to ' + h.place;
}
export async function helpOut(planner, s, now, gone = false) {
  const p = planner.p, sp = planner.sp, home = (c, h) => { if (p.place && p.place !== h.place && ![...ventures(p), p.scouting].some(o => o && (o.who || s.E.code) === c)) (p.departures ??= {})[c] = p.place; };
  for (const [c, id] of Object.entries(p.helps || {})) {
    const h = p.helpRequests[id], e = s.all.find(x => x.code === c), fly = async (goal, why) => { try { await sp.act('POST', '/replicants/' + c + '/travel', { destination: goal }, why); } finally { sp.expire(['replicant', 'devices']); } };
    if (h && h.settled && e && e.rep.location === h.place) home(c, h); // completed, only the reply was lost
    if (!h || h.settled || !e || (e === s.E && (gone || p.departure))) { delete p.helps[c]; sp.save(); continue; } // the vessel of the plan has other orders by now
    if (!helping(p, s, c) || e.rep.travel || !e.rep.location || e.rep.printing || (e.rep.print_queue || []).length || now - (planner.movedAt[c] || 0) < 9000) continue; planner.movedAt[c] = now;
    if (e.rep.location !== h.place) { await fly(h.place, (h.auto ? 'Every request is met, and the materials for “' + h.title + '” are at ' + h.place : 'You want “' + h.title + '” at ' + h.place + ' completed, and the materials are there')); planner.note(e.rep.name + ' flies to ' + h.place + ' to complete “' + h.title + '”'); continue; }
    await handOver(planner, s, id, h); delete p.helps[c]; home(c, h); sp.save();
    planner.note('“' + h.title + '” at ' + h.place + ' is completed by ' + e.rep.name + '.' + (h.reward ? ' You get ' + h.reward : ''));
  }
}
