// Simulations: loading Compute Cores, flying there, entering, playing against a small virtual star cluster, and nothing of it reaching the memory of the real game
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../store.js';
import { Planner } from '../planner.js';
import { runCommand } from '../commands.js';
import * as M from '../dashboard/model.js';
import { SCENARIOS, PLACE } from '../simulate.js';
import { kindOf, left, worth, nextMoves } from '../simulation-player.js';
import { HUMANS } from '../terraform-player.js';
import { planet } from './stand-in/planet.js';

const ME = 'AAAAAAAA', TWO = 'EEEEEEEE', FIVE = '55555555', SHIP = 'BBBBBBBB', HUB = 'CCCCCCCC', FAST = 'FA57FA57', FACTORY = 'FAC70001', B = 'HOME-BELT-1', RI = 'AB000001', iso = t => new Date(t).toISOString(), star = o => String(o || '').split('-')[0];
const COSTS = { mining_drone: { structural: 100, conductive: 50, silicates: 25, carbon: 25 }, survey_drone: { structural: 60, conductive: 30, silicates: 15, carbon: 10, rares: 5 }, compute_core: { conductive: 35, silicates: 55, rares: 15, structural: 8, carbon: 2 }, propulsor: { structural: 50 } }, TIME = { mining_drone: 600, survey_drone: 300, compute_core: 200, propulsor: 800 };
const YIELD = { scarce: 1, low: 3, moderate: 5, high: 7, rich: 9 }, CYCLE = { dense: 66, moderate: 86, sparse: 156 };
const fail = (status, text) => { throw Object.assign(new Error(text), { status }); };

