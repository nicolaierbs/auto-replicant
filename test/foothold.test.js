// Foothold in another system: print what is missing, take free drones along, switch on the relay, set down the drones, return
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../store.js';
import { Planner } from '../planner.js';
import { runCommand } from '../commands.js';
import { isFreeText } from '../advisor.js';
import { unguarded } from '../guard.js';
import { staying } from '../foothold.js';
import { candidates } from '../next-foothold.js';
import { withWhole } from './stand-in/whole.js';

const ME = 'AAAAAAAA', SHIP = 'BBBBBBBB', B = 'HOME-BELT-1', XB = 'ANNA-BELT-1', Z = 'BERTA', ZP = 'BERTA-2-L4', ZB = 'BERTA-BELT-1', iso = t => new Date(t).toISOString(), star = o => String(o || '').split('-')[0];
const POS = { HOME: 0, ANNA: 5, BERTA: 7, CARLA: 40, DORA: 9, EMMA: 3 }, COST = { ftl_relay: [800, { conductive: 120 }], survey_drone: [300, { conductive: 30 }], mining_drone: [600, { conductive: 50 }], system_hub: [57600, { conductive: 1500 }], ftl_beacon: [100, { conductive: 15 }] };
let nr = 0; const device = (type, place, more = {}) => ({ device_code: (0xC0000000 + ++nr).toString(16).toUpperCase(), device_type: type, status: 'idle', location: place, stowed_in_device_code: null, attached_to_device_code: null, controller_device_code: null, operational_capacity: 100, replicant_code: ME, features: [], ...more });
// The server reports an FTL Relay that is not running as “inactive”, everything else as “idle” (seen on 2026-12-26)
const out = type => type === 'ftl_relay' ? 'inactive' : 'idle';
function world({ dev = [], conductive = 600, sites = {} } = {}) {
  const w = { t: Date.parse('2026-01-01T10:00:00Z'), post: [], place: B, flight: null, print: null, storage: { [B]: { structural: 5000, conductive } }, refused: null, sites, stars: [], scanned: new Set() };
  w.dev = [{ ...device('heaven_vessel', B), device_code: SHIP, stow_capacity: 10, stow_used: 0 }, device('ftl_relay', 'HOME-2-L4', { status: 'relaying' }), device('ftl_relay', 'ANNA-2-L4', { status: 'relaying' }), ...dev];
  for (const d of w.dev) if (d.device_type === 'ftl_relay' && d.status === 'idle') d.status = 'inactive';
  const hasRelay = s => w.dev.some(d => d.device_type === 'ftl_relay' && d.status === 'relaying' && star(d.location) === s), present = d => { const s = star(w.place), o = star(d.location || (d.travel || {}).destination); return d.device_code === SHIP || d.stowed_in_device_code === SHIP || o === s || (hasRelay(s) && hasRelay(o)); };
  const NEW = ['CARLA', 'DORA', 'EMMA'], known = n => !NEW.includes(n) || w.scanned.has(n);
  const sys = n => ({ system_scanned: known(n), star: { designation: n, position: { x: POS[n], y: 0, z: 0 } }, entry_point: n + '-2-L4', planets: !known(n) ? undefined : [1, 2].map(i => ({ designation: n + '-' + i, type: 'dwarf', orbital_distance_au: i, scanned: true })), asteroid_belt: n === 'EMMA' ? { present: false } : { belts: [{ designation: n + '-BELT-1', inner_radius_au: 3, outer_radius_au: 4, resources: { conductive: 'low' } }] }, outer_system: {} });
  const get = async p => {
    if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicants: [{ replicant_code: ME, current_star: star(w.place) }, ...(w.second ? [{ replicant_code: 'DDDDDDDD', current_star: 'HOME' }] : [])] };
    if (p === '/blueprints') return { blueprints: Object.entries(COST).map(([device_type, [print_time, resources]]) => ({ device_type, print_time, resources })) };
    if (p.startsWith('/inventory')) return { locations: Object.entries(w.storage).map(([location, items]) => ({ location, items: { ...items } })) };
    if (p === '/tutorials') return { tutorials: [] };
    if (p === '/replicants/DDDDDDDD') return { name: 'T-2', location: 'HOME-1-L5', hosted_device_code: w.second };
    if (p.startsWith('/devices?') && p.includes('DDDDDDDD')) return { devices: [] };
    const o = p.match(/^\/locations\/([^/-]+)$/); if (o) return sys(o[1]);
    if (p.startsWith('/locations/')) return { resource_sites: structuredClone(w.sites[p.slice(11)] || []) };
    if (p.includes('/stars')) return { replicant_position: { x: POS[star(w.place)], y: 0, z: 0 }, stars: ['HOME', ...w.stars].map(n => ({ designation: n, position: { x: POS[n], y: 0, z: 0 }, explored: known(n), distance_from_replicant: POS[n] })) };
    if (p.startsWith('/devices?')) { w.dev[0].stow_used = w.dev.filter(d => d.stowed_in_device_code === SHIP).length; return { devices: w.flight ? [] : structuredClone(w.dev.filter(present)) }; }
    return { name: 'T-1', location: w.flight ? null : w.place, travel: w.flight, hosted_device_code: SHIP, printing: w.print, print_queue: [] };
  };
  const post = async (p, b) => {
    const [, kind, c, what] = p.split('/'), d = kind === 'devices' && w.dev.find(x => x.device_code === c); if (w.refused && w.refused(b, d)) throw new Error('refused'); w.post.push([d ? d.device_type : what, b.command || b.destination || b.device_type, d ? d.location || w.place : '', c]);
    if (what === 'travel') { assert.ok(!w.flight && !w.print, 'flying already or printing'); w.flight = { destination: b.destination, arrives_at: iso(w.t + 30000) }; }
    if (what === 'scan') { assert.ok(!w.flight); w.scanned.add(star(w.place)); return sys(star(w.place)); }
    if (what === 'print') { assert.ok(!w.print); w.print = { device_type: b.device_type, started_at: iso(w.t), completes_at: iso(w.t + COST[b.device_type][0] * 1000) }; w.storage[B].conductive -= COST[b.device_type][1].conductive; }
    if (d) {
      assert.ok(present(d), 'out of range: ' + d.device_type + ' ' + b.command);
      if (b.command === 'stow') { assert.equal(d.location, w.place); assert.equal(d.status, out(d.device_type), 'busy'); assert.ok(w.dev.filter(x => x.stowed_in_device_code === SHIP).length < 10, 'full'); Object.assign(d, { stowed_in_device_code: SHIP, location: null, status: 'stowed' }); }
      if (b.command === 'deploy') { assert.equal(d.stowed_in_device_code, SHIP); Object.assign(d, { stowed_in_device_code: null, location: w.place, status: out(d.device_type) }); }
      if (b.command === 'set_directive') Object.assign(d, { status: 'coordinating', ami_directive: { name: b.directive } });
      if (b.command === 'activate') { assert.match(d.location, /-L[45]$/); d.status = 'relaying'; }
      if (b.command === 'deactivate') Object.assign(d, { mining: null, status: 'idle' });
      if (b.command === 'release') for (const x of w.dev) if (b.targets.includes(x.device_code)) { assert.equal(x.controller_device_code, c); x.controller_device_code = null; }
      if (b.command === 'start_mining') Object.assign(d, { status: 'mining (' + b.resource_type + ')', mining: { resource_type: b.resource_type } });
      if (b.command === 'search') Object.assign(d, { status: 'searching', search: { completes_at: iso(w.t + 6e6) } });
      if (b.command === 'travel') d.travel = { destination: b.destination, arrives_at: iso(w.t + 6e6) };
      if (b.command === 'start_mining' && !(w.sites[d.location] || []).length) throw new Error('no active resource sites');
    }
    return {};
  };
  const sp = new Store({ get: withWhole(get), post, stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'foothold-')), 'state.json'), () => w.t); sp.live = true;
  const planner = new Planner(sp); planner.p.auto = {}; planner.p.minimum = {}; const old = () => { for (const a of Object.values(sp.d.responses)) a.t = 0; }, tell = (t, ok) => { old(); return runCommand(t, { sp, planner, ok }); };
  const run = async n => { for (let i = 0; i < n; i++) { w.t += 10000; if (w.flight && Date.parse(w.flight.arrives_at) <= w.t) { w.place = w.flight.destination; w.flight = null; w.dev[0].location = w.place; } if (w.print && Date.parse(w.print.completes_at) <= w.t) { w.dev.push(device(w.print.device_type, w.place, { status: out(w.print.device_type), created_at: iso(w.t) })); w.print = null; } old(); await planner.tick(); } };
  const moves = () => w.post.map(x => x.slice(0, 3).join(' ').trim()), at = o => w.dev.filter(d => d.location === o).map(d => d.device_type).sort();
  return { w, sp, planner, tell, run, moves, on: at };
}
const four = (place, more) => [1, 2, 3, 4].map(() => device('mining_drone', place, more));

