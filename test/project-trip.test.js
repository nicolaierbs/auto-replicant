// Tests for the order that changes the megastructure the account works on (project-trip.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { goTrip, tripCommand, tripStatus, siteIn, isTrip } from '../project-trip.js';
import { isProject, title, TEXT } from '../megastructure.js';
import { isFreeText } from '../advisor.js';

const HOME = 'HOME-BELT-1', POST = 'LAMA-OORT', SITE = 'BOOP-OBJ-1', ME = '11111111', FOUR = '44444444', SEVEN = '77777777', SIX = '66666666', OLD = 'DC000003', NEW = 'DC000001', star = o => String(o || '').split('-')[0], iso = t => new Date(t).toISOString();
const fail = (status, text) => { throw Object.assign(new Error(text), { status }); };
const MAIL = s => 'Volunteer registration confirmed. You have been assigned to the project.\n\nConstruction site: ' + s + ' system. Travel there to review construction plans.\n\n- Keeper';

// Three beacons at LAMA, the account is signed up for the third, and a site at BOOP that only a scan there shows
function world(x = {}) {
  const w = { t: Date.parse('2026-01-02T10:00:00Z'), post: [], at: HOME, flight: null, scanned: false, lose: 0, mail: [{ message_type: 'story', created_at: '2026-01-01T10:00:00Z', body: MAIL('ANNA') }], names: 'BOOP', ...x };
  w.comments = { [NEW]: [{ replicant_name: 'Keeper', comment: 'Half and half.', index: 0 }], [OLD]: [{ replicant_name: 'Keeper', comment: 'Mostly conventional.', index: 0 }, { replicant_name: 'X', comment: 'We are in.', index: 1 }, { replicant_name: 'T-1', comment: 'Count me in.', index: 2 }], ...x.comments };
  const lost = () => { if (w.lose-- > 0) fail(504, 'timeout'); }, take = n => Object.fromEntries(Object.entries(n).map(([k, v]) => [k, { required: v, current: 0, remaining: v, complete: false }]));
  const get = async p => {
    const b = p.match(/^\/devices\/(DC\w+)$/); if (b) { if (w.flight || star(w.at) !== 'LAMA' || w.hidden === b[1]) fail(403, 'Not your device'); return { comments: structuredClone(w.comments[b[1]]) }; }
    if (p.startsWith('/messages')) return { messages: w.mail }; if (/\/stars\//.test(p)) return /BOOP|ANNA/.test(p) ? { star: {} } : fail(404, 'Star not found');
    if (p === '/locations/BOOP') return w.scanned ? { system_scanned: true, system_objects: [{ designation: 'BOOP-OBJ-2', object_type: 'asteroid' }, { location: SITE, object_type: 'megastructure' }] } : { system_scanned: false };
    if (p === '/locations/' + SITE) return { megastructure: { title: 'Stabiliser', progress_percentage: 45.2, requirements: take(w.needs || { harmonic_emitter: 20, resonance_array: 9, hull_plate: 30 }) } }; return p.startsWith('/locations/') ? {} : fail(404, p);
  };
  const act = async (method, path, b) => {
    const [, , code, what, i] = path.split('/'), fly = b.destination; if (fly) { assert.ok(!w.flight); w.post.push(fly); w.flight = { destination: fly, arrives_at: iso(w.t + 60000) }; return {}; }
    if (what === 'scan') { w.post.push('scan'); w.scanned ||= w.at === 'BOOP'; return {}; } assert.equal(w.at, POST);
    if (method === 'DELETE') { w.post.push('delete ' + code + ' ' + i); if (w.keeps) fail(403, 'Not your comment'); w.comments[code].splice(i, 1); w.comments[code].forEach((c, n) => { c.index = n; }); lost(); return {}; }
    assert.equal(b.command, 'comment'); w.post.push('comment ' + code); if (w.shut === code) fail(400, 'Comments are closed'); w.comments[code].push({ replicant_name: 'T-7', comment: b.message, index: w.comments[code].length }); lost();
    if (w.names) w.mail = [{ message_type: 'story', created_at: iso(w.t), body: MAIL(w.names) }, ...w.mail]; return {};
  };
  const sp = { d: { responses: {} }, now: () => w.t, save() {}, expire() {}, get, act };
  const list = [[NEW, 'Project signup beacon: Waiolani Habitat Stabiliser - A megastructure in the middle.'], ['DC000002', 'Project signup beacon: Relay. Far out.'], [OLD, 'Project signup beacon: Interface. A megastructure at the edge.']].map(([code, text]) => ({ code, at: POST, text, comments: 1 }));
  const p = { on: true, place: HOME, prints: [], pinned: {}, departures: {}, helps: {}, footholds: [], study: null, gift: null, quest: null, projects: { star: 'LAMA', signed: { code: OLD, title: 'Project signup beacon: Interface. A mega…', text: TEXT, t: 0 }, list } };
  const planner = { p, sp, log: [], decision(t) { this.log.push(t); }, note(t) { this.log.push(t); } }, ship = type => ({ device_type: type, stow_capacity: 50 });
  const state = () => { const E = { code: ME, rep: { name: 'T-1', location: HOME }, host: ship('heaven_vessel') }; return { E, all: [E, { code: FOUR, rep: { name: 'T-4', location: HOME, hosted_device_code: 'CCCCCCCC' }, host: ship('cargo_vessel') }, { code: SEVEN, rep: { name: 'T-7', location: w.flight ? null : w.at, travel: w.flight }, host: ship('heaven_vessel') }], devices: [{ device_code: 'CCCCCCCC', device_type: 'cargo_vessel', stow_capacity: 50 }], remote: [], printer: [], costs: { harmonic_emitter: { conductive: 3500, rares: 1500 }, hull_plate: { structural: 100 } }, duration: { harmonic_emitter: 2400, hull_plate: 600 }, stock: { conductive: 24000, rares: 18000, structural: 9000 }, L: { plans: [{ device_type: 'harmonic_emitter', print_time: 2400 }, { device_type: 'hull_plate', print_time: 600 }] } }; };
  const tell = (text, ok, who) => { const s = state(); return tripCommand(text, { sp, planner, s, who: s.all.find(e => e.rep.name === who) || null, ok }); };
  const run = async (until, rounds = 200) => { for (let i = 0; i < rounds; i++) { if (until()) return; w.t += 20000; if (w.flight && Date.parse(w.flight.arrives_at) <= w.t) { w.at = w.flight.destination; w.flight = null; } if (p.study) await goTrip(planner, state(), w.t).catch(e => { if (!e.status) throw e; }); } assert.fail('not done: ' + w.post.slice(-5) + '\n' + planner.log.join('\n')); };
  return { w, p, planner, tell, run, state, log: planner.log };
}
const mine = w => Object.entries(w.comments).flatMap(([c, l]) => l.filter(x => /^T-/.test(x.replicant_name)).map(() => c));

test('changes the project: the former comment goes, a new one is left, the site is found, and the first devices are ordered', async () => {
  const { w, p, tell, run, state, log } = world(); p.quest = { who: SIX, name: 'T-6', site: 'ANNA-OBJ-1', title: 'Interface', want: ['comms_buffer'], won: ['comms_buffer'], stars: [] };
  const a = await tell('switch to project 1, then T-4 contributes', false, 'T-7'); assert.equal(a.question, 'Switch'); assert.match(a.text, /^T-7 flies to LAMA-OORT, deletes our comment on the beacon of “Interface” and leaves this one on the beacon of “Waiolani Habitat Stabiliser”: “Count me in[^”]*” Every player who comes by can read it.*T-4 brings as many devices as half the stock pays for/); assert.equal(p.study, null); assert.equal(w.post.length, 0, 'nothing without a yes');
  await tell('switch to project 1, then T-4 contributes', true, 'T-7'); assert.ok(isTrip(p)); await run(() => !p.study);
  assert.deepEqual(w.post, [POST, 'delete ' + OLD + ' 2', 'comment ' + NEW, 'BOOP', 'scan', HOME]); assert.deepEqual(mine(w), [NEW]); assert.equal(w.comments[OLD].length, 2, 'the comments of others stay');
  assert.deepEqual([p.projects.signed.title, p.projects.signed.site], ['Waiolani Habitat Stabiliser', SITE]); assert.ok(log.some(t => /The site of “Waiolani Habitat Stabiliser” is BOOP-OBJ-1, 45% done. It still takes 20 Harmonic Emitters, 30 Hull Plates, 9 Resonance Arrays \(blueprint unknown\)/.test(t)), log.join('\n'));
  assert.deepEqual([p.gift.who, p.gift.site, p.gift.type, p.gift.n], [FOUR, SITE, 'harmonic_emitter', 3], 'half the stock'); assert.deepEqual([p.quest.site, p.quest.want, p.quest.won, p.quest.then], [SITE, ['resonance_array'], [], FOUR]); assert.match((await tell('switch to project 1')).text, /signed up for “Waiolani Habitat Stabiliser” already/); void state;
});

test('lost replies delete and post nothing twice', async () => {
  const { w, p, tell, run } = world({ lose: 2 }); await tell('switch to project 1', true); await run(() => !p.study); assert.equal(w.post.filter(x => /delete/.test(x)).length, 1); assert.equal(w.post.filter(x => /comment/.test(x)).length, 1); assert.deepEqual(mine(w), [NEW]); assert.equal(p.gift, null, 'nobody was named to contribute');
});

test('the former sign-up stays as long as the new one is not certain, and comes back if that one refuses', async () => {
  let u = world({ comments: { [NEW]: Array.from({ length: 20 }, (_, index) => ({ replicant_name: 'X', comment: 'y', index })) } }); await u.tell('switch to project 1', true); await u.run(() => !u.p.study); assert.deepEqual(u.w.post, [POST, HOME]); assert.equal(u.p.projects.signed.code, OLD);
  u = world({ hidden: NEW }); await u.tell('switch to project 1', true); await u.run(() => !u.p.study); assert.deepEqual(u.w.post, [POST, HOME]); assert.ok(u.log.some(t => /can’t be read from here/.test(t)));
  u = world({ keeps: true }); await u.tell('switch to project 1', true); await u.run(() => !u.p.study); assert.deepEqual(u.w.post, [POST, ...Array(3).fill('delete ' + OLD + ' 2'), HOME]); assert.equal(u.p.projects.signed.code, OLD); assert.ok(u.log.some(t => /keeps our comment on the beacon of “Interface”: Not your comment/.test(t)), u.log.join('\n'));
  u = world({ shut: NEW }); await u.tell('switch to project 1', true); await u.run(() => !u.p.study); assert.deepEqual(u.w.post, [POST, 'delete ' + OLD + ' 2', ...Array(3).fill('comment ' + NEW), 'comment ' + OLD, HOME]); assert.deepEqual(mine(u.w), [OLD]); assert.equal(u.p.projects.signed.code, OLD); assert.ok(u.log.some(t => /refused the comment: Comments are closed. “Interface” gets its comment back/.test(t)), u.log.join('\n'));
});

test('without a message or a site it comes home, and it can be called off', async () => {
  let u = world({ names: null }); await u.tell('switch to project 1', true); await u.run(() => !u.p.study, 400); assert.deepEqual(u.w.post.slice(-2), ['comment ' + NEW, HOME], 'the message of the former project doesn’t count'); assert.ok(u.log.some(t => /No message has named the construction site/.test(t)));
  u = world({ names: 'ANNA' }); await u.tell('switch to project 1', true); await u.run(() => !u.p.study); assert.deepEqual(u.w.post.slice(-5), ['ANNA', 'scan', 'scan', 'scan', HOME]);
  u = world(); await u.tell('switch to project 1', true); await u.run(() => u.w.flight); assert.match((await u.tell('switch')).text, /T-7 is on its way, next to the project beacons in LAMA/); assert.match((await u.tell('cancel switch')).text, /called off, T-7 comes back to HOME-BELT-1/); await u.run(() => !u.p.study); assert.deepEqual(u.w.post, [POST, HOME]); assert.equal(u.p.projects.signed.code, OLD); void tripStatus;
});

test('who may fly, and what the prompt box takes for the order', async () => {
  const { p, tell } = world(); assert.match((await tell('switch to project 9')).text, /no project 9/); assert.match((await tell('switch to project 3')).text, /signed up for “Interface” already/); assert.match((await tell('change project to habitat stabiliser')).text, /^T-7 flies/); assert.match((await tell('switch to project 1', true, 'T-1')).text, /vessel of the plan stays/); assert.match((await tell('switch to project 1, then T-9 contributes')).text, /no replicant “T-9”/);
  p.hunt = { who: SEVEN }; assert.match((await tell('switch to project 1', true, 'T-7')).text, /another order/); assert.match((await tell('switch to project 1', true)).text, /No other replicant with a HEAVEN Vessel is free/); p.hunt = null; p.study = { name: 'T-5', who: FOUR, q: { star: 'LAB' } }; assert.match((await tell('switch to project 1', true)).text, /T-5 is on another trip/); assert.equal(await tell('research'), null, 'belongs to the research trip');
  for (const x of ['switch to project 1, then Nico-4 contributes', 'Nico-7: switch to project 1, then Nico-4 contributes', 'change the project to DC000001: Hello, we would like to help with this one']) assert.equal(isFreeText(x), false, x); for (const x of ['switch to planet 2', 'change owner of AD4828C7', 'switch off HALPLON']) assert.equal(isProject(x), false, x);
  assert.equal(title({ text: 'Project signup beacon: Waiolani Interface. A megastructure' }), 'Waiolani Interface'); assert.equal(siteIn([{ message_type: 'player', created_at: '2026-01-02T10:00:00Z', body: MAIL('EVIL') }], 0), null); assert.equal(siteIn([{ message_type: 'story', created_at: '2026-01-02T10:00:00Z', body: MAIL('BOOP') }], Date.parse('2026-01-03T10:00:00Z')), null);
});
