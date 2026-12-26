import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Speicher, kurzlage } from '../speicher.js';
import { Planer, vorschau } from '../planer.js';
import { befehl } from '../befehle.js';

const S = 'TESTA', B = S + '-BELT-1', ME = 'AAAA0001', SHIP = '5A1B0001', AF = 'AF000001', D1 = 'D0000001', iso = t => new Date(t).toISOString();
const PLAENE = { mining_drone: [600, { structural: 100, conductive: 50 }], survey_drone: [300, { structural: 60, rares: 5 }], autofactory: [2400, { structural: 200, conductive: 100 }], heaven_vessel: [28800, { structural: 500, conductive: 300 }], empty_replicant_matrix: [14400, { structural: 50, conductive: 100 }] };
const VIEL = { structural: 5000, conductive: 5000, silicates: 5000, carbon: 5000, volatiles: 5000, rares: 5000 };

// Kleiner Spielserver mit zwei Druckern: beginnt den ersten Auftrag der Schlange, sobald das Material reicht, bucht es ab und meldet das Ende
function welt({ fabrik = true, vorrat = VIEL, status = 'idle' } = {}) {
  const w = { t: Date.parse('2026-01-01T10:00:00Z'), post: [], ort: B, vorrat: { ...vorrat }, fertig: [], ablehnen: false, nr: 0 };
  const d = (device_code, device_type, x = {}) => ({ device_code, device_type, status: 'idle', location: B, stowed_in_device_code: null, operational_capacity: 100, features: [], ...x });
  w.dev = [d(SHIP, 'heaven_vessel', { printing: null, print_queue: [] }), d(D1, 'mining_drone', { mining: { resource_type: 'structural' }, status: 'mining' })]; if (fabrik) w.dev.push(d(AF, 'autofactory', { printing: null, print_queue: [], features: ['cruise', 'print', 'modular'], status }));
  const dev = c => w.dev.find(x => x.device_code === c), sys = { system_scanned: true, star: { designation: S }, planets: [{ designation: S + '-1', type: 'dwarf', scanned: true }], asteroid_belt: { belts: [{ designation: B, resources: Object.fromEntries(Object.keys(VIEL).map(r => [r, 'high'])) }] } };
  const get = async p => {
    if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicants: [{ replicant_code: ME, current_star: S }] };
    if (p === '/blueprints') return { blueprints: Object.entries(PLAENE).map(([device_type, [print_time, resources]]) => ({ device_type, print_time, resources })) };
    if (p.startsWith('/inventory')) return { locations: [{ location: B, items: { ...w.vorrat } }] };
    if (p === '/tutorials') return { tutorials: [] };
    if (p === '/locations/' + S) return structuredClone(sys);
    if (p.startsWith('/locations/')) return { resource_sites: [{ designation: B + '-SITE-0', resources_remaining_pct: Object.fromEntries(Object.keys(VIEL).map(r => [r, 100])) }] };
    if (p.startsWith('/devices?')) return { devices: structuredClone(w.dev) };
    return { name: 'T-1', location: w.ort, hosted_device_code: SHIP, printing: structuredClone(dev(SHIP).printing), print_queue: structuredClone(dev(SHIP).print_queue) };
  };
  const post = async (p, b) => {
    const x = dev(p.split('/')[2]); if (b.command === 'enqueue_print' && w.ablehnen) throw new Error('not now');
    w.post.push([p, b]);
    if (p.endsWith('/print')) { assert.equal(w.ort, B, 'das Schiff druckt nur an der Basis'); dev(SHIP).print_queue.push({ device_type: b.device_type }); }
    if (b.command === 'enqueue_print') x.print_queue.push({ device_type: b.device_type });
    if (b.command === 'dequeue_print') x.print_queue.splice(b.index, 1);
    if (b.resource_type) x.mining = { resource_type: b.resource_type };
    return { status: 'ok' };
  };
  const sp = new Speicher({ get, post, stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'druck-')), 'stand.json'), () => w.t); sp.live = true; sp.d.ziel = null;
  const planer = new Planer(sp); planer.p.auto = {};
  const server = () => { for (const x of w.dev.filter(q => q.print_queue)) {
    if (x.printing && Date.parse(x.printing.completes_at) <= w.t) { w.fertig.push([x.device_code, x.printing.device_type]); sp.ereignis({ id: 'e' + ++w.nr, event: 'print.completed', category: 'print', device_code: x.device_code, created_at: iso(w.t), payload: { device_type: x.printing.device_type } }); x.printing = null; }
    const q = x.print_queue[0], k = q && PLAENE[q.device_type][1]; if (x.printing || !q || Object.keys(k).some(r => (w.vorrat[r] || 0) < k[r])) continue;
    for (const r in k) w.vorrat[r] -= k[r]; x.print_queue.shift(); x.printing = { device_type: q.device_type, started_at: iso(w.t), completes_at: iso(w.t + PLAENE[q.device_type][0] * 1000) };
  } };
  const lauf = async (n, ms = 10000) => { for (let i = 0; i < n; i++) { w.t += ms; server(); for (const a of Object.values(sp.d.antworten)) a.t = 0; await planer.takt(); } };
  return { w, sp, planer, dev, lauf, sag: (t, ok) => { for (const a of Object.values(sp.d.antworten)) a.t = 0; return befehl(t, { sp, planer, ok }); }, druckt: c => (dev(c).printing || {}).device_type || null, auftraege: () => w.post.filter(x => x[1].device_type).map(([p, b]) => (p.endsWith('/print') ? 'Schiff ' : 'Fabrik ') + b.device_type) };
}

