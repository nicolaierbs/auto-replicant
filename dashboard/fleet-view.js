// The fleet the way its tab shows it: every device once, with where it is and what it is up to, sorted into systems or kinds. Only data here, app.js draws it.
import { starOf, typeName } from './model.js';

// What a device is up to in a word, and the group it counts for
const DOING = [[/^mining/i, 'mining', 'work'], [/^search/i, 'searching', 'work'], [/^scan/i, 'scanning', 'work'], [/^keeps site/i, 'keeping sites open', 'work'], [/^keeps other/i, 'warding', 'work'], [/^out of/i, 'out of range', 'lost'], [/^travel/i, 'travelling', 'way'], [/^print/i, 'printing', 'work'], [/^(repair|being repaired)/i, 'repairing', 'work'], [/^coordinat/i, 'on patrol', 'work'], [/^relay/i, 'relaying', 'work'], [/^warding/i, 'warding', 'work'], [/^divert/i, 'pushing asteroids', 'work'], [/^(monitor|prospect)/i, 'monitoring', 'work'], [/^(on board|stowed|attached)/i, 'on board', 'aboard'], [/^reserved/i, 'reserved', 'idle'], [/^(idle|inactive|waits|waiting)/i, 'idle', 'idle']];
export const STATES = [['work', 'working'], ['idle', 'idle'], ['way', 'on the way'], ['aboard', 'on board'], ['lost', 'out of range'], ['worn', 'worn']];
export const WAY = 'On the way', WORN = 60;
const lower = s => String(s || '').toLowerCase();

// own: devices of the replicant on show as the server lists them, these can be given commands. more: all devices as the plan knows them.
export function devices(own, more = []) {
  const plan = new Map(more.map(j => [j.code, j])), mine = new Map(own.map(d => [d.device_code, d])), all = [...new Set([...mine.keys(), ...plan.keys()])].map(code => {
    const d = mine.get(code) || null, j = plan.get(code) || null, aboard = (j && j.aboard) || (d && (d.stowed_in_device_code || d.attached_to_device_code)) || null, trip = d && d.travel, to = (j && j.to) || (trip && (trip.final_destination || trip.destination)) || null;
    const now = j ? j.now.text : trip ? 'Travelling' : (d.status || '').replace(/_/g, ' '), [, doing, group] = (aboard && /^on board/.test(lower(now)) ? null : DOING.find(([re]) => re.test(now))) || (aboard ? [0, 'on board', 'aboard'] : [0, 'other', 'work']);
    return { code, type: d ? d.device_type : j.type, d, j, aboard, at: (j && j.at) || (d && d.location) || null, to, now, doing, group: /out of control range/.test(now) ? 'lost' : group, capacity: (j ? j.capacity : d.operational_capacity) ?? 100, from: (j && j.from) || '' };
  }), by = new Map(all.map(x => [x.code, x]));
  // What is aboard something is where its carrier is
  for (const x of all) { let c = x; for (let i = 0; i < 5 && c && c.aboard && by.has(c.aboard); i++) c = by.get(c.aboard); x.star = c.at ? starOf(c.at) : c.to || c.group === 'way' ? WAY : 'Unknown'; x.carrier = x.aboard && by.has(x.aboard) ? by.get(x.aboard) : null; }
  return all;
}
export const isIn = (x, state) => !state || (state === 'worn' ? x.capacity < WORN : x.group === state);
// Every word has to occur somewhere: code, kind, place, what it is doing, whose it is
export const matches = (x, find) => { const hay = lower([x.code, typeName(x.type), x.type, x.star, x.at, x.to, x.now, x.doing, x.from].join(' ')); return lower(find).split(/\s+/).filter(Boolean).every(w => hay.includes(w)); };
const tally = (l, f) => { const n = {}; for (const x of l) n[f(x)] = (n[f(x)] || 0) + 1; return n; };
// “10 working, 3 idle” for a system, “18 mining, 6 idle” for a kind
export const inShort = (l, fine) => { if (fine) return Object.entries(tally(l, x => x.doing)).sort((a, b) => (a[0] === 'other') - (b[0] === 'other') || b[1] - a[1]).map(([k, v]) => v + ' ' + k).join(', '); const n = tally(l, x => x.group); return STATES.filter(([k]) => n[k]).map(([k, t]) => n[k] + ' ' + t).join(', '); };
// Carriers first, what they carry right below them
function nested(l) {
  const out = [], shown = new Set(l.map(x => x.code)), done = new Set(), put = (x, depth) => { if (done.has(x.code)) return; done.add(x.code); out.push({ ...x, depth }); for (const y of l) if (y.aboard === x.code) put(y, depth + 1); };
  for (const x of l) if (!x.aboard || !shown.has(x.aboard)) put(x, 0); for (const x of l) put(x, 0); return out; // the last ones only if two name each other as carrier
}
// by: 'system' or 'kind'. The base comes first, then what is on the way, then the systems by name. Kinds: the largest first.
export function groups(all, { by = 'system', find = '', state = null, base = null } = {}) {
  const l = all.filter(x => isIn(x, state) && matches(x, find)), g = new Map(), key = x => by === 'kind' ? x.type : x.star; for (const x of l) g.has(key(x)) ? g.get(key(x)).push(x) : g.set(key(x), [x]);
  const size = tally(l, x => x.type), rank = k => k === base ? 0 : k === WAY ? 1 : k === 'Unknown' ? 3 : 2, order = by === 'kind' ? ([a, x], [b, y]) => y.length - x.length || a.localeCompare(b) : ([a], [b]) => rank(a) - rank(b) || a.localeCompare(b);
  return [...g].sort(order).map(([k, list]) => ({ key: k, title: by === 'kind' ? typeName(k) : k, list: nested([...list].sort((a, b) => size[b.type] - size[a.type] || a.type.localeCompare(b.type) || (a.at || '').localeCompare(b.at || ''))), text: inShort(list, by === 'kind'), worn: list.filter(x => x.capacity < WORN).length }));
}
