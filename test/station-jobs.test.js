// Station jobs: a freighter with materials, the flight, the job board, and each kind of contract against a small colony station that plays by the rules of the guide
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../store.js';
import { Planner } from '../planner.js';
import { runCommand } from '../commands.js';
import * as M from '../dashboard/model.js';
import { read, KIT } from '../station-jobs.js';

const ME = 'AAAAAAAA', TWO = 'EEEEEEEE', FIVE = '55555555', SHIP = 'BBBBBBBB', HUB = 'CCCCCCCC', FAST = 'FA57FA57', FACTORY = 'FAC70001', B = 'HOME-BELT-1', PORT = 'PORTIA-OBJ-1', FAR = 'FARAWA-OBJ-2', HOUR = 3600e3, iso = t => new Date(t).toISOString(), star = o => String(o || '').split('-')[0];
const COSTS = { survey_drone: { structural: 60, conductive: 30, silicates: 15, carbon: 10, rares: 5 }, solar_collector: { structural: 40, silicates: 20 }, ftl_relay: { structural: 90 }, cargo_freighter: { structural: 300 }, colony_shuttle: { structural: 900 }, compute_core: { rares: 15 } }, TIME = { survey_drone: 300, solar_collector: 600, ftl_relay: 900, cargo_freighter: 3000, colony_shuttle: 9000, compute_core: 200 };
const FEATURES = { survey_drone: ['cruise', 'survey', 'stow'], solar_collector: ['cruise', 'power'], ftl_relay: ['cruise', 'relay', 'stow'], cargo_freighter: ['surge', 'cruise', 'transport'], colony_shuttle: ['cruise', 'surge', 'modular'], compute_core: ['stow'] };
const fail = (status, text) => { throw Object.assign(new Error(text), { status }); }, RACE = 1.5 * HOUR, HAUL = 1.7 * HOUR, HOP = 5 * 60e3;
const GATHER = { id: 42, faction: 'crew', title: 'Structural Supply Run', description: 'The Mechanics need 120 structural resources delivered to the station stores.', objectives_summary: 'Gather 120 structural', objectives: { type: 'gather_resources', station_location: PORT, resource: 'structural', quantity: 120 } };
const SCAN = { id: 43, faction: 'leader', title: 'Survey PORTIA-4', description: 'The Junta wants a full scan of the fourth planet. Travel there, scan, and report back.', objectives_summary: 'Scan PORTIA-4 and return to station', objectives: { type: 'scan_body', station_location: PORT, target_body: 'PORTIA-4' } };
const DEPLOY = { id: 44, faction: 'crew', title: 'More Light', description: 'Set up a collector near the second planet.', objectives_summary: 'Deploy 1 solar_collector at PORTIA-2', objectives: { type: 'deploy_device', station_location: PORT, device_type: 'solar_collector', quantity: 1, location: 'PORTIA-2' } };
const DELIVER = { id: 45, faction: 'trader', title: 'Relief Goods', description: 'The outpost at the third planet is running low.', objectives_summary: 'Deliver 60 carbon to PORTIA-3', objectives: { type: 'deliver_resources', station_location: PORT, resource: 'carbon', quantity: 60, destination: 'PORTIA-3' } };
const COURIER = { id: 46, faction: 'trader', title: 'Freight Run', description: 'Los Coyotes have a cargo shuttle that needs delivering to Far Station.', objectives_summary: 'Transport colony_shuttle to Far Station', objectives: { type: 'courier', station_location: PORT, device_type: 'colony_shuttle', destination_station: 'far', destination_location: FAR }, gives: 'colony_shuttle' };
const ODD = { id: 47, faction: 'crew', title: 'Sing Along', description: 'The Mechanics want a song.', objectives_summary: 'Perform at the bar', objectives: { type: 'perform', mood: 'cheerful' } };

