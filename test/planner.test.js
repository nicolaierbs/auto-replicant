import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../store.js';
import { Planner, remainingAmounts, distribute, forecast, richestSite } from '../planner.js';
import { runCommand, findType, findPlace } from '../commands.js';
import { slept } from '../control.js';

const S = 'TESTA', B = S + '-BELT-1', ME = 'AAAA0001', SHIP = '5A1B0001', D1 = 'D0000001', D2 = 'D0000002', SU = 'E0000001', BOT = 'F0000001';
const iso = t => new Date(t).toISOString();
function world() {
  const w = { t: Date.parse('2026-01-01T10:00:00Z'), post: [], print: null, queue: [], place: B, broken: false, supplies: { structural: 10 }, salvage: { rares: 100, volatiles: 100 }, pct: { structural: 100, conductive: 100, silicates: 100, carbon: 100, volatiles: 100, rares: 100 } };
  const d = (device_code, device_type, x = {}) => ({ device_code, device_type, status: 'idle', location: B, stowed_in_device_code: null, operational_capacity: 100, features: [], ...x });
  w.dev = [d(SHIP, 'heaven_vessel'), d(D1, 'mining_drone', { mining: { resource_type: 'structural' }, status: 'mining', operational_capacity: 90 }), d(D2, 'mining_drone', { operational_capacity: 94 }), d(SU, 'survey_drone', { status: 'tracking', tracking_site: B + '-SITE-1' })];
  const sys = { system_scanned: true, star: { designation: S, spectral_type: 'K1' }, planets: [{ designation: S + '-1', type: 'dwarf', orbital_distance_au: 1, scanned: false }, { designation: S + '-2', type: 'ocean', orbital_distance_au: 1.5, scanned: false, in_habitable_zone: true }], asteroid_belt: { belts: [{ designation: B, inner_radius_au: 2, outer_radius_au: 3, resources: { structural: 'high', conductive: 'moderate', silicates: 'high', carbon: 'moderate', volatiles: 'moderate', rares: 'low' } }] }, outer_system: { kuiper: { designation: S + '-KUIPER', distance_au: 20 } } };
  const bp = (device_type, print_time, resources) => ({ device_type, print_time, resources });
  const get = async p => {
    if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicants: [{ replicant_code: ME, current_star: S }] };
    if (p === '/blueprints') return { blueprints: [bp('mining_drone', 600, { structural: 100, conductive: 50 }), bp('survey_drone', 300, { structural: 60, rares: 5 }), bp('ami_mining_controller', 1800, { structural: 150 }), bp('maintenance_drone', 900, { structural: 150 })] };
    if (p.startsWith('/inventory')) return { locations: [{ location: B, items: { ...w.supplies } }] };
    if (p === '/tutorials') return { tutorials: [] };
    if (p === '/locations/' + S) return structuredClone(sys);
    if (p === '/locations/' + B) return { resource_sites: [{ designation: B + '-SITE-0', resources_remaining_pct: { ...w.pct } }] };
    if (p === '/locations/' + S + '-1') return { resource_sites: [{ designation: S + '-1-SAL-1', site_type: 'salvage', resources_remaining_pct: { ...w.salvage } }] };
    if (p.startsWith('/devices?')) return { devices: structuredClone(w.dev) };
    return { name: 'T-1', location: w.place, hosted_device_code: SHIP, printing: w.print, print_queue: w.queue.map(device_type => ({ device_type })) };
  };
  const post = async (p, b) => { if (w.broken) throw new Error('refused'); const g = w.dev.find(q => p === '/devices/' + q.device_code); if (b.command === 'retarget' && 'target' in b) throw new Error('target: Unknown field.'); if (b.command === 'start_mining' && g.mining) throw new Error('Already mining'); if (b.command === 'search' && g.tracking_site) throw new Error('Cannot search while tracking a site'); if (b.command === 'search' && (w.sites || []).length >= 5) throw new Error('Maximum active sites (5) reached at this belt'); if (b.command === 'deactivate') { g.mining = null; g.status = 'idle'; if (g.tracking_site) { for (const k of ['sites', 'remoteSites']) if (w[k]) w[k] = w[k].filter(x => x.designation !== g.tracking_site); g.tracking_site = null; } } if (p.endsWith('/travel') && !b.dry_run && w.print) throw new Error('Cannot travel while printing'); w.post.push([p, b]); if (p.endsWith('/print')) w.queue.push(b.device_type); const x = w.dev.find(q => p === '/devices/' + q.device_code); if (x && b.resource_type) { x.mining = { resource_type: b.resource_type }; x.status = 'mining'; } if (b.command === 'repair') x.status = 'repairing'; return b.dry_run ? { total_time_seconds: 60 } : { status: 'ok' }; };
  const sp = new Store({ get, post, stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'plan-')), 'state.json'), () => w.t); sp.live = true;
  const planner = new Planner(sp); Object.assign(planner.p.auto, { guard: false, gather: false }); const tell = (t, ok) => runCommand(t, { sp, planner, ok });
  const advance = async ms => { w.t += ms; for (const a of Object.values(sp.d.responses)) a.t = 0; await planner.tick(); };
  return { w, sp, planner, tell, advance };
}