// The virtual side: three stars, belts with sites that run dry, everything three times as fast
function cluster(w, scenario, { maps, target, kind }) {
  const v = { t0: w.t, scenario, target, kind, stock: {}, mined: 0, printed: 0, dev: [], n: 0, scans: [], sites: {}, maps, ended: null, peak: 0 };
  const dev = (type, x = {}) => { const d = { device_code: 'SIM' + String(++v.n).padStart(5, '0'), device_type: type, replicant_code: FIVE, status: 'idle', location: 'VIRTUA-3-L4', stowed_in_device_code: null, features: [], ...x }; v.dev.push(d); return d; };
  v.ship = dev('heaven_vessel', { stow_capacity: 10, hosting_replicant: { name: 'T-5', replicant_code: FIVE }, print_queue: [] }); v.matrix = dev('replicant_matrix', { stowed_in_device_code: v.ship.device_code, location: null });
  for (let i = 0; i < 3; i++) dev('mining_drone', { stowed_in_device_code: v.ship.device_code, location: null, status: 'stowed' }); dev('survey_drone', { stowed_in_device_code: v.ship.device_code, location: null, status: 'stowed' });
  const site = (belt, n, size) => { const b = maps[star(belt)], id = belt + '-SITE-' + n; v.sites[id] = { belt, keeper: null, full: Object.fromEntries(M.RES.map(r => [r, Math.round(size * { structural: 160, silicates: 57, conductive: 43, carbon: 41, rares: 12, volatiles: 12 }[r] * YIELD[b.resources[r]])])) }; v.sites[id].left = { ...v.sites[id].full }; return id; };
  for (const [s, b] of Object.entries(maps)) if (b) site(s + '-BELT-1', 0, 1);
  v.count = {}; v.open = belt => Object.entries(v.sites).filter(([, x]) => x.belt === belt && !x.closed);
  v.step = () => { // one second
    for (const d of v.dev) {
      if (d.travel && Date.parse(d.travel.arrives_at) <= w.t) { d.location = d.travel.destination.includes('-') ? d.travel.destination : d.travel.destination + '-3-L4'; d.travel = null; d.status = 'idle'; }
      if (d.printing && Date.parse(d.printing.completes_at) <= w.t) { dev(d.printing.device_type, { location: d.location }); v.printed++; d.printing = null; d.status = 'idle'; }
      if (d.scan && Date.parse(d.scan.completes_at) <= w.t) { const n = v.count[d.location] = (v.count[d.location] || 0) + 1, id = site(d.location, n, Math.max(.1, 1 - n * .08)); v.sites[id].keeper = d.device_code; d.scan = null; d.status = 'tracking'; d.tracking_site = id; w.sp.applyEvent({ id: 'ev' + ++w.ev, event: 'search.completed', category: 'search', device_code: d.device_code, device_type: 'survey_drone', replicant_code: FIVE, star: star(d.location), location: d.location, payload: { report: { site: id, resources: v.sites[id].full } } }); }
      if (d.mining && w.t >= d.mining.next) {
        const b = maps[star(d.location)], r = d.mining.resource_type, x = v.open(d.location).find(([, x]) => x.left[r] > 0); if (!x) { d.mining = null; d.status = 'idle'; continue; }
        const got = Math.min(YIELD[b.resources[r]], x[1].left[r]); x[1].left[r] -= got; (v.stock[d.location] ||= {})[r] = (v.stock[d.location][r] || 0) + got; v.mined += got; d.mining.next += CYCLE[b.density] / 3 * 1000;
      }
    }
    v.peak = Math.max(v.peak, v.dev.filter(d => d.mining).length); const piles = Object.values(v.stock).map(M.total), all = piles.reduce((a, b) => a + b, 0), done = kind === 'pile' ? Math.max(0, ...piles) : kind === 'stock' ? all : v.mined;
    if (!v.ended && done >= target) v.ended = w.t;
  };
  v.locate = p => { const belt = p.split('/')[2]; if (!maps[star(belt)]) fail(404, 'No belt at this location'); return { location: belt, belt: { designation: belt, ...maps[star(belt)] }, resource_sites: v.open(belt).map(([designation, x]) => ({ designation, resources_remaining_pct: Object.fromEntries(M.RES.map(r => [r, Math.ceil(x.left[r] / Math.max(1, x.full[r]) * 100)])) })) }; };
  v.command = (c, b) => {
    const d = v.dev.find(x => x.device_code === c) || fail(404, 'No device ' + c), aboard = !!d.stowed_in_device_code;
    if (b.command === 'deploy') { if (!aboard || v.ship.travel) fail(409, 'Cannot deploy'); d.stowed_in_device_code = null; d.location = v.ship.location; d.status = 'idle'; }
    else if (aboard || d.travel) fail(409, d.device_type + ' is not available for ' + b.command);
    else if (b.command === 'stow') { if (d.mining || d.scan || d.tracking_site) fail(409, 'Device is busy'); if (d.location !== v.ship.location) fail(409, 'Not at the same place'); if (v.dev.filter(x => x.stowed_in_device_code).length >= 10) fail(409, 'No room'); d.stowed_in_device_code = v.ship.device_code; d.location = null; d.status = 'stowed'; }
    else if (b.command === 'travel') { d.travel = { destination: b.destination, arrives_at: iso(w.t + 40000) }; d.status = 'travelling'; }
    else if (b.command === 'deactivate') { if (d.tracking_site) v.sites[d.tracking_site].closed = true; Object.assign(d, { mining: null, scan: null, tracking_site: undefined, status: 'idle' }); }
    else if (b.command === 'start_mining' || b.command === 'retarget') { if (!/BELT/.test(d.location)) fail(400, 'Nothing to mine here'); if (!v.open(d.location).some(([, x]) => x.left[b.resource_type] > 0)) fail(409, 'Resource depleted or removed'); if ((b.command === 'retarget') !== !!d.mining) fail(409, 'Wrong command'); d.mining = { resource_type: b.resource_type, next: w.t + CYCLE[maps[star(d.location)].density] / 3 * 1000 }; d.status = 'mining (' + b.resource_type + ')'; }
    else if (b.command === 'search') { if (v.open(d.location).length + v.dev.filter(x => x.scan && x.location === d.location).length >= 5) fail(409, 'Too many sites'); const n = v.count[d.location] || 0; d.scan = { completes_at: iso(w.t + (420 + n * 240) / 3 * 1000) }; d.status = 'searching'; }
    else fail(400, 'Unknown command ' + b.command);
    return {};
  };
  v.fly = to => { const d = v.ship; if (w.shut && star(to) !== 'VIRTUA') fail(404, 'Unknown star designation'); if (d.printing) fail(409, 'Cannot cruise while autofactory is printing'); if (d.mining) fail(409, 'Busy mining'); if (d.travel) fail(409, 'Already travelling'); assert.ok(star(to) in maps, 'flies only to stars that exist: ' + to); if (star(to) !== star(d.location) && v.dev.some(x => x.location === d.location && x !== d && !x.mining && x.device_type === 'mining_drone') && v.dev.filter(x => x.stowed_in_device_code).length < 10) v.forgot = (v.forgot || 0) + 1; d.travel = { destination: to, arrives_at: iso(w.t + (star(to) === star(d.location) ? 40000 : 60000)) }; d.location = null; d.status = 'travelling'; return d.travel; };
  v.print = b => { const k = COSTS[b.device_type], s = v.stock[v.ship.location] || {}; if (v.ship.mining) fail(409, 'Busy mining'); assert.ok(!v.ship.printing && Object.entries(k).every(([r, n]) => s[r] >= n), 'prints only what it can pay'); for (const r in k) s[r] -= k[r]; v.ship.printing = { device_type: b.device_type, completes_at: iso(w.t + TIME[b.device_type] / 3 * 1000) }; v.ship.status = 'printing'; return {}; };
  return v;
}