test('Autofactory zuerst, das Schiff hilft bei kurzen Drucken, lange warten auf die Autofactory', async () => {
  const { w, planer, sag, lauf, auftraege, druckt } = welt(); for (const t of ['mining drone', 'survey drone', 'heaven vessel', 'mining drone']) await sag('print ' + t);
  await lauf(3); assert.deepEqual(auftraege(), ['Fabrik mining_drone', 'Schiff survey_drone']); assert.deepEqual(planer.p.drucke, ['heaven_vessel', 'mining_drone']);
  await lauf(31); assert.deepEqual(auftraege().slice(2), ['Schiff mining_drone'], 'nach dem ersten kurzen Druck nimmt das Schiff den nächsten kurzen, nicht den langen');
  await lauf(40); assert.equal(druckt(AF), 'heaven_vessel'); assert.deepEqual(planer.p.drucke, []); await lauf(30, 1000000);
  assert.deepEqual(w.fertig.map(x => x[1]).sort(), ['heaven_vessel', 'mining_drone', 'mining_drone', 'survey_drone'], 'alles genau einmal'); assert.equal(auftraege().length, 4);
});
test('eine Autofactory entsteht: Langes wartet auf sie, auch wenn sie erst mit Verzug auftaucht', async () => {
  const u = welt({ fabrik: false }), { w, planer, sag, lauf, auftraege, dev } = u; await sag('print autofactory'); await lauf(3); await sag('print heaven vessel'); await sag('print survey drone');
  const b = await planer.bild(); assert.deepEqual(b.drucke.map(x => [x.typ, x.wo]), [['heaven_vessel', 'Autofactory'], ['survey_drone', 'Autofactory']].map(([t, o], i) => [t, i ? b.drucke[1].wo : o])); assert.ok(b.drucke[0].von >= b.laufende[0].bis);
  await lauf(245); assert.equal(w.fertig[0][1], 'autofactory'); assert.deepEqual(auftraege(), ['Schiff autofactory', 'Schiff survey_drone'], 'Kurzes druckt das Schiff, der lange Druck wartet');
  w.dev.push({ ...structuredClone(dev(SHIP)), device_code: AF, device_type: 'autofactory', printing: null, print_queue: [], status: 'idle' }); await lauf(3); assert.equal(auftraege().at(-1), 'Fabrik heaven_vessel'); assert.equal(dev(AF).printing.device_type, 'heaven_vessel');
});
test('ohne Autofactory druckt das Schiff alles nacheinander, auch Langes', async () => {
  const { sag, lauf, auftraege } = welt({ fabrik: false }); await sag('print heaven vessel'); await sag('print mining drone'); await lauf(20); assert.deepEqual(auftraege(), ['Schiff heaven_vessel']); await lauf(40, 1000000); assert.deepEqual(auftraege(), ['Schiff heaven_vessel', 'Schiff mining_drone']);
});
test('zwei gleiche Drucke: jeder Drucker bekommt einen, keiner doppelt', async () => {
  const { sag, lauf, auftraege, w } = welt(); await sag('print 2 mining drones'); await lauf(200); assert.deepEqual(auftraege(), ['Fabrik mining_drone', 'Schiff mining_drone']); assert.equal(w.fertig.length, 2);
});
test('was vorn steht, behält sein Material; „next“ kommt trotzdem sofort beim Schiff dran', async () => {
  const { w, planer, sag, lauf, auftraege, druckt } = welt({ vorrat: { ...VIEL, conductive: 200 } }); planer.p.fest[D1] = 'structural';
  await sag('print heaven vessel'); await sag('print mining drone'); await lauf(12); assert.deepEqual(auftraege(), ['Fabrik heaven_vessel'], 'die Drohne nähme dem Schiff das Conductive weg'); assert.deepEqual(planer.p.drucke, ['heaven_vessel', 'mining_drone']);
  await sag('print survey drone next'); assert.deepEqual(planer.p.drucke, ['survey_drone', 'heaven_vessel', 'mining_drone']); await lauf(2); assert.equal(druckt(SHIP), 'survey_drone');
  w.vorrat.conductive = 360; await lauf(3); assert.equal(druckt(AF), 'heaven_vessel', 'beginnt ohne neuen Auftrag'); assert.deepEqual(planer.p.drucke, ['mining_drone']); await lauf(40); assert.equal(auftraege().at(-1), 'Schiff mining_drone'); assert.equal(auftraege().length, 3);
});
test('Schiff im selben System unterwegs: die Autofactory druckt weiter, Langes und Kurzes', async () => {
  const { w, planer, sag, lauf, auftraege } = welt(); planer.p.ort = B; w.ort = S + '-1'; await sag('print mining drone'); await sag('print survey drone'); await lauf(4); assert.deepEqual(auftraege(), ['Fabrik mining_drone']); assert.equal(planer.p.ort, B);
  const b = await planer.bild(); assert.equal(b.wartet, ''); assert.ok(!b.empfehlungen.some(x => x.id === 'back')); assert.ok(b.drucke[0].von >= b.laufende[0].bis); assert.equal(b.drucke[0].wo, 'Autofactory'); assert.equal(planer.arbeit, true); await lauf(70); assert.deepEqual(auftraege(), ['Fabrik mining_drone', 'Fabrik survey_drone']);
});
test('lehnt die Autofactory ab, ruht nur sie: der Plan bleibt an, eine Meldung genügt', async () => {
  const { w, planer, sag, lauf, auftraege } = welt(); w.ablehnen = true; await sag('print heaven vessel'); await lauf(60); assert.equal(planer.p.an, true); assert.equal(planer.p.log.filter(x => /Autofactory AF000001 had a problem/.test(x.text)).length, 1); assert.deepEqual(auftraege(), []); assert.deepEqual(planer.p.drucke, ['heaven_vessel']);
  await sag('print survey drone'); await lauf(2); assert.deepEqual(auftraege(), ['Schiff survey_drone']); w.ablehnen = false; await lauf(14); assert.equal(auftraege().at(-1), 'Fabrik heaven_vessel');
});
test('eine zusammengefaltete oder entfernte Autofactory zählt nicht', async () => {
  for (const x of [{ status: 'compacted' }, { location: S + '-1' }, { stowed_in_device_code: SHIP }, { in_control_range: false }]) { const u = welt(); Object.assign(u.dev(AF), x); await u.sag('print heaven vessel'); await u.lauf(3); assert.deepEqual(u.auftraege(), ['Schiff heaven_vessel'], JSON.stringify(x)); }
});
test('ein Ziel im Druck ist bezahlt: es fehlt nichts mehr dafür, und empfohlen wird das nächste', async () => {
  const u = welt({ vorrat: { ...VIEL, conductive: 340 } }), { planer, sp, sag, lauf, dev } = u; planer.p.fest[D1] = 'structural'; await sag('goal autofactory, then heaven vessel, then empty replicant matrix'); await sag('print autofactory'); await lauf(3); assert.equal(dev(AF).printing.device_type, 'autofactory');
  const s = await planer.stand(); assert.equal(s.stock.conductive, 240); assert.equal(planer.fuersZiel(s, 1).conductive, -240); assert.equal(planer.fuersZiel(s, 2).conductive, 60); assert.equal(planer.fuersZiel(s).conductive, 160);
  const b = await planer.bild(); assert.deepEqual(b.ziele.map(z => [z.typ, !!z.druckt, z.fehlt]), [['autofactory', true, ''], ['heaven_vessel', false, '60 Conductive'], ['empty_replicant_matrix', false, '160 Conductive']]); const e = b.empfehlungen.find(x => x.id === 'next-print'); assert.equal(e.befehl, 'print HEAVEN Vessel'); assert.equal(e.am, b.laufende[0].bis, 'erst wenn die Autofactory frei ist');
  assert.match((await sag('plan')).text, /Printing Autofactory until 10:40, Autofactory[\s\S]*Goal: Autofactory, being printed until 10:40\nThen: HEAVEN Vessel, still missing in total 60 Conductive/); assert.match(kurzlage(await sp.lage(), sp), /Goal autofactory: being printed/);
  await sag('print heaven vessel'); await sag('print empty replicant matrix'); assert.deepEqual((await planer.bild()).ziele.map(z => z.fehlt), ['', '60 Conductive', '160 Conductive'], 'auf der Druckliste ändert sich daran nichts'); planer.p.drucke = [];
  await lauf(250); assert.equal(sp.d.ziel, 'heaven_vessel'); assert.deepEqual(planer.p.fern, ['empty_replicant_matrix']);
});
test('älterer Speicherstand: der laufende Druck zählt nicht zur Liste', async () => {
  const u = welt({ fabrik: false }), { sp, dev, w } = u; const p = sp.d.plan; delete p.drucker; Object.assign(p, { an: true, ort: B, marke: iso(w.t), gesendet: 0, auftrag: null, drucke: ['mining_drone'] }); dev(SHIP).printing = { device_type: 'mining_drone', started_at: iso(w.t), completes_at: iso(w.t + 600000) };
  u.planer = new Planer(sp); assert.deepEqual(sp.d.plan.drucker, {}); for (const a of Object.values(sp.d.antworten)) a.t = 0; await u.planer.takt(); assert.deepEqual(u.planer.p.drucke, ['mining_drone']); assert.equal(u.planer.p.drucker[SHIP].marke, iso(w.t)); assert.ok(!('marke' in u.planer.p));
});
test('was in der Autofactory nur auf Material wartet, macht Platz für einen Druck davor, der alles hat, und kommt danach wieder dran', async () => {
  const { w, planer, sag, lauf, dev, druckt } = welt({ vorrat: { ...VIEL, conductive: 0 } }); planer.p.fest[D1] = 'structural'; await sag('print heaven vessel'); await lauf(3); assert.equal(dev(AF).print_queue.length, 1); const weg = () => w.post.filter(x => x[1].command === 'dequeue_print').length;
  await sag('print survey drone next'); await lauf(12); assert.equal(weg(), 0, 'Kurzes nimmt das freie Schiff'); assert.equal(druckt(SHIP), 'survey_drone'); await sag('print empty replicant matrix next'); assert.deepEqual(planer.p.drucke, ['empty_replicant_matrix', 'heaven_vessel']); await lauf(12); assert.equal(weg(), 0, 'ohne Material überholt nichts');
  w.vorrat.conductive = 100; await lauf(4); assert.equal(weg(), 1); assert.equal(druckt(AF), 'empty_replicant_matrix'); assert.ok(planer.p.log.some(x => /HEAVEN Vessel makes room for Empty Replicant Matrix/.test(x.text))); await lauf(20); assert.equal(weg(), 1, 'kein Hin und Her'); assert.deepEqual(planer.p.drucke, ['heaven_vessel']);
  w.vorrat.conductive = 5000; await lauf(50, 1000000); assert.deepEqual(w.fertig.map(x => x[1]), ['survey_drone', 'empty_replicant_matrix', 'heaven_vessel']);
});
test('entfernen holt den Auftrag auch aus der Warteschlange der Autofactory, von Hand Abgebrochenes hält den Plan an', async () => {
  const { w, planer, sag, lauf, dev } = welt({ vorrat: { structural: 100 } }); planer.p.fest[D1] = 'structural'; planer.p.an = true; planer.p.ort = B; planer.p.drucke = ['autofactory', 'heaven_vessel']; w.t += 1; assert.deepEqual((await planer.bild()).drucke.map(x => x.wo), ['', 'Autofactory'], 'wer Kurzes druckt, steht noch nicht fest'); planer.p.drucke = []; await sag('print heaven vessel'); await lauf(2); assert.equal(dev(AF).print_queue.length, 1); assert.match((await planer.bild()).drucke[0].status, /waiting for resources/);
  assert.match((await sag('remove heaven vessel')).text, /removed/); assert.deepEqual(w.post.at(-1), ['/devices/' + AF, { command: 'dequeue_print', index: 0 }]); assert.deepEqual(dev(AF).print_queue, []); assert.deepEqual(planer.p.drucke, []); await lauf(12); assert.equal(w.post.filter(x => x[1].command === 'enqueue_print').length, 1);
  await sag('print mining drone'); await lauf(1); planer.vonHand('/devices/' + AF, { command: 'deactivate' }); assert.equal(planer.p.an, false);
});
test('Zeitplan: zwei Drucker laufen nebeneinander, auch weit voraus gibt es Zeiten', () => {
  const alle = Object.fromEntries(Object.keys(VIEL).map(r => [r, 500])), v = vorschau({ jetzt: 0, drohnen: [], stock: VIEL, rest: alle, kosten: Object.fromEntries(Object.entries(PLAENE).map(([t, x]) => [t, x[1]])), dauer: Object.fromEntries(Object.entries(PLAENE).map(([t, x]) => [t, x[0]])), ertrag: alle, drucker: [{ code: AF, fabrik: true }, { code: SHIP, fabrik: false }], drucke: ['heaven_vessel', 'empty_replicant_matrix', 'mining_drone', 'mining_drone'] }).drucke;
  assert.deepEqual(v.map(d => [d.code, d.von / 1000, d.bis / 1000]), [[AF, 0, 28800], [AF, 28800, 43200], [SHIP, 0, 600], [SHIP, 600, 1200]]);
});
test('Reisen: mit Autofactory läuft die Druckliste im System weiter, in einem anderen nicht', async () => {
  const { sag, lauf, planer } = welt(); await sag('print heaven vessel'); await sag('print heaven vessel'); await lauf(2); assert.match((await sag('travel to planet 1')).text, /The Autofactory continues the print list/); assert.match((await sag('travel to TESTB')).text, /print list waits/); assert.ok(planer.p.drucke.length);
});