test('a site that ran out in the same second leaves nothing to stop: the drone starts on the next one, any other refusal still counts', async () => {
  const { planner } = world(), sent = []; let answer = 'Nothing to deactivate'; planner.sp = { act: async (m, p, b) => { sent.push(b.command); if (b.command === 'deactivate') throw new Error(answer); return {}; } };
  await planner.startMining(D1, true, 'rares', B + '-SITE-2'); assert.deepEqual(sent, ['deactivate', 'start_mining']);
  answer = 'Device is travelling'; await assert.rejects(planner.startMining(D1, true, 'rares', B + '-SITE-2'), /travelling/); assert.equal(sent.length, 3, 'nothing started after that');
});
test('without an order the planner touches nothing', async () => { const { w, advance } = world(); await advance(10000); await advance(60000); assert.equal(w.post.length, 0); });
test('print list: one job after the other, none twice', async () => {
  const { w, planner, tell, advance } = world(); assert.match((await tell('print survey drone')).text, /added/); await tell('Please print 2 mining drones.');
  assert.deepEqual(planner.p.prints, ['survey_drone', 'mining_drone', 'mining_drone']);
  await advance(10000); await advance(10000); await advance(70000); const dr = () => w.post.filter(x => x[0].endsWith('/print')).map(x => x[1].device_type); assert.deepEqual(dr(), ['survey_drone']);
  w.queue = []; w.print = { device_type: 'survey_drone', started_at: iso(w.t), completes_at: iso(w.t + 300000) }; await advance(10000); await advance(70000);
  assert.deepEqual(planner.p.prints, ['mining_drone', 'mining_drone']); assert.deepEqual(dr(), ['survey_drone']);
  w.print = null; await advance(10000); assert.deepEqual(dr(), ['survey_drone', 'mining_drone']);
});
test('a running print of the same type does not count for the list', async () => {
  const { w, planner, tell, advance } = world(); w.print = { device_type: 'mining_drone', started_at: iso(w.t), completes_at: iso(w.t + 600000) }; await tell('print mining drone'); await advance(10000); assert.deepEqual(planner.p.prints, ['mining_drone']);
});
test('vessel under way in the same system: no print, but the Mining Drones at the base keep working', async () => {
  const { w, tell, advance } = world(); await tell('print survey drone'); w.place = S + '-KUIPER'; w.post.length = 0; for (const d of w.dev) if (d.device_type === 'mining_drone') Object.assign(d, { mining: null, status: 'idle' }); await advance(10000);
  assert.ok(w.post.some(x => x[1].command === 'start_mining'), 'free drones get work'); assert.ok(!w.post.some(x => x[0].endsWith('/print')));
});
test('vessel in flight or in another system: the plan waits', async () => { for (const place of [null, 'TESTB']) { const { w, tell, advance } = world(); await tell('print survey drone'); w.place = place; w.post.length = 0; for (const d of w.dev) if (d.device_type === 'mining_drone') Object.assign(d, { mining: null, status: 'idle' }); await advance(10000); assert.equal(w.post.length, 0); } });
test('repairs: one after the other, a searching drone only after asking, the pace is measured', async () => {
  const { w, sp, planner, tell, advance } = world(); await tell('repair all'); assert.deepEqual(planner.p.repairs, [D1, D2]); assert.ok((await tell('repair ' + SU)).question); assert.equal(planner.p.repairs.length, 2);
  await advance(10000); assert.ok(!w.post.some(x => x[1].command === 'repair'), 'no Maintenance Drone yet');
  const bot = { device_code: BOT, device_type: 'maintenance_drone', status: 'idle', location: B, stowed_in_device_code: null, operational_capacity: 100 }; w.dev.push(bot); await advance(10000); await advance(30000);
  const rep = () => w.post.filter(x => x[1].command === 'repair').map(x => x[1].target); assert.deepEqual(rep(), [D1]);
  bot.repair = { eta_seconds: 90, progress_percent: 10, started_at: iso(w.t - 10000), target_device_code: D1 }; for (const a of Object.values(sp.d.responses)) a.t = 0;
  const b = await planner.snapshot(), z = c => b.devices.find(x => x.code === c); assert.equal(z(D1).now.until, w.t + 90000, 'the end according to the server'); assert.equal(z(D2).afterwards.find(x => x.text === 'Repair').start, w.t + 90000); assert.equal(z(BOT).now.until, w.t + 90000);
  delete bot.repair; bot.status = 'idle'; w.dev.find(x => x.device_code === D1).operational_capacity = 100; await advance(60000); assert.deepEqual(rep(), [D1, D2]); assert.ok(planner.p.tempo > 0);
});
test('drones: distributed by need, avoids depleted sites, leaves manual ones alone', () => {
  const e = { structural: 7, conductive: 5, silicates: 7, carbon: 5, volatiles: 5, rares: 3 }, full = Object.fromEntries(Object.keys(e).map(r => [r, 500])), t = { structural: 70, conductive: 10 };
  assert.deepEqual(distribute([{ code: 'a', r: 'carbon' }, { code: 'b', r: 'conductive' }], t, t, full, e), [{ code: 'a', from: 'carbon', to: 'structural' }]);
  assert.equal(distribute([{ code: 'b', r: 'conductive' }], t, t, { ...full, conductive: 0 }, e)[0].to, 'structural');
  assert.deepEqual(distribute([{ code: 'a', r: 'carbon', pinned: true }], t, t, full, e), []);
});
test('what is left: percent times total over all sites', () => {
  const r = remainingAmounts({ resource_sites: [{ designation: 'A', resources_remaining_pct: { carbon: 50 } }, { designation: 'B', resources_remaining_pct: { carbon: 100 } }] }, { A: { carbon: 60 }, B: { carbon: 210 } }); assert.equal(r.carbon, 240); assert.equal(remainingAmounts(null, {}).carbon, Infinity); assert.equal(remainingAmounts({ resource_sites: [] }, {}).carbon, 0);
});
test('forecast: prints follow each other, impossible ones get no time', () => {
  const e = { structural: 7, conductive: 5, silicates: 7, carbon: 5, volatiles: 5, rares: 3 }, base = { now: 0, drones: [{ code: 'a', r: 'structural' }], stock: { structural: 60 }, costs: { x: { structural: 60 }, y: { structural: 70 }, z: { rares: 90 } }, duration: { x: 300, y: 300, z: 300 }, ongoingPrint: { type: 'q', until: 120000 }, yields: e };
  const v = forecast({ ...base, rest: { structural: 500, conductive: 0, silicates: 0, carbon: 0, volatiles: 0, rares: 5 }, prints: ['x', 'y', 'z'] });
  assert.equal(v.prints[0].from, 120000); assert.ok(v.prints[1].from >= v.prints[0].until); assert.equal(v.prints[2].from, null);
});
test('manual comes first: a change stays, an emptied printer stops the plan', async () => {
  const { w, planner, tell, advance } = world(); await tell('print survey drone'); await tell('mine carbon with ' + D1.toLowerCase()); await advance(80000); await advance(80000); assert.equal(w.dev.find(x => x.device_code === D1).mining.resource_type, 'carbon');
  planner.manual('/replicants/' + ME + '/print', { command: 'clear_queue' }); assert.equal(planner.p.on, false); w.queue = []; const n = w.post.length; await advance(80000); assert.equal(w.post.length, n);
  assert.match((await tell('resume')).text, /running again/); await advance(80000); assert.ok(w.post.length > n);
});
test('after five errors the plan stops', async () => { const { w, planner, tell, advance } = world(); await tell('print survey drone'); w.broken = true; for (let i = 0; i < 6; i++) await advance(70000); assert.equal(planner.p.on, false); assert.match(planner.p.reason, /refused/); });
test('travelling and searching ask first', async () => {
  const { w, tell } = world(), a = await tell('fly to kuiper'); assert.equal(a.question, 'Depart'); assert.deepEqual(w.post.map(x => x[1].dry_run), [true]); await tell('fly to kuiper', true); assert.deepEqual(w.post[1][1], { destination: S + '-KUIPER' });
  assert.ok((await tell('search')).question); assert.ok((await tell('travel ' + SU + ' to planet 2')).question); assert.equal(w.post.length, 2);
});
test('questions never trigger a command', async () => {
  const { w, tell } = world(); for (const f of ['status', 'plan', 'print queue', 'when is the next print?', 'stock', 'how much carbon do we have', 'devices', 'recommendations', 'what should I do next?', 'help', 'tell me a story', '']) assert.ok((await tell(f)).text.length > 3, f);
  assert.equal(w.post.length, 0); assert.ok((await tell('tell me a story')).unknown); assert.match((await tell('repair 12345678')).text, /no device/);
});
test('recommendations: the time stays, habitable zone first, hiding works', async () => {
  const { w, planner, tell } = world(); planner.p.auto = {}; await tell('print survey drone'); const a = (await planner.snapshot()).recommendations.find(x => x.id === 'explore'); assert.match(a.text, /TESTA-2/); assert.ok(a.dueAt > w.t); w.t += 50000;
  assert.equal((await planner.snapshot()).recommendations.find(x => x.id === 'explore').t, a.t); await tell('dismiss explore'); assert.ok(!(await planner.snapshot()).recommendations.some(x => x.id === 'explore'));
});
test('names: devices and places', () => {
  const p = ['mining_drone', 'survey_drone', 'ami_mining_controller'].map(device_type => ({ device_type })); assert.equal(findType('controller', p), 'ami_mining_controller'); assert.equal(findType('Mining Drones', p), 'mining_drone'); assert.equal(findType('drone', p), null); assert.equal(findPlace('sol', null), 'SOL'); assert.equal(findPlace('the moon base', null), null);
});

test('salvage: there, mine, back, and only when ordered', async () => {
  const { w, sp, planner, tell, advance } = world(), d = c => w.dev.find(x => x.device_code === c), moves = () => w.post.filter(x => x[0].startsWith('/devices/')).map(x => [x[0].slice(9), x[1].command, x[1].destination || x[1].resource_type]);
  assert.match((await tell('salvage planet 1')).text, /No salvage site is known/);
  sp.applyEvent({ id: '9', event: 'salvage.discovered', category: 'salvage', created_at: iso(w.t), payload: { designation: S + '-1-SAL-1', location: S + '-1', name: 'Old Probe', resources: { rares: 150, volatiles: 75 } } });
  const e = (await planner.snapshot()).recommendations.find(x => x.id === 'salvage-' + S + '-1'); assert.match(e.text, /Old Probe hold 75 Volatiles, 150 Rares/); assert.equal(e.command, 'salvage ' + S + '-1 with 1 drone'); await advance(10000); assert.equal(w.post.length, 0);
  assert.match((await tell('salvage planet 1 with ' + D1 + ' ' + D2)).text, /come back/); await advance(10000); assert.deepEqual(moves(), [[D1, 'travel', S + '-1'], [D2, 'travel', S + '-1']]); assert.equal(planner.hasWork, true);
  for (const c of [D1, D2]) Object.assign(d(c), { location: S + '-1', mining: null, status: 'idle' }); w.post.length = 0; await advance(40000); assert.deepEqual(moves().map(x => x[2]).sort(), ['rares', 'volatiles']);
  w.post.length = 0; w.salvage = { rares: 0, volatiles: 0 }; await advance(80000); assert.deepEqual(moves(), [[D1, 'travel', B], [D2, 'travel', B]]);
  for (const c of [D1, D2]) Object.assign(d(c), { location: B, mining: null, status: 'idle' }); w.post.length = 0; await advance(80000); assert.equal(planner.p.salvage, null); assert.equal(w.post.length, 0); assert.ok(!(await planner.snapshot()).recommendations.some(x => x.id.startsWith('salvage')));
});
test('stay awake only for work that can be done', async () => {
  const { w, planner, tell, advance } = world(); await advance(10000); assert.equal(planner.hasWork, false); w.pct.rares = 0; await tell('print survey drone'); await advance(10000); assert.equal(planner.hasWork, true, 'Structural is still missing and being mined'); await tell('stay awake off'); await advance(10000); assert.equal(planner.hasWork, false, 'switched off'); await tell('stay awake on'); w.supplies.structural = 60; await advance(10000); assert.equal(planner.hasWork, false, 'Rares are missing and nowhere to be had');
  const su = w.dev.find(d => d.device_code === SU), old = { ...su }; Object.assign(su, { status: 'searching', tracking_site: null }); await advance(10000); assert.equal(planner.hasWork, true, 'someone is searching for it'); Object.assign(su, old);
  w.pct.rares = 100; await advance(10000); assert.equal(planner.hasWork, true); await tell('pause'); assert.equal(planner.hasWork, false); assert.ok(slept(0, 3600000)); assert.ok(!slept(0, 12000));
});

test('idle time: gather for the goal, never suggest depleted sites, do not fetch manual ones for salvage', async () => {
  const { w, sp, planner, tell, advance } = world(), d = c => w.dev.find(x => x.device_code === c), launch = () => w.post.filter(x => /mining|retarget/.test(x[1].command)).map(x => [x[0].slice(9), x[1].resource_type]);
  planner.p.auto = {}; Object.assign(d(D1), { mining: null, status: 'idle' }); sp.d.goal = 'mining_drone'; Object.assign(w.supplies, { structural: 60, rares: 5 }); w.pct.structural = 0; await tell('print survey drone'); await advance(10000);
  assert.deepEqual(launch().map(x => x[1]), ['conductive', 'conductive'], 'the print is covered, the goal still lacks Conductive');
  const empty = async () => (await planner.snapshot()).recommendations.find(x => x.id === 'site-empty'); assert.equal(await empty(), undefined, 'a new Survey Drone is planned already'); Object.assign(d(SU), { tracking_site: null, status: 'idle' }); for (const a of Object.values(sp.d.responses)) a.t = 0; assert.match((await empty()).text, /no Structural left/); assert.equal((await empty()).command, 'search');
  for (const c of [D1, D2]) Object.assign(d(c), { mining: null, status: 'idle' }); sp.d.goal = null; w.post.length = 0; await advance(80000); assert.deepEqual(launch(), []);
  const e = (await planner.snapshot()).recommendations.find(x => x.id === 'idle'); assert.ok(!/structural/.test(e.command)); assert.match(e.text, /2 Mining Drones are idle/);
  await tell('mine carbon with ' + D1); sp.applyEvent({ id: '9', event: 'salvage.discovered', category: 'salvage', created_at: iso(w.t), payload: { designation: S + '-1-SAL-1', location: S + '-1', name: 'P', resources: { rares: 9 } } }); await tell('salvage planet 1 with 2 drones'); assert.deepEqual(planner.p.salvage.codes, [D2]);
});

