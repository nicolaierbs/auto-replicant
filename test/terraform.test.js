// “Terraforming Training”: the settings of the devices, and the way from entering to the finished planet against a virtual one
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HUMANS, balance, conditions, effect, effort, goalOf, inside, level } from '../terraform-player.js';
import { playRound } from '../simulate.js';
import { planet } from './stand-in/planet.js';

const FIVE = '55555555', iso = t => new Date(t).toISOString(), SPECIES = [{ species_key: 'drafel', name: 'Drafel', environment: { temperature: [265, 310] } }, { species_key: 'humans', name: 'Humans', environment: HUMANS }];
export async function play(o = {}, hours = 6) {
  const w = { t: Date.parse('2026-01-01T10:00:00Z'), event: e => sp.simEvents.unshift(e), reads: 0, log: [], commands: 0 }, v = planet(w, { who: FIVE, ...o }), offer = { code: 'terraforming_training_1', name: 'Terraforming Training', description: 'Make a planet fit for Humans', long: o.text || '', n: 1, hours: 200 };
  const sp = { simEvents: [], now: () => w.t, outage: () => null, save() {}, expire() {}, costsNow: () => ({}), get: async () => ({ entries: [] }), peek: async p => {
    w.reads++; if (p.startsWith('/devices?')) return { devices: v.ended ? [] : structuredClone(v.dev) }; if (p === '/species') return { species: SPECIES }; if (p.startsWith('/replicants/')) return { stars: [] };
    if (p === '/accounts/simulations') return { simulations: [{ id: 7, scenario_code: offer.code, completed_at: v.ended ? iso(v.ended) : null, score_seconds: v.ended ? Math.round((v.ended - v.t0) / 1000) : null, started_at: iso(v.t0) }] }; return v.locate(p); },
  act: async (method, p, b) => { w.commands++; const c = (p.match(/^\/devices\/(\w+)$/) || [])[1]; if (o.refuse) { const e = o.refuse(p, b); if (e) throw e; } if (/\/scan$/.test(p)) return v.locate('/locations/VIRTUA'); if (/\/travel$/.test(p)) return v.fly(b.destination); return method === 'PATCH' ? v.patch(c, b) : v.command(c, b); } };
  const run = { id: 7, scenario: offer.code, kind: 'terraform', target: 0, who: FIVE, ship: v.ship.device_code, star: 'VIRTUA', since: w.t, hours: 200, real: { rep: { name: 'T-5' }, devices: [] }, stars: [{ star: 'VIRTUA', pos: {} }], maps: {}, used: [], stock: {}, totals: {}, no: {}, dry: {}, turned: {}, log: [] };
  const planner = { sp, p: { on: true, sim: { who: FIVE, name: 'T-5', site: 'X', list: [offer.code], offers: [offer], done: [], run } }, decision: t => w.log.push(t) };
  while (planner.p.sim.run && w.t - v.t0 < hours * 3600e3) { for (let i = 0; i < 5; i++) { w.t += 1000; v.step(); } await playRound(planner); }
  return { w, v, planner, run, minutes: v.ended ? (v.ended - v.t0) / 60000 : null };
}

test('reads the goal from the words of the scenario', () => {
  assert.deepEqual(goalOf('Terraform VIRTFOO-3 so that the Humans can live there', SPECIES), { species: 'Humans', range: HUMANS, body: 'VIRTFOO-3' }); assert.deepEqual(goalOf('a home for the Drafel', SPECIES).range.temperature, [265, 310]);
  const g = goalOf('Reach a surface temperature of 280 - 295 K, oxygen between 19 and 21 % and a pressure of 0.9–1.1 atm').range; assert.deepEqual([g.temperature, g.oxygen, g.pressure, g.biosphere], [[280, 295], [19, 21], [.9, 1.1], HUMANS.biosphere]);
  assert.equal(conditions({ surface_temp_k: 280 }), null); assert.equal(conditions(null), null);
});

test('works out settings that bring what is wanted, and never more than the devices can do', () => {
  const zero = Object.fromEntries(Object.keys(HUMANS).map(a => [a, 0])), x = { temperature: 290, pressure: 1, oxygen: 20, toxicity: 3, hydrosphere: 50, tectonic: 15, biosphere: 40 }, count = { orbital_mirror: 3, orbital_shade: 3, atmo_processor: 3, gas_separator: 3, filtration_array: 3, aquifer_tap: 3 };
  const want = { ...zero, temperature: -.1, oxygen: -.2, toxicity: -.3, hydrosphere: .4, pressure: .05 }, got = effect(balance(count, zero, want, HUMANS, x), x); for (const a in want) assert.ok(Math.abs(got[a] - want[a]) < .01, a + ' changes by ' + got[a]);
  const f = balance(count, zero, { ...zero, temperature: -50 }, HUMANS, x); assert.ok(Math.abs(f.orbital_shade - level(3)) < 1e-6, 'everything it has'); assert.equal(f.orbital_mirror, 0, 'nothing works against it');
  assert.ok(balance({ bio_seeder: 2 }, zero, { ...zero, biosphere: 1 }, HUMANS, { ...x, toxicity: 40 }).bio_seeder === undefined, 'seeds only where something can grow'); assert.equal(effort(x, HUMANS, count), 0); assert.ok(effort({ ...x, temperature: 400 }, HUMANS, count) > effort({ ...x, temperature: 330 }, HUMANS, count));
});

test('makes planets of all kinds fit, also where the devices work otherwise than the guide says', async () => {
  for (const o of [{ seed: 1 }, { seed: 2, aboard: false }, { seed: 3, gain: .7 }, { seed: 4, gain: 1.4 }, { seed: 5, tick: 60, hold: 3 }, { seed: 6, strict: true, hold: 2 }, { seed: 7, tick: 8 }]) {
    const { w, v, planner, minutes } = await play(o); assert.ok(minutes, JSON.stringify(o) + ' does not get there: ' + JSON.stringify(v.x)); assert.ok(w.log.some(t => /finished “Terraforming Training” in .*unlocks/.test(t)), w.log.join('\n')); assert.deepEqual(planner.p.sim.list, []);
    assert.ok(v.ticks - v.first <= 8 + 2 * (o.hold || 1) + (o.strict ? 20 : 0), JSON.stringify(o) + ': right after ' + v.first + ' ticks, over after ' + v.ticks); assert.ok(w.reads / ((w.t - v.t0) / 60000) < 16, 'few requests');
  }
});

test('goes on without reports of the monitor, by what the map says', async () => { const { v, minutes } = await play({ seed: 1, silent: true }, 12); assert.ok(minutes, JSON.stringify(v.x)); });

test('a server that refuses everything gets few commands, and what is on already counts as on', async () => {
  const { w, v, minutes } = await play({ seed: 1, refuse: () => Object.assign(new Error('Not allowed'), { status: 403 }) }, 2); assert.equal(minutes, null); assert.ok(w.commands < 200, w.commands + ' commands in two hours'); assert.equal(v.patches, undefined);
  const on = await play({ seed: 1, aboard: false, active: true }); assert.ok(on.minutes, 'the monitor was on from the start'); assert.ok(!on.w.log.some(t => /refused/.test(t)));
});

test('a refused command is tried again and noted', async () => {
  let n = 0; const { w, minutes } = await play({ seed: 1, refuse: (p, b) => b.command === 'activate' && ++n <= 40 ? Object.assign(new Error('Device is warming up'), { status: 409 }) : null }); assert.ok(minutes); assert.ok(w.log.some(t => /refused “switches on [\w ]+”: Device is warming up/.test(t)), w.log.join('\n'));
});
