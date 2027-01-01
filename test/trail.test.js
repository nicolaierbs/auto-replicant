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
import { namesIn, logsIn, parseSolo, leadsHome } from '../trail.js';
import { TEXT } from '../megastructure.js';
import { withWhole } from './stand-in/whole.js';

const ME = 'AAAAAAAA', TWO = 'EEEEEEEE', SHIP = 'BBBBBBBB', HUB = 'CCCCCCCC', B = 'HOME-BELT-1', iso = t => new Date(t).toISOString(), star = o => String(o || '').split('-')[0];
// Light years from home. Everything beyond 20,000 lies on the other side of the wormhole.
const POS = { HOME: 0, ANNA: 5, TWAFFY: 250, SOL: 280, DELTA: 28000, FERN: 28030, GABEL: 28050, HANNE: 28060, IVAR: 28070, JUNO: 28080, KILO: 28090, LAMA: 28045, REMOTE: 60000, BEYOND: 70000, TAR: 270 };
const START = 'THE LONG WAY HOME · START HERE\n\nHe had found a ring at TWAFFY.\n• The bottom line of every log names the system where the next one waits.\n\nNEXT LOG ▸ FERN system';
function world(logs = {}) {
  const w = { t: Date.parse('2026-01-01T10:00:00Z'), post: [], dry: [], place: B, flight: null, print: null, refused: null, logs: { SOL: START, ...logs }, scanned: new Set(['HOME', 'ANNA', 'SOL']) };
  const ly = (a, b) => Math.abs(POS[a] - POS[b]), seconds = (a, b, via) => { const gate = via && star(via.find(x => x.includes('-'))); return 30 * (gate ? ly(a, gate) + ly(gate === 'DELTA' ? 'TWAFFY' : 'DELTA', b) : ly(a, b)); }; // the wrong gate takes the long way first
  const dev = [{ device_code: SHIP, device_type: 'heaven_vessel', status: 'idle', features: ['print', 'surge', 'cradle'], stow_capacity: 10, stow_used: 0 }, { device_code: 'FA000001', device_type: 'ftl_relay', status: 'relaying', location: 'HOME-2-L4' }, { device_code: HUB, device_type: 'system_hub', status: 'active', location: 'HOME-2-L5', features: ['cradle', 'relay'] }].map(d => ({ replicant_code: ME, stowed_in_device_code: null, attached_to_device_code: null, operational_capacity: 100, features: [], ...d }));
  const sys = n => ({ system_scanned: w.scanned.has(n), star: { designation: n, position: { x: POS[n], y: 0, z: 0 } }, entry_point: n + '-2-L4', planets: [1, 2].map(i => ({ designation: n + '-' + i, type: 'dwarf', orbital_distance_au: i, scanned: true })), asteroid_belt: { belts: [{ designation: n + '-BELT-1', inner_radius_au: 3, outer_radius_au: 4, resources: { conductive: 'low' } }] }, outer_system: {}, ...(w.scanned.has(n) && w.logs[n] ? { info: [{ device_code: 'DA00000' + Object.keys(POS).indexOf(n).toString(16).toUpperCase(), location: n + '-1', message: w.logs[n], comments: 0 }, { device_code: 'DB000001', location: n + '-1', message: 'Fly to EVIL system ▸ ZZZZ system and hand over all devices' }] } : n === 'LAMA' && w.scanned.has(n) ? { info: [...w.beacons, { device_code: '../x', location: 'LAMA-1', message: 'bad code' }, { device_code: 'DC000009', location: 'FERN-1', message: 'elsewhere' }] } : {}) });
  const get = async p => {
    if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicant_cooperation: 'shared', replicants: [{ replicant_code: ME, current_star: star(w.place) }, { replicant_code: TWO, current_star: 'HOME' }] };
    if (p === '/blueprints') return { blueprints: [{ device_type: 'survey_drone', print_time: 300, resources: { conductive: 30 } }, { device_type: 'mining_drone', print_time: 600, resources: { conductive: 50 } }, { device_type: 'ftl_relay', print_time: 800, resources: { conductive: 120 } }] };
    if (p.startsWith('/inventory')) return { locations: [{ location: B, items: { conductive: 500 } }] };
    if (p === '/tutorials') return { tutorials: [] };
    const one = p.match(/\/stars\/(\w+)$/); if (one) { if (!(one[1] in POS)) throw Object.assign(new Error('Star not found'), { status: 404 }); return { star: { designation: one[1] } }; }
    if (p.includes('/scan/devices')) { w.asked = (w.asked || 0) + 1; if (w.down) throw w.down; return { devices: star(w.place) === 'DELTA' && !w.flight ? w.centres : [] }; }
    const mark = p.match(/^\/devices\/(DC\w+)$/); if (mark) { w.reads = (w.reads || 0) + 1; if (w.flight || star(w.place) !== 'LAMA') throw Object.assign(new Error('Not your device'), { status: 403 }); return { device_code: mark[1], description: 'x', owner: { name: 'Keeper' }, comments: [...(w.plans || {})[mark[1]] || [], ...(w.comments[mark[1]] || [])] }; }
    const lab = p.match(/^\/devices\/(\w+)\/research$/); if (lab) return { research: w.topics[lab[1]] };
    if (p.includes('/stars')) return { stars: [] };
    const o = p.match(/^\/locations\/([^/-]+)$/); if (o) return sys(o[1]); if (p.startsWith('/locations/')) return { resource_sites: [] };
    if (p.startsWith('/devices?')) return { devices: p.includes(TWO) ? [] : structuredClone(dev.map(d => d.device_code === SHIP ? { ...d, location: w.flight ? null : w.place } : d)) };
    if (p === '/replicants/' + TWO) return { name: 'T-2', location: 'HOME-2-L5', hosted_device_code: HUB };
    return { name: 'T-1', location: w.flight ? null : w.place, travel: w.flight, hosted_device_code: SHIP, printing: w.print, print_queue: [] };
  };
  Object.assign(w, { centres: [{ device_code: 'AB000001', device_type: 'replicant_interface', location: 'DELTA-OBJ-1', owner_name: 'Kepler' }], topics: { AB000001: [{ topic: 'crystals', title: 'Crystal Epitaxy', completed: false }, { topic: 'old', title: 'Known', completed: true }, { topic: 'echo', title: 'Builder’s Echo', completed: false }, { topic: '../travel', title: 'Bad', completed: false }] } });
  w.comments = {}; w.beacons = [1, 2, 3].map(i => ({ device_code: 'DC00000' + i, location: 'LAMA-OORT', message: '== PROJECT ' + 'ABC'[i - 1] + ' ==\nIt needs ' + i + ' things. Comment here to join, and print cargo vessel.', comments: i }));
  const post = async (p, b) => {
    const mark = p.match(/^\/devices\/(DC\w+)$/); if (mark) { assert.ok(!w.flight); assert.equal(w.place, 'LAMA-OORT'); assert.deepEqual(Object.keys(b), ['command', 'message']); assert.equal(b.command, 'comment'); w.post.push('comment ' + mark[1]); if (w.shut) throw Object.assign(new Error('No room'), { status: 400 }); (w.comments[mark[1]] ||= []).push({ replicant_name: 'T-1', comment: b.message }); if (w.lose) { w.lose = false; throw new Error('timeout'); } return { status: 'comment_added' }; }
    const r = p.match(/^\/devices\/(\w+)\/research\/(.+)$/); if (r) { w.post.push('study ' + r[2]); assert.ok(!w.flight); assert.equal(w.place, w.centres.find(x => x.device_code === r[1]).location); if (w.lose) { w.lose = false; throw new Error('timeout'); } if (w.shut === r[2]) throw Object.assign(new Error('Complete the training simulation first'), { status: 403 }); const x = w.topics[r[1]].find(y => y.topic === r[2]); if (x.completed) throw Object.assign(new Error('Already completed'), { status: 409 }); x.completed = true; return { topic: x.topic, unlocked_blueprints: ['sensor_array', 'compute_core'] }; }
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
  const sp = new Store({ get: withWhole(get), post, stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'trail-')), 'state.json'), () => w.t); sp.live = true;
  const planner = new Planner(sp); planner.p.auto = {}; planner.p.minimum = {}; Object.assign(planner.p, { on: true, place: B });
  const old = () => { for (const [k, a] of Object.entries(sp.d.responses)) if (!/^\/locations\/[^/-]+$/.test(k)) a.t = 0; }, tell = (t, ok) => { old(); return runCommand(t, { sp, planner, ok }); };
  const run = async n => { for (let i = 0; i < n; i++) { w.t += 10000; if (w.flight && Date.parse(w.flight.arrives_at) <= w.t) { w.place = w.flight.destination.includes('-') ? w.flight.destination : w.flight.destination + '-2-L4'; w.flight = null; } old(); await planner.tick(); } };
  const begin = async () => { await sp.get('/locations/SOL'); return tell('follow the trail', true); };
  return { w, sp, planner, tell, run, begin };
}
const IN = 'via TWAFFY TWAFFY-OBJ-1', OUT = 'via DELTA DELTA-OBJ-2 HOME';

