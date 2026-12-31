// Plays the simulation “Terraforming Training”: which device runs in which direction and how strongly, worked out from what the monitor reports. Asks nothing itself (simulate.js does), so it can be tested.
// The idea: every tick the monitor says where each attribute stands and how much it changed. What our own devices did to it is known, the rest comes from the planet itself. So the settings for the next tick are the ones that,
// together with that rest, bring every attribute as fast as possible just inside the range of the species, and hold it there. The Atmospheric Regulator is switched on the moment all of them are inside.
// Numbers from the guide. Where the game differs, the next tick shows it, and the settings correct themselves.
import { typeName } from './dashboard/model.js';

export const ATTRIBUTES = { temperature: 'surface_temp_k', pressure: 'atmo_pressure_atm', oxygen: 'atmo_o2_pct', toxicity: 'atmo_toxicity', hydrosphere: 'hydrosphere_pct', tectonic: 'tectonic_index', biosphere: 'biosphere_index' };
// Change per tick of one device at full strength
export const TOOLS = {
  orbital_mirror: { temperature: .15 }, thermal_lance: { temperature: .4, tectonic: .1, pressure: .02 }, orbital_shade: { temperature: -.15 }, cryo_disperser: { temperature: -.4, pressure: .05 }, atmo_processor: { pressure: .08, temperature: .03 },
  gas_separator: { oxygen: .5, toxicity: -.1 }, filtration_array: { toxicity: -.8, oxygen: .05, pressure: -.01 }, harmonic_dampener: { tectonic: -.5, pressure: -.02 }, aquifer_tap: { hydrosphere: .6, pressure: .02 }, bio_seeder: { biosphere: .3, oxygen: .1 }
};
const REVERSIBLE = ['atmo_processor', 'gas_separator', 'aquifer_tap'], NAMES = { oxygen: 'oxygen', temperature: 'surface temperature|temperature', pressure: 'atmospheric pressure|pressure', toxicity: 'toxicity', hydrosphere: 'hydrosphere', tectonic: 'tectonic(?: activity| index)?', biosphere: 'biosphere(?: index)?' };
export const HUMANS = { temperature: [270, 300], pressure: [.8, 1.2], oxygen: [18, 25], toxicity: [0, 5], hydrosphere: [40, 70], tectonic: [5, 30], biosphere: [30, 70] }; // GET /species on 2026-12-30
const KEYS = Object.keys(ATTRIBUTES), INSIDE = .25, SOON = 1.5, HOLD = 4, code = d => d.device_code, round = (x, n = 3) => Math.round(x * 10 ** n) / 10 ** n;
// The course of a planet for the dashboard: { every, points: [[time, seven readings in the order of ATTRIBUTES], …] }. Once it gets long, every second point goes and new ones lie twice as far apart, so it always reaches back to the first report.
export const POINTS = 240;
export function longer(course, t, attributes) {
  const c = course || { every: 0, points: [] }, last = c.points.at(-1); if (last && (t <= last[0] || t - last[0] < c.every * .9)) return c;
  c.points.push([t, ...KEYS.map(k => { const v = (attributes[k] || {}).value; return Number.isFinite(v) ? round(v) : null; })]);
  if (c.points.length > POINTS) { c.points = c.points.filter((_, i) => i % 2 === 0); const gaps = c.points.slice(1).map((x, i) => x[0] - c.points[i][0]).sort((a, b) => a - b); c.every = gaps[gaps.length >> 1]; } // the median, so that an outage counts for nothing
  return c;
}
export const isMonitor = d => /terraform\w*_monitor|^monitor/.test(d.device_type), isRegulator = d => /regulator/.test(d.device_type), isTool = d => d.device_type in TOOLS, isGear = d => isMonitor(d) || isRegulator(d) || isTool(d);