test('several salvage sites: the richest one is named', () => {
  const o = (designation, rares, site_type = 'salvage') => ({ designation, site_type, resources_remaining_pct: { rares } }), g = { A: { rares: 150 }, B: { rares: 103 } };
  assert.deepEqual(richestSite({ resource_sites: [o('A', 100), o('B', 100)] }, 'rares', g), { target: 'A' }); assert.deepEqual(richestSite({ resource_sites: [o('A', 0), o('B', 50)] }, 'rares', g), { target: 'B' });
  assert.deepEqual(richestSite({ resource_sites: [o('A', 100)] }, 'rares', g), {}); assert.deepEqual(richestSite({ resource_sites: [o('A', 1, 'belt'), o('B', 1, 'belt')] }, 'rares', g), {}); assert.deepEqual(richestSite(null, 'rares', g), {});
});

// Extended world: storage per place, transporters and flying devices
const T1 = 'C0000001', T2 = 'C0000002', SU2 = 'E0000002', P1 = S + '-1', P2 = S + '-2';
function fleet(storage) {
  const u = world(), { w, sp } = u, g = sp.source.get, po = sp.source.post; w.storage = { [B]: w.supplies, ...storage }; w.moons = {}; w.sites = null; w.failures = null;
  const dev = c => w.dev.find(x => x.device_code === c), fresh = (device_code, device_type, x = {}) => { const d = { device_code, device_type, status: 'idle', location: B, stowed_in_device_code: null, operational_capacity: 100, features: /transport/.test(device_type) ? ['cruise', 'transport'] : [], ...(/transport/.test(device_type) ? { cargo: [], cargo_used: 0, cargo_capacity: device_type === 'transport_hauler' ? 80 : 20 } : {}), ...x }; w.dev.push(d); for (const a of Object.values(sp.d.responses)) a.t = 0; return d; };
  sp.source.get = async p => {
    if (p.startsWith('/inventory')) return { locations: Object.entries(w.storage).map(([location, items]) => ({ location, items: { ...items } })) };
    if (p === '/locations/' + S) { const s = await g(p); for (const x of s.planets) { x.scanned = !!(w.scanned || []).includes(x.designation); x.moon_count = (w.moons[x.designation] || []).length; } return s; }
    if (w.moons[p.slice(11)]) return { moons: w.moons[p.slice(11)].map(designation => ({ designation, scanned: (w.scanned || []).includes(designation) })) };
    if (p === '/locations/' + B && w.sites) return { resource_sites: structuredClone(w.sites) };
    return g(p);
  };
  sp.source.post = async (p, b) => {
    if (w.failures && w.failures.test(b.command || '')) throw new Error('not now'); const x = dev(p.split('/').pop());
    if (b.command === 'collect_resources') { const l = w.storage[x.location] || {}; for (const [r, n] of Object.entries(b.resources)) { assert.ok((l[r] || 0) >= n, 'more loaded than there is'); l[r] -= n; x.cargo.push({ r, n }); x.cargo_used += n; } assert.ok(x.cargo_used <= x.cargo_capacity); }
    if (b.command === 'deposit_resources') { const l = w.storage[x.location] ||= {}; for (const { r, n } of x.cargo) l[r] = (l[r] || 0) + n; x.cargo = []; x.cargo_used = 0; }
    const r = await po(p, b); if (b.command === 'travel' && x) { assert.ok(!x.travel); x.travel = { destination: b.destination, arrives_at: iso(w.t + 36000) }; x.status = 'travelling'; } if (/^(scan|search)$/.test(b.command)) x.status = b.command === 'scan' ? 'scanning' : 'searching'; return r;
  };
  const run = async n => { for (let i = 0; i < n; i++) { for (const x of w.dev) if (x.travel && Date.parse(x.travel.arrives_at) <= w.t + 10000) { x.location = x.travel.destination; x.travel = null; x.status = 'idle'; } await u.advance(10000); } };
  return { ...u, dev, fresh, run, moves: c => w.post.filter(x => x[0] === '/devices/' + c).map(x => [x[1].command, x[1].destination || x[1].target || x[1].resource_type].filter(Boolean).join(' ')) };
}
test('transport: goes back and forth until everything is there, never loads too much and then stops', async () => {
  const u = fleet({ [P1]: { conductive: 45, rares: 30 } }), { w, planner, tell, run, fresh, moves } = u; planner.p.auto = {};
  assert.match((await tell('transport 40 conductive from planet 1 to belt')).text, /need a Transport Drone/); fresh(T1, 'transport_drone');
  assert.match((await tell('transport 50 conductive from planet 1 to belt')).text, /only 45 Conductive/); assert.match((await tell('transport 5 rares from belt to planet 1')).text, /only 0 Rares/);
  assert.match((await tell('Transport 40 conductive from planet 1 to my heaven vessel')).text, /40 Conductive will be brought .* in 2 trips/); assert.match((await tell('plan')).text, /40 Conductive still to load/);
  await run(30); assert.equal(w.storage[B].conductive, 40); assert.deepEqual(w.storage[P1], { conductive: 5, rares: 30 }); assert.equal(planner.p.transports.length, 0); assert.match(planner.p.log.find(x => /finished/.test(x.text)).text, /40 Conductive brought/);
  const n = moves(T1).length; await run(10); assert.equal(moves(T1).length, n, 'quiet afterwards'); assert.equal(planner.hasWork, false);
});
test('transport: drone and hauler share “all”, manual ones stay out, errors do not pause the plan', async () => {
  const u = fleet({ [P1]: { conductive: 100, silicates: 90 } }), { w, planner, tell, run, fresh, dev } = u; planner.p.auto = {}; fresh(T1, 'transport_drone'); fresh(T2, 'transport_hauler');
  assert.match((await tell('transport all from planet 1 to belt')).text, /2 trips each/); w.failures = /collect/; await run(25); assert.equal(planner.p.on, true, JSON.stringify(planner.p.log.slice(0, 6))); assert.ok(planner.p.log.some(x => /transport had a problem/.test(x.text))); w.failures = null; await run(60);
  assert.deepEqual([w.storage[B].conductive, w.storage[B].silicates], [100, 90]); assert.equal(planner.p.transports.length, 0);
  w.storage[P1].rares = 60; await tell('travel ' + T1 + ' to planet 2'); await run(6); planner.p.transports.push({ id: 99, from: P1, to: B, open: { rares: 60 }, delivered: {}, codes: null }); await run(20); assert.equal(dev(T1).location, P2, 'sent by hand'); assert.equal(w.storage[B].rares, 60);
  w.storage[P1].rares = 60; await run(1); assert.match((await tell('transport all rares from planet 1 to belt')).text, /60 Rares/); assert.match((await tell('stop transport')).text, /transports stop/); await run(12); assert.equal(w.storage[P1].rares, 60); assert.equal(planner.p.transports.length, 0);
});
test('request: recommendation, protection of the material, handover only on site and after asking', async () => {
  const u = fleet({ [P1]: { conductive: 60, silicates: 30 } }), { w, sp, planner, tell, run, fresh } = u; planner.p.auto = {}; fresh(T1, 'transport_hauler');
  sp.applyEvent({ id: '5', event: 'event.discovered', category: 'event', created_at: iso(w.t), payload: { designation: P2 + '-EVT-001', location: P2, title: 'Shortage', criteria: [{ devices: [], resources: { conductive: 50, silicates: 20 } }], rewards: { xp: 500, resources: { rares: 350 } } } });
  const e = async () => (await planner.snapshot()).recommendations.find(x => x.id.startsWith(P2 + '-EVT')); assert.equal((await e()).command, 'transport 50 conductive and 20 silicates from ' + P1 + ' to ' + P2); assert.match((await e()).text, /350 Rares and 500 XP/);
  assert.equal((await tell('transport all from planet 1 to belt')).question, 'Transport anyway'); assert.equal(planner.p.transports.length, 0); assert.ok(!(await tell('transport 10 conductive from planet 1 to belt')).question); planner.p.transports = [];
  assert.match((await tell('complete planet 2')).text, /still needs/); await tell((await e()).command); assert.equal(await e(), undefined); await run(15); assert.equal((await e()).command, 'travel to ' + P2); assert.match((await tell('complete planet 2')).text, /has to be at/);
  w.place = P2; for (const a of Object.values(sp.d.responses)) a.t = 0; assert.equal((await e()).command, 'complete ' + P2); const before = w.post.length; assert.equal((await tell('complete planet 2')).question, 'Hand over'); assert.equal(w.post.length, before);
  await tell('complete planet 2', true); assert.deepEqual(w.post.at(-1), ['/locations/' + P2 + '/events/' + P2 + '-EVT-001', {}]); assert.equal(await e(), undefined);
});
test('a repair waits for devices that are under way', async () => {
  const u = fleet({}), { w, planner, tell, run, fresh, dev, moves } = u; planner.p.auto = {}; fresh(BOT, 'maintenance_drone'); dev(D1).location = P1;
  assert.match((await tell('repair ' + D1 + ' ' + D2)).text, /D0000001 will be repaired once back/); await run(3); assert.deepEqual(planner.p.repairs, [D1]); assert.equal(planner.p.running.code, D2);
  dev(BOT).status = 'idle'; dev(D2).operational_capacity = 100; dev(D1).location = B; await run(4); assert.equal(planner.p.running.code, D1); assert.deepEqual(planner.p.repairs, []); assert.equal(w.post.filter(x => x[1].command === 'repair').length, 2);
});
test('explore: planets and moons, then search, keep a find open, never pull searchers away', async () => {
  const u = fleet({}), { w, planner, tell, run, fresh, dev, moves } = u; w.scanned = [P1]; w.moons = { [P1]: [P1 + '-1'] }; fresh(SU2, 'survey_drone'); fresh('E0000003', 'survey_drone'); planner.p.auto.clearSites = false; await tell('explore on'); await run(1);
  assert.deepEqual([...moves(SU2), ...moves('E0000003')].sort(), ['travel ' + P1 + '-1', 'travel ' + P2]); await run(6); assert.ok(moves(SU2).includes('scan')); assert.ok(moves('E0000003').includes('scan')); assert.deepEqual(moves(SU), [], 'keeps site 1 open');
  w.scanned.push(P1 + '-1', P2); dev(SU2).status = 'idle'; dev('E0000003').status = 'idle'; await run(12); const all = [...moves(SU2), ...moves('E0000003')]; assert.equal(all.filter(x => x === 'search').length, 2, 'everything is scanned, so all free ones search'); const s = w.dev.find(x => x.status === 'searching'); s.status = 'tracking'; s.tracking_site = B + '-SITE-2';
  const n = moves(s.device_code).length; await run(12); assert.equal(moves(s.device_code).length, n, 'stays with the find'); await tell('explore off'); const m = w.post.length; for (const x of w.dev) if (x.status === 'searching') x.status = 'idle'; await run(5); assert.equal(w.post.length, m);
});
test('explore: if something important is missing at the belt, a drone searches there first', async () => {
  const { w, tell, run, fresh, moves } = fleet({}); w.pct.carbon = 0; w.scanned = [P1]; fresh(SU2, 'survey_drone', { location: P1 }); await tell('explore on'); await run(1); assert.deepEqual(moves(SU2), ['travel ' + B]); await run(6); assert.deepEqual(moves(SU2), ['travel ' + B, 'search']);
});
test('clearing: smallest site first, then the next, prints and manual ones come first', async () => {
  const u = fleet({}), { w, sp, planner, tell, run, fresh, dev, moves } = u, place = (n, r) => ({ designation: B + '-SITE-' + n, resources_remaining_pct: { structural: 0, conductive: 0, silicates: 0, carbon: 0, volatiles: 0, rares: 0, ...r } });
  planner.p.auto.explore = false; sp.d.goal = null; w.sites = [place(1, { silicates: 100, structural: 100 }), place(2, { volatiles: 6 })]; for (const c of [D1, D2]) Object.assign(dev(c), { mining: null, status: 'idle' }); fresh('D0000003', 'mining_drone', { mining: { resource_type: 'silicates' }, status: 'mining' }); planner.p.pinned.D0000003 = 'silicates';
  await tell('finish sites on'); await run(1); const goal = c => w.post.filter(x => x[0] === '/devices/' + c).map(x => x[1].resource_type + ' ' + x[1].target);
  assert.deepEqual([goal(D1), goal(D2)], [['volatiles ' + B + '-SITE-2'], ['volatiles ' + B + '-SITE-2']]); await run(20); assert.equal(goal(D1).length, 1, 'stays until the end'); assert.match((await planner.snapshot()).devices.find(x => x.code === D1).now.text, /Volatiles at Site 2/);
  w.sites[1] = place(2, {}); for (const c of [D1, D2]) Object.assign(dev(c), { mining: null, status: 'idle' }); await run(10); assert.ok(goal(D1)[1].endsWith('SITE-1')); assert.deepEqual(goal('D0000003'), []);
  w.supplies.structural = 0; dev(D1).mining = { resource_type: 'silicates' }; await tell('print maintenance drone'); await run(12); assert.ok(w.post.some(x => x[1].resource_type === 'structural' && !x[1].target), 'the print comes first'); assert.equal(planner.p.on, true);
});

