// Stützpunkt in einem anderen System: drucken, was fehlt, Freies mitnehmen, Relay einschalten, Drohnen absetzen, zurück
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Speicher } from '../speicher.js';
import { Planer } from '../planer.js';
import { befehl } from '../befehle.js';
import { istFrei } from '../berater.js';

const ME = 'AAAAAAAA', SHIP = 'BBBBBBBB', B = 'HOME-BELT-1', XB = 'ANNA-BELT-1', Z = 'BERTA', ZP = 'BERTA-2-L4', ZB = 'BERTA-BELT-1', iso = t => new Date(t).toISOString(), stern = o => String(o || '').split('-')[0];
const POS = { HOME: 0, ANNA: 5, BERTA: 7, CARLA: 40 }, KOST = { ftl_relay: [800, { conductive: 120 }], survey_drone: [300, { conductive: 30 }], mining_drone: [600, { conductive: 50 }], system_hub: [57600, { conductive: 1500 }] };
let nr = 0; const geraet = (typ, ort, mehr = {}) => ({ device_code: (0xC0000000 + ++nr).toString(16).toUpperCase(), device_type: typ, status: 'idle', location: ort, stowed_in_device_code: null, attached_to_device_code: null, controller_device_code: null, operational_capacity: 100, replicant_code: ME, features: [], ...mehr });
// Der Server meldet ein FTL Relay, das nicht läuft, als „inactive“, alles andere als „idle“ (gesehen am 26.12.2026)
const aus = typ => typ === 'ftl_relay' ? 'inactive' : 'idle';
function welt({ dev = [], conductive = 600, sites = {} } = {}) {
  const w = { t: Date.parse('2026-01-01T10:00:00Z'), post: [], ort: B, flug: null, print: null, lager: { [B]: { structural: 5000, conductive } }, nein: null, sites };
  w.dev = [{ ...geraet('heaven_vessel', B), device_code: SHIP, stow_capacity: 10, stow_used: 0 }, geraet('ftl_relay', 'HOME-2-L4', { status: 'relaying' }), geraet('ftl_relay', 'ANNA-2-L4', { status: 'relaying' }), ...dev];
  for (const d of w.dev) if (d.device_type === 'ftl_relay' && d.status === 'idle') d.status = 'inactive';
  const hat = s => w.dev.some(d => d.device_type === 'ftl_relay' && d.status === 'relaying' && stern(d.location) === s), da = d => { const s = stern(w.ort), o = stern(d.location || (d.travel || {}).destination); return d.device_code === SHIP || d.stowed_in_device_code === SHIP || o === s || (hat(s) && hat(o)); };
  const sys = n => ({ system_scanned: n !== 'CARLA', star: { designation: n, position: { x: POS[n], y: 0, z: 0 } }, entry_point: n + '-2-L4', planets: n === 'CARLA' ? undefined : [1, 2].map(i => ({ designation: n + '-' + i, type: 'dwarf', orbital_distance_au: i, scanned: true })), asteroid_belt: { belts: [{ designation: n + '-BELT-1', inner_radius_au: 3, outer_radius_au: 4, resources: { conductive: 'low' } }] }, outer_system: {} });
  const get = async p => {
    if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicants: [{ replicant_code: ME, current_star: stern(w.ort) }] };
    if (p === '/blueprints') return { blueprints: Object.entries(KOST).map(([device_type, [print_time, resources]]) => ({ device_type, print_time, resources })) };
    if (p.startsWith('/inventory')) return { locations: Object.entries(w.lager).map(([location, items]) => ({ location, items: { ...items } })) };
    if (p === '/tutorials') return { tutorials: [] };
    const o = p.match(/^\/locations\/([^/-]+)$/); if (o) return sys(o[1]);
    if (p.startsWith('/locations/')) return { resource_sites: structuredClone(w.sites[p.slice(11)] || []) };
    if (p.startsWith('/devices?')) { w.dev[0].stow_used = w.dev.filter(d => d.stowed_in_device_code === SHIP).length; return { devices: w.flug ? [] : structuredClone(w.dev.filter(da)) }; }
    return { name: 'T-1', location: w.flug ? null : w.ort, travel: w.flug, hosted_device_code: SHIP, printing: w.print, print_queue: [] };
  };
  const post = async (p, b) => {
    const [, art, c, was] = p.split('/'), d = art === 'devices' && w.dev.find(x => x.device_code === c); if (w.nein && w.nein(b, d)) throw new Error('refused'); w.post.push([d ? d.device_type : was, b.command || b.destination || b.device_type, d ? d.location || w.ort : '', c]);
    if (was === 'travel') { assert.ok(!w.flug && !w.print, 'fliegt schon oder druckt'); w.flug = { destination: b.destination, arrives_at: iso(w.t + 30000) }; }
    if (was === 'print') { assert.ok(!w.print); w.print = { device_type: b.device_type, started_at: iso(w.t), completes_at: iso(w.t + KOST[b.device_type][0] * 1000) }; w.lager[B].conductive -= KOST[b.device_type][1].conductive; }
    if (d) {
      assert.ok(da(d), 'außer Reichweite: ' + d.device_type + ' ' + b.command);
      if (b.command === 'stow') { assert.equal(d.location, w.ort); assert.equal(d.status, aus(d.device_type), 'beschäftigt'); assert.ok(w.dev.filter(x => x.stowed_in_device_code === SHIP).length < 10, 'voll'); Object.assign(d, { stowed_in_device_code: SHIP, location: null, status: 'stowed' }); }
      if (b.command === 'deploy') { assert.equal(d.stowed_in_device_code, SHIP); Object.assign(d, { stowed_in_device_code: null, location: w.ort, status: aus(d.device_type) }); }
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
  const sp = new Speicher({ get, post, stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'fuss-')), 'stand.json'), () => w.t); sp.live = true;
  const planer = new Planer(sp); planer.p.auto = {}; const alt = () => { for (const a of Object.values(sp.d.antworten)) a.t = 0; }, sag = (t, ok) => { alt(); return befehl(t, { sp, planer, ok }); };
  const lauf = async n => { for (let i = 0; i < n; i++) { w.t += 10000; if (w.flug && Date.parse(w.flug.arrives_at) <= w.t) { w.ort = w.flug.destination; w.flug = null; w.dev[0].location = w.ort; } if (w.print && Date.parse(w.print.completes_at) <= w.t) { w.dev.push(geraet(w.print.device_type, w.ort, { status: aus(w.print.device_type) })); w.print = null; } alt(); await planer.takt(); } };
  const zuege = () => w.post.map(x => x.slice(0, 3).join(' ').trim()), an = o => w.dev.filter(d => d.location === o).map(d => d.device_type).sort();
  return { w, sp, planer, sag, lauf, zuege, an };
}
const vier = (ort, mehr) => [1, 2, 3, 4].map(() => geraet('mining_drone', ort, mehr));