const DENSE = { density: 'dense', resources: { structural: 'high', silicates: 'high', conductive: 'moderate', carbon: 'moderate', rares: 'low', volatiles: 'low' } }, THIN = { density: 'sparse', resources: { structural: 'moderate', silicates: 'low', conductive: 'low', carbon: 'low', rares: 'scarce', volatiles: 'low' } };
function world(maps = { VIRTUA: DENSE, VIRTUB: THIN, VIRTUC: DENSE }) {
  const w = { t: Date.parse('2026-01-01T10:00:00Z'), ev: 0, post: [], at: B, flight: null, print: null, sim: null, runs: [], reads: [], lose: false, refuse: null, odd: false, targets: { mining_rush: 3000, resource_hunter: 5000, hunter_gatherer: 3000, mining_sprint: 10000 } };
  const d = (device_code, device_type, replicant_code, x = {}) => ({ device_code, device_type, replicant_code, status: 'idle', location: B, stowed_in_device_code: null, operational_capacity: 100, features: [], in_control_range: true, ...x });
  w.dev = [d(SHIP, 'heaven_vessel', ME, { features: ['print', 'cruise', 'surge', 'cradle'] }), d(HUB, 'system_hub', TWO, { location: 'HOME-2-L5', status: 'relaying' }), d(FAST, 'racing_vessel', FIVE, { features: ['print', 'surge', 'cradle'], stow_capacity: 5 }), d('0A77', 'replicant_matrix', FIVE, { location: null, stowed_in_device_code: FAST }), d(FACTORY, 'autofactory', ME), d('5E550001', 'survey_drone', FIVE), ...[1, 2, 3, 4, 5].map(i => d('C04E000' + i, 'compute_core', i > 2 ? ME : FIVE))];
  const flying = c => c === FIVE ? w.flight : null, sys = n => ({ system_scanned: true, star: { designation: n, position: { x: n === 'HOME' ? 0 : 100, y: 0, z: 0 } }, planets: [], asteroid_belt: { belts: n === 'HOME' ? [{ designation: B, density: 'dense', resources: { structural: 'high' } }] : [] } });
  const get = async p => {
    w.reads.push(p); const inside = w.sim && !w.sim.over;
    if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicant_cooperation: 'shared', replicants: [{ replicant_code: ME, current_star: 'HOME' }, { replicant_code: TWO, current_star: 'HOME' }, { replicant_code: FIVE, current_star: inside ? 'VIRTUA' : star(w.at) }] };
    if (p === '/blueprints') return { blueprints: Object.keys(COSTS).map(t => ({ device_type: t, print_time: TIME[t], resources: COSTS[t] })) };
    if (p.startsWith('/inventory')) { const l = [{ location: B, items: { structural: 5000, conductive: 5000, silicates: 5000, carbon: 5000, rares: 500, volatiles: 500 } }, ...(inside ? Object.entries(w.sim.stock).map(([location, items]) => ({ location, items: { ...items } })) : [])], one = (p.match(/location=([\w-]+)/) || [])[1]; return { locations: one ? l.filter(x => x.location === one) : l }; }
    if (p === '/tutorials') return { tutorials: [] }; if (p === '/accounts/simulations') return { simulations: w.odd ? w.runs.map(x => ({ ...x, id: x.id + 9000, started_at: iso(w.sim.t0) })) : w.runs };
    if (p.startsWith('/leaderboards/')) return { entries: w.runs.filter(x => p.endsWith(x.scenario_code) && x.score_seconds).map(x => ({ rank: 1, replicant_code: FIVE, name: 'T-5', score_seconds: x.score_seconds })) };
    if (p.startsWith('/replicants/' + FIVE + '/scan/devices')) { assert.equal(w.at, PLACE); return { devices: [{ device_code: RI, device_type: 'replicant_interface', location: PLACE }] }; }
    if (p === '/devices/' + RI + '/simulate') return { scenarios: Object.entries(SCENARIOS).map(([c, [name, n]]) => ({ code: c, name, description: { mining_rush: 'Mine 3,000 total resources', resource_hunter: 'Accumulate 5,000 resources across all locations', hunter_gatherer: 'Gather 3,000 resources at a single location', mining_sprint: 'Mine 10,000 total resources', terraforming_training_1: 'Terraform a planet for Humans' }[c], objective_type: 'yield_quota', objective_target: w.targets[c], entry_cost: n ? { device_type: 'compute_core', quantity: n } : null, timeout_hours: 4 })) };
    if (p === '/devices/' + RI + '/simulate/active') return { simulations: inside ? [{ simulation_id: w.sim.id, scenario_code: w.sim.scenario, replicant_name: 'T-5', started_at: iso(w.sim.t0), is_mine: true, timeout_hours: 4 }] : [] };
    if (/^\/replicants\/\w+\/stars/.test(p)) return { stars: inside && p.includes(FIVE) ? Object.keys(w.sim.maps).map((n, i) => ({ designation: n, position: { x: i * 3, y: 0, z: 0 } })) : [] };
    const c = (p.match(/^\/devices\?.*replicant_code=(\w+)/) || [])[1]; if (c) return { devices: structuredClone(c === FIVE && inside ? w.sim.dev : w.dev.filter(x => x.replicant_code === c).map(x => x.device_code === FAST ? { ...x, location: w.flight ? null : w.at, travel: w.flight, stow_used: w.dev.filter(y => y.stowed_in_device_code === FAST).length } : x)) };
    if (p === '/species') return { species: [{ species_key: 'humans', name: 'Humans', environment: HUMANS }] };
    if (p.startsWith('/locations/VIRTU') && inside && w.sim.patch) return w.sim.locate(p);
    if (p.startsWith('/locations/VIRTU')) { assert.ok(inside, 'asks for a virtual place only while inside: ' + p); const s = p.split('/')[2]; return p.includes('BELT') ? w.sim.locate(p) : w.odd ? { system_scanned: w.sim.scans.includes(s), asteroid_belt: { belts: maps[s] ? [{ designation: s + '-BELT-1', ...maps[s] }] : [] } } : fail(404, 'Unknown'); }
    const o = p.match(/^\/locations\/([^/-]+)$/); if (o) return sys(o[1]); if (p.startsWith('/locations/')) return { resource_sites: [] };
    if (p === '/replicants/' + TWO) return { name: 'T-2', location: 'HOME-2-L5', hosted_device_code: HUB };
    if (p === '/replicants/' + FIVE) return inside ? { name: 'T-5', location: 'VIRTUA-3-L4', hosted_device_code: w.sim.ship.device_code, printing: null, print_queue: [] } : { name: 'T-5', location: w.flight ? null : w.at, travel: flying(FIVE), hosted_device_code: FAST, printing: w.print, print_queue: [] };
    return { name: 'T-1', location: B, hosted_device_code: SHIP, printing: null, print_queue: [] };
  };
  const post = async (p, b) => {
    const inside = w.sim && !w.sim.over; if (w.refuse) { const e = w.refuse(p, b); if (e) throw e; }
    if (p === '/devices/' + RI + '/simulate') {
      w.post.push('enter ' + b.scenario); const n = SCENARIOS[b.scenario][1], l = w.dev.filter(x => x.device_type === 'compute_core' && x.location === PLACE && !x.stowed_in_device_code); if (l.length < n) fail(400, 'Entry cost missing'); w.dev = w.dev.filter(x => !l.slice(0, n).includes(x));
      w.sim = b.scenario === 'terraforming_training_1' ? planet(w, { who: FIVE }) : cluster(w, b.scenario, { maps, target: w.targets[b.scenario], kind: { hunter_gatherer: 'pile', resource_hunter: 'stock' }[b.scenario] || 'mined' }); w.sim.id = 40 + w.runs.length; if (w.lose) { w.lose = false; throw new Error('timeout'); }
      return { simulation_id: w.sim.id, scenario_code: b.scenario, starting_star: 'VIRTUA', starting_location: 'VIRTUA-3-L4', devices: w.sim.dev.map(x => ({ device_code: x.device_code, device_type: x.device_type })), timeout_hours: 4 };
    }
    const r = p.match(/^\/replicants\/(\w+)\/(\w+)$/), c = (p.match(/^\/devices\/(\w+)$/) || [])[1];
    if (inside && r && r[1] === FIVE) { if (r[2] === 'scan') { const s = star(w.sim.ship.location); w.sim.scans.push(s); if (w.sim.patch) return w.sim.locate('/locations/' + s); if (w.odd) return { status: 'scanning' }; return { star: { designation: s }, planets: [], asteroid_belt: { belts: maps[s] ? [{ designation: s + '-BELT-1', ...maps[s] }] : [] } }; } if (r[2] === 'travel') return w.sim.fly(b.destination); if (r[2] === 'print') return w.sim.print(b); if (r[2] === 'mine') { if (w.sim.ship.printing) fail(409, 'Busy printing'); w.sim.ship.mining = { resource_type: b.resource_type, next: w.t + 22000 }; w.sim.ship.status = 'mining'; return {}; } }
    if (inside && c && c.startsWith('SIM')) return w.sim.command(c, b);
    if (inside && c) assert.notEqual((w.dev.find(x => x.device_code === c) || {}).replicant_code, FIVE, 'nothing of the plugged-in replicant can be steered');
    if (r && r[2] === 'travel') { assert.equal(r[1], FIVE); w.post.push('fly ' + b.destination); w.flight = { destination: b.destination, arrives_at: iso(w.t + 60000) }; return w.flight; }
    if (r && r[2] === 'print') { w.post.push('print ' + b.device_type + ' ' + r[1]); return {}; }
    const x = w.dev.find(x => x.device_code === c); w.post.push(b.command + ' ' + x.device_type + (b.command === 'change_owner' ? ' ' + b.target : ''));
    if (b.command === 'change_owner') x.replicant_code = b.target; if (b.command === 'stow') { assert.equal(b.target, FAST); assert.equal(x.replicant_code, FIVE); if (w.dev.filter(y => y.stowed_in_device_code === FAST).length >= 5) fail(409, 'No room'); x.stowed_in_device_code = FAST; x.location = null; } if (b.command === 'deploy') { x.stowed_in_device_code = null; x.location = w.at; } return {};
  };
  const del = async p => { if (/\/simulate\/\d+$/.test(p)) { w.post.push('give up'); w.runs.push({ id: w.sim.id, scenario_code: w.sim.scenario, abandoned_at: iso(w.t) }); w.sim.over = true; return {}; } assert.match(p, /\/mine$/); w.sim.ship.mining = null; w.sim.ship.status = 'idle'; return {}; };
  const sp = w.sp = new Store({ get, post, del, patch: async (p, b) => w.sim.patch(p.split('/')[2], b), stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'simulate-')), 'state.json'), () => w.t); sp.live = true; w.event = e => assert.equal(sp.applyEvent(e), false, 'nothing from in there counts outside');
  const planner = new Planner(sp); planner.p.auto = {}; planner.p.minimum = {}; Object.assign(planner.p, { on: true, place: B });
  const old = () => { for (const a of Object.values(sp.d.responses)) a.t = 0; }, tell = (t, ok) => { old(); return runCommand(t, { sp, planner, ok }); };
  const seconds = n => { for (let i = 0; i < n; i++) { w.t += 1000; if (w.flight && Date.parse(w.flight.arrives_at) <= w.t) { w.at = w.flight.destination; w.flight = null; } const v = w.sim; if (v && !v.over) { v.step(); if (v.ended || (w.t - v.t0 > 4 * 3600e3)) { v.over = true; w.runs.push(v.ended ? { id: v.id, scenario_code: v.scenario, completed_at: iso(w.t), score_seconds: Math.round((v.ended - v.t0) / 1000), resources_mined: v.mined, devices_printed: v.printed } : { id: v.id, scenario_code: v.scenario, timed_out_at: iso(w.t) }); } } } };
  const run = async (until, most = 4000) => { for (let i = 0; i < most && !until(); i++) { seconds(5); await planner.play(); if (i % 2) { old(); await planner.tick(); } } assert.ok(until(), 'got there in time: ' + JSON.stringify((planner.p.sim || {}).run && planner.p.sim.run.text) + ' ' + planner.p.log.slice(0, 5).map(x => x.text).join(' | ')); };
  return { w, sp, planner, tell, run, log: () => planner.p.log.map(x => x.text) };
}

