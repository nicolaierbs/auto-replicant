// Zwei Replikanten auf einem Konto: T-1 mit dem Schiff, T-2 als Klon in einem System Hub
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Speicher, kurzlage } from '../store.js';
import { Planer, verteile } from '../planner.js';
import { befehl, nenne } from '../commands.js';
import { istFrei } from '../advisor.js';
import { brauchtZustimmung } from '../control.js';
import * as M from '../dashboard/model.js';

const S = 'TESTA', B = S + '-BELT-1', L5 = S + '-2-L5', A = 'AAAA0001', K = 'BBBB0002', SHIP = '5A1B0001', HUB = '5B0B0001', D1 = 'D0000001', D2 = 'D0000002', D3 = 'D0000003', BOT = 'F0000001';
function welt({ klon = true } = {}) {
  const w = { t: Date.parse('2026-01-01T10:00:00Z'), post: [], ort: B, hubOrt: L5, konto: 'individual', frei: 'private', vorrat: { structural: 500, conductive: 20, carbon: 200, volatiles: 5 }, sites: { [B + '-SITE-1']: { structural: 100, conductive: 100, carbon: 100, volatiles: 100 } } };
  const d = (device_code, device_type, replicant_code, x = {}) => ({ device_code, device_type, replicant_code, status: 'idle', location: B, stowed_in_device_code: null, operational_capacity: 100, features: [], in_control_range: true, ...x });
  w.dev = [d(SHIP, 'heaven_vessel', A, { features: ['print', 'cruise', 'surge', 'cradle'] }), d(D1, 'mining_drone', A), d(D2, 'mining_drone', A), ...(klon ? [d(HUB, 'system_hub', A, { features: ['cruise', 'cradle', 'relay'], location: L5, status: 'active' }), d(D3, 'mining_drone', K)] : [])];
  const sys = { system_scanned: true, star: { designation: S }, planets: [{ designation: S + '-2', type: 'ocean', orbital_distance_au: 1, scanned: true, moon_count: 0 }], asteroid_belt: { belts: [{ designation: B, resources: { structural: 'high', conductive: 'moderate', silicates: 'high', carbon: 'moderate', volatiles: 'moderate', rares: 'low' } }] } };
  const get = async p => {
    if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicant_cooperation: w.konto, replicants: [...(klon ? [{ replicant_code: K, current_star: S }] : []), { replicant_code: A, current_star: M.starOf(w.ort) }] }; // der Klon steht absichtlich vorn
    if (p === '/blueprints') return { blueprints: [{ device_type: 'mining_drone', print_time: 600, resources: { structural: 100, conductive: 10 } }, { device_type: 'system_hub', print_time: 57600, resources: { structural: 3000, conductive: 1500, carbon: 600, volatiles: 400 } }] };
    if (p.startsWith('/inventory')) return { locations: [{ location: B, items: { ...w.vorrat } }] };
    if (p === '/tutorials') return { tutorials: [] };
    if (p === '/locations/' + S) return structuredClone(sys);
    if (p === '/locations/' + B) return { resource_sites: Object.entries(w.sites).map(([designation, x]) => ({ designation, resources_remaining_pct: { ...x } })) };
    if (p.startsWith('/devices?')) return { devices: structuredClone(w.dev.filter(x => p.includes('replicant_code=' + x.replicant_code))) };
    if (p === '/replicants/' + A) return { name: 'T-1', location: w.ort, hosted_device_code: SHIP, printing: null, print_queue: [], cohort_permission: w.frei };
    if (p === '/replicants/' + K) return { name: 'T-2', location: w.hubOrt, hosted_device_code: HUB, cohort_permission: w.frei };
    throw Object.assign(new Error('Not found ' + p), { status: 404 });
  };
  const post = async (p, b) => {
    w.post.push([p, b]); if (b.dry_run) return { total_time_seconds: 60 }; const g = w.dev.find(q => p === '/devices/' + q.device_code); if (!g) return {};
    if (b.command === 'change_owner') { if (w.stur === g.device_code) throw new Error('Device is busy'); g.replicant_code = b.target; }
    if (b.command === 'start_mining' || b.command === 'retarget') { g.mining = { resource_type: b.resource_type }; g.status = 'mining'; } if (b.command === 'deactivate') { g.mining = null; g.status = 'idle'; } return {};
  };
  const sp = new Speicher({ get, post, stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'klon-')), 'state.json'), () => w.t); sp.live = true;
  const planer = new Planer(sp); return { w, sp, planer, sag: (t, ok) => befehl(t, { sp, planer, ok }), vor: async (ms = 80000) => { w.t += ms; for (const a of Object.values(sp.d.antworten)) a.t = 0; await planer.takt(); } };
}
const zuege = (w, c) => w.post.filter(([p]) => p === '/devices/' + c).map(([, b]) => b);

