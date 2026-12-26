// Moving the System Hub: compact, fly it there with the Surge Plate, unfurl, ward off, hub on. The server here enforces the rules from the docs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../store.js';
import { Planner } from '../planner.js';
import { runCommand } from '../commands.js';
import * as M from '../dashboard/model.js';

const B = 'TESTA-BELT-1', FB = 'OTHER-BELT-1', L4 = 'OTHER-3-L4', L5 = 'OTHER-3-L5', A = 'AAAA0001', SHIP = '5A1B0001', HUB = '5B0B0001', PL = 'B1A70001', HA = 'AA010001', RE = 'FE1A0001', WA = 'A4D00001', HOUR = 3600000, FLIGHT = 250000, FOLD = 4.8 * HOUR;
function world({ hub = true, last = true } = {}) {
  const w = { t: Date.parse('2026-01-01T10:00:00Z'), post: [], supplies: { [B]: { structural: 9000 } }, refused: {}, lost: null, status: {} };
  const d = (device_code, device_type, x = {}) => ({ device_code, device_type, replicant_code: A, status: 'idle', location: B, stowed_in_device_code: null, attached_to_device_code: null, operational_capacity: 100, features: [], in_control_range: true, ...x }), dev = c => w.dev.find(x => x.device_code === c);
  w.fresh = () => w.dev.push(d(HUB, 'system_hub', { features: ['cruise', 'cradle', 'relay', 'modular'] }));
  w.dev = [d(SHIP, 'heaven_vessel', { features: ['print', 'cruise', 'surge', 'cradle'] }), d(PL, 'surge_plate', { features: ['surge', 'cruise', 'attach', 'stow'], attach_capacity: 1, attached_devices: last ? [{ device_code: HA, device_type: 'transport_hauler' }] : [] }), d(HA, 'transport_hauler', { features: ['cruise', 'transport'], cargo_capacity: 80, cargo_used: 0, attached_to_device_code: last ? PL : null }), d(RE, 'ftl_relay', { location: L4, status: 'relaying' }), d(WA, 'system_ward', { location: 'OTHER-OORT', status: 'warding' })]; if (hub) w.fresh();
  const finishAll = () => { for (const x of w.dev) { if (x.travel && Date.parse(x.travel.arrives_at) <= w.t) { x.location = x.travel.destination; delete x.travel; } if (x.finished && x.finished.until <= w.t) { x.status = x.finished.status; delete x.finished; } } };
  const system = (star, belt, n) => ({ system_scanned: true, entry_point: star + '-' + n + '-L4', star: { designation: star }, planets: [1, n].map(i => ({ designation: star + '-' + i, type: 'ocean', orbital_distance_au: i, scanned: true, moon_count: 0 })), asteroid_belt: { belts: [{ designation: belt, resources: { structural: 'high' } }] } });
  const get = async p => {
    finishAll(); if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicant_cooperation: 'individual', replicants: [{ replicant_code: A, current_star: 'TESTA' }] };
    if (p === '/blueprints') return { blueprints: [{ device_type: 'system_hub', print_time: 57600, resources: { structural: 3000 } }, { device_type: 'empty_replicant_matrix', print_time: 14400, resources: { conductive: 400 } }, { device_type: 'autofactory', print_time: 9999, resources: { conductive: 200 } }] };
    if (p.startsWith('/inventory')) return { locations: Object.entries(w.supplies).map(([location, items]) => ({ location, items: { ...items } })) }; if (p === '/tutorials') return { tutorials: [] };
    if (p === '/locations/TESTA') return system('TESTA', B, 2); if (p === '/locations/OTHER') return system('OTHER', FB, 3); if (/BELT/.test(p)) return { resource_sites: [] };
    if (p.startsWith('/devices?')) return { devices: structuredClone(w.dev.map(({ finished, ...x }) => ({ ...x, status: w.status[x.status] || x.status }))) }; if (p === '/replicants/' + A) return { name: 'T-1', location: B, hosted_device_code: SHIP, printing: null, print_queue: [] };
    throw Object.assign(new Error('Not found ' + p), { status: 404 });
  };
  const post = async (p, b) => {
    finishAll(); const x = dev(p.split('/').pop()), refused = t => { throw new Error(t); }; w.post.push([x.device_code, b.command, b.destination || b.device || null]); if (w.refused[b.command]) refused(w.refused[b.command]);
    const slow = (status, afterwards) => { x.status = status; x.finished = { status: afterwards, until: w.t + FOLD }; return { status, completes_at: new Date(w.t + FOLD).toISOString() }; }; let r = {};
    if (x.travel) refused('Device is travelling'); if (x.finished) refused('Device is busy');
    if (b.command === 'compact') { if (x.device_type !== 'system_hub' || x.status === 'compacted') refused('Cannot compact'); r = slow('compacting', 'compacted'); }
    if (b.command === 'unfurl') { if (x.status !== 'compacted' || x.attached_to_device_code) refused('Cannot unfurl'); r = slow('unfurling', 'idle'); }
    if (b.command === 'attach') { const y = dev(b.device); if (x.attached_devices.length >= x.attach_capacity) refused('No capacity'); if (y.location !== x.location || y.travel) refused('Not at the same location'); if (y.device_type === 'system_hub' && y.status !== 'compacted') refused('Too large, compact first'); x.attached_devices.push({ device_code: b.device, device_type: y.device_type }); y.attached_to_device_code = x.device_code; }
    if (b.command === 'detach') { for (const y of x.attached_devices) dev(y.device_code).attached_to_device_code = null; x.attached_devices = []; }
    if (b.command === 'travel') { if (x.attached_to_device_code) refused('Attached'); if (M.starOf(b.destination) !== M.starOf(x.location) && !x.features.includes('surge')) refused('No surge drive'); for (const y of [x, ...(x.attached_devices || []).map(q => dev(q.device_code))]) y.travel = { destination: b.destination, arrives_at: new Date(w.t + FLIGHT).toISOString() }; }
    if (b.command === 'deactivate') x.status = 'idle';
    if (b.command === 'activate' && x.device_type === 'system_ward') { if (w.dev.some(y => y.device_type === 'system_hub' && y.status === 'active' && M.starOf(y.location) === M.starOf(x.location))) refused('Hub in system'); x.status = 'warding'; }
    if (b.command === 'activate' && x.device_type === 'system_hub') { if (x.status === 'active') refused('Hub is already active'); if (x.status !== 'idle' || !/-L[45]$/.test(x.location)) refused('Not at a stable point'); if (dev(WA).status === 'warding' && M.starOf(dev(WA).location) === M.starOf(x.location)) refused('Interference with a ward'); x.status = 'active'; }
    if (b.command === 'collect_resources') { x.cargo_used = Object.values(b.resources).reduce((a, n) => a + n, 0); for (const r in b.resources) w.supplies[x.location][r] -= b.resources[r]; } if (b.command === 'deposit_resources') x.cargo_used = 0;
    if (w.lost === b.command) { w.lost = null; refused('timeout'); } return r;
  };
  const sp = new Store({ get, post, stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'hub-move-')), 'state.json'), () => w.t); sp.live = true; let planner = new Planner(sp); planner.p.replicant = A;
  const u = { w, sp, dev, get planner() { return planner; }, restart: () => { planner = new Planner(sp); }, tell: (t, ok) => runCommand(t, { sp, planner, ok }), advance: async (ms = 60000) => { w.t += ms; for (const a of Object.values(sp.d.responses)) a.t = 0; await planner.tick(); }, until: async (f, ms = 60000, n = 900) => { for (let i = 0; i < n && !f(); i++) await u.advance(ms); assert.ok(f(), 'not reached: ' + JSON.stringify(w.post.slice(-6)) + ' ' + planner.p.log.slice(0, 3).map(l => l.text).join(' | ')); }, text: () => planner.p.log.map(l => l.text).join('\n') };
  u.moves = () => w.post.map(x => x.filter(Boolean).join(' ')); return u;
}
const OUTBOUND = [HUB + ' compact', PL + ' detach', PL + ' attach ' + HUB, PL + ' travel ' + L5, PL + ' detach', HUB + ' unfurl'], RETURN = [PL + ' travel ' + B, PL + ' attach ' + HA], SWITCH_ON = [WA + ' deactivate', HUB + ' activate'];

