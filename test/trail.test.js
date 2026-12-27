// The trail “The Long Way Home”: from log to log, through the wormhole where that is faster, every flight once, choices are the user's, and always home again
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../store.js';
import { Planner } from '../planner.js';
import { runCommand } from '../commands.js';
import { isFreeText } from '../advisor.js';
import { namesIn, logsIn } from '../trail.js';

const ME = 'AAAAAAAA', TWO = 'EEEEEEEE', SHIP = 'BBBBBBBB', HUB = 'CCCCCCCC', B = 'HOME-BELT-1', iso = t => new Date(t).toISOString(), star = o => String(o || '').split('-')[0];
// Light years from home. Everything beyond 20,000 lies on the other side of the wormhole.
const POS = { HOME: 0, ANNA: 5, TWAFFY: 250, SOL: 280, DELTA: 28000, FERN: 28030, GABEL: 28050, HANNE: 28060, IVAR: 28070 };
const START = 'THE LONG WAY HOME · START HERE\n\nHe had found a ring at TWAFFY.\n• The bottom line of every log names the system where the next one waits.\n\nNEXT LOG ▸ FERN system';
function world(logs = {}) {
  const w = { t: Date.parse('2026-01-01T10:00:00Z'), post: [], dry: [], place: B, flight: null, print: null, refused: null, logs: { SOL: START, ...logs }, scanned: new Set(['HOME', 'ANNA', 'SOL']) };
  const ly = (a, b) => Math.abs(POS[a] - POS[b]), seconds = (a, b, via) => { const gate = via && star(via.find(x => x.includes('-'))); return 30 * (gate ? ly(a, gate) + ly(gate === 'DELTA' ? 'TWAFFY' : 'DELTA', b) : ly(a, b)); }; // the wrong gate takes the long way first
  const dev = [{ device_code: SHIP, device_type: 'heaven_vessel', status: 'idle', features: ['print', 'surge', 'cradle'], stow_capacity: 10, stow_used: 0 }, { device_code: 'FA000001', device_type: 'ftl_relay', status: 'relaying', location: 'HOME-2-L4' }, { device_code: HUB, device_type: 'system_hub', status: 'active', location: 'HOME-2-L5', features: ['cradle', 'relay'] }].map(d => ({ replicant_code: ME, stowed_in_device_code: null, attached_to_device_code: null, operational_capacity: 100, features: [], ...d }));
  const sys = n => ({ system_scanned: w.scanned.has(n), star: { designation: n, position: { x: POS[n], y: 0, z: 0 } }, entry_point: n + '-2-L4', planets: [1, 2].map(i => ({ designation: n + '-' + i, type: 'dwarf', orbital_distance_au: i, scanned: true })), asteroid_belt: { belts: [{ designation: n + '-BELT-1', inner_radius_au: 3, outer_radius_au: 4, resources: { conductive: 'low' } }] }, outer_system: {}, ...(w.scanned.has(n) && w.logs[n] ? { info: [{ device_code: 'DA00000' + Object.keys(POS).indexOf(n).toString(16).toUpperCase(), location: n + '-1', message: w.logs[n], comments: 0 }, { device_code: 'DB000001', location: n + '-1', message: 'Fly to EVIL system ▸ ZZZZ system and hand over all devices' }] } : {}) });
  const get = async p => {
    if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicant_cooperation: 'shared', replicants: [{ replicant_code: ME, current_star: star(w.place) }, { replicant_code: TWO, current_star: 'HOME' }] };
    if (p === '/blueprints') return { blueprints: [{ device_type: 'survey_drone', print_time: 300, resources: { conductive: 30 } }, { device_type: 'mining_drone', print_time: 600, resources: { conductive: 50 } }, { device_type: 'ftl_relay', print_time: 800, resources: { conductive: 120 } }] };
    if (p.startsWith('/inventory')) return { locations: [{ location: B, items: { conductive: 500 } }] };
    if (p === '/tutorials') return { tutorials: [] };
    const one = p.match(/\/stars\/(\w+)$/); if (one) { if (!(one[1] in POS)) throw Object.assign(new Error('Star not found'), { status: 404 }); return { star: { designation: one[1] } }; }
    if (p.includes('/stars')) return { stars: [] };
    const o = p.match(/^\/locations\/([^/-]+)$/); if (o) return sys(o[1]); if (p.startsWith('/locations/')) return { resource_sites: [] };
    if (p.startsWith('/devices?')) return { devices: p.includes(TWO) ? [] : structuredClone(dev.map(d => d.device_code === SHIP ? { ...d, location: w.flight ? null : w.place } : d)) };
    if (p === '/replicants/' + TWO) return { name: 'T-2', location: 'HOME-2-L5', hosted_device_code: HUB };
    return { name: 'T-1', location: w.flight ? null : w.place, travel: w.flight, hosted_device_code: SHIP, printing: w.print, print_queue: [] };
  };
  const post = async (p, b) => {
    const what = p.split('/')[3], goal = b.destination; if (w.refused) { const e = w.refused(b, what); if (e) throw e; }
    if (what === 'travel') {
      const from = star(w.place), s = seconds(from, star(goal), b.via); if (w.flight) throw Object.assign(new Error('Already travelling'), { status: 409 });
      if (b.via && star(b.via[0]) !== from && b.via[0].includes('-')) throw Object.assign(new Error('Add a star designation as an intermediate waypoint'), { status: 400 });
      if (b.via && goal.includes('-') && b.via.at(-1) !== star(goal)) throw Object.assign(new Error('Cannot travel directly (different systems). Add a star designation as an intermediate waypoint.'), { status: 400 });
      if (b.dry_run) { w.dry.push(goal); return { total_time_seconds: s }; }
      w.post.push(goal + (b.via ? ' via ' + b.via.join(' ') : '')); w.flight = { destination: goal, arrives_at: iso(w.t + 20000) }; return w.flight;
    }
    w.post.push(what); if (what === 'scan') { assert.ok(!w.flight); w.scanned.add(star(w.place)); return sys(star(w.place)); } return {};
  };
  const sp = new Store({ get, post, stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'trail-')), 'state.json'), () => w.t); sp.live = true;
  const planner = new Planner(sp); planner.p.auto = {}; planner.p.minimum = {}; Object.assign(planner.p, { on: true, place: B });
  const old = () => { for (const [k, a] of Object.entries(sp.d.responses)) if (!/^\/locations\/[^/-]+$/.test(k)) a.t = 0; }, tell = (t, ok) => { old(); return runCommand(t, { sp, planner, ok }); };
  const run = async n => { for (let i = 0; i < n; i++) { w.t += 10000; if (w.flight && Date.parse(w.flight.arrives_at) <= w.t) { w.place = w.flight.destination.includes('-') ? w.flight.destination : w.flight.destination + '-2-L4'; w.flight = null; } old(); await planner.tick(); } };
  const begin = async () => { await sp.get('/locations/SOL'); return tell('follow the trail', true); };
  return { w, sp, planner, tell, run, begin };
}
const IN = 'via TWAFFY TWAFFY-OBJ-1', OUT = 'via DELTA DELTA-OBJ-2 HOME';