test('foothold: druckt, was fehlt, holt freie Drohnen ab, schaltet das Relay ein, setzt ab, sucht und kehrt zurück', async () => {
  const fremd = [geraet('mining_drone', XB, { controller_device_code: 'AAAA0001' }), geraet('survey_drone', XB, { status: 'tracking', tracking_site: XB + '-SITE-1' })], { w, planer, sag, lauf, zuege, an } = welt({ dev: [geraet('survey_drone', XB), ...vier(XB), ...fremd] });
  planer.p.auto = { erkunden: true, versorgen: true, raeumen: true, nachdrucken: true }; planer.p.ort = B;
  const f = await sag('foothold berta'); assert.equal(f.frage, 'Set it up'); assert.match(f.text, /1 FTL Relay, 3 Survey Drones, 4 Mining Drones to BERTA, switches the relay on at BERTA-2-L4 and sets the drones down at BERTA-BELT-1\. Then it returns to HOME-BELT-1\. First it prints 1 FTL Relay and 2 Survey Drones \(180 Conductive\)\. The rest are free ones from ANNA-BELT-1\./); assert.doesNotMatch(f.text, /Careful/); assert.equal(planer.p.stuetzpunkt, null);
  assert.match((await sag('set up a foothold at BERTA', true)).text, /cancel foothold/); assert.equal(planer.arbeit || true, true); await lauf(3); assert.equal(planer.arbeit, true, 'der Rechner bleibt wach'); assert.match((await planer.bild()).stuetzpunkt.text, /waits until the FTL Relay and the Survey Drone are printed/); assert.match((await sag('plan')).text, /Foothold at BERTA: waits/);
  const plan = (await planer.bild()).stuetzpunkte; assert.deepEqual(plan.map(x => [x.stern, x.basis, !!x.geplant]), [['HOME', true, false], ['ANNA', false, false], ['BERTA', false, true]]); assert.deepEqual(plan[1].geraete, ['2 Survey Drones']); assert.deepEqual(plan.map(x => x.miner), [{ zahl: 0, baut: 0, kommt: 0 }, { zahl: 5, baut: 0, kommt: 0 }, { zahl: 0, baut: 0, kommt: 4 }]);
  await lauf(260); const z = zuege();
  assert.deepEqual(z.filter(x => /^(travel|print)/.test(x)).slice(0, 7), ['print ftl_relay', 'print survey_drone', 'print survey_drone', 'travel ' + XB, 'travel ' + ZP, 'travel ' + ZB, 'travel ' + B]);
  assert.ok(z.indexOf('ftl_relay deploy ' + ZP) < z.indexOf('ftl_relay activate ' + ZP) && z.indexOf('ftl_relay activate ' + ZP) < z.indexOf('mining_drone deploy ' + ZB)); assert.equal(z.filter(x => x === 'survey_drone search ' + ZB).length >= 1, true);
  assert.deepEqual(an(ZB).filter(x => x === 'mining_drone').length, 4); assert.equal(w.dev.filter(d => d.device_type === 'survey_drone' && stern(d.location) === Z).length, 3); assert.equal(w.ort, B); assert.equal(planer.p.stuetzpunkt, null); assert.ok(fremd.every(d => d.location === XB), 'Gesteuerte und Sucher bleiben');
  assert.ok(planer.p.log.some(x => /^The foothold at BERTA is set up$/.test(x.text))); assert.ok(!planer.p.log.some(x => /problem/.test(x.text)), JSON.stringify(planer.p.log.filter(x => /problem/.test(x.text)))); assert.match((await sag('footholds')).text, /^HOME, your base\. FTL Relay at HOME-2-L4\. 0 Mining Drones\. 2 Survey Drones\nANNA\. .*\nBERTA\. FTL Relay at BERTA-2-L4\. 4 Mining Drones, none mining\. 3 Survey Drones/);
});
test('frisch gedruckte Drohnen für den Stützpunkt schickt niemand vorher zum Suchen', async () => {
  const { w, planer, sag, lauf } = welt({ dev: vier(B) }); planer.p.auto = { erkunden: true, versorgen: true, raeumen: true }; planer.p.ort = B; planer.p.fern = ['system_hub']; await sag('foothold BERTA', true); await lauf(300);
  assert.ok(!w.post.some(x => x[0] === 'survey_drone' && x[1] === 'search' && x[2] === B)); assert.equal(w.dev.filter(d => stern(d.location) === Z).length, 8);
});
test('beschäftigte Mining Drones kommen nur mit, wenn nirgends genug freie stehen, und hören vorher auf', async () => {
  const mit = async frei => { const x = welt({ dev: [geraet('ftl_relay', B), ...[1, 2, 3].map(() => geraet('survey_drone', B)), ...vier(B, { status: 'mining (conductive)', mining: { resource_type: 'conductive' } }), ...(frei ? vier(XB) : [])], sites: { [B]: [{ designation: B + '-SITE-1', resources_remaining_pct: { conductive: 100 } }] } }); await x.sag('foothold BERTA', true); await x.lauf(40); return x; };
  const a = await mit(true); assert.ok(!a.w.post.some(x => x[1] === 'deactivate')); assert.equal(a.an(B).filter(x => x === 'mining_drone').length, 4); assert.equal(a.an(ZB).length, 7);
  const c = welt({ dev: [geraet('ftl_relay', B), ...[1, 2, 3].map(() => geraet('survey_drone', B)), geraet('mining_drone', B), geraet('mining_drone', B), ...vier(XB, { status: 'mining (conductive)', mining: { resource_type: 'conductive' } }), geraet('mining_drone', XB)], sites: { [XB]: [{ designation: XB + '-SITE-1', resources_remaining_pct: { conductive: 100 } }] } }); await c.sag('foothold BERTA', true); await c.lauf(40); assert.equal(c.an(B).filter(x => x === 'mining_drone').length, 2, 'der Gürtel mit wenigen behält seine'); assert.equal(c.an(XB).length, 1); assert.equal(c.an(ZB).length, 7);
  const b = await mit(false); assert.equal(b.w.post.filter(x => x[1] === 'deactivate').length, 4); assert.equal(b.an(ZB).length, 7); assert.ok(!b.w.post.some(x => x[1] === B && x[0] === 'print'));
});
test('ausgesuchte Drohnen, die gerade fliegen, ersetzt niemand: Das Schiff wartet auf sie, und keine Automatik schickt sie weg', async () => {
  const baut = { status: 'mining (conductive)', mining: { resource_type: 'conductive' } }, weg = vier(XB, baut), u = welt({ dev: [geraet('ftl_relay', B), ...[1, 2, 3].map(() => geraet('survey_drone', B)), geraet('mining_drone', B, baut), geraet('mining_drone', B, baut), ...weg], sites: { [B]: [{ designation: B + '-SITE-1', resources_remaining_pct: { conductive: 100 } }], [XB]: [{ designation: XB + '-SITE-1', resources_remaining_pct: { conductive: 100 } }] } });
  await u.sag('foothold BERTA', true); assert.deepEqual(u.planer.p.stuetzpunkt.holen.slice(-4).sort(), weg.map(d => d.device_code).sort());
  for (const d of weg.slice(0, 2)) Object.assign(d, { status: 'traveling', mining: null, location: null, travel: { destination: XB, arrives_at: iso(u.w.t + 9e6) } });
  await u.lauf(1); assert.deepEqual((await u.planer.bild()).stuetzpunkte.map(x => [x.stern, x.miner.zahl, x.miner.baut]), [['HOME', 2, 2], ['ANNA', 4, 2], ['BERTA', 0, 0]], 'wer im System fliegt, zählt mit'); await u.lauf(29); assert.equal(u.w.ort, XB); assert.equal(u.an(B).filter(x => x === 'mining_drone').length, 2, 'die an der Basis bleiben'); assert.ok(!u.w.post.some(x => x[1] === 'deactivate' && x[2] === B)); assert.match((await u.planer.bild()).stuetzpunkt.text, /waits until .* have arrived at ANNA-BELT-1/);
  for (const d of weg.slice(0, 2)) Object.assign(d, { status: 'idle', location: XB, travel: null }); await u.lauf(40); assert.equal(u.an(ZB).filter(x => x === 'mining_drone').length, 4); assert.equal(u.an(B).filter(x => x === 'mining_drone').length, 2);
  const v = welt({ dev: [geraet('ftl_relay', B), ...[1, 2, 3].map(() => geraet('survey_drone', B)), ...vier(XB)] }); v.planer.p.auto = { bergen: true, versorgen: true }; Object.assign(v.planer.p, { ort: B, an: true, fern: ['system_hub'], funde: { x: { ort: 'ANNA-1', name: 'Wreck', mengen: { conductive: 500 }, leer: false } } }); v.w.print = { device_type: 'ftl_relay', started_at: iso(v.w.t), completes_at: iso(v.w.t + 600000) }; await v.sag('foothold BERTA', true); await v.lauf(20); assert.ok(!v.w.post.some(x => x[0] === 'mining_drone' && x[1] === 'travel'), 'keine Bergung mit Ausgesuchten');
});
test('Drucke, die der Nutzer für etwas anderes bestellt, halten den Stützpunkt nicht auf', async () => {
  const u = welt({ dev: [geraet('ftl_relay', B), ...[1, 2, 3].map(() => geraet('survey_drone', B)), ...vier(XB)], conductive: 0 }); await u.sag('foothold BERTA', true); await u.sag('print 3 mining drones'); await u.sag('print 2 survey drones'); await u.lauf(40);
  // Auch mit genug Material druckt das Schiff vor dem Abflug nur, was mitkommt, und der Zeitplan sagt das auch
  const v = welt({ dev: [geraet('ftl_relay', B), ...[1, 2].map(() => geraet('survey_drone', B)), ...vier(XB)], conductive: 5000 }); await v.sag('foothold BERTA', true); await v.sag('print 3 mining drones next'); await v.sag('print 2 survey drones'); await v.lauf(2); const b = await v.planer.bild(); assert.equal(b.laufende[0].typ, 'survey_drone'); assert.deepEqual(b.drucke.map(x => [x.typ, x.von, x.grund]), ['mining_drone', 'mining_drone', 'mining_drone', 'survey_drone', 'survey_drone'].map(t => [t, null, 'Once your vessel is back from BERTA']));
  await v.lauf(70); assert.equal(v.an(ZB).length, 7); const f = v.zuege(); assert.deepEqual(f.filter(x => /^(print|travel)/.test(x)).slice(0, 5), ['print survey_drone', 'travel ' + XB, 'travel ' + ZP, 'travel ' + ZB, 'travel ' + B]); await v.lauf(400); assert.equal(v.planer.p.drucke.length, 0, 'danach kommt der Rest dran');
  assert.equal(u.an(ZB).filter(x => x === 'mining_drone').length, 4); assert.equal(u.w.ort, B); const z = u.zuege(); assert.ok(!z.some(x => /^print/.test(x)) || z.findIndex(x => /^print/.test(x)) > z.lastIndexOf('travel ' + B), 'gedruckt wird erst nach der Rückkehr');
});
test('ohne FTL Relay fliegt das Schiff nicht los, und ein vergessenes holt es nach', async () => {
  const u = welt({ dev: [...[1, 2, 3].map(() => geraet('survey_drone', B)), ...vier(XB)], conductive: 600 }); await u.sag('foothold BERTA', true); u.planer.p.drucke = []; await u.lauf(60); assert.equal(u.w.ort, B); assert.match((await u.planer.bild()).stuetzpunkt.text, /waits for a free FTL Relay/); assert.equal(u.planer.p.log.filter(x => /waits for a free FTL Relay/.test(x.text)).length, 1, 'steht einmal im Verlauf');
  // Stand vom 26.12.: Das Schiff ist mit den Drohnen schon unterwegs, das Relay liegt noch an der Basis
  const v = welt({ dev: [geraet('ftl_relay', B), ...[1, 2, 3].map(() => geraet('survey_drone', null, { status: 'stowed', stowed_in_device_code: SHIP })), ...vier(null, { status: 'stowed', stowed_in_device_code: SHIP })] }); await v.sag('foothold BERTA', true); v.w.ort = v.w.dev[0].location = XB; v.planer.p.stuetzpunkt.besucht = [B]; await v.lauf(60);
  assert.deepEqual(v.zuege().filter(x => /^travel/.test(x)), [B, ZP, ZB, B].map(o => 'travel ' + o)); assert.equal(v.an(ZB).length, 7); assert.equal(v.w.dev.find(d => d.device_type === 'ftl_relay' && d.location === ZP).status, 'relaying');
});
test('abgelehntes Einladen hält nicht auf, Abbrechen und eigenes Steuern beenden den Auftrag', async () => {
  const bord = [geraet('ftl_relay', B), ...[1, 2, 3].map(() => geraet('survey_drone', B)), ...vier(B)], u = welt({ dev: bord }), boese = bord[7].device_code; u.w.nein = (b, d) => b.command === 'stow' && d.device_code === boese; await u.sag('foothold BERTA', true); await u.lauf(90); assert.equal(u.an(ZB).length, 6); assert.equal(u.w.ort, B);
  const v = welt({ dev: vier(B) }); await v.sag('foothold BERTA', true); assert.match((await v.sag('cancel foothold')).text, /called off/); assert.equal(v.planer.p.stuetzpunkt, null); assert.match((await v.sag('cancel foothold')).text, /No foothold/); await v.sag('foothold BERTA', true); v.planer.vonHand('/replicants/' + ME + '/travel', { destination: XB }); assert.equal(v.planer.p.stuetzpunkt, null); await v.sag('foothold BERTA', true); await v.sag('stay'); assert.equal(v.planer.p.stuetzpunkt, null);
});
test('Rückfragen: Basis, unbekanntes System, eigene Zahlen, Platz im Schiff, zu weit weg', async () => {
  const { w, sag, planer } = welt({ dev: vier(B) }); assert.match((await sag('foothold HOME')).text, /your base already/); assert.match((await sag('foothold')).text, /Name a scanned system/); assert.match((await sag('foothold CARLA')).text, /scout CARLA/);
  assert.match((await sag('foothold BERTA with 2 survey drones and 5 mining drones')).text, /1 FTL Relay, 2 Survey Drones, 5 Mining Drones .*prints 1 FTL Relay and 2 Survey Drones and 1 Mining Drone \(230/); w.dev[0].stow_capacity = 6; assert.match((await sag('foothold BERTA')).text, /3 Survey Drones, 2 Mining Drones/); w.dev[0].stow_capacity = 3; assert.match((await sag('foothold BERTA')).text, /too little/); w.dev[0].stow_capacity = 10;
  POS.BERTA = 20; assert.match((await welt().sag('foothold BERTA')).text, /Careful: your nearest FTL Relay is 15 light years away/); POS.BERTA = 7; assert.equal(planer.p.stuetzpunkt, null); assert.equal(istFrei('foothold ALUBIANA with 3 survey drones and 4 mining drones'), false); assert.equal(istFrei('set up a foothold at ALUBIANA with 3 survey drones'), false);
});
test('Vorkommen bleiben offen: Sind alle Survey Drones beschäftigt und am Gürtel ist Platz, wird eine neue gedruckt', async () => {
  const site = n => ({ designation: B + '-SITE-' + n, resources_remaining_pct: { silicates: 100 } }), sucher = n => geraet('survey_drone', B, { status: 'tracking', tracking_site: B + '-SITE-' + n });
  const u = welt({ dev: [sucher(1), sucher(2)], sites: { [B]: [site(1), site(2)] } }), druck = x => x.w.post.filter(q => q[0] === 'print').length; Object.assign(u.planer.p, { ort: B, an: true, fern: ['system_hub'] }); u.planer.p.auto = { erkunden: true, nachdrucken: true }; await u.lauf(3); assert.equal(druck(u), 1); assert.ok(u.planer.p.log.some(x => /Survey Drone added to the print list/.test(x.text)));
  await u.lauf(150); assert.equal(druck(u), 3, 'bis fünf Vorkommen offen sind oder gesucht werden'); assert.ok(!u.w.post.some(x => x[1] === 'deactivate'), 'keines wird aufgegeben');
  const a = welt({ dev: [sucher(1)], sites: { [B]: [site(1)] } }); Object.assign(a.planer.p, { ort: B, an: true, fern: ['system_hub'] }); await a.lauf(3); assert.equal(druck(a), 0, 'abgeschaltet'); assert.match((await a.sag('print searchers on')).text, /^On/); assert.equal(a.planer.p.auto.nachdrucken, true); assert.equal(druck(a), 0); await a.lauf(3); assert.equal(druck(a), 0, 'ohne explore nicht');
});
test('Untätige Mining Drones leeren, was im System noch offen ist, auch die eines AMI Mining Controllers', async () => {
  const ami = geraet('ami_mining_controller', B), O = 'ANNA-1', S1 = O + '-SAL-1', unter = vier(XB, { controller_device_code: ami.device_code }), eigen = geraet('mining_drone', XB), fund = { [S1]: { ort: O, name: 'Wreck', mengen: { silicates: 200, structural: 200 }, leer: false } };
  const u = welt({ dev: [ami, ...unter, eigen], sites: { [O]: [{ designation: S1, site_type: 'salvage', resources_remaining_pct: { silicates: 100, structural: 50 } }] } }), zu = x => x.w.post.filter(q => q[0] === 'mining_drone' && q[1] === 'travel').length, ab = x => x.w.post.filter(q => q[1] === 'release').length;
  Object.assign(u.planer.p, { ort: B, an: true, funde: structuredClone(fund), fest: { [unter[0].device_code]: 'conductive' } }); u.planer.p.auto = { raeumen: true, versorgen: true, bergen: true }; await u.lauf(6); assert.equal(ab(u), 0, 'kurze Pausen zählen nicht'); assert.equal(zu(u), 1, 'die freie fliegt gleich, auch wenn niemand das Material braucht');
  await u.lauf(20); assert.equal(ab(u), 1); assert.equal(zu(u), 5); assert.deepEqual(u.planer.p.fest, {}); assert.ok(unter.every(d => !d.controller_device_code && d.travel.destination === O)); assert.ok(u.planer.p.log.some(x => /hands over .* to finish open sites/.test(x.text))); assert.ok(!u.planer.p.log.some(x => /problem/.test(x.text)));
  // Am Ziel bauen sie ab, und ist alles leer, geht es zurück zum Gürtel
  for (const d of [...unter, eigen]) Object.assign(d, { travel: null, location: O }); await u.lauf(10); assert.equal([...unter, eigen].filter(d => d.mining).length, 5);
  const v = welt({ dev: [ami, ...vier(XB, { controller_device_code: ami.device_code })], sites: { [O]: [{ designation: S1, site_type: 'salvage', resources_remaining_pct: { silicates: 0, structural: 0 } }] } }); Object.assign(v.planer.p, { ort: B, an: true, funde: structuredClone(fund) }); v.planer.p.auto = { raeumen: true, versorgen: true, bergen: true }; await v.lauf(30); assert.equal(ab(v) + zu(v), 0, 'ohne offene Stelle bleiben sie beim Controller'); assert.equal(v.planer.p.funde[S1].leer, true);
  const a = welt({ dev: [ami, ...vier(XB, { controller_device_code: ami.device_code })], sites: { [O]: [{ designation: S1, site_type: 'salvage', resources_remaining_pct: { silicates: 100 } }] } }); Object.assign(a.planer.p, { ort: B, an: true, funde: structuredClone(fund) }); a.planer.p.auto = { versorgen: true, bergen: true }; await a.lauf(30); assert.equal(ab(a) + zu(a), 0, 'finish sites off');
});
