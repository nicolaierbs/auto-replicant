// Tests for the order that makes a real planet fit for humans (terraform.js) and for a research trip of another replicant (study.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { terraform, worldCommand, joins, extra, slowest, factoryOnly, BASIC } from '../terraform.js';
import { goStudying, studyCommand } from '../study.js';
import { HUMANS, TOOLS, inside } from '../terraform-player.js';
import { Store } from '../store.js';
import { planet } from './stand-in/planet.js';

const HOME = 'HOME-BELT-1', BODY = 'DORA-3', ME = '11111111', FIVE = '55555555', SHIP = '5555AAAA', starOf = x => (x || '').split('-')[0], fail = (status, text) => { throw Object.assign(new Error(text), { status }); };
const BARREN = { temperature: 225, pressure: .1, oxygen: 1, toxicity: 25, hydrosphere: 0, tectonic: 12, biosphere: 0 }, RECIPE = { aquifer_tap: 1, atmo_processor: 1, bio_seeder: 1, filtration_array: 1, gas_separator: 1, orbital_mirror: 1, orbital_shade: 1, processing_array: 1 };
const kindOf = t => t === 'surge_carrier' ? { features: ['surge', 'cruise', 'attach'], attach_capacity: 9 } : t === 'surge_platform' ? { features: ['surge', 'cruise', 'attach'], attach_capacity: 4 } : t === 'survey_drone' ? { features: ['cruise', 'survey', 'stow'] } : { features: ['cruise', 'terraform'] };

