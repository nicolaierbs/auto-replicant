// The Defense tab: every asteroid the star maps know, what pushes it aside, and where the Propulsors are. From memory alone, the server is not asked for it.
import * as M from './dashboard/model.js';
import { pushes, belongs, loose, off, nextDivert, reserveView, ENOUGH, OVERDUE, SHARE } from './divert.js';
import { starsOf } from './requests.js';

const T = 'propulsor', HOUR = 3600000, code = d => d.device_code;

// Everything that ever was on its way, as the server showed it last. The star map is read every three hours, the asteroid itself every half hour while it gets diverted.
function seen(responses) {
  const l = new Map(), put = (o, star, t) => { const old = l.get(o.designation); if (o.object_type === 'incoming_asteroid' && (!old || t >= old.t)) l.set(o.designation, { ...o, star, t, eta: Date.parse(o.impact_eta) }); };
  for (const [k, { data, t }] of Object.entries(responses)) { if (!data || !k.startsWith('/locations/')) continue; const star = M.starOf(k.split('/')[2]); if (/^\/locations\/[^/-]+$/.test(k)) for (const o of data.system_objects || []) put(o, star, t); else if (/-OBJ-\d+$/.test(k) && data.object) put(data.object, star, t); }
  return [...l.values()];
}
// When it is off its course if they go on pushing like that, null if they don't manage it before the impact. The plan counts on the same share of the thrust.
export function clearAt(o, now) {
  const all = o.current_thrust_per_hour || 0, rest = o.required_strength * (o.impact_likelihood ?? 100) / 100 - all * Math.min(HOUR, Math.max(0, now - o.t)) / HOUR; if (!(all > 0) || !(o.required_strength > 0)) return null;
  const t = now + Math.max(0, rest) / (all * SHARE) * HOUR; return t < o.eta ? t : null;
}
// Why nobody pushes it. Systems a vessel only passed through are on the star maps too, but there nothing can be done and nothing of yours is at stake (state far)
function why(p, o, reach) {
  if ((p.tooLate || []).includes(o.designation)) return 'can’t be diverted in time'; if (!reach.has(o.star)) return 'no FTL Relay or System Hub of yours reaches it'; if ((p.noDivert || []).includes(o.designation)) return 'you leave it alone';
  return p.auto.divert ? 'gets its Propulsors in a moment' : '“auto asteroids” is off';
}
export function defense(p, s, responses, now) {
  const all = [...s.devices, ...s.remote].filter(d => d.device_type === T), known = seen(responses), reach = starsOf(s), orders = new Map(pushes(p).map(k => [k.object, k])), out = new Set(['diverted', 'impacted']), home = p.place || s.here;
  const coming = known.filter(o => !out.has(o.status) && (orders.has(o.designation) ? now - o.eta < OVERDUE : o.eta > now)); for (const k of orders.values()) if (!known.some(o => o.designation === k.object)) coming.push({ designation: k.object, impact_target: k.target, star: k.star, eta: k.eta, impact_likelihood: k.likelihood, status: k.status, t: now });
  const pushing = d => loose(d) && !off(d) && d.status !== 'reserved', list = coming.map(o => {
    const k = orders.get(o.designation), own = all.filter(d => belongs(p, d) === o.designation), there = own.filter(d => loose(d) && d.location === o.designation), likely = Math.round(o.impact_likelihood ?? 100), missed = o.status === 'off_target', safe = missed || likely <= ENOUGH;
    return { object: o.designation, star: o.star, target: o.impact_target, until: o.eta, size: o.mass_class || null, made: o.composition || null, likely, seen: o.t, pushing: there.filter(pushing).length, there: there.length, coming: own.length - there.length, open: k && !safe ? Math.max(0, k.count - own.length) : 0, clear: safe ? null : clearAt(o, now), state: safe ? 'safe' : k ? 'pushed' : reach.has(o.star) ? 'open' : 'far', text: k ? nextDivert(p, s, now, k).text : missed ? 'is off its course' : safe ? 'hardly likely to hit any more' : why(p, o, reach) };
  }).sort((a, b) => a.until - b.until);
  const cost = s.costs[T] || null, at = f => all.filter(f).length, target = d => belongs(p, d) || '';
  return { coming: list, past: known.filter(o => out.has(o.status) && reach.has(o.star)).sort((a, b) => b.eta - a.eta).map(o => ({ object: o.designation, star: o.star, target: o.impact_target, at: o.eta, size: o.mass_class || null, hit: o.status === 'impacted' })),
    propulsors: { total: all.length, pushing: at(d => /-OBJ-\d+$/.test(d.location || '') && pushing(d)), there: at(d => /-OBJ-\d+$/.test(d.location || '') && !pushing(d)), going: at(d => /-OBJ-\d+$/.test(target(d)) && !/-OBJ-\d+$/.test(d.location || '')), base: at(d => d.location === home && loose(d) && !target(d)), printing: s.running.filter(x => x.type === T).length, listed: p.prints.filter(t => t === T).length },
    reserve: reserveView(p, s, now), base: home, each: cost ? { cost, seconds: s.duration[T] || null, affordable: Math.min(...M.RES.filter(r => cost[r] > 0).map(r => Math.floor((s.stock[r] || 0) / cost[r]))) } : null };
}