test('automations: each can be switched, new ones are on after a restart, giving up sites and further footholds only on request', async () => {
  const { planner, tell } = world(); planner.p.auto = {}; new Planner(planner.sp); assert.deepEqual(Object.entries(planner.p.auto).filter(([, at]) => !at).map(([k]) => k), ['dropSites', 'footholds']); assert.equal(Object.keys(planner.p.auto).length, 22);
  for (const [t, k] of [['explore off', 'explore'], ['finish sites off', 'clearSites'], ['drop sites off', 'dropSites'], ['print searchers off', 'printSearchers'], ['auto repair off', 'repairWorn'], ['auto salvage off', 'salvaging'], ['auto transport off', 'fetch'], ['auto supply off', 'supply'], ['auto upkeep off', 'maintain'], ['auto maintenance off', 'guard'], ['auto beacons off', 'beacons'], ['auto mining drones off', 'miners'], ['auto recall off', 'recall'], ['auto footholds off', 'footholds'], ['auto help off', 'help'], ['auto observatory off', 'observatory'], ['auto vessels off', 'vessels'], ['auto asteroids off', 'divert'], ['auto reserve off', 'reserve'], ['auto terraforming off', 'worlds'], ['consolidate off', 'gather'], ['stay awake off', 'awake']]) { assert.match((await tell(t)).text, /^Off/, t); assert.equal(planner.p.auto[k], false); }
  assert.match((await tell('auto repair on')).text, /^On/); assert.deepEqual((await planner.snapshot()).auto.filter(a => a.on).map(a => a.command), ['auto repair off']); planner.p.auto = { fetch: false }; assert.equal(new Planner(planner.sp).p.auto.fetch, false); assert.equal(planner.sp.d.plan.auto.salvaging, true);
});
test('repairing on its own: only badly worn ones, one at a time, not those set by hand', async () => {
  const { w, planner, run, fresh, dev, tell } = fleet({}); planner.p.auto = {}; fresh(BOT, 'maintenance_drone'); dev(D1).operational_capacity = 80; dev(D2).operational_capacity = 85; fresh('D0000003', 'mining_drone', { operational_capacity: 60, mining: { resource_type: 'carbon' }, status: 'mining' }); planner.p.pinned.D0000003 = 'carbon';
  await tell('auto repair on'); await run(1); const rep = () => w.post.filter(x => x[1].command === 'repair').map(x => x[1].target); assert.deepEqual(rep(), [D1]); await run(5); assert.deepEqual(rep(), [D1]);
  dev(BOT).status = 'idle'; dev(D1).operational_capacity = 100; await run(4); assert.deepEqual(rep(), [D1, D2]); dev(BOT).status = 'idle'; dev(D2).operational_capacity = 100; await run(8); assert.deepEqual(rep(), [D1, D2]);
});
test('salvaging and bringing home on its own: a request stays covered, what the user put down stays', async () => {
  const u = fleet({ [P1]: {}, [P2]: { carbon: 50 } }), { w, sp, planner, run, fresh, tell, moves, dev } = u; planner.p.auto = {}; w.salvage = { rares: 0, volatiles: 0 }; fresh(T1, 'transport_hauler'); w.supplies.structural = 145; await tell('print maintenance drone'); sp.d.goal = null;
  sp.applyEvent({ id: '5', event: 'event.discovered', category: 'event', created_at: iso(w.t), payload: { designation: P2 + '-EVT-001', location: P2, title: 'Shortage', criteria: [{ devices: [], resources: { conductive: 50 } }], rewards: { xp: 5 } } });
  sp.applyEvent({ id: '6', event: 'salvage.discovered', category: 'salvage', created_at: iso(w.t), payload: { designation: P1 + '-SAL-1', location: P1, name: 'Probe', resources: { conductive: 80, rares: 40 } } });
  fresh('D0000003', 'mining_drone'); planner.p.clearing.D0000003 = B + '-SITE-0'; Object.assign(dev('D0000003'), { mining: { resource_type: 'rares' }, status: 'mining' }); await tell('auto salvage on'); await tell('auto transport on'); await run(1); assert.deepEqual(planner.p.salvage.codes, ['D0000003', D2], 'whoever mines for the print stays'); await run(1); assert.deepEqual(moves(D1), []); assert.deepEqual(moves(D2), ['travel ' + P1]);
  w.storage[P1] = { conductive: 80, rares: 40 }; await run(12); assert.equal(planner.p.salvage, null); await run(20); assert.deepEqual(w.storage[P1], { conductive: 50, rares: 0 }); assert.deepEqual([w.supplies.conductive, w.supplies.rares], [30, 40]); assert.deepEqual(w.storage[P2], { carbon: 50 }); assert.equal(planner.p.transports.length, 0);
  sp.applyEvent({ id: '7', event: 'event.completed', category: 'event', created_at: iso(w.t), payload: { designation: P2 + '-EVT-001' } }); await run(25); assert.deepEqual([w.storage[P1].conductive, w.storage[P2].carbon], [0, 0], 'after the request everything comes home');
  await tell('transport 40 rares from belt to planet 1'); await run(40); assert.equal(w.storage[P1].rares, 40, 'brought there by the user'); assert.equal(planner.p.transports.length, 0);
});
test('“next” queues behind what the printer has already, nothing is printed twice', async () => {
  const { w, planner, tell, advance } = world(); planner.p.auto = {}; await tell('print survey drone'); await advance(10000); assert.deepEqual(w.queue, ['survey_drone']); await tell('print maintenance drone next'); assert.deepEqual(planner.p.prints, ['survey_drone', 'maintenance_drone']);
  planner.p.prints.reverse(); w.queue = []; w.print = { device_type: 'survey_drone', started_at: iso(w.t), completes_at: iso(w.t + 300000) }; await advance(10000); assert.deepEqual(planner.p.prints, ['maintenance_drone']);
});