function world({ board = [GATHER], others = 0, freighters = 3, credit = FIVE } = {}) { // credit: who the station's list names for our jobs
  const w = { t: Date.parse('2026-01-01T10:00:00Z'), post: [], at: B, flight: null, print: null, board: board.map(j => ({ tier: 1, deadline_hours: 24, rewards_summary: '85 XP, 150 volatiles', reputation_reward: 10, ...j })), active: null, done: [], failed: 0, ready: null, reads: [], refuse: null, lose: null, mapped: false, scanned: [], strict: 0, n: 0, inv: { [B]: { structural: 9000, conductive: 9000, silicates: 9000, carbon: 9000, rares: 900, volatiles: 900 } } };
  const d = (device_code, device_type, replicant_code, x = {}) => ({ device_code, device_type, replicant_code, status: 'idle', location: B, stowed_in_device_code: null, operational_capacity: 100, features: FEATURES[device_type] || [], ...(device_type === 'cargo_freighter' ? { cargo_capacity: 500, cargo_used: 0, cargo: [] } : {}), ...x });
  w.make = (type, at, x) => { const y = d('DE' + String(++w.n).padStart(6, '0'), type, FIVE, { location: at, ...x }); w.dev.push(y); return y; };
  w.dev = [d(SHIP, 'heaven_vessel', ME, { features: ['print', 'cruise', 'surge', 'cradle'] }), d(HUB, 'system_hub', TWO, { location: 'HOME-2-L5', status: 'relaying' }), d(FAST, 'racing_vessel', FIVE, { features: ['print', 'cruise', 'surge', 'cradle'], stow_capacity: 5 }), d('0A77', 'replicant_matrix', FIVE, { location: null, stowed_in_device_code: FAST }), d(FACTORY, 'autofactory', ME, { features: ['print'] }), ...Array.from({ length: freighters }, (_, i) => d('F4E1000' + i, 'cargo_freighter', ME))];
  const near = s => s === 'HOME' || (!w.flight && star(w.at) === s), here = x => x.device_code === FAST ? { ...x, location: w.flight ? null : w.at, travel: w.flight, status: w.flight ? 'travelling' : w.print ? 'printing' : 'idle', stow_used: w.dev.filter(y => y.stowed_in_device_code === FAST).length } : x, inside = x => x.stowed_in_device_code === FAST;
  const reach = x => x.device_code === FAST || inside(x) || (!x.travel || star(x.travel.destination) === star(x.from) ? near(star(x.location || x.from)) : false);
  const job = j => ({ id: j.id, station_slug: 'port', station_name: 'Port Station', title: j.title, description: j.description, faction: j.faction, tier: j.tier, status: j.status || 'available', objectives: j.objectives, objectives_summary: j.objectives_summary, rewards_summary: j.rewards_summary, reputation_reward: j.reputation_reward, deadline_hours: j.deadline_hours, accepted_at: j.from || null, expires_at: j.until ? iso(j.until) : null, completed_at: null, ...(j.provided ? { provided: j.provided } : {}) });
  const get = async p => {
    w.reads.push(p);
    if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicant_cooperation: 'shared', replicants: [{ replicant_code: ME, current_star: 'HOME' }, { replicant_code: TWO, current_star: 'HOME' }, { replicant_code: FIVE, current_star: star(w.at) }] };
    if (p === '/blueprints') return { blueprints: Object.keys(COSTS).map(t => ({ device_type: t, print_time: TIME[t], resources: COSTS[t], features: FEATURES[t], components: {} })) };
    if (p.startsWith('/inventory')) { const l = Object.entries(w.inv).map(([location, items]) => ({ location, items: { ...items } })), one = (p.match(/location=([\w-]+)/) || [])[1]; return { locations: one ? l.filter(x => x.location === one) : l }; }
    if (p === '/tutorials') return { tutorials: [] };
    if (p === '/stations') return { stations: [{ name: 'Port Station', slug: 'port', location: PORT, available_jobs: w.board.length }, { name: 'Far Station', slug: 'far', location: FAR, available_jobs: 3 }] };
    if (p === '/stations/port') return { slug: 'port', contributors: [...(others ? [{ replicant_code: 'ABCDEF01', replicant_name: 'Else', jobs_completed: others }] : []), ...(w.done.length ? [{ replicant_code: credit, replicant_name: 'T-5', jobs_completed: w.done.length }] : [])] };
    if (p === '/stations/port/jobs') { if (w.flight || w.at !== PORT) fail(400, 'No replicant at Port Station'); return { station: 'port', jobs: w.board.map(({ objectives, ...j }) => ({ id: j.id, faction: j.faction, tier: j.tier, title: j.title, description: j.description, objectives_summary: j.objectives_summary, rewards_summary: j.rewards_summary, reputation_reward: j.reputation_reward, deadline_hours: j.deadline_hours })) }; }
    if (p === '/jobs') return { jobs: w.active ? [job(w.active)] : [], stats: { jobs_completed: w.done.length, jobs_failed: w.failed, jobs_in_window: w.done.length, window_days: 5, next_cooldown_hours: 2, next_available_at: w.ready && w.ready > w.t ? iso(w.ready) : null }, reputation: w.done.length ? { port: { station_name: 'Port Station', factions: { crew: { reputation: 10 * w.done.length } } } } : {} };
    const one = p.match(/^\/jobs\/(\d+)$/); if (one) { const j = [w.active, ...w.board].find(x => x && x.id === Number(one[1])); return j ? job(j) : fail(404, 'Job not found'); }
    const c = (p.match(/^\/devices\?.*replicant_code=(\w+)/) || [])[1]; if (c) return { devices: structuredClone(w.dev.filter(x => x.replicant_code === c).map(x => ({ ...here(x), in_control_range: reach(x) }))) };
    const o = p.match(/^\/locations\/([^/-]+)$/); if (o) { if (!near(o[1])) fail(403, 'No replicant in system'); return { system_scanned: o[1] !== 'PORTIA' || w.mapped, star: { designation: o[1], position: { x: o[1] === 'HOME' ? 0 : 230, y: 0, z: 0 } }, planets: [], asteroid_belt: { belts: o[1] === 'HOME' ? [{ designation: B, density: 'dense', resources: { structural: 'high' } }] : [] } }; }
    if (p.startsWith('/locations/')) return { resource_sites: [] }; if (/\/stars/.test(p)) return { stars: [] };
    if (p === '/replicants/' + TWO) return { name: 'T-2', location: 'HOME-2-L5', hosted_device_code: HUB }; if (p === '/replicants/' + FIVE) return { name: 'T-5', location: w.flight ? null : w.at, travel: w.flight, hosted_device_code: FAST, printing: w.print, print_queue: [] };
    return { name: 'T-1', location: B, hosted_device_code: SHIP, printing: null, print_queue: [] };
  };
  const pay = (at, k) => { const s = w.inv[at] ||= {}; if (Object.entries(k).some(([r, n]) => !(s[r] >= n))) fail(400, 'Not enough resources at ' + at); for (const r in k) s[r] -= k[r]; }, add = (at, k) => { const s = w.inv[at] ||= {}; for (const r in k) s[r] = (s[r] || 0) + k[r]; };
  // Whether the station takes it. strict: 1 the drone has to be back, 2 the vessel has to have been there
  const met = j => {
    const o = j.objectives; if (o.type === 'gather_resources') { pay(PORT, { [o.resource]: o.quantity }); return; }
    if (o.type === 'scan_body') { const x = w.scanned.filter(x => x.place === o.target_body && x.t >= j.t0); if (!x.length) fail(400, 'Body has not been scanned'); if (w.strict > 0 && !w.dev.some(d => d.device_type === 'survey_drone' && (d.location === PORT || inside(d)))) fail(400, 'Bring the data back'); if (w.strict > 1 && !x.some(x => x.vessel)) fail(400, 'You have to be there yourself'); return; }
    if (o.type === 'deploy_device') { const l = w.dev.filter(d => d.device_type === o.device_type && d.location === o.location && !d.travel); if (l.length < o.quantity) fail(400, 'Nothing is deployed at ' + o.location); if (w.strict > 0 && !l.some(d => d.on)) fail(400, 'The device is not active'); return; }
    if (o.type === 'deliver_resources') { pay(o.destination, { [o.resource]: o.quantity }); return; }
    if (o.type === 'courier') { const x = w.dev.find(d => d.device_code === (j.provided.device_code || j.provided[0])); if (x.location !== o.destination_location) fail(400, 'The device is not there'); w.dev = w.dev.filter(d => d !== x); }
  };
  const post = async (p, b) => {
    if (w.refuse) { const e = w.refuse(p, b); if (e) throw e; } const lost = r => { if (w.lose && w.lose.test(p)) { w.lose = null; throw new Error('timeout'); } return r; };
    const a = p.match(/^\/jobs\/(\d+)\/(accept|complete)$/), r = p.match(/^\/replicants\/(\w+)\/(\w+)$/), c = (p.match(/^\/devices\/(\w+)$/) || [])[1];
    if (a && a[2] === 'accept') {
      const j = w.board.find(x => x.id === Number(a[1])) || fail(404, 'Job not found'); if (w.active) fail(409, 'You already have an active job'); if (w.ready > w.t) fail(409, 'Cooldown'); assert.equal(w.at, PORT); w.post.push('accept ' + j.title); w.board = w.board.filter(x => x !== j); w.active = { ...j, status: 'accepted', t0: w.t, from: iso(w.t), until: w.t + j.deadline_hours * HOUR };
      if (j.gives) { const x = w.make(j.gives, PORT); w.active.provided = w.bare ? [x.device_code] : { device_type: j.gives, device_code: x.device_code }; } return lost(job(w.active));
    }
    if (a) { const j = w.active; if (!j || j.id !== Number(a[1])) fail(404, 'Job not found'); if (w.flight || !(w.at === PORT || (j.objectives.destination_location === w.at))) fail(400, 'No replicant at the station'); met(j); w.post.push('complete ' + j.title); w.active = null; w.done.push(j.title); w.ready = w.done.length >= 3 ? w.t + 2 * HOUR : null; return lost({ status: 'completed', consumed: j.objectives.resource ? { [j.objectives.resource]: j.objectives.quantity } : [] }); }
    if (r && r[2] === 'scan') { w.mapped = true; w.post.push('map ' + star(w.at)); return { status: 'scanning' }; }
    if (r && r[2] === 'travel') { assert.equal(r[1], FIVE); if (w.print) fail(409, 'Cannot cruise while autofactory is printing'); assert.ok(!w.flight); w.post.push('fly ' + b.destination); w.flight = { destination: b.destination, arrives_at: iso(w.t + (star(b.destination) === star(w.at) ? HOP : RACE)) }; return w.flight; }
    if (r && r[2] === 'print') { assert.equal(r[1], FIVE); assert.ok(!w.print && !w.flight); pay(w.at, COSTS[b.device_type]); w.post.push('print ' + b.device_type); w.print = { device_type: b.device_type, started_at: iso(w.t), completes_at: iso(w.t + TIME[b.device_type] * 1000) }; return {}; }
    if (/enqueue|print/.test(b.command || '')) { w.post.push('order ' + b.device_type); const x = w.dev.find(x => x.device_code === c); x.printing = { device_type: b.device_type, started_at: iso(w.t), completes_at: iso(w.t + TIME[b.device_type] * 1000) }; return {}; }
    const x = w.dev.find(x => x.device_code === c) || fail(404, 'No device ' + c); if (!reach(x)) fail(403, 'Device is out of control range'); if (x.travel || x.scan) fail(409, 'Device is busy'); w.post.push(b.command + ' ' + x.device_type + (b.destination ? ' ' + b.destination : ''));
    if (b.command === 'travel') { if (inside(x)) fail(409, 'Device is stowed'); const jump = star(b.destination) !== star(x.location); if (jump && !x.features.includes('surge')) fail(400, 'No surge drive'); x.from = x.location; x.travel = { destination: b.destination, arrives_at: iso(w.t + (jump ? HAUL : HOP)) }; x.status = 'travelling'; x.location = null; return x.travel; }
    if (b.command === 'collect_resources') { pay(x.location, b.resources); x.cargo = Object.entries(b.resources).map(([resource_type, quantity]) => ({ resource_type, quantity })); x.cargo_used = M.total(b.resources); assert.ok(x.cargo_used <= 500); return {}; }
    if (b.command === 'deposit_resources') { const k = b.resources || Object.fromEntries(x.cargo.map(y => [y.resource_type, y.quantity])); add(x.location, k); x.cargo = x.cargo.map(y => ({ ...y, quantity: y.quantity - (k[y.resource_type] || 0) })).filter(y => y.quantity > 0); x.cargo_used = x.cargo.reduce((n, y) => n + y.quantity, 0); return {}; }
    if (b.command === 'stow') { assert.equal(b.target, FAST); if (x.location !== w.at) fail(409, 'Not at the same place'); x.stowed_in_device_code = FAST; x.location = null; x.status = 'stowed'; return {}; } if (b.command === 'deploy') { x.stowed_in_device_code = null; x.location = w.at; x.status = 'idle'; return {}; }
    if (b.command === 'scan') { x.scan = { completes_at: iso(w.t + 240e3) }; x.status = 'scanning'; return x.scan; } if (b.command === 'activate') { x.on = true; return {}; } fail(400, 'Unknown command ' + b.command);
  };
  const del = async p => { const j = w.active; assert.equal(p, '/jobs/' + j.id); w.post.push('abandon ' + j.title); w.active = null; w.failed++; return {}; };
  const sp = w.sp = new Store({ get, post, del, stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'jobs-')), 'state.json'), () => w.t); sp.live = true;
  const planner = new Planner(sp); planner.p.auto = {}; planner.p.minimum = {}; Object.assign(planner.p, { on: true, place: B });
  const old = () => { for (const [p, a] of Object.entries(sp.d.responses)) if (!/^\/stations/.test(p)) a.t = 0; }, tell = (t, ok) => { old(); return runCommand(t, { sp, planner, ok }); };
  const pass = ms => {
    w.t += ms; const over = x => x && Date.parse(x.arrives_at || x.completes_at) <= w.t; if (over(w.flight)) { w.at = w.flight.destination; w.flight = null; } if (over(w.print)) { w.make(w.print.device_type, w.at); w.print = null; }
    for (const x of w.dev) { if (over(x.travel)) { x.location = x.travel.destination; x.travel = null; x.status = 'idle'; } if (over(x.scan)) { w.scanned.push({ place: x.location, t: w.t, vessel: !w.flight && w.at === x.location }); x.scan = null; x.status = 'idle'; } if (over(x.printing)) { w.dev.push(d('DE' + String(++w.n).padStart(6, '0'), x.printing.device_type, ME)); x.printing = null; } }
    if (w.active && w.t > w.active.until) { w.active = null; w.failed++; }
  };
  const run = async (until, hours = 30) => { const end = w.t + hours * HOUR; while (w.t < end && !until()) { pass(20000); old(); await planner.tick(); } assert.ok(until(), 'got there in time: ' + JSON.stringify((planner.p.jobs || {}).job) + ' ' + w.post.slice(-6).join(', ') + ' | ' + planner.p.log.slice(0, 6).map(x => x.text).join(' | ')); };
  return { w, sp, planner, tell, run, log: () => planner.p.log.map(x => x.text) };
}
const again = (j, id, x = {}) => ({ ...j, id, title: j.title + ' ' + id, ...x });

