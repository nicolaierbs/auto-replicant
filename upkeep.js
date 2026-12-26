// Automation “auto upkeep”: keeps active System Hubs in shape. For that the server wants Structural and Carbon at the place of the hub and a Maintenance Drone on patrol in its system.
// The server sets the cost of a service when the hub is printed. It is learned from the device or from the first report (hub.maintained), until then the example from the docs applies.
import * as M from './dashboard/model.js';
import { free, canReach, incoming, amount, amounts, isTransporter, interstellar, move, largeLoad } from './transport.js';

const ASSUMED = { structural: 50, carbon: 25 }, TARGET = 4, REFILL_BELOW = 2, LOW = 10, DAY = 86400000, code = d => d.device_code; // Supplies for four services, refilled below two
// A hub on duty stands unfurled at an L4 or L5 point. One that is about to move only counts at its destination.
export const hubs = (p, s) => [...s.devices, ...s.remote].filter(d => d.device_type === 'system_hub' && /-L[45]$/.test(d.location || '') && !d.travel && !d.attached_to_device_code && !/^(compact|unfurl)/.test(d.status || '') && !(p.hubMove && !p.hubMove.finished && (!p.hubMove.hub || p.hubMove.hub === code(d))));
const numbers = x => { if (!x || typeof x !== 'object') return {}; if (Array.isArray(x)) return Object.fromEntries(x.filter(y => y && M.RES.includes(y.resource_type)).map(y => [y.resource_type, Number(y.quantity ?? y.amount ?? y.required) || 0])); if (M.RES.some(r => x[r] > 0)) return Object.fromEntries(M.RES.filter(r => x[r] > 0).map(r => [r, Number(x[r])])); return Object.values(x).map(numbers).find(amount) || {}; };
export const fromDevice = d => { for (const [k, v] of Object.entries(d || {})) if (/upkeep|maint/i.test(k)) { const m = numbers(v); if (amount(m)) return m; } return null; };
const learn = (k, m) => { k.amount = Object.fromEntries(M.RES.map(r => [r, Math.max(m[r] || 0, (k.amount || {})[r] || 0)]).filter(([, n]) => n > 0)); };
export function learnUpkeep(p, events) { for (const e of events) if (e.event === 'hub.maintained' && e.device_code) { const m = numbers((e.payload || {}).resources_consumed); if (amount(m)) learn(p.upkeep[e.device_code] ||= {}, m); } }

// State of a hub: cost of a service, supplies, patrol, and what is missing if something is
export const patrol = d => (d.ami_directive || {}).name === 'patrol' && !/paus|inactive|stopp/i.test(d.ami_directive_status || '');
export function upkeepStatus(p, s, h) {
  const k = p.upkeep[code(h)] || {}, per = k.amount || ASSUMED, present = s.L.inv[h.location] || {}, star = M.starOf(h.location), bots = [...s.devices, ...s.remote].filter(d => d.device_type === 'maintenance_drone' && !d.stowed_in_device_code && M.starOf(d.travel ? d.travel.destination : d.location) === star);
  return { per, present, known: !!k.amount, bots, patrol: bots.some(patrol), enough: Math.min(...Object.keys(per).map(r => Math.floor((present[r] || 0) / per[r]))) };
}

