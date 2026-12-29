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
import { emptiest, knownStars, sky, posts, lookAround, nextSearch } from '../observatory.js';
import { isFreeText } from '../advisor.js';

const B = 'TESTA-BELT-1', FB = 'OTHER-BELT-1', L4 = 'OTHER-3-L4', L5 = 'OTHER-3-L5', A = 'AAAA0001', SHIP = '5A1B0001', HUB = '5B0B0001', PL = 'B1A70001', HA = 'AA010001', RE = 'FE1A0001', OB = '0B5E0001', WA = 'A4D00001', HOUR = 3600000, FLIGHT = 250000, FOLD = 4.8 * HOUR;
function world({ hub = true, last = true, telescope = false, dense = [] } = {}) {
  const w = { t: Date.parse('2026-01-01T10:00:00Z'), post: [], supplies: { [B]: { structural: 9000 } }, refused: {}, lost: null, status: {} };
  const d = (device_code, device_type, x = {}) => ({ device_code, device_type, replicant_code: A, status: 'idle', location: B, stowed_in_device_code: null, attached_to_device_code: null, operational_capacity: 100, features: [], in_control_range: true, ...x }), dev = c => w.dev.find(x => x.device_code === c);
  w.fresh = () => w.dev.push(d(HUB, 'system_hub', { features: ['cruise', 'cradle', 'relay', 'modular'] }));
  w.dev = [d(SHIP, 'heaven_vessel', { features: ['print', 'cruise', 'surge', 'cradle'] }), d(PL, 'surge_plate', { features: ['surge', 'cruise', 'attach', 'stow'], attach_capacity: 1, attached_devices: last ? [{ device_code: HA, device_type: 'transport_hauler' }] : [] }), d(HA, 'transport_hauler', { features: ['cruise', 'transport'], cargo_capacity: 80, cargo_used: 0, attached_to_device_code: last ? PL : null }), d(RE, 'ftl_relay', { location: L4, status: 'relaying' }), d(WA, 'system_ward', { location: 'OTHER-OORT', status: 'warding' })]; if (hub) w.fresh(); w.newTelescope = () => w.dev.push(d(OB, 'galactic_observatory', { features: ['cruise', 'prospect', 'census', 'modular'] })); if (telescope) w.newTelescope(); w.dense = dense; w.searched = [];
  const POS = { TESTA: [0, 0, 0], OTHER: [5, 0, 0], NEAR: [-4, 1, 0], FAR: [-6, 0, 2] }; w.stars = Object.entries(POS).map(([designation, [x, y, z]]) => ({ designation, position: { x, y, z }, explored: true }));
  const finishAll = () => { for (const x of w.dev) { if (x.travel && Date.parse(x.travel.arrives_at) <= w.t) { x.location = x.travel.destination; delete x.travel; } if (x.finished && x.finished.until <= w.t) { x.status = x.finished.status; if (x.finished.event) u.sp.applyEvent({ id: 'e' + w.t, created_at: new Date(w.t).toISOString(), device_code: x.device_code, ...x.finished.event }); delete x.finished; } } };
  const system = (star, belt, n) => ({ system_scanned: true, entry_point: star + '-' + n + '-L4', star: { designation: star }, planets: [1, n].map(i => ({ designation: star + '-' + i, type: 'ocean', orbital_distance_au: i, scanned: true, moon_count: 0 })), asteroid_belt: { belts: [{ designation: belt, resources: { structural: 'high' } }] } });
  const get = async p => {
    finishAll(); if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicant_cooperation: 'individual', replicants: [{ replicant_code: A, current_star: 'TESTA' }] };
    if (p === '/blueprints') return { blueprints: [{ device_type: 'system_hub', print_time: 57600, resources: { structural: 3000 } }, { device_type: 'empty_replicant_matrix', print_time: 14400, resources: { conductive: 400 } }, { device_type: 'autofactory', print_time: 9999, resources: { conductive: 200 } }] };
    if (p.startsWith('/inventory')) return { locations: Object.entries(w.supplies).map(([location, items]) => ({ location, items: { ...items } })) }; if (p === '/tutorials') return { tutorials: [] }; if (p.startsWith('/replicants/' + A + '/stars')) return { stars: structuredClone(w.stars), replicant_position: { x: 0, y: 0, z: 0 } };
    if (p === '/locations/TESTA') return system('TESTA', B, 2); if (p === '/locations/OTHER') return system('OTHER', FB, 3); if (/BELT/.test(p)) return { resource_sites: [] };
    if (p.startsWith('/devices?')) return { devices: structuredClone(w.dev.map(({ finished, ...x }) => ({ ...x, status: w.status[x.status] || x.status }))) }; if (p === '/replicants/' + A) return { name: 'T-1', location: B, hosted_device_code: SHIP, printing: null, print_queue: [] };
    throw Object.assign(new Error('Not found ' + p), { status: 404 });
  };
  const post = async (p, b) => {
    finishAll(); const x = dev(p.split('/').pop()), refused = t => { throw new Error(t); }; w.post.push([x.device_code, b.command, b.destination || b.device || null]); if (w.refused[b.command]) refused(w.refused[b.command]);
    const slow = (status, afterwards) => { x.status = status; x.finished = { status: afterwards, until: w.t + FOLD }; return { status, completes_at: new Date(w.t + FOLD).toISOString() }; }; let r = {};
    if (x.travel) refused('Device is travelling'); if (x.finished) refused('Device is busy');
    if (b.command === 'compact') { if (!/^(system_hub|galactic_observatory)$/.test(x.device_type) || x.status === 'compacted') refused('Cannot compact'); r = slow('compacting', 'compacted'); }
    if (b.command === 'unfurl') { if (x.status !== 'compacted' || x.attached_to_device_code) refused('Cannot unfurl'); r = slow('unfurling', 'idle'); }
    if (b.command === 'attach') { const y = dev(b.device); if (x.attached_devices.length >= x.attach_capacity) refused('No capacity'); if (y.location !== x.location || y.travel) refused('Not at the same location'); if (/^(system_hub|galactic_observatory)$/.test(y.device_type) && y.status !== 'compacted') refused('Too large, compact first'); x.attached_devices.push({ device_code: b.device, device_type: y.device_type }); y.attached_to_device_code = x.device_code; }
    if (b.command === 'detach') { for (const y of x.attached_devices) dev(y.device_code).attached_to_device_code = null; x.attached_devices = []; }
    if (b.command === 'travel') { if (x.attached_to_device_code) refused('Attached'); if (M.starOf(b.destination) !== M.starOf(x.location) && !x.features.includes('surge')) refused('No surge drive'); for (const y of [x, ...(x.attached_devices || []).map(q => dev(q.device_code))]) y.travel = { destination: b.destination, arrives_at: new Date(w.t + FLIGHT).toISOString() }; }
    if (b.command === 'prospect') { // dense stars refuse, each star answers only once
      const star = M.starOf(x.location), no = (error, detail) => { throw Object.assign(new Error(error), { status: 400, detail }); }; if (x.status !== 'idle' || x.attached_to_device_code) no('Device is not ready'); if (w.dense.includes(star)) no('No new stars visible from this location', { neighbours: 22, outward_neighbours: 14, expected: 16.8 }); if (w.searched.includes(star)) no('Already prospected');
      w.searched.push(star); w.direction = b.direction; x.status = 'prospecting'; x.finished = { status: 'idle', until: w.t + 2 * HOUR, event: { event: 'prospect.completed', category: 'prospect', payload: { origin: star, stars_generated: 2, stars: ['NEW' + star, 'NEXT' + star] } } }; return { status: 'prospecting', completes_at: new Date(w.t + 2 * HOUR).toISOString() };
    }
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
  const z = world(); z.planner.p.shop = { lift: PL }; await z.tell('move hub to OTHER', true); await z.until(() => z.dev(HUB).status === 'compacted'); await z.advance(); assert.match((await z.planner.snapshot()).hubMove.text, /waits for a free Surge Plate/, 'the only one is away for the shopping at Sol');
  const o = world(); o.w.dev = o.w.dev.filter(d => d.device_code !== PL); Object.assign(o.dev(HA), { attached_to_device_code: null }); await o.tell('move hub to OTHER', true); await o.until(() => o.dev(HUB).status === 'compacted'); await o.advance(); assert.match((await o.planner.snapshot()).hubMove.text, /waits for a free Surge Plate/); assert.equal(o.planner.hasWork, false); assert.equal(o.planner.p.failures, 0);
  const l = world({ last: false }); await l.tell('move hub to OTHER', true); await l.until(() => l.planner.p.hubMove === null); assert.deepEqual(l.moves(), [...OUTBOUND.filter((_, i) => i !== 1), ...SWITCH_ON], 'a free plate stays where it is afterwards');
  const c = world(); await c.tell('move hub to OTHER', true); await c.until(() => c.dev(HUB).status === 'unfurling'); await c.tell('cancel hub move'); await c.until(() => c.planner.p.hubMove === null); assert.equal(c.dev(HA).attached_to_device_code, PL); assert.equal(c.dev(HUB).status === 'active', false); assert.equal(c.dev(WA).status, 'warding');
});