test('understands every kind of job, from the contract and from the line on the board', () => {
  const posts = [{ slug: 'port', name: 'Port Station', place: PORT }, { slug: 'far', name: 'Far Station', place: FAR }], known = Object.keys(COSTS), brief = ({ objectives, ...j }) => ({ station_slug: 'port', ...j }), full = j => ({ station_slug: 'port', objectives: j.objectives, title: j.title });
  const goals = [[GATHER, { kind: 'gather', items: { structural: 120 } }], [SCAN, { kind: 'scan', place: 'PORTIA-4' }], [DEPLOY, { kind: 'deploy', type: 'solar_collector', n: 1, place: 'PORTIA-2' }], [DELIVER, { kind: 'deliver', items: { carbon: 60 }, to: 'PORTIA-3', post: false }], [COURIER, { kind: 'courier', type: 'colony_shuttle', to: FAR, post: true }], [ODD, { kind: null }]];
  for (const [j, g] of goals) { assert.deepEqual(read(brief(j), posts, known), g, j.title + ' on the board'); assert.deepEqual(read(full(j), posts, known), g, j.title + ' as a contract'); }
  assert.deepEqual(read(brief({ objectives_summary: 'Deliver 1,200 units of silicates to Far Station' }), posts, known), { kind: 'deliver', items: { silicates: 1200 }, to: FAR, post: true }); assert.deepEqual(read(brief({ objectives_summary: 'Scan PORTIA-3-12' }), posts, known), { kind: 'scan', place: 'PORTIA-3-12' });
  assert.deepEqual(read({ station_slug: 'port', objectives: { type: 'gather_resources', requirements: [{ resource: 'rares', quantity: 30 }] } }, posts, known), { kind: 'gather', items: { rares: 30 } }); assert.deepEqual(read({ station_slug: 'port', objectives: { type: 'gather_resources', resources: { rares: 30, carbon: 5 } } }, posts, known).items, { rares: 30, carbon: 5 });
  assert.equal(M.total(KIT), 500, 'fills one Cargo Freighter');
  const odd = read({ station_slug: 'port', objectives_summary: 'Transport crystal_seed to Far Station' }, posts, known); assert.deepEqual(odd, { kind: 'courier', type: 'crystal_seed', to: FAR, post: true }, 'also a device nobody here can print');
});