// The goal as the scenario words it: ranges it names itself count, then the species it names, otherwise Humans
export function goalOf(text, species = []) {
  const t = String(text || ''), named = species.find(x => x.environment && new RegExp('\\b' + String(x.name || x.species_key).replace(/s$/, '') + 's?\\b', 'i').test(t)) || species.find(x => x.species_key === 'humans'), range = {};
  for (const a of KEYS) { const m = t.match(new RegExp('(?:' + NAMES[a] + ')[^0-9.]{0,30}(\\d[\\d,]*(?:\\.\\d+)?)\\s*(?:K|atm|%)?\\s*(?:-|–|to|and)\\s*(\\d[\\d,]*(?:\\.\\d+)?)', 'i')), n = m && [m[1], m[2]].map(x => Number(x.replace(/,/g, ''))); range[a] = n && n[0] < n[1] ? n : ((named || {}).environment || {})[a] || HUMANS[a]; }
  return { species: named ? named.name : 'Humans', range, body: (t.match(/\bVIRT[A-Z]+-\d+(?:-\d+)?\b/) || [])[0] || null };
}
// What the map says about a planet or moon, in the same words as the monitor
export function conditions(planet) { const l = KEYS.map(a => [a, planet && planet[ATTRIBUTES[a]]]); return l.every(([, x]) => Number.isFinite(x)) ? Object.fromEntries(l) : null; }
export const inside = (x, range) => KEYS.filter(a => x[a] >= range[a][0] && x[a] <= range[a][1]);
// Stacking: n devices of a kind do together what 1 + ln n would do alone
export const level = n => n > 0 ? 1 + Math.log(n) : 0;
const seeds = x => x.temperature > 200 && x.temperature < 350 && x.pressure > .3 && x.oxygen > 10 && x.toxicity < 20 && x.hydrosphere > 10;
// About how many ticks a planet would take, to choose between several
export function effort(x, range, count) {
  return Math.max(...KEYS.map(a => { const miss = x[a] < range[a][0] ? range[a][0] - x[a] : x[a] > range[a][1] ? range[a][1] - x[a] : 0; if (!miss) return 0; const power = Object.entries(TOOLS).reduce((s, [t, e]) => s + (e[a] && (Math.sign(e[a]) === Math.sign(miss) || REVERSIBLE.includes(t)) ? Math.abs(e[a]) * level(count[t] || 0) : 0), 0); return power ? Math.abs(miss) / power : 1e6; }));
}
// How much each kind should do (in units of one device, negative: reversed), so that together with what happens anyway (base) the changes come as close as possible to those wanted. Bounded least squares, one after the other until it settles.
export function balance(count, base, want, range, x) {
  const kinds = Object.keys(count).filter(t => count[t] && (t !== 'bio_seeder' || seeds(x))), f = Object.fromEntries(kinds.map(t => [t, 0])), w = Object.fromEntries(KEYS.map(a => [a, 1 / (range[a][1] - range[a][0]) ** 2])), miss = Object.fromEntries(KEYS.map(a => [a, want[a] - base[a]]));
  for (let i = 0; i < 400; i++) for (const t of kinds) {
    const e = TOOLS[t], most = level(count[t]); let up = 0, down = 1e-7; for (const a in e) { up += w[a] * e[a] * (miss[a] + e[a] * f[t]); down += w[a] * e[a] * e[a]; }
    const next = Math.max(REVERSIBLE.includes(t) ? -most : 0, Math.min(most, up / down)); for (const a in e) miss[a] -= e[a] * (next - f[t]); f[t] = next;
  }
  return f;
}
export const effect = (f, x) => { const s = Object.fromEntries(KEYS.map(a => [a, 0])); for (const t in f) if (t !== 'bio_seeder' || seeds(x)) for (const a in TOOLS[t]) s[a] += TOOLS[t][a] * f[t]; return s; };