const SKY = [OB + ' prospect', OB + ' compact', PL + ' detach', PL + ' attach ' + OB, PL + ' travel ' + L5, PL + ' detach', OB + ' unfurl', OB + ' prospect'];
test('observatory: searches at home, flies folded to the foothold, searches there, and the plate gets its transporter back', async () => {
  const u = world({ hub: false, telescope: true }), { w, tell, dev } = u, f = await tell('move observatory to OTHER'); assert.equal(f.question, 'Move the Observatory'); assert.match(f.text, /looks for new stars from TESTA first\. Then a Surge Plate takes it to OTHER-3-L5, where it looks again\..* 2\.4 h each/); assert.equal(w.post.length, 0);
  assert.match((await tell('move the Galactic Observatory to OTHER and look for new stars', true)).text, /Now: look for new stars from TESTA/); await u.advance(); assert.match((await tell('plan')).text, /Galactic Observatory to OTHER-3-L5: looks for new stars from TESTA until/); assert.equal(u.planner.hasWork, true);
  await u.until(() => u.planner.p.observatory === null); assert.deepEqual(u.moves().filter(x => !RETURN.includes(x)), SKY); assert.deepEqual(u.moves().filter(x => RETURN.includes(x)), RETURN); assert.deepEqual([dev(OB).location, dev(OB).status, dev(HA).attached_to_device_code, dev(WA).status], [L5, 'idle', PL, 'warding']);
  assert.match(u.text(), /found 2 new stars from TESTA: NEWTESTA, NEXTTESTA/); assert.match(u.text(), /found 2 new stars from OTHER: NEWOTHER, NEXTOTHER/); assert.ok(w.direction[0] > 0, 'away from the known stars'); assert.doesNotMatch(u.text(), /problem/); const n = w.post.length; for (let i = 0; i < 5; i++) await u.advance(); assert.equal(w.post.length, n); assert.equal((await u.planner.snapshot()).observatory, null);
});
test('observatory: a refused search costs nothing, waiting for the print and for the foothold, restarts and lost replies', async () => {
  const u = world({ hub: false, dense: ['TESTA'] }), { w, tell, dev } = u; assert.match((await tell('move observatory to OTHER')).text, /no Galactic Observatory yet/); Object.assign(u.planner.p, { on: true, place: B, prints: ['galactic_observatory'] }); await tell('move observatory to OTHER', true); assert.match((await u.planner.snapshot()).observatory.text, /waits until it is printed/); assert.equal(u.planner.hasWork, false);
  u.planner.p.prints = []; dev(RE).status = 'inactive'; w.newTelescope(); await u.advance(); assert.match(u.text(), /can’t find new stars from TESTA: No new stars visible from this location \(14 known stars in that direction, 22 in all, 16\.8 expected\)/); await u.advance(); assert.match((await u.planner.snapshot()).observatory.text, /waits until OTHER has a running FTL Relay/); assert.ok(!u.moves().includes(OB + ' compact'));
  dev(RE).status = 'relaying'; for (let i = 0; i < 1500 && u.planner.p.observatory; i++) { await u.advance(); u.restart(); } assert.equal(u.planner.p.observatory, null); assert.equal(dev(OB).location, L5); assert.deepEqual(w.searched, ['OTHER']);
  for (const c of ['compact', 'attach', 'travel', 'detach', 'unfurl']) { const x = world({ hub: false, telescope: true, dense: ['TESTA'] }); x.w.lost = c; await x.tell('move observatory to OTHER', true); await x.until(() => x.planner.p.observatory === null, 60000, 1500); assert.deepEqual([x.dev(OB).location, x.w.searched, x.dev(HA).attached_to_device_code], [L5, ['OTHER'], PL], c); }
});
test('observatory: only searching, calling it off, no foothold, both large devices share one plate', async () => {
  const u = world({ hub: false, telescope: true }), { tell, w } = u; assert.equal((await tell('look for new stars')).question, 'Start the search'); await tell('look for new stars', true); await u.until(() => u.planner.p.observatory === null); assert.deepEqual(u.moves(), [OB + ' prospect']); assert.match((await tell('cancel observatory')).text, /No order/);
  await tell('move observatory to OTHER', true); assert.match((await tell('cancel observatory')).text, /stays where it is/); await u.advance(); assert.equal(w.post.length, 1); u.dev(RE).status = 'inactive'; await u.advance(); assert.match((await tell('move observatory to OTHER')).text, /no foothold of yours/); u.planner.p.foothold = { star: 'OTHER', point: L4, kit: {}, visited: [], since: w.t }; assert.match((await tell('move observatory to OTHER')).text, /OTHER-3-L5/);
  const v = world({ telescope: true, dense: ['TESTA'] }); await v.tell('move hub to OTHER', true); await v.tell('move observatory to OTHER', true); await v.until(() => !v.planner.p.hubMove && !v.planner.p.observatory, 60000, 2000); assert.deepEqual([v.dev(HUB).status, v.dev(OB).location, v.dev(HA).attached_to_device_code, v.w.searched], ['active', L5, PL, ['OTHER']]); assert.doesNotMatch(v.text(), /problem/);
  assert.equal(isFreeText('move the observatory to OTHER and look for new stars there'), false);
});
test('the emptiest direction faces away from the known stars', () => {
  const p = (x, y, z) => ({ x, y, z }), v = emptiest(p(0, 0, 0), [p(5, 0, 0), p(4, 1, 0), p(4, -1, 1)]); assert.equal(v.known, 0); assert.ok(v.direction[0] < -.9); assert.equal(emptiest(p(0, 0, 0), []), null);
});