test('knows what each scenario asks for, which belt is best, and what a site still holds', () => {
  assert.deepEqual(['Mine 3,000 total resources', 'Accumulate 5,000 resources across all locations', 'Gather 3,000 resources at a single location'].map(description => kindOf({ code: 'x', name: 'X', description })), ['mined', 'stock', 'pile']); assert.equal(kindOf({ code: 'hunter_gatherer' }), 'pile'); assert.equal(kindOf({ code: 'mining_sprint' }), 'mined');
  assert.ok(worth(DENSE) > worth({ ...DENSE, density: 'moderate' })); assert.ok(worth(THIN) < 0.05); const x = left(DENSE, [{ designation: 'S', resources_remaining_pct: { structural: 50, carbon: 10 } }], { S: { structural: 600 } }); assert.equal(x.structural, 300); assert.equal(x.carbon, 20.5); assert.equal(x.rares, 0);
});

test('loads what fits, hands its other devices over, flies there and plays one after the other', async () => {
  const { w, sp, planner, tell, run, log } = world(); let r = await tell('T-5: run the simulations'); assert.equal(r.question, 'Run them'); assert.match(r.text, /5 Compute Cores/); assert.equal(planner.p.sim, null);
  await tell('run the simulations', true); assert.equal(planner.p.sim.who, FIVE, 'the vessel of the plan stays free'); await run(() => w.flight);
  assert.equal(w.post.filter(x => x === 'stow compute_core').length, 4, 'the matrix takes one of the five places'); assert.ok(w.post.includes('change_owner survey_drone ' + TWO), 'what it leaves behind goes to the one in the System Hub'); assert.equal(w.post.at(-1), 'fly ' + PLACE);
  await run(() => planner.p.sim.run); const k = planner.p.sim.run; assert.equal(k.scenario, 'mining_rush'); assert.equal(k.target, 3000); assert.match((await tell('simulations')).text, /T-5 plays “Mining Rush”/); assert.match((await tell('scenarios')).text, /Mining Sprint \(mining_sprint\): 2 × Compute Core, 4 h, goal yield_quota 10000\nMine 10,000/); await run(() => planner.p.sim.run.log.length > 1); assert.match((await tell('simulation log')).text, /^Mining Rush, under way\n\d+ min \d+ s: \d+, .*\n/); w.reads.length = 0;
  await run(() => !planner.p.sim); assert.deepEqual(w.post.filter(x => /^enter/.test(x)), ['enter mining_rush', 'enter resource_hunter', 'enter hunter_gatherer', 'enter terraforming_training_1'], 'the last core pays for the training, a sprint would take two'); assert.ok(log().some(t => /finished “Terraforming Training” in .*unlocks the terraforming devices/.test(t)), log().join('\n'));
  assert.ok(w.runs.every(x => x.score_seconds > 0)); assert.ok(log().some(t => /finished “Mining Rush” in \d+ min \d+ s, place 1/.test(t)), log().join('\n')); assert.match(log().join('\n'), /Too few Compute Cores were left for Mining Sprint/);
  const s = Object.fromEntries(w.runs.map(x => [x.scenario_code, x.score_seconds])); assert.ok(s.mining_rush < 2100, 'a rush takes ' + s.mining_rush + ' s'); assert.ok(s.hunter_gatherer < 3000, 'a pile takes ' + s.hunter_gatherer + ' s'); assert.ok(s.resource_hunter < 4500, 'a hunt takes ' + s.resource_hunter + ' s');
  assert.equal(w.at, PLACE, 'it stays there'); assert.ok(w.runs[0].devices_printed >= 2);
});