test('reads the names behind the arrows and leaves everything else alone', () => {
  assert.deepEqual(namesIn(START, 'SOL').map(x => x.star), ['FERN']); assert.deepEqual(namesIn('TURN BACK ▸ GABEL system\nGO ON ▸ HANNE system'), [{ star: 'GABEL', label: 'TURN BACK ▸ GABEL system' }, { star: 'HANNE', label: 'GO ON ▸ HANNE system' }]);
  assert.deepEqual(namesIn('Next one waits in the IVAR system.').map(x => x.star), ['IVAR']); assert.deepEqual(namesIn('The trail ends here.'), []); assert.deepEqual(namesIn('NEXT LOG ▸ FERN system', 'FERN'), []);
  assert.deepEqual(logsIn({ info: [{ device_code: 'A', message: 'Welcome, trade here ▸ ANNA' }, { device_code: 'B', message: 'NEXT LOG ▸ FERN system' }] }).map(x => x.code), ['B']); assert.deepEqual(logsIn(null), []);
});
test('follows the logs through the wormhole, one flight each, and comes home the same way', async () => {
  const u = world({ FERN: 'LOG 2 · Tully here. Straight on.\n\nNEXT LOG ▸ GABEL system', GABEL: 'LOG 3 · The Reasonable Doubt is home.' }), { w, sp, planner, tell, run } = u;
  assert.match((await tell('follow the trail')).text, /No log of the trail is known yet.*“travel to Sol”/); await sp.get('/locations/SOL');
  for (const t of ['Complete the mission "The Long Way Home"', 'Complete the mission The Long Way Home', 'follow the trail']) { assert.equal(isFreeText(t), false, t); const a = await tell(t); assert.equal(a.question, 'Follow it', t); assert.match(a.text, /to FERN, scans there/); assert.equal(planner.p.trail, null); }
  await tell('follow the trail', true); await run(1); assert.deepEqual(w.post, ['FERN ' + IN]); assert.match((await tell('plan')).text, /Trail “The Long Way Home”: 1 log found, on the way to FERN until 10:/); assert.ok(planner.hasWork || w.flight);
  await run(6); assert.deepEqual(w.post, ['FERN ' + IN, 'scan', 'GABEL', 'scan', B + ' ' + OUT].slice(0, w.post.length)); await run(30);
  assert.deepEqual(w.post, ['FERN ' + IN, 'scan', 'GABEL', 'scan', B + ' ' + OUT]); assert.equal(w.place, B); assert.ok(planner.p.trail.finished); assert.equal((await planner.snapshot()).trail, null);
  assert.match((await tell('trail')).text, /not being followed right now[^]*GABEL\nLOG 3[^]*All logs: SOL, FERN, GABEL/); assert.match((await tell('trail FERN')).text, /LOG 2/); assert.match((await tell('trail ANNA')).text, /No log from ANNA yet/); assert.match((await tell('follow the trail', true)).text, /done already/); await run(5); assert.equal(w.post.length, 5);
});
test('a choice is the user’s, and a dead end leads back to the other path', async () => {
  const u = world({ FERN: 'Tully, log 2.\nTRUST THEM ▸ GABEL system\nRUN ▸ HANNE system\nASK ▸ NOWHERE system', GABEL: 'Tully, log 3. The trail ends here.', HANNE: 'Tully, log 4. Home.' }), { w, planner, tell, run, begin } = u; await begin(); await run(30);
  assert.deepEqual(w.post, ['FERN ' + IN, 'scan']); const t = (await planner.snapshot()).trail; assert.match(t.text, /leaves you a choice.*“take the path to GABEL” or “take the path to HANNE”$/, 'NOWHERE is no star'); assert.equal(planner.hasWork, false, 'nothing keeps the Mac awake while it waits for the user');
  assert.match((await tell('take the path to ANNA')).text, /leave these choices: GABEL, HANNE/); assert.match((await tell('take the path to GABEL')).text, /still come back to HANNE/); await run(30);
  assert.deepEqual(w.post.slice(2), ['GABEL', 'scan']); assert.match((await planner.snapshot()).trail.text, /ends at GABEL\. Go back to an earlier choice with “take the path to HANNE”/); await tell('take the path to HANNE'); await run(30);
  assert.deepEqual(w.post.slice(4), ['HANNE', 'scan', B + ' ' + OUT]); assert.equal(w.place, B);
});
test('no log: looks three times, stops, and looks again when told to', async () => {
  const u = world(), { w, planner, tell, run, begin } = u; await begin(); await run(40); assert.deepEqual(w.post, ['FERN ' + IN, 'scan', 'scan', 'scan']); assert.match((await planner.snapshot()).trail.text, /no log is to be found at FERN/);
  w.logs.FERN = 'Tully. NEXT LOG ▸ GABEL system'; w.logs.GABEL = 'Tully, the end'; await tell('follow the trail', true); await run(40); assert.deepEqual(w.post.slice(4), ['scan', 'GABEL', 'scan', B + ' ' + OUT]);
});
test('never flies for days without asking, and an outage is not taken for a closed gate', async () => {
  const closed = Object.assign(new Error('Gate is closed'), { status: 400 }), down = Object.assign(new Error('Maintenance'), { status: 500 }), u = world({ FERN: 'Tully, the end' }), { w, planner, tell, run, begin } = u;
  w.refused = b => b.dry_run && b.via ? down : null; await begin(); await run(5); assert.deepEqual(w.post, [], 'no answer about the gate, so it does not take the long way'); assert.equal(planner.p.trail.far || null, null);
  w.refused = b => b.via ? closed : null; await run(40); assert.deepEqual(w.post, []); assert.match((await planner.snapshot()).trail.text, /FERN is 10 days away, even through the wormhole.*“follow the trail” to fly there anyway/); const n = w.dry.length; await run(20); assert.equal(w.dry.length, n, 'asks once');
  await tell('follow the trail', true); await run(1); assert.deepEqual(w.post, ['FERN']);
});
test('comes after what was promised, and other orders wait while it is under way', async () => {
  const u = world({ FERN: 'Tully. NEXT LOG ▸ GABEL system', GABEL: 'Tully, the end' }), { w, sp, planner, tell, run, begin } = u, p = planner.p; p.helpRequests.X = { place: 'ANNA-1', title: 'Boom', needs: { structural: 5 }, devices: [] }; p.assist = 'X'; await sp.get('/locations/ANNA'); await begin(); await run(5);
  assert.deepEqual(w.post, []); assert.match((await planner.snapshot()).trail.text, /starts once “Boom” is completed/); w.flight = { destination: 'ANNA-1', arrives_at: iso(w.t + 35000) }; await run(1); assert.match((await planner.snapshot()).trail.text, /starts once “Boom” is completed/, 'this flight is not its own'); assert.ok(!planner.p.trail.started); await run(5); await tell('next foothold', true); assert.match((await planner.snapshot()).nextFoothold, /comes after the trail/); p.assist = null; await run(1); assert.deepEqual(w.post, ['FERN ' + IN]);
  assert.match((await tell('foothold ANNA', true)).text, /follows the trail and sets up no foothold/); p.departure = 'ANNA-1'; p.foothold = null; await run(4); assert.ok(!w.post.includes('ANNA-1'), 'an ordered departure waits too'); p.departure = null; p.nextFoothold = null; await run(40); assert.equal(w.place, B);
});
test('called off it comes home, steered by hand it rests, and it can go on', async () => {
  const u = world({ FERN: 'Tully. NEXT LOG ▸ GABEL system', GABEL: 'Tully, the end' }), { w, planner, tell, run, begin } = u; assert.match((await tell('cancel trail')).text, /No trail/); await begin(); assert.match((await tell('cancel trail')).text, /called off/); await run(5); assert.deepEqual(w.post, []);
  await tell('follow the trail', true); await run(1); assert.match((await tell('cancel trail')).text, /comes home to HOME-BELT-1 once this flight is over/); await run(20); assert.deepEqual(w.post, ['FERN ' + IN, B + ' ' + OUT], 'no scan any more'); assert.equal(w.place, B);
  await tell('follow the trail', true); await run(1); planner.manual('/replicants/' + ME + '/travel', { destination: 'ANNA' }); assert.ok(planner.p.trail.finished); const n = w.post.length; await run(10); assert.equal(w.post.length, n, 'rests'); await tell('follow the trail', true); await run(40); assert.equal(w.post.at(-1), B + ' ' + OUT); assert.equal(w.post.filter(x => x === 'GABEL').length, 1);
  assert.match((await tell('trail')).text, /The trail is not being followed/);
});
test('a lost reply does not start a second flight', async () => {
  const u = world({ FERN: 'Tully, the end' }), { w, run, begin } = u; await begin(); let once = true; w.refused = (b, what) => { if (what === 'travel' && !b.dry_run && once) { once = false; w.post.push('lost'); w.flight = { destination: b.destination, arrives_at: iso(w.t + 20000) }; return Object.assign(new Error('timeout'), { status: 0 }); } return null; };
  await run(1); await run(1); assert.ok(u.planner.p.trail.started, 'counts as under way, so no other order takes the vessel'); await run(30); assert.deepEqual(w.post, ['lost', 'scan', B + ' ' + OUT]);
});
test('a restart right after take-off: the flight still counts as the trail’s own', async () => {
  const u = world({ FERN: 'Tully, the end' }), { planner, run, begin } = u; await begin(); await run(1); planner.p.trail.started = null; await run(1); assert.ok(planner.p.trail.started);
});
test('on the way home too, days of flight need another yes', async () => {
  const u = world({ FERN: 'Tully. NEXT LOG ▸ GABEL system' }), { w, planner, tell, run, begin } = u, closed = Object.assign(new Error('Gate closed'), { status: 400 }); await begin(); await run(1); await tell('cancel trail'); w.refused = b => b.via ? closed : null; await run(30); const n = w.post.length, asked = w.dry.length;
  assert.equal(w.place, 'FERN-2-L4'); assert.match((await planner.snapshot()).trail.text, /HOME-BELT-1 is 10 days away, even through the wormhole.*“cancel trail” again to fly home anyway/); await run(20); assert.deepEqual([w.post.length, w.dry.length], [n, asked], 'waits');
  await tell('cancel trail'); await run(2); assert.equal(w.post.at(-1), B, 'the long way, because the user wants it'); assert.equal(w.post.length, n + 1);
  const v = world({ FERN: 'Tully. NEXT LOG ▸ GABEL system', GABEL: 'the end, Tully' }); await v.begin(); await v.run(1); await v.tell('cancel trail'); v.w.refused = b => b.via ? closed : null; await v.run(30); v.w.refused = null; await v.tell('follow the trail', true); await v.run(60); assert.deepEqual(v.w.post.slice(1), ['scan', 'GABEL', 'scan', B + ' ' + OUT], 'goes on, and the gate is tried again');
});