test('schedule: prints share the stock, only one bot shows the repair', async () => {
  const { w, planner, tell, fresh, dev, run } = fleet({ [P1]: { structural: 20 } }); planner.p.auto = {}; w.pct.structural = 0; w.supplies.structural = 50; w.supplies.rares = 50; fresh(T1, 'transport_drone', { status: 'broken' });
  await tell('transport 20 structural from planet 1 to belt'); await tell('print 2 survey drones'); assert.deepEqual((await planner.snapshot()).prints.map(d => d.reason), ['Waits for materials on the way', 'Known sites hold too little']);
  fresh(BOT, 'maintenance_drone'); fresh('F0000002', 'maintenance_drone'); await tell('repair ' + D1); await run(1); assert.equal((await planner.snapshot()).devices.filter(d => /Repairing/.test(d.now.text)).length, 1);
});

test('explore: whoever is at the destination scans first and then returns to search', async () => {
  const { w, tell, run, fresh, dev, moves } = fleet({}); w.pct.carbon = 0; w.scanned = [P1]; fresh(SU2, 'survey_drone', { location: P2 }); await tell('explore on'); await run(1); assert.deepEqual(moves(SU2), ['scan']);
  w.scanned.push(P2); dev(SU2).status = 'idle'; await run(6); assert.deepEqual(moves(SU2), ['scan', 'travel ' + B]);
});

test('clearing: a running drone changes the site by stopping and starting again', async () => {
  const { w, sp, planner, tell, run, dev } = fleet({}), place = (n, r) => ({ designation: B + '-SITE-' + n, resources_remaining_pct: { structural: 0, conductive: 0, silicates: 0, carbon: 0, volatiles: 0, rares: 0, ...r } });
  planner.p.auto = {}; sp.d.goal = null; w.sites = [place(1, { rares: 100, silicates: 100 }), place(2, { volatiles: 9 })]; Object.assign(dev(D1), { mining: { resource_type: 'rares' }, status: 'mining' }); Object.assign(dev(D2), { mining: null, status: 'charging' }); planner.p.clearing[D1] = B + '-SITE-9'; await tell('finish sites on'); await run(1);
  assert.deepEqual(w.post.map(x => [x[1].command, x[1].target]), [['deactivate', undefined], ['start_mining', B + '-SITE-2']]); assert.ok(!planner.p.log.some(x => /problem/.test(x.text)));
});
test('a departure waits for the print, starts once and can be cancelled', async () => {
  const { w, planner, tell, advance } = world(), flight = () => w.post.filter(x => x[0].endsWith('/travel') && !x[1].dry_run); planner.p.auto = {}; w.print = { device_type: 'mining_drone', started_at: iso(w.t), completes_at: iso(w.t + 600000) }; await tell('print survey drone');
  const a = await tell('travel to planet 2'); assert.equal(a.question, 'Depart after the print'); assert.equal(planner.p.departure, null); assert.match((await tell('travel to planet 2', true)).text, /when the Mining Drone is done, at 10:10/); assert.match((await tell('plan')).text, /Departure to TESTA-2/); await advance(10000); assert.equal(flight().length, 0);
  await tell('stay'); w.print = null; await advance(10000); assert.equal(flight().length, 0); w.queue = []; w.print = { device_type: 'mining_drone', started_at: iso(w.t), completes_at: iso(w.t + 600000) }; await advance(1000); await tell('travel to planet 2', true); w.print = null; w.post.length = 0; await advance(10000); assert.deepEqual(flight().map(x => x[1]), [{ destination: P2 }]); assert.ok(!w.post.some(x => x[0].endsWith('/print')), 'no new print before the departure');
  w.place = P2; await advance(70000); assert.equal(flight().length, 1); assert.equal((await planner.snapshot()).recommendations.find(x => x.id === 'back').command, 'travel to ' + B);
});

test('long-term goals: in order, material and search for all, after the print the next one moves up', async () => {
  const { w, sp, planner, tell, advance } = world(); planner.p.auto = {}; const t = (await tell('goal mining drone, then survey drone')).text; assert.equal(t, 'Goal set to Mining Drone, then Survey Drone.'); assert.equal(sp.d.goal, 'mining_drone'); assert.deepEqual(planner.p.remote, ['survey_drone']);
  const s = await planner.state(), forOne = planner.forGoal(s, 1), all = planner.forGoal(s), k = s.costs.survey_drone; for (const r of Object.keys(k)) assert.equal(all[r] - forOne[r], k[r]); planner.p.prints = ['mining_drone']; assert.deepEqual(planner.forGoal(s), all, 'on the print list does not count twice'); planner.p.prints = [];
  assert.match((await tell('plan')).text, /Goal: Mining Drone.*\nThen: Survey Drone/); assert.match((await tell('goal mining drone, then banana')).text, /don’t know that device: banana/); assert.equal(planner.p.remote.length, 1);
  sp.applyEvent({ id: 'old', event: 'print.completed', payload: { device_type: 'mining_drone' }, created_at: iso(w.t - 1000) }); await planner.tick(); assert.equal(sp.d.goal, 'mining_drone', 'an earlier print does not count'); await advance(10000); sp.applyEvent({ id: 'new', event: 'print.completed', payload: { device_type: 'mining_drone' }, created_at: iso(w.t) }); planner.p.repairs = []; planner.p.on = true; planner.p.place = B; await advance(10000);
  assert.equal(sp.d.goal, 'survey_drone'); assert.deepEqual(planner.p.remote, []);
});
test('shortage for long-term goals or orders: all free Survey Drones search until five sites are taken, otherwise one', async () => {
  for (const [remote, prints, open, count] of [[['survey_drone'], [], 1, 3], [['survey_drone'], [], 3, 2], [[], ['mining_drone'], 1, 3], [[], [], 1, 1]]) {
    const { w, sp, planner, run } = fleet({}), pattern = w.dev.find(d => d.device_type === 'survey_drone'); assert.ok(pattern); w.dev = w.dev.filter(d => d.device_type !== 'survey_drone'); for (const c of ['E00000A1', 'E00000A2', 'E00000A3']) w.dev.push({ ...structuredClone(pattern), device_code: c, status: 'idle', location: B, travel: null, tracking_site: null });
    w.sites = Array.from({ length: open }, (_, i) => ({ designation: B + '-SITE-' + (i + 1), resources_remaining_pct: { structural: 100, conductive: 0, silicates: 100, carbon: 100, volatiles: 100, rares: 100 } })); planner.p.prints = prints; planner.p.auto = { explore: true }; sp.d.goal = 'mining_drone'; planner.p.remote = remote; planner.p.on = true; planner.p.place = B; await run(3); assert.equal(w.post.filter(x => x[1].command === 'search').length, count, JSON.stringify([remote, prints, open]));
  }
});
test('no site open any more: nobody mines, all free Survey Drones search, the plan stays on', async () => {
  const { w, sp, planner, run } = fleet({}), pattern = w.dev.find(d => d.device_type === 'survey_drone'); w.dev = w.dev.filter(d => d.device_type !== 'survey_drone'); for (const c of ['E00000A1', 'E00000A2', 'E00000A3']) w.dev.push({ ...structuredClone(pattern), device_code: c, status: 'idle', location: B, travel: null, tracking_site: null });
  for (const d of w.dev) if (d.device_type === 'mining_drone') Object.assign(d, { mining: null, status: 'idle' }); w.sites = []; planner.p.auto = { explore: true, clearSites: true }; sp.d.goal = 'mining_drone'; planner.p.remote = ['survey_drone']; planner.p.on = true; planner.p.place = B; await run(12);
  assert.ok(!w.post.some(x => x[1].command === 'start_mining')); assert.equal(w.post.filter(x => x[1].command === 'search').length, 3); assert.equal(planner.p.on, true);
});
test('an order given on the way leaves the base at the belt', async () => { const { w, planner, tell, advance } = world(); planner.p.place = B; w.place = S + '-KUIPER'; await advance(1000); await tell('print survey drone'); assert.equal(planner.p.place, B); });

test('five open sites: no search, free Mining Drones empty the smallest first, then the search goes on', async () => {
  const { w, sp, planner, run, dev } = fleet({}), pattern = w.dev.find(d => d.device_type === 'survey_drone'), place = (n, x) => ({ designation: B + '-SITE-' + n, resources_remaining_pct: { structural: x, conductive: 0, silicates: x, carbon: x, volatiles: x, rares: x } });
  w.dev = w.dev.filter(d => d.device_type !== 'survey_drone'); w.dev.push({ ...structuredClone(pattern), device_code: 'E00000A1', status: 'idle', location: B, travel: null, tracking_site: null }); for (const d of w.dev) if (d.device_type === 'mining_drone') Object.assign(d, { mining: null, status: 'idle' });
  w.sites = [1, 2, 3, 4].map(n => place(n, 100)).concat(place(5, 9)); planner.p.auto = { explore: true, clearSites: true }; sp.d.goal = 'mining_drone'; planner.p.remote = ['survey_drone']; planner.p.on = true; planner.p.place = B; await run(1);
  assert.ok(!w.post.some(x => x[1].command === 'search')); assert.ok(!planner.p.log.some(x => /problem/.test(x.text))); const start = w.post.filter(x => x[1].command === 'start_mining'); assert.ok(start.length); assert.ok(start.every(x => x[1].target === B + '-SITE-5'));
  w.sites.pop(); Object.assign(dev('E00000A1'), { location: B, travel: null, status: 'idle' }); await run(4); assert.equal(w.post.filter(x => x[1].command === 'search').length, 1);
});