// A base with two Autofactories, and far away a planet that changes with every tick. Only what is in the system of the pilot can be steered out there.
function world({ start = BARREN, seed = 1, tick = 600, array = false, refuse = () => false, there = true, platforms = 1, keeper = true, stock = 60000, silent = false } = {}) {
  const costs = Object.fromEntries([...Object.keys(TOOLS).filter(t => t !== 'harmonic_dampener'), 'terraform_monitor', 'survey_drone', 'surge_carrier', 'atmospheric_regulator', 'maintenance_drone', ...(array ? ['processing_array'] : [])].map(t => [t, { structural: 1000, volatiles: t === 'survey_drone' ? 0 : 500 }]));
  const w = { t: 1e12, post: [], n: 0, prints: [], running: [], reads: 0, at: there ? 'DORA-OBJ-1' : HOME, flight: null, stock: { structural: stock * 3, conductive: stock, silicates: stock, carbon: stock, rares: stock, volatiles: stock }, event: e => sp.d.reports.push(e) }, v = planet(w, { who: FIVE, body: BODY, seed, tick, start, loadout: {}, silent }); v.dev.length = 0;
  const dev = (type, x = {}) => { const d = { device_code: 'AB' + String(++w.n).padStart(6, '0'), device_type: type, replicant_code: ME, status: 'idle', location: HOME, stowed_in_device_code: null, attached_to_device_code: null, travel: null, ...kindOf(type), ...x }; w.dev.push(d); return d; }; w.dev = []; for (let i = 0; i < platforms; i++) dev('surge_platform'); dev('survey_drone', { stays: true }); dev('survey_drone'); if (keeper) dev('maintenance_drone', { location: 'DORA-1' }); w.make = dev;
  const p = { on: true, place: HOME, prints: w.prints, pinned: {}, freight: {}, departures: {}, repairs: [], deliveries: [], observatories: [], world: null, study: null }, on = c => w.dev.filter(d => d.attached_to_device_code === c), fly = (a, b) => ({ destination: b, arrives_at: new Date(w.t + (starOf(a) === starOf(b) ? 60000 : 5000000)).toISOString() });
  const store = new Store({ get: async () => ({}) }, '/dev/null/none', () => w.t); store.save = () => {}; const sp = { d: { responses: {}, reports: [], terraform: store.d.terraform ||= {} }, now: () => w.t, save() {}, expire() {}, costsNow: () => ({ atmospheric_regulator: RECIPE }), get: async path => { w.reads++; const o = path.split('/')[2]; return o === BODY ? { location: BODY, planet: { type: 'terrestrial', scanned: !!w.scanned, ...(w.scanned ? v.locate(path).planet : {}) } } : o === 'DORA-4' ? { planet: { type: 'gas giant' } } : /stars/.test(path) && /NOWHERE/.test(path) ? fail(404, 'no') : w.answer ? w.answer(path) : {}; },
    act: async (method, path, b = {}) => {
      const [, kind, c, what] = path.split('/'), d = w.dev.find(x => x.device_code === c); if (refuse(path, b, w)) { w.post.push('refused'); fail(400, 'No'); } w.post.push([d ? d.device_type : kind, b.command || (b.configuration ? 'set' : what), b.destination || ''].join(' ').trim());
      if (kind === 'replicants') { if (b.destination) { w.flight = fly(w.at, b.destination); w.at = null; } return {}; } if (what === 'research') return w.study ? w.study(path) : {};
      assert.ok(starOf(d.location) === 'HOME' || starOf(d.location) === starOf(w.at), 'only what is in the same system can be steered'); assert.ok(!d.travel); if (method === 'PATCH') return v.patch(c, b);
      if (b.command === 'attach') { const x = w.dev.find(y => y.device_code === b.device); assert.equal(x.location, d.location); assert.ok(!x.attached_to_device_code); assert.ok(on(c).length < d.attach_capacity, 'no more than fit'); x.attached_to_device_code = c; } else if (b.command === 'detach') for (const x of on(c)) { x.attached_to_device_code = null; x.location = d.location; if (/terraform|regul/.test(x.device_type) || x.device_type in TOOLS) v.dev.push(x); }
      else if (b.destination) { assert.ok(!d.attached_to_device_code); assert.ok(starOf(b.destination) === starOf(d.location) || d.features.includes('surge')); d.travel = fly(d.location, b.destination); for (const x of [d, ...on(c)]) Object.assign(x, { location: null, status: 'travelling' }); } else if (b.command === 'scan') Object.assign(d, { status: 'scanning', done: w.t + 300000 }); else if (b.command === 'set_directive') d.status = 'patrolling'; else return v.command(c, b); return {};
    } };
  const planner = { p, sp, movedAt: {}, log: [], decision(t) { this.log.push(t); }, note(t) { this.log.push(t); }, addPrint: async t => { w.prints.push(t); } };
  const state = () => { const rep = (name, x) => ({ name, printing: null, print_queue: [], travel: null, ...x }), E = { code: ME, rep: rep('T-1', { location: HOME }), host: { device_type: 'heaven_vessel' } }, all = [E, { code: FIVE, rep: rep('T-5', { hosted_device_code: SHIP, location: w.at, travel: w.flight }), host: { device_code: SHIP, device_type: 'racing_vessel' } }];
    const l = w.dev.map(d => ({ ...d, status: joins(p, d) && d.status === 'idle' ? 'reserved' : d.status, ...(joins(p, d) ? { kept: true, busy: true } : {}), in_control_range: !!d.location && (starOf(d.location) === 'HOME' || starOf(d.location) === starOf(w.at)) })); return { all, E, rep: E.rep, place: HOME, here: HOME, devices: l.filter(d => d.in_control_range), remote: l.filter(d => !d.in_control_range), running: w.running, printer: [{ factory: true, waitingPrints: [] }], costs, duration: {}, stock: w.stock, L: { inv: {}, plans: [] } }; };
  const tell = (text, ok, who, s = state()) => worldCommand(text, { sp, planner, s, who: s.all.find(e => e.code === who) || null, ok, pausedNote: '', clock: () => '12:00' }), research = (text, who = FIVE, s = state()) => studyCommand(text, { sp, planner, s, who: s.all.find(e => e.code === who) || null, pausedNote: '' });
  const step = async () => {
    for (let i = 0; i < 30; i++) { w.t += 1000; v.step(); } if (w.flight && Date.parse(w.flight.arrives_at) <= w.t) { w.at = w.flight.destination; w.flight = null; }
    for (const d of w.dev) { if (d.travel && Date.parse(d.travel.arrives_at) <= w.t) for (const x of [d, ...on(d.device_code)]) Object.assign(x, { location: d.travel.destination, status: 'idle', ...(x === d ? {} : {}) }); if (d.travel && Date.parse(d.travel.arrives_at) <= w.t) d.travel = null; if (d.done && d.done <= w.t) { d.done = 0; d.status = 'idle'; if (d.location === BODY) w.scanned = true; } }
    for (const x of w.running.filter(x => x.until <= w.t)) { w.running.splice(w.running.indexOf(x), 1); dev(x.type); } while (w.prints.length && w.running.length < 2) { const type = w.prints[0]; if (Object.entries(costs[type]).some(([r, n]) => n > w.stock[r])) break; w.prints.shift(); for (const [r, n] of Object.entries(costs[type])) w.stock[r] -= n; if (type === 'atmospheric_regulator') for (const t of Object.keys(RECIPE)) { const i = w.dev.findIndex(d => d.device_type === t && d.location === HOME && !d.attached_to_device_code); assert.ok(i >= 0, t + ' is there'); w.dev.splice(i, 1); } w.running.push({ type, until: w.t + 900000 }); }
    for (const e of sp.d.reports.splice(0)) store.applyEvent(e); sp.d.terraform = store.d.terraform || {}; const s = state(); if (p.study) await goStudying(planner, s).catch(e => { if (!e.status) throw e; }); if (p.world) await terraform(planner, s, w.t).catch(e => { if (!e.status) throw e; });
  };
  const run = async (until, rounds = 12000) => { for (let i = 0; i < rounds; i++) { if (until()) return; await step(); } assert.fail('not done: ' + w.post.slice(-6).join(' | ') + ' ' + JSON.stringify({ ...p.world, no: undefined }) + JSON.stringify(v.x)); };
  return { w, v, p, planner, tell, research, run, step, state, log: planner.log, store };
}
const count = (l, t) => l.filter(d => d.device_type === t).length;