test('nothing from inside reaches the memory of the real game', async () => {
  const { w, sp, planner, tell, run } = world(); await tell('T-5: run Mining Rush', true); await run(() => planner.p.sim.run && planner.p.sim.run.printed > 0);
  const s = await planner.state(), five = s.all.find(e => e.code === FIVE); assert.equal(five.rep.location, PLACE); assert.deepEqual(five.devices.map(d => d.device_code).filter(c => c.startsWith('SIM')), []); assert.ok(five.devices.some(d => d.device_code === FAST));
  assert.deepEqual(Object.keys(s.L.inv), [B], 'virtual stock is not counted'); assert.ok(!Object.keys(sp.d.responses).some(p => /VIRTU/.test(p))); assert.ok(!sp.d.events.some(e => /VIRTU/.test(e.star || ''))); const b = await planner.snapshot(); assert.ok(b.sim.running); assert.ok(!JSON.stringify(b.devices).includes('SIM0')); assert.equal((await sp.get('/replicants/' + FIVE)).location, PLACE);
  const stamps = JSON.stringify(sp.d.stamp); assert.equal(sp.applyEvent({ id: 'z1', event: 'print.completed', category: 'print', device_code: 'SIM00001', replicant_code: FIVE, star: 'VIRTUA', payload: {} }), false); assert.equal(JSON.stringify(sp.d.stamp), stamps, 'its events make nothing out here out of date');
  await run(() => !planner.p.sim); assert.equal((await planner.state()).all.find(e => e.code === FIVE).rep.location, PLACE);
});

