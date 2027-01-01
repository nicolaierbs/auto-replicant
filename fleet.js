// Automation “auto vessels”: another vessel is printed when vessels are what holds things up, and only then. Something has to wait for a free one for an hour, and after everything on the print list the base still has to have the materials twice over.
// Every third one is a Cargo Vessel, the others are HEAVEN Vessels. An empty HEAVEN Vessel sets up nothing, so an Empty Replicant Matrix is printed along with it, and a replicant gets copied into it (replicate.js). One vessel at a time.
import * as M from './dashboard/model.js';
import { demand } from './planner.js';
import { amount, amounts, allThere, helping } from './transport.js';
import { nextDelivery, orders } from './delivery.js';
import { handled, helper, openRequests } from './requests.js';
import { candidates, due, pilot, room } from './next-foothold.js';
import { available } from './replicate.js';
import { needsVessel } from './divert.js';
import { shares, ventures } from './pilots.js';
import { away } from './sol.js';

const HOUR = 3600000, MATRIX = 'empty_replicant_matrix'; export const HEAVEN = 'heaven_vessel', CARGO = 'cargo_vessel';
const printed = (p, s, t) => p.prints.includes(t) || s.running.some(x => x.type === t) || s.printer.some(d => (d.waitingPrints || []).includes(t));
// The spare vessel at Sol is the way back from there. It does not count, as long as nobody lives in it.
const count = (p, s, t) => [...s.devices, ...s.remote].filter(d => d.device_type === t && (s.all.some(e => e.rep.hosted_device_code === d.device_code) || d.travel || M.starOf(d.location) === M.starOf(p.place || s.here) || t === CARGO)).length;
export const nextType = (p, s) => { const h = count(p, s, HEAVEN), c = count(p, s, CARGO); return c < Math.floor((h + c + 1) / 3) ? CARGO : HEAVEN; };

// What stands still only because no vessel is free: { key, what, cargo }. cargo: a Cargo Vessel would help, but no HEAVEN Vessel.
export function waiting(p, s, sp) {
  const out = []; for (const [id, h] of openRequests(p)) { // everything is there, and nobody can hand it over
    const who = Object.keys(p.helps || {}).find(c => p.helps[c] === id); if (!allThere(h, s) || p.assist === id || !(who || handled(p, id))) continue;
    if (who ? !helping(p, s, who) : !helper(p, s)) out.push({ key: 'request ' + id, what: '“' + h.title + '” at ' + h.place });
  }
  if (room(p, s) && !needsVessel(p, s) && !pilot(p, s)) { // more than two at once are never set up, so a third one does not lack a vessel
    const [q] = due(p, s), k = p.nextFoothold || (ventures(p).length && p.auto.footholds ? { auto: true } : null), x = q ? q.star : k ? (candidates(p, s, sp, !!k.auto).find(c => c.inReach) || {}).name : null; if (x) out.push({ key: 'foothold', what: 'The foothold at ' + x });
  }
  for (const a of orders(p)) if (!a.recall && (!a.beacon || a.what) && nextDelivery(p, s, a).busy) out.push({ key: 'delivery ' + a.star, what: 'The delivery to ' + a.star, cargo: true }); return out; // a beacon never goes in a Cargo Vessel
}
const parts = (p, s, t) => t === CARGO ? [CARGO] : [HEAVEN, MATRIX].filter(x => !available(p, s, x) && !printed(p, s, x));
const lacks = (p, s, l) => demand([...p.prints, ...l, ...l], s.costs, s.stock);
const under = (p, s) => p.clone ? p.clone.want || 'system_hub' : [HEAVEN, CARGO].find(t => printed(p, s, t));

export function fleetStatus(p, s, sp, since = {}, clock = String) {
  const t = nextType(p, s), l = parts(p, s, t), next = 'Next would be a ' + M.typeName(t) + (t === HEAVEN ? ' with a new replicant' : ''), now = under(p, s); if (now) return 'A ' + M.typeName(now) + (p.clone ? ' gets a replicant first' : ' is being printed or on the print list') + ', one at a time.';
  if (!shares(s)) return next + ', but your replicants don’t share devices. Type “share devices” first.'; const u = l.find(x => !s.costs[x]); if (u) return next + ', but you don’t have the blueprint of the ' + M.typeName(u) + ' yet.';
  const w = waiting(p, s, sp).filter(x => t === CARGO || !x.cargo), short = lacks(p, s, l); if (!w.length) return next + '. Nothing waits for a free vessel right now.';
  return next + '. ' + w.map(x => x.what + ' waits for a free vessel' + (since[x.key] ? ' since ' + clock(since[x.key]) : '')).join('. ') + '. ' + (amount(short) ? 'For twice the materials after the print list, your base lacks ' + amounts(short) + '.' : 'It is ordered once that has taken an hour.');
}

export function addVessels(planner, s, now) {
  const p = planner.p, sp = planner.sp; if (p.fleet && !printed(p, s, p.fleet)) { p.fleet = null; sp.save(); planner.vesselless = {}; return; }
  if (p.fleet || under(p, s) || away(p) || !shares(s)) { planner.vesselless = {}; return; } // the new one gets an hour to take over what is waiting
  const l = waiting(p, s, sp), old = planner.vesselless || {}, since = planner.vesselless = Object.fromEntries(l.map(x => [x.key, old[x.key] ?? now])), type = nextType(p, s), kit = parts(p, s, type);
  const x = l.find(x => (type === CARGO || !x.cargo) && now - since[x.key] >= HOUR); if (!x || kit.some(t => !s.costs[t]) || amount(lacks(p, s, kit))) return;
  p.prints.push(...kit); if (kit.includes(type)) p.fleet = type; if (type === HEAVEN) p.clone = { goal: null, want: HEAVEN, since: now, auto: true }; planner.vesselless = {}; sp.save();
  planner.decision((kit.length ? kit.map(t => (t === MATRIX ? 'an ' : 'a ') + M.typeName(t)).join(' and ').replace(/^a/, 'A') + (kit.length > 1 ? ' go' : ' goes') + ' on the print list' + (type === HEAVEN ? ', and ' : '') : '') + (type === HEAVEN ? (kit.length ? 'a' : 'A') + ' replicant will be copied into the new vessel' : ''), x.what + ' has been waiting for a free vessel for an hour, and your base has the materials' + (type === CARGO ? '. Every third vessel is a Cargo Vessel' : ''), 'auto vessels');
}
// “cancel replicate”, or taking such a vessel off the print list: the automation would order it again, so it goes off
export function callOffVessel(p, type = null) {
  const own = type ? p.fleet === type : !!(p.clone || {}).auto; if (!own) return ''; p.auto = { ...p.auto, vessels: false }; p.fleet = null; if ((p.clone || {}).auto) p.clone = null;
  return ' The automation for vessels is off now, type “auto vessels on” to switch it on again.';
}