test('measures the planet, brings what it needs and holds it until the regulator can be built', async () => {
  const { w, v, p, tell, run, log } = world(); const r = await tell('terraform DORA-3'); assert.equal(r.question, 'Terraform it'); assert.match(r.text, /A Survey Drone flies to DORA-3.*T-5 steers them.*needs a Processing Array/); assert.equal(p.world, null); await tell('terraform DORA-3', true); assert.equal(p.world.who, FIVE);
  await run(() => w.dev.some(d => d.travel)); assert.ok(w.t - 1e12 < 10 * 60000, 'the drone leaves at once'); assert.equal(w.dev.find(d => d.travel).device_type, 'surge_platform'); assert.ok(w.dev.some(d => d.device_type === 'survey_drone' && d.stays && d.location === HOME), 'the minimum stays');
  await run(() => p.world.x); assert.ok(log.some(t => /DORA-3 is measured: temperature 225 K/.test(t)), log.join('\n')); assert.ok(log.some(t => /gets .*Thermal Lance/.test(t)), log.join('\n')); for (const t in BASIC) assert.ok(p.world.kit[t] >= 1);
  await run(() => p.world.run && p.world.run.ticks > 2); assert.ok(count(w.dev, 'surge_carrier') === 1, 'one carrier with nine places'); assert.ok(w.dev.some(d => d.device_type === 'maintenance_drone' && d.status === 'patrolling')); assert.match((await tell('terraforming')).text, /Terraforming of DORA-3, steered by T-5. Now: .*DORA-3, tick \d+: \d of 7 right/);
  await run(() => p.world.right); assert.equal(inside(v.x, HUMANS).length, 7); assert.ok(log.some(t => /has to wait: nobody knows the blueprint of Processing Array/.test(t)), log.join('\n')); assert.match((await tell('terraforming')).text, /still needs a Processing Array/);
  const t0 = v.ticks, n0 = w.post.length; await run(() => v.ticks > t0 + 100); assert.equal(inside(v.x, HUMANS).length, 7, 'and stays that way'); assert.ok(w.post.length - n0 < 300, (w.post.length - n0) + ' commands in 100 ticks'); assert.ok(w.dev.filter(d => d.features.includes('attach')).every(d => d.location === HOME)); assert.deepEqual(p.pinned, {}, 'the carriers are free again');
  w.make('processing_array'); await run(() => !p.world); assert.ok(count(w.dev, 'atmospheric_regulator') === 1 && count(w.dev, 'processing_array') === 0); assert.ok(log.some(t => /DORA-3 is terraformed/.test(t)), log.join('\n')); assert.equal(p.worlds[0].body, BODY); assert.ok(w.dev.filter(d => d.features.includes('attach')).every(d => d.location === HOME && !w.dev.some(x => x.attached_to_device_code === d.device_code)));
});

