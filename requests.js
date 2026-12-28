// Automation “auto help”: every request by inhabitants is met. What is missing at the place is brought there, from the base first (transport.js), and as soon as everything is there a free vessel flies there, hands it over and comes back (helpOut).
// Requests that also ask for devices are only announced: the guide does not say what they look like, and none has come up yet. “cancel complete” leaves a request alone from then on (p.noHelp).
import * as M from './dashboard/model.js';
import { running } from './hub-move.js';
import { amount, amounts, free, incoming, missing, canHelp, isTransporter, interstellar } from './transport.js';
import { others, atBase, unitOf } from './pilots.js';
import { ready } from './next-foothold.js';

const MIN = 60000;
export const starsOf = s => new Set([...(s.present ? [M.starOf(s.here)] : []), ...s.devices.filter(d => /^(ftl_relay|system_hub)$/.test(d.device_type) && !d.travel && d.location && running(d)).map(d => M.starOf(d.location))]);
export const left = (p, id) => (p.noHelp || []).includes(id);
export const handled = (p, id) => !!p.auto.help && !left(p, id) && !p.helpRequests[id].devices.length;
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
  const own = e => [p.foothold, p.scouting].some(o => o && o.who === e.code) || (p.departures || {})[e.code] === p.place, l = others(s).filter(e => canHelp(e) && (p.shop || {}).who !== e.code && !(p.helps || {})[e.code] && (atBase(p, s, e) || own(e)));
  return l.find(e => atBase(p, s, e)) || (canHelp(s.E) && ready(p, s, s.E) ? s.E : null) || l[0] || null;
}
export function requestStatus(p, s, id) {
  const h = p.helpRequests[id], m = missing(h, s.L.inv), need = lacking(p, s, h); if (!amount(m)) return 'the materials are there, waits for a free vessel';
  if (!amount(need)) return amounts(m) + ' on the way there'; const from = sources(p, s, h, need), rest = Object.fromEntries(Object.entries(need).filter(([r]) => !Object.values(from).some(x => x[r])));
  return !starsOf(s).has(M.starOf(h.place)) ? 'waits for an FTL Relay in ' + M.starOf(h.place) : amount(rest) ? 'waits until one of your places has ' + amounts(rest) : 'next: bring ' + amounts(need) + ' there';
}
export const requestList = (p, s) => openRequests(p).filter(([id]) => handled(p, id) && p.assist !== id && !Object.values(p.helps || {}).includes(id)).map(([id, h]) => ({ id, title: h.title, place: h.place, text: requestStatus(p, s, id) }));

export async function meetRequests(planner, s, now, gone) {
  const p = planner.p, seen = planner.unsupplied ||= {}, fleet = [...s.devices, ...s.remote]; for (const id in seen) if ((p.helpRequests[id] || { settled: true }).settled) delete seen[id];
  for (const [id, h] of openRequests(p)) {
    if (left(p, id)) continue;
    if (h.devices.length) { if (!h.told) { h.told = true; planner.decision('“' + h.title + '” at ' + h.place + ' also asks for devices, so it is up to you. The message about it says which', 'Only requests for materials are met automatically', 'auto help'); } continue; }
    const need = lacking(p, s, h), star = M.starOf(h.place);
    if (amount(need)) { // right after unloading the stock is briefly out of date, so it has to be missing for a minute
      const able = fleet.some(d => isTransporter(d) && (interstellar(d, fleet) || (star === M.starOf(s.here) && M.starOf(d.location) === star))); if (!able || !starsOf(s).has(star) || now - (seen[id] ??= now) < MIN) continue;
      for (const [from, open] of Object.entries(sources(p, s, h, need))) { p.transports.push({ id: ++p.lastTransportId, from, to: h.place, open, delivered: {}, codes: null, help: id }); planner.decision(amounts(open) + ' will be brought from ' + from + ' to ' + h.place, '“' + h.title + '” asks for it, and every request is met', 'auto help'); delete seen[id]; }
      continue;
    }
    delete seen[id]; if (amount(missing(h, s.L.inv)) || Object.values(p.helps || {}).includes(id) || (p.assist === id && !gone)) continue;
    const e = helper(p, s); if (!e) continue; if (p.assist === id) p.assist = null; h.auto = true; (p.helps ??= {})[e.code] = id; delete (p.departures || {})[e.code]; planner.sp.save();
    planner.decision(unitOf(s, { who: e.code }).rep.name + ' will complete “' + h.title + '” at ' + h.place, 'The materials are there, and every request is met', 'auto help');
  }
}
// “cancel complete”: one request, or all that are open. What is loaded already still gets delivered.
export function leaveRequests(p, ids) {
  p.noHelp = [...new Set([...(p.noHelp || []).filter(id => p.helpRequests[id] && !p.helpRequests[id].settled), ...ids])];
  for (const a of p.transports) if (ids.includes(a.help)) a.open = {}; if (ids.includes(p.assist)) { if (p.departure === p.helpRequests[p.assist].place) p.departure = null; p.assist = null; } for (const c of Object.keys(p.helps || {})) if (ids.includes(p.helps[c])) delete p.helps[c];
}
