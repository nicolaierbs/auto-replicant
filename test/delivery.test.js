// „deliver … to …“: Neu Gedrucktes fliegt an einer Surge Plate zu einem Stützpunkt, der Transporter daran wartet solange
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Speicher } from '../store.js';
import { Planer } from '../planner.js';
import { befehl } from '../commands.js';
import { istFrei } from '../advisor.js';
import { leseLieferung, nochZu, naechsteLieferung, sternName, leseBaken } from '../delivery.js';

const ME = 'AAAAAAAA', SHIP = 'BBBBBBBB', PLATE = 'CCCCCCCC', HAUL = 'DDDDDDDD', B = 'HOME-BELT-1', Z = 'ANNA-BELT-1', iso = t => new Date(t).toISOString(), stern = o => String(o || '').split('-')[0];
const KOST = { survey_drone: [300, { conductive: 30 }], mining_drone: [600, { conductive: 50 }], maintenance_drone: [900, { conductive: 80 }], ftl_beacon: [100, { conductive: 15 }], system_hub: [57600, { conductive: 9000 }], surge_plate: [1200, { conductive: 60 }] };
let nr = 0; const T0 = Date.parse('2026-01-01T10:00:00Z'), geraet = (typ, ort, mehr = {}) => ({ device_code: (0xE0000000 + ++nr).toString(16).toUpperCase(), device_type: typ, status: 'idle', location: ort, stowed_in_device_code: null, attached_to_device_code: null, controller_device_code: null, operational_capacity: 100, replicant_code: ME, features: [], created_at: iso(T0 - 9e7), ...mehr });
function welt({ dev = [], conductive = 5000, plate = 1, lager = {} } = {}) {
  const w = { t: T0, post: [], print: null, wartet: null, lager: { [B]: { structural: 5000, conductive }, ...lager } };
  w.dev = [{ ...geraet('heaven_vessel', B), device_code: SHIP, stow_capacity: 10, stow_used: 0 }, geraet('ftl_relay', 'HOME-2-L4', { status: 'relaying' }), geraet('ftl_relay', 'ANNA-2-L4', { status: 'relaying' }), ...dev];
  if (plate) w.dev.push(geraet(plate > 1 ? 'surge_platform' : 'surge_plate', B, { device_code: PLATE, features: ['surge', 'cruise', 'attach'], attach_capacity: plate, attached_devices: [{ device_code: HAUL, device_type: 'transport_hauler' }] }), geraet('transport_hauler', B, { device_code: HAUL, features: ['cruise', 'transport'], cargo_capacity: 80, cargo_used: 0, attached_to_device_code: PLATE }));
  const dran = t => w.dev.filter(d => d.attached_to_device_code === t.device_code), sys = n => ({ system_scanned: true, star: { designation: n, position: { x: n === 'HOME' ? 0 : 5, y: 0, z: 0 } }, planets: [1, 2].map(i => ({ designation: n + '-' + i, type: 'dwarf', orbital_distance_au: i, scanned: true })), asteroid_belt: { belts: [{ designation: n + '-BELT-1', inner_radius_au: 3, outer_radius_au: 4, resources: { conductive: 'low' } }] }, outer_system: {} });
  const get = async p => {
    if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicants: [{ replicant_code: ME, current_star: 'HOME' }] };
    if (p === '/blueprints') return { blueprints: Object.entries(KOST).map(([device_type, [print_time, resources]]) => ({ device_type, print_time, resources })) };
    if (p.startsWith('/inventory')) return { locations: Object.entries(w.lager).map(([location, items]) => ({ location, items: { ...items } })) };
    if (p === '/tutorials') return { tutorials: [] };
    const o = p.match(/^\/locations\/([^/-]+)$/); if (o) return sys(o[1]);
    if (p === '/locations/HOME-9') throw new Error('Location not found'); if (p.startsWith('/locations/')) return { resource_sites: [] };
    if (p.startsWith('/accounts/events')) { w.asked = (w.asked || 0) + 1; return { events: w.requests || [] }; }
    if (p.startsWith('/devices?')) return { devices: structuredClone(w.dev.map(d => d.features.includes('attach') ? { ...d, attached_devices: dran(d).map(x => ({ device_code: x.device_code, device_type: x.device_type })) } : d)) };
    return { name: 'T-1', location: B, travel: null, hosted_device_code: SHIP, printing: w.print, print_queue: w.wartet ? [{ device_type: w.wartet }] : [] };
  };
  // wie auf dem Server: Ein Druck wartet, bis alles Material da ist
  const anfangen = () => { const typ = w.wartet, [dauer, k] = KOST[typ] || []; if (!typ || w.print || k.conductive > w.lager[B].conductive) return; w.wartet = null; w.print = { device_type: typ, started_at: iso(w.t), completes_at: iso(w.t + dauer * 1000) }; w.lager[B].conductive -= k.conductive; };
  const post = async (p, b) => {
    const [, art, c, was] = p.split('/'), d = art === 'devices' && w.dev.find(x => x.device_code === c); w.post.push([d ? d.device_type : was, b.command || b.device_type, b.destination || (b.device ? w.dev.find(x => x.device_code === b.device).device_type : '')]);
    if (was === 'print') { assert.ok(!w.print && !w.wartet); w.wartet = b.device_type; anfangen(); }
    if (d) {
      assert.ok(!d.travel, d.device_type + ' fliegt schon');
      if (b.command === 'attach') { const x = w.dev.find(q => q.device_code === b.device); assert.equal(x.location, d.location, 'nicht am selben Ort'); assert.ok(!x.attached_to_device_code && !x.travel && !x.mining, 'nicht bereit'); assert.ok(dran(d).length < d.attach_capacity, 'voll'); x.attached_to_device_code = c; }
      if (b.command === 'detach') for (const x of dran(d)) x.attached_to_device_code = null;
      if (b.command === 'travel') { assert.ok(!d.attached_to_device_code, 'hängt an der Plate'); assert.ok(d.features.includes('surge') || stern(d.location) === stern(b.destination), d.device_type + ' hat keinen Surge-Antrieb'); for (const x of [d, ...dran(d)]) Object.assign(x, { travel: { destination: b.destination, arrives_at: iso(w.t + 240000) }, status: 'travelling', location: null }); }
      if (b.command === 'deactivate') Object.assign(d, { status: 'idle', mining: null });
      if (b.command === 'set_directive') Object.assign(d, { status: 'coordinating', ami_directive: { name: b.directive } });
      if (b.command === 'search') Object.assign(d, { status: 'searching', search: { completes_at: iso(w.t + 6e6) } });
      if (b.command === 'start_mining') throw new Error('no active resource sites');
    }
    return {};
  };
  const sp = new Speicher({ get, post, stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'lief-')), 'state.json'), () => w.t); sp.live = true; sp.d.ziel = null;
  const planer = new Planer(sp); Object.assign(planer.p, { ort: B, an: true, auto: {} }); const alt = () => { for (const a of Object.values(sp.d.antworten)) a.t = 0; }, sag = (t, ok) => { alt(); return befehl(t, { sp, planer, ok }); };
  const lauf = async n => { for (let i = 0; i < n; i++) { w.t += 10000; for (const d of w.dev) if (d.travel && Date.parse(d.travel.arrives_at) <= w.t) Object.assign(d, { location: d.travel.destination, travel: null, status: 'idle' }); if (w.print && Date.parse(w.print.completes_at) <= w.t) { w.dev.push(geraet(w.print.device_type, B, { created_at: iso(w.t) })); w.print = null; } anfangen(); alt(); await planer.takt(); } };
  const zuege = () => w.post.filter(x => x[0] !== 'survey_drone' && x[1] !== undefined).map(x => x.filter(Boolean).join(' ')), an = o => w.dev.filter(d => d.location === o && /drone/.test(d.device_type)).map(d => d.device_type).sort();
  return { w, sp, planer, sag, lauf, zuege, an, dev: c => w.dev.find(d => d.device_code === c) };
}
const klage = u => u.planer.p.log.filter(x => /problem/.test(x.text)).map(x => x.text);