// Two star systems: X belongs to another star
const X = 'TESTB', XB = X + '-BELT-1', X1 = X + '-1', PL = 'B0000001', FR = 'C0000009';
function remote(storage, more = {}) {
  const u = fleet({ [XB]: {}, ...storage }), { fresh, sp, w, dev } = u; u.planner.p.auto = { supply: true, ...more }; const po = sp.source.post;
  // What hangs on a plate flies with it and cannot travel itself; without a surge drive nothing reaches another star
  sp.source.post = async (p, b) => { const x = dev(p.split('/').pop()); if (b.command === 'travel' && x) { assert.ok(!x.attached_to_device_code, 'the plate flies, not the hauler'); assert.ok((x.features || []).includes('surge') || x.location.split('-')[0] === b.destination.split('-')[0], 'sent to another star without a surge drive'); } const from = x && x.location, r = await po(p, b); if (b.command === 'travel' && x) x.travel.surge = from.split('-')[0] !== b.destination.split('-')[0]; if (b.command === 'travel' && x) for (const y of x.attached_devices || []) Object.assign(dev(y.device_code), { travel: x.travel, status: 'travelling' }); return r; };
  const g = sp.source.get; w.dismissed = 0; sp.source.get = async p => { const a = await g(p); if (p.startsWith('/devices?')) a.devices = a.devices.filter(d => { const t = d.travel, away = t && t.surge && Date.parse(t.arrives_at) - w.t < 26000; if (away) w.dismissed++; return !away; }); return a; };
  u.run = async n => { for (let i = 0; i < n; i++) { for (const x of w.dev) if (x.travel && Date.parse(x.travel.arrives_at) <= w.t + 10000) { x.location = x.travel.destination; x.travel = null; x.status = 'idle'; } await u.advance(10000); } };
  u.carrierPlate = (n = 1) => { fresh(PL, 'surge_plate', { features: ['surge', 'cruise', 'attach'], attached_devices: [{ device_code: T2 }, { device_code: D2 }].slice(0, n) }); fresh(T2, 'transport_hauler', { attached_to_device_code: PL }); };
  fresh('FB00000B', 'ftl_relay', { location: X + '-9-L4', status: 'relaying' }); // without one nobody could steer a transporter there
  u.freighter = () => fresh(FR, 'cargo_freighter', { features: ['surge', 'cruise', 'transport'], cargo: [], cargo_used: 0, cargo_capacity: 500 });
  return u;
}
test('supply: the hauler on the Surge Plate fetches from the other system what the next print is missing, and keeps flying until it is enough', async () => {
  const u = remote({ [XB]: { structural: 500, conductive: 150, rares: 90 } }), { w, planner, tell, run, fresh, moves } = u; w.supplies.structural = 100; w.supplies.conductive = 0; u.carrierPlate(); fresh(T1, 'transport_drone'); w.pct.conductive = 0;
  await tell('print 3 mining drones'); await run(1); const b = await planner.snapshot(); assert.equal(b.transports[0].open, '30 Structural, 50 Conductive'); assert.equal(b.transports[0].remote, true); assert.equal(b.devices.find(x => x.code === T2).now.text, 'Travelling to ' + XB); assert.equal(b.devices.find(x => x.code === T2).afterwards[0].text, 'Load at ' + XB); assert.match((await tell('plan')).text, /Automatic supply from TESTB-BELT-1/);
  assert.match(planner.p.log.find(x => /fetches/.test(x.text)).text, /C0000002 fetches material from TESTB-BELT-1/); await run(9); const firstOne = w.post.find(x => x[1].command === 'collect_resources'); assert.deepEqual(firstOne, ['/devices/' + T2, { command: 'collect_resources', resources: { conductive: 50, structural: 30 } }], 'first the next print, then the one after that');
  await run(60); assert.deepEqual(moves(T1), [], 'the Transport Drone stays in the system'); assert.ok(moves(PL).length >= 6); assert.ok(!moves(T2).some(z => /^travel/.test(z)));
  assert.ok(w.dismissed > 0, 'the devices were missing from the list while under way'); assert.equal(w.storage[B].conductive, 150); assert.equal(w.storage[B].structural, 300); assert.equal(w.storage[XB].rares, 90, 'what nobody needs stays'); const n = moves(PL).length; await run(12); assert.equal(moves(PL).length, n, 'quiet afterwards'); assert.equal(planner.p.transports.length, 0);
});
test('supply: the Cargo Freighter flies itself, loads on site by the latest state and waits until the flight is worth it', async () => {
  const u = remote({ [XB]: { conductive: 30 }, [X1]: { carbon: 900 } }), { w, planner, tell, run, dev, moves } = u; w.supplies.structural = 2000; w.pct.conductive = 0; u.freighter(); await tell('print 5 mining drones'); await tell('print 5 mining drones'); await run(5); assert.deepEqual(moves(FR), [], '30 of 500 are not worth it');
  w.storage[XB].conductive = 260; await run(1); assert.deepEqual(moves(FR), ['travel ' + XB]); w.storage[XB].conductive = 400; await run(5); assert.deepEqual(w.post.find(x => x[1].command === 'collect_resources')[1].resources, { conductive: 400 }); await run(8); assert.equal(w.storage[B].conductive, 400); assert.equal(dev(FR).location, B);
  w.storage[XB].conductive = 90; await run(1); assert.equal(planner.p.transports[0].open.conductive, 90, 'only 100 are still missing: then less than half a load is enough too');
});
test('supply: switching off, priority of the user, protection of what was brought there, nothing with a mixed load', async () => {
  const u = remote({ [XB]: { conductive: 400 } }), { w, planner, tell, run, moves, dev } = u; w.supplies.structural = 1000; w.pct.conductive = 0; u.carrierPlate(); await tell('print 5 mining drones');
  await run(1); assert.equal(planner.p.transports.length, 1); assert.match((await tell('stop transport')).text, /auto supply off/); await run(4); assert.equal(dev(T2).cargo_used, 80); assert.match((await tell('auto supply off')).text, /^Off: What your print list/); await run(12); assert.equal(w.storage[B].conductive, 80, 'what is loaded still arrives'); assert.equal(planner.p.transports.length, 0); const n = moves(PL).length; await run(10); assert.equal(moves(PL).length, n);
  assert.match((await tell('transport 20 conductive from TESTB-BELT-1 to belt')).text, /by Transport Hauler C0000002, in 1 trip/); await run(14); assert.equal(w.storage[B].conductive, 100); planner.manual('/devices/' + PL, { command: 'travel' }); assert.equal(planner.p.pinned[T2], 'manual'); await tell('auto supply on'); await run(5); assert.equal(planner.p.transports.length, 0, 'flown by hand'); await tell('auto ' + T2);
  planner.p.dropped = [XB]; await run(3); assert.equal(planner.p.transports.length, 0); planner.p.dropped = []; dev(PL).attached_devices.push({ device_code: D2 }); await run(3); assert.equal(planner.p.transports.length, 0, 'the plate carries something else'); dev(PL).attached_devices.pop(); await run(1); assert.equal(planner.p.transports.length, 1);
});
test('a transport to another star needs a surge drive, bringing home within the system does not, Survey Drones search at the remote belt', async () => {
  const u = remote({ [XB]: { conductive: 60 }, [P1]: { rares: 40 } }, { fetch: true, explore: true }), { w, sp, planner, tell, run, fresh, moves } = u; w.pct.conductive = 0; w.scanned = [P1, P2]; fresh(T1, 'transport_drone');
  assert.match((await tell('transport 40 conductive from TESTB-BELT-1 to belt')).text, /takes a Cargo Freighter/); assert.equal(planner.p.transports.length, 0); u.carrierPlate(); fresh(SU2, 'survey_drone', { location: XB }); await tell('print 3 mining drones');
  sp.applyEvent({ id: '7', event: 'salvage.discovered', category: 'salvage', created_at: iso(w.t), payload: { designation: P1 + '-SAL-1', location: P1, name: 'W', resources: { rares: 1 } } }); await run(30);
  assert.equal(w.storage[B].rares, 40, 'the Transport Drone collects the salvage'); assert.ok(moves(T1).every(z => !/TESTB/.test(z))); assert.ok(w.storage[B].conductive >= 60); assert.ok(moves(SU2).includes('search')); assert.ok(!moves(SU2).some(z => /travel/.test(z)));
});
test('free Mining Drones in the other system keep mining what is needed; not during a repair and not under a controller', async () => {
  const u = remote({}, { clearSites: true }), { w, sp, planner, tell, run, fresh, dev, moves } = u, g = sp.source.get; let pct = { structural: 50, conductive: 40, rares: 90 }; sp.source.get = async p => p === '/locations/' + X1 ? { resource_sites: [{ designation: X1 + '-SAL-1', site_type: 'salvage', resources_remaining_pct: { conductive: 0, rares: pct.rares } }, { designation: X1 + '-SAL-2', site_type: 'salvage', resources_remaining_pct: pct }] } : g(p);
  fresh('D0000005', 'mining_drone', { location: X1 }); fresh('D0000006', 'mining_drone', { location: X1 }); fresh('D0000007', 'mining_drone', { location: XB, controller_device_code: 'AC000001' }); fresh(BOT, 'maintenance_drone', { location: X1, status: 'repairing', repair: { target_device_code: 'D0000006', progress_percent: 40 } });
  w.supplies.structural = 300; w.supplies.conductive = 0; await tell('print 3 mining drones'); await run(2); const m = w.post.filter(x => x[0] === '/devices/D0000005').map(x => x[1]); assert.deepEqual(m, [{ command: 'start_mining', resource_type: 'conductive', target: X1 + '-SAL-2' }]); assert.deepEqual([moves('D0000006'), moves('D0000007')], [[], []]);
  pct = {}; const old = sp.source.get; sp.source.get = async p => p === '/locations/' + X1 ? { resource_sites: [] } : old(p); dev(BOT).repair = null; await run(3); assert.deepEqual(moves('D0000006'), ['travel ' + XB], 'nothing is left there'); await tell('auto supply off'); dev('D0000005').mining = null; dev('D0000005').status = 'idle'; const n = moves('D0000005').length; await run(12); assert.equal(moves('D0000005').length, n);
});