export async function maintain(planner, s, now) {
  const p = planner.p, places = hubs(p, s).map(h => h.location);
  for (const h of hubs(p, s)) {
    const k = p.upkeep[code(h)] ||= {}, m = fromDevice(h); if (m) learn(k, m); // the list may not show it, then ask the device itself once a day
    else if (!k.amount && now - (k.asked || 0) > DAY) { k.asked = now; const n = fromDevice(await planner.sp.get('/devices/' + code(h)).catch(() => null)); if (n) learn(k, n); }
    const l = upkeepStatus(p, s, h), place = h.location, star = M.starOf(place);
    if (!l.patrol) { // the drone the plan uses for repairs at the base stays free for that
      const d = l.bots.find(x => x.status === 'idle' && !x.travel && x.in_control_range !== false && !(s.bot && code(s.bot) === code(x)) && now - (planner.movedAt[code(x)] || 0) > 60000);
      if (d) { planner.movedAt[code(d)] = now; await planner.sp.act('POST', '/devices/' + code(d), { command: 'set_directive', directive: 'patrol' }, 'System Hub ' + code(h) + ' needs a Maintenance Drone on patrol in ' + star); planner.note(code(d) + ' patrols ' + star + ' and looks after System Hub ' + code(h)); }
    }
    const underway = incoming(p, place), onHand = r => (l.present[r] || 0) + (underway[r] || 0); if (Object.keys(l.per).every(r => onHand(r) >= REFILL_BELOW * l.per[r])) continue;
    const missing = Object.fromEntries(Object.keys(l.per).map(r => [r, Math.ceil(TARGET * l.per[r] - onHand(r))]).filter(([, n]) => n > 0)), urgent = Object.keys(l.per).some(r => onHand(r) < l.per[r]);
    // From where: wherever most of what is missing lies, with equal amounts in the same system. What the user has taken somewhere, or a request or another hub needs, stays.
    const sources = Object.keys(s.L.inv).filter(o => !places.includes(o) && (o === s.here || !p.dropped.includes(o)) && !Object.values(p.helpRequests).some(x => !x.settled && x.place === o)).map(o => { const f = free(p, s.L.inv, o); return { o, m: Object.fromEntries(Object.keys(missing).map(r => [r, Math.min(missing[r], f[r])]).filter(([, n]) => n > 0)) }; })
      .filter(q => amount(q.m) >= (urgent ? Math.min(LOW, amount(missing)) : amount(missing) / 2)).sort((a, b) => amount(b.m) - amount(a.m) || (M.starOf(b.o) === star) - (M.starOf(a.o) === star));
    for (const q of sources) {
      const w = s.devices.filter(d => { const z = move(d, s.devices); return isTransporter(d) && z && !p.pinned[code(d)] && !largeLoad(p, code(z)) && canReach(d, s.devices, q.o, place); }).sort((a, b) => interstellar(a, s.devices) - interstellar(b, s.devices) || !!p.freight[code(a)] - !!p.freight[code(b)] || b.cargo_capacity - a.cargo_capacity)[0]; if (!w) continue;
      p.transports.push({ id: ++p.lastTransportId, from: q.o, to: place, open: q.m, delivered: {}, codes: [code(w)], upkeep: true });
      planner.decision(amounts(q.m) + ' will be brought from ' + q.o + ' to System Hub ' + code(h), 'Its upkeep stock is below ' + REFILL_BELOW + ' services', 'auto upkeep'); break;
    }
  }
  // If nobody can drive any more, for example because the user took over the transporter, it is planned anew
  for (const a of p.transports) if (a.upkeep && !a.codes.some(c => (p.freight[c] || {}).job === a.id) && !a.codes.some(c => { const d = [...s.devices, ...s.remote].find(x => code(x) === c); return d && !p.pinned[c]; })) a.open = {};
}
// What the user has to solve
export function upkeepTips(p, s) {
  const out = []; for (const h of hubs(p, s)) {
    const l = upkeepStatus(p, s, h), star = M.starOf(h.location), who = 'System Hub ' + code(h) + ' at ' + h.location, capacity = h.operational_capacity, fresh = !l.bots.length || (star === M.starOf(s.here) && l.bots.length < 2);
    if (!l.patrol && (fresh || !p.auto.maintain)) out.push(['hub-patrol-' + code(h), who + ' needs a Maintenance Drone on patrol in ' + star + '.' + (fresh ? ' ' + (star === M.starOf(s.here) ? 'The one at your base repairs what the plan asks for.' : 'Take one there on board your vessel.') : ''), !fresh ? 'auto upkeep on' : s.devices.some(d => d.device_type === 'maintenance_drone' && s.bot && code(d) !== code(s.bot) && d.status === 'idle') || p.prints.includes('maintenance_drone') ? null : 'print maintenance drone']);
    if (!l.enough && !p.transports.some(a => a.to === h.location && a.upkeep)) out.push(['hub-stock-' + code(h), who + (capacity < 100 ? ' is at ' + Math.round(capacity) + '% and' : '') + ' has too little for its upkeep. One service takes ' + (l.known ? '' : 'about ') + amounts(l.per) + '.', p.auto.maintain ? null : 'auto upkeep on']);
  }
  return out;
}