test('deliver: druckt an der Basis, fliegt einzeln hin, holt die Plate zurück und hängt den Transporter wieder an', async () => {
  const u = welt({ dev: [geraet('mining_drone', B), geraet('survey_drone', B)] }), { planer, sag, lauf, zuege, an, dev } = u; planer.p.auto = { erkunden: true, versorgen: true, raeumen: true };
  await sag('print mining drone'); await sag('print system hub'); const t = await sag('deliver 1 survey drone and 2 mining drones to anna'); assert.match(t.text, /Surge Plate CCCCCCCC takes 1 Survey Drone and 2 Mining Drones from HOME-BELT-1 to ANNA-BELT-1 as they are printed, one per flight\. 1 of them was on the print list already\. 2 more are on it now\. The transporter on it waits/);
  assert.deepEqual(planer.p.drucke, ['mining_drone', 'survey_drone', 'mining_drone', 'system_hub'], 'vor dem langen Druck'); await lauf(2); const b = await planer.bild(); assert.equal(b.lieferung.stern, 'ANNA'); assert.match(b.lieferung.text, /waits until the next drone is printed, 1 Survey Drone and 2 Mining Drones to go/); const zu = b.stuetzpunkte.find(x => x.stern === 'ANNA'); assert.equal(zu.miner.kommt, 2); assert.equal(zu.zugang, '1 Survey Drone'); assert.equal(dev(HAUL).attached_to_device_code, PLATE, 'bis dahin bleibt der Transporter dran');
  let flug = 0; for (let i = 0; i < 330; i++) { await lauf(1); const m = (await planer.bild()).stuetzpunkte.find(x => x.stern === 'ANNA').miner; assert.equal(m.zahl + m.kommt, 2, 'im Flug nicht doppelt gezählt'); if (m.zahl && u.w.dev.some(d => d.device_type === 'mining_drone' && d.travel)) flug++; } assert.ok(flug); assert.deepEqual(an(Z), ['mining_drone', 'mining_drone', 'survey_drone']); assert.deepEqual(an(B), ['mining_drone', 'survey_drone'], 'was schon da war, bleibt'); assert.equal(planer.p.lieferung, null); assert.equal(dev(HAUL).attached_to_device_code, PLATE); assert.equal(dev(PLATE).location, B); assert.deepEqual(klage(u), []);
  const z = zuege().filter(x => /^surge_plate/.test(x)); assert.deepEqual(z.slice(0, 6), ['surge_plate detach', 'surge_plate attach mining_drone', 'surge_plate travel ' + Z, 'surge_plate detach', 'surge_plate travel ' + B, z[5]]); assert.equal(z.filter(x => x === 'surge_plate travel ' + Z).length, 3); assert.equal(z.at(-1), 'surge_plate attach transport_hauler'); assert.ok(planer.p.log.some(x => /Delivery to ANNA finished: .*2 Mining Drones/.test(x.text)));
});
test('zwischen den Drohnen fährt der Transporter weiter, und eine beladene Plate wird nicht unterbrochen', async () => {
  const u = welt({ conductive: 60, lager: { [Z]: { conductive: 400 } } }), { planer, sag, lauf, zuege, an, dev } = u; planer.p.auto = { versorgen: true }; const g = u.sp.quelle.post; u.sp.quelle.post = async (p, b) => { const r = await g(p, b), d = dev(HAUL); if (b.command === 'collect_resources') { d.cargo_used = b.resources.conductive; u.w.lager[Z].conductive -= d.cargo_used; } if (b.command === 'deposit_resources') { u.w.lager[B].conductive += d.cargo_used; d.cargo_used = 0; } return r; };
  await sag('deliver 2 mining drones to ANNA'); await lauf(420); assert.equal(an(Z).length, 2); assert.equal(planer.p.lieferung, null); assert.ok(zuege().includes('transport_hauler collect_resources')); assert.equal(zuege().filter(x => x === 'transport_hauler collect_resources').length, zuege().filter(x => x === 'transport_hauler deposit_resources').length + (dev(HAUL).cargo_used ? 1 : 0)); assert.deepEqual(klage(u), []);
});
test('ein größerer Träger nimmt mehrere auf einmal', async () => {
  const u = welt({ plate: 4 }), { planer, sag, lauf, zuege, an } = u; await sag('deliver 3 survey drones to ANNA'); planer.p.lieferung.seit -= 1e9; for (let i = 0; i < 3; i++) u.w.dev.push(geraet('survey_drone', B)); planer.p.drucke = []; await lauf(80); assert.equal(an(Z).length, 3); assert.equal(zuege().filter(x => x === 'surge_platform travel ' + Z).length, 1); assert.equal(planer.p.lieferung, null); assert.deepEqual(klage(u), []);
});
test('Abbrechen bringt den Transporter zurück an die Plate, eigenes Steuern beendet den Auftrag', async () => {
  const u = welt(), { planer, sag, lauf, an, dev } = u; await sag('deliver 2 survey drones to ANNA'); await lauf(40); assert.ok(dev(PLATE).travel); assert.match((await sag('cancel delivery')).text, /What is on the way still arrives/); await lauf(60); assert.equal(an(Z).length, 1); assert.equal(planer.p.lieferung, null); assert.equal(dev(HAUL).attached_to_device_code, PLATE);
  await sag('deliver 1 survey drone to ANNA'); planer.p.lieferung.traeger = PLATE; planer.vonHand('/devices/' + PLATE, { command: 'travel', destination: Z }); assert.equal(planer.p.lieferung, null); assert.match((await sag('cancel delivery')).text, /No delivery/);
});
test('eine Maintenance Drone kommt mit, repariert vorher nichts an der Basis und geht am Ziel auf Streife', async () => {
  const u = welt({ dev: [geraet('mining_drone', B, { operational_capacity: 70 })] }), { w, planer, sag, lauf, zuege, dev } = u; assert.match((await sag('Build a maintenance drone and deliver it to Anna')).text, /takes 1 Maintenance Drone from HOME-BELT-1 to ANNA-BELT-1/); planer.p.auto = { reparieren: true }; assert.equal((await planer.bild()).stuetzpunkte.find(x => x.stern === 'ANNA').zugang, '1 Maintenance Drone');
  await lauf(180); const m = w.dev.find(d => d.device_type === 'maintenance_drone'); assert.equal(m.location, Z); assert.equal(m.ami_directive.name, 'patrol'); assert.equal(zuege().filter(x => /^maintenance_drone/.test(x)).length, 1); assert.equal(planer.p.lieferung, null); assert.equal(dev(HAUL).attached_to_device_code, PLATE); assert.deepEqual(klage(u), []);
});
test('ein Transporter, der gerade laden will, wird nicht leer nach Hause geholt', () => {
  const plate = { device_code: PLATE, device_type: 'surge_plate', status: 'idle', location: Z, features: ['surge', 'attach'], attach_capacity: 1, attached_devices: [{ device_code: HAUL }] }, haul = { device_code: HAUL, device_type: 'transport_hauler', status: 'idle', location: Z, features: ['cruise', 'transport'], cargo_used: 0, attached_to_device_code: PLATE }, neu = { device_code: 'E1', device_type: 'mining_drone', status: 'reserved', location: B, features: [], lieferung: 'ANNA' };
  const p = { lieferung: { stern: 'ANNA', ziel: Z, heim: B, offen: { mining_drone: 1 }, geliefert: {}, traeger: null, leihe: [] }, fest: {}, reparaturen: [], fracht: { [HAUL]: { job: 1, l: null } } }, s = { geraete: [plate, haul, neu], fern: [] };
  const n = naechsteLieferung(p, s); assert.equal(n.tun, undefined); assert.match(n.text, /waits until Surge Plate CCCCCCCC is free/); assert.equal(n.traeger, PLATE, 'vorgemerkt');
  p.fracht = {}; assert.deepEqual(naechsteLieferung(p, s).tun.slice(0, 2), [PLATE, { command: 'travel', destination: B }], 'ohne Auftrag kommt er gleich');
});
test('from: vorhandene Drohnen aus einem anderen System, freie zuerst, ohne Druck, neben einer laufenden Lieferung', async () => {
  const C = 'CARLA-BELT-1', baut = { status: 'mining', mining: { resource_type: 'carbon' } }, u = welt({ dev: [geraet('ftl_relay', 'CARLA-2-L4', { status: 'relaying' }), geraet('mining_drone', C, baut), geraet('mining_drone', C), geraet('mining_drone', C, baut), geraet('mining_drone', B)] }), { w, planer, sag, lauf, zuege, an, dev } = u, [m1, m2] = w.dev.filter(d => d.location === C).map(d => d.device_code);
  await sag('deliver 1 survey drone to ANNA'); assert.deepEqual(planer.p.drucke, ['survey_drone']); const t = await sag('Deliver 2 mining drones from Carlo to ANNA'); assert.match(t.text, new RegExp('picks up Mining Drone ' + m2 + ', Mining Drone ' + m1 + ' in CARLA and takes them to ANNA-BELT-1, one per flight')); assert.deepEqual(planer.p.drucke, ['survey_drone'], 'nichts dazu gedruckt'); assert.deepEqual(planer.p.lieferung.offen, { survey_drone: 1, mining_drone: 2 });
  await sag('deliver 1 survey drone to ANNA'); assert.deepEqual(planer.p.drucke, ['survey_drone', 'survey_drone'], 'Ausgesuchte zählen nicht als Druck'); await lauf(330);
  assert.deepEqual(an(Z), ['mining_drone', 'mining_drone', 'survey_drone', 'survey_drone']); assert.equal(an(C).length, 1); assert.equal(an(B).length, 1, 'die an der Basis bleibt'); assert.ok(zuege().includes('mining_drone deactivate')); assert.equal(planer.p.lieferung, null); assert.equal(dev(HAUL).attached_to_device_code, PLATE); assert.equal(dev(PLATE).location, B); assert.deepEqual(klage(u), []);
  assert.match((await sag('deliver 1 survey drone from CARLA to ANNA')).text, /no free Survey Drone in CARLA/); assert.equal(planer.p.lieferung, null); assert.match((await sag('deliver 5 mining drones from CARLA to HOME')).text, /to HOME-BELT-1\. More are not free there/); await lauf(120); assert.equal(an(B).length, 2); assert.equal(planer.p.lieferung, null); assert.deepEqual(klage(u), []);
});
test('from: Abbrechen lässt Ausgesuchte stehen, wo sie sind', async () => {
  const C = 'CARLA-BELT-1', u = welt({ dev: [geraet('ftl_relay', 'CARLA-2-L4', { status: 'relaying' }), geraet('mining_drone', C), geraet('mining_drone', C)] }), { planer, sag, lauf, an, dev } = u; await sag('move 2 mining drones from CARLA to ANNA'); await lauf(4); await sag('cancel delivery'); await lauf(90); assert.equal(an(C).length, 2); assert.equal(planer.p.lieferung, null); assert.equal(dev(HAUL).attached_to_device_code, PLATE); assert.equal(dev(PLATE).location, B);
});
test('rescan planets macht alle bekannten Planeten fällig und wird nicht als Lieferung gelesen', async () => {
  const { sag, planer } = welt(); planer.p.auto = { erkunden: true }; planer.p.scans = { 'HOME-1': { t: 5, stufe: 'none' }, 'HOME-2': { t: 9, stufe: 'intelligent' } }; for (const t of ['rescan planets', 'Scan all planets again']) { planer.p.scans['HOME-1'].t = 5; assert.match((await sag(t)).text, /your 2 known planets again/); assert.equal(planer.p.scans['HOME-1'].t, 0); } planer.p.auto.erkunden = false; assert.match((await sag('rescan planets')).text, /Type “explore on”/);
});
test('beacons go first, share the plate with a running delivery, and the hauler returns to it at the end', async () => {
  const u = welt(), { w, planer, sag, lauf, an, dev } = u, beacons = () => w.dev.filter(d => d.device_type === 'ftl_beacon').map(d => d.location).sort();
  await sag('deliver 3 survey drones to ANNA'); await lauf(40); assert.ok(dev(PLATE).travel, 'the first drone is on its way');
  assert.match((await sag('place FTL Beacons at planet 2 and ANNA-1')).text, /2 FTL Beacons are next on the print list\. A Surge Plate takes them to HOME-2 and ANNA-1/); assert.deepEqual(planer.p.drucke.slice(0, 2), ['ftl_beacon', 'ftl_beacon']); assert.match((await sag('place a beacon at ANNA-1')).text, /ordered already/);
  const b = await planer.bild(); assert.deepEqual(b.lieferungen.map(x => [x.stern, x.bake]), [['ANNA', false], ['HOME-2', true], ['ANNA-1', true]]); let before; for (let i = 0; i < 400 && planer.p.lieferung; i++) { await lauf(1); if (beacons().filter(x => /-[12]$/.test(x)).length === 2) before ??= an(Z).length; }
  assert.ok(before < 3, 'both were set down before the last drone'); assert.deepEqual(beacons(), ['ANNA-1', 'HOME-2']); assert.equal(an(Z).length, 3); assert.equal(planer.p.lieferung, null); assert.deepEqual(planer.p.lieferungen, []); assert.equal(dev(HAUL).attached_to_device_code, PLATE); assert.equal(dev(PLATE).location, B); assert.deepEqual(klage(u), []); assert.match((await sag('place a beacon at ANNA-1')).text, /has a beacon already/);
});
test('with a second Surge Plate the hauler flies on during a delivery', async () => {
  const u = welt(), { w, planer, sag, lauf, zuege, an, dev } = u; await sag('deliver 2 survey drones to ANNA'); await lauf(36); assert.equal(dev(HAUL).attached_to_device_code, null); const two = geraet('surge_plate', B, { features: ['surge', 'cruise', 'attach'], attach_capacity: 1 }); w.dev.push(two); await lauf(3);
  assert.equal(dev(HAUL).attached_to_device_code, two.device_code); assert.equal(planer.p.lieferung.leihe.length, 0); await lauf(120); assert.equal(an(Z).length, 2); assert.equal(planer.p.lieferung, null); assert.equal(dev(HAUL).attached_to_device_code, two.device_code); assert.equal(dev(PLATE).location, B); assert.deepEqual(klage(u), []); assert.equal(zuege().filter(x => x === 'surge_plate attach transport_hauler').length, 1);
});
test('two deliveries at once: only what is missing is printed, and one can be cancelled alone', async () => {
  const { planer, sag, lauf, an } = welt({ dev: [geraet('ftl_relay', 'CARLA-2-L4', { status: 'relaying' })] }); await sag('deliver 2 survey drones to ANNA'); assert.match((await sag('deliver 1 survey drone to CARLA')).text, /delivery to ANNA shares the Surge Plate/); assert.equal(planer.p.drucke.length, 3); await sag('deliver 1 survey drone to CARLA'); assert.equal(planer.p.drucke.length, 4); assert.equal(planer.p.lieferungen.length, 1);
  assert.match((await sag('cancel delivery to Carla')).text, /delivery to CARLA is called off/); assert.equal(planer.p.lieferung.stern, 'ANNA'); assert.equal(planer.p.lieferungen.length, 0); assert.match((await sag('cancel delivery to HOME')).text, /No delivery to HOME/); await sag('deliver 1 survey drone to CARLA'); await lauf(330); assert.equal(an(Z).length, 2); assert.equal(an('CARLA-BELT-1').length, 1); assert.equal(planer.p.lieferung, null);
});
test('a new message makes the plan read the active requests once, but only with a beacon', async () => {
  const u = welt(), { w, planer, sp, lauf } = u, msg = t => { sp.d.ereignisse = [{ event: 'message.new', created_at: iso(t), payload: {} }]; }; w.requests = [{ designation: 'ANNA-1-EVT-002', location: 'ANNA-1', title: 'Seed Shortage', criteria: { devices: [], resources: { carbon: 80 } }, rewards: { resources: { rares: 90 }, xp: 50 } }];
  msg(w.t); await lauf(2); assert.equal(w.asked, undefined); w.dev.push(geraet('ftl_beacon', 'ANNA-1')); await lauf(3); assert.equal(w.asked, 1); assert.deepEqual(planer.p.hilfe['ANNA-1-EVT-002'].braucht, { carbon: 80 }); assert.equal(planer.p.hilfe['ANNA-1-EVT-002'].lohn, '90 Rares and 50 XP'); msg(w.t); await lauf(2); assert.equal(w.asked, 2);
});
test('what counts as a beacon order', async () => {
  assert.deepEqual(leseBaken('Place FTL Beacons at HALPLON-4 and CERKEUS-3'), ['HALPLON-4', 'CERKEUS-3']); assert.deepEqual(leseBaken('print a beacon and deliver it to HALPLON-4'), ['HALPLON-4']); assert.deepEqual(leseBaken('put two beacons at A-1, B-2, and C-3'), ['A-1', 'B-2', 'C-3']); for (const t of ['print ftl beacon', 'deliver 2 mining drones to ANNA', 'why beacon']) assert.equal(leseBaken(t), null, t); assert.equal(istFrei('place FTL beacons at the planets HALPLON-4 and CERKEUS-3 please'), false);
  const { sag, planer } = welt(); assert.match((await sag('place a beacon at ANNA')).text, /not a planet or moon/); assert.match((await sag('place a beacon at CARLA-1')).text, /no FTL Relay of yours in CARLA/); assert.match((await sag('place a beacon at HOME-9')).text, /no place called HOME-9/); assert.equal(planer.p.lieferung, null); assert.deepEqual(planer.p.drucke, []);
});
test('Verstehen und Rückfragen', async () => {
  assert.deepEqual(leseLieferung('At Alubiana, print 3 survey drones and 5 mining dreones'), { was: { survey_drone: 3, mining_drone: 5 }, stern: 'ALUBIANA', druck: true }); assert.deepEqual(leseLieferung('deliver two more survey drones to ANNA').was, { survey_drone: 2 }); assert.deepEqual(leseLieferung('Build a maintenance drone and deliver it to Alubiana'), { was: { maintenance_drone: 1 }, stern: 'ALUBIANA', druck: false }); assert.deepEqual(leseLieferung('deliver 2 mining drones from Cerkus to ALUBIANA'), { was: { mining_drone: 2 }, stern: 'ALUBIANA', von: 'CERKUS', druck: false }); assert.equal(leseLieferung('move 1 survey drone to ALUBIANA from CERKEUS-BELT-1').von, 'CERKEUS'); assert.equal(sternName('Cerkus', ['HALPLON', 'CERKEUS', 'ALUBIANA']), 'CERKEUS'); assert.equal(sternName('ANNE', ['ANNA', 'ANNI']), 'ANNE', 'nicht eindeutig'); for (const t of ['transport 40 conductive from CERKEUS to HALPLON', 'print 3 mining drones', 'bring 40 conductive to ANNA', 'print 2 mining drones on the vessel', 'deliver hub to ANNA']) assert.equal(leseLieferung(t), null, t); assert.equal(istFrei('deliver 3 survey drones and 5 mining drones to ALUBIANA'), false);
  assert.equal(nochZu({ survey_drone: 3, mining_drone: 5, maintenance_drone: 1 }), '3 Survey Drones, 5 Mining Drones and 1 Maintenance Drone'); assert.equal(nochZu({ survey_drone: 1, mining_drone: 0 }), '1 Survey Drone');
  const { sag, planer } = welt(); assert.match((await sag('deliver 2 mining drones to CARLA')).text, /no foothold/); assert.match((await sag('deliver 2 mining drones to HOME')).text, /is your base/); assert.match((await sag('print 2 mining drones and 1 survey drone at HOME')).text, /2 Mining Drones and 1 Survey Drone added/); assert.deepEqual(planer.p.drucke, ['mining_drone', 'mining_drone', 'survey_drone']); assert.equal(planer.p.lieferung, null); assert.match((await welt({ plate: 0 }).sag('deliver 2 mining drones to ANNA')).text, /needs a Surge Plate/);
});
test('Nachschub: eine kleine Ladung fliegt, wenn sie den nächsten Druck möglich macht, sonst erst eine lohnende', async () => {
  const los = async drucke => { const u = welt({ conductive: 20, lager: { [Z]: { conductive: 40 } } }); u.planer.p.auto = { versorgen: true }; u.dev(HAUL).cargo_capacity = 500; u.planer.p.drucke = drucke; await u.lauf(3); assert.deepEqual(klage(u), []); return u.zuege().includes('surge_plate travel ' + Z); };
  assert.equal(await los(['system_hub']), false, '40 von 8980 lohnen den Flug nicht'); assert.equal(await los(['mining_drone', 'system_hub']), true, 'die 30 für die Mining Drone schon');
});