// --- Giving up sites, exploring remote systems ---
const full100 = x => ({ structural: 0, conductive: 0, silicates: 0, carbon: 0, volatiles: 0, rares: 0, ...x });
test('giving up sites: only what holds nothing missing, only if something is missing, one after the other, and then the search starts', async () => {
  const { w, planner, tell, run, fresh, moves, dev } = fleet({}); w.scanned = [P1, P2]; planner.p.auto = { explore: true, dropSites: true }; const site = (n, x) => ({ designation: B + '-SITE-' + n, resources_remaining_pct: full100(x) });
  w.sites = [site(1, { silicates: 80 }), site(2, { silicates: 50, conductive: 20 }), site(3, { rares: 90 })]; fresh(SU2, 'survey_drone', { status: 'tracking', tracking_site: B + '-SITE-2' }); fresh('E0000003', 'survey_drone', { status: 'tracking', tracking_site: B + '-SITE-3' });
  w.supplies.structural = 5000; w.supplies.conductive = 5000; await tell('print 2 mining drones'); await run(6); assert.deepEqual([moves(SU), moves(SU2), moves('E0000003')], [[], [], []], 'nothing is missing');
  w.supplies.conductive = 0; planner.p.totals = Object.fromEntries([1, 2, 3].map(n => [B + '-SITE-' + n, full100({ conductive: 600, silicates: 100, rares: 100 })])); await run(6); assert.deepEqual(moves(SU), [], 'the known site is enough: 120 of 100');
  w.sites[1].resources_remaining_pct.conductive = 5; await run(1); assert.equal([SU, SU2, 'E0000003'].flatMap(moves).filter(x => x === 'deactivate').length, 1, 'one per step'); await run(8);
  assert.deepEqual([moves(SU), moves('E0000003'), moves(SU2)], [['deactivate', 'search'], ['deactivate', 'search'], []], 'Conductive is needed, so that one stays open'); assert.ok(planner.p.log.some(x => /E0000001 gives up Site 1 at TESTA-BELT-1, which only had Silicates left/.test(x.text)));
  w.sites = [site(2, {}), site(7, { silicates: 90 })]; Object.assign(dev(SU), { status: 'tracking', tracking_site: B + '-SITE-7' }); await tell('drop sites off'); await run(6); assert.equal(dev(SU).tracking_site, B + '-SITE-7', 'switched off'); await tell('drop sites on'); delete w.sites[1].resources_remaining_pct; await run(4); assert.equal(dev(SU).tracking_site, B + '-SITE-7', 'give up nothing without information');
});
test('other system: scan the planets first, then search at the belt, moons last; give up useless sites; take salvage there along', async () => {
  const u = remote({ [XB]: {} }, { explore: true, dropSites: true, clearSites: true, salvaging: true }), { w, sp, planner, tell, run, fresh, dev, moves } = u, g = sp.source.get, po = sp.source.post; w.scanned = [P1, P2]; w.pct.conductive = 0; w.sites = [{ designation: B + '-SITE-0', resources_remaining_pct: full100({ structural: 100 }) }]; const finished = new Set([X + '-1']), moons = [X + '-1-1', X + '-1-2'];
  w.remoteSites = [1, 2, 3].map(n => ({ designation: XB + '-SITE-' + n, resources_remaining_pct: full100({ silicates: 100 }) })); const sal = { designation: X + '-3-SAL-1', site_type: 'salvage', resources_remaining_pct: full100({ conductive: 100 }) };
  sp.source.get = async p => p === '/locations/' + X ? { system_scanned: true, star: { designation: X, spectral_type: 'M1' }, planets: [1, 2, 3].map(n => ({ designation: X + '-' + n, type: 'dwarf', orbital_distance_au: n, scanned: finished.has(X + '-' + n), moon_count: n === 1 ? 2 : 0 })), asteroid_belt: { belts: [{ designation: XB, inner_radius_au: 4, outer_radius_au: 5, resources: {} }] }, outer_system: {} }
    : p === '/locations/' + XB ? { resource_sites: structuredClone(w.remoteSites) } : p === '/locations/' + X + '-1' ? { moons: moons.map(designation => ({ designation, scanned: finished.has(designation) })) } : p === '/locations/' + X + '-3' ? { resource_sites: [structuredClone(sal)] } : g(p);
  sp.source.post = async (p, b) => { const x = dev(p.split('/').pop()), r = await po(p, b); if (b.command === 'scan') { finished.add(x.location); x.until = w.t + 30000; } return r; }; const runOn = async n => { for (let i = 0; i < n; i++) { for (const x of w.dev) if (x.until <= w.t) { x.status = 'idle'; delete x.until; } await run(1); } };
  u.freighter(); fresh(SU2, 'survey_drone', { location: XB, status: 'tracking', tracking_site: XB + '-SITE-1' }); fresh('E0000003', 'survey_drone', { location: XB, status: 'tracking', tracking_site: XB + '-SITE-2' }); fresh('D0000005', 'mining_drone', { location: XB }); w.supplies.structural = 5000; await tell('print 3 mining drones'); await runOn(50);
  assert.deepEqual([SU2, 'E0000003'].map(c => moves(c)[1]).sort(), ['travel ' + X + '-2', 'travel ' + X + '-3'], 'both planets first'); for (const c of [SU2, 'E0000003']) { assert.equal(moves(c)[0], 'deactivate'); assert.deepEqual(moves(c).slice(2), ['scan', 'travel ' + XB, 'search'], 'then back to the belt'); }
  sp.applyEvent({ id: '9', event: 'salvage.discovered', category: 'salvage', created_at: iso(w.t), payload: { designation: sal.designation, location: X + '-3', name: 'Wreck', resources: { conductive: 120 } } }); await runOn(20); const m = moves('D0000005'); assert.equal(m[m.length - 1], 'start_mining conductive', JSON.stringify(m)); assert.ok(m.includes('travel ' + X + '-3'), JSON.stringify(m));
  assert.ok(!finished.has(moons[0]), 'while something is missing, the search comes first'); w.supplies.conductive = 5000; for (const c of [SU2, 'E0000003']) dev(c).status = 'idle'; await runOn(30); assert.ok(moons.every(x => finished.has(x)), 'otherwise the moons too'); assert.equal(planner.p.on, true); assert.ok(!planner.p.log.some(x => /problem/.test(x.text)), JSON.stringify(planner.p.log.filter(x => /problem/.test(x.text))));
});
test('other system: a salvage site without anything needed left is finished on the spot, no flying back and forth between two of them', async () => {
  const u = remote({ [XB]: {} }, { supply: true, clearSites: true, salvaging: true }), { w, sp, planner, tell, run, fresh, moves } = u, g = sp.source.get, sal = n => ({ designation: X + '-' + n + '-SAL-1', site_type: 'salvage', resources_remaining_pct: full100({ silicates: 100 }) });
  sp.source.get = async p => p === '/locations/' + X + '-1' ? { resource_sites: [sal(1)] } : p === '/locations/' + X + '-3' ? { resource_sites: [sal(3)] } : p === '/locations/' + XB ? { resource_sites: [] } : g(p); u.freighter();
  for (const n of [1, 3]) planner.p.finds[X + '-' + n + '-SAL-1'] = { place: X + '-' + n, name: 'Wreck ' + n, amounts: { conductive: 40, silicates: 90 }, empty: false }; // Conductive is used up already
  fresh('D0000005', 'mining_drone', { location: X + '-1' }); w.supplies.structural = 5000; w.supplies.silicates = 5000; w.supplies.conductive = 0; await tell('print 3 mining drones'); await run(40);
  assert.deepEqual(moves('D0000005'), ['start_mining silicates']);
});
test('giving up sites: the last rich one stays open for the Mining Drones at the belt', async () => {
  const { w, planner, tell, run, fresh, moves, dev } = fleet({}); w.scanned = [P1, P2]; planner.p.auto = { explore: true, dropSites: true }; w.sites = [1, 2, 3].map(n => ({ designation: B + '-SITE-' + n, resources_remaining_pct: full100({ silicates: 80 }) }));
  const post = () => w.post.filter(x => x[1].command === 'deactivate').map(x => x[0].slice(9)); fresh(SU2, 'survey_drone', { status: 'tracking', tracking_site: B + '-SITE-2' }); fresh('E0000003', 'survey_drone', { status: 'tracking', tracking_site: B + '-SITE-3' });
  w.supplies.structural = 5000; w.supplies.conductive = 0; await tell('print 2 mining drones'); for (let i = 0; i < 8; i++) { const advance = Object.fromEntries([SU, SU2, 'E0000003'].map(c => [c, dev(c).tracking_site])); await run(1); for (const c in advance) if (advance[c] && !dev(c).tracking_site) w.sites = w.sites.filter(x => x.designation !== advance[c]); }
  assert.equal(post().length, 2); assert.equal(w.sites.length, 1, 'one stays'); for (const c of [D1, D2]) Object.assign(dev(c), { location: P1, mining: null, status: 'idle' }); await run(3); assert.equal(post().length, 3, 'without Mining Drones there the last one is given up too');
});
test('search: gives up the site first after asking, at another belt too', async () => {
  const { w, tell, fresh, moves, dev } = fleet({}); const f = await tell('search with ' + SU); assert.equal(f.question, 'Search anyway'); assert.deepEqual(moves(SU), []); assert.match((await tell('search with ' + SU, true)).text, /is searching the belt/); assert.deepEqual(moves(SU), ['deactivate', 'search']); assert.equal(dev(SU).tracking_site, null);
  fresh(SU2, 'survey_drone', { location: 'TESTB-BELT-1', in_control_range: true }); assert.match((await tell('search with ' + SU2)).text, /is searching TESTB-BELT-1/); assert.deepEqual(moves(SU2), ['search']); fresh('E0000003', 'survey_drone', { location: P1 }); assert.match((await tell('search with E0000003')).text, /No free Survey Drone/);
});
test('vessel in another system: the base goes on over relays, and what the vessel prints there stays until then', async () => {
  const { w, planner, tell, run } = fleet({ 'TESTB-BELT-1': { conductive: 160 } }); await tell('print survey drone'); w.place = 'TESTB-BELT-1'; w.post.length = 0; const start = () => w.post.filter(x => x[1].command === 'start_mining').length; for (const d of w.dev) if (d.device_type === 'mining_drone') Object.assign(d, { mining: null, status: 'idle' });
  await run(3); assert.equal(start(), 0, 'without a relay'); for (const d of w.dev) d.in_control_range = true; await run(3); assert.ok(start() > 0); assert.ok(!w.post.some(x => x[0].endsWith('/print')), 'the vessel does not print for the list');
  planner.p.dropped = ['TESTB-BELT-1']; await run(3); assert.deepEqual(planner.p.dropped, ['TESTB-BELT-1'], 'not printed yet'); w.print = { device_type: 'survey_drone', started_at: iso(w.t), completes_at: iso(w.t + 300000) }; await run(2); assert.deepEqual(planner.p.dropped, ['TESTB-BELT-1']); w.print = null; await run(2); assert.deepEqual(planner.p.dropped, []);
});
test('printing on the vessel at another place: one after the other, only with material there, even if a reply is lost', async () => {
  const XX = 'TESTB-BELT-1', { w, sp, planner, tell, run } = fleet({ [XX]: { structural: 260, conductive: 100, rares: 9 } }); await tell('print survey drone'); w.place = XX; for (const d of w.dev) d.in_control_range = true; for (const a of Object.values(sp.d.responses)) a.t = 0; w.post.length = 0;
  assert.match((await tell('print survey drone on the vessel')).text, /^Survey Drone will be printed on your vessel at TESTB-BELT-1, done around/); assert.match((await tell('print 2 mining drones here')).text, /^2 × Mining Drone will be printed on your vessel at TESTB-BELT-1/); assert.deepEqual(planner.p.prints, ['survey_drone']); assert.deepEqual(planner.p.dropped, [XX]);
  const dr = () => w.post.filter(x => x[0] === '/replicants/' + ME + '/print').map(x => x[1].device_type), running = async (type, n) => { w.queue = []; w.print = { device_type: type, started_at: iso(w.t), completes_at: iso(w.t + 300000) }; const k = { survey_drone: { structural: 60, rares: 5 }, mining_drone: { structural: 100, conductive: 50 } }[type]; for (const r in k) w.storage[XX][r] -= k[r]; await run(n); w.print = null; };
  const b = await planner.snapshot(); assert.deepEqual(b.prints.filter(d => d.onsite).map(d => [d.type, !!d.from]), [['survey_drone', true], ['mining_drone', true], ['mining_drone', true]]); assert.match((await tell('plan')).text, /Mining Drone about .*Your vessel at TESTB-BELT-1/);
  await run(1); assert.deepEqual(dr(), ['survey_drone']); await running('survey_drone', 3); assert.deepEqual(dr(), ['survey_drone'], 'the printer only takes one');
  const po = sp.source.post; let away = true; sp.source.post = async (p, x) => { const r = await po(p, x); if (away && p.endsWith('/print')) { away = false; throw new Error('timeout'); } return r; }; await run(1); assert.deepEqual(dr(), ['survey_drone', 'mining_drone']); await running('mining_drone', 8); await run(1); assert.deepEqual(dr(), ['survey_drone', 'mining_drone', 'mining_drone'], 'not three times');
  w.queue = []; await running('mining_drone', 2); await run(2); assert.equal(planner.p.onsite, null); assert.deepEqual(planner.p.dropped, []); assert.equal(planner.p.on, true);
  await tell('print mining drone here'); await run(2); assert.equal(dr().length, 3, 'no material left there'); assert.match((await tell('plan')).text, /waits for materials there, Your vessel/); assert.match((await tell('remove mining drone')).text, /removed from the prints on your vessel/); await run(2); assert.equal(planner.p.onsite, null);
});

