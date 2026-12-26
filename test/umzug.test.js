// System Hub umsetzen: falten, mit der Surge Plate hinfliegen, entfalten, Ward aus, Hub an. Der Server hier setzt die Regeln der Dokumentation durch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Speicher } from '../speicher.js';
import { Planer } from '../planer.js';
import { befehl } from '../befehle.js';
import * as M from '../leitstand/model.js';

const B = 'TESTA-BELT-1', FB = 'OTHER-BELT-1', L4 = 'OTHER-3-L4', L5 = 'OTHER-3-L5', A = 'AAAA0001', SHIP = '5A1B0001', HUB = '5B0B0001', PL = 'B1A70001', HA = 'AA010001', RE = 'FE1A0001', WA = 'A4D00001', STD = 3600000, FLUG = 250000, FALTEN = 4.8 * STD;
function welt({ hub = true, last = true } = {}) {
  const w = { t: Date.parse('2026-01-01T10:00:00Z'), post: [], vorrat: { [B]: { structural: 9000 } }, nein: {}, verloren: null, status: {} };
  const d = (device_code, device_type, x = {}) => ({ device_code, device_type, replicant_code: A, status: 'idle', location: B, stowed_in_device_code: null, attached_to_device_code: null, operational_capacity: 100, features: [], in_control_range: true, ...x }), dev = c => w.dev.find(x => x.device_code === c);
  w.neu = () => w.dev.push(d(HUB, 'system_hub', { features: ['cruise', 'cradle', 'relay', 'modular'] }));
  w.dev = [d(SHIP, 'heaven_vessel', { features: ['print', 'cruise', 'surge', 'cradle'] }), d(PL, 'surge_plate', { features: ['surge', 'cruise', 'attach', 'stow'], attach_capacity: 1, attached_devices: last ? [{ device_code: HA, device_type: 'transport_hauler' }] : [] }), d(HA, 'transport_hauler', { features: ['cruise', 'transport'], cargo_capacity: 80, cargo_used: 0, attached_to_device_code: last ? PL : null }), d(RE, 'ftl_relay', { location: L4, status: 'relaying' }), d(WA, 'system_ward', { location: 'OTHER-OORT', status: 'warding' })]; if (hub) w.neu();
  const ab = () => { for (const x of w.dev) { if (x.travel && Date.parse(x.travel.arrives_at) <= w.t) { x.location = x.travel.destination; delete x.travel; } if (x.fertig && x.fertig.bis <= w.t) { x.status = x.fertig.status; delete x.fertig; } } };
  const system = (stern, belt, n) => ({ system_scanned: true, entry_point: stern + '-' + n + '-L4', star: { designation: stern }, planets: [1, n].map(i => ({ designation: stern + '-' + i, type: 'ocean', orbital_distance_au: i, scanned: true, moon_count: 0 })), asteroid_belt: { belts: [{ designation: belt, resources: { structural: 'high' } }] } });
  const get = async p => {
    ab(); if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicant_cooperation: 'individual', replicants: [{ replicant_code: A, current_star: 'TESTA' }] };
    if (p === '/blueprints') return { blueprints: [{ device_type: 'system_hub', print_time: 57600, resources: { structural: 3000 } }, { device_type: 'empty_replicant_matrix', print_time: 14400, resources: { conductive: 400 } }, { device_type: 'autofactory', print_time: 9999, resources: { conductive: 200 } }] };
    if (p.startsWith('/inventory')) return { locations: Object.entries(w.vorrat).map(([location, items]) => ({ location, items: { ...items } })) }; if (p === '/tutorials') return { tutorials: [] };
    if (p === '/locations/TESTA') return system('TESTA', B, 2); if (p === '/locations/OTHER') return system('OTHER', FB, 3); if (/BELT/.test(p)) return { resource_sites: [] };
    if (p.startsWith('/devices?')) return { devices: structuredClone(w.dev.map(({ fertig, ...x }) => ({ ...x, status: w.status[x.status] || x.status }))) }; if (p === '/replicants/' + A) return { name: 'T-1', location: B, hosted_device_code: SHIP, printing: null, print_queue: [] };
    throw Object.assign(new Error('Not found ' + p), { status: 404 });
  };
  const post = async (p, b) => {
    ab(); const x = dev(p.split('/').pop()), nein = t => { throw new Error(t); }; w.post.push([x.device_code, b.command, b.destination || b.device || null]); if (w.nein[b.command]) nein(w.nein[b.command]);
    const lang = (status, danach) => { x.status = status; x.fertig = { status: danach, bis: w.t + FALTEN }; return { status, completes_at: new Date(w.t + FALTEN).toISOString() }; }; let r = {};
    if (x.travel) nein('Device is travelling'); if (x.fertig) nein('Device is busy');
    if (b.command === 'compact') { if (x.device_type !== 'system_hub' || x.status === 'compacted') nein('Cannot compact'); r = lang('compacting', 'compacted'); }
    if (b.command === 'unfurl') { if (x.status !== 'compacted' || x.attached_to_device_code) nein('Cannot unfurl'); r = lang('unfurling', 'idle'); }
    if (b.command === 'attach') { const y = dev(b.device); if (x.attached_devices.length >= x.attach_capacity) nein('No capacity'); if (y.location !== x.location || y.travel) nein('Not at the same location'); if (y.device_type === 'system_hub' && y.status !== 'compacted') nein('Too large, compact first'); x.attached_devices.push({ device_code: b.device, device_type: y.device_type }); y.attached_to_device_code = x.device_code; }
    if (b.command === 'detach') { for (const y of x.attached_devices) dev(y.device_code).attached_to_device_code = null; x.attached_devices = []; }
    if (b.command === 'travel') { if (x.attached_to_device_code) nein('Attached'); if (M.starOf(b.destination) !== M.starOf(x.location) && !x.features.includes('surge')) nein('No surge drive'); for (const y of [x, ...(x.attached_devices || []).map(q => dev(q.device_code))]) y.travel = { destination: b.destination, arrives_at: new Date(w.t + FLUG).toISOString() }; }
    if (b.command === 'deactivate') x.status = 'idle';
    if (b.command === 'activate' && x.device_type === 'system_ward') { if (w.dev.some(y => y.device_type === 'system_hub' && y.status === 'active' && M.starOf(y.location) === M.starOf(x.location))) nein('Hub in system'); x.status = 'warding'; }
    if (b.command === 'activate' && x.device_type === 'system_hub') { if (x.status === 'active') nein('Hub is already active'); if (x.status !== 'idle' || !/-L[45]$/.test(x.location)) nein('Not at a stable point'); if (dev(WA).status === 'warding' && M.starOf(dev(WA).location) === M.starOf(x.location)) nein('Interference with a ward'); x.status = 'active'; }
    if (b.command === 'collect_resources') { x.cargo_used = Object.values(b.resources).reduce((a, n) => a + n, 0); for (const r in b.resources) w.vorrat[x.location][r] -= b.resources[r]; } if (b.command === 'deposit_resources') x.cargo_used = 0;
    if (w.verloren === b.command) { w.verloren = null; nein('timeout'); } return r;
  };
  const sp = new Speicher({ get, post, stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'umzug-')), 'stand.json'), () => w.t); sp.live = true; let planer = new Planer(sp); planer.p.replikant = A;
  const u = { w, sp, dev, get planer() { return planer; }, neustart: () => { planer = new Planer(sp); }, sag: (t, ok) => befehl(t, { sp, planer, ok }), vor: async (ms = 60000) => { w.t += ms; for (const a of Object.values(sp.d.antworten)) a.t = 0; await planer.takt(); }, bis: async (f, ms = 60000, n = 900) => { for (let i = 0; i < n && !f(); i++) await u.vor(ms); assert.ok(f(), 'nicht erreicht: ' + JSON.stringify(w.post.slice(-6)) + ' ' + planer.p.log.slice(0, 3).map(l => l.text).join(' | ')); }, text: () => planer.p.log.map(l => l.text).join('\n') };
  u.zuege = () => w.post.map(x => x.filter(Boolean).join(' ')); return u;
}
const WEG = [HUB + ' compact', PL + ' detach', PL + ' attach ' + HUB, PL + ' travel ' + L5, PL + ' detach', HUB + ' unfurl'], RUECK = [PL + ' travel ' + B, PL + ' attach ' + HA], AN = [WA + ' deactivate', HUB + ' activate'];