test('ten thousand take several belts, and few requests', async () => {
  const { w, planner, tell, run } = world(); await tell('T-5: run Mining Sprint', true); await run(() => planner.p.sim.run); w.reads.length = 0; const from = w.t; await run(() => !planner.p.sim, 9000); assert.ok(w.runs[0].score_seconds > 0 && w.runs[0].score_seconds < 9000, 'takes ' + w.runs[0].score_seconds + ' s'); assert.ok(w.runs[0].devices_printed >= 5);
  const own = w.reads.filter(p => /VIRTU/.test(p) || (p.startsWith('/devices?') && p.includes(FIVE))).length, minutes = (w.t - from) / 60000; assert.ok(own / minutes < 26, Math.round(own / minutes) + ' reads a minute');
});

test('looks at another star when the first belt is poor or missing', async () => {
  for (const maps of [{ VIRTUA: THIN, VIRTUB: null, VIRTUC: DENSE }, { VIRTUA: null, VIRTUB: null, VIRTUC: THIN, VIRTUD: null }]) { const { w, planner, tell, run } = world(maps); await tell('T-5: run Mining Rush', true); await run(() => planner.p.sim.run && planner.p.sim.run.camp && w.sim.ship.location === planner.p.sim.run.camp); assert.equal(planner.p.sim.run.camp, 'VIRTUC-BELT-1'); await run(() => !planner.p.sim, 9000); assert.ok(w.runs[0].score_seconds > 0); }
});