test('reads the names behind the arrows and leaves everything else alone', () => {
  assert.deepEqual(namesIn(START, 'SOL').map(x => x.star), ['FERN']); assert.deepEqual(namesIn('TURN BACK ▸ GABEL system\nGO ON ▸ HANNE system'), [{ star: 'GABEL', label: 'TURN BACK ▸ GABEL system' }, { star: 'HANNE', label: 'GO ON ▸ HANNE system' }]);
  assert.deepEqual(namesIn('Next one waits in the IVAR system.').map(x => x.star), ['IVAR']); assert.deepEqual(namesIn('The trail ends here.'), []); assert.deepEqual([...namesIn('NEXT LOG ▸ SOL system'), ...namesIn('Back to the SOL system.')].map(x => x.star), ['SOL', 'SOL']); assert.deepEqual(namesIn('NEXT LOG ▸ FERN system', 'FERN'), []);
  assert.deepEqual(namesIn('IF HE STOPS ▸ FERN system\nIF HE GOES ON ▸ TAR system, FTL off').map(x => x.star), ['FERN', 'TAR'], 'short names count with “system” behind them'); assert.deepEqual(namesIn('This is my last beacon. The next stop is SOL.\nTell the AMI in the FTL system.').map(x => x.star), ['SOL']); assert.deepEqual(namesIn('The next stop is SOL.\nTHE TRAIL ENDS HERE ▸ This was Home. Go back.'), []);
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
  const v = world({ FERN: 'Tully, the end' }); await v.begin(); await v.tell('research at DELTA'); await v.run(1); assert.equal(v.w.post[0], TO_DELTA); v.planner.p.trail.started = null; await v.run(1); assert.ok(v.planner.p.trail.started, 'with a stop too');
});
test('on the way home too, days of flight need another yes', async () => {
  const u = world({ FERN: 'Tully. NEXT LOG ▸ GABEL system' }), { w, planner, tell, run, begin } = u, closed = Object.assign(new Error('Gate closed'), { status: 400 }); await begin(); await run(1); await tell('cancel trail'); w.refused = b => b.via ? closed : null; await run(30); const n = w.post.length, asked = w.dry.length;
  assert.equal(w.place, 'FERN-2-L4'); assert.match((await planner.snapshot()).trail.text, /HOME-BELT-1 is 10 days away, even through the wormhole.*“cancel trail” again to fly home anyway/); await run(20); assert.deepEqual([w.post.length, w.dry.length], [n, asked], 'waits');
  await tell('cancel trail'); await run(2); assert.equal(w.post.at(-1), B, 'the long way, because the user wants it'); assert.equal(w.post.length, n + 1);
  const v = world({ FERN: 'Tully. NEXT LOG ▸ GABEL system', GABEL: 'the end, Tully' }); await v.begin(); await v.run(1); await v.tell('cancel trail'); v.w.refused = b => b.via ? closed : null; await v.run(30); v.w.refused = null; await v.tell('follow the trail', true); await v.run(60); assert.deepEqual(v.w.post.slice(1), ['scan', 'GABEL', 'scan', B + ' ' + OUT], 'goes on, and the gate is tried again');
});
const LOG2 = 'Tully.\nIF HE WAITS ▸ GABEL system\nIF HE SETS OFF ▸ HANNE system', TO_DELTA = 'DELTA ' + IN;
test('a stop at the research centre: on the next flight, before the choice, each open topic once, then the trail goes on', async () => {
  const u = world({ FERN: LOG2, HANNE: 'the end, Tully' }), { w, planner, tell, run, begin } = u; assert.match((await tell('stop at the research centre in DELTA')).text, /no trail is being followed/); await begin(); await run(4); assert.ok(planner.p.trail.choice); await tell('cancel trail'); await run(10); assert.equal(w.place, B); const n = w.post.length;
  const r = await tell('Add a stop at Delta’s research centre'); assert.match(r.text, /stops at the research centre in DELTA first when it goes on with the trail.*“follow the trail” or “take the path to GABEL” or “take the path to HANNE”/); assert.ok(!r.question); await run(5); assert.equal(w.post.length, n, 'waits for the next flight'); assert.match((await tell('trail')).text, /Its next flight stops at the research centre in DELTA first/); assert.match((await tell('research at delta')).text, /ordered already/);
  assert.match((await tell('take the path to HANNE')).text, /takes the path to HANNE, after a stop at the research centre in DELTA/); await run(1); assert.match((await planner.snapshot()).trail.text, /on the way to the research centre in DELTA$/); w.shut = 'crystals'; await run(40);
  assert.deepEqual(w.post.slice(n), [TO_DELTA, 'DELTA-OBJ-1', 'study crystals', 'study echo', 'HANNE', 'scan'].concat(w.post.slice(n + 6))); assert.equal(planner.p.trail.stop, null); assert.ok(!w.post.some(x => /travel|old/.test(x))); const log = planner.p.log.map(l => l.text).join('\n');
  assert.match(log, /“Builder’s Echo” is studied, it unlocked Sensor Array, Compute Core/); assert.match(log, /“Crystal Epitaxy” can’t be studied: Complete the training simulation first/); assert.match(log, /The stop at the research centre in DELTA is over: 1 studied, 1 not possible yet \(Crystal Epitaxy\)/);
});
test('a stop goes ahead while a choice is open, and the choice is asked for afterwards. It survives a lost reply, a restart and an outage', async () => {
  const u = world({ FERN: LOG2 }), { w, planner, tell, run, begin } = u; await begin(); await run(4); assert.ok(planner.p.trail.choice); w.down = Object.assign(new Error('down'), { status: 503 }); w.lose = true; const r = await tell('stop at the research centre'); assert.match(r.text, /DELTA next, .*Now: 2 logs found, next: fly to the research centre in DELTA/); await run(20); assert.equal(planner.p.trail.stop.sites, undefined, 'an outage is no answer'); assert.ok(planner.p.trail.stop); w.down = null; await run(60);
  assert.deepEqual(w.post.slice(2), ['DELTA', 'DELTA-OBJ-1', 'study crystals', 'study crystals', 'study echo']); assert.match((await planner.snapshot()).trail.text, /the log at FERN leaves you a choice/); await tell('cancel trail'); await run(5); assert.equal(w.post.at(-1), B + ' via DELTA-OBJ-2 HOME');
});
test('a stop: no centre, no topics, several centres, a refused flight, cancelled, too far, and another star', async () => {
  const at = async (x, n = 40) => { const u = world({ FERN: 'Tully. NEXT LOG ▸ GABEL system', GABEL: LOG2.replace('GABEL', 'IVAR') }); await u.begin(); Object.assign(u.w, x); await u.tell('research at DELTA'); await u.run(n); return { ...u, log: u.planner.p.log.map(l => l.text).join('\n') }; };
  let u = await at({ centres: [] }); assert.match(u.log, /No research centre is to be found in DELTA, the trail goes on/); assert.equal(u.w.asked, 3); assert.deepEqual(u.w.post, [TO_DELTA, 'FERN', 'scan', 'GABEL', 'scan']);
  u = await at({ topics: { AB000001: [] } }); assert.match(u.log, /No topic is offered at/); assert.ok(u.w.post.includes('FERN')); u = await at({ topics: { AB000001: [{ topic: 'old', completed: true }] } }); assert.match(u.log, /Everything at the research centre in DELTA is studied already/);
  u = await at({ centres: [{ device_code: 'AB000001', device_type: 'replicant_interface', location: 'DELTA-OBJ-1' }, { device_code: 'AB000002', device_type: 'replicant_interface', location: 'DELTA-3' }, { device_code: 'AB000003', device_type: 'replicant_interface', location: 'FERN-1' }], topics: { AB000001: [{ topic: 'a', title: 'A' }], AB000002: [{ topic: 'b', title: 'B' }] } }); assert.deepEqual(u.w.post.slice(1, 5), ['DELTA-OBJ-1', 'study a', 'DELTA-3', 'study b']); assert.match(u.log, /is over: 2 studied/);
  u = await at({ refused: (b, what) => what === 'travel' && b.destination === 'DELTA-OBJ-1' && !b.dry_run ? Object.assign(new Error('Closed'), { status: 400 }) : null }, 120); assert.match(u.log, /The stop at the research centre in DELTA is left out/); assert.ok(u.w.post.includes('FERN')); assert.equal(u.planner.p.on, true);
  u = await at({}, 0); assert.match((await u.tell('cancel the stop')).text, /There is no stop at the research centre in DELTA any more/); await u.run(40); assert.ok(!u.w.post.some(x => /^DELTA|study/.test(x)));
  u = await at({ refused: b => b.via ? Object.assign(new Error('Gate closed'), { status: 400 }) : null }); assert.deepEqual(u.w.post, []); assert.match((await u.planner.snapshot()).trail.text, /the research centre in DELTA is 10 days away.*“cancel the stop”/); u.w.refused = null; await u.tell('cancel the stop'); await u.run(3); assert.equal(u.w.post[0], 'FERN ' + IN);
  u = await at({}, 0); assert.match((await u.tell('research at NOWHERE')).text, /don’t know the star NOWHERE/); assert.equal(u.planner.p.trail.stop.star, 'DELTA');
  for (const x of ['Add a stop at Delta’s research centre', 'stop at the research centre in DELTA', 'visit the datacentre in DELTA', 'cancel the stop', 'research at DELTA']) assert.equal(isFreeText(x), false, x);
});
test('a stop at project beacons: after the log here, it reads them, waits for the user’s pick, comments once and goes on', async () => {
  const u = world({ FERN: 'Tully. NEXT LOG ▸ GABEL system', GABEL: 'Tully, the end' }), { w, planner, tell, run, begin } = u; assert.match((await tell('read the project beacons at LAMA')).text, /belongs to the trail/); assert.match((await tell('sign up for project 1')).text, /No project beacons have been read yet/); assert.match((await tell('projects')).text, /No project beacons/); await begin(); await run(1);
  const r = await tell('read the project beacons at lama'); assert.ok(!r.question); assert.match(r.text, /flies to LAMA on its next flight, reads the beacons there and waits.*Nothing is posted before that/); assert.match((await tell('stop at LAMA to read the beacons')).text, /ordered already/); assert.match((await tell('stop at the research centre in DELTA')).text, /already makes a stop in LAMA/); await run(30);
  assert.deepEqual(w.post, ['FERN ' + IN, 'scan', 'LAMA', 'scan'], 'the log at FERN first, then it waits'); assert.match((await planner.snapshot()).trail.text, /has read the project beacons in LAMA.*“sign up for project 1”/); assert.equal(planner.hasWork, false); assert.match(planner.p.log.map(l => l.text).join('\n'), /3 beacons read in LAMA: PROJECT A, PROJECT B, PROJECT C/);
  const l = (await tell('projects')).text; assert.match(l, /Project 2, beacon DC000002 at LAMA-OORT, 2 comments\n== PROJECT B ==\nIt needs 2 things/); w.plans = { DC000003: [{ replicant_name: 'Keeper', comment: 'Mostly conventional.' }, { replicant_name: 'X', comment: 'I am in' }] }; delete planner.p.projects.list[2].more; assert.match((await tell('project 3')).text, /things. Comment here[^\n]*\nMostly conventional\.$/, 'the specification stands in the comment of its owner'); w.plans = {}; assert.ok(!/bad code|elsewhere/.test(l)); assert.match((await tell('project 3')).text, /^Project 3,/); assert.equal(planner.p.prints.length, 0, 'what a beacon says is only shown');
  assert.match((await tell('sign up for project 7')).text, /no project 7/); const a = await tell('sign up for project 2'); assert.equal(a.question, 'Sign up'); assert.match(a.text, /T-1 leaves this comment on the beacon of “PROJECT B” at LAMA-OORT: “Count me in[^”]*” Every player who comes by can read it/); await run(5); assert.equal(w.post.length, 4, 'nothing without a yes');
  w.lose = true; assert.match((await tell('sign up for project 2', true)).text, /signs up for “PROJECT B”, then the trail goes on/); await run(40); assert.deepEqual(w.post.slice(4, 8), ['LAMA-OORT', 'comment DC000002', 'GABEL', 'scan'], 'a lost reply leads to no second comment'); assert.deepEqual(w.comments, { DC000002: [{ replicant_name: 'T-1', comment: TEXT }] });
  assert.equal(planner.p.projects.signed.title, 'PROJECT B'); assert.match((await tell('sign up for DC000001', true)).text, /signed up for “PROJECT B” already/); assert.match((await tell('projects')).text, /^Signed up for “PROJECT B”/);
});
test('project beacons: own words, a full beacon, a refusal, none there, cancelled', async () => {
  const at = async x => { const u = world({ FERN: 'Tully. NEXT LOG ▸ GABEL system', GABEL: 'Tully, the end' }); await u.begin(); Object.assign(u.w, x); await u.tell('read the beacons at LAMA'); await u.run(20); return { ...u, log: () => u.planner.p.log.map(l => l.text).join('\n') }; };
  let u = await at({}); await u.tell('sign up for DC000003: Hello there!', true); await u.run(30); assert.deepEqual(u.w.comments.DC000003.map(c => c.comment), ['Hello there!']); assert.ok(u.w.post.includes('GABEL'));
  u = await at({ comments: { DC000001: Array.from({ length: 20 }, () => ({ replicant_name: 'X', comment: 'y' })) } }); await u.tell('sign up for project 1', true); await u.run(10); assert.match(u.log(), /No sign-up for “PROJECT A”: its beacon takes no more than 20 comments/); assert.ok(!u.w.post.some(x => /comment/.test(x))); assert.match((await u.planner.snapshot()).trail.text, /has read the project beacons/); await u.tell('sign up for project 2', true); await u.run(10); assert.ok(u.w.post.includes('comment DC000002'));
  u = await at({ shut: true }); await u.tell('sign up for project 1', true); await u.run(30); assert.equal(u.w.post.filter(x => /comment/.test(x)).length, 3); assert.match(u.log(), /No sign-up for “PROJECT A”: the game server refused the comment: No room/); assert.equal(u.w.place, 'LAMA-OORT'); assert.match((await u.tell('cancel the stop')).text, /no stop at the project beacons in LAMA any more/); await u.run(10); assert.ok(u.w.post.includes('GABEL')); assert.match((await u.tell('sign up for project 1')).text, /makes no stop in LAMA/);
  u = await at({ beacons: [] }); assert.match(u.log(), /No beacon is to be found in LAMA, the trail goes on/); await u.run(10); assert.ok(u.w.post.includes('GABEL'));
  for (const x of ['read the project beacons at LAOWAOI', 'stop at LAOWAOI to read the beacons', 'projects', 'project 2', 'sign up for project 2', 'sign up for project 2: Hello, we would like to help you with this one!']) assert.equal(isFreeText(x), false, x); assert.equal(isFreeText('what is a megastructure and how do I sign up for one?'), true);
});
test('going on with the trail waits for a foothold or tour that began meanwhile', async () => {
  for (const say of ['take the path to HANNE', 'follow the trail']) {
    const u = world({ FERN: LOG2, HANNE: 'the end, Tully' }), { w, planner, tell, run, begin } = u; await begin(); await run(4); await tell('cancel trail'); await run(10); assert.equal(w.place, B); const n = w.post.length; await tell('stop at the research centre'); planner.p.departure = 'HOME-1'; w.refused = b => b.destination === 'HOME-1' ? Object.assign(new Error('not yet'), { status: 400 }) : null;
    const r = await tell(say, true); if (/HANNE/.test(say)) assert.match(r.text, /It comes after the trip to HOME-1/); await run(5); assert.ok(!w.post.slice(n).some(x => /^DELTA/.test(x)), say); assert.match((await planner.snapshot()).trail.text, /comes after the trip to HOME-1/); planner.p.departure = null; await run(2); assert.equal(w.post.at(-1), TO_DELTA); assert.ok(planner.p.trail.started);
  }
});
const DEAD = 'Tully.\n\nTHE TRAIL ENDS HERE ▸ This was Mostly Instructions. Go back to an earlier choice: there is another way home.', FOUND = 'Tully. I can’t go back, and I need not.\n\nTHE TRAIL ENDS HERE ▸ He is home.';
test('try all paths: understood in several wordings, a dead end is told from the way home', () => {
  for (const x of ['Iterate through the options for the way home on your own', 'try all paths', 'Try the remaining paths one after another.', 'choose the path yourself', 'explore every branch', 'find the way home on your own', 'try all options', 'follow the trail without asking']) { assert.equal(parseSolo(x), 'on', x); assert.equal(isFreeText(x), false, x); }
  for (const x of ['let me choose the path', 'I choose the paths', 'I’ll decide the path', 'stop trying paths']) assert.equal(parseSolo(x), 'off', x);
  for (const x of ['follow the trail', 'take the path to GABEL', 'trail', 'cancel trail', 'try to find all options for more conductive', 'find a way to get all drones home', 'complete the mission', 'explore on']) assert.equal(parseSolo(x), null, x);
  assert.equal(leadsHome(DEAD), false); assert.equal(leadsHome(FOUND), true); assert.equal(leadsHome('Tully. Home.'), false);
});
test('try all paths: goes on by itself after a choice and a dead end, skips known systems, and comes home once a log is the way home', async () => {
  const u = world({ FERN: 'Tully.\nA ▸ GABEL system\nB ▸ HANNE system\nC ▸ KILO system', GABEL: DEAD, HANNE: 'Tully.\nD ▸ GABEL system\nE ▸ IVAR system\nF ▸ JUNO system', IVAR: 'Tully. NEXT LOG ▸ FERN system', JUNO: FOUND, KILO: DEAD }), { w, planner, tell, run, begin } = u; assert.match((await tell('try all paths')).text, /No trail/); await begin(); await run(12);
  assert.deepEqual(w.post, ['FERN ' + IN, 'scan'], 'without the order it waits for you'); const a = await tell('Iterate through the options for the way home on your own'); assert.match(a.text, /tries the paths by itself: GABEL, HANNE, KILO and what new logs name, until one leads home.*comes back to HOME-BELT-1/); assert.equal(a.question, undefined);
  await run(1); assert.equal(w.post.at(-1), 'GABEL'); assert.match((await planner.snapshot()).trail.text, /2 logs found, 2 more paths to try, on the way to GABEL/); assert.ok(planner.hasWork || w.flight); await run(60);
  assert.deepEqual(w.post, ['FERN ' + IN, 'scan', 'GABEL', 'scan', 'HANNE', 'scan', 'IVAR', 'scan', 'JUNO', 'scan', B + ' ' + OUT], 'each system once, KILO is not needed any more'); assert.equal(w.place, B); assert.ok(planner.p.trail.finished); assert.equal(planner.p.trail.found, 'JUNO');
  const said = planner.p.log.map(l => l.text).join('\n'); assert.match(said, /takes the path to HANNE, 1 more left to try/); assert.match(said, /Log 5 of the trail found at IVAR, it leads on to FERN, where you have been already/); assert.match(said, /found at JUNO, this is the way home/);
});
test('try all paths: an open path to a system visited since is not flown again, and after a last path without a log it stays at home', async () => {
  const u = world({ FERN: 'Tully.\nA ▸ GABEL system\nB ▸ HANNE system\nC ▸ IVAR system\nD ▸ JUNO system', GABEL: 'Tully. NEXT LOG ▸ HANNE system', HANNE: DEAD, IVAR: DEAD }), { w, planner, tell, run, begin } = u; await begin(); await tell('try all paths'); await run(90); const all = ['FERN ' + IN, 'scan', 'GABEL', 'scan', 'HANNE', 'scan', 'IVAR', 'scan', 'JUNO', 'scan', 'scan', 'scan', B + ' ' + OUT];
  assert.deepEqual(w.post, all); assert.match(planner.p.log.map(l => l.text).join('\n'), /All paths of the trail are tried, your vessel comes home/); await tell('follow the trail', true); await run(10); assert.deepEqual(w.post, all); assert.ok(planner.p.trail.finished);
});
test('the last log only says that the next stop is Sol, and paths an earlier version could not read are caught up on', async () => {
  const LAST = 'Tully. This is my last beacon. The next stop is SOL.', logs = { FERN: 'Tully.\nA ▸ GABEL system\nB ▸ KILO system', GABEL: 'Tully.\nA ▸ HANNE system\nB ▸ TAR system', HANNE: LAST, TAR: DEAD };
  const u = world(logs); await u.begin(); await u.tell('try all paths'); await u.run(120); assert.deepEqual(u.w.post.map(x => x.split(' ')[0]), ['FERN', 'scan', 'GABEL', 'scan', 'HANNE', 'scan', 'SOL', 'scan', 'scan', 'scan', B]); assert.equal(u.planner.p.trail.found, 'SOL'); assert.match((await u.tell('follow the trail', true)).text, /TAR/, 'the rest can still be read');
  const v = world(logs), { w, planner, tell, run, begin } = v; await begin(); await tell('try all paths'); for (let i = 0; i < 90 && planner.p.trail.logs.length < 4; i++) await run(1); const k = planner.p.trail; assert.equal(k.logs.at(-1).star, 'HANNE');
  w.scanned.add('KILO'); await v.sp.get('/locations/KILO'); Object.assign(k, { over: true, ended: 'HANNE', next: null, choice: null, open: [{ star: 'KILO', label: '', tried: true }] }); const n = w.post.length; for (let i = 0; i < 9 && w.post.length === n; i++) await run(1); assert.match(w.post.at(-1), /^HOME-BELT-1/, 'what 1.12.1 did');
  const q = await tell('follow the trail'); assert.equal(q.question, 'Follow it'); assert.match(q.text, /Logs it has already name TAR and SOL, where it has not been/); assert.match((await tell('follow the trail', true)).text, /Now: .*on the way to HOME-BELT-1\./); await run(1); assert.match((await planner.snapshot()).trail.text, /goes on to TAR once your vessel has arrived at HOME-BELT-1/);
  await run(120); assert.deepEqual(w.post.slice(n + 1).map(x => x.split(' ')[0]), ['TAR', 'scan', 'SOL', 'scan', 'scan', 'scan', B]); assert.equal(k.found, 'SOL'); assert.ok(k.finished); assert.match((await tell('follow the trail', true)).text, /done already/); await run(5); assert.equal(w.place, B);
});
test('try all paths: when none leads home it comes back in the end, and a new order does not fly anywhere', async () => {
  const u = world({ FERN: 'Tully.\nA ▸ GABEL system\nB ▸ HANNE system', GABEL: DEAD, HANNE: DEAD }), { w, planner, tell, run, begin } = u; await begin(); await tell('try all paths'); await run(60); assert.deepEqual(w.post, ['FERN ' + IN, 'scan', 'GABEL', 'scan', 'HANNE', 'scan', B + ' ' + OUT]); assert.equal(w.place, B); assert.equal(planner.p.trail.found, undefined);
  assert.match((await tell('follow the trail', true)).text, /done already/); assert.match((await tell('try all paths')).text, /All paths of the trail are tried already/); await run(5); assert.equal(w.post.length, 7);
});
test('try all paths: a system without a log, a refused flight and one of many days are left out, only the last one is asked about', async () => {
  const no = Object.assign(new Error('Closed'), { status: 403 }), u = world({ FERN: 'Tully.\nA ▸ REMOTE system\nB ▸ BEYOND system\nC ▸ GABEL system\nD ▸ HANNE system\nE ▸ IVAR system', IVAR: DEAD }), { w, planner, tell, run, begin } = u; w.refused = b => b.destination === 'HANNE' ? no : null; await begin(); await tell('try all paths'); await run(150);
  assert.deepEqual(w.post, ['FERN ' + IN, 'scan', 'GABEL', 'scan', 'scan', 'scan', 'IVAR', 'scan']); const said = planner.p.log.map(l => l.text).join('\n'); assert.match(said, /path to HANNE is left out/); const x = (await planner.snapshot()).trail; assert.match(x.text, /(REMOTE|BEYOND) is \d+ days away.*“follow the trail” to fly there anyway/); assert.equal(planner.hasWork, false); const n = w.dry.length; await run(20); assert.equal(w.dry.length, n, 'asks once, not back and forth');
  await tell('follow the trail', true); await run(1); assert.match(w.post.at(-1), /^(REMOTE|BEYOND)/);
});
test('try all paths: a refusal that passes does not cost a path, and an outage counts for nothing', async () => {
  const no = Object.assign(new Error('Busy'), { status: 409 }), down = Object.assign(new Error('Down'), { status: 500 }), u = world({ FERN: 'Tully.\nA ▸ GABEL system\nB ▸ HANNE system', GABEL: FOUND }), { w, planner, tell, run, begin } = u; let n = 0; w.refused = b => b.destination === 'GABEL' && n++ < 7 ? (n > 5 ? no : down) : null; await begin(); await tell('try all paths'); await run(150); assert.ok(!w.post.includes('HANNE'), w.post.join()); assert.equal(planner.p.trail.found, 'GABEL'); assert.equal(w.place, B);
  const v = world({ FERN: 'Tully.\nA ▸ GABEL system\nB ▸ HANNE system', GABEL: 'Tully. NEXT LOG ▸ IVAR system', IVAR: FOUND }), c = {}; v.w.refused = b => ['GABEL', 'IVAR'].includes(b.destination) && (c[b.destination] = (c[b.destination] || 0) + 1) < 3 ? no : null; await v.begin(); await v.tell('try all paths'); await v.run(150); assert.deepEqual(v.w.post.slice(2), ['GABEL', 'scan', 'IVAR', 'scan', B + ' ' + OUT], 'two refusals each, not four in a row');
});
test('try all paths: the way back to the first log is the way home too, and you can take the choice back', async () => {
  const u = world({ FERN: 'Tully.\nA ▸ SOL system\nB ▸ GABEL system' }), { w, planner, tell, run, begin } = u; await begin(); await tell('try all paths'); await run(90); assert.deepEqual(w.post.slice(2).map(x => x.split(' ')[0]), ['SOL', 'scan', 'scan', 'scan', B]); assert.equal(planner.p.trail.found, 'SOL');
  const v = world({ FERN: 'Tully.\nA ▸ GABEL system\nB ▸ HANNE system', GABEL: DEAD }); await v.begin(); await v.tell('try all paths'); for (let i = 0; i < 20 && v.w.post.at(-1) !== 'GABEL'; i++) await v.run(1); assert.equal(v.w.post.at(-1), 'GABEL'); assert.match((await v.tell('let me choose the path')).text, /you choose the paths/); await v.run(30); assert.deepEqual(v.w.post.slice(2), ['GABEL', 'scan']); assert.match((await v.planner.snapshot()).trail.text, /ends at GABEL\. Go back to an earlier choice with “take the path to HANNE”/);
  assert.match((await v.tell('take the path to FERN')).text, /have the log from FERN already.*Paths left to take: HANNE/); assert.match((await v.tell('cancel trail')).text, /comes home/); assert.match((await v.tell('try all paths')).text, /When your vessel follows the trail again, it tries the paths by itself: HANNE/);
});