test('works on planets of other kinds, also with a crust that only an ocean calms', async () => {
  for (const o of [{ start: { ...BARREN, temperature: 360, toxicity: 45 }, seed: 2, array: true }, { start: { ...BARREN, tectonic: 45, hydrosphere: 5 }, seed: 3, array: true }, { start: { ...BARREN, pressure: 2.2, oxygen: 30 }, seed: 4, tick: 3600, array: true, platforms: 0, keeper: false }]) {
    const a = world(o); await a.tell('terraform DORA-3', true); await a.run(() => !a.p.world, 90000); assert.equal(inside(a.v.x, HUMANS).length, 7, JSON.stringify(a.v.x)); assert.ok(a.log.some(t => /DORA-3 is terraformed/.test(t))); if (!o.keeper) assert.equal(count(a.w.dev.filter(d => starOf(d.location) === 'DORA'), 'maintenance_drone'), 1);
  }
});

test('the pilot flies there when something waits, refusals stop it, and it can be called off', async () => {
  const a = world({ there: false }); await a.tell('terraform DORA-3', true, FIVE); await a.run(() => a.w.at === BODY); await a.run(() => a.p.world.x); const said = await a.tell('cancel terraforming'); assert.match(said.text, /called off/); await a.run(() => !a.p.world); assert.deepEqual(a.p.pinned, {});
  const b = world(); await b.tell('terraform DORA-3', true); assert.match((await b.tell('cancel terraforming')).text, /called off/); assert.equal(b.p.world, null); assert.match((await b.tell('terraforming')).text, /No terraforming is ordered/);
  let no = true; const c = world({ refuse: (path, x) => no && x.command === 'attach' }); await c.tell('terraform DORA-3', true); await c.run(() => c.p.world.held); assert.match((await c.tell('terraforming')).text, /stands still. The server refused “attach/); no = false; await c.tell('go on with the terraforming'); await c.run(() => c.p.world.x);
  const d = world({ silent: true, tick: 1200, array: true }); await d.tell('terraform DORA-3', true); await d.run(() => d.p.world.run && d.p.world.run.ticks > 1); assert.ok(d.w.reads < 4000);
});