test('consolidate: everything in the other system comes to the base, except what a request, the user or a System Hub needs there', async () => {
  const u = remote({ [XB]: { silicates: 700, volatiles: 30 }, [X1]: { rares: 40 }, [X + '-2']: { carbon: 90 }, [X + '-3']: { rares: 60 }, [X + '-4-L5']: { structural: 200 }, [X + '-5']: { rares: 6 } }), { w, planner, tell, run, moves, fresh } = u; w.supplies.structural = 2000; u.freighter(); fresh('AB000001', 'system_hub', { location: X + '-4-L5' });
  planner.p.on = true; planner.p.place = B; planner.p.dropped = [X + '-2']; planner.p.helpRequests.R = { place: X + '-3', title: 'R', needs: { rares: 100 }, devices: [], reward: '', settled: false }; await run(5); assert.deepEqual(moves(FR), [], 'off: nobody needs it');
  assert.match((await tell('consolidate all materials at elsewhere')).text, /gathered at your base, TESTA-BELT-1/); assert.ok(!planner.p.auto.gather); planner.p.auto.supply = false; assert.match((await tell('Consolidate all materials at TESTA')).text, /^On: Everything else/); assert.equal(planner.p.auto.supply, true);
  await run(80); assert.equal(w.storage[B].silicates, 700); assert.equal(w.storage[B].volatiles, 30); assert.equal(w.storage[B].rares, 40); assert.deepEqual([w.storage[X + '-2'].carbon, w.storage[X + '-3'].rares, w.storage[X + '-4-L5'].structural, w.storage[X + '-5'].rares], [90, 60, 200, 6]);
  assert.ok(planner.p.log.some(x => /^C0000009 fetches material from TESTB-BELT-1$/.test(x.text))); assert.ok(!planner.p.log.some(x => /problem/.test(x.text))); const n = moves(FR).length; await run(10); assert.equal(moves(FR).length, n, 'quiet once everything is there'); assert.equal(planner.p.transports.length, 0);
});
test('consolidate: what is lacking comes first and the rest fills the hold, and where drones mine the flight waits for half a load', async () => {
  const u = remote({ [XB]: { silicates: 480, conductive: 60 }, [X1]: { silicates: 500 } }, { gather: true }), { w, planner, tell, run, moves, fresh } = u; w.supplies.structural = 2000; w.pct.conductive = 0; u.freighter(); await tell('print mining drone'); await run(8);
  assert.deepEqual(w.post.find(x => x[1].command === 'collect_resources')[1].resources, { conductive: 60, silicates: 440 }); assert.match(w.post.find(x => x[0] === '/devices/' + FR)[1].destination, /BELT/, 'not the larger load that nobody needs');
  const g = remote({ [XB]: { silicates: 300, conductive: 60 }, [X1]: { silicates: 500 } }, { gather: true }); Object.assign(g.w.supplies, { structural: 2000, rares: 50 }); g.w.pct.conductive = 0; g.freighter(); Object.assign(g.planner.p, { on: true, place: B, remote: ['mining_drone'] }); g.sp.d.goal = 'survey_drone'; await g.run(1); assert.deepEqual(g.moves(FR), ['travel ' + XB], 'a later goal lacks it, so it goes before the larger load');
  const v = remote({ [XB]: { silicates: 240 } }, { gather: true }); v.w.supplies.structural = 2000; v.freighter(); v.fresh('D0000005', 'mining_drone', { location: XB, status: 'mining', mining: { resource_type: 'silicates' } }); v.planner.p.on = true; v.planner.p.place = B; await v.run(4); assert.deepEqual(v.moves(FR), []); v.w.storage[XB].silicates = 260; await v.run(2); assert.deepEqual(v.moves(FR), ['travel ' + XB]);
  v.planner.p.auto.awake = true; await v.run(1); assert.ok(!v.planner.hasWork, 'gathering alone does not keep the Mac awake');
});

test('a print can go before another one on the list', async () => {
  const { planner, tell } = world(); await tell('pause'); for (const t of ['survey drone', 'mining drone', 'mining drone']) await tell('print ' + t); await tell('print 2 maintenance drones before the mining drones'); assert.deepEqual(planner.p.prints, ['survey_drone', 'maintenance_drone', 'maintenance_drone', 'mining_drone', 'mining_drone']);
  assert.match((await tell('print survey drone before ami mining controller')).text, /^No AMI Mining Controller is on the print list/); assert.match((await tell('print survey drone before lunch')).text, /^I don’t know the device “lunch”/); assert.equal(planner.p.prints.length, 5);
});