test('Der Plan bleibt beim ersten Replikanten, auch wenn der Klon im Konto vorn steht', async () => {
  const { w, planer, sp } = welt({ klon: false }); await planer.stand(); assert.equal(planer.p.replikant, A);
  const mit = welt(); mit.planer.p.replikant = A; await mit.sag('print mining drone'); await mit.vor();
  assert.deepEqual(mit.w.post.find(([p]) => /print$/.test(p)), ['/replicants/' + A + '/print', { device_type: 'mining_drone' }]); assert.equal(w.post.length, 0); assert.ok(sp);
});
test('Geräte beider Replikanten arbeiten für denselben Plan, das Wichtigste zuerst', async () => {
  const { w, planer, sag, vor } = welt(); planer.p.replikant = A; await sag('print system hub'); await vor();
  assert.deepEqual([D1, D2, D3].map(c => zuege(w, c)[0].resource_type), ['volatiles', 'volatiles', 'volatiles'], 'davon ist am wenigsten da');
  const b = await planer.bild(); assert.deepEqual(b.replikanten.map(r => [r.name, r.plan, r.geraete]), [['T-1', true, 4], ['T-2', false, 1]]); assert.equal(b.geraete.filter(d => d.code === HUB).length, 1, 'der Hub steht nur einmal da');
  assert.equal(b.geraete.find(d => d.code === D3).von, 'T-2'); assert.equal(b.geraete.find(d => d.code === HUB).bewohnt, 'T-2');
});
test('Fliegt das Schiff fort, hält der Klon den Betrieb am Laufen, aber nur mit Geräten in Reichweite', async () => {
  const { w, planer, sag, vor } = welt(); planer.p.replikant = A; await sag('print system hub'); w.ort = 'OTHER-1'; w.dev.find(d => d.device_code === D1).in_control_range = false; await vor();
  assert.equal(zuege(w, D1).length, 0); assert.equal(zuege(w, D2).length, 1); assert.equal(zuege(w, D3).length, 1); assert.equal(planer.p.fehler, 0);
  assert.equal((await planer.bild()).geraete.find(d => d.code === D1).jetzt.text.replace(/^.*, /, ''), 'out of control range'); assert.match((await sag('mine carbon with ' + D1)).text, /out of control range/);
  const ohne = welt({ klon: false }); await ohne.sag('print system hub'); ohne.w.ort = 'OTHER-1'; for (const d of ohne.w.dev) d.in_control_range = false; await ohne.vor(); assert.equal(ohne.w.post.length, 0, 'ohne Relay ist nichts erreichbar');
  for (const d of ohne.w.dev) d.in_control_range = true; await ohne.vor(); assert.ok(ohne.w.post.length > 0, 'ein Relay hält die Basis in Reichweite');
});
test('Ein Klon ohne eigene Geräte bekommt kein erfundenes Schiff, und sein Hub hat keinen Drucker', async () => {
  const { w, sp } = welt(); w.dev = w.dev.filter(d => d.device_code !== D3); const L = await sp.lage(), k = L.einheiten.find(e => e.code === K), text = kurzlage(L, sp);
  assert.deepEqual([k.geraete, k.wirt.device_type, k.druckt], [[], 'system_hub', false]); assert.match(text, /T-2 \(BBBB0002\)[\s\S]*lives in System Hub 5B0B0001, no printer/); assert.equal(M.druckt(null), true); assert.equal(M.druckt({ device_type: 'matrix_container', features: ['cradle'] }), false);
});
test('Reparieren nur, was die Maintenance Drone darf', async () => {
  const { w, planer, sag, vor } = welt(); planer.p.replikant = A; w.dev.push({ ...w.dev[1], device_code: BOT, device_type: 'maintenance_drone' }); for (const c of [D1, D3]) w.dev.find(d => d.device_code === c).operational_capacity = 80;
  assert.match((await sag('repair ' + D3)).text, /belongs to T-2/); planer.p.an = true; planer.p.ort = B; await vor(); assert.deepEqual(zuege(w, BOT), [{ command: 'repair', target: D1 }]); assert.deepEqual(planer.p.reparaturen, []);
  for (const x of [{ konto: 'shared' }, { frei: 'public' }]) { const e = welt(); e.planer.p.replikant = A; Object.assign(e.w, x); e.w.dev.push({ ...e.w.dev[1], device_code: BOT, device_type: 'maintenance_drone' }); e.w.dev.find(d => d.device_code === D3).operational_capacity = 80; await e.sag('repair ' + D3); await e.vor(); assert.deepEqual(zuege(e.w, BOT), [{ command: 'repair', target: D3 }]); }
});
test('Replikanten beim Namen nennen', async () => {
  const { w, planer, sag } = welt(); planer.p.replikant = A; const alle = (await planer.stand()).alle;
  for (const t of ['T-2: travel to planet 2', 'travel T-2 to planet 2', 'travel to planet 2 with t-2', K + ' travel to planet 2']) { const n = nenne(t, alle); assert.deepEqual([n.wer.code, n.rest], [K, 'travel to planet 2'], t); }
  assert.equal(nenne('mine carbon with ' + D1, alle).wer, null); assert.equal(nenne('travel to TT-2', alle).wer, null);
  assert.match((await sag('replicants')).text, /T-1 \(AAAA0001\): at TESTA-BELT-1, lives in HEAVEN Vessel.*\nT-2 \(BBBB0002\): at TESTA-2-L5, lives in System Hub 5B0B0001, owns 1 device$/); assert.match((await sag('status T-2')).text, /^T-2/); assert.match((await sag('T-2')).text, /^T-2/); assert.match((await sag('status')).text, /\nT-2/);
  await sag('T-2: scan system'); assert.equal(w.post.at(-1)[0], '/replicants/' + K + '/scan'); await sag('scan system'); assert.equal(w.post.at(-1)[0], '/replicants/' + A + '/scan');
  w.post.length = 0; const f = await sag('T-2: travel to belt'); assert.equal(f.frage, 'Depart'); assert.match(f.text, /stops protecting/); assert.equal(w.post.length, 0); await sag('T-2: travel to belt', true); assert.deepEqual(w.post, [['/devices/' + HUB, { command: 'travel', destination: B }]]);
  w.post.length = 0; assert.equal((await sag('travel to planet 2')).frage, 'Depart'); assert.equal(w.post[0][0], '/replicants/' + A + '/travel');
});
test('Übergeben fragt erst nach und lässt Bewohntes, wo es ist', async () => {
  const { w, planer, sag } = welt(); planer.p.replikant = A;
  const f = await sag('give all mining drones to T-2'); assert.equal(f.frage, 'Hand over'); assert.match(f.text, /D0000001, Mining Drone D0000002\?/); assert.match(f.text, /only repairs devices of its own replicant/); assert.equal(w.post.length, 0);
  await sag('give all mining drones to T-2', true); assert.deepEqual(w.post.map(([p, b]) => [p, b.command, b.target]), [D1, D2].map(c => ['/devices/' + c, 'change_owner', K]));
  for (const a of Object.values((planer.sp.d.antworten))) a.t = 0; assert.match((await sag('give everything to T-1')).text, /Mining Drone D0000001, Mining Drone D0000002, Mining Drone D0000003\?/);
  assert.match((await sag('give ' + SHIP + ' to T-2')).text, /nothing to hand over/i); assert.equal((await sag('give ' + HUB + ' to T-2')).frage, 'Hand over', 'dem Bewohner selbst schon'); assert.match((await sag('give ' + D1 + ' to Bob')).text, /T-1 and T-2/);
  assert.match((await sag('give something to T-2')).text, /Which devices/); const allein = welt({ klon: false }); assert.match((await allein.sag('give ' + D1 + ' to T-2')).text, /only one replicant/);
  const z = welt(); z.planer.p.replikant = A; z.w.stur = D2; const r = await z.sag('give all mining drones to T-2', true); assert.match(r.text, /1 of 2 handed over to T-2, then it stopped at Mining Drone D0000002: Device is busy/);
  assert.equal(istFrei('give all mining drones at the belt to T-2'), false); assert.equal(brauchtZustimmung('change_owner', false), true);
});
test('Mining Drones: zuerst, wovon am wenigsten da ist, ohne Hin und Her', async () => {
  const e = Object.fromEntries(M.RES.map(r => [r, 5])), n = { structural: 500, conductive: 500, silicates: 0, carbon: 500, volatiles: 500, rares: 0 }, rest = { structural: 100, conductive: 100, silicates: 100, carbon: 100, volatiles: 8, rares: 100 }, vorrat = { structural: 900, conductive: 275, carbon: 360, volatiles: 137 };
  const z = (l, v = vorrat) => verteile(l, null, n, rest, e, undefined, v).map(x => [x.code, x.nach]);
  assert.deepEqual(z(['a', 'b', 'c'].map(code => ({ code, r: null }))), [['a', 'volatiles'], ['b', 'volatiles'], ['c', 'conductive']], 'zwei Drohnen reichen für 8 Einheiten');
  assert.deepEqual(z([{ code: 'a', r: 'carbon' }], { ...vorrat, volatiles: 200 }), [], 'kein Wechsel wegen kleiner Unterschiede'); assert.deepEqual(z([{ code: 'a', r: 'structural' }]), [['a', 'volatiles']]);
  assert.deepEqual(z([{ code: 'a', r: 'structural', fest: true }]), [], 'von Hand gestellt bleibt'); assert.deepEqual(z(['a', 'b', 'c'].map(code => ({ code, r: 'volatiles' }))), [['a', 'conductive']], 'eine zu viel geht weiter');
  // Ohne jede Bestellung steht trotzdem keine herum
  const { w, planer, vor } = welt(); Object.assign(planer.p, { replikant: A, an: true, ort: B }); planer.sp.d.ziel = null; await vor(); assert.deepEqual([D1, D2, D3].map(c => zuege(w, c).map(b => b.resource_type)), [['volatiles'], ['volatiles'], ['volatiles']]);
  w.sites[B + '-SITE-1'].volatiles = 0; for (const c of [D1, D2, D3]) Object.assign(w.dev.find(d => d.device_code === c), { mining: null, status: 'idle' }); await vor(200000); assert.deepEqual([D1, D2, D3].map(c => zuege(w, c).at(-1).resource_type), ['conductive', 'conductive', 'conductive']);
  w.sites = {}; for (const c of [D1, D2, D3]) Object.assign(w.dev.find(d => d.device_code === c), { mining: null, status: 'idle' }); const bisher = w.post.length; await vor(200000); assert.equal(w.post.length, bisher, 'ohne offenes Vorkommen lehnt der Server ab, also kein Versuch');
});