test('hub move: asks first, compacts, flies, unfurls, ward off, hub on, and the plate gets its transporter back. Then it is over', async () => {
  const u = world(), { w, tell, dev } = u, f = await tell('move hub to OTHER'); u.planner.p.auto.maintain = false; // supplies for the hub have their own tests
  assert.equal(f.question, 'Move the hub'); assert.match(f.text, /to OTHER-3-L5 and activate.*4\.8 h each\. System Ward A4D00001 gets switched off/); assert.equal(u.planner.p.hubMove, null); assert.equal(w.post.length, 0);
  assert.match((await tell('move the System Hub to OTHER and activate it', true)).text, /planned\. The System Hub starts now: fold it for the flight\./); await u.advance(); assert.match((await tell('plan')).text, /Move of the System Hub to OTHER-3-L5: is being folded for the flight/); assert.equal(u.planner.hasWork, true, 'the Mac stays awake');
  await u.until(() => u.planner.p.hubMove === null); const z = u.moves(); assert.deepEqual(z.filter(x => !RETURN.includes(x)), [...OUTBOUND, ...SWITCH_ON]); assert.deepEqual(z.filter(x => RETURN.includes(x)), RETURN); assert.ok(z.indexOf(RETURN[1]) < z.indexOf(SWITCH_ON[0]), 'not only after unfurling');
  assert.deepEqual([dev(HUB).status, dev(HUB).location, dev(HA).attached_to_device_code, dev(WA).status], ['active', L5, PL, 'idle']); assert.match(u.text(), /System Hub 5B0B0001 is active at OTHER-3-L5/);
  const n = w.post.length; for (let i = 0; i < 5; i++) await u.advance(); assert.equal(w.post.length, n); assert.equal((await u.planner.snapshot()).hubMove, null); assert.ok(!(await u.planner.snapshot()).recommendations.some(e => /Ward/.test(e.text)), 'no advice to switch the ward back on'); assert.match((await tell('move hub to OTHER-3-L5')).text, /already active there/);
});
test('hub move: waits for the print and for the copy of the replicant', async () => {
  const u = world({ hub: false }), { w, tell } = u; assert.match((await tell('move hub to OTHER')).text, /no System Hub yet/); Object.assign(u.planner.p, { on: true, place: B }); u.planner.p.prints = ['system_hub']; u.planner.p.clone = { goal: null, since: w.t }; u.sp.save();
  assert.match((await tell('move hub to OTHER', true)).text, /waits until it is printed and T-1 is copied into it/); u.planner.p.prints = []; w.fresh(); await u.advance(); assert.match((await u.planner.snapshot()).hubMove.text, /^waits until T-1 is copied into it$/); assert.equal(u.planner.hasWork, false); assert.equal(w.post.length, 0);
  u.planner.p.clone = null; await u.advance(); assert.deepEqual(u.moves(), [OUTBOUND[0]]);
  // Printed compact: nobody can move in, so it sets off at once and the copy waits for the destination
  const g = world(); g.dev(HUB).status = 'compacted'; g.planner.p.clone = { goal: null, since: g.w.t }; await g.tell('move hub to OTHER', true); await g.until(() => g.dev(HUB).status === 'unfurling'); assert.deepEqual(g.moves().filter(x => !RETURN.includes(x)), OUTBOUND.slice(1));
});
test('hub move: a running supply trip is finished, after that no new one begins', async () => {
  const u = world(), { w, tell, dev } = u; w.supplies[FB] = { conductive: 5000 }; u.sp.d.goal = 'autofactory'; Object.assign(u.planner.p, { on: true, place: B }); await tell('move hub to OTHER', true);
  await u.until(() => dev(HUB).status === 'compacted'); assert.ok(w.post.filter(x => x[1] === 'collect_resources').length > 5, 'supply goes on while it compacts'); const n = w.post.length; await u.until(() => dev(HUB).attached_to_device_code === PL);
  assert.equal(dev(HA).cargo_used, 0); assert.equal(dev(HA).location, B); assert.ok(w.post.slice(n).filter(x => x[2] === FB).length <= 1); await u.until(() => dev(HA).attached_to_device_code === PL); await u.until(() => dev(HUB).status === 'active'); assert.ok(w.post.slice(-20).some(x => x[2] === FB), 'supply goes on afterwards'); await u.advance(); assert.equal(u.planner.p.hubMove, null);
});
test('hub move: restart, lost replies and unknown status words', async () => {
  for (const c of ['compact', 'attach', 'travel', 'detach', 'unfurl', 'activate']) { const u = world(); u.w.lost = c; await u.tell('move hub to OTHER', true); await u.until(() => u.planner.p.hubMove === null, 60000, 1200); assert.deepEqual([u.dev(HUB).status, u.dev(HUB).location, u.dev(HA).attached_to_device_code, u.dev(WA).status], ['active', L5, PL, 'idle'], c); }
  const n = world(); await n.tell('move hub to OTHER', true); for (let i = 0; i < 700 && n.planner.p.hubMove; i++) { await n.advance(); n.restart(); } assert.deepEqual(n.moves().filter(x => !RETURN.includes(x)), [...OUTBOUND, ...SWITCH_ON]);
  const s = world(); s.w.status = { compacted: 'idle', active: 'hub_on' }; await s.tell('move hub to OTHER', true); await s.until(() => s.planner.p.hubMove === null); assert.deepEqual(s.moves().filter(x => !RETURN.includes(x)), [...OUTBOUND, ...SWITCH_ON]);
});
test('hub move: if the server refuses to switch it on, the ward protects again and the plan goes on', async () => {
  const u = world(), { w, dev } = u; w.refused.activate = null; await u.tell('move hub to OTHER', true); await u.until(() => dev(HUB).status === 'unfurling'); const p = u.sp.source.post; let strike = true; u.sp.source.post = async (x, b) => { if (strike && b.command === 'activate' && x.endsWith(HUB)) throw new Error('Not yet'); return p(x, b); };
  await u.until(() => /had a problem.*Not yet/.test(u.text())); assert.equal(dev(WA).status, 'warding'); assert.equal(u.planner.p.on, true); assert.ok(u.planner.p.hubMove); strike = false; await u.until(() => dev(HUB).status === 'active'); assert.equal(dev(WA).status, 'idle');
});
test('hub move: taking it back, in the same system without compacting, without a plate, places', async () => {
  const u = world(), { tell, w } = u; await tell('move hub to OTHER', true); assert.match((await tell('cancel hub move')).text, /stays where it is/); await u.advance(); assert.equal(w.post.length, 0); assert.match((await tell('cancel hub move')).text, /No move/);
  assert.doesNotMatch((await tell('move hub to planet-9')).text, /activate it there/); assert.match((await tell('move hub to NOWHERE')).text, /don’t know an L4 or L5 point/); assert.match((await tell('move hub to OTHER-1')).text, /OTHER-1-L4/); assert.match((await tell('move hub to OTHER-3-L4')).text, /OTHER-3-L4/);
  const f = await tell('move hub to TESTA'); assert.match(f.text, /TESTA-2-L4/); assert.doesNotMatch(f.text, /folded|Ward/); await tell('move hub to TESTA', true); await u.until(() => u.planner.p.hubMove === null); assert.deepEqual(u.moves(), [HUB + ' travel TESTA-2-L4', HUB + ' activate']);
  const o = world(); o.w.dev = o.w.dev.filter(d => d.device_code !== PL); Object.assign(o.dev(HA), { attached_to_device_code: null }); await o.tell('move hub to OTHER', true); await o.until(() => o.dev(HUB).status === 'compacted'); await o.advance(); assert.match((await o.planner.snapshot()).hubMove.text, /waits for a free Surge Plate/); assert.equal(o.planner.hasWork, false); assert.equal(o.planner.p.failures, 0);
  const l = world({ last: false }); await l.tell('move hub to OTHER', true); await l.until(() => l.planner.p.hubMove === null); assert.deepEqual(l.moves(), [...OUTBOUND.filter((_, i) => i !== 1), ...SWITCH_ON], 'a free plate stays where it is afterwards');
  const c = world(); await c.tell('move hub to OTHER', true); await c.until(() => c.dev(HUB).status === 'unfurling'); await c.tell('cancel hub move'); await c.until(() => c.planner.p.hubMove === null); assert.equal(c.dev(HA).attached_to_device_code, PL); assert.equal(c.dev(HUB).status === 'active', false); assert.equal(c.dev(WA).status, 'warding');
});
