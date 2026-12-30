// Tests for the order that brings devices to a megastructure (contribute.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { needs, offers, progressOf, contribute, contributeCommand, callOff, setsOut } from '../contribute.js';

const HOME = 'HOME-BELT-1', SITE = 'BOOP-OBJ-1', ME = '11111111', FOUR = '44444444', SHIP = 'CCCCCCCC', CORE = { conductive: 35, silicates: 55, rares: 15, structural: 8, carbon: 2 };
const fail = (status, text) => { throw Object.assign(new Error(text), { status }); };

// One replicant in a Cargo Vessel, an Autofactory that prints one device a round, and a site that takes devices
function world({ printed = 0, need = 40, lose = 0, refuse = false } = {}) {
  const w = { t: 1e12, post: [], at: HOME, flight: null, taken: [], prints: [], n: 0, need }, core = (x = {}) => ({ device_code: 'AAAA' + String(++w.n).padStart(4, '0'), device_type: 'compute_core', replicant_code: ME, status: 'idle', location: HOME, stowed_in_device_code: null, ...x });
  w.dev = Array.from({ length: printed }, () => core()); w.ship = { device_code: SHIP, device_type: 'cargo_vessel', status: 'idle', stow_capacity: 50, stow_used: 1, cargo_used: 0 };
  const place = () => ({ location: SITE, location_type: 'megastructure', megastructure: { title: 'Exodus Gate', progress_percentage: 42.3, your_total_value: w.taken.length * 115, requirements: w.odd || { compute_core: { required: 60, current: 60 - w.need, remaining: w.need, complete: !w.need }, harmonic_lens: { needed: 3, contributed: 1 } } } });
  const sp = { d: { responses: {} }, now: () => w.t, save() {}, expire() {}, get: async p => p === '/locations/' + SITE ? place() : {}, act: async (method, path, b) => {
    const c = path.split('/')[2], d = w.dev.find(x => x.device_code === c); w.post.push((b.command || path.split('/')[3]) + (b.destination ? ' ' + b.destination : ''));
    if (b.command === 'change_owner') d.replicant_code = b.target; else if (b.command === 'stow') { assert.equal(b.target, SHIP); assert.equal(d.replicant_code, FOUR); assert.equal(w.at, d.location); Object.assign(d, { stowed_in_device_code: SHIP, location: null, status: 'stowed' }); }
    else if (b.command === 'deploy') Object.assign(d, { stowed_in_device_code: null, location: w.at, status: 'idle' }); else if (b.destination) w.flight = { destination: b.destination, arrives_at: new Date(w.t + 60000).toISOString() };
    else if (/contribute$/.test(path)) { assert.equal(w.at, SITE); if (refuse) fail(409, 'Deadline passed'); const ok = b.devices.slice(0, w.need); w.need -= ok.length; w.taken.push(...ok); w.dev = w.dev.filter(x => !ok.includes(x.device_code)); if (lose-- > 0) throw Object.assign(new Error('timeout'), { status: 504 }); return { accepted: ok, rejected: b.devices.slice(ok.length).map(device_code => ({ device_code, reason: 'not needed' })) }; }
    return {};
  } };
  const planner = { p: { on: true, place: HOME, prints: w.prints, pinned: {}, freight: {}, departures: {}, deliveries: [], gift: null }, sp, movedAt: {}, log: [], decision(t) { this.log.push(t); }, note(t) { this.log.push(t); }, addPrint: async t => { w.prints.push(t); } };
  const state = () => { const rep = { name: 'T-4', hosted_device_code: SHIP, location: w.flight ? null : w.at, travel: w.flight, printing: null, print_queue: [] }, E = { code: ME, rep: { name: 'T-1' }, host: { device_type: 'heaven_vessel' } }; return { all: [E, { code: FOUR, rep, host: w.ship }], E, devices: [...w.dev, w.ship].map(d => ({ ...d })), remote: [], running: [], printer: [], costs: { compute_core: CORE }, stock: { structural: 5000, conductive: 5000, silicates: 5000, rares: 5000, carbon: 5000 }, L: { plans: [{ device_type: 'compute_core', print_time: 180 }] } }; };
  const tell = (text, ok) => contributeCommand(text, { sp, planner, s: state(), who: null, ok, findType: t => /core/.test(t) ? 'compute_core' : null, pausedNote: '' });
  const run = async (until, rounds = 300) => { for (let i = 0; i < rounds; i++) { if (until()) return; w.t += 10000; if (w.prints.length) { w.prints.shift(); w.dev.push(core()); } if (w.flight && Date.parse(w.flight.arrives_at) <= w.t) { w.at = w.flight.destination; w.flight = null; } await contribute(planner, state(), w.t).catch(e => { if (!e.status) throw e; }); } assert.fail('not done: ' + w.post.slice(-5)); };
  return { w, planner, tell, run, state, log: planner.log };
}