// Klonen: der Auftrag wartet auf Matrix und Hub, verstaut, kopiert genau einmal und hört dann auf
const Q = '4A7B0001', LM = '4A7B0002', AF = 'AF000001';
function klonwelt() {
  const u = welt({ klon: false }), { w, sp } = u, g = sp.quelle.get, po = sp.quelle.post, d = (device_code, device_type, x = {}) => ({ device_code, device_type, replicant_code: A, status: 'idle', location: B, stowed_in_device_code: null, operational_capacity: 100, features: [], in_control_range: true, ...x }), dev = c => w.dev.find(x => x.device_code === c);
  w.dev.push(d(Q, 'replicant_matrix', { status: 'stowed', location: null, stowed_in_device_code: SHIP })); w.neu = false; w.verloren = false; w.nein = null;
  sp.quelle.get = async p => {
    if (p === '/blueprints') { const b = await g(p); b.blueprints.push({ device_type: 'empty_replicant_matrix', print_time: 14400, resources: { conductive: 400 } }); return b; }
    if (w.neu && p === '/accounts/me') { const a = await g(p); a.replicants.unshift({ replicant_code: K, current_star: S }); return a; }
    if (p === '/replicants/' + K) return { name: 'T-2', location: dev(HUB).location, hosted_device_code: HUB };
    if (p === '/replicants/' + A) return { ...(await g(p)), print_queue: ['system_hub'].map(device_type => ({ device_type })) }; // der Drucker wartet, damit hier nichts anderes passiert
    return g(p);
  };
  sp.quelle.post = async (p, b) => {
    if (w.nein && w.nein === b.command) { await po(p, b); throw new Error('Not right now'); } const r = await po(p, b), x = dev(p.split('/').pop());
    if (b.command === 'stow') { assert.equal(x.device_type, 'empty_replicant_matrix'); assert.equal(dev(b.target).location, x.location); x.stowed_in_device_code = b.target; x.location = null; x.status = 'stowed'; dev(b.target).stowed_devices = [{ device_code: x.device_code, device_type: x.device_type }]; }
    if (b.command === 'replicate') { const m = dev(b.target); assert.equal(x.device_code, Q); if (m.device_type !== 'empty_replicant_matrix') throw new Error('Target is not empty'); assert.equal(m.stowed_in_device_code, HUB); Object.assign(m, { device_type: 'replicant_matrix', replicant_code: K }); dev(HUB).hosting_replicant = { name: 'T-2' }; dev(HUB).stowed_devices[0].device_type = 'replicant_matrix'; w.neu = true; if (w.verloren) throw new Error('timeout'); return { status: 'replicated', new_replicant_code: K, new_replicant_name: 'T-2' }; }
    return r;
  };
  const befehle = () => w.post.filter(([, b]) => /stow|replicate|activate|compact|travel/.test(b.command || '')).map(([p, b]) => p.slice(9) + ' ' + b.command + ' ' + b.target);
  return { ...u, dev, befehle, matrix: x => w.dev.push(d(LM, 'empty_replicant_matrix', x)), hub: x => w.dev.push(d(HUB, 'system_hub', { features: ['cruise', 'cradle', 'relay', 'modular'], stowed_devices: [], ...x })) };
}
test('Klonen: wartet auf Matrix und Hub, verstaut, kopiert genau einmal und rührt den Hub danach nicht an', async () => {
  const u = klonwelt(), { sag, vor, planer, befehle } = u; assert.match((await sag('replicate')).text, /takes a new Empty Replicant Matrix and a new System Hub/); assert.equal(planer.p.klon, null);
  await sag('print empty replicant matrix'); await sag('print system hub'); assert.equal((await sag('replicate')).frage, 'Replicate'); assert.equal(planer.p.klon, null); assert.match((await sag('replicate', true)).text, /T-1 will be copied into the System Hub, once the Empty Replicant Matrix and the System Hub are printed/);
  assert.match((await sag('plan')).text, /Copy of T-1 into the System Hub, once the/); assert.match((await planer.bild()).klon, /are printed/); await vor(); u.matrix(); await vor(); assert.match((await planer.bild()).klon, /once the System Hub is printed/); assert.deepEqual(befehle(), []);
  u.hub(); await vor(); assert.deepEqual(befehle(), [LM + ' stow ' + HUB]); await vor(); assert.deepEqual(befehle(), [LM + ' stow ' + HUB, Q + ' replicate ' + LM]); assert.equal(planer.p.klon, null); assert.match(planer.p.log.map(l => l.text).join('\n'), /Replicated: T-2 \(BBBB0002\) now lives in System Hub 5B0B0001/);
  for (let i = 0; i < 5; i++) await vor(); assert.equal(befehle().length, 2, 'danach Schluss'); const b = await planer.bild(); assert.deepEqual(b.replikanten.map(r => [r.name, r.plan]), [['T-1', true], ['T-2', false]]); assert.match((await sag('replicate in ' + HUB, true)).text, /already lives/);
});
test('Klonen: nur am Ort des Schiffs, nicht in einen gefalteten oder bewohnten Hub, und zurücknehmen geht', async () => {
  const u = klonwelt(), { w, sag, vor, planer, befehle, dev } = u; u.matrix(); u.hub({ status: 'compacted' }); await sag('replicate', true); await vor(); dev(HUB).status = 'unfurling'; await vor(); assert.deepEqual(befehle(), []); assert.match((await planer.bild()).klon, /unfolded hub are in the same place/);
  Object.assign(dev(HUB), { status: 'idle', location: S + '-2-L5' }); await vor(); Object.assign(dev(HUB), { location: B, travel: { destination: L5, arrives_at: new Date(w.t + 9e8).toISOString() } }); await vor(); delete dev(HUB).travel; dev(HUB).hosting_replicant = { name: 'X' }; await vor(); assert.deepEqual(befehle(), []);
  delete dev(HUB).hosting_replicant; assert.match((await sag('cancel replicate')).text, /will not be copied/); await vor(); assert.deepEqual(befehle(), []); assert.match((await sag('replicate in ' + D1, true)).text, /can’t house a replicant/); assert.match((await sag('replicate in ' + SHIP, true)).text, /already lives/); await sag('replicate in ' + HUB, true); await vor(); await vor(); assert.equal(befehle().length, 2);
});
test('Klonen: ein Nein des Servers wird später noch einmal versucht, eine verlorene Antwort macht keinen zweiten Klon', async () => {
  const u = klonwelt(), { w, sag, vor, planer, befehle } = u; u.matrix(); u.hub(); await sag('replicate', true); w.nein = 'stow'; await vor(); await vor(); assert.equal(befehle().length, 1); assert.equal(planer.p.an, true); assert.match(planer.p.log.map(l => l.text).join('\n'), /Replicating had a problem/); w.nein = null; await vor(300000); assert.equal(befehle().length, 2);
  w.verloren = true; await vor(); assert.equal(befehle().filter(x => /replicate/.test(x)).length, 1); assert.ok(planer.p.klon); await vor(300000); await vor(); assert.equal(planer.p.klon, null); assert.equal(befehle().filter(x => /replicate/.test(x)).length, 1); assert.match(planer.p.log.map(l => l.text).join('\n'), /Replicated: T-2/);
});