// --- Automation “auto observatory” ---
const idle = u => { Object.assign(u.planner.p, { on: true, place: B, replicant: A }); u.planner.p.auto = { observatory: true }; };
test('auto observatory: an idle one searches where it stands, moves on to the next foothold, searches there and then rests', async () => {
  const u = world({ hub: false, telescope: true }), { w, tell, dev } = u; idle(u); await u.advance(); assert.equal(u.planner.p.observatory, null, 'not in the first moment'); await u.until(() => u.planner.p.observatory); assert.match((await tell('observatory')).text, /Galactic Observatory 0B5E0001 at TESTA-BELT-1: looks for new stars from TESTA until 12:03\.\nEmptiest sky among your other footholds: OTHER \(0 known/);
  await u.until(() => (u.planner.p.watched || {}).OTHER, 60000, 1500); assert.deepEqual(w.searched, ['TESTA', 'OTHER']); assert.equal(dev(OB).location, L5); assert.equal(dev(HA).attached_to_device_code, PL, 'the plate has its transporter back'); const n = w.post.length; for (let i = 0; i < 30; i++) await u.advance(); assert.equal(w.post.length, n, 'each star only once'); assert.equal(u.planner.p.observatory, null);
  const r = (await tell('observatory')).text; assert.match(r, /at OTHER-3-L5: has searched from every foothold with an empty sky/); assert.match(r, /Searched from: TESTA \(2 new stars\), OTHER \(2 new stars\)/); assert.match(u.text(), /moves to OTHER-3-L5 to look for new stars there/); assert.doesNotMatch(u.text(), /problem|You ordered/); assert.equal(u.planner.sp.d.plan.watched.OTHER.found, 2);
});
test('auto observatory: left out, refused and cancelled', async () => {
  const u = world({ hub: false, telescope: true, dense: ['OTHER'] }), { w, tell, dev } = u; idle(u); assert.match((await tell('skip NOWHERE with the observatory')).text, /don’t know the star NOWHERE/); assert.match((await tell('skip TESTA with the observatory')).text, /won’t be sent to TESTA by itself/); assert.equal(isFreeText('skip TESTA, OTHER and NEAR with the galactic observatory'), false);
  await u.until(() => (u.planner.p.watched || {}).OTHER, 60000, 1500); assert.deepEqual(w.searched, []); assert.match(u.planner.p.watched.OTHER.refused, /No new stars/); assert.equal(dev(OB).location, L5); const n = w.post.length; for (let i = 0; i < 30; i++) await u.advance(); assert.equal(w.post.length, n); assert.match((await tell('observatory')).text, /TESTA \(left out\), OTHER \(refused\)/);
  const v = world({ hub: false, telescope: true }); idle(v); await v.until(() => v.planner.p.observatory); assert.match((await v.tell('cancel observatory')).text, /The automation for it is off now, type “auto observatory on”/); assert.equal(v.planner.p.auto.observatory, false); for (let i = 0; i < 10; i++) await v.advance(); assert.equal(v.planner.p.observatory, null); assert.match((await v.tell('auto observatory on')).text, /^On: Whenever your Galactic Observatory has nothing to do/); await v.until(() => v.planner.p.observatory);
});
test('auto observatory: goes where fewest stars are known, not where too many are, and last where an asteroid is about to hit', () => {
  const at = (x, y = 0, z = 0) => ({ x, y, z }), list = (o, extra = []) => new Map([...Object.entries(o), ...extra].map(([star, position]) => [star, { star, position }])), relay = star => ({ device_type: 'ftl_relay', status: 'relaying', location: star + '-1-L4' }), s = { devices: ['EDGE', 'MIDDLE'].map(relay), remote: [relay('SEEN')] };
  const crowd = [...Array(60)].map((_, i) => { const y = 1 - 2 * (i + .5) / 60, r = Math.sqrt(1 - y * y), w = i * 2.399963; return ['C' + i, at(Math.cos(w) * r * 6, y * 6, Math.sin(w) * r * 6)]; }), stars = list({ MIDDLE: at(0), EDGE: at(9), SEEN: at(-9), SOL: at(28000) }, crowd);
  assert.deepEqual(posts({ watched: { SEEN: { t: 1 } } }, s, stars).map(x => x.star), ['EDGE']); assert.ok(sky('EDGE', stars).direction[0] > .8, 'away from the crowd, and Sol does not count'); assert.equal(sky('EDGE', stars).known, 0); assert.ok(sky('MIDDLE', stars).known > 20); assert.equal(sky('UNKNOWN', stars), null);
  assert.deepEqual(posts({ divert: { star: 'EDGE' } }, s, stars).map(x => x.star), ['SEEN', 'EDGE']);
});
test('observatory: the star list comes from a replicant nearby, not from one at the other end of the galaxy', async () => {
  const pos = { HERE: 0, FAR: 28000 }, responses = Object.fromEntries(Object.entries(pos).map(([n, x]) => ['/locations/' + n, { t: 1, data: { system_scanned: true, star: { designation: n, position: { x, y: 0, z: 0 } }, planets: [] } }])), asked = [], sp = { d: { responses }, get: async p => { asked.push(p); responses[p] = { t: 2, data: { stars: [{ designation: 'NEW', position: { x: 3, y: 0, z: 0 } }] } }; } }, unit = (code, location, type) => ({ code, rep: { location }, host: type ? { device_type: type } : null });
  const l = await lookAround(sp, { all: [unit('AA', 'FAR-1', 'heaven_vessel'), unit('BB', 'HERE-1', 'system_hub'), unit('CC', 'HERE-2', 'heaven_vessel')] }, 'HERE'); assert.deepEqual(asked, ['/replicants/CC/stars?per_page=50']); assert.ok(l.has('NEW')); assert.equal(knownStars(responses).get('HERE').explored, true);
  await lookAround(sp, { all: [unit('AA', 'FAR-1', 'heaven_vessel')] }, 'HERE'); assert.equal(asked.length, 1);
});
test('auto observatory: Propulsors for an asteroid get the Surge Plate first', () => {
  const s = { devices: [{ device_code: OB, device_type: 'galactic_observatory', status: 'compacted', location: 'TESTA-1-L5' }, { device_code: PL, device_type: 'surge_plate', status: 'idle', location: B, features: ['surge', 'attach'] }], remote: [{ device_type: 'ftl_relay', status: 'relaying', location: L4 }], E: { rep: { name: 'T-1' } } }, now = 1e12, p = { observatory: { kind: 'galactic_observatory', goal: L5, hub: OB, searched: { TESTA: {} }, auto: true }, delivery: { what: 'propulsor', goal: 'NEAR-OBJ-1', until: now + HOUR, open: { propulsor: 1 } }, pinned: {}, freight: {} };
  assert.match(nextSearch(p, s, now).text, /waits until the Propulsors for NEAR-OBJ-1 are on their way/); p.delivery.until = now + 9 * HOUR; assert.match(nextSearch(p, s, now).text, /bring Surge Plate/); p.delivery.until = now + HOUR; p.observatory.auto = false; assert.match(nextSearch(p, s, now).text, /bring Surge Plate/);
});