test('Umzug: fragt erst, faltet, fliegt, entfaltet, Ward aus, Hub an, und die Plate holt ihren Transporter zurück. Dann ist Schluss', async () => {
  const u = welt(), { w, sag, dev } = u, f = await sag('move hub to OTHER'); u.planer.p.auto.pflegen = false; // der Nachschub für den Hub hat eigene Tests
  assert.equal(f.frage, 'Move the hub'); assert.match(f.text, /to OTHER-3-L5 and activate.*4\.8 h each\. System Ward A4D00001 gets switched off/); assert.equal(u.planer.p.umzug, null); assert.equal(w.post.length, 0);
  assert.match((await sag('move the System Hub to OTHER and activate it', true)).text, /planned\. The System Hub starts now: fold it for the flight\./); await u.vor(); assert.match((await sag('plan')).text, /Move of the System Hub to OTHER-3-L5: is being folded for the flight/); assert.equal(u.planer.arbeit, true, 'der Mac bleibt wach');
  await u.bis(() => u.planer.p.umzug === null); const z = u.zuege(); assert.deepEqual(z.filter(x => !RUECK.includes(x)), [...WEG, ...AN]); assert.deepEqual(z.filter(x => RUECK.includes(x)), RUECK); assert.ok(z.indexOf(RUECK[1]) < z.indexOf(AN[0]), 'nicht erst nach dem Entfalten');
  assert.deepEqual([dev(HUB).status, dev(HUB).location, dev(HA).attached_to_device_code, dev(WA).status], ['active', L5, PL, 'idle']); assert.match(u.text(), /System Hub 5B0B0001 is active at OTHER-3-L5/);
  const n = w.post.length; for (let i = 0; i < 5; i++) await u.vor(); assert.equal(w.post.length, n); assert.equal((await u.planer.bild()).umzug, null); assert.ok(!(await u.planer.bild()).empfehlungen.some(e => /Ward/.test(e.text)), 'kein Rat, den Ward wieder einzuschalten'); assert.match((await sag('move hub to OTHER-3-L5')).text, /already active there/);
});
test('Umzug: wartet auf den Druck und auf die Kopie des Replikanten', async () => {
  const u = welt({ hub: false }), { w, sag } = u; assert.match((await sag('move hub to OTHER')).text, /no System Hub yet/); Object.assign(u.planer.p, { an: true, ort: B }); u.planer.p.drucke = ['system_hub']; u.planer.p.klon = { ziel: null, seit: w.t }; u.sp.sichern();
  assert.match((await sag('move hub to OTHER', true)).text, /waits until it is printed and T-1 is copied into it/); u.planer.p.drucke = []; w.neu(); await u.vor(); assert.match((await u.planer.bild()).umzug.text, /^waits until T-1 is copied into it$/); assert.equal(u.planer.arbeit, false); assert.equal(w.post.length, 0);
  u.planer.p.klon = null; await u.vor(); assert.deepEqual(u.zuege(), [WEG[0]]);
  // Gefaltet gedruckt: niemand kann einziehen, also gleich los, die Kopie wartet auf das Ziel
  const g = welt(); g.dev(HUB).status = 'compacted'; g.planer.p.klon = { ziel: null, seit: g.w.t }; await g.sag('move hub to OTHER', true); await g.bis(() => g.dev(HUB).status === 'unfurling'); assert.deepEqual(g.zuege().filter(x => !RUECK.includes(x)), WEG.slice(1));
});
test('Umzug: eine laufende Versorgungsfahrt wird beendet, danach beginnt keine neue', async () => {
  const u = welt(), { w, sag, dev } = u; w.vorrat[FB] = { conductive: 5000 }; u.sp.d.ziel = 'autofactory'; Object.assign(u.planer.p, { an: true, ort: B }); await sag('move hub to OTHER', true);
  await u.bis(() => dev(HUB).status === 'compacted'); assert.ok(w.post.filter(x => x[1] === 'collect_resources').length > 5, 'solange gefaltet wird, läuft die Versorgung weiter'); const n = w.post.length; await u.bis(() => dev(HUB).attached_to_device_code === PL);
  assert.equal(dev(HA).cargo_used, 0); assert.equal(dev(HA).location, B); assert.ok(w.post.slice(n).filter(x => x[2] === FB).length <= 1); await u.bis(() => dev(HA).attached_to_device_code === PL); await u.bis(() => dev(HUB).status === 'active'); assert.ok(w.post.slice(-20).some(x => x[2] === FB), 'die Versorgung läuft danach weiter'); await u.vor(); assert.equal(u.planer.p.umzug, null);
});
test('Umzug: Neustart, verlorene Antworten und unbekannte Statuswörter', async () => {
  for (const c of ['compact', 'attach', 'travel', 'detach', 'unfurl', 'activate']) { const u = welt(); u.w.verloren = c; await u.sag('move hub to OTHER', true); await u.bis(() => u.planer.p.umzug === null, 60000, 1200); assert.deepEqual([u.dev(HUB).status, u.dev(HUB).location, u.dev(HA).attached_to_device_code, u.dev(WA).status], ['active', L5, PL, 'idle'], c); }
  const n = welt(); await n.sag('move hub to OTHER', true); for (let i = 0; i < 700 && n.planer.p.umzug; i++) { await n.vor(); n.neustart(); } assert.deepEqual(n.zuege().filter(x => !RUECK.includes(x)), [...WEG, ...AN]);
  const s = welt(); s.w.status = { compacted: 'idle', active: 'hub_on' }; await s.sag('move hub to OTHER', true); await s.bis(() => s.planer.p.umzug === null); assert.deepEqual(s.zuege().filter(x => !RUECK.includes(x)), [...WEG, ...AN]);
});
test('Umzug: lehnt der Server das Einschalten ab, schützt wieder der Ward, und der Plan läuft weiter', async () => {
  const u = welt(), { w, dev } = u; w.nein.activate = null; await u.sag('move hub to OTHER', true); await u.bis(() => dev(HUB).status === 'unfurling'); const p = u.sp.quelle.post; let streik = true; u.sp.quelle.post = async (x, b) => { if (streik && b.command === 'activate' && x.endsWith(HUB)) throw new Error('Not yet'); return p(x, b); };
  await u.bis(() => /had a problem.*Not yet/.test(u.text())); assert.equal(dev(WA).status, 'warding'); assert.equal(u.planer.p.an, true); assert.ok(u.planer.p.umzug); streik = false; await u.bis(() => dev(HUB).status === 'active'); assert.equal(dev(WA).status, 'idle');
});
test('Umzug: zurücknehmen, im selben System ohne Falten, ohne Plate, Orte', async () => {
  const u = welt(), { sag, w } = u; await sag('move hub to OTHER', true); assert.match((await sag('cancel hub move')).text, /stays where it is/); await u.vor(); assert.equal(w.post.length, 0); assert.match((await sag('cancel hub move')).text, /No move/);
  assert.doesNotMatch((await sag('move hub to planet-9')).text, /activate it there/); assert.match((await sag('move hub to NOWHERE')).text, /don’t know an L4 or L5 point/); assert.match((await sag('move hub to OTHER-1')).text, /OTHER-1-L4/); assert.match((await sag('move hub to OTHER-3-L4')).text, /OTHER-3-L4/);
  const f = await sag('move hub to TESTA'); assert.match(f.text, /TESTA-2-L4/); assert.doesNotMatch(f.text, /folded|Ward/); await sag('move hub to TESTA', true); await u.bis(() => u.planer.p.umzug === null); assert.deepEqual(u.zuege(), [HUB + ' travel TESTA-2-L4', HUB + ' activate']);
  const o = welt(); o.w.dev = o.w.dev.filter(d => d.device_code !== PL); Object.assign(o.dev(HA), { attached_to_device_code: null }); await o.sag('move hub to OTHER', true); await o.bis(() => o.dev(HUB).status === 'compacted'); await o.vor(); assert.match((await o.planer.bild()).umzug.text, /waits for a free Surge Plate/); assert.equal(o.planer.arbeit, false); assert.equal(o.planer.p.fehler, 0);
  const l = welt({ last: false }); await l.sag('move hub to OTHER', true); await l.bis(() => l.planer.p.umzug === null); assert.deepEqual(l.zuege(), [...WEG.filter((_, i) => i !== 1), ...AN], 'eine freie Plate bleibt danach, wo sie ist');
  const c = welt(); await c.sag('move hub to OTHER', true); await c.bis(() => c.dev(HUB).status === 'unfurling'); await c.sag('cancel hub move'); await c.bis(() => c.planer.p.umzug === null); assert.equal(c.dev(HA).attached_to_device_code, PL); assert.equal(c.dev(HUB).status === 'active', false); assert.equal(c.dev(WA).status, 'warding');
});