test('a lost reply does not pay twice, and an attempt without a score stops the rest', async () => {
  const { w, planner, tell, run } = world(); w.lose = true; await tell('T-5: run the simulations', true); await run(() => planner.p.sim.run); assert.deepEqual(w.post.filter(x => /^enter/.test(x)), ['enter mining_rush']);
  w.runs.push({ id: w.sim.id, scenario_code: 'mining_rush', abandoned_at: iso(w.t) }); w.sim.over = true; await run(() => planner.p.sim.held); assert.match(planner.p.sim.held, /was given up/); w.post.length = 0; await run(() => true); for (let i = 0; i < 10; i++) { w.t += 10000; await planner.tick(); } assert.deepEqual(w.post, [], 'it waits for the user');
  await tell('go on with the simulations'); await run(() => planner.p.sim.run); assert.equal(planner.p.sim.run.scenario, 'resource_hunter'); const r = await tell('cancel simulations'); assert.equal(r.question, 'Give it up'); await tell('cancel simulations', true); assert.equal(w.post.at(-1), 'give up'); assert.equal(planner.p.sim, null);
});

test('prints missing Compute Cores first, and its vessel prints nothing else meanwhile', async () => {
  const { w, planner, tell, run } = world(); w.dev = w.dev.filter(x => x.device_type !== 'compute_core'); planner.p.prints = ['propulsor', 'propulsor', 'propulsor']; await tell('T-5: run Mining Sprint', true); for (let i = 0; i < 4; i++) { w.t += 10000; for (const a of Object.values(planner.sp.d.responses)) a.t = 0; await planner.tick(); }
  assert.equal(w.post.filter(x => x === 'enqueue_print autofactory').length + w.post.filter(x => /print compute_core/.test(x)).length > 0, true); assert.ok(!w.post.some(x => x === 'print propulsor ' + FIVE)); assert.match((await tell('simulations')).text, /waits until 2 Compute Cores are printed/);
  w.print = { device_type: 'compute_core', started_at: iso(w.t), completes_at: iso(w.t + 60000) }; assert.equal((await tell('cancel simulations')).text.includes('called off'), true); assert.equal(planner.p.sim, null);
});

test('a scan that answers without belts and a history with other numbers do no harm', async () => {
  const { w, planner, tell, run, log } = world(); w.odd = true; await tell('T-5: run Mining Rush', true); await run(() => planner.p.sim && planner.p.sim.run); await run(() => !planner.p.sim); assert.ok(log().some(t => /finished “Mining Rush”/.test(t))); assert.deepEqual(w.sim.scans, ['VIRTUA']);
});