test('sends a freighter ahead, takes one job after another, and stops as the first on the list', async () => {
  const { w, planner, tell, run, log } = world({ board: [GATHER, SCAN, DEPLOY, again(GATHER, 50)], others: 3 }); let r = await tell('T-5: do station jobs at Port'); assert.equal(r.question, 'Do them'); assert.match(r.text, /T-5 flies to Port Station at PORTIA-OBJ-1/); assert.equal(planner.p.jobs, undefined);
  assert.match((await tell('T-5: do station jobs at Nowhere')).text, /Port Station, Far Station/); assert.match((await tell('station jobs')).text, /No station jobs/); await tell('T-5: do station jobs at Port', true); assert.equal(planner.p.jobs.who, FIVE); assert.match((await tell('do station jobs at Port')).text, /ordered already/);
  await run(() => w.at === PORT); assert.deepEqual(w.post.slice(0, 3).sort(), ['collect_resources cargo_freighter', 'fly ' + PORT, 'travel cargo_freighter ' + PORT], 'neither waits for the other'); assert.ok(!w.post.some(x => /^order/.test(x)), 'three freighters are enough');
  await run(() => w.done.length === 1); assert.match((await tell('station jobs')).text, /Done: “/); await run(() => !planner.p.jobs); assert.equal(w.done.length, 4, 'one more than the best other'); assert.equal(w.failed, 0); assert.equal(w.at, PORT, 'it stays there');
  assert.ok(log().some(t => /The station jobs at Port Station are over: T-5 did 4 jobs, place 1/.test(t)), log().slice(0, 5).join('\n')); assert.equal(w.post.filter(x => /^map/.test(x)).length, 1, 'one look at the system'); await run(() => w.dev.filter(d => d.device_type === 'cargo_freighter').every(d => d.location === B)); assert.equal(w.dev.filter(d => d.device_type === 'survey_drone').length, 1, 'one drone is enough');
  const asks = w.reads.filter(p => /^\/(jobs|stations)/.test(p)).length; assert.ok(asks < 40, asks + ' questions about jobs'); const b = await planner.snapshot(); assert.equal(b.jobs, null);
});