test('chooses devices for what takes longest, within what the stock pays for', () => {
  const costs = Object.fromEntries(Object.keys(TOOLS).map(t => [t, { volatiles: 1000 }])), v = { costs, stock: { volatiles: 9000 } }; assert.equal(slowest(BARREN, HUMANS, BASIC).a, 'temperature'); assert.equal(extra(BARREN, HUMANS, BASIC, v), 'thermal_lance'); assert.equal(extra({ ...BARREN, tectonic: 25 }, HUMANS, BASIC, v), 'orbital_mirror', 'a lance shakes the crust'); assert.equal(extra({ ...BARREN, temperature: 400 }, HUMANS, BASIC, v), 'cryo_disperser');
  assert.equal(extra(BARREN, HUMANS, BASIC, { ...v, open: { bio_seeder: 5 } }), null, 'the rest stays in stock'); assert.equal(extra(BARREN, HUMANS, { ...BASIC, orbital_mirror: 7 }, v), null, 'never more than thirteen'); const { harmonic_dampener, ...known } = costs; assert.equal(extra({ ...BARREN, temperature: 285, hydrosphere: 50, biosphere: 40, oxygen: 20, pressure: 1, toxicity: 2, tectonic: 60 }, HUMANS, BASIC, { ...v, costs: known }), null); assert.ok(harmonic_dampener);
  assert.equal(slowest({ ...BARREN, temperature: 285 }, { temperature: HUMANS.temperature }, {}, { temperature: -2 }).a, 'temperature', 'drifts out'); assert.ok(factoryOnly('bio_seeder') && factoryOnly('terraform_monitor') && !factoryOnly('mining_drone'));
});

test('understands only what it can do', async () => {
  const { tell, w, p } = world({ there: false }); assert.equal(await tell('scout'), null); assert.equal(await tell('run terraforming training'), null); assert.match((await tell('terraform DORA-3')).text, /Who steers it on site/); assert.match((await tell('terraform DORA-4', false, FIVE)).text, /gas giant/); assert.match((await tell('terraform NIL-7', false, FIVE)).text, /I don’t know/);
  p.quest = { who: FIVE }; assert.match((await tell('terraform DORA-3', false, FIVE)).text, /another order/); w.scanned = true; assert.equal((await tell('terraform DORA-3')).question, undefined);
});

test('only the last report of a monitor is kept, and it makes nothing out of date', () => {
  const { store } = world(), e = (id, t, value) => ({ id, event: 'terraform.status', category: 'terraform', created_at: new Date(t).toISOString(), payload: { body: BODY, attributes: { temperature: { value } } } }); store.d.events = []; const before = JSON.stringify(store.d.stamp); assert.ok(store.applyEvent(e('a', 1000, 1))); assert.ok(store.applyEvent(e('b', 2000, 2))); assert.ok(!store.applyEvent(e('b', 2000, 2))); assert.ok(!store.applyEvent(e('a', 1000, 1)));
  assert.equal(store.d.terraform[BODY].payload.attributes.temperature.value, 2); assert.equal(store.d.events.length, 0); assert.equal(JSON.stringify(store.d.stamp), before);
});

test('another replicant flies to a datacentre, studies what is open and comes back', async () => {
  const { w, p, research, run, log } = world(); let open = true; w.answer = path => /scan.devices/.test(path) ? { devices: [{ device_type: 'replicant_interface', device_code: 'ABCDEF01', location: 'LAB-OBJ-1' }] } : /research$/.test(path) ? { research: [{ topic: 'echo', title: 'Echo', completed: !open }] } : {}; w.study = () => { open = false; return { unlocked_blueprints: ['processing_array'] }; };
  assert.equal(await research('research at LAB', null), null); assert.equal(await research('research at LAB', ME), null, 'that is a stop on the trail'); assert.match((await research('research at NOWHERE')).text, /don’t know the star/); assert.match((await research('research at LAB')).text, /T-5 flies to the research centre in LAB/); assert.match((await research('research')).text, /T-5 next: fly/);
  await run(() => !p.study); assert.equal(w.at, 'DORA-OBJ-1'); assert.ok(log.some(t => /“Echo” is studied, it unlocked Processing Array/.test(t)), log.join('\n')); assert.ok(log.some(t => /T-5 is back/.test(t))); assert.equal(w.post.filter(x => /ABCDEF01|devices/.test(x)).length, 1);
});
