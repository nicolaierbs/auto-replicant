// The Terraforming tab: how the planet is doing that gets made fit for humans, and the ones that are done. From memory alone, the server is not asked for it.
import * as M from './dashboard/model.js';
import { ATTRIBUTES, HUMANS, TOOLS, inside, isGear, isMonitor, isRegulator } from './terraform-player.js';
import { finished, shape, view } from './terraform.js';

const KEYS = Object.keys(ATTRIBUTES), KEEPER = 'maintenance_drone', code = d => d.device_code, time = d => Date.parse((d.travel || {}).final_arrives_at || (d.travel || {}).arrives_at) || null, goal = d => (d.travel || {}).final_destination || (d.travel || {}).destination || null;
const kinds = l => Object.entries(l.reduce((o, d) => ({ ...o, [d.device_type]: (o[d.device_type] || 0) + 1 }), {})).map(([type, n]) => ({ type, n }));

// One reading: where it stands, where it has to be, what it does per report, and how long it takes until it is right if it goes on like that
function reading(k, i, { now, ranges, before, course, tick, flood }) {
  const range = ranges[k], value = now[k] ? now[k].value : before ? before[k] : null, delta = now[k] && Number.isFinite(now[k].delta) ? now[k].delta : null; if (!Number.isFinite(value)) return { key: k, value: null, range };
  const miss = value < range[0] ? range[0] - value : value > range[1] ? range[1] - value : 0, seen = course.map(x => x[i + 1]).filter(Number.isFinite);
  return { key: k, value, delta, range, before: before ? before[k] : null, right: !miss, low: miss > 0, eta: miss && delta && tick && Math.sign(delta) === Math.sign(miss) ? miss / delta * tick : null, least: seen.length ? Math.min(...seen) : null, most: seen.length ? Math.max(...seen) : null, flood: !!flood && k === 'hydrosphere' };
}
// The devices on the planet by kind, how hard they work, and what the first of them is there for
function crew(gear, run) {
  const by = new Map(); for (const d of gear) by.set(d.device_type, [...(by.get(d.device_type) || []), d]);
  return [...by].map(([type, l]) => {
    const runs = d => run && run.on ? !!run.on[code(d)] : /^(terraform|monitor|active|stabil|regulat)/.test(d.status || ''), on = l.filter(runs), set = d => ((run || {}).set || {})[code(d)] || [], back = on.some(d => set(d)[0] === 'decrease'), [moves, by1] = Object.entries(TOOLS[type] || {})[0] || [];
    return { type, n: l.length, on: on.length, share: TOOLS[type] ? on.reduce((a, d) => a + (set(d)[1] ?? 1), 0) / l.length : null, moves: moves || null, up: moves ? (by1 > 0) !== back : null, worn: Math.min(...l.map(d => d.operational_capacity ?? 100)) };
  }).sort((a, b) => (b.share !== null) - (a.share !== null) || b.on - a.on || (b.share || 0) - (a.share || 0) || a.type.localeCompare(b.type));
}
// What is done and what is still to come, each { text, done, now, until }. That everything was right once is done, how it is now show the readings.
const until = (d, carrier) => d && (time(d) || (carrier && time(carrier))) || null;
function steps(u, regulator, carrier, now, over) {
  const there = regulator && regulator.location === u.body && !regulator.travel && !regulator.attached_to_device_code, form = there ? shape(u, regulator, now) : null, open = there && form !== 'compact' && form !== 'changing', on = open && !!((u.run || {}).on || {})[code(regulator)], fold = regulator ? (u.folds || {})[code(regulator)] || {} : {};
  const l = [['Planet measured', !!u.x], ['Devices at work', !!(u.run && u.run.ticks)], ['Suits humans', !!u.right], ['Regulator printed', !!regulator], ['Regulator on site', !!there, until(regulator, carrier)], ['Regulator unfolded', !!open, there && fold.until > now ? fold.until : null], ['Locked for good', on && !!u.ending]].map(x => over ? [x[0], true] : x), next = l.findIndex(x => !x[1]);
  return l.map(([text, done, at], i) => ({ text, done, now: i === next, until: !done && at ? at : null }));
}
function one(w, p, s, sp, now) {
  const u = p.world && p.world.body === w.body ? p.world : null, over = u && finished(p), known = (sp.d.terraform || {})[w.body] || {}, r = known.payload || {}, a = r.attributes || {}, fleet = [...s.devices, ...s.remote], here = d => (d.location === w.body || ((over || !u) && d.location === M.starOf(w.body) && d.status === 'out_of_range')) && !d.travel && !d.attached_to_device_code && !d.stowed_in_device_code, before = (u || w).x || null, course = (known.course || {}).points || [], ranges = u ? u.range : HUMANS;
  const gear = fleet.filter(d => isGear(d) && here(d)), regulator = u ? fleet.find(d => u.codes.includes(code(d)) && isRegulator(d)) : null, planet = ((sp.d.responses['/locations/' + w.body] || {}).data || {}), q = planet.planet || planet.moon || {}, tick = u ? u.tick || null : null, all = known.t || before ? KEYS.map((k, i) => reading(k, i, { now: a, ranges, before, course, tick, flood: u && u.flood })) : [];
  const n = u ? view(p, s, sp) : null, on = c => fleet.filter(d => d.attached_to_device_code === c || d.stowed_in_device_code === c), lifts = u ? u.lifts.map(c => fleet.find(d => code(d) === c)).filter(Boolean) : [];
  return {
    body: w.body, star: M.starOf(w.body), by: (u || w).name || null, since: (u || w).since || null, done: u ? (over || {}).at || null : w.at || null, held: !!(u && u.held), ending: !!(u && u.ending), text: n ? n.text : null, until: n ? n.until || null : null, type: q.type || null, gravity: q.surface_gravity ?? null, moons: Array.isArray(planet.moons) ? planet.moons.length : null,
    ticks: u ? (u.run || {}).ticks || 0 : w.ticks || 0, tick, seen: known.t || null, right: all.filter(x => x.right).length, readings: all, course, warnings: (r.warnings || []).filter(x => typeof x === 'string').slice(0, 6), anomaly: r.anomaly && r.anomaly.label ? { label: String(r.anomaly.label), severity: r.anomaly.severity || null, ahead: r.anomaly.ticks_until ?? null } : null,
    steps: u ? steps(u, regulator, regulator && lifts.find(d => [regulator.attached_to_device_code, regulator.stowed_in_device_code].includes(code(d))), now, !!over) : [], crew: crew(gear, u && u.run), keepers: fleet.filter(d => d.device_type === KEEPER && M.starOf(d.location) === M.starOf(w.body)).length, watched: gear.some(isMonitor),
    lifts: lifts.map(d => ({ code: code(d), type: d.device_type, at: d.location || null, to: goal(d), until: time(d), load: kinds(on(code(d))) }))
  };
}
// The planet that is being worked on comes first, then the finished ones, the last one first
export function worlds(p, s, sp, now) { const l = [...(p.world ? [p.world] : []), ...[...(p.worlds || [])].reverse().filter(w => !p.world || w.body !== p.world.body)]; return l.filter((w, i) => l.findIndex(x => x.body === w.body) === i).map((w, i) => { const x = one(w, p, s, sp, now); return i ? { ...x, course: [], crew: [] } : x; }); }