// One round. t is the memory of the training: { body, range, on: { code: true }, set: { code: [direction, strength] }, … }. v: { now, devices, report } with report { at, attributes: { temperature: { value, delta } }, effects }, null if there is no new one.
// Returns { text, acts }, each act { path, body, text, method, done } with done to be called once the server has taken it.
export function nextSettings(t, v) {
  const { now, devices, report } = v, acts = [], on = t.on ||= {}, set = t.set ||= {}, gear = devices.filter(d => isGear(d) && d.location === t.body && !d.stowed_in_device_code && !d.travel), monitor = gear.find(isMonitor), regulator = gear.find(isRegulator), tools = gear.filter(isTool);
  const tell = (d, body, text, done, method) => acts.push({ path: '/devices/' + code(d), body, text, done, ...(method ? { method } : {}) }), start = d => tell(d, { command: 'activate' }, 'switches on ' + typeName(d.device_type), () => { on[code(d)] = now; }), stop = d => tell(d, { command: 'deactivate' }, 'switches off ' + typeName(d.device_type), () => { delete on[code(d)]; });
  if (monitor && !on[code(monitor)]) start(monitor);
  if (!report) return { text: t.text || 'waits for the first report about ' + t.body, acts };
  const a = report.attributes, x = Object.fromEntries(KEYS.map(k => [k, Number((a[k] || {}).value ?? (t.x || {})[k] ?? 0)])), count = {}; for (const d of tools) count[d.device_type] = (count[d.device_type] || 0) + 1;
  t.ticks = (t.ticks || 0) + 1; t.x = x;
  // What is on but does nothing according to the monitor for two reports is off after all
  const seen = (report.effects || {}).devices; if (seen && Object.keys(seen).length) for (const d of tools) { const c = code(d), silent = on[c] && !seen[c] && (set[c] || [])[1] > .05 && (d.device_type !== 'bio_seeder' || seeds(x)); t.quiet ||= {}; t.quiet[c] = silent ? (t.quiet[c] || 0) + 1 : 0; if (t.quiet[c] >= 2) { delete on[c]; t.quiet[c] = 0; } }
  // What happens without our devices: the change just measured minus what they did, as they were really set
  // Small corrections (least) only once everything is right, because every one is a command.
  const ran = {}; for (const kind of Object.keys(count)) { const l = tools.filter(d => d.device_type === kind && on[code(d)]); ran[kind] = l.reduce((s, d) => s + ((set[code(d)] || [])[1] ?? 1) * ((set[code(d)] || [])[0] === 'decrease' ? -1 : 1), 0) * (l.length ? level(l.length) / l.length : 0); }
  const did = effect(ran, x), fine = inside(x, t.range), least = fine.length === KEYS.length ? .004 : .03; t.base ||= Object.fromEntries(KEYS.map(k => [k, 0])); for (const k of KEYS) { const d = (a[k] || {}).delta; if (Number.isFinite(d)) t.base[k] = d - did[k]; }
  // Without a regulator to come (t.holds) the planet has to be held for long: nothing changes as long as everything stays well inside for some ticks
  if (t.holds && !regulator && fine.length === KEYS.length && KEYS.every(k => { const [lo, hi] = t.range[k], y = x[k] + HOLD * ((a[k] || {}).delta || 0), edge = (hi - lo) * INSIDE / 2; return y > lo + edge && y < hi - edge; })) { t.text = t.body + ', tick ' + t.ticks + ': everything right'; return { text: t.text, acts }; }
  const want = {}; for (const k of KEYS) { const [lo, hi] = t.range[k], edge = (hi - lo) * INSIDE, goal = Math.max(lo + edge, Math.min(hi - edge, x[k])); want[k] = (goal - x[k]) / SOON; }
  const plan = balance(count, t.base, want, t.range, x);
  for (const kind of Object.keys(count)) {
    const l = tools.filter(d => d.device_type === kind).sort((p, q) => !!on[code(q)] - !!on[code(p)] || code(p).localeCompare(code(q))), f = plan[kind] || 0, need = Math.abs(f), dir = f < 0 ? 'decrease' : 'increase'; if (need < .004) { for (const d of l) if (on[code(d)]) stop(d); continue; }
    let m = 1; while (m < l.length && level(m) < need - 1e-9) m++; let rest = need * m / level(m); // as few as possible, all at full strength but the last one, so that only that one changes from tick to tick
    l.forEach((d, i) => {
      const c = code(d); if (i >= m) { if (on[c]) stop(d); return; } const s = round(Math.max(0, Math.min(1, rest))); rest -= s; const [dir0, s0] = set[c] || [];
      if (dir0 !== dir || Math.abs((s0 ?? -1) - s) >= least) tell(d, { configuration: { settings: { ...(REVERSIBLE.includes(kind) ? { direction: dir } : {}), strength: s } } }, 'sets ' + typeName(kind) + ' to ' + Math.round(s * 100) + '%' + (REVERSIBLE.includes(kind) ? ', ' + dir : ''), () => { set[c] = [dir, s]; }, 'PATCH');
      if (!on[c]) start(d);
    });
  }
  // All inside: lock it. If that doesn’t end the run, the changes were probably still too big, so it is switched on once more when they are small.
  const calm = KEYS.every(k => Math.abs((a[k] || {}).delta || 0) <= (t.range[k][1] - t.range[k][0]) * .005);
  if (regulator && fine.length === KEYS.length) { const c = code(regulator); if (!on[c]) { start(regulator); t.locked = t.ticks; } else if (calm && t.ticks - (t.locked || 0) >= 4) { stop(regulator); t.locked = t.ticks; } }
  const off = KEYS.filter(k => !fine.includes(k)); t.text = t.body + ', tick ' + t.ticks + ': ' + (off.length ? fine.length + ' of 7 right, ' + off.map(k => k + ' ' + round(x[k], 2) + ' → ' + (x[k] < t.range[k][0] ? t.range[k][0] : t.range[k][1])).join(', ') : 'everything right' + (regulator && on[code(regulator)] ? ', the regulator is on' : ''));
  return { text: t.text, acts };
}
