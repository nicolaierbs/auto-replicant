// Diverting an asteroid: a vessel scans for the blueprint, Propulsors get printed first and brought there, are switched on, more if the measured thrust is too weak, and all but one come home
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../store.js';
import { Planner } from '../planner.js';
import { runCommand } from '../commands.js';
import { isFreeText } from '../advisor.js';
import { nextDivert } from '../divert.js';
import { pilot, seekStatus, queueStatus } from '../next-foothold.js';

const B = 'TESTA-BELT-1', O = 'TESTA-OBJ-1', G = 'TESTA-2', A = 'AAAA0001', TWO = 'AAAA0002', SHIP = '5A1B0001', NEW = '5A1B0002', FA = 'FAC00001', PL = 'B1A70001', HA = 'AA010001', HOUR = 3600000, MIN = 60000, T = 'propulsor';
// The replicant of the plan is far away. unlocks: which scan brings the blueprint, empty (a vessel nobody lives in), host (only with a replicant aboard) or never
function world({ unlocks = 'empty', cruise = false, known = false, vessel = false, thrust = 4, eta = 30, stock = 9000, prints = ['empty_replicant_matrix'] } = {}) {
  const w = { t: Date.parse('2026-01-01T10:00:00Z'), post: [], stock, refused: {}, known, lost: [], reads: 0, serial: 0, thrust }, iso = t => new Date(t).toISOString();
  const d = (device_code, device_type, x = {}) => ({ device_code, device_type, replicant_code: A, status: 'idle', location: B, stowed_in_device_code: null, attached_to_device_code: null, operational_capacity: 100, features: [], in_control_range: true, created_at: iso(w.t), ...x }), dev = c => w.dev.find(x => x.device_code === c);
  const VESSEL = ['surge', 'cruise', 'system_scan', 'mine', 'cradle', 'print'], newVessel = () => w.dev.push(d(NEW, 'heaven_vessel', { features: VESSEL, print_queue: [], shows: w.t + (w.lag || 0) }));
  w.rock = { designation: O, object_type: 'incoming_asteroid', status: 'active', impact_target: G, impact_eta: iso(w.t + eta * HOUR), impact_likelihood: 100, required_strength: 72, current_thrust_per_hour: 0, active_propulsors: 0 };
  w.dev = [d(SHIP, 'heaven_vessel', { features: VESSEL, location: null, status: 'travelling', in_control_range: false, travel: { destination: 'FAR', arrives_at: iso(w.t + 90 * HOUR) }, hosting_replicant: { replicant_code: A } }), d(FA, 'autofactory', { features: ['cruise', 'print', 'modular'], print_queue: [] }), d('FE1A0001', 'ftl_relay', { location: G + '-L4', status: 'relaying' }),
    d(PL, 'surge_plate', { features: ['surge', 'cruise', 'attach', 'stow'], attach_capacity: 1, attached_devices: [{ device_code: HA, device_type: 'transport_hauler' }] }), d(HA, 'transport_hauler', { features: ['cruise', 'transport'], cargo_capacity: 80, cargo_used: 0, attached_to_device_code: PL })];
  if (vessel) newVessel(); else dev(FA).printing = { device_type: 'heaven_vessel', started_at: iso(w.t - HOUR), completes_at: iso(w.t + HOUR) };
  const TIME = { empty_replicant_matrix: 4 * HOUR, [T]: 20 * MIN }, COST = { empty_replicant_matrix: 400, [T]: 150 };
  const event = (name, payload, code) => u.sp.applyEvent({ id: 'e' + ++w.serial, event: name, created_at: iso(w.t), device_code: code, payload });
  const begin = x => { const type = (x.print_queue || [])[0]; if (!type || x.printing || w.stock < COST[type]) return; x.print_queue.shift(); w.stock -= COST[type]; x.printing = { device_type: type, started_at: iso(w.t), completes_at: iso(w.t + TIME[type]) }; x.status = 'printing (' + type + ')'; };
  const pass = () => { // the server's side of time
    const on = w.dev.filter(x => x.device_type === T && x.location === O && x.status === 'thrusting'), h = (w.t - (w.last || w.t)) / HOUR; w.last = w.t;
    Object.assign(w.rock, { active_propulsors: on.length, current_thrust_per_hour: on.length * w.thrust }); w.rock.impact_likelihood = Math.max(w.floor || 0, w.rock.impact_likelihood - on.length * w.thrust * h / 72 * 100);
    if (!w.rock.impact_likelihood && w.rock.status === 'active') { w.rock.status = 'off_target'; if (w.stops) for (const x of w.dev) if (x.device_type === T && x.location === O) x.status = 'idle'; event('system.object_off_target', { object_designation: O }); }
    if (!w.gone && w.t >= Date.parse(w.rock.impact_eta) + (w.overdue || 0) * HOUR) { w.gone = true; w.lost = w.dev.filter(x => x.location === O).map(x => x.device_code); w.dev = w.dev.filter(x => x.location !== O); if (!w.silent) event(w.rock.status === 'active' && w.rock.impact_likelihood > 1 ? 'system.object_impacted' : 'system.object_diverted', { object_designation: O, impact_target: G }); }
    for (const x of [...w.dev]) {
      if (x.travel && Date.parse(x.travel.arrives_at) <= w.t) { x.location = x.travel.destination; delete x.travel; if (x.status === 'travelling') x.status = 'idle'; }
      if (x.printing && Date.parse(x.printing.completes_at) <= w.t) { const type = x.printing.device_type; delete x.printing; x.status = 'idle'; if (type === 'heaven_vessel') newVessel(); else w.dev.push(d((type === T ? 'BB00000' : 'CC00000') + ++w.serial, type, { location: x.location, features: type === T ? ['stow', 'thrust', ...(cruise ? ['cruise'] : [])] : ['stow'] })); event('print.completed', { device_type: type }, x.device_code); }
      if (x.print_queue) begin(x);
    }
  };
  const system = () => ({ system_scanned: true, entry_point: G + '-L4', star: { designation: 'TESTA' }, system_objects: w.gone ? [] : [{ ...w.rock }], planets: [1, 2].map(i => ({ designation: 'TESTA-' + i, type: 'ocean', orbital_distance_au: i, scanned: true, moon_count: 0 })), asteroid_belt: { belts: [{ designation: B, resources: { structural: 'high' } }] } });
  const plans = () => [{ device_type: 'heaven_vessel', print_time: 28800, resources: { structural: 2000 } }, { device_type: 'empty_replicant_matrix', print_time: 14400, resources: { structural: 400 } }, ...(w.known ? [{ device_type: T, print_time: 1200, resources: { structural: 150 }, features: ['stow', ...(cruise ? ['cruise'] : [])] }] : [])];
  const get = async p => {
    pass(); if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicant_cooperation: 'shared', replicants: [{ replicant_code: A, current_star: 'FAR' }] };
    if (p === '/blueprints') return { blueprints: plans() }; if (p.startsWith('/inventory')) return { locations: [{ location: B, items: { structural: w.stock } }] }; if (p === '/tutorials') return { tutorials: [] }; if (p.includes('/stars')) return { stars: [] };
    if (p === '/locations/TESTA') return system(); if (p === '/locations/' + O) { w.reads++; if (w.gone) throw Object.assign(new Error('Not found'), { status: 404 }); return { location: O, location_type: 'object', object: { ...w.rock }, resource_sites: [] }; } if (/BELT/.test(p)) return { resource_sites: [] }; if (/^\/locations\/\w+$/.test(p)) return { system_scanned: false };
    if (p.startsWith('/devices?')) return { devices: structuredClone(w.dev.filter(x => !(w.t < (x.shows || 0))).map(x => w.mute && x.status === 'thrusting' ? { ...x, status: 'idle' } : x)) }; if (p === '/replicants/' + A) { const v = dev(SHIP); return { name: 'T-1', location: v.travel ? null : v.location, hosted_device_code: SHIP, travel: v.travel, printing: v.printing || null, print_queue: v.print_queue || [] }; }
    throw Object.assign(new Error('Not found ' + p), { status: 404 });
  };
  const post = async (p, b) => {
    pass(); const [, kind, c, verb] = p.split('/'), x = kind === 'devices' ? dev(c) : w.dev.find(y => (y.hosting_replicant || {}).replicant_code === c), what = verb === 'print' ? 'enqueue_print' : b.command || verb, no = t => { throw Object.assign(new Error(t), { status: 400 }); }; w.post.push([x.device_code, what, b.destination || b.device || b.device_type || null].filter(Boolean).join(' '));
    if (w.refused[what + ' ' + x.device_code] || w.refused[what]) no('Not possible: ' + what); if (x.travel) no('Device is travelling');
    if (/scan$/.test(what)) { if (unlocks === 'empty' || (unlocks === 'host' && x.hosting_replicant)) { w.known = true; if (!w.quiet) event('blueprint.unlocked', { device_type: T }); } return system(); }
    if (what === 'enqueue_print') { if (!plans().some(q => q.device_type === b.device_type)) no('Unknown blueprint'); x.print_queue.push(b.device_type); begin(x); }
    if (what === 'dequeue_print') x.print_queue.splice(b.index, 1);
    if (what === 'attach') { const y = dev(b.device); if (x.attached_devices.length) no('No capacity'); if (y.location !== x.location) no('Not at the same location'); if (y.status === 'thrusting') no('Switch it off first'); x.attached_devices.push({ device_code: y.device_code, device_type: y.device_type }); y.attached_to_device_code = x.device_code; }
    if (what === 'detach') { for (const y of x.attached_devices) dev(y.device_code).attached_to_device_code = null; x.attached_devices = []; }
    if (what === 'travel') { if (!x.features.includes('cruise')) no('No drive'); if (x.attached_to_device_code) no('Attached'); for (const y of [x, ...(x.attached_devices || []).map(q => dev(q.device_code))]) { y.travel = { destination: b.destination, arrives_at: iso(w.t + 4 * MIN) }; y.status = 'travelling'; } }
    if (what === 'activate') { if (x.device_type !== T || x.location !== O || x.attached_to_device_code) no('Nothing to push here'); if (x.status === 'thrusting') no('Already active'); x.status = 'thrusting'; }
    if (what === 'deactivate' && w.stops && x.status === 'idle') throw Object.assign(new Error('Nothing to deactivate'), { status: 400 }); if (what === 'deactivate') x.status = 'idle'; if (w.lose === what) { w.lose = null; throw new Error('timeout'); } return {};
  };
  const sp = new Store({ get, post, stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'divert-')), 'state.json'), () => w.t); sp.live = true; let planner = new Planner(sp);
  const setUp = () => { planner.p.auto = {}; planner.p.minimum = {}; }; setUp(); Object.assign(planner.p, { on: true, place: B, replicant: A, prints: [...prints] });
  const u = { w, sp, dev, get planner() { return planner; }, restart: () => { planner = new Planner(sp); setUp(); }, tell: (t, ok) => runCommand(t, { sp, planner, ok }), advance: async (ms = MIN) => { w.t += ms; for (const a of Object.values(sp.d.responses)) if (a.kind !== 'blueprints' && a.kind !== 'place') a.t = 0; await planner.tick(); }, text: () => planner.p.log.map(l => l.text).join('\n') };
  u.until = async (f, n = 4000, ms = MIN) => { for (let i = 0; i < n && !f(); i++) await u.advance(ms); assert.ok(f(), 'not reached: ' + JSON.stringify(w.post.slice(-8)) + ' ' + planner.p.log.slice(0, 4).map(l => l.text).join(' | ')); };
  u.times = x => w.post.filter(y => y.includes(x)).length; u.at = place => w.dev.filter(x => x.device_type === T && x.location === place); return u;
}