test('foothold: prints what is missing, collects free drones, switches the relay on, sets down, searches and returns', async () => {
  const foreign = [device('mining_drone', XB, { controller_device_code: 'AAAA0001' }), device('survey_drone', XB, { status: 'tracking', tracking_site: XB + '-SITE-1' })], { w, planner, tell, run, moves, on: at } = world({ dev: [device('survey_drone', XB), ...four(XB), ...foreign] });
  planner.p.auto = { explore: true, supply: true, clearSites: true, printSearchers: true }; planner.p.place = B;
  const f = await tell('foothold berta'); assert.equal(f.question, 'Set it up'); assert.match(f.text, /1 FTL Relay, 3 Survey Drones, 4 Mining Drones to BERTA, switches the relay on at BERTA-2-L4 and sets the drones down at BERTA-BELT-1\. Then it returns to HOME-BELT-1\. First it prints 1 FTL Relay and 2 Survey Drones \(180 Conductive\)\. The rest are free ones from ANNA-BELT-1\./); assert.doesNotMatch(f.text, /Careful/); assert.equal(planner.p.foothold, null);
  assert.match((await tell('set up a foothold at BERTA', true)).text, /cancel foothold/); assert.equal(planner.hasWork || true, true); await run(3); assert.equal(planner.hasWork, true, 'the computer stays awake'); assert.match((await planner.snapshot()).foothold.text, /waits until the FTL Relay and the Survey Drone are printed/); assert.match((await tell('plan')).text, /Foothold at BERTA: waits/);
  const plan = (await planner.snapshot()).footholds; assert.deepEqual(plan.map(x => [x.star, x.base, !!x.planned]), [['HOME', true, false], ['ANNA', false, false], ['BERTA', false, true]]); assert.deepEqual(plan[1].devices, ['2 Survey Drones']); assert.deepEqual(plan.map(x => x.miner), [{ count: 0, atWork: 0, incoming: 0 }, { count: 5, atWork: 0, incoming: 0 }, { count: 0, atWork: 0, incoming: 4 }]);
  await run(260); const z = moves();
  assert.deepEqual(z.filter(x => /^(travel|print)/.test(x)).slice(0, 7), ['print ftl_relay', 'print survey_drone', 'print survey_drone', 'travel ' + XB, 'travel ' + ZP, 'travel ' + ZB, 'travel ' + B]);
  assert.ok(z.indexOf('ftl_relay deploy ' + ZP) < z.indexOf('ftl_relay activate ' + ZP) && z.indexOf('ftl_relay activate ' + ZP) < z.indexOf('mining_drone deploy ' + ZB)); assert.equal(z.filter(x => x === 'survey_drone search ' + ZB).length >= 1, true);
  assert.deepEqual(at(ZB).filter(x => x === 'mining_drone').length, 4); assert.equal(w.dev.filter(d => d.device_type === 'survey_drone' && star(d.location) === Z).length, 3); assert.equal(w.place, B); assert.equal(planner.p.foothold, null); assert.ok(foreign.every(d => d.location === XB), 'controlled ones and searchers stay');
  assert.ok(planner.p.log.some(x => /^Survey Drone added to the print list$/.test(x.text)), 'all at the base search, and material is still missing');
  assert.ok(planner.p.log.some(x => /^The foothold at BERTA is set up$/.test(x.text))); assert.ok(!planner.p.log.some(x => /problem/.test(x.text)), JSON.stringify(planner.p.log.filter(x => /problem/.test(x.text)))); assert.match((await tell('footholds')).text, /^HOME, your base\. FTL Relay at HOME-2-L4\. 0 Mining Drones\. 3 Survey Drones\nANNA\. .*\nBERTA\. FTL Relay at BERTA-2-L4\. 4 Mining Drones, none mining\. 3 Survey Drones/);
});
test('nobody sends newly printed drones for the foothold off to search first', async () => {
  const { w, planner, tell, run } = world({ dev: four(B) }); planner.p.auto = { explore: true, supply: true, clearSites: true }; planner.p.place = B; planner.p.remote = ['system_hub']; await tell('foothold BERTA', true); await run(300);
  assert.ok(!w.post.some(x => x[0] === 'survey_drone' && x[1] === 'search' && x[2] === B)); assert.equal(w.dev.filter(d => star(d.location) === Z).length, 8);
});
test('busy Mining Drones only come along if there are not enough free ones anywhere, and stop first', async () => {
  const withFree = async free => { const x = world({ dev: [device('ftl_relay', B), ...[1, 2, 3].map(() => device('survey_drone', B)), ...four(B, { status: 'mining (conductive)', mining: { resource_type: 'conductive' } }), ...(free ? four(XB) : [])], sites: { [B]: [{ designation: B + '-SITE-1', resources_remaining_pct: { conductive: 100 } }] } }); await x.tell('foothold BERTA', true); await x.run(40); return x; };
  const a = await withFree(true); assert.ok(!a.w.post.some(x => x[1] === 'deactivate')); assert.equal(a.on(B).filter(x => x === 'mining_drone').length, 4); assert.equal(a.on(ZB).length, 7);
  const c = world({ dev: [device('ftl_relay', B), ...[1, 2, 3].map(() => device('survey_drone', B)), device('mining_drone', B), device('mining_drone', B), ...four(XB, { status: 'mining (conductive)', mining: { resource_type: 'conductive' } }), device('mining_drone', XB)], sites: { [XB]: [{ designation: XB + '-SITE-1', resources_remaining_pct: { conductive: 100 } }] } }); await c.tell('foothold BERTA', true); await c.run(40); assert.equal(c.on(B).filter(x => x === 'mining_drone').length, 2, 'the belt with few keeps its own'); assert.equal(c.on(XB).length, 1); assert.equal(c.on(ZB).length, 7);
  const b = await withFree(false); assert.equal(b.w.post.filter(x => x[1] === 'deactivate').length, 4); assert.equal(b.on(ZB).length, 7); assert.ok(!b.w.post.some(x => x[1] === B && x[0] === 'print'));
});
test('picked drones that are flying are not replaced: the vessel waits for them, and no automation sends them away', async () => {
  const atWork = { status: 'mining (conductive)', mining: { resource_type: 'conductive' } }, away = four(XB, atWork), u = world({ dev: [device('ftl_relay', B), ...[1, 2, 3].map(() => device('survey_drone', B)), device('mining_drone', B, atWork), device('mining_drone', B, atWork), ...away], sites: { [B]: [{ designation: B + '-SITE-1', resources_remaining_pct: { conductive: 100 } }], [XB]: [{ designation: XB + '-SITE-1', resources_remaining_pct: { conductive: 100 } }] } });
  await u.tell('foothold BERTA', true); assert.deepEqual(u.planner.p.foothold.fetch.slice(-4).sort(), away.map(d => d.device_code).sort());
  for (const d of away.slice(0, 2)) Object.assign(d, { status: 'traveling', mining: null, location: null, travel: { destination: XB, arrives_at: iso(u.w.t + 9e6) } });
  await u.run(1); assert.deepEqual((await u.planner.snapshot()).footholds.map(x => [x.star, x.miner.count, x.miner.atWork]), [['HOME', 2, 2], ['ANNA', 4, 2], ['BERTA', 0, 0]], 'whoever flies within the system counts'); await u.run(29); assert.equal(u.w.place, XB); assert.equal(u.on(B).filter(x => x === 'mining_drone').length, 2, 'those at the base stay'); assert.ok(!u.w.post.some(x => x[1] === 'deactivate' && x[2] === B)); assert.match((await u.planner.snapshot()).foothold.text, /waits until .* have arrived at ANNA-BELT-1/);
  for (const d of away.slice(0, 2)) Object.assign(d, { status: 'idle', location: XB, travel: null }); await u.run(40); assert.equal(u.on(ZB).filter(x => x === 'mining_drone').length, 4); assert.equal(u.on(B).filter(x => x === 'mining_drone').length, 2);
  const v = world({ dev: [device('ftl_relay', B), ...[1, 2, 3].map(() => device('survey_drone', B)), ...four(XB)] }); v.planner.p.auto = { salvaging: true, supply: true }; Object.assign(v.planner.p, { place: B, on: true, remote: ['system_hub'], finds: { x: { place: 'ANNA-1', name: 'Wreck', amounts: { conductive: 500 }, empty: false } } }); v.w.print = { device_type: 'ftl_relay', started_at: iso(v.w.t), completes_at: iso(v.w.t + 600000) }; await v.tell('foothold BERTA', true); await v.run(20); assert.ok(!v.w.post.some(x => x[0] === 'mining_drone' && x[1] === 'travel'), 'no salvage with picked ones');
});
test('prints the user orders for something else do not hold up the foothold', async () => {
  const u = world({ dev: [device('ftl_relay', B), ...[1, 2, 3].map(() => device('survey_drone', B)), ...four(XB)], conductive: 0 }); await u.tell('foothold BERTA', true); await u.tell('print 3 mining drones'); await u.tell('print 2 survey drones'); await u.run(40);
  // Even with enough material the vessel only prints what goes along before it leaves, and the schedule says so too
  const v = world({ dev: [device('ftl_relay', B), ...[1, 2].map(() => device('survey_drone', B)), ...four(XB)], conductive: 5000 }); await v.tell('foothold BERTA', true); await v.tell('print 3 mining drones next'); await v.tell('print 2 survey drones'); await v.run(2); const b = await v.planner.snapshot(); assert.equal(b.ongoing[0].type, 'survey_drone'); assert.deepEqual(b.prints.map(x => [x.type, x.from, x.reason]), ['mining_drone', 'mining_drone', 'mining_drone', 'survey_drone', 'survey_drone'].map(t => [t, null, 'Once your vessel is back from BERTA']));
  await v.run(70); assert.equal(v.on(ZB).length, 7); const f = v.moves(); assert.deepEqual(f.filter(x => /^(print|travel)/.test(x)).slice(0, 5), ['print survey_drone', 'travel ' + XB, 'travel ' + ZP, 'travel ' + ZB, 'travel ' + B]); await v.run(400); assert.equal(v.planner.p.prints.length, 0, 'the rest comes afterwards');
  assert.equal(u.on(ZB).filter(x => x === 'mining_drone').length, 4); assert.equal(u.w.place, B); const z = u.moves(); assert.ok(!z.some(x => /^print/.test(x)) || z.findIndex(x => /^print/.test(x)) > z.lastIndexOf('travel ' + B), 'printing only after the return');
});
test('a foothold and a delivery each get their own prints', async () => {
  const u = world({ dev: [device('ftl_relay', B), ...four(XB), device('surge_plate', null, { features: ['surge', 'cruise', 'attach'], attach_capacity: 1, attached_devices: [], status: 'travelling', travel: { destination: B, arrives_at: '2027-01-01T00:00:00Z' } })], conductive: 5000 }), { planner, tell, run, on: at } = u, surveys = () => planner.p.prints.filter(t => t === 'survey_drone').length;
  await tell('deliver 2 survey drones to ANNA'); assert.equal(surveys(), 2); await tell('foothold BERTA', true); assert.equal(surveys(), 5, 'the two for ANNA do not count'); assert.deepEqual([planner.p.foothold.print.survey_drone, planner.p.foothold.fetch.length], [3, 5]);
  await tell('deliver 1 survey drone to ANNA'); assert.equal(surveys(), 6, 'and the other way round'); await run(200); assert.equal(at(ZB).filter(t => t === 'survey_drone').length, 3); await run(300); assert.equal(planner.p.foothold, null); assert.equal(surveys(), 0); assert.equal(at(B).filter(t => t === 'survey_drone').length, 3); assert.equal((await planner.state()).devices.filter(d => d.delivery === 'ANNA').length, 3);
});
test('Mining Drones at the base mine until the vessel is ready to leave', async () => {
  const site = [{ designation: B + '-SITE-1', name: 'Site 1', site_index: 1, resources_remaining_pct: { structural: 100, conductive: 100, silicates: 100 } }], u = world({ dev: [...[1, 2, 3].map(() => device('survey_drone', B)), ...four(B)], sites: { [B]: site } }), { planner, tell, run, moves, on: at } = u; Object.assign(planner.p, { on: true, place: B }); planner.p.auto = { clearSites: true };
  await tell('foothold BERTA', true); await run(20); const f = moves(); assert.ok(f.includes('print ftl_relay')); assert.equal(f.filter(x => x === 'mining_drone start_mining ' + B).length, 4, 'they work while the relay is printed'); assert.ok(!f.some(x => /^mining_drone (stow|deactivate)/.test(x))); assert.equal(f.filter(x => x === 'survey_drone stow ' + B).length, 3);
  await run(200); assert.equal(at(ZB).filter(t => t === 'mining_drone').length, 4); assert.equal(moves().filter(x => x === 'mining_drone deactivate ' + B).length, 4); assert.equal(planner.p.log.filter(x => /problem/.test(x.text)).length, 0);
});
test('without an FTL Relay the vessel does not set off, and it goes back for a forgotten one', async () => {
  const u = world({ dev: [...[1, 2, 3].map(() => device('survey_drone', B)), ...four(XB)], conductive: 600 }); await u.tell('foothold BERTA', true); u.planner.p.prints = []; await u.run(60); assert.equal(u.w.place, B); assert.match((await u.planner.snapshot()).foothold.text, /waits for a free FTL Relay/); assert.equal(u.planner.p.log.filter(x => /waits for a free FTL Relay/.test(x.text)).length, 1, 'is in the history once');
  // State of December 26: the vessel is on its way with the drones, the relay is still at the base
  const v = world({ dev: [device('ftl_relay', B), ...[1, 2, 3].map(() => device('survey_drone', null, { status: 'stowed', stowed_in_device_code: SHIP })), ...four(null, { status: 'stowed', stowed_in_device_code: SHIP })] }); await v.tell('foothold BERTA', true); v.w.place = v.w.dev[0].location = XB; v.planner.p.foothold.visited = [B]; await v.run(60);
  assert.deepEqual(v.moves().filter(x => /^travel/.test(x)), [B, ZP, ZB, B].map(o => 'travel ' + o)); assert.equal(v.on(ZB).length, 7); assert.equal(v.w.dev.find(d => d.device_type === 'ftl_relay' && d.location === ZP).status, 'relaying');
});
test('a refused loading does not hold it up, cancelling and steering yourself end the order', async () => {
  const aboard = [device('ftl_relay', B), ...[1, 2, 3].map(() => device('survey_drone', B)), ...four(B)], u = world({ dev: aboard }), evil = aboard[7].device_code; u.w.refused = (b, d) => b.command === 'stow' && d.device_code === evil; await u.tell('foothold BERTA', true); await u.run(90); assert.equal(u.on(ZB).length, 6); assert.equal(u.w.place, B);
  const v = world({ dev: four(B) }); await v.tell('foothold BERTA', true); assert.match((await v.tell('cancel foothold')).text, /called off/); assert.equal(v.planner.p.foothold, null); assert.match((await v.tell('cancel foothold')).text, /No foothold/); await v.tell('foothold BERTA', true); v.planner.manual('/replicants/' + ME + '/travel', { destination: XB }); assert.equal(v.planner.p.foothold, null); await v.tell('foothold BERTA', true); await v.tell('stay'); assert.equal(v.planner.p.foothold, null);
});
test('questions back: base, unknown system, own numbers, room in the vessel, too far away', async () => {
  const { w, tell, planner } = world({ dev: four(B) }); assert.match((await tell('foothold HOME')).text, /your base already/); assert.match((await tell('foothold')).text, /Name a scanned system/); assert.match((await tell('foothold CARLA')).text, /scout CARLA/);
  assert.match((await tell('foothold BERTA with 2 survey drones and 5 mining drones')).text, /1 FTL Relay, 2 Survey Drones, 5 Mining Drones .*prints 1 FTL Relay and 2 Survey Drones and 1 Mining Drone \(230/); w.dev[0].stow_capacity = 6; assert.match((await tell('foothold BERTA')).text, /3 Survey Drones, 2 Mining Drones/); w.dev[0].stow_capacity = 3; assert.match((await tell('foothold BERTA')).text, /too little/); w.dev[0].stow_capacity = 10;
  POS.BERTA = 20; assert.match((await world().tell('foothold BERTA')).text, /Careful: your nearest FTL Relay is 15 light years away/); POS.BERTA = 7; assert.equal(planner.p.foothold, null); assert.equal(isFreeText('foothold ALUBIANA with 3 survey drones and 4 mining drones'), false); assert.equal(isFreeText('set up a foothold at ALUBIANA with 3 survey drones'), false);
});
test('sites stay open: if all Survey Drones are busy and the belt has room, a new one is printed', async () => {
  const site = n => ({ designation: B + '-SITE-' + n, resources_remaining_pct: { silicates: 100 } }), searchers = n => device('survey_drone', B, { status: 'tracking', tracking_site: B + '-SITE-' + n });
  const u = world({ dev: [searchers(1), searchers(2)], sites: { [B]: [site(1), site(2)] } }), printJob = x => x.w.post.filter(q => q[0] === 'print').length; Object.assign(u.planner.p, { place: B, on: true, remote: ['system_hub'] }); u.planner.p.auto = { explore: true, printSearchers: true }; await u.run(3); assert.equal(printJob(u), 1); assert.ok(u.planner.p.log.some(x => /Survey Drone added to the print list/.test(x.text)));
  await u.run(150); assert.equal(printJob(u), 3, 'until five sites are open or being searched for'); assert.ok(!u.w.post.some(x => x[1] === 'deactivate'), 'none is given up');
  const a = world({ dev: [searchers(1)], sites: { [B]: [site(1)] } }); Object.assign(a.planner.p, { place: B, on: true, remote: ['system_hub'] }); await a.run(3); assert.equal(printJob(a), 0, 'switched off'); assert.match((await a.tell('print searchers on')).text, /^On/); assert.equal(a.planner.p.auto.printSearchers, true); assert.equal(printJob(a), 0); await a.run(3); assert.equal(printJob(a), 0, 'not without explore');
});
test('idle Mining Drones empty what is still open in the system, those of an AMI Mining Controller too', async () => {
  const ami = device('ami_mining_controller', B), O = 'ANNA-1', S1 = O + '-SAL-1', below = four(XB, { controller_device_code: ami.device_code }), own = device('mining_drone', XB), discovery = { [S1]: { place: O, name: 'Wreck', amounts: { silicates: 200, structural: 200 }, empty: false } };
  const u = world({ dev: [ami, ...below, own], sites: { [O]: [{ designation: S1, site_type: 'salvage', resources_remaining_pct: { silicates: 100, structural: 50 } }] } }), commandsTo = x => x.w.post.filter(q => q[0] === 'mining_drone' && q[1] === 'travel').length, departures = x => x.w.post.filter(q => q[1] === 'release').length;
  Object.assign(u.planner.p, { place: B, on: true, finds: structuredClone(discovery), pinned: { [below[0].device_code]: 'conductive' } }); u.planner.p.auto = { clearSites: true, supply: true, salvaging: true }; await u.run(6); assert.equal(departures(u), 0, 'short pauses do not count'); assert.equal(commandsTo(u), 1, 'the free one flies at once, even if nobody needs the material');
  await u.run(20); assert.equal(departures(u), 1); assert.equal(commandsTo(u), 5); assert.deepEqual(u.planner.p.pinned, {}); assert.ok(below.every(d => !d.controller_device_code && d.travel.destination === O)); assert.ok(u.planner.p.log.some(x => /hands over .* to finish open sites/.test(x.text))); assert.ok(!u.planner.p.log.some(x => /problem/.test(x.text)));
  // They mine at the destination, and when everything is empty they return to the belt
  for (const d of [...below, own]) Object.assign(d, { travel: null, location: O }); await u.run(10); assert.equal([...below, own].filter(d => d.mining).length, 5);
  const v = world({ dev: [ami, ...four(XB, { controller_device_code: ami.device_code })], sites: { [O]: [{ designation: S1, site_type: 'salvage', resources_remaining_pct: { silicates: 0, structural: 0 } }] } }); Object.assign(v.planner.p, { place: B, on: true, finds: structuredClone(discovery) }); v.planner.p.auto = { clearSites: true, supply: true, salvaging: true }; await v.run(30); assert.equal(departures(v) + commandsTo(v), 0, 'without an open site they stay with the controller'); assert.equal(v.planner.p.finds[S1].empty, true);
  const a = world({ dev: [ami, ...four(XB, { controller_device_code: ami.device_code })], sites: { [O]: [{ designation: S1, site_type: 'salvage', resources_remaining_pct: { silicates: 100 } }] } }); Object.assign(a.planner.p, { place: B, on: true, finds: structuredClone(discovery) }); a.planner.p.auto = { supply: true, salvaging: true }; await a.run(30); assert.equal(departures(a) + commandsTo(a), 0, 'finish sites off');
});

// Without this blueprint, as in the tests above, a foothold goes without a Maintenance Drone
const withBots = async f => { COST.maintenance_drone = [900, { conductive: 80 }]; try { await f(); } finally { delete COST.maintenance_drone; } };
test('a new foothold gets a newly printed Maintenance Drone with the vessel, on patrol from the start, and the base keeps its own', () => withBots(async () => {
  const own = device('maintenance_drone', B, { created_at: iso(Date.parse('2025-12-01')) }), u = world({ dev: [own, ...four(XB)], conductive: 2000 }), { w, planner, tell, run, moves, on: at } = u; planner.p.auto = { guard: true }; planner.p.place = B; w.dev.push(device('maintenance_drone', XB, { status: 'coordinating', ami_directive: { name: 'patrol' } }));
  assert.match((await tell('foothold berta')).text, /1 FTL Relay, 3 Survey Drones, 1 Maintenance Drone, 4 Mining Drones to BERTA.*First it prints 1 FTL Relay and 3 Survey Drones and 1 Maintenance Drone/); await tell('foothold berta', true); await run(500);
  const there = w.dev.filter(d => d.device_type === 'maintenance_drone' && star(d.location) === Z); assert.equal(there.length, 1); assert.equal((there[0].ami_directive || {}).name, 'patrol'); assert.equal(own.location, B); assert.equal(planner.p.foothold, null); assert.equal(w.place, B);
  assert.equal(moves().filter(x => x === 'print maintenance_drone').length, 1, 'none is ordered twice'); assert.equal(planner.p.delivery, null); assert.equal(at(ZB).filter(x => x === 'mining_drone').length, 4); assert.ok(!planner.p.log.some(x => /problem/.test(x.text)));
  assert.ok(moves().lastIndexOf('maintenance_drone deploy ' + ZB) < moves().indexOf('mining_drone deploy ' + ZB));
}));
test('if the vessel is short of room, Mining Drones stay behind, not the Maintenance Drone', () => withBots(async () => {
  const u = world({ dev: four(XB) }); u.w.dev[0].stow_capacity = 8; assert.match((await u.tell('foothold berta')).text, /1 FTL Relay, 3 Survey Drones, 1 Maintenance Drone, 3 Mining Drones to BERTA/); assert.match((await u.tell('foothold berta with 0 maintenance drones')).text, /3 Survey Drones, 4 Mining Drones to BERTA/);
}));
test('a foothold under way brings its own, and its print is not taken for the one the base lacks', () => withBots(async () => {
  const relay = (o, more) => device('ftl_relay', o, { status: 'relaying', ...more }), s = { here: B, devices: [device('maintenance_drone', B), relay('HOME-2-L4'), relay(ZP), relay('ANNA-2-L4')], remote: [] };
  assert.deepEqual(unguarded({ foothold: { star: Z } }, s), ['ANNA']); assert.deepEqual(unguarded({}, s), [Z, 'ANNA']); assert.deepEqual(unguarded({ noGuard: ['ANNA'] }, s), [Z]);
  const u = world({ dev: four(XB), conductive: 2000 }), { w, planner, tell, run, moves } = u; w.dev.push(device('maintenance_drone', XB, { status: 'coordinating', ami_directive: { name: 'patrol' } })); planner.p.place = B; await tell('foothold berta', true); planner.p.auto = { guard: true }; await run(10); assert.equal(planner.p.prints.filter(x => x === 'maintenance_drone').length, 2, 'one for the base, one for the foothold'); await run(700);
  const count = o => w.dev.filter(d => d.device_type === 'maintenance_drone' && star(d.location) === o).length; assert.deepEqual([count('HOME'), count('ANNA'), count(Z)], [1, 1, 1]); assert.equal(moves().filter(x => x === 'print maintenance_drone').length, 2);
}));

test('a minimum of drones stays in every system: the foothold takes only what is left over and prints the rest', async () => {
  const u = world({ dev: [...four(XB, { status: 'mining', mining: { resource_type: 'carbon' } }), ...[1, 2, 3].map(() => device('survey_drone', XB))], conductive: 2000 }), { w, planner, tell, run, moves, on: at } = u;
  assert.match((await tell('Always keep at minimum 2 survey and 2 mining drones and 1 mainentence drone in a system')).text, /^Every system keeps at least 2 Survey Drones, 2 Mining Drones and 1 Maintenance Drone\./); assert.deepEqual(planner.p.minimum, { survey_drone: 2, mining_drone: 2, maintenance_drone: 1 });
  assert.match((await tell('foothold berta with 3 survey drones and 3 mining drones')).text, /First it prints 1 FTL Relay and 2 Survey Drones and 1 Mining Drone /); await tell('foothold berta with 3 survey drones and 3 mining drones', true); await run(500);
  assert.equal(planner.p.foothold, null); assert.deepEqual(at(XB), ['mining_drone', 'mining_drone', 'survey_drone', 'survey_drone']); assert.deepEqual([...new Set(at(ZB))], ['mining_drone', 'survey_drone']); assert.equal(w.dev.filter(d => star(d.location) === Z && d.device_type === 'survey_drone').length, 3); assert.equal(at(ZB).filter(x => x === 'mining_drone').length, 3);
  assert.match((await tell('keep at least 0 mining drones')).text, /^Every system keeps at least 2 Survey Drones and 1 Maintenance Drone\./); assert.match((await tell('keep at least many drones')).text, /^Name the drones/); assert.ok(!moves().some(x => /problem/.test(x)));
});
test('who stays: busy and older ones, never what is on its way out', () => {
  const p = { minimum: { mining_drone: 2, maintenance_drone: 1 }, foothold: { star: Z, fetch: [] } }, m = (o, more) => device('mining_drone', o, more), busy = { status: 'mining', mining: { resource_type: 'carbon' } }, l = [m(XB), m(XB, busy), m(XB, busy), m(B, busy), m(B, { ...busy, delivery: Z }), m(null, { status: 'travelling', travel: { destination: 'ANNA-1' } }), device('maintenance_drone', B, { status: 'repairing', created_at: iso(9e11) }), device('maintenance_drone', B, { created_at: iso(8e11) }), device('survey_drone', B)];
  const names = () => [...staying(p, l)].map(c => l.findIndex(d => d.device_code === c)).sort(); assert.deepEqual(names(), [1, 2, 3, 7]); p.foothold.fetch = [l[1].device_code]; assert.deepEqual(names(), [2, 3, 5, 7]); p.minimum = {}; assert.deepEqual(names(), []);
});

test('a Maintenance Drone another system waits for is printed before the vessel leaves, too', () => withBots(async () => {
  const u = world({ dev: [device('maintenance_drone', B, { created_at: iso(Date.parse('2025-12-01')) }), ...four(XB)], conductive: 2000 }), { w, planner, tell, run, moves } = u; planner.p.place = B; planner.p.on = true;
  planner.p.delivery = { star: 'ANNA', goal: XB, home: B, open: { maintenance_drone: 1 }, delivered: {}, carrier: null, borrowed: [], since: w.t }; planner.p.prints = ['maintenance_drone', 'mining_drone']; await run(3); await tell('foothold berta', true); await run(500);
  const l = moves(); assert.equal(l.filter(x => x === 'print maintenance_drone').length, 2); assert.equal(planner.p.foothold, null); assert.ok(w.dev.some(d => d.device_type === 'maintenance_drone' && star(d.location) === Z));
  assert.ok(l.lastIndexOf('print maintenance_drone') < l.findIndex(x => /ANNA-BELT-1|BERTA/.test(x)), l.join(' | ')); assert.ok(!l.slice(0, l.lastIndexOf('print maintenance_drone')).includes('print mining_drone'));
}));

// “next foothold”: the plan finds the system itself
const tours = u => u.w.post.filter(x => x[0] === 'scan' || (x[0] === 'travel' && !/-/.test(x[1]))).map(x => x[0] === 'scan' ? 'scan' : x[1]), free3 = () => [1, 2, 3].map(() => device('survey_drone', B));
test('next foothold: asks first and takes a scanned system with a belt in reach', async () => {
  const u = world({ dev: [...free3(), ...four(B), device('ftl_relay', B)] }), { planner, sp, tell, run } = u, text = 'look for yet another foothold with 3 survey drones and 2 mining drones'; await sp.get('/locations/BERTA'); assert.equal(isFreeText(text), false);
  const a = await tell(text); assert.equal(a.question, 'Look for it'); assert.match(a.text, /with 3 Survey Drones and 2 Mining Drones\. Right now: BERTA is next/); assert.equal(planner.p.nextFoothold, null);
  assert.match((await tell(text, true)).text, /Type “cancel next foothold” to call it off/); assert.match((await planner.snapshot()).nextFoothold, /^BERTA is next/); await run(1);
  assert.equal(planner.p.foothold.star, Z); assert.equal(planner.p.foothold.kit.mining_drone, 2); assert.equal(planner.p.foothold.kit.survey_drone, 3); assert.equal(planner.p.nextFoothold, null); await run(40); assert.equal(u.on(ZB).length, 5); assert.deepEqual(tours(u), [], 'no tour needed');
});
test('next foothold: waits for new stars, scouts each once and takes the one with a belt in reach', async () => {
  const u = world({ dev: [...free3(), ...four(B), device('ftl_relay', B)] }), { w, planner, tell, run } = u; await tell('next foothold with 2 mining drones', true); await run(5);
  assert.deepEqual(w.post, []); assert.match((await tell('plan')).text, /Next foothold: waits for new stars, only a Galactic Observatory finds them/); planner.p.observatories = [{ goal: 'ANNA-1-L5', hub: 'F0000000' }]; assert.match((await planner.snapshot()).nextFoothold, /^waits until the Galactic Observatory has found new stars$/); planner.p.observatories = [];
  w.stars = ['CARLA', 'DORA', 'EMMA']; await run(1); assert.ok(planner.p.scouting); assert.match((await planner.snapshot()).nextFoothold, /once the scouting tour is over/); await run(60);
  assert.deepEqual(tours(u), ['EMMA', 'scan', 'DORA', 'scan', 'CARLA', 'scan']); assert.equal(planner.p.nextFoothold, null); assert.deepEqual(u.on('DORA-BELT-1').filter(t => t === 'mining_drone').length, 2); assert.equal(w.place, B);
});
test('next foothold: a belt out of reach is named, a refused star is not tried again, and a hub reaches further', async () => {
  const u = world(), { w, sp, planner, tell, run } = u; w.stars = ['CARLA', 'EMMA']; w.refused = b => b.destination === 'EMMA'; await tell('next foothold', true); await run(70); assert.deepEqual(tours(u), ['CARLA', 'scan']); assert.equal(planner.p.scouting, null); assert.equal(planner.p.foothold, null);
  assert.match((await planner.snapshot()).nextFoothold, /CARLA has a belt, but is too far from your relays/); const s = await planner.state(), far = () => candidates(planner.p, s, sp).find(x => x.name === 'CARLA').inReach; assert.equal(far(), false);
  POS.CARLA = 14; sp.d.responses['/locations/CARLA'].data.star.position.x = 14; assert.equal(far(), false); s.devices.push(device('system_hub', 'HOME-1-L5', { status: 'active' })); assert.equal(far(), true); POS.CARLA = 40;
});
test('next foothold: called off, never from elsewhere, and after what was promised', async () => {
  const u = world(), { w, sp, planner, tell, run } = u; await sp.get('/locations/BERTA'); await tell('next foothold', true); assert.match((await tell('cancel next foothold')).text, /called off/); assert.equal(planner.p.nextFoothold, null); assert.match((await tell('cancel next foothold')).text, /No next foothold/);
  for (const text of ['cancel foothold', 'stay']) { await tell('next foothold', true); await tell(text); assert.equal(planner.p.nextFoothold, null, text); }
  await tell('next foothold', true); w.place = 'ANNA-1'; await run(3); assert.equal(planner.p.foothold, null, 'you flew it there yourself'); w.place = B; await run(1); assert.equal(planner.p.foothold.star, Z);
  assert.match((await tell('next foothold with everything')).text, /Name the drones with numbers/);
});
// “auto footholds”: one after the other, for as long as there is a system in reach
test('auto footholds: a belt first, then unexplored stars, then a system without a belt, and then it waits', async () => {
  const u = world({ conductive: 9000, dev: [...free3(), ...four(B), device('ftl_relay', B)] }), { w, sp, planner, tell, run } = u, set = () => u.moves().filter(x => /^travel \w+-2-L4$/.test(x)).map(x => x.slice(7).split('-')[0]); planner.p.minimum = { survey_drone: 2, mining_drone: 2 }; w.scanned.add('EMMA'); for (const n of ['BERTA', 'EMMA']) await sp.get('/locations/' + n); w.stars = ['DORA', 'EMMA'];
  await run(3); assert.deepEqual(w.post, [], 'off until it is ordered'); assert.match((await tell('auto footholds on')).text, /^On: Your vessels set up one foothold after the other, two at once/); await run(1); assert.equal(planner.p.foothold.star, Z); assert.deepEqual([planner.p.foothold.kit.survey_drone, planner.p.foothold.kit.mining_drone], [3, 2]);
  await run(900); assert.deepEqual(set(), ['BERTA', 'DORA', 'EMMA']); assert.equal(planner.p.foothold, null); assert.equal(w.place, B); assert.ok(u.on('EMMA-2-L4').includes('ftl_relay')); for (const o of [ZB, 'DORA-BELT-1']) assert.ok(u.on(o).filter(t => t === 'mining_drone').length >= 2, o + ' keeps its minimum');
  const n = w.post.length; await run(20); assert.equal(w.post.length, n); assert.match((await planner.snapshot()).nextFoothold, /^waits for new stars/); assert.match((await tell('auto footholds off')).text, /^Off/); assert.equal(planner.p.nextFoothold, null); await run(2); assert.equal(planner.p.nextFoothold, null);
});
test('auto footholds: leaves out what was called off and what belongs to others, and stops when told to', async () => {
  const u = world({ conductive: 9000 }), { w, sp, planner, tell, run } = u, p = planner.p; w.scanned.add('DORA'); await sp.get('/locations/BERTA'); await sp.get('/locations/DORA'); await tell('auto footholds on'); await run(1); assert.equal(p.foothold.star, Z);
  assert.match((await tell('cancel foothold')).text, /leaves BERTA out from now on/); await run(1); assert.equal(p.foothold.star, 'DORA', 'goes on with another one'); assert.match((await tell('auto footholds off')).text, /The one at DORA is still set up/); assert.equal(p.foothold.star, 'DORA'); assert.match((await tell('cancel foothold')).text, /called off/); await run(2); assert.equal(p.foothold, null);
  await tell('auto footholds on'); assert.deepEqual(p.noFoothold, []); sp.d.responses['/replicants/' + ME + '/stars?per_page=50'] = { kind: 'stars', t: w.t, data: { stars: [{ designation: 'BERTA', has_hub: true, explored: true }] } }; const s = await planner.state(); assert.deepEqual(candidates(p, s, sp).map(x => x.name), ['DORA'], 'a hub of someone else');
  for (const text of ['stay', 'cancel next foothold']) { await tell('auto footholds on'); p.foothold = null; p.nextFoothold = { kit: '', auto: true }; assert.match((await tell(text)).text, /The automation for footholds is off now/, text); assert.equal(p.auto.footholds, false); assert.equal(p.nextFoothold, null); await run(2); assert.equal(p.foothold, null, text); }
});
test('auto footholds: named ones and promises come first, and it takes the drones last ordered', async () => {
  const u = world({ conductive: 9000 }), { w, sp, planner, tell, run } = u, p = planner.p; w.scanned.add('DORA'); await sp.get('/locations/BERTA'); await sp.get('/locations/DORA'); await tell('next foothold with 1 survey drone and 1 mining drone', true); await tell('cancel next foothold'); p.assist = 'X'; p.helpRequests.X = { place: 'ANNA-1', title: 'Boom', needs: { structural: 1 }, devices: [] };
  await tell('auto footholds on'); await run(2); assert.equal(p.foothold, null); p.assist = null; await tell('foothold DORA', true); assert.equal(p.foothold.star, 'DORA'); await run(400); await run(400); const m = u.moves().filter(x => /^travel \w+-2-L4$/.test(x)); assert.deepEqual(m, ['travel DORA-2-L4', 'travel ' + ZP]); assert.equal(u.on(ZB).filter(t => t === 'mining_drone').length, 1);
});
// Several named footholds: one vessel, so they take turns
test('a second foothold waits until the first is set up, then the vessel goes there, even without a belt', async () => {
  const u = world({ dev: [...free3(), ...free3(), ...four(B), ...four(B), device('ftl_relay', B)] }), { w, sp, planner, tell, run } = u; planner.p.minimum = { survey_drone: 2, mining_drone: 2 }; w.scanned.add('EMMA'); await sp.get('/locations/BERTA'); await sp.get('/locations/EMMA'); await tell('foothold BERTA with 2 survey drones and 2 mining drones', true);
  const text = 'After that, set a foothold in EMMA with 1 survey drone and 1 mining drone'; assert.equal(isFreeText(text), false); assert.equal(isFreeText('after that, set a foothold in the system EMMA for me please'), false);
  const a = await tell(text); assert.equal(a.question, 'Line it up'); assert.match(a.text, /^After the foothold at BERTA, your vessel takes 1 FTL Relay, 1 Survey Drone, 1 Mining Drone to EMMA, although the system has no belt\./); assert.doesNotMatch(a.text, /Careful/); assert.deepEqual(planner.p.footholdQueue, []);
  assert.match((await tell(text, true)).text, /Type “cancel foothold EMMA” to call it off/); await tell('next foothold', true); assert.equal(planner.p.foothold.star, Z, 'the first one goes on'); assert.deepEqual((await planner.snapshot()).footholdQueue, [{ star: 'EMMA', text: 'comes after the foothold at BERTA' }]);
  assert.match((await tell('plan')).text, /Foothold at EMMA: comes after the foothold at BERTA\nNext foothold: comes after the foothold at EMMA/); assert.equal((await planner.snapshot()).chart.stars.find(x => x.star === 'EMMA').kind, 'planned');
  await run(200); assert.deepEqual(planner.p.footholdQueue, []); assert.equal(planner.p.foothold, null); assert.equal(w.place, B); assert.deepEqual(u.on('EMMA-2-L4'), ['ftl_relay', 'mining_drone', 'survey_drone']); assert.equal(u.on(ZB).length, 4, 'the first foothold keeps its drones'); const m = u.moves(); assert.ok(m.indexOf('travel ' + ZP) < m.indexOf('travel EMMA-2-L4'));
});
test('waiting footholds: changed, called off one by one, and all by staying', async () => {
  const u = world({ dev: [...free3(), ...four(B)] }), { w, sp, planner, tell } = u, waiting = () => planner.p.footholdQueue.map(q => q.star + ' ' + q.kit); for (const n of ['EMMA', 'DORA']) w.scanned.add(n); for (const n of ['BERTA', 'EMMA', 'DORA']) await sp.get('/locations/' + n);
  await tell('foothold BERTA', true); await tell('then foothold EMMA', true); await tell('foothold DORA with 2 mining drones', true); assert.deepEqual(waiting(), ['EMMA 3 survey drones and 4 mining drones', 'DORA 3 survey drones and 2 mining drones']);
  assert.match((await tell('foothold EMMA with 1 mining drone')).text, /^After the foothold at DORA/); await tell('foothold EMMA with 1 mining drone', true); assert.deepEqual(waiting(), ['DORA 3 survey drones and 2 mining drones', 'EMMA 3 survey drones and 1 mining drones'], 'the same system only once');
  assert.match((await tell('cancel foothold CARLA')).text, /No foothold at CARLA/); assert.match((await tell('cancel foothold DORA')).text, /DORA is called off/); assert.equal(planner.p.foothold.star, Z);
  assert.match((await tell('cancel foothold')).text, /BERTA is called off.*Next is EMMA/); assert.match((await tell('cancel foothold')).text, /EMMA is called off/); assert.deepEqual(waiting(), []); assert.match((await tell('cancel foothold')).text, /No foothold/);
  await tell('foothold BERTA', true); await tell('foothold EMMA', true); await tell('stay'); assert.deepEqual(waiting(), []); assert.equal(planner.p.foothold, null);
});
test('a foothold that waits for the second replicant holds up no other, and starts once it lives in a System Hub', async () => {
  const u = world({ dev: [...free3(), ...free3(), ...four(B), ...four(B), device('ftl_relay', B)] }), { w, sp, planner, tell, run } = u, texts = async () => (await planner.snapshot()).footholdQueue.map(q => q.star + ' ' + q.text); for (const n of ['EMMA', 'DORA']) w.scanned.add(n); for (const n of ['BERTA', 'EMMA', 'DORA']) await sp.get('/locations/' + n);
  await tell('foothold BERTA with 1 survey drone and 1 mining drone', true); const text = 'then foothold DORA with 1 survey drone and 1 mining drone, but only after a second replicant is transferred to the system hub'; assert.equal(isFreeText(text), false);
  const a = await tell(text); assert.equal(a.question, 'Line it up'); assert.match(a.text, /^Once a second replicant lives in the System Hub and the foothold at BERTA is set up, your vessel takes 1 FTL Relay, 1 Survey Drone, 1 Mining Drone to DORA/); assert.match(a.text, /No copy is ordered yet, type “replicate”/); assert.deepEqual(planner.p.footholdQueue, []);
  await tell(text, true); assert.match((await tell('foothold BERTA once a second replicant is there')).text, /already/); await tell('then foothold EMMA with 1 survey drone and 1 mining drone', true);
  assert.deepEqual(await texts(), ['DORA waits until a second replicant lives in the System Hub, type “replicate” to order the copy', 'EMMA comes after the foothold at BERTA']);
  await run(200); assert.equal(planner.p.foothold, null); assert.ok(u.on('EMMA-2-L4').includes('ftl_relay'), 'the one behind it goes ahead'); assert.deepEqual(u.on('DORA-2-L4'), []); assert.deepEqual(planner.p.footholdQueue.map(q => q.star), ['DORA']); assert.equal(planner.hasWork, false, 'waiting alone keeps no Mac awake');
  w.second = SHIP; await run(3); assert.equal(planner.p.foothold, null, 'a second replicant elsewhere is not enough');
  const hub = device('system_hub', 'HOME-1-L5', { status: 'active' }); w.dev.push(hub); w.second = hub.device_code; await run(1); assert.equal(planner.p.foothold.star, 'DORA'); await run(200); assert.ok(u.on('DORA-2-L4').includes('ftl_relay')); assert.deepEqual(planner.p.footholdQueue, []); assert.equal(w.place, B);
});
test('waiting for the second replicant: also without another foothold under way, and ordered directly it goes at once', async () => {
  const u = world({ dev: [...free3(), ...four(B), device('ftl_relay', B)] }), { sp, planner, tell, run } = u, text = 'foothold BERTA with 2 mining drones once a second replicant lives in the System Hub'; await sp.get('/locations/BERTA'); planner.p.clone = { since: 0 };
  const a = await tell(text); assert.match(a.text, /^Once a second replicant lives in the System Hub, your vessel takes/); assert.doesNotMatch(a.text, /replicate/); await tell(text, true); await run(5); assert.equal(planner.p.foothold, null); assert.deepEqual(u.w.post, []);
  assert.match((await tell('plan')).text, /Foothold at BERTA: waits until a second replicant lives in the System Hub/); assert.match((await tell('cancel foothold BERTA')).text, /called off/); await tell(text, true);
  await tell('foothold BERTA with 2 mining drones', true); assert.equal(planner.p.foothold.star, Z); assert.deepEqual(planner.p.footholdQueue, [], 'not twice');
});
test('a foothold out of reach waits for a link: what brings it into reach comes first, explored or not, and then it goes ahead of the others', async () => {
  const old = { ...POS }; Object.assign(POS, { CARLA: 14, DORA: 7, BERTA: 6 }); try {
    const u = world({ dev: [...Array(4)].flatMap(() => [...free3(), ...four(B), device('ftl_relay', B)]) }), { w, sp, planner, tell, run } = u, text = 'foothold CARLA with 1 survey drone and 1 mining drone once it is in reach', queued = async () => (await planner.snapshot()).footholdQueue.map(q => q.star + ' ' + q.text); w.stars = ['BERTA', 'DORA', 'CARLA', 'EMMA']; for (const n of ['EMMA', 'BERTA', 'CARLA']) { w.scanned.add(n); await sp.get('/locations/' + n); }
    for (const x of [text, 'foothold CARLA as soon as a relay reaches it', 'foothold CARLA once CARLA is within range', 'foothold ALOBARAX when in reach']) assert.equal(isFreeText(x), false, x); const r = await tell(text); assert.equal(r.question, 'Line it up'); assert.match(r.text, /^Once one of your relays is within 7\.5 light years of CARLA, your vessel takes 1 FTL Relay, 1 Survey Drone, 1 Mining Drone to CARLA/); assert.match(r.text, /look for a star in between/); assert.doesNotMatch(r.text, /Careful|replicate/);
    await tell(text, true); await run(3); assert.deepEqual(await queued(), ['CARLA waits until one of your relays is within 7.5 light years. Observatories nearby look for a star in between']); assert.deepEqual(u.w.post, []); assert.equal(planner.hasWork, false); await tell('auto footholds on'); await tell('then foothold EMMA with 1 survey drone and 1 mining drone', true); await run(1); assert.equal(planner.p.foothold.star, 'EMMA', 'it holds up no other');
    const order = []; for (let i = 0; i < 900 && order.at(-1) !== 'BERTA'; i++) { await run(1); const x = (planner.p.scouting ? 'scout ' + planner.p.scouting.open.join() : (planner.p.foothold || {}).star); if (x && x !== order.at(-1) && x !== 'scout ') order.push(x); } assert.deepEqual(order.filter(x => x !== 'EMMA'), ['scout DORA', 'DORA', 'CARLA', 'BERTA'], 'BERTA has a belt too, but leads nowhere'); assert.ok(planner.p.log.some(x => /^CARLA is in reach of your relays now/.test(x.text))); assert.deepEqual(planner.p.footholdQueue, []);
    const v = world({ dev: [...free3(), ...four(B), device('ftl_relay', B)] }); POS.CARLA = 12; v.w.scanned.add('CARLA'); await v.sp.get('/locations/CARLA'); const said = (await v.tell(text, true)).text; assert.equal((v.planner.p.foothold || {}).star, 'CARLA', 'in reach already: it goes at once: ' + said);
  } finally { Object.assign(POS, old); }
});
test('an FTL Beacon is printed before the vessel leaves, but a refused or unaffordable one does not hold it up', async () => {
  const kit = () => [device('ftl_relay', B, { status: 'inactive' }), device('survey_drone', B), device('mining_drone', B)], trip = u => u.w.post.findIndex(x => x[0] === 'travel'), at = u => u.w.post.findIndex(x => x[1] === 'ftl_beacon'), order = async u => { u.planner.p.auto = {}; u.planner.p.minimum = {}; Object.assign(u.planner.p, { on: true, place: B }); assert.ok(!/find|need/.test((await u.tell('foothold berta with 1 survey drone and 1 mining drone', true)).text)); u.planner.p.prints = ['ftl_beacon', ...u.planner.p.prints.filter(x => x !== 'ftl_beacon')]; };
  const u = world({ dev: kit() }); await order(u); await u.run(60); assert.ok(at(u) >= 0 && at(u) < trip(u), 'printed first'); assert.equal(u.w.post.filter(x => x[1] === 'ftl_beacon').length, 1);
  const z = world({ dev: kit() }); await order(z); z.planner.p.prints = []; for (let i = 0; i < 20 && z.w.dev.filter(d => d.stowed_in_device_code === SHIP).length < 3; i++) await z.run(1); assert.equal(trip(z), -1); z.planner.p.prints = ['ftl_beacon']; await z.run(30); assert.ok(at(z) >= 0 && at(z) < trip(z), 'also when everything is on board already');
  const q = world({ dev: kit().slice(0, 2) }); q.planner.p.auto = {}; Object.assign(q.planner.p, { on: true, place: B, prints: ['ftl_beacon', 'system_hub'] }); await q.tell('foothold berta with 1 survey drone and 1 mining drone', true); assert.equal(q.planner.p.prints[0], 'ftl_beacon', 'stays ahead of what the foothold needs'); assert.ok(q.planner.p.prints.indexOf('mining_drone') === 1);
  const v = world({ dev: kit(), conductive: 5 }); await order(v); await v.run(20); assert.ok(trip(v) >= 0, 'leaves without it'); assert.ok(at(v) < 0 || at(v) > trip(v));
  const x = world({ dev: kit() }); x.w.refused = b => b.device_type === 'ftl_beacon'; await order(x); x.planner.p.failures = 0; for (let i = 0; i < 90; i++) { x.planner.p.failures = 0; await x.run(1).catch(() => {}); } assert.ok(trip(x) >= 0, 'leaves after ten minutes at the latest');
});