test('goes out of its way as far as the station wants it', async () => {
  for (const strict of [1, 2]) { const { w, planner, tell, run } = world({ board: [SCAN] }); w.strict = strict; await tell('T-5: do 1 station job at Port', true); await run(() => !planner.p.jobs); assert.deepEqual(w.done, ['Survey PORTIA-4']); assert.equal(w.post.includes('fly PORTIA-4'), strict === 2); assert.equal(w.post.filter(x => /^scan/.test(x)).length, strict); }
  const { w, planner, tell, run } = world({ board: [DEPLOY] }); w.strict = 1; const c = w.make; w.make = (t, at, x) => c(t, at, { ...x, available_commands: ['activate', 'travel'] }); await tell('T-5: do 1 station job at Port', true); await run(() => !planner.p.jobs); assert.deepEqual(w.done, ['More Light']); assert.ok(w.post.includes('activate solar_collector'));
});

test('delivers materials and carries a device to another station', async () => {
  const { w, planner, tell, run } = world({ board: [DELIVER, COURIER] }); w.bare = true; await tell('T-5: do 2 station jobs at Port', true); await run(() => w.done.length === 2, 40); assert.deepEqual([...w.done].sort(), ['Freight Run', 'Relief Goods']); assert.ok(w.post.includes('travel cargo_freighter PORTIA-3')); assert.ok(w.post.includes('travel colony_shuttle ' + FAR)); assert.equal(w.at, FAR, 'handed in where it was taken');
  await run(() => !planner.p.jobs, 40); assert.equal(w.inv['PORTIA-3'].carbon, 0); await run(() => w.dev.filter(d => d.device_type === 'cargo_freighter').every(d => d.location === B)); assert.equal(w.failed, 0);
});