test('divert: the new vessel scans as soon as it is printed, the matrix waits for that, then Propulsors get printed first, fly on a plate and push', async () => {
  const u = world(), { w, tell } = u; await tell('plan'); assert.match((await tell('recommendations')).text, /TESTA-OBJ-1, is on its way to TESTA-2.*may unlock them.*lasting mining bonus/);
  const r = await tell('divert testa-obj-1'); assert.match(r.text, /TESTA-OBJ-1 hits TESTA-2 on Friday at 16:00\. You can’t print Propulsors yet.*4 get printed first.*waits for a vessel to scan TESTA.*new HEAVEN Vessel does it as soon as it is printed/); assert.ok(!r.question);
  assert.match((await tell('plan')).text, /Divert TESTA-OBJ-1 from TESTA-2: waits for a vessel/); assert.ok(!/OBJ/.test((await tell('recommendations')).text), 'it is ordered already'); await u.advance(); assert.equal(w.post.length, 0);
  await u.until(() => w.known); assert.equal(w.post[0], NEW + ' system_scan'); assert.equal(w.post.length, 1, 'the Autofactory waits for the scan'); await u.until(() => u.times('enqueue_print') >= 2);
  assert.deepEqual(w.post.slice(1, 3).sort(), [FA + ' enqueue_print propulsor', NEW + ' enqueue_print propulsor'].sort()); assert.equal(u.times('empty_replicant_matrix'), 0); assert.match(u.text(), /Propulsors can be printed now/);
  await u.until(() => u.at(O).some(x => x.status === 'thrusting')); assert.equal(u.planner.hasWork, true); const first = w.t;
  await u.until(() => u.at(O).filter(x => x.status === 'thrusting').length === 4); assert.equal(u.times('enqueue_print propulsor'), 4); assert.ok(w.t - first < 2 * HOUR); assert.match((await u.planner.snapshot()).divert.text, /^4 Propulsors push, it hits TESTA-2 with \d+%$/); assert.equal(u.times('activate'), 4); assert.ok(u.times(FA + ' enqueue_print empty_replicant_matrix') === 1, 'afterwards the matrix');
  await u.until(() => u.planner.p.divert === null); assert.match(u.text(), /TESTA-OBJ-1 is off its course, TESTA-2 is safe/); await u.until(() => u.at(B).length === 3); await u.until(() => w.gone); assert.equal(w.lost.length, 1); assert.ok(w.lost[0].startsWith('BB'));
  await u.advance(); assert.equal(u.dev(HA).attached_to_device_code, PL, 'the plate carries its transporter again'); assert.equal(u.dev(NEW).location, B); assert.deepEqual([u.planner.p.delivery, u.planner.p.deliveries], [null, []]);
  const n = w.post.length; for (let i = 0; i < 20; i++) await u.advance(); assert.equal(w.post.length, n); assert.ok(w.reads < 200, 'asked ' + w.reads + ' times');
});
test('divert: Propulsors with a drive fly by themselves and need no plate', async () => {
  const u = world({ cruise: true }), { w, tell } = u; await tell('plan'); await tell('divert the asteroid with 3 propulsors'); await u.until(() => u.at(O).filter(x => x.status === 'thrusting').length === 3); assert.equal(u.times(PL), 0); assert.equal(u.planner.p.delivery, null);
  await u.until(() => u.planner.p.divert === null); assert.equal(u.at(B).length + w.dev.filter(x => x.device_type === T && x.travel).length, 2); await u.until(() => w.gone); assert.equal(w.lost.length, 1); assert.equal(u.times(PL), 0);
});
test('divert: if an empty vessel does not count, a replicant in it scans again. Each only once', async () => {
  const u = world({ unlocks: 'host' }), { w, tell } = u; await tell('plan'); u.planner.p.clone = { goal: null, want: 'heaven_vessel', since: w.t }; await tell('divert the asteroid'); await u.until(() => u.times('system_scan') === 1); await u.until(() => /unlocked no Propulsors/.test(u.text()));
  await u.advance(); await u.advance(); assert.equal(u.times(FA + ' enqueue_print empty_replicant_matrix'), 1, 'the matrix goes on'); assert.match((await u.planner.snapshot()).divert.text, /unlocked no Propulsors, a replicant in the new vessel tries again/); for (let i = 0; i < 30; i++) await u.advance(); assert.equal(w.post.filter(x => /scan/.test(x)).length, 1);
  u.dev(NEW).hosting_replicant = { replicant_code: TWO }; u.planner.p.clone = null; await u.until(() => w.known); assert.equal(w.post.at(-1), NEW + ' scan'); await u.until(() => u.at(O).some(x => x.status === 'thrusting'));
});
test('divert: without a blueprint it ends in time and says so, a refused scan does not hold up the printer', async () => {
  const u = world({ unlocks: 'never', eta: 8 }), { w, tell } = u; await tell('plan'); await tell('divert the asteroid'); await u.until(() => u.planner.p.divert === null); assert.match(u.text(), /TESTA-OBJ-1 can’t be diverted: there is no blueprint/); assert.ok(Date.parse(w.rock.impact_eta) - w.t < 3 * HOUR && Date.parse(w.rock.impact_eta) - w.t > 2.9 * HOUR); assert.equal(u.times(T), 0);
  const v = world({ vessel: true }); v.w.refused.system_scan = true; await v.tell('plan'); await v.tell('divert the asteroid'); await v.until(() => v.times(FA + ' enqueue_print') === 1, 15); assert.equal(v.times('system_scan'), 3); for (let i = 0; i < 10; i++) await v.advance(); assert.equal(v.times('system_scan'), 3); assert.equal(v.planner.p.on, true);
});
test('divert: weak Propulsors get reinforcement, but a fixed number stays, and the list does not wait for material', async () => {
  const u = world({ known: true, vessel: true, thrust: 1 }), { w, tell } = u; await tell('plan'); await tell('divert the asteroid'); assert.equal(u.times('scan'), 0); await u.until(() => u.planner.p.divert.count > 4); assert.match(u.text(), /TESTA-OBJ-1 needs [5-9] Propulsors/); await u.until(() => u.planner.p.divert === null); assert.match(u.text(), /is safe/); assert.ok(u.times('enqueue_print propulsor') <= 10);
  const v = world({ known: true, vessel: true, thrust: 1 }); await v.tell('plan'); await v.tell('divert the asteroid with 2 propulsors'); await v.until(() => v.w.gone); assert.equal(v.times('enqueue_print propulsor'), 2); await v.advance(); assert.equal(v.planner.p.divert, null); assert.match(v.text(), /TESTA-OBJ-1 has hit TESTA-2/);
  const m = world({ known: true, vessel: true, stock: 700, prints: [] }); await m.tell('plan'); await m.tell('divert the asteroid with 9 propulsors'); await m.advance(); assert.equal(m.planner.p.prints.filter(t => t === T).length + m.times('enqueue_print') >= 4, true); await m.until(() => m.times('enqueue_print') === 4); for (let i = 0; i < 200; i++) await m.advance(); assert.ok(!m.planner.p.prints.includes(T), 'nothing that the stock can’t pay for'); assert.equal(m.times('enqueue_print'), 4);
  const n = world({ known: true, vessel: true, stock: 0, prints: [] }); await n.tell('plan'); await n.tell('divert the asteroid'); await n.advance(); await n.advance(); assert.equal(n.planner.p.prints.filter(t => t === T).length, 1, 'the first one is ordered in any case');
});
test('divert: nothing flies there in the last hour, a loaded plate turns round, and the list is cleared', async () => {
  const u = world({ known: true, vessel: true, eta: 3.2 }), { w, tell } = u; await tell('plan'); await tell('divert the asteroid'); await u.until(() => w.dev.some(x => x.device_type === T && x.attached_to_device_code === PL)); u.planner.p.prints.unshift(T); w.t = Date.parse(w.rock.impact_eta) - HOUR; for (const x of w.dev) if (x.travel) x.travel.arrives_at = new Date(w.t + 4 * MIN).toISOString();
  const n = w.post.length; await u.until(() => w.gone); assert.ok(!w.post.slice(n).some(x => x === PL + ' travel ' + O)); assert.ok(!u.planner.p.prints.includes(T)); assert.ok(!w.lost.includes(PL), 'the plate is saved'); await u.until(() => u.planner.p.divert === null && !u.planner.p.delivery); assert.equal(u.dev(PL).location, B);
});
test('divert: calling it off, by name of the delivery too, other asteroids, and unknown ones', async () => {
  const u = world({ known: true, vessel: true }), { w, tell } = u; await tell('plan'); assert.match((await tell('cancel divert')).text, /No asteroid is being diverted/); assert.match((await tell('divert TESTA-OBJ-7')).text, /No asteroid TESTA-OBJ-7/); await tell('divert the asteroid'); await u.until(() => w.dev.some(x => x.device_type === T && x.travel)); assert.match((await tell('cancel divert')).text, /TESTA-OBJ-1 is called off/); assert.equal(u.planner.p.divert, null); assert.ok(!u.planner.p.prints.includes(T));
  await u.until(() => !u.planner.p.delivery && u.dev(HA).attached_to_device_code === PL, 60); assert.equal(u.at(O).length, 0);
  const v = world({ known: true, vessel: true }); await v.tell('plan'); await v.tell('divert the asteroid'); await v.until(() => v.planner.p.delivery); assert.match((await v.tell('deliveries')).text, /Propulsors for TESTA-OBJ-1/); await v.tell('cancel delivery to ' + O); assert.equal(v.planner.p.divert, null); await v.until(() => !v.planner.p.delivery, 60);
  const o = world({ known: true, vessel: true }); await o.tell('plan'); for (const x of o.w.dev) x.in_control_range = false; o.w.t += 6 * MIN; assert.match((await o.tell('divert the asteroid')).text, /can’t reach|out of range|No asteroid/i); assert.equal(o.planner.p.divert, null);
  for (const t of ['divert HALPLON-OBJ-1', 'divert the asteroid with 6 propulsors', 'cancel divert']) assert.equal(isFreeText(t), false, t);
});
test('divert: restarts, lost replies and a refusing vessel do no harm', async () => {
  for (const lose of [null, 'system_scan', 'enqueue_print', 'attach', 'travel', 'detach', 'activate', 'deactivate']) {
    const u = world(), { w, tell } = u; w.lose = lose; await tell('plan'); await tell('divert the asteroid'); for (let i = 0; i < 1800 && u.planner.p.divert; i++) { await u.advance(); if (!lose) u.restart(); } assert.equal(u.planner.p.divert, null, lose || 'restart'); assert.equal(w.rock.status, 'off_target', lose || 'restart'); assert.ok(u.times('enqueue_print propulsor') <= 5, lose + ' ' + u.times('enqueue_print propulsor')); assert.ok(!w.gone);
  }
  const q = world(); q.w.quiet = true; await q.tell('plan'); await q.tell('divert the asteroid'); await q.until(() => q.times('enqueue_print propulsor') >= 2, 70); assert.equal(q.times('empty_replicant_matrix'), 0, 'the list of blueprints is read again even without an event'); assert.match(q.text(), /Propulsors can be printed now/);
  const v = world(); v.w.refused['enqueue_print ' + NEW] = true; await v.tell('plan'); await v.tell('divert the asteroid'); await v.until(() => v.planner.p.divert === null); assert.equal(v.times(NEW + ' enqueue_print'), 3); assert.equal(v.w.rock.status, 'off_target'); assert.equal(v.times(FA + ' enqueue_print propulsor'), 4);
  const g = world({ known: true, vessel: true, eta: 5 }); g.w.silent = true; await g.tell('plan'); await g.tell('divert the asteroid with 1 propulsor'); await g.until(() => g.w.gone); await g.until(() => g.planner.p.divert === null, 40); assert.match(g.text(), /no longer in TESTA/);
});
test('divert: a vessel that shows up late, one strong Propulsor, an asteroid that is gone early, and a server that calls a running Propulsor idle', async () => {
  const u = world(); u.w.lag = 2 * MIN; await u.tell('plan'); await u.tell('divert the asteroid'); await u.until(() => u.times('enqueue_print') >= 2); assert.equal(u.times('empty_replicant_matrix'), 0, 'the Autofactory waits until the new vessel is listed');
  const v = world({ thrust: 200 }); await v.tell('plan'); await v.tell('divert the asteroid'); await v.until(() => v.planner.p.divert === null); assert.ok(v.at(O).length <= 2); assert.ok(!v.planner.p.prints.includes(T)); const n = v.w.post.length; await v.until(() => v.w.gone); assert.ok(!v.w.post.slice(n).some(x => x === PL + ' travel ' + O && v.at(O).length > 1)); assert.ok(v.w.lost.length <= 1, 'lost ' + v.w.lost); assert.equal(v.dev(PL).location, B);
  const g = world({ known: true, vessel: true }); await g.tell('plan'); await g.tell('divert the asteroid'); await g.until(() => g.times('activate') === 1); g.w.gone = true; await g.until(() => g.planner.p.divert === null, 45); assert.match(g.text(), /no longer in TESTA/);
  const m = world({ known: true, vessel: true, cruise: true, prints: [] }); m.w.mute = true; await m.tell('plan'); await m.tell('divert the asteroid with 2 propulsors'); await m.until(() => m.at(O).filter(x => x.status === 'thrusting').length === 2); for (let i = 0; i < 60; i++) await m.advance(); assert.ok(m.times('activate') <= 2 + 2 * 7, m.times('activate') + ' times'); assert.equal(m.planner.hasWork, true, 'the Mac stays awake while they push'); await m.until(() => m.planner.p.divert === null); assert.match(m.text(), /is safe/);
});
test('divert: in the last hour the list is cleared for those with a drive too, and in another system only a plate takes them there', async () => {
  const u = world({ known: true, vessel: true, cruise: true, eta: 5, stock: 0, prints: [] }); await u.tell('plan'); await u.tell('divert the asteroid'); await u.until(() => u.planner.p.prints.includes(T)); u.w.t = Date.parse(u.w.rock.impact_eta) - HOUR; await u.advance(); assert.ok(!u.w.gone && !u.planner.p.prints.includes(T)); assert.match((await u.planner.snapshot()).divert.text, /no Propulsor pushes yet, too late for more/);
  const p = { place: B, prints: [], deliveries: [], pinned: {}, divert: { object: 'OTHER-OBJ-1', target: 'OTHER-2', star: 'OTHER', eta: 30 * HOUR, count: 1, tries: [] } }, s = { devices: [{ device_code: 'BB1', device_type: T, features: ['cruise', 'stow'], status: 'idle', location: B, in_control_range: true }], remote: [], running: [], costs: { [T]: { structural: 1 } }, stock: { structural: 9 }, duration: {}, here: B };
  assert.deepEqual(nextDivert(p, s, 0).waiting, ['BB1']); Object.assign(p.divert, { star: 'TESTA', object: O }); assert.deepEqual(nextDivert(p, s, 0).act[1], { command: 'travel', destination: O });
  p.divert.status = 'off_target'; p.delivery = { star: O, goal: O, home: B, what: T, open: { [T]: 2 } }; assert.equal(nextDivert(p, s, 0).recall, true, 'off its course, so nothing more is brought');
});
test('divert: the vessel that prints Propulsors is not sent off for the copy meanwhile', async () => {
  const { nextCopy } = await import('../replicate.js'), dev = (device_code, device_type, x) => ({ device_code, device_type, location: B, status: 'idle', features: [], stowed_devices: [], ...x }), hub = dev(NEW, 'heaven_vessel'), m = dev('CC1', 'empty_replicant_matrix'), two = { code: TWO, rep: { name: 'T-2', location: G + '-L5', hosted_device_code: 'HUB' } }, E = { code: A, rep: { name: 'T-1', location: null, travel: {}, hosted_device_code: SHIP } };
  const s = { E, all: [E, two], here: B, place: null, L: { account: { replicant_cooperation: 'shared' } }, devices: [hub, m, dev('MM2', 'replicant_matrix', { stowed_in_device_code: 'HUB', location: null })], remote: [] }, p = { place: B, clone: { goal: null, want: 'heaven_vessel' } };
  assert.equal(nextCopy(p, s).act, 'stow'); hub.printing = { device_type: T }; assert.equal(nextCopy(p, s).act, null);
});
test('divert: a likelihood that stays at 1% is enough. All but one come home, that one pushes on, and the order ends with the report', async () => {
  for (const cruise of [true, false]) {
    const u = world({ known: true, vessel: true, cruise }), { w, tell } = u; w.floor = 1; await tell('plan'); await tell('divert the asteroid'); await u.until(() => u.planner.p.divert.likelihood === 1); await u.until(() => u.at(B).length === 3); assert.ok(!w.gone);
    assert.equal(u.at(O).filter(x => x.status === 'thrusting').length, 1); assert.match((await u.planner.snapshot()).divert.text, /^only 1% likely to hit TESTA-2 now, one Propulsor keeps pushing$/); const n = w.post.length; await u.until(() => w.gone); assert.ok(!w.post.slice(n).some(x => /travel TESTA-OBJ-1|activate|propulsor/.test(x)), 'nothing goes back');
    await u.advance(); assert.equal(u.planner.p.divert, null); assert.match(u.text(), /TESTA-OBJ-1 has missed TESTA-2, it was diverted/); assert.equal(w.lost.length, 1);
  }
  const p = { place: B, prints: [T], deliveries: [], pinned: {}, divert: { object: O, target: G, star: 'TESTA', eta: 30 * HOUR, count: 2, tries: [], likelihood: 1 } }, dev = (device_code, status, location) => ({ device_code, device_type: T, features: ['cruise', 'stow'], status, location, in_control_range: true }), s = { devices: [dev('BB1', 'idle', O), dev('BB2', 'thrusting', O), dev('BB3', 'idle', B)], remote: [], running: [], costs: { [T]: { structural: 1 } }, stock: { structural: 9 }, duration: {}, here: B };
  assert.equal(nextDivert(p, s, 0).recall, true, 'nothing more gets printed'); p.prints = []; assert.deepEqual(nextDivert(p, s, 0).act.slice(0, 2), ['BB1', { command: 'travel', destination: B }], 'the one that pushes stays');
  s.devices = [dev('BB1', 'idle', O)]; assert.equal(nextDivert(p, s, 0).act[1].command, 'activate', 'one pushes in any case'); s.devices = []; assert.match(nextDivert(p, s, 0).text, /^only 1% likely/); p.divert.likelihood = 1.5; assert.equal(nextDivert(p, s, 0).order, 2, 'it goes on if the likelihood rises again'); p.divert.likelihood = null; assert.equal(nextDivert(p, s, 0).order, 2);
});
test('divert: an asteroid that strikes hours after its time is followed until the end, but no longer than two days, and nothing flies there', async () => {
  const u = world({ known: true, vessel: true, thrust: .1, eta: 6 }), { w, tell } = u; w.overdue = 18.5; await tell('plan'); await tell('divert the asteroid with 1 propulsor'); await u.until(() => w.t > Date.parse(w.rock.impact_eta) + HOUR); assert.match((await u.planner.snapshot()).divert.text, /^1 Propulsor pushes, it hits TESTA-2 with 9\d%, the impact is overdue$/); assert.ok(!/no longer/.test(u.text())); const n = w.post.length;
  await u.until(() => w.gone); await u.advance(); assert.equal(u.planner.p.divert, null); assert.match(u.text(), /TESTA-OBJ-1 has hit TESTA-2/); assert.equal(w.post.length, n);
  const v = world({ known: true, vessel: true, thrust: .1, eta: 6 }); v.w.overdue = 999; await v.tell('plan'); await v.tell('divert the asteroid with 1 propulsor'); await v.until(() => v.planner.p.divert === null, 900, 5 * MIN); assert.match(v.text(), /TESTA-OBJ-1 is two days overdue/); assert.ok(v.w.t - Date.parse(v.w.rock.impact_eta) < 49 * HOUR);
});
test('divert: the replicant of the plan comes home while the Autofactory is busy: it scans at once, prints the Propulsors itself, and stays until they are out', async () => {
  for (const cruise of [true, false]) {
    const u = world({ unlocks: 'host', cruise }), { w, tell } = u, ship = u.dev(SHIP), iso = t => new Date(t).toISOString(), home = w.t + HOUR; ship.travel = { destination: B, arrives_at: iso(home) }; ship.print_queue = []; ship.in_control_range = true; u.dev(FA).printing.completes_at = iso(w.t + 5 * HOUR);
    await tell('plan'); Object.assign(u.planner.p, { clone: { goal: null, want: 'heaven_vessel', since: w.t }, nextFoothold: { kit: '', since: w.t, auto: true } }); await tell('divert the asteroid'); await u.until(() => w.post.length > 0);
    assert.equal(w.post[0], SHIP + ' scan'); assert.ok(w.t - home < 5 * MIN, 'scans on arrival'); await u.until(() => u.at(O).some(x => x.status === 'thrusting')); assert.ok(w.t - home < HOUR, 'pushes within the hour, was ' + (w.t - home) / MIN); assert.equal(w.post.filter(x => x === SHIP + ' enqueue_print propulsor').length >= 1, true);
    await u.until(() => u.at(O).filter(x => x.status === 'thrusting').length === 4); assert.ok(w.t - home < 3 * HOUR, 'took ' + (w.t - home) / MIN); assert.equal(u.dev(SHIP).location, B, 'it does not leave'); assert.ok(!w.post.some(x => x.startsWith(SHIP + ' travel')));
    await u.until(() => u.planner.p.divert === null); assert.match(u.text(), /is safe/);
  }
});
test('divert: a foothold waits until the scan is over and all Propulsors are printed, also with another vessel, but not without a blueprint', async () => {
  const u = world({ unlocks: 'host' }), { w, tell } = u, ship = u.dev(SHIP), iso = t => new Date(t).toISOString(), home = w.t + HOUR; ship.travel = { destination: B, arrives_at: iso(home) }; ship.print_queue = []; ship.in_control_range = true; u.dev(FA).printing.completes_at = iso(w.t + 5 * HOUR); await tell('plan'); await tell('divert the asteroid');
  const free = async () => { const s = await u.planner.state(); return s.place === B && !!pilot(u.planner.p, s); }, made = () => w.dev.filter(x => x.device_type === T).length; let checked = 0; while (made() < 4) { await u.advance(); if (made() < 4) assert.equal(await free(), false, made() + ' printed'); if (w.t > home) checked++; assert.ok(checked < 300); } await u.advance(); assert.equal(await free(), true);
  const E = { code: A, rep: { name: 'T-1', location: B, hosted_device_code: SHIP } }, two = { code: TWO, rep: { name: 'T-2', location: B, hosted_device_code: NEW }, host: { device_code: NEW, device_type: 'heaven_vessel' } }, v = { device_code: SHIP, device_type: 'heaven_vessel', features: ['system_scan'], location: B, status: 'idle', hosting_replicant: { replicant_code: A } };
  const s = { now: 0, E, all: [E, two], here: B, L: { account: { replicant_cooperation: 'shared' } }, devices: [v], remote: [], costs: {} }, k = { object: O, star: 'TESTA', target: G, eta: 30 * HOUR, count: 4, tries: [], status: 'active', likelihood: 100 }, p = { place: B, divert: k, footholdQueue: [{ star: 'ANNA' }] };
  const waits = text => { assert.equal(pilot(p, s), null, text); assert.match(queueStatus(p, s)[0].text, /^waits for the Propulsors against TESTA-OBJ-1$/); assert.match(seekStatus({ ...p, footholdQueue: [], nextFoothold: {} }, s, {}), /^waits for the Propulsors/); };
  waits('a vessel is about to scan'); k.tries = [SHIP + ' with ' + A]; assert.equal(pilot(p, s), two, 'the scan brought nothing, so nothing holds it'); k.look = 1; waits('the scan is running'); k.look = null; s.costs = { [T]: { structural: 1 } }; waits('nothing printed yet'); k.likelihood = 1; assert.equal(pilot(p, s), two); k.likelihood = 100; k.status = 'off_target'; assert.equal(pilot(p, s), two); k.status = 'active'; k.eta = HOUR; assert.equal(pilot(p, s), two, 'too late to print any'); p.divert = null; assert.equal(pilot(p, s), two); assert.match(queueStatus(p, s)[0].text, /^is next/);
});
test('divert: a server that switches the Propulsors off itself does not keep them out there', async () => {
  const u = world(), { w, tell, until, times } = u; w.stops = true; await tell('plan'); await tell('divert the asteroid'); await until(() => u.planner.p.divert === null, 4000); assert.equal(u.planner.p.divert, null); assert.equal(w.rock.status, 'off_target');
  for (let i = 0; i < 400 && w.dev.filter(d => d.device_type === T && d.location === B).length < 3; i++) await u.advance(); assert.equal(w.dev.filter(d => d.device_type === T && d.location === O).length, 1, 'one stays, the others come home'); assert.equal(w.dev.filter(d => d.device_type === T && d.location === B).length, 3);
});

