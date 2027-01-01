// Automation “auto help”: every request by inhabitants is met. What is missing at the place is brought there, from the base first (transport.js), and as soon as everything is there a free vessel flies there, hands it over and comes back (helpOut).
// Requests from the second tier on also ask for devices, and the request itself unlocks their blueprints (guide). They get printed and delivered like an FTL Beacon (delivery.js, order with help). None has come up yet, so if the server refuses the delivery three times, it is up to the user.
// “cancel complete” leaves a request alone from then on (p.noHelp).
import * as M from './dashboard/model.js';
import { running } from './hub-move.js';
import { amount, amounts, free, incoming, missing, canHelp, isTransporter, interstellar, allThere, missingDevices, devicesText } from './transport.js';
import { orders, owed, everyDevice, carriers, aboard } from './delivery.js';
import { others, atBase, unitOf, ventures } from './pilots.js';
import { ready } from './next-foothold.js';
import { hunts } from './bill.js';

const MIN = 60000;
export const starsOf = s => new Set([...(s.present ? [M.starOf(s.here)] : []), ...s.devices.filter(d => /^(ftl_relay|system_hub)$/.test(d.device_type) && !d.travel && d.location && running(d)).map(d => M.starOf(d.location))]);
export const left = (p, id) => (p.noHelp || []).includes(id);
export const handled = (p, id) => !!p.auto.help && !left(p, id) && !p.helpRequests[id].stuck;
export const openRequests = p => Object.entries(p.helpRequests).filter(([, h]) => !h.settled);
// Still to be ordered: not there, and on no transporter's list
export function lacking(p, s, h) { const m = missing(h, s.L.inv), k = incoming(p, h.place); for (const r in m) if ((m[r] -= k[r] || 0) <= 0) delete m[r]; return m; }

// Where it comes from: one place that has everything, the base first, then the system of the request. Otherwise each material from a place that has enough of it. What nobody has enough of is left out for now.
export function sources(p, s, h, need) {
  const inv = s.L.inv, reach = starsOf(s), closed = new Set([h.place, ...openRequests(p).map(([, x]) => x.place), ...[...s.devices, ...s.remote].filter(d => d.device_type === 'system_hub').map(d => d.location)]);
  const places = Object.keys(inv).filter(o => !closed.has(o) && reach.has(M.starOf(o))).sort((a, b) => (b === s.here) - (a === s.here) || (M.starOf(b) === M.starOf(h.place)) - (M.starOf(a) === M.starOf(h.place))), stock = Object.fromEntries(places.map(o => [o, free(p, inv, o)])), out = {};
  const one = places.find(o => Object.keys(need).every(r => stock[o][r] >= need[r])); if (one) return { [one]: { ...need } };
  for (const r in need) { const o = places.find(x => stock[x][r] >= need[r]); if (o) (out[o] ||= {})[r] = need[r]; } return out;
}
// Who hands over: another replicant with a vessel first, so that the vessel of the plan stays free. It has to be at the base, on its way back there, or on a foothold or tour that it then finishes first. Whoever the user has sent elsewhere stays there.
export function helper(p, s) {
  const own = e => [...ventures(p), p.scouting].some(o => o && o.who === e.code) || (p.departures || {})[e.code] === p.place, l = others(s).filter(e => canHelp(e) && (p.shop || {}).who !== e.code && (p.sim || {}).who !== e.code && (p.jobs || {}).who !== e.code && (p.tour || {}).who !== e.code && (p.quest || {}).who !== e.code && (p.world || {}).who !== e.code && (p.study || {}).who !== e.code && !hunts(p, e.code) && !(p.helps || {})[e.code] && (atBase(p, s, e) || own(e)));
  return l.find(e => atBase(p, s, e)) || (canHelp(s.E) && ready(p, s, s.E) ? s.E : null) || l[0] || null;
}
export function requestStatus(p, s, id) {
  const h = p.helpRequests[id], m = missing(h, s.L.inv), need = lacking(p, s, h), things = missingDevices(h, s); if (allThere(h, s)) return (h.devices.length ? 'everything is' : 'the materials are') + ' there, waits for a free vessel';
  if (things.length) return devicesText(things) + (orders(p).some(a => a.help === id) ? ' to be printed and brought there' : things.every(x => s.costs[x.type]) ? ' to be ordered' : ', waits for the blueprint') + (amount(need) ? ', then ' + amounts(need) : amount(m) ? ', ' + amounts(m) + ' on the way' : '');
  if (!amount(need)) return amounts(m) + ' on the way there'; const from = sources(p, s, h, need), rest = Object.fromEntries(Object.entries(need).filter(([r]) => !Object.values(from).some(x => x[r])));
  return !starsOf(s).has(M.starOf(h.place)) ? 'waits for an FTL Relay in ' + M.starOf(h.place) : amount(rest) ? 'waits until one of your places has ' + amounts(rest) : 'next: bring ' + amounts(need) + ' there';
}
export const requestList = (p, s) => openRequests(p).filter(([id]) => handled(p, id) && p.assist !== id && !Object.values(p.helps || {}).includes(id)).map(([id, h]) => ({ id, title: h.title, place: h.place, text: requestStatus(p, s, id) }));