test('fetches what a job lacks, and leaves alone what it can’t do', async () => {
  const { w, planner, tell, run, log } = world({ board: [again(GATHER, 60, { objectives_summary: 'Gather 700 silicates', objectives: { type: 'gather_resources', station_location: PORT, resource: 'silicates', quantity: 700 } }), ODD, again(GATHER, 61, { tier: 2 }), again(GATHER, 62, { objectives_summary: 'Gather 5000 rares', objectives: { type: 'gather_resources', station_location: PORT, resource: 'rares', quantity: 5000 } }), again(GATHER, 63, { objectives_summary: 'Gather 8000 carbon', objectives: { type: 'gather_resources', station_location: PORT, resource: 'carbon', quantity: 8000 } })] });
  await tell('T-5: do station jobs at Port', true); await run(() => w.done.length === 1); assert.deepEqual(w.done, ['Structural Supply Run 60']); assert.ok(w.post.filter(x => x === 'travel cargo_freighter ' + B).length >= 2); const t = (await tell('station jobs')).text;
  assert.match(t, /asks how/); await run(() => planner.p.jobs.board); const why = (await tell('station jobs')).text; assert.match(why, /“Sing Along”: nobody knows how/); assert.match(why, /needs 50 reputation/); assert.match(why, /the base lacks/); assert.match(why, /takes too long/);
  w.reads.length = 0; const from = w.t; w.board.push({ ...w.board[0], ...again(SCAN, 70), tier: 1, deadline_hours: 24 }); await run(() => w.done.length === 2, 3); assert.ok(w.reads.filter(p => p === '/stations/port/jobs').length <= 3, 'looks twice an hour'); assert.ok(w.t - from < 2 * HOUR);
  assert.match((await tell('cancel station jobs')).text, /No job gets taken.*send it home/); await run(() => !planner.p.jobs); assert.equal(w.done.length, 2); assert.ok(log().some(t => /did 2 jobs/.test(t)));
});