test('reads what a site still takes, in both spellings', () => {
  assert.deepEqual(needs({ megastructure: { requirements: { surge_plate: { needed: 12, contributed: 5 }, autofactory: { required: 4, current: 4, remaining: 0, complete: true } } } }), { surge_plate: 7 }); assert.deepEqual(needs({ megastructure: { requirements: [{ device_type: 'hull_plate', required: 9, current: 2 }] } }), { hull_plate: 7 }); assert.equal(needs({ location_type: 'planet' }), null);
  assert.equal(progressOf({ megastructure: { progress_percentage: 82.7 } }), 83); assert.equal(progressOf({ megastructure: { progress_percentage: 0.4 } }), 0); assert.equal(progressOf({ megastructure: { progress: 0.42 } }), 42); assert.equal(progressOf({}), null);
});

test('prints, loads, flies there, hands over and comes home', async () => {
  const { w, planner, tell, run, log } = world({ printed: 3 }); assert.match((await tell('megastructure boop-obj-1')).text, /^Exodus Gate at BOOP-OBJ-1, 42% done. It still takes:\n40 Compute Cores: 115 material each, 3 min to print, stock for 40\n2 Harmonic Lens.*: blueprint unknown$/);
  const r = await tell('contribute 12 compute cores to BOOP-OBJ-1'); assert.equal(r.question, 'Contribute'); assert.match(r.text, /T-4 brings 12 Compute Cores to Exodus Gate.*1,?380 for the leaderboard/); assert.equal(planner.p.gift, null);
  await tell('contribute 12 compute cores to BOOP-OBJ-1', true); await run(() => w.prints.length); assert.equal(w.prints.length, 9, 'only what is missing'); assert.equal(setsOut(planner.p, FOUR), false, 'the vessel is free until everything is there'); assert.match((await tell('contribution')).text, /waits until 12 Compute Cores are printed, 3 are ready/);
  await run(() => w.flight); assert.equal(planner.p.pinned[SHIP], 'megastructure'); assert.equal(setsOut(planner.p, FOUR), true); assert.equal(w.post.filter(x => x === 'stow').length, 12); assert.equal(w.post.at(-1), 'travel ' + SITE);
  await run(() => !planner.p.gift); assert.equal(w.taken.length, 12); assert.equal(w.at, HOME); assert.deepEqual(planner.p.pinned, {}); assert.ok(log.some(t => /finished: 12 Compute Cores handed over/.test(t)), log.join('\n'));
});

test('a lost reply hands nothing over twice, and what the site no longer takes comes home', async () => {
  const a = world({ printed: 5, lose: 1 }); await a.tell('contribute 5 compute cores to BOOP-OBJ-1', true); await a.run(() => !a.planner.p.gift); assert.equal(a.w.taken.length, 5); assert.ok(a.log.some(t => /5 Compute Cores handed over/.test(t)), a.log.join('\n'));
  const b = world({ printed: 5 }); await b.tell('contribute 5 compute cores to BOOP-OBJ-1', true); await b.run(() => b.w.flight); b.w.need = 2; await b.run(() => !b.planner.p.gift); assert.equal(b.w.taken.length, 2); assert.equal(b.w.at, HOME); assert.ok(b.log.some(t => /2 Compute Cores handed over. 3 Compute Cores were not accepted: not needed/.test(t)), b.log.join('\n'));
  const c = world({ printed: 2, refuse: true }); await c.tell('contribute 2 compute cores to BOOP-OBJ-1', true); await c.run(() => !c.planner.p.gift); assert.equal(c.w.post.filter(x => x === 'contribute').length, 3); assert.equal(c.w.at, HOME);
});

test('takes only what is needed there and known here, and can be called off', async () => {
  const { w, planner, tell, run, state } = world({ printed: 4, need: 3 }); assert.match((await tell('contribute 9 compute cores to BOOP-OBJ-1')).text, /brings 3 Compute Cores/); assert.match((await tell('contribute 9 harmonic lenses to BOOP-OBJ-1')).text, /I don’t know that device. Exodus Gate takes Compute Core/); assert.equal(await tell('print compute core'), null); assert.equal(offers({ megastructure: { requirements: {} } }, state()).length, 0);
  w.odd = { harmonic_lens: { required: 40, current: 0, remaining: 40, complete: false } }; const none = (await tell('megastructure BOOP-OBJ-1')).text; assert.match(none, /blueprint unknown\nYou can print none of it/); assert.match((await tell('contribute 2 compute cores to BOOP-OBJ-1')).text, /takes no Compute Core, but 40 Harmonic Lens/); w.odd = null;
  await tell('contribute 3 compute cores to BOOP-OBJ-1', true); await run(() => w.dev.some(d => d.stowed_in_device_code)); assert.match((await tell('cancel contribution')).text, /gets unloaded/); await run(() => !planner.p.gift); assert.ok(w.dev.every(d => d.location === HOME)); assert.equal(w.taken.length, 0); assert.ok(!w.post.some(x => /travel/.test(x)));
  await tell('contribute 3 compute cores to BOOP-OBJ-1', true); assert.match(callOff(planner.p), /called off/); assert.equal(planner.p.gift, null);
});