test('settles at the belt it has when no other star can be reached, and digs up what is worth it', async () => {
  const POOR = { density: 'moderate', resources: { structural: 'scarce', silicates: 'moderate', conductive: 'low', carbon: 'high', rares: 'scarce', volatiles: 'moderate' } }, { w, planner, tell, run } = world({ VIRTUA: POOR, VIRTUB: DENSE, VIRTUC: DENSE }); w.shut = true;
  await tell('T-5: run Mining Rush', true); await run(() => planner.p.sim.run && planner.p.sim.run.camp === 'VIRTUA-BELT-1'); assert.ok(w.t - w.sim.t0 < 120000, 'loses no time over it'); await run(() => !planner.p.sim, 9000); assert.ok(w.runs[0].score_seconds > 0, 'finishes');
});

test('an order it is out for already gets finished first', async () => {
  const { w, planner, tell } = world(); for (const x of w.dev) if (x.device_type === 'compute_core') { x.replicant_code = FIVE; x.stowed_in_device_code = FAST; x.location = null; }
  w.at = 'FAR-3'; planner.p.departures = { [FIVE]: B }; await tell('T-5: run the simulations', true); assert.match((await tell('simulations')).text, /comes after the other order of T-5/); assert.ok(!w.post.some(x => x === 'fly ' + PLACE));
  planner.p.departures = {}; assert.match((await tell('simulations')).text, /flies to MIRFAKA-OBJ-1/);
});

test('another scenario joins an order that is under way, and offers without the full text are read again', async () => {
  const { w, planner, tell, run } = world(); await tell('T-5: run Mining Rush', true); let r = await tell('T-5: run Terraforming Training'); assert.equal(r.question, 'Add it'); assert.deepEqual(planner.p.sim.list, ['mining_rush']); r = await tell('T-5: run Terraforming Training', true); assert.match(r.text, /T-5 plays Terraforming Training after the others. That costs nothing/); assert.deepEqual(planner.p.sim.list, ['mining_rush', 'terraforming_training_1']); assert.match((await tell('T-5: run Terraforming Training', true)).text, /ordered already/);
  await run(() => planner.p.sim.run); for (const o of planner.p.sim.offers) delete o.long; await run(() => planner.p.sim.run && planner.p.sim.run.kind === 'terraform'); assert.ok(planner.p.sim.offers.every(o => o.long !== undefined)); await run(() => planner.p.sim.run.log.length > 2); assert.match((await tell('simulation log')).text, /^Terraforming Training, under way\n\d+ min \d+ s: VIRTUA-3, tick \d+: /); assert.match((await tell('simulations')).text, /tick \d+/); await run(() => !planner.p.sim); assert.ok(w.runs.every(x => x.score_seconds > 0));
});

test('the training alone needs no Compute Core', async () => {
  const { w, planner, tell, run } = world(); w.dev = w.dev.filter(x => x.device_type !== 'compute_core'); assert.match((await tell('T-5: run Terraforming Training')).text, /That costs nothing/); await tell('T-5: run Terraforming Training', true); await run(() => !planner.p.sim); assert.deepEqual(w.post.filter(x => /^enter|compute_core/.test(x)), ['enter terraforming_training_1']); assert.ok(w.runs[0].score_seconds > 0);
});

test('a refused command rests for a while instead of being sent every few seconds', () => {
  const k = { who: FIVE, ship: 'S', kind: 'mined', target: 3000, stars: [], maps: { VIRTUA: { belts: [{ at: 'VIRTUA-BELT-1', ...DENSE }] } }, used: [], camp: 'VIRTUA-BELT-1', stock: {}, totals: {}, spent: 0, turned: {}, dry: {}, no: Object.fromEntries(M.RES.map(r => ['/devices/M start_mining ' + r, { n: 3, until: 2000 }])) };
  const v = t => ({ now: t, devices: [{ device_code: 'S', device_type: 'heaven_vessel', location: 'VIRTUA-BELT-1', status: 'idle' }, { device_code: 'M', device_type: 'mining_drone', location: 'VIRTUA-BELT-1', status: 'idle' }], sites: [{ designation: 'VIRTUA-BELT-1-SITE-0', resources_remaining_pct: Object.fromEntries(M.RES.map(r => [r, 100])) }], costs: COSTS, times: TIME });
  assert.ok(!nextMoves(k, v(1000)).acts.some(a => a.path === '/devices/M')); assert.ok(nextMoves(k, v(3000)).acts.some(a => a.path === '/devices/M'));
});
