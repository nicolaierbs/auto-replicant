// A virtual planet for “Terraforming Training”, with the rules of the guide: devices, stacking, drift towards its own balance, chain reactions, small random changes. gain: how far the real devices are off the numbers in the guide.
import { ATTRIBUTES, HUMANS, TOOLS, inside, isGear, level } from '../../terraform-player.js';

const KEYS = Object.keys(ATTRIBUTES), fail = (status, text) => { throw Object.assign(new Error(text), { status }); }, LEAST = { temperature: 50 }, MOST = { temperature: 1200 };
export const random = seed => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 2 ** 32; };
const LOADOUT = { terraform_monitor: 1, atmospheric_regulator: 1, orbital_mirror: 3, orbital_shade: 3, cryo_disperser: 2, thermal_lance: 2, atmo_processor: 3, gas_separator: 3, filtration_array: 3, aquifer_tap: 3, bio_seeder: 2, harmonic_dampener: 1 };

export function planet(w, { who, seed = 1, tick = 20, gain = 1, hold = 1, strict = false, aboard = true, body = 'VIRTUA-3', silent = false, active = false, start = null, loadout = LOADOUT } = {}) {
  const r = random(seed), at = (lo, hi) => lo + r() * (hi - lo), hot = r() < .5, x = { temperature: hot ? at(320, 365) : at(215, 255), pressure: at(.3, 2), oxygen: at(6, 32), toxicity: at(10, 45), hydrosphere: at(12, 60), tectonic: at(8, 28), biosphere: at(31, 45), ...start };
  const v = { t0: w.t, scenario: 'terraforming_training_1', x, balance: { ...x }, pull: Object.fromEntries(KEYS.map(a => [a, at(.001, .003)])), body, dev: [], n: 0, mined: 0, printed: 0, stock: {}, maps: { VIRTUA: null }, scans: [], ticks: 0, right: 0, lockedAt: null, ended: null, next: w.t + tick * 1000, sent: 0, peak: 0, trace: [] };
  const dev = (type, more = {}) => { const d = { device_code: 'SIM' + String(++v.n).padStart(5, '0'), device_type: type, replicant_code: who, status: 'idle', location: body, stowed_in_device_code: null, features: [], ...more }; v.dev.push(d); return d; };
  v.ship = dev('heaven_vessel', { location: aboard ? body + '-L4' : body, stow_capacity: 40, hosting_replicant: { name: 'T-5', replicant_code: who }, print_queue: [] });
  for (const [type, n] of Object.entries(loadout)) for (let i = 0; i < n; i++) dev(type, { features: ['stow'], ...(aboard ? { stowed_in_device_code: v.ship.device_code, location: null, status: 'stowed' } : {}) });
  if (active) Object.assign(v.dev.find(d => d.device_type === 'terraform_monitor'), { on: true });
  const on = type => v.dev.filter(d => d.device_type === type && d.on), seeds = () => x.temperature > 200 && x.temperature < 350 && x.pressure > .3 && x.oxygen > 10 && x.toxicity < 20 && x.hydrosphere > 10;
  v.turn = () => {
    const d = Object.fromEntries(KEYS.map(a => [a, (v.balance[a] - x[a]) * v.pull[a] + (r() - .5) * .004 * (HUMANS[a][1] - HUMANS[a][0])])), devices = {};
    for (const type in TOOLS) { const l = on(type); if (type === 'bio_seeder' && !seeds()) continue; for (const y of l) { const f = y.strength * (y.reverse ? -1 : 1) * level(l.length) / l.length * gain; if (y.strength > 0) devices[y.device_code] = { device_type: type }; for (const a in TOOLS[type]) d[a] += TOOLS[type][a] * f; } }
    if (x.pressure > 10) d.temperature += 1; if (x.temperature > 373) d.hydrosphere -= 1.5; if (x.temperature < 200) d.hydrosphere -= .8; if (x.tectonic > 60) { d.toxicity += 1.5; d.temperature += .3; } if (x.toxicity > 30) d.biosphere -= .1; if (x.oxygen > 35) d.biosphere -= .3; if (x.hydrosphere > 90) { d.pressure += .03; d.tectonic -= .5; }
    const lock = v.dev.find(y => /regulator/.test(y.device_type) && y.on); if (lock) for (const a of KEYS) if (Math.abs(d[a]) < .01 * (HUMANS[a][1] - HUMANS[a][0])) d[a] = 0;
    for (const a of KEYS) { const y = Math.max(LEAST[a] || 0, Math.min(MOST[a] || 100, x[a] + d[a])); d[a] = y - x[a]; x[a] = y; }
    v.ticks++; const calm = !strict || KEYS.every(a => Math.abs(d[a]) <= .005 * (HUMANS[a][1] - HUMANS[a][0])), all = inside(x, HUMANS).length === 7; v.first ??= all ? v.ticks : undefined; v.right = lock && all && calm ? v.right + 1 : 0; if (v.right >= hold && !v.ended) v.ended = w.t;
    v.trace.push({ ...x }); return { body, attributes: Object.fromEntries(KEYS.map(a => [a, { value: Math.round(x[a] * 100) / 100, delta: Math.round(d[a] * 10000) / 10000 }])), effects: { devices }, warnings: [], anomaly: null };
  };
  v.step = () => { // one second
    if (v.ship.travel && Date.parse(v.ship.travel.arrives_at) <= w.t) { v.ship.location = v.ship.travel.destination; v.ship.travel = null; v.ship.status = 'idle'; } if (w.t < v.next || v.ended) return; v.next += tick * 1000; const report = v.turn(); if (silent || !v.dev.some(d => /monitor/.test(d.device_type) && d.on)) return;
    w.event({ id: 'tf' + ++v.sent, event: 'terraform.status', category: 'terraform', created_at: new Date(w.t).toISOString(), replicant_code: who, star: 'VIRTUA', location: body, payload: report });
  };
  v.locate = p => { const o = p.split('/')[2]; if (o === 'VIRTUA') return { planets: [{ designation: body }] }; if (o !== body) fail(404, 'Unknown location'); return { location: body, planet: Object.fromEntries(KEYS.map(a => [ATTRIBUTES[a], Math.round(x[a] * 100) / 100])) }; };
  v.command = (c, b) => {
    const d = v.dev.find(y => y.device_code === c) || fail(404, 'No device ' + c); if (b.command === 'deploy') { if (!d.stowed_in_device_code || v.ship.travel) fail(409, 'Cannot deploy'); d.stowed_in_device_code = null; d.location = v.ship.location; d.status = 'idle'; return {}; }
    if (d.stowed_in_device_code || d.location !== body || !isGear(d)) fail(409, 'Not at a planet'); if (b.command === 'activate') { if (d.on) fail(409, 'Already active'); d.on = true; d.strength ??= 1; return {}; } if (b.command === 'deactivate') { if (!d.on) fail(409, 'Not active'); d.on = false; return {}; } fail(400, 'Unknown command ' + b.command);
  };
  v.patch = (c, b) => { const d = v.dev.find(y => y.device_code === c) || fail(404, 'No device ' + c), s = b.configuration.settings; if (s.strength !== undefined) { if (!(s.strength >= 0 && s.strength <= 1)) fail(422, 'Strength'); d.strength = s.strength; } if (s.direction) d.reverse = s.direction === 'decrease'; v.patches = (v.patches || 0) + 1; return {}; };
  v.fly = to => { v.ship.travel = { destination: to, arrives_at: new Date(w.t + 30000).toISOString() }; v.ship.location = null; return v.ship.travel; };
  return v;
}