test('waits for the simulations of its replicant, and for the time between two jobs', async () => {
  const { w, planner, tell, run } = world({ board: [1, 2, 3, 4, 5].map(i => again(GATHER, i, { objectives_summary: 'Gather 20 structural', objectives: { type: 'gather_resources', station_location: PORT, resource: 'structural', quantity: 20 } })) }); planner.p.sim = { who: FIVE, name: 'T-5', home: B, list: ['mining_rush'], since: w.t, site: 'X', offers: null, run: null, done: [], logs: [] }; const play = planner.p.sim, real = await planner.state(), plugged = { scenario: 'mining_rush', who: FIVE, star: 'VIRTUA', stars: [], real: { devices: real.all.find(e => e.code === FIVE).devices, rep: real.all.find(e => e.code === FIVE).rep } }; planner.p.sim.run = plugged;
  assert.match((await tell('do station jobs at Port')).text, /T-5 flies to Port Station.* once its simulations are over/); planner.p.sim = { ...play, run: null, held: 'An attempt has no score.' }; assert.match((await tell('do station jobs at Port')).text, /once/); planner.p.sim = null;
  await tell('T-5: do 5 station jobs at Port', true); planner.p.sim = { ...play, run: plugged }; const s = await planner.state(); const { nextStep, nextLoad } = await import('../station-jobs.js'); assert.match(nextStep(planner.p, s, w.t).text, /once its simulations are over/); assert.ok(nextLoad(planner.p, s, w.t).take, 'the freighter leaves meanwhile'); planner.p.sim.held = 'x'; planner.p.sim.run = null; assert.ok(nextStep(planner.p, s, w.t).act, 'an attempt that stands still holds nothing up'); planner.p.sim = null;
  await run(() => w.done.length === 3); const t = w.t; await run(() => w.done.length === 4); assert.ok(w.t - t >= 2 * HOUR); assert.ok(!w.post.some(x => /cooldown/i.test(x))); await run(() => !planner.p.jobs); assert.equal(w.done.length, 5);
});