// The option whose devices you can print, the cheapest first. Without any it stays as it is, and the plan looks for the blueprint again.
const price = (s, x) => amount(x.needs) + x.devices.reduce((n, d) => n + (s.costs[d.type] ? amount(s.costs[d.type]) * d.n : Infinity), 0);
export function pickOption(s, h) { if (!h.options || h.chosen) return; const best = [...h.options].sort((a, b) => price(s, a) - price(s, b))[0]; if (price(s, best) < Infinity) Object.assign(h, { needs: best.needs, devices: best.devices, chosen: true }); }
// What the plan needs itself is never given away as a spare one, it gets printed for the request instead.
const OURS = /_drone$|^surge_|_vessel$|autofactory|system_hub|system_ward|observatory|hauler|freighter|controller|matrix|slingshot|ftl_relay|propulsor/;
// Ordered like an FTL Beacon: printed at the base, taken there on a Surge Plate and set down. One that lies unused at the base goes along instead.
async function orderDevices(planner, s, id, h, things, now) {
  const p = planner.p, home = p.place || s.place, taken = new Set(orders(p).flatMap(a => Object.keys(a.fetch || {}))), a = { star: h.place, goal: h.place, home, beacon: true, help: id, open: {}, fetch: {}, delivered: {}, carrier: null, borrowed: [], since: now };
  for (const { type, n } of things) { a.open[type] = n; if (!OURS.test(type)) for (const d of s.devices.filter(d => d.device_type === type && d.location === home && /^(idle|inactive)$/.test(d.status) && !d.travel && !d.stowed_in_device_code && !d.attached_to_device_code && !d.delivery && !d.busy && !p.pinned[d.device_code] && !taken.has(d.device_code)).slice(0, n)) a.fetch[d.device_code] = type; }
  p.delivery ? (p.deliveries ||= []).push(a) : p.delivery = a;
  for (const { type } of things) { const lacks = owed(p, everyDevice(s), type) - p.prints.filter(t => t === type).length - s.running.filter(x => x.type === type).length; for (let i = 0; i < lacks; i++) await planner.addPrint(type, M.RES.every(r => ((s.costs[type] || {})[r] || 0) <= (s.stock[r] || 0))); }
  planner.sp.save(); planner.decision(devicesText(things) + ' will go to ' + h.place, '“' + h.title + '” asks for ' + (things.length > 1 || things[0].n > 1 ? 'them' : 'it') + ', and every request is met', 'auto help');
}

export async function meetRequests(planner, s, now, gone) {
  const p = planner.p, seen = planner.unsupplied ||= {}, fleet = [...s.devices, ...s.remote]; for (const id in seen) if ((p.helpRequests[id.replace(/-devices$/, '')] || { settled: true }).settled) delete seen[id];
  for (const [id, h] of openRequests(p)) {
    if (left(p, id) || h.stuck) continue; pickOption(s, h); const need = lacking(p, s, h), star = M.starOf(h.place), things = missingDevices(h, s), order = orders(p).find(a => a.help === id);
    if (things.length && !order && starsOf(s).has(star)) { // a device just set down can be missing from the list for a moment, so a minute here too
      const unknown = things.filter(x => !s.costs[x.type]), key = id + '-devices'; if (unknown.length) { if (now - (h.asked || 0) >= 30 * MIN) { h.asked = now; planner.sp.expire(['blueprints']); planner.decision('“' + h.title + '” at ' + h.place + ' asks for ' + devicesText(unknown) + ', and the blueprint is not known yet', 'The plan looks for it every half hour', 'auto help'); } continue; }
      if (carriers(p, fleet, true).length && now - (seen[key] ??= now) >= MIN) { delete seen[key]; await orderDevices(planner, s, id, h, things, now); }
    }
    if (amount(need)) { // right after unloading the stock is briefly out of date, so it has to be missing for a minute
      const able = fleet.some(d => isTransporter(d) && (interstellar(d, fleet) || (star === M.starOf(s.here) && M.starOf(d.location) === star))); if (!able || !starsOf(s).has(star) || now - (seen[id] ??= now) < MIN) continue;
      for (const [from, open] of Object.entries(sources(p, s, h, need))) { p.transports.push({ id: ++p.lastTransportId, from, to: h.place, open, delivered: {}, codes: null, help: id }); planner.decision(amounts(open) + ' will be brought from ' + from + ' to ' + h.place, '“' + h.title + '” asks for it, and every request is met', 'auto help'); delete seen[id]; }
      continue;
    }
    delete seen[id]; if (!allThere(h, s) || Object.values(p.helps || {}).includes(id) || (p.assist === id && !gone)) continue;
    const e = helper(p, s); if (!e) continue; if (p.assist === id) p.assist = null; h.auto = true; (p.helps ??= {})[e.code] = id; delete (p.departures || {})[e.code]; planner.sp.save();
    planner.decision(unitOf(s, { who: e.code }).rep.name + ' will complete “' + h.title + '” at ' + h.place, (h.devices.length ? 'Everything is' : 'The materials are') + ' there, and every request is met', 'auto help');
  }
}
// “cancel complete”: one request, or all that are open. What is loaded already still gets delivered.
export function leaveRequests(p, ids, devices = []) {
  const off = orders(p).filter(a => ids.includes(a.help)); for (const d of off) { for (const t in d.open) d.open[t] = devices.filter(x => x.device_type === t && aboard(x, d.carrier)).length; d.fetch = {}; } const over = a => off.includes(a) && !a.carrier; p.deliveries = (p.deliveries || []).filter(a => !over(a)); if (p.delivery && over(p.delivery)) p.delivery = null;
  p.noHelp = [...new Set([...(p.noHelp || []).filter(id => p.helpRequests[id] && !p.helpRequests[id].settled), ...ids])];
  for (const a of p.transports) if (ids.includes(a.help)) a.open = {}; if (ids.includes(p.assist)) { if (p.departure === p.helpRequests[p.assist].place) p.departure = null; p.assist = null; } for (const c of Object.keys(p.helps || {})) if (ids.includes(p.helps[c])) delete p.helps[c];
}