test('divert: a Cargo Vessel prints along, but not while several Propulsors wait for it to fly them to another system', async () => {
  const E = { rep: {}, code: A }, at = n => ({ now: 0, here: 'HOME-BELT-1', costs: { [T]: { structural: 1 } }, duration: { [T]: 60 }, stock: { structural: 99 }, running: [], all: [E], E, remote: [], printer: [{ code: FA, factory: true, printJob: { device_type: T }, waitingPrints: [] }], devices: [{ device_code: 'CA', device_type: 'cargo_vessel', status: 'idle', location: 'HOME-BELT-1', features: ['print', 'cradle'] }, ...Array.from({ length: n }, (_, i) => ({ device_code: 'P' + i, device_type: T, status: 'idle', location: 'HOME-BELT-1', features: ['cruise'], delivery: O }))] });
  const p = { place: 'HOME-BELT-1', prints: [T], printer: {}, pinned: {}, divert: { object: O, star: 'TESTA', target: G, eta: 5 * HOUR, count: 1, tries: [], status: 'active', likelihood: 100 } };
  assert.equal(nextDivert(p, at(1), 0).act[0], 'CA'); assert.ok(!nextDivert(p, at(2), 0).act);
  const last = at(1); last.devices.push({ device_code: 'IN', device_type: T, status: 'stowed', location: null, stowed_in_device_code: 'CA', features: ['cruise'] }); assert.ok(!nextDivert(p, last, 0).act, 'the last one is just being loaded'); assert.ok(!nextDivert({ ...p, delivery: { goal: O, carrier: 'CA', open: { [T]: 1 } } }, at(1), 0).act, 'it is about to fly');
  // one that stays at an asteroid already off its course does not count for this one
  const s = at(0); s.devices.push({ device_code: 'OLD', device_type: T, status: 'idle', location: 'HOME-OBJ-1', features: ['cruise'] }); assert.equal(nextDivert({ ...p, prints: [] }, s, 0).order, 1);
});
test('switching on a Propulsor only makes the asteroid out of date, not every known place', async () => {
  const u = world({ known: true, vessel: true, cruise: true, prints: [] }), r = u.sp.d.responses, far = Array.from({ length: 20 }, (_, i) => '/locations/FARA-' + (i + 1)), act = u.sp.act.bind(u.sp), seen = [];
  u.sp.act = async (method, path, body, reason) => { if ((body || {}).command === 'activate') for (const p of far) r[p] = { kind: 'place', t: 7, data: {} }; return act(method, path, body, reason); };
  const tick = u.planner.tick.bind(u.planner); u.planner.tick = async () => { const n = u.times('activate'); await tick(); if (u.times('activate') > n) seen.push([far.filter(p => r[p].t !== 7).length, r['/locations/' + O].t]); };
  await u.tell('plan'); await u.tell('divert the asteroid with 2 propulsors'); await u.until(() => u.times('activate') === 2); assert.ok(seen.length); assert.deepEqual(seen.filter(x => x[0]), [], 'the others stay as fresh as they were'); assert.ok(seen.every(x => x[1] === 0), 'the asteroid is looked at again');
});