test('a lost reply takes no second job and hands nothing in twice', async () => {
  const { w, planner, tell, run } = world({ board: [GATHER, again(GATHER, 51)] }); w.lose = /accept/; await tell('T-5: do 1 station job at Port', true); await run(() => planner.p.jobs.job); assert.equal(w.post.filter(x => /^accept/.test(x)).length, 1); w.lose = /complete/; await run(() => !planner.p.jobs); assert.equal(w.done.length, 1); assert.equal(w.post.filter(x => /^complete/.test(x)).length, 1);
});

test('all our replicants count together on the list, and a refusal expires', async () => { // seen on 2026-12-31: the station credited the jobs of Nico-5 to Nico-6
  const { w, planner, tell, run } = world({ board: [GATHER, SCAN, DEPLOY, again(GATHER, 50)], others: 2, credit: TWO });
  await tell('T-5: do station jobs at Port', true); await run(() => !planner.p.jobs); assert.equal(w.done.length, 3, 'one of ours leads with three');
  const b = world({ board: [GATHER] }); let no = true; b.w.refuse = p => no && /accept$/.test(p) ? Object.assign(new Error('Not yet'), { status: 409 }) : null; await b.tell('T-5: do 1 station job at Port', true); await b.run(() => ((b.planner.p.jobs || {}).no || {})[GATHER.id]); assert.match(b.planner.p.jobs.no[GATHER.id], /Not yet/); no = false; await b.run(() => !b.planner.p.jobs); assert.deepEqual(b.w.done, [GATHER.title]);
});
test('what gets refused rests, and giving a job up asks first', async () => {
  const { w, planner, tell, run, log } = world({ board: [GATHER, SCAN] }); w.refuse = p => p === '/jobs/42/accept' ? Object.assign(new Error('Taken by another contractor'), { status: 409 }) : /complete$/.test(p) ? Object.assign(new Error('Not like this'), { status: 400 }) : null;
  await tell('T-5: do 1 station job at Port', true); await run(() => (planner.p.jobs || {}).held); assert.match(planner.p.jobs.held, /The station refused “Survey PORTIA-4”: Not like this/); assert.ok(log().some(t => /refused “Structural Supply Run”/.test(t))); const n = w.post.length; for (let i = 0; i < 20; i++) { w.t += 20000; await planner.tick(); } assert.equal(w.post.length, n, 'it waits for the user');
  const b = await planner.snapshot(); assert.ok(b.jobs.held); assert.match(b.jobs.text, /go on with the station jobs/); w.refuse = null; await tell('go on with the station jobs'); await run(() => !planner.p.jobs); assert.deepEqual(w.done, ['Survey PORTIA-4']);
  const x = world({ board: [again(GATHER, 9, { objectives_summary: 'Gather 700 silicates', objectives: { type: 'gather_resources', resource: 'silicates', quantity: 700 } })] }); await x.tell('T-5: do station jobs at Port', true); await x.run(() => x.planner.p.jobs.job); assert.match((await x.tell('cancel station jobs')).text, /is finished first/); const r = await x.tell('abandon the station job'); assert.equal(r.question, 'Abandon it'); assert.equal(x.w.failed, 0); await x.tell('abandon the station job', true); assert.equal(x.w.failed, 1); await x.run(() => !x.planner.p.jobs); assert.equal(x.w.done.length, 0);
});

test('a third freighter is printed if the base has only two, and the vessel is left alone meanwhile', async () => {
  const { w, planner, tell, run } = world({ freighters: 2 }); await tell('T-5: do 1 station job at Port', true); await run(() => planner.p.jobs.freight); assert.equal(w.post.filter(x => x === 'order cargo_freighter').length, 1); assert.equal(w.dev.filter(d => d.device_type === 'cargo_freighter').length, 3); await run(() => !planner.p.jobs); assert.equal(w.done.length, 1); assert.equal(w.post.filter(x => /^order/.test(x)).length, 1);
  await run(() => w.dev.filter(d => d.device_type === 'cargo_freighter').every(d => d.location === B)); await tell('T-5: do 1 station job at Port', true); assert.ok(planner.p.jobs); planner.manual('/replicants/' + FIVE + '/travel', { destination: B }); assert.equal(planner.p.jobs, null); assert.match(planner.p.log[0].text, /station jobs are called off/);
});
