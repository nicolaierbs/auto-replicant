import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Speicher } from '../store.js';
import { Planer, restmengen, verteile, vorschau, stelle } from '../planner.js';
import { befehl, findeTyp, findeOrt } from '../commands.js';
import { geschlafen } from '../control.js';

const S = 'TESTA', B = S + '-BELT-1', ME = 'AAAA0001', SHIP = '5A1B0001', D1 = 'D0000001', D2 = 'D0000002', SU = 'E0000001', BOT = 'F0000001';
const iso = t => new Date(t).toISOString();
function welt() {
  const w = { t: Date.parse('2026-01-01T10:00:00Z'), post: [], print: null, queue: [], ort: B, kaputt: false, vorrat: { structural: 10 }, bergung: { rares: 100, volatiles: 100 }, pct: { structural: 100, conductive: 100, silicates: 100, carbon: 100, volatiles: 100, rares: 100 } };
  const d = (device_code, device_type, x = {}) => ({ device_code, device_type, status: 'idle', location: B, stowed_in_device_code: null, operational_capacity: 100, features: [], ...x });
  w.dev = [d(SHIP, 'heaven_vessel'), d(D1, 'mining_drone', { mining: { resource_type: 'structural' }, status: 'mining', operational_capacity: 90 }), d(D2, 'mining_drone', { operational_capacity: 94 }), d(SU, 'survey_drone', { status: 'tracking', tracking_site: B + '-SITE-1' })];
  const sys = { system_scanned: true, star: { designation: S, spectral_type: 'K1' }, planets: [{ designation: S + '-1', type: 'dwarf', orbital_distance_au: 1, scanned: false }, { designation: S + '-2', type: 'ocean', orbital_distance_au: 1.5, scanned: false, in_habitable_zone: true }], asteroid_belt: { belts: [{ designation: B, inner_radius_au: 2, outer_radius_au: 3, resources: { structural: 'high', conductive: 'moderate', silicates: 'high', carbon: 'moderate', volatiles: 'moderate', rares: 'low' } }] }, outer_system: { kuiper: { designation: S + '-KUIPER', distance_au: 20 } } };
  const bp = (device_type, print_time, resources) => ({ device_type, print_time, resources });
  const get = async p => {
    if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicants: [{ replicant_code: ME, current_star: S }] };
    if (p === '/blueprints') return { blueprints: [bp('mining_drone', 600, { structural: 100, conductive: 50 }), bp('survey_drone', 300, { structural: 60, rares: 5 }), bp('ami_mining_controller', 1800, { structural: 150 }), bp('maintenance_drone', 900, { structural: 150 })] };
    if (p.startsWith('/inventory')) return { locations: [{ location: B, items: { ...w.vorrat } }] };
    if (p === '/tutorials') return { tutorials: [] };
    if (p === '/locations/' + S) return structuredClone(sys);
    if (p === '/locations/' + B) return { resource_sites: [{ designation: B + '-SITE-0', resources_remaining_pct: { ...w.pct } }] };
    if (p === '/locations/' + S + '-1') return { resource_sites: [{ designation: S + '-1-SAL-1', site_type: 'salvage', resources_remaining_pct: { ...w.bergung } }] };
    if (p.startsWith('/devices?')) return { devices: structuredClone(w.dev) };
    return { name: 'T-1', location: w.ort, hosted_device_code: SHIP, printing: w.print, print_queue: w.queue.map(device_type => ({ device_type })) };
  };
  const post = async (p, b) => { if (w.kaputt) throw new Error('refused'); const g = w.dev.find(q => p === '/devices/' + q.device_code); if (b.command === 'retarget' && 'target' in b) throw new Error('target: Unknown field.'); if (b.command === 'start_mining' && g.mining) throw new Error('Already mining'); if (b.command === 'search' && g.tracking_site) throw new Error('Cannot search while tracking a site'); if (b.command === 'search' && (w.sites || []).length >= 5) throw new Error('Maximum active sites (5) reached at this belt'); if (b.command === 'deactivate') { g.mining = null; g.status = 'idle'; if (g.tracking_site) { for (const k of ['sites', 'fernSites']) if (w[k]) w[k] = w[k].filter(x => x.designation !== g.tracking_site); g.tracking_site = null; } } if (p.endsWith('/travel') && !b.dry_run && w.print) throw new Error('Cannot travel while printing'); w.post.push([p, b]); if (p.endsWith('/print')) w.queue.push(b.device_type); const x = w.dev.find(q => p === '/devices/' + q.device_code); if (x && b.resource_type) { x.mining = { resource_type: b.resource_type }; x.status = 'mining'; } if (b.command === 'repair') x.status = 'repairing'; return b.dry_run ? { total_time_seconds: 60 } : { status: 'ok' }; };
  const sp = new Speicher({ get, post, stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'plan-')), 'state.json'), () => w.t); sp.live = true;
  const planer = new Planer(sp), sag = (t, ok) => befehl(t, { sp, planer, ok });
  const vor = async ms => { w.t += ms; for (const a of Object.values(sp.d.antworten)) a.t = 0; await planer.takt(); };
  return { w, sp, planer, sag, vor };
}

test('ohne Auftrag fasst der Planer nichts an', async () => { const { w, vor } = welt(); await vor(10000); await vor(60000); assert.equal(w.post.length, 0); });
test('Druckliste: ein Auftrag nach dem anderen, keiner doppelt', async () => {
  const { w, planer, sag, vor } = welt(); assert.match((await sag('print survey drone')).text, /added/); await sag('Please print 2 mining drones.');
  assert.deepEqual(planer.p.drucke, ['survey_drone', 'mining_drone', 'mining_drone']);
  await vor(10000); await vor(10000); await vor(70000); const dr = () => w.post.filter(x => x[0].endsWith('/print')).map(x => x[1].device_type); assert.deepEqual(dr(), ['survey_drone']);
  w.queue = []; w.print = { device_type: 'survey_drone', started_at: iso(w.t), completes_at: iso(w.t + 300000) }; await vor(10000); await vor(70000);
  assert.deepEqual(planer.p.drucke, ['mining_drone', 'mining_drone']); assert.deepEqual(dr(), ['survey_drone']);
  w.print = null; await vor(10000); assert.deepEqual(dr(), ['survey_drone', 'mining_drone']);
});
test('ein schon laufender Druck gleichen Typs zählt nicht zur Liste', async () => {
  const { w, planer, sag, vor } = welt(); w.print = { device_type: 'mining_drone', started_at: iso(w.t), completes_at: iso(w.t + 600000) }; await sag('print mining drone'); await vor(10000); assert.deepEqual(planer.p.drucke, ['mining_drone']);
});
test('Schiff im selben System unterwegs: kein Druck, aber die Mining Drones an der Basis arbeiten weiter', async () => {
  const { w, sag, vor } = welt(); await sag('print survey drone'); w.ort = S + '-KUIPER'; w.post.length = 0; for (const d of w.dev) if (d.device_type === 'mining_drone') Object.assign(d, { mining: null, status: 'idle' }); await vor(10000);
  assert.ok(w.post.some(x => x[1].command === 'start_mining'), 'freie Drohnen bekommen Arbeit'); assert.ok(!w.post.some(x => x[0].endsWith('/print')));
});
test('Schiff im Flug oder in einem anderen System: der Plan wartet', async () => { for (const ort of [null, 'TESTB']) { const { w, sag, vor } = welt(); await sag('print survey drone'); w.ort = ort; w.post.length = 0; for (const d of w.dev) if (d.device_type === 'mining_drone') Object.assign(d, { mining: null, status: 'idle' }); await vor(10000); assert.equal(w.post.length, 0); } });
test('Reparaturen: nacheinander, Suchdrohne nur nach Rückfrage, Tempo wird gemessen', async () => {
  const { w, sp, planer, sag, vor } = welt(); await sag('repair all'); assert.deepEqual(planer.p.reparaturen, [D1, D2]); assert.ok((await sag('repair ' + SU)).frage); assert.equal(planer.p.reparaturen.length, 2);
  await vor(10000); assert.ok(!w.post.some(x => x[1].command === 'repair'), 'noch keine Maintenance Drone');
  const bot = { device_code: BOT, device_type: 'maintenance_drone', status: 'idle', location: B, stowed_in_device_code: null, operational_capacity: 100 }; w.dev.push(bot); await vor(10000); await vor(30000);
  const rep = () => w.post.filter(x => x[1].command === 'repair').map(x => x[1].target); assert.deepEqual(rep(), [D1]);
  bot.repair = { eta_seconds: 90, progress_percent: 10, started_at: iso(w.t - 10000), target_device_code: D1 }; for (const a of Object.values(sp.d.antworten)) a.t = 0;
  const b = await planer.bild(), z = c => b.geraete.find(x => x.code === c); assert.equal(z(D1).jetzt.bis, w.t + 90000, 'Ende laut Server'); assert.equal(z(D2).danach.find(x => x.text === 'Repair').ab, w.t + 90000); assert.equal(z(BOT).jetzt.bis, w.t + 90000);
  delete bot.repair; bot.status = 'idle'; w.dev.find(x => x.device_code === D1).operational_capacity = 100; await vor(60000); assert.deepEqual(rep(), [D1, D2]); assert.ok(planer.p.tempo > 0);
});
test('Drohnen: verteilt nach Bedarf, meidet Erschöpftes, lässt Handbetrieb in Ruhe', () => {
  const e = { structural: 7, conductive: 5, silicates: 7, carbon: 5, volatiles: 5, rares: 3 }, voll = Object.fromEntries(Object.keys(e).map(r => [r, 500])), t = { structural: 70, conductive: 10 };
  assert.deepEqual(verteile([{ code: 'a', r: 'carbon' }, { code: 'b', r: 'conductive' }], t, t, voll, e), [{ code: 'a', von: 'carbon', nach: 'structural' }]);
  assert.equal(verteile([{ code: 'b', r: 'conductive' }], t, t, { ...voll, conductive: 0 }, e)[0].nach, 'structural');
  assert.deepEqual(verteile([{ code: 'a', r: 'carbon', fest: true }], t, t, voll, e), []);
});
test('Restmengen: Prozent mal Gesamtmenge über alle Vorkommen', () => {
  const r = restmengen({ resource_sites: [{ designation: 'A', resources_remaining_pct: { carbon: 50 } }, { designation: 'B', resources_remaining_pct: { carbon: 100 } }] }, { A: { carbon: 60 }, B: { carbon: 210 } }); assert.equal(r.carbon, 240); assert.equal(restmengen(null, {}).carbon, Infinity); assert.equal(restmengen({ resource_sites: [] }, {}).carbon, 0);
});
test('Vorschau: Drucke folgen aufeinander, Unmögliches bekommt keine Zeit', () => {
  const e = { structural: 7, conductive: 5, silicates: 7, carbon: 5, volatiles: 5, rares: 3 }, basis = { jetzt: 0, drohnen: [{ code: 'a', r: 'structural' }], stock: { structural: 60 }, kosten: { x: { structural: 60 }, y: { structural: 70 }, z: { rares: 90 } }, dauer: { x: 300, y: 300, z: 300 }, laufend: { typ: 'q', bis: 120000 }, ertrag: e };
  const v = vorschau({ ...basis, rest: { structural: 500, conductive: 0, silicates: 0, carbon: 0, volatiles: 0, rares: 5 }, drucke: ['x', 'y', 'z'] });
  assert.equal(v.drucke[0].von, 120000); assert.ok(v.drucke[1].von >= v.drucke[0].bis); assert.equal(v.drucke[2].von, null);
});
test('von Hand geht vor: Umstellung bleibt, geleerter Drucker hält den Plan an', async () => {
  const { w, planer, sag, vor } = welt(); await sag('print survey drone'); await sag('mine carbon with ' + D1.toLowerCase()); await vor(80000); await vor(80000); assert.equal(w.dev.find(x => x.device_code === D1).mining.resource_type, 'carbon');
  planer.vonHand('/replicants/' + ME + '/print', { command: 'clear_queue' }); assert.equal(planer.p.an, false); w.queue = []; const n = w.post.length; await vor(80000); assert.equal(w.post.length, n);
  assert.match((await sag('resume')).text, /running again/); await vor(80000); assert.ok(w.post.length > n);
});
test('nach fünf Fehlern hält der Plan an', async () => { const { w, planer, sag, vor } = welt(); await sag('print survey drone'); w.kaputt = true; for (let i = 0; i < 6; i++) await vor(70000); assert.equal(planer.p.an, false); assert.match(planer.p.grund, /refused/); });
test('Reisen und Suchen fragen erst nach', async () => {
  const { w, sag } = welt(), a = await sag('fly to kuiper'); assert.equal(a.frage, 'Depart'); assert.deepEqual(w.post.map(x => x[1].dry_run), [true]); await sag('fly to kuiper', true); assert.deepEqual(w.post[1][1], { destination: S + '-KUIPER' });
  assert.ok((await sag('search')).frage); assert.ok((await sag('travel ' + SU + ' to planet 2')).frage); assert.equal(w.post.length, 2);
});
test('Fragen lösen nie einen Befehl aus', async () => {
  const { w, sag } = welt(); for (const f of ['status', 'plan', 'print queue', 'when is the next print?', 'stock', 'how much carbon do we have', 'devices', 'recommendations', 'what should I do next?', 'help', 'tell me a story', '']) assert.ok((await sag(f)).text.length > 3, f);
  assert.equal(w.post.length, 0); assert.ok((await sag('tell me a story')).unbekannt); assert.match((await sag('repair 12345678')).text, /no device/);
});
test('Empfehlungen: Zeitpunkt bleibt, bewohnbare Zone zuerst, ausblenden wirkt', async () => {
  const { w, planer, sag } = welt(); planer.p.auto = {}; await sag('print survey drone'); const a = (await planer.bild()).empfehlungen.find(x => x.id === 'explore'); assert.match(a.text, /TESTA-2/); assert.ok(a.am > w.t); w.t += 50000;
  assert.equal((await planer.bild()).empfehlungen.find(x => x.id === 'explore').t, a.t); await sag('dismiss explore'); assert.ok(!(await planer.bild()).empfehlungen.some(x => x.id === 'explore'));
});
test('Namen: Geräte und Orte', () => {
  const p = ['mining_drone', 'survey_drone', 'ami_mining_controller'].map(device_type => ({ device_type })); assert.equal(findeTyp('controller', p), 'ami_mining_controller'); assert.equal(findeTyp('Mining Drones', p), 'mining_drone'); assert.equal(findeTyp('drone', p), null); assert.equal(findeOrt('sol', null), 'SOL'); assert.equal(findeOrt('the moon base', null), null);
});

test('Bergung: hin, abbauen, zurück, und nur mit Auftrag', async () => {
  const { w, sp, planer, sag, vor } = welt(), d = c => w.dev.find(x => x.device_code === c), zuege = () => w.post.filter(x => x[0].startsWith('/devices/')).map(x => [x[0].slice(9), x[1].command, x[1].destination || x[1].resource_type]);
  assert.match((await sag('salvage planet 1')).text, /No salvage site is known/);
  sp.ereignis({ id: '9', event: 'salvage.discovered', category: 'salvage', created_at: iso(w.t), payload: { designation: S + '-1-SAL-1', location: S + '-1', name: 'Old Probe', resources: { rares: 150, volatiles: 75 } } });
  const e = (await planer.bild()).empfehlungen.find(x => x.id === 'salvage-' + S + '-1'); assert.match(e.text, /Old Probe hold 75 Volatiles, 150 Rares/); assert.equal(e.befehl, 'salvage ' + S + '-1 with 1 drone'); await vor(10000); assert.equal(w.post.length, 0);
  assert.match((await sag('salvage planet 1 with ' + D1 + ' ' + D2)).text, /come back/); await vor(10000); assert.deepEqual(zuege(), [[D1, 'travel', S + '-1'], [D2, 'travel', S + '-1']]); assert.equal(planer.arbeit, true);
  for (const c of [D1, D2]) Object.assign(d(c), { location: S + '-1', mining: null, status: 'idle' }); w.post.length = 0; await vor(40000); assert.deepEqual(zuege().map(x => x[2]).sort(), ['rares', 'volatiles']);
  w.post.length = 0; w.bergung = { rares: 0, volatiles: 0 }; await vor(80000); assert.deepEqual(zuege(), [[D1, 'travel', B], [D2, 'travel', B]]);
  for (const c of [D1, D2]) Object.assign(d(c), { location: B, mining: null, status: 'idle' }); w.post.length = 0; await vor(80000); assert.equal(planer.p.bergung, null); assert.equal(w.post.length, 0); assert.ok(!(await planer.bild()).empfehlungen.some(x => x.id.startsWith('salvage')));
});
test('wach bleiben nur bei machbarer Arbeit', async () => {
  const { w, planer, sag, vor } = welt(); await vor(10000); assert.equal(planer.arbeit, false); w.pct.rares = 0; await sag('print survey drone'); await vor(10000); assert.equal(planer.arbeit, true, 'Structural fehlt noch und wird abgebaut'); await sag('stay awake off'); await vor(10000); assert.equal(planer.arbeit, false, 'abgeschaltet'); await sag('stay awake on'); w.vorrat.structural = 60; await vor(10000); assert.equal(planer.arbeit, false, 'Rares fehlen und sind nirgends zu holen');
  const su = w.dev.find(d => d.device_code === SU), alt = { ...su }; Object.assign(su, { status: 'searching', tracking_site: null }); await vor(10000); assert.equal(planer.arbeit, true, 'es wird danach gesucht'); Object.assign(su, alt);
  w.pct.rares = 100; await vor(10000); assert.equal(planer.arbeit, true); await sag('pause'); assert.equal(planer.arbeit, false); assert.ok(geschlafen(0, 3600000)); assert.ok(!geschlafen(0, 12000));
});

test('Leerlauf: fürs Ziel sammeln, Erschöpftes nie vorschlagen, Handbetrieb nicht zur Bergung holen', async () => {
  const { w, sp, planer, sag, vor } = welt(), d = c => w.dev.find(x => x.device_code === c), los = () => w.post.filter(x => /mining|retarget/.test(x[1].command)).map(x => [x[0].slice(9), x[1].resource_type]);
  planer.p.auto = {}; Object.assign(d(D1), { mining: null, status: 'idle' }); sp.d.ziel = 'mining_drone'; Object.assign(w.vorrat, { structural: 60, rares: 5 }); w.pct.structural = 0; await sag('print survey drone'); await vor(10000);
  assert.deepEqual(los().map(x => x[1]), ['conductive', 'conductive'], 'Druck ist gedeckt, dem Ziel fehlt noch Conductive');
  const leer = async () => (await planer.bild()).empfehlungen.find(x => x.id === 'site-leer'); assert.equal(await leer(), undefined, 'neue Survey Drone ist schon geplant'); Object.assign(d(SU), { tracking_site: null, status: 'idle' }); for (const a of Object.values(sp.d.antworten)) a.t = 0; assert.match((await leer()).text, /no Structural left/); assert.equal((await leer()).befehl, 'search');
  for (const c of [D1, D2]) Object.assign(d(c), { mining: null, status: 'idle' }); sp.d.ziel = null; w.post.length = 0; await vor(80000); assert.deepEqual(los(), []);
  const e = (await planer.bild()).empfehlungen.find(x => x.id === 'idle'); assert.ok(!/structural/.test(e.befehl)); assert.match(e.text, /2 Mining Drones are idle/);
  await sag('mine carbon with ' + D1); sp.ereignis({ id: '9', event: 'salvage.discovered', category: 'salvage', created_at: iso(w.t), payload: { designation: S + '-1-SAL-1', location: S + '-1', name: 'P', resources: { rares: 9 } } }); await sag('salvage planet 1 with 2 drones'); assert.deepEqual(planer.p.bergung.codes, [D2]);
});

test('mehrere Bergungsstellen: die ergiebigste wird benannt', () => {
  const o = (designation, rares, site_type = 'salvage') => ({ designation, site_type, resources_remaining_pct: { rares } }), g = { A: { rares: 150 }, B: { rares: 103 } };
  assert.deepEqual(stelle({ resource_sites: [o('A', 100), o('B', 100)] }, 'rares', g), { target: 'A' }); assert.deepEqual(stelle({ resource_sites: [o('A', 0), o('B', 50)] }, 'rares', g), { target: 'B' });
  assert.deepEqual(stelle({ resource_sites: [o('A', 100)] }, 'rares', g), {}); assert.deepEqual(stelle({ resource_sites: [o('A', 1, 'belt'), o('B', 1, 'belt')] }, 'rares', g), {}); assert.deepEqual(stelle(null, 'rares', g), {});
});

// Erweiterte Welt: Lager je Ort, Transporter und fliegende Geräte
const T1 = 'C0000001', T2 = 'C0000002', SU2 = 'E0000002', P1 = S + '-1', P2 = S + '-2';
function flotte(lager) {
  const u = welt(), { w, sp } = u, g = sp.quelle.get, po = sp.quelle.post; w.lager = { [B]: w.vorrat, ...lager }; w.monde = {}; w.sites = null; w.fehler = null;
  const dev = c => w.dev.find(x => x.device_code === c), neu = (device_code, device_type, x = {}) => { const d = { device_code, device_type, status: 'idle', location: B, stowed_in_device_code: null, operational_capacity: 100, features: /transport/.test(device_type) ? ['cruise', 'transport'] : [], ...(/transport/.test(device_type) ? { cargo: [], cargo_used: 0, cargo_capacity: device_type === 'transport_hauler' ? 80 : 20 } : {}), ...x }; w.dev.push(d); for (const a of Object.values(sp.d.antworten)) a.t = 0; return d; };
  sp.quelle.get = async p => {
    if (p.startsWith('/inventory')) return { locations: Object.entries(w.lager).map(([location, items]) => ({ location, items: { ...items } })) };
    if (p === '/locations/' + S) { const s = await g(p); for (const x of s.planets) { x.scanned = !!(w.gescannt || []).includes(x.designation); x.moon_count = (w.monde[x.designation] || []).length; } return s; }
    if (w.monde[p.slice(11)]) return { moons: w.monde[p.slice(11)].map(designation => ({ designation, scanned: (w.gescannt || []).includes(designation) })) };
    if (p === '/locations/' + B && w.sites) return { resource_sites: structuredClone(w.sites) };
    return g(p);
  };
  sp.quelle.post = async (p, b) => {
    if (w.fehler && w.fehler.test(b.command || '')) throw new Error('not now'); const x = dev(p.split('/').pop());
    if (b.command === 'collect_resources') { const l = w.lager[x.location] || {}; for (const [r, n] of Object.entries(b.resources)) { assert.ok((l[r] || 0) >= n, 'mehr geladen als da ist'); l[r] -= n; x.cargo.push({ r, n }); x.cargo_used += n; } assert.ok(x.cargo_used <= x.cargo_capacity); }
    if (b.command === 'deposit_resources') { const l = w.lager[x.location] ||= {}; for (const { r, n } of x.cargo) l[r] = (l[r] || 0) + n; x.cargo = []; x.cargo_used = 0; }
    const r = await po(p, b); if (b.command === 'travel' && x) { assert.ok(!x.travel); x.travel = { destination: b.destination, arrives_at: iso(w.t + 36000) }; x.status = 'travelling'; } if (/^(scan|search)$/.test(b.command)) x.status = b.command === 'scan' ? 'scanning' : 'searching'; return r;
  };
  const lauf = async n => { for (let i = 0; i < n; i++) { for (const x of w.dev) if (x.travel && Date.parse(x.travel.arrives_at) <= w.t + 10000) { x.location = x.travel.destination; x.travel = null; x.status = 'idle'; } await u.vor(10000); } };
  return { ...u, dev, neu, lauf, zuege: c => w.post.filter(x => x[0] === '/devices/' + c).map(x => [x[1].command, x[1].destination || x[1].target || x[1].resource_type].filter(Boolean).join(' ')) };
}
test('Transport: pendelt bis alles da ist, lädt nie zu viel und hört dann auf', async () => {
  const u = flotte({ [P1]: { conductive: 45, rares: 30 } }), { w, planer, sag, lauf, neu, zuege } = u; planer.p.auto = {};
  assert.match((await sag('transport 40 conductive from planet 1 to belt')).text, /need a Transport Drone/); neu(T1, 'transport_drone');
  assert.match((await sag('transport 50 conductive from planet 1 to belt')).text, /only 45 Conductive/); assert.match((await sag('transport 5 rares from belt to planet 1')).text, /only 0 Rares/);
  assert.match((await sag('Transport 40 conductive from planet 1 to my heaven vessel')).text, /40 Conductive will be brought .* in 2 trips/); assert.match((await sag('plan')).text, /40 Conductive still to load/);
  await lauf(30); assert.equal(w.lager[B].conductive, 40); assert.deepEqual(w.lager[P1], { conductive: 5, rares: 30 }); assert.equal(planer.p.transporte.length, 0); assert.match(planer.p.log.find(x => /finished/.test(x.text)).text, /40 Conductive brought/);
  const n = zuege(T1).length; await lauf(10); assert.equal(zuege(T1).length, n, 'danach Ruhe'); assert.equal(planer.arbeit, false);
});
test('Transport: Drone und Hauler teilen sich „all“, Handbetrieb bleibt draußen, Fehler pausieren den Plan nicht', async () => {
  const u = flotte({ [P1]: { conductive: 100, silicates: 90 } }), { w, planer, sag, lauf, neu, dev } = u; planer.p.auto = {}; neu(T1, 'transport_drone'); neu(T2, 'transport_hauler');
  assert.match((await sag('transport all from planet 1 to belt')).text, /2 trips each/); w.fehler = /collect/; await lauf(25); assert.equal(planer.p.an, true, JSON.stringify(planer.p.log.slice(0, 6))); assert.ok(planer.p.log.some(x => /transport had a problem/.test(x.text))); w.fehler = null; await lauf(60);
  assert.deepEqual([w.lager[B].conductive, w.lager[B].silicates], [100, 90]); assert.equal(planer.p.transporte.length, 0);
  w.lager[P1].rares = 60; await sag('travel ' + T1 + ' to planet 2'); await lauf(6); planer.p.transporte.push({ id: 99, von: P1, nach: B, offen: { rares: 60 }, geliefert: {}, codes: null }); await lauf(20); assert.equal(dev(T1).location, P2, 'von Hand geschickt'); assert.equal(w.lager[B].rares, 60);
  w.lager[P1].rares = 60; await lauf(1); assert.match((await sag('transport all rares from planet 1 to belt')).text, /60 Rares/); assert.match((await sag('stop transport')).text, /transports stop/); await lauf(12); assert.equal(w.lager[P1].rares, 60); assert.equal(planer.p.transporte.length, 0);
});
test('Gesuch: Empfehlung, Schutz des Materials, Übergabe nur vor Ort und nach Rückfrage', async () => {
  const u = flotte({ [P1]: { conductive: 60, silicates: 30 } }), { w, sp, planer, sag, lauf, neu } = u; planer.p.auto = {}; neu(T1, 'transport_hauler');
  sp.ereignis({ id: '5', event: 'event.discovered', category: 'event', created_at: iso(w.t), payload: { designation: P2 + '-EVT-001', location: P2, title: 'Shortage', criteria: [{ devices: [], resources: { conductive: 50, silicates: 20 } }], rewards: { xp: 500, resources: { rares: 350 } } } });
  const e = async () => (await planer.bild()).empfehlungen.find(x => x.id.startsWith(P2 + '-EVT')); assert.equal((await e()).befehl, 'transport 50 conductive and 20 silicates from ' + P1 + ' to ' + P2); assert.match((await e()).text, /350 Rares and 500 XP/);
  assert.equal((await sag('transport all from planet 1 to belt')).frage, 'Transport anyway'); assert.equal(planer.p.transporte.length, 0); assert.ok(!(await sag('transport 10 conductive from planet 1 to belt')).frage); planer.p.transporte = [];
  assert.match((await sag('complete planet 2')).text, /still needs/); await sag((await e()).befehl); assert.equal(await e(), undefined); await lauf(15); assert.equal((await e()).befehl, 'travel to ' + P2); assert.match((await sag('complete planet 2')).text, /has to be at/);
  w.ort = P2; for (const a of Object.values(sp.d.antworten)) a.t = 0; assert.equal((await e()).befehl, 'complete ' + P2); const vorher = w.post.length; assert.equal((await sag('complete planet 2')).frage, 'Hand over'); assert.equal(w.post.length, vorher);
  await sag('complete planet 2', true); assert.deepEqual(w.post.at(-1), ['/locations/' + P2 + '/events/' + P2 + '-EVT-001', {}]); assert.equal(await e(), undefined);
});
test('Reparatur wartet auf Geräte, die unterwegs sind', async () => {
  const u = flotte({}), { w, planer, sag, lauf, neu, dev, zuege } = u; planer.p.auto = {}; neu(BOT, 'maintenance_drone'); dev(D1).location = P1;
  assert.match((await sag('repair ' + D1 + ' ' + D2)).text, /D0000001 will be repaired once back/); await lauf(3); assert.deepEqual(planer.p.reparaturen, [D1]); assert.equal(planer.p.laeuft.code, D2);
  dev(BOT).status = 'idle'; dev(D2).operational_capacity = 100; dev(D1).location = B; await lauf(4); assert.equal(planer.p.laeuft.code, D1); assert.deepEqual(planer.p.reparaturen, []); assert.equal(w.post.filter(x => x[1].command === 'repair').length, 2);
});
test('Erkunden: Planeten und Monde, dann suchen, Fund offen halten, Suchdrohnen nie abziehen', async () => {
  const u = flotte({}), { w, planer, sag, lauf, neu, dev, zuege } = u; w.gescannt = [P1]; w.monde = { [P1]: [P1 + '-1'] }; neu(SU2, 'survey_drone'); neu('E0000003', 'survey_drone'); planer.p.auto.raeumen = false; await sag('explore on'); await lauf(1);
  assert.deepEqual([...zuege(SU2), ...zuege('E0000003')].sort(), ['travel ' + P1 + '-1', 'travel ' + P2]); await lauf(6); assert.ok(zuege(SU2).includes('scan')); assert.ok(zuege('E0000003').includes('scan')); assert.deepEqual(zuege(SU), [], 'hält Site 1 offen');
  w.gescannt.push(P1 + '-1', P2); dev(SU2).status = 'idle'; dev('E0000003').status = 'idle'; await lauf(12); const alle = [...zuege(SU2), ...zuege('E0000003')]; assert.equal(alle.filter(x => x === 'search').length, 1, 'immer nur eine sucht'); const s = w.dev.find(x => x.status === 'searching'); s.status = 'tracking'; s.tracking_site = B + '-SITE-2';
  const n = zuege(s.device_code).length; await lauf(12); assert.equal(zuege(s.device_code).length, n, 'bleibt beim Fund'); await sag('explore off'); const m = w.post.length; for (const x of w.dev) if (x.status === 'searching') x.status = 'idle'; await lauf(5); assert.equal(w.post.length, m);
});
test('Erkunden: fehlt Wichtiges am Gürtel, sucht zuerst eine Drohne dort', async () => {
  const { w, sag, lauf, neu, zuege } = flotte({}); w.pct.carbon = 0; w.gescannt = [P1]; neu(SU2, 'survey_drone', { location: P1 }); await sag('explore on'); await lauf(1); assert.deepEqual(zuege(SU2), ['travel ' + B]); await lauf(6); assert.deepEqual(zuege(SU2), ['travel ' + B, 'search']);
});
test('Räumen: kleinstes Vorkommen zuerst, dann das nächste, Drucke und Handbetrieb gehen vor', async () => {
  const u = flotte({}), { w, sp, planer, sag, lauf, neu, dev, zuege } = u, ort = (n, r) => ({ designation: B + '-SITE-' + n, resources_remaining_pct: { structural: 0, conductive: 0, silicates: 0, carbon: 0, volatiles: 0, rares: 0, ...r } });
  planer.p.auto.erkunden = false; sp.d.ziel = null; w.sites = [ort(1, { silicates: 100, structural: 100 }), ort(2, { volatiles: 6 })]; for (const c of [D1, D2]) Object.assign(dev(c), { mining: null, status: 'idle' }); neu('D0000003', 'mining_drone', { mining: { resource_type: 'silicates' }, status: 'mining' }); planer.p.fest.D0000003 = 'silicates';
  await sag('finish sites on'); await lauf(1); const ziel = c => w.post.filter(x => x[0] === '/devices/' + c).map(x => x[1].resource_type + ' ' + x[1].target);
  assert.deepEqual([ziel(D1), ziel(D2)], [['volatiles ' + B + '-SITE-2'], ['volatiles ' + B + '-SITE-2']]); await lauf(20); assert.equal(ziel(D1).length, 1, 'bleibt bis zum Ende'); assert.match((await planer.bild()).geraete.find(x => x.code === D1).jetzt.text, /Volatiles at Site 2/);
  w.sites[1] = ort(2, {}); for (const c of [D1, D2]) Object.assign(dev(c), { mining: null, status: 'idle' }); await lauf(10); assert.ok(ziel(D1)[1].endsWith('SITE-1')); assert.deepEqual(ziel('D0000003'), []);
  w.vorrat.structural = 0; dev(D1).mining = { resource_type: 'silicates' }; await sag('print maintenance drone'); await lauf(12); assert.ok(w.post.some(x => x[1].resource_type === 'structural' && !x[1].target), 'der Druck geht vor'); assert.equal(planer.p.an, true);
});

test('Selbstläufer: jeder einzeln schaltbar, neue sind nach einem Neustart an, Vorkommen aufgeben nur auf Wunsch', async () => {
  const { planer, sag } = welt(); assert.deepEqual(Object.entries(planer.p.auto).filter(([, an]) => !an).map(([k]) => k), ['loslassen']); assert.equal(Object.keys(planer.p.auto).length, 10);
  for (const [t, k] of [['explore off', 'erkunden'], ['finish sites off', 'raeumen'], ['drop sites off', 'loslassen'], ['print searchers off', 'nachdrucken'], ['auto repair off', 'reparieren'], ['auto salvage off', 'bergen'], ['auto transport off', 'holen'], ['auto supply off', 'versorgen'], ['auto upkeep off', 'pflegen'], ['stay awake off', 'wach']]) { assert.match((await sag(t)).text, /^Off/, t); assert.equal(planer.p.auto[k], false); }
  assert.match((await sag('auto repair on')).text, /^On/); assert.deepEqual((await planer.bild()).auto.filter(a => a.an).map(a => a.befehl), ['auto repair off']); planer.p.auto = { holen: false }; assert.equal(new Planer(planer.sp).p.auto.holen, false); assert.equal(planer.sp.d.plan.auto.bergen, true);
});
test('Selbst reparieren: nur stark abgenutzte, einzeln, nicht die von Hand gestellten', async () => {
  const { w, planer, lauf, neu, dev, sag } = flotte({}); planer.p.auto = {}; neu(BOT, 'maintenance_drone'); dev(D1).operational_capacity = 80; dev(D2).operational_capacity = 85; neu('D0000003', 'mining_drone', { operational_capacity: 60, mining: { resource_type: 'carbon' }, status: 'mining' }); planer.p.fest.D0000003 = 'carbon';
  await sag('auto repair on'); await lauf(1); const rep = () => w.post.filter(x => x[1].command === 'repair').map(x => x[1].target); assert.deepEqual(rep(), [D1]); await lauf(5); assert.deepEqual(rep(), [D1]);
  dev(BOT).status = 'idle'; dev(D1).operational_capacity = 100; await lauf(4); assert.deepEqual(rep(), [D1, D2]); dev(BOT).status = 'idle'; dev(D2).operational_capacity = 100; await lauf(8); assert.deepEqual(rep(), [D1, D2]);
});
test('Selbst bergen und heimholen: Gesuch bleibt gedeckt, vom Nutzer Abgelegtes bleibt liegen', async () => {
  const u = flotte({ [P1]: {}, [P2]: { carbon: 50 } }), { w, sp, planer, lauf, neu, sag, zuege, dev } = u; planer.p.auto = {}; w.bergung = { rares: 0, volatiles: 0 }; neu(T1, 'transport_hauler'); w.vorrat.structural = 145; await sag('print maintenance drone'); sp.d.ziel = null;
  sp.ereignis({ id: '5', event: 'event.discovered', category: 'event', created_at: iso(w.t), payload: { designation: P2 + '-EVT-001', location: P2, title: 'Shortage', criteria: [{ devices: [], resources: { conductive: 50 } }], rewards: { xp: 5 } } });
  sp.ereignis({ id: '6', event: 'salvage.discovered', category: 'salvage', created_at: iso(w.t), payload: { designation: P1 + '-SAL-1', location: P1, name: 'Probe', resources: { conductive: 80, rares: 40 } } });
  neu('D0000003', 'mining_drone'); planer.p.raeumt.D0000003 = B + '-SITE-0'; Object.assign(dev('D0000003'), { mining: { resource_type: 'rares' }, status: 'mining' }); await sag('auto salvage on'); await sag('auto transport on'); await lauf(1); assert.deepEqual(planer.p.bergung.codes, ['D0000003', D2], 'wer für den Druck abbaut, bleibt'); await lauf(1); assert.deepEqual(zuege(D1), []); assert.deepEqual(zuege(D2), ['travel ' + P1]);
  w.lager[P1] = { conductive: 80, rares: 40 }; await lauf(12); assert.equal(planer.p.bergung, null); await lauf(20); assert.deepEqual(w.lager[P1], { conductive: 50, rares: 0 }); assert.deepEqual([w.vorrat.conductive, w.vorrat.rares], [30, 40]); assert.deepEqual(w.lager[P2], { carbon: 50 }); assert.equal(planer.p.transporte.length, 0);
  sp.ereignis({ id: '7', event: 'event.completed', category: 'event', created_at: iso(w.t), payload: { designation: P2 + '-EVT-001' } }); await lauf(25); assert.deepEqual([w.lager[P1].conductive, w.lager[P2].carbon], [0, 0], 'nach dem Gesuch kommt alles heim');
  await sag('transport 40 rares from belt to planet 1'); await lauf(40); assert.equal(w.lager[P1].rares, 40, 'selbst hingebracht'); assert.equal(planer.p.transporte.length, 0);
});
test('„next“ reiht sich hinter das ein, was schon beim Drucker liegt, nichts wird doppelt gedruckt', async () => {
  const { w, planer, sag, vor } = welt(); planer.p.auto = {}; await sag('print survey drone'); await vor(10000); assert.deepEqual(w.queue, ['survey_drone']); await sag('print maintenance drone next'); assert.deepEqual(planer.p.drucke, ['survey_drone', 'maintenance_drone']);
  planer.p.drucke.reverse(); w.queue = []; w.print = { device_type: 'survey_drone', started_at: iso(w.t), completes_at: iso(w.t + 300000) }; await vor(10000); assert.deepEqual(planer.p.drucke, ['maintenance_drone']);
});

test('Zeitplan: Drucke teilen sich den Vorrat, nur ein Bot zeigt die Reparatur', async () => {
  const { w, planer, sag, neu, dev, lauf } = flotte({ [P1]: { structural: 20 } }); planer.p.auto = {}; w.pct.structural = 0; w.vorrat.structural = 50; w.vorrat.rares = 50; neu(T1, 'transport_drone', { status: 'broken' });
  await sag('transport 20 structural from planet 1 to belt'); await sag('print 2 survey drones'); assert.deepEqual((await planer.bild()).drucke.map(d => d.grund), ['Waits for materials on the way', 'Known sites hold too little']);
  neu(BOT, 'maintenance_drone'); neu('F0000002', 'maintenance_drone'); await sag('repair ' + D1); await lauf(1); assert.equal((await planer.bild()).geraete.filter(d => /Repairing/.test(d.jetzt.text)).length, 1);
});

test('Erkunden: wer schon am Ziel steht, scannt erst und kehrt dann zum Suchen zurück', async () => {
  const { w, sag, lauf, neu, dev, zuege } = flotte({}); w.pct.carbon = 0; w.gescannt = [P1]; neu(SU2, 'survey_drone', { location: P2 }); await sag('explore on'); await lauf(1); assert.deepEqual(zuege(SU2), ['scan']);
  w.gescannt.push(P2); dev(SU2).status = 'idle'; await lauf(6); assert.deepEqual(zuege(SU2), ['scan', 'travel ' + B]);
});

test('Räumen: eine laufende Drohne wechselt das Vorkommen über Anhalten und Neustart', async () => {
  const { w, sp, planer, sag, lauf, dev } = flotte({}), ort = (n, r) => ({ designation: B + '-SITE-' + n, resources_remaining_pct: { structural: 0, conductive: 0, silicates: 0, carbon: 0, volatiles: 0, rares: 0, ...r } });
  planer.p.auto = {}; sp.d.ziel = null; w.sites = [ort(1, { rares: 100, silicates: 100 }), ort(2, { volatiles: 9 })]; Object.assign(dev(D1), { mining: { resource_type: 'rares' }, status: 'mining' }); Object.assign(dev(D2), { mining: null, status: 'charging' }); planer.p.raeumt[D1] = B + '-SITE-9'; await sag('finish sites on'); await lauf(1);
  assert.deepEqual(w.post.map(x => [x[1].command, x[1].target]), [['deactivate', undefined], ['start_mining', B + '-SITE-2']]); assert.ok(!planer.p.log.some(x => /problem/.test(x.text)));
});
test('Abflug wartet auf den Druck, startet einmal und lässt sich absagen', async () => {
  const { w, planer, sag, vor } = welt(), flug = () => w.post.filter(x => x[0].endsWith('/travel') && !x[1].dry_run); planer.p.auto = {}; w.print = { device_type: 'mining_drone', started_at: iso(w.t), completes_at: iso(w.t + 600000) }; await sag('print survey drone');
  const a = await sag('travel to planet 2'); assert.equal(a.frage, 'Depart after the print'); assert.equal(planer.p.abflug, null); assert.match((await sag('travel to planet 2', true)).text, /when the Mining Drone is done, at 10:10/); assert.match((await sag('plan')).text, /Departure to TESTA-2/); await vor(10000); assert.equal(flug().length, 0);
  await sag('stay'); w.print = null; await vor(10000); assert.equal(flug().length, 0); w.queue = []; w.print = { device_type: 'mining_drone', started_at: iso(w.t), completes_at: iso(w.t + 600000) }; await vor(1000); await sag('travel to planet 2', true); w.print = null; w.post.length = 0; await vor(10000); assert.deepEqual(flug().map(x => x[1]), [{ destination: P2 }]); assert.ok(!w.post.some(x => x[0].endsWith('/print')), 'kein neuer Druck vor dem Abflug');
  w.ort = P2; await vor(70000); assert.equal(flug().length, 1); assert.equal((await planer.bild()).empfehlungen.find(x => x.id === 'back').befehl, 'travel to ' + B);
});

test('langfristige Ziele: der Reihe nach, Material und Suche für alle, nach dem Druck rückt das nächste nach', async () => {
  const { w, sp, planer, sag, vor } = welt(); planer.p.auto = {}; const t = (await sag('goal mining drone, then survey drone')).text; assert.equal(t, 'Goal set to Mining Drone, then Survey Drone.'); assert.equal(sp.d.ziel, 'mining_drone'); assert.deepEqual(planer.p.fern, ['survey_drone']);
  const s = await planer.stand(), ein = planer.fuersZiel(s, 1), alle = planer.fuersZiel(s), k = s.kosten.survey_drone; for (const r of Object.keys(k)) assert.equal(alle[r] - ein[r], k[r]); planer.p.drucke = ['mining_drone']; assert.deepEqual(planer.fuersZiel(s), alle, 'auf der Druckliste zählt nicht doppelt'); planer.p.drucke = [];
  assert.match((await sag('plan')).text, /Goal: Mining Drone.*\nThen: Survey Drone/); assert.match((await sag('goal mining drone, then banana')).text, /don’t know that device: banana/); assert.equal(planer.p.fern.length, 1);
  sp.ereignis({ id: 'alt', event: 'print.completed', payload: { device_type: 'mining_drone' }, created_at: iso(w.t - 1000) }); await planer.takt(); assert.equal(sp.d.ziel, 'mining_drone', 'ein früherer Druck zählt nicht'); await vor(10000); sp.ereignis({ id: 'neu', event: 'print.completed', payload: { device_type: 'mining_drone' }, created_at: iso(w.t) }); planer.p.reparaturen = []; planer.p.an = true; planer.p.ort = B; await vor(10000);
  assert.equal(sp.d.ziel, 'survey_drone'); assert.deepEqual(planer.p.fern, []);
});
test('Mangel für langfristige Ziele oder Bestelltes: alle freien Survey Drones suchen, bis fünf Vorkommen belegt sind, sonst eine', async () => {
  for (const [fern, drucke, offen, zahl] of [[['survey_drone'], [], 1, 3], [['survey_drone'], [], 3, 2], [[], ['mining_drone'], 1, 3], [[], [], 1, 1]]) {
    const { w, sp, planer, lauf } = flotte({}), muster = w.dev.find(d => d.device_type === 'survey_drone'); assert.ok(muster); w.dev = w.dev.filter(d => d.device_type !== 'survey_drone'); for (const c of ['E00000A1', 'E00000A2', 'E00000A3']) w.dev.push({ ...structuredClone(muster), device_code: c, status: 'idle', location: B, travel: null, tracking_site: null });
    w.sites = Array.from({ length: offen }, (_, i) => ({ designation: B + '-SITE-' + (i + 1), resources_remaining_pct: { structural: 100, conductive: 0, silicates: 100, carbon: 100, volatiles: 100, rares: 100 } })); planer.p.drucke = drucke; planer.p.auto = { erkunden: true }; sp.d.ziel = 'mining_drone'; planer.p.fern = fern; planer.p.an = true; planer.p.ort = B; await lauf(3); assert.equal(w.post.filter(x => x[1].command === 'search').length, zahl, JSON.stringify([fern, drucke, offen]));
  }
});
test('kein Vorkommen mehr offen: niemand baut ab, alle freien Survey Drones suchen, der Plan bleibt an', async () => {
  const { w, sp, planer, lauf } = flotte({}), muster = w.dev.find(d => d.device_type === 'survey_drone'); w.dev = w.dev.filter(d => d.device_type !== 'survey_drone'); for (const c of ['E00000A1', 'E00000A2', 'E00000A3']) w.dev.push({ ...structuredClone(muster), device_code: c, status: 'idle', location: B, travel: null, tracking_site: null });
  for (const d of w.dev) if (d.device_type === 'mining_drone') Object.assign(d, { mining: null, status: 'idle' }); w.sites = []; planer.p.auto = { erkunden: true, raeumen: true }; sp.d.ziel = 'mining_drone'; planer.p.fern = ['survey_drone']; planer.p.an = true; planer.p.ort = B; await lauf(12);
  assert.ok(!w.post.some(x => x[1].command === 'start_mining')); assert.equal(w.post.filter(x => x[1].command === 'search').length, 3); assert.equal(planer.p.an, true);
});
test('Bestellung von unterwegs lässt die Basis am Gürtel', async () => { const { w, planer, sag, vor } = welt(); planer.p.ort = B; w.ort = S + '-KUIPER'; await vor(1000); await sag('print survey drone'); assert.equal(planer.p.ort, B); });

test('fünf offene Vorkommen: keine Suche, freie Mining Drones leeren zuerst das kleinste, danach wird wieder gesucht', async () => {
  const { w, sp, planer, lauf, dev } = flotte({}), muster = w.dev.find(d => d.device_type === 'survey_drone'), ort = (n, x) => ({ designation: B + '-SITE-' + n, resources_remaining_pct: { structural: x, conductive: 0, silicates: x, carbon: x, volatiles: x, rares: x } });
  w.dev = w.dev.filter(d => d.device_type !== 'survey_drone'); w.dev.push({ ...structuredClone(muster), device_code: 'E00000A1', status: 'idle', location: B, travel: null, tracking_site: null }); for (const d of w.dev) if (d.device_type === 'mining_drone') Object.assign(d, { mining: null, status: 'idle' });
  w.sites = [1, 2, 3, 4].map(n => ort(n, 100)).concat(ort(5, 9)); planer.p.auto = { erkunden: true, raeumen: true }; sp.d.ziel = 'mining_drone'; planer.p.fern = ['survey_drone']; planer.p.an = true; planer.p.ort = B; await lauf(1);
  assert.ok(!w.post.some(x => x[1].command === 'search')); assert.ok(!planer.p.log.some(x => /problem/.test(x.text))); const ab = w.post.filter(x => x[1].command === 'start_mining'); assert.ok(ab.length); assert.ok(ab.every(x => x[1].target === B + '-SITE-5'));
  w.sites.pop(); Object.assign(dev('E00000A1'), { location: B, travel: null, status: 'idle' }); await lauf(4); assert.equal(w.post.filter(x => x[1].command === 'search').length, 1);
});

// Zwei Sternsysteme: X liegt an einem anderen Stern
const X = 'TESTB', XB = X + '-BELT-1', X1 = X + '-1', PL = 'B0000001', FR = 'C0000009';
function fern(lager, mehr = {}) {
  const u = flotte({ [XB]: {}, ...lager }), { neu, sp, w, dev } = u; u.planer.p.auto = { versorgen: true, ...mehr }; const po = sp.quelle.post;
  // Was an einer Plate hängt, fliegt mit ihr und kann nicht selbst reisen; ohne Surge-Antrieb geht es nicht zu einem anderen Stern
  sp.quelle.post = async (p, b) => { const x = dev(p.split('/').pop()); if (b.command === 'travel' && x) { assert.ok(!x.attached_to_device_code, 'die Plate fliegt, nicht der Hauler'); assert.ok((x.features || []).includes('surge') || x.location.split('-')[0] === b.destination.split('-')[0], 'ohne Surge-Antrieb zu einem anderen Stern geschickt'); } const von = x && x.location, r = await po(p, b); if (b.command === 'travel' && x) x.travel.surge = von.split('-')[0] !== b.destination.split('-')[0]; if (b.command === 'travel' && x) for (const y of x.attached_devices || []) Object.assign(dev(y.device_code), { travel: x.travel, status: 'travelling' }); return r; };
  const g = sp.quelle.get; w.weg = 0; sp.quelle.get = async p => { const a = await g(p); if (p.startsWith('/devices?')) a.devices = a.devices.filter(d => { const t = d.travel, weg = t && t.surge && Date.parse(t.arrives_at) - w.t < 26000; if (weg) w.weg++; return !weg; }); return a; };
  u.lauf = async n => { for (let i = 0; i < n; i++) { for (const x of w.dev) if (x.travel && Date.parse(x.travel.arrives_at) <= w.t + 10000) { x.location = x.travel.destination; x.travel = null; x.status = 'idle'; } await u.vor(10000); } };
  u.platte = (n = 1) => { neu(PL, 'surge_plate', { features: ['surge', 'cruise', 'attach'], attached_devices: [{ device_code: T2 }, { device_code: D2 }].slice(0, n) }); neu(T2, 'transport_hauler', { attached_to_device_code: PL }); };
  u.frachter = () => neu(FR, 'cargo_freighter', { features: ['surge', 'cruise', 'transport'], cargo: [], cargo_used: 0, cargo_capacity: 500 });
  return u;
}
test('Versorgung: der Hauler auf der Surge Plate holt aus dem anderen System, was dem nächsten Druck fehlt, und fliegt weiter, bis es reicht', async () => {
  const u = fern({ [XB]: { structural: 500, conductive: 150, rares: 90 } }), { w, planer, sag, lauf, neu, zuege } = u; w.vorrat.structural = 100; w.vorrat.conductive = 0; u.platte(); neu(T1, 'transport_drone'); w.pct.conductive = 0;
  await sag('print 3 mining drones'); await lauf(1); const b = await planer.bild(); assert.equal(b.transporte[0].offen, '30 Structural, 50 Conductive'); assert.equal(b.transporte[0].fern, true); assert.equal(b.geraete.find(x => x.code === T2).jetzt.text, 'Travelling to ' + XB); assert.equal(b.geraete.find(x => x.code === T2).danach[0].text, 'Load at ' + XB); assert.match((await sag('plan')).text, /Automatic supply from TESTB-BELT-1/);
  assert.match(planer.p.log.find(x => /fetches/.test(x.text)).text, /C0000002 fetches material from TESTB-BELT-1/); await lauf(9); const erste = w.post.find(x => x[1].command === 'collect_resources'); assert.deepEqual(erste, ['/devices/' + T2, { command: 'collect_resources', resources: { conductive: 50, structural: 30 } }], 'erst der nächste Druck, dann der übernächste');
  await lauf(60); assert.deepEqual(zuege(T1), [], 'die Transport Drone bleibt im System'); assert.ok(zuege(PL).length >= 6); assert.ok(!zuege(T2).some(z => /^travel/.test(z)));
  assert.ok(w.weg > 0, 'unterwegs fehlten die Geräte in der Liste'); assert.equal(w.lager[B].conductive, 150); assert.equal(w.lager[B].structural, 300); assert.equal(w.lager[XB].rares, 90, 'was niemand braucht, bleibt liegen'); const n = zuege(PL).length; await lauf(12); assert.equal(zuege(PL).length, n, 'danach Ruhe'); assert.equal(planer.p.transporte.length, 0);
});
test('Versorgung: der Cargo Freighter fliegt selbst, lädt erst vor Ort nach neuestem Stand und wartet, bis sich der Flug lohnt', async () => {
  const u = fern({ [XB]: { conductive: 30 }, [X1]: { carbon: 900 } }), { w, planer, sag, lauf, dev, zuege } = u; w.vorrat.structural = 2000; w.pct.conductive = 0; u.frachter(); await sag('print 5 mining drones'); await sag('print 5 mining drones'); await lauf(5); assert.deepEqual(zuege(FR), [], '30 von 500 lohnen nicht');
  w.lager[XB].conductive = 260; await lauf(1); assert.deepEqual(zuege(FR), ['travel ' + XB]); w.lager[XB].conductive = 400; await lauf(5); assert.deepEqual(w.post.find(x => x[1].command === 'collect_resources')[1].resources, { conductive: 400 }); await lauf(8); assert.equal(w.lager[B].conductive, 400); assert.equal(dev(FR).location, B);
  w.lager[XB].conductive = 90; await lauf(1); assert.equal(planer.p.transporte[0].offen.conductive, 90, 'es fehlen nur noch 100: dann reicht auch weniger als eine halbe Ladung');
});
test('Versorgung: abschalten, Vorrang des Nutzers, Schutz von Hingebrachtem, nichts mit gemischter Ladung', async () => {
  const u = fern({ [XB]: { conductive: 400 } }), { w, planer, sag, lauf, zuege, dev } = u; w.vorrat.structural = 1000; w.pct.conductive = 0; u.platte(); await sag('print 5 mining drones');
  await lauf(1); assert.equal(planer.p.transporte.length, 1); assert.match((await sag('stop transport')).text, /auto supply off/); await lauf(4); assert.equal(dev(T2).cargo_used, 80); assert.match((await sag('auto supply off')).text, /^Off: What your print list/); await lauf(12); assert.equal(w.lager[B].conductive, 80, 'Geladenes kommt noch an'); assert.equal(planer.p.transporte.length, 0); const n = zuege(PL).length; await lauf(10); assert.equal(zuege(PL).length, n);
  assert.match((await sag('transport 20 conductive from TESTB-BELT-1 to belt')).text, /by Transport Hauler C0000002, in 1 trip/); await lauf(14); assert.equal(w.lager[B].conductive, 100); planer.vonHand('/devices/' + PL, { command: 'travel' }); assert.equal(planer.p.fest[T2], 'hand'); await sag('auto supply on'); await lauf(5); assert.equal(planer.p.transporte.length, 0, 'von Hand geflogen'); await sag('auto ' + T2);
  planer.p.abgelegt = [XB]; await lauf(3); assert.equal(planer.p.transporte.length, 0); planer.p.abgelegt = []; dev(PL).attached_devices.push({ device_code: D2 }); await lauf(3); assert.equal(planer.p.transporte.length, 0, 'die Plate trägt noch anderes'); dev(PL).attached_devices.pop(); await lauf(1); assert.equal(planer.p.transporte.length, 1);
});
test('Transport zu einem anderen Stern braucht Surge-Antrieb, Heimholen im System bleibt davon frei, Survey Drones suchen am fernen Gürtel', async () => {
  const u = fern({ [XB]: { conductive: 60 }, [P1]: { rares: 40 } }, { holen: true, erkunden: true }), { w, sp, planer, sag, lauf, neu, zuege } = u; w.pct.conductive = 0; w.gescannt = [P1, P2]; neu(T1, 'transport_drone');
  assert.match((await sag('transport 40 conductive from TESTB-BELT-1 to belt')).text, /takes a Cargo Freighter/); assert.equal(planer.p.transporte.length, 0); u.platte(); neu(SU2, 'survey_drone', { location: XB }); await sag('print 3 mining drones');
  sp.ereignis({ id: '7', event: 'salvage.discovered', category: 'salvage', created_at: iso(w.t), payload: { designation: P1 + '-SAL-1', location: P1, name: 'W', resources: { rares: 1 } } }); await lauf(30);
  assert.equal(w.lager[B].rares, 40, 'die Transport Drone holt die Bergung'); assert.ok(zuege(T1).every(z => !/TESTB/.test(z))); assert.ok(w.lager[B].conductive >= 60); assert.ok(zuege(SU2).includes('search')); assert.ok(!zuege(SU2).some(z => /travel/.test(z)));
});
test('Freie Mining Drones im anderen System bauen weiter ab, was gebraucht wird; nicht während einer Reparatur und nicht unter einem Controller', async () => {
  const u = fern({}, { raeumen: true }), { w, sp, planer, sag, lauf, neu, dev, zuege } = u, g = sp.quelle.get; let pct = { structural: 50, conductive: 40, rares: 90 }; sp.quelle.get = async p => p === '/locations/' + X1 ? { resource_sites: [{ designation: X1 + '-SAL-1', site_type: 'salvage', resources_remaining_pct: { conductive: 0, rares: pct.rares } }, { designation: X1 + '-SAL-2', site_type: 'salvage', resources_remaining_pct: pct }] } : g(p);
  neu('D0000005', 'mining_drone', { location: X1 }); neu('D0000006', 'mining_drone', { location: X1 }); neu('D0000007', 'mining_drone', { location: XB, controller_device_code: 'AC000001' }); neu(BOT, 'maintenance_drone', { location: X1, status: 'repairing', repair: { target_device_code: 'D0000006', progress_percent: 40 } });
  w.vorrat.structural = 300; w.vorrat.conductive = 0; await sag('print 3 mining drones'); await lauf(2); const m = w.post.filter(x => x[0] === '/devices/D0000005').map(x => x[1]); assert.deepEqual(m, [{ command: 'start_mining', resource_type: 'conductive', target: X1 + '-SAL-2' }]); assert.deepEqual([zuege('D0000006'), zuege('D0000007')], [[], []]);
  pct = {}; const alt = sp.quelle.get; sp.quelle.get = async p => p === '/locations/' + X1 ? { resource_sites: [] } : alt(p); dev(BOT).repair = null; await lauf(3); assert.deepEqual(zuege('D0000006'), ['travel ' + XB], 'dort ist nichts mehr'); await sag('auto supply off'); dev('D0000005').mining = null; dev('D0000005').status = 'idle'; const n = zuege('D0000005').length; await lauf(12); assert.equal(zuege('D0000005').length, n);
});

// --- Vorkommen aufgeben, ferne Systeme erkunden ---
const voll100 = x => ({ structural: 0, conductive: 0, silicates: 0, carbon: 0, volatiles: 0, rares: 0, ...x });
test('Vorkommen aufgeben: nur, was nichts Fehlendes enthält, nur wenn etwas fehlt, eins nach dem anderen, und danach wird gesucht', async () => {
  const { w, planer, sag, lauf, neu, zuege, dev } = flotte({}); w.gescannt = [P1, P2]; planer.p.auto = { erkunden: true, loslassen: true }; const site = (n, x) => ({ designation: B + '-SITE-' + n, resources_remaining_pct: voll100(x) });
  w.sites = [site(1, { silicates: 80 }), site(2, { silicates: 50, conductive: 20 }), site(3, { rares: 90 })]; neu(SU2, 'survey_drone', { status: 'tracking', tracking_site: B + '-SITE-2' }); neu('E0000003', 'survey_drone', { status: 'tracking', tracking_site: B + '-SITE-3' });
  w.vorrat.structural = 5000; w.vorrat.conductive = 5000; await sag('print 2 mining drones'); await lauf(6); assert.deepEqual([zuege(SU), zuege(SU2), zuege('E0000003')], [[], [], []], 'es fehlt nichts');
  w.vorrat.conductive = 0; planer.p.gesamt = Object.fromEntries([1, 2, 3].map(n => [B + '-SITE-' + n, voll100({ conductive: 600, silicates: 100, rares: 100 })])); await lauf(6); assert.deepEqual(zuege(SU), [], 'das bekannte Vorkommen reicht: 120 von 100');
  w.sites[1].resources_remaining_pct.conductive = 5; await lauf(1); assert.equal([SU, SU2, 'E0000003'].flatMap(zuege).filter(x => x === 'deactivate').length, 1, 'je Schritt eins'); await lauf(8);
  assert.deepEqual([zuege(SU), zuege('E0000003'), zuege(SU2)], [['deactivate', 'search'], ['deactivate', 'search'], []], 'Conductive ist gebraucht, das bleibt offen'); assert.ok(planer.p.log.some(x => /E0000001 gives up Site 1 at TESTA-BELT-1, which only had Silicates left/.test(x.text)));
  w.sites = [site(2, {}), site(7, { silicates: 90 })]; Object.assign(dev(SU), { status: 'tracking', tracking_site: B + '-SITE-7' }); await sag('drop sites off'); await lauf(6); assert.equal(dev(SU).tracking_site, B + '-SITE-7', 'abgeschaltet'); await sag('drop sites on'); delete w.sites[1].resources_remaining_pct; await lauf(4); assert.equal(dev(SU).tracking_site, B + '-SITE-7', 'ohne Auskunft nichts aufgeben');
});
test('Anderes System: erst die Planeten scannen, dann am Gürtel suchen, Monde zuletzt; Nutzloses aufgeben; Bergung dort mitnehmen', async () => {
  const u = fern({ [XB]: {} }, { erkunden: true, loslassen: true, raeumen: true, bergen: true }), { w, sp, planer, sag, lauf, neu, dev, zuege } = u, g = sp.quelle.get, po = sp.quelle.post; w.gescannt = [P1, P2]; w.pct.conductive = 0; w.sites = [{ designation: B + '-SITE-0', resources_remaining_pct: voll100({ structural: 100 }) }]; const fertig = new Set([X + '-1']), monde = [X + '-1-1', X + '-1-2'];
  w.fernSites = [1, 2, 3].map(n => ({ designation: XB + '-SITE-' + n, resources_remaining_pct: voll100({ silicates: 100 }) })); const sal = { designation: X + '-3-SAL-1', site_type: 'salvage', resources_remaining_pct: voll100({ conductive: 100 }) };
  sp.quelle.get = async p => p === '/locations/' + X ? { system_scanned: true, star: { designation: X, spectral_type: 'M1' }, planets: [1, 2, 3].map(n => ({ designation: X + '-' + n, type: 'dwarf', orbital_distance_au: n, scanned: fertig.has(X + '-' + n), moon_count: n === 1 ? 2 : 0 })), asteroid_belt: { belts: [{ designation: XB, inner_radius_au: 4, outer_radius_au: 5, resources: {} }] }, outer_system: {} }
    : p === '/locations/' + XB ? { resource_sites: structuredClone(w.fernSites) } : p === '/locations/' + X + '-1' ? { moons: monde.map(designation => ({ designation, scanned: fertig.has(designation) })) } : p === '/locations/' + X + '-3' ? { resource_sites: [structuredClone(sal)] } : g(p);
  sp.quelle.post = async (p, b) => { const x = dev(p.split('/').pop()), r = await po(p, b); if (b.command === 'scan') { fertig.add(x.location); x.bis = w.t + 30000; } return r; }; const weiter = async n => { for (let i = 0; i < n; i++) { for (const x of w.dev) if (x.bis <= w.t) { x.status = 'idle'; delete x.bis; } await lauf(1); } };
  u.frachter(); neu(SU2, 'survey_drone', { location: XB, status: 'tracking', tracking_site: XB + '-SITE-1' }); neu('E0000003', 'survey_drone', { location: XB, status: 'tracking', tracking_site: XB + '-SITE-2' }); neu('D0000005', 'mining_drone', { location: XB }); w.vorrat.structural = 5000; await sag('print 3 mining drones'); await weiter(50);
  assert.deepEqual([SU2, 'E0000003'].map(c => zuege(c)[1]).sort(), ['travel ' + X + '-2', 'travel ' + X + '-3'], 'beide Planeten zuerst'); for (const c of [SU2, 'E0000003']) { assert.equal(zuege(c)[0], 'deactivate'); assert.deepEqual(zuege(c).slice(2), ['scan', 'travel ' + XB, 'search'], 'dann zurück zum Gürtel'); }
  sp.ereignis({ id: '9', event: 'salvage.discovered', category: 'salvage', created_at: iso(w.t), payload: { designation: sal.designation, location: X + '-3', name: 'Wreck', resources: { conductive: 120 } } }); await weiter(20); const m = zuege('D0000005'); assert.equal(m[m.length - 1], 'start_mining conductive', JSON.stringify(m)); assert.ok(m.includes('travel ' + X + '-3'), JSON.stringify(m));
  assert.ok(!fertig.has(monde[0]), 'solange etwas fehlt, geht die Suche vor'); w.vorrat.conductive = 5000; for (const c of [SU2, 'E0000003']) dev(c).status = 'idle'; await weiter(30); assert.ok(monde.every(x => fertig.has(x)), 'sonst auch die Monde'); assert.equal(planer.p.an, true); assert.ok(!planer.p.log.some(x => /problem/.test(x.text)), JSON.stringify(planer.p.log.filter(x => /problem/.test(x.text))));
});
test('Vorkommen aufgeben: das letzte ergiebige bleibt für die Mining Drones am Gürtel offen', async () => {
  const { w, planer, sag, lauf, neu, zuege, dev } = flotte({}); w.gescannt = [P1, P2]; planer.p.auto = { erkunden: true, loslassen: true }; w.sites = [1, 2, 3].map(n => ({ designation: B + '-SITE-' + n, resources_remaining_pct: voll100({ silicates: 80 }) }));
  const post = () => w.post.filter(x => x[1].command === 'deactivate').map(x => x[0].slice(9)); neu(SU2, 'survey_drone', { status: 'tracking', tracking_site: B + '-SITE-2' }); neu('E0000003', 'survey_drone', { status: 'tracking', tracking_site: B + '-SITE-3' });
  w.vorrat.structural = 5000; w.vorrat.conductive = 0; await sag('print 2 mining drones'); for (let i = 0; i < 8; i++) { const vor = Object.fromEntries([SU, SU2, 'E0000003'].map(c => [c, dev(c).tracking_site])); await lauf(1); for (const c in vor) if (vor[c] && !dev(c).tracking_site) w.sites = w.sites.filter(x => x.designation !== vor[c]); }
  assert.equal(post().length, 2); assert.equal(w.sites.length, 1, 'eins bleibt'); for (const c of [D1, D2]) Object.assign(dev(c), { location: P1, mining: null, status: 'idle' }); await lauf(3); assert.equal(post().length, 3, 'ohne Mining Drones dort wird auch das letzte aufgegeben');
});
test('search: gibt das Vorkommen nach Rückfrage erst auf, auch an einem anderen Gürtel', async () => {
  const { w, sag, neu, zuege, dev } = flotte({}); const f = await sag('search with ' + SU); assert.equal(f.frage, 'Search anyway'); assert.deepEqual(zuege(SU), []); assert.match((await sag('search with ' + SU, true)).text, /is searching the belt/); assert.deepEqual(zuege(SU), ['deactivate', 'search']); assert.equal(dev(SU).tracking_site, null);
  neu(SU2, 'survey_drone', { location: 'TESTB-BELT-1', in_control_range: true }); assert.match((await sag('search with ' + SU2)).text, /is searching TESTB-BELT-1/); assert.deepEqual(zuege(SU2), ['search']); neu('E0000003', 'survey_drone', { location: P1 }); assert.match((await sag('search with E0000003')).text, /No free Survey Drone/);
});
test('Schiff in einem anderen System: über Relays läuft die Basis weiter, und was es dort druckt, bleibt so lange liegen', async () => {
  const { w, planer, sag, lauf } = flotte({ 'TESTB-BELT-1': { conductive: 160 } }); await sag('print survey drone'); w.ort = 'TESTB-BELT-1'; w.post.length = 0; const ab = () => w.post.filter(x => x[1].command === 'start_mining').length; for (const d of w.dev) if (d.device_type === 'mining_drone') Object.assign(d, { mining: null, status: 'idle' });
  await lauf(3); assert.equal(ab(), 0, 'ohne Relay'); for (const d of w.dev) d.in_control_range = true; await lauf(3); assert.ok(ab() > 0); assert.ok(!w.post.some(x => x[0].endsWith('/print')), 'das Schiff druckt nicht für die Liste');
  planer.p.abgelegt = ['TESTB-BELT-1']; await lauf(3); assert.deepEqual(planer.p.abgelegt, ['TESTB-BELT-1'], 'noch nicht gedruckt'); w.print = { device_type: 'survey_drone', started_at: iso(w.t), completes_at: iso(w.t + 300000) }; await lauf(2); assert.deepEqual(planer.p.abgelegt, ['TESTB-BELT-1']); w.print = null; await lauf(2); assert.deepEqual(planer.p.abgelegt, []);
});
test('Drucken auf dem Schiff an einem anderen Ort: eines nach dem anderen, nur mit Material dort, auch wenn eine Antwort verloren geht', async () => {
  const XX = 'TESTB-BELT-1', { w, sp, planer, sag, lauf } = flotte({ [XX]: { structural: 260, conductive: 100, rares: 9 } }); await sag('print survey drone'); w.ort = XX; for (const d of w.dev) d.in_control_range = true; for (const a of Object.values(sp.d.antworten)) a.t = 0; w.post.length = 0;
  assert.match((await sag('print survey drone on the vessel')).text, /^Survey Drone will be printed on your vessel at TESTB-BELT-1, done around/); assert.match((await sag('print 2 mining drones here')).text, /^2 × Mining Drone will be printed on your vessel at TESTB-BELT-1/); assert.deepEqual(planer.p.drucke, ['survey_drone']); assert.deepEqual(planer.p.abgelegt, [XX]);
  const dr = () => w.post.filter(x => x[0] === '/replicants/' + ME + '/print').map(x => x[1].device_type), laeuft = async (typ, n) => { w.queue = []; w.print = { device_type: typ, started_at: iso(w.t), completes_at: iso(w.t + 300000) }; const k = { survey_drone: { structural: 60, rares: 5 }, mining_drone: { structural: 100, conductive: 50 } }[typ]; for (const r in k) w.lager[XX][r] -= k[r]; await lauf(n); w.print = null; };
  const b = await planer.bild(); assert.deepEqual(b.drucke.filter(d => d.vorort).map(d => [d.typ, !!d.von]), [['survey_drone', true], ['mining_drone', true], ['mining_drone', true]]); assert.match((await sag('plan')).text, /Mining Drone about .*Your vessel at TESTB-BELT-1/);
  await lauf(1); assert.deepEqual(dr(), ['survey_drone']); await laeuft('survey_drone', 3); assert.deepEqual(dr(), ['survey_drone'], 'der Drucker nimmt nur einen');
  const po = sp.quelle.post; let weg = true; sp.quelle.post = async (p, x) => { const r = await po(p, x); if (weg && p.endsWith('/print')) { weg = false; throw new Error('timeout'); } return r; }; await lauf(1); assert.deepEqual(dr(), ['survey_drone', 'mining_drone']); await laeuft('mining_drone', 8); await lauf(1); assert.deepEqual(dr(), ['survey_drone', 'mining_drone', 'mining_drone'], 'nicht dreimal');
  w.queue = []; await laeuft('mining_drone', 2); await lauf(2); assert.equal(planer.p.vorort, null); assert.deepEqual(planer.p.abgelegt, []); assert.equal(planer.p.an, true);
  await sag('print mining drone here'); await lauf(2); assert.equal(dr().length, 3, 'kein Material mehr dort'); assert.match((await sag('plan')).text, /waits for materials there, Your vessel/); assert.match((await sag('remove mining drone')).text, /removed from the prints on your vessel/); await lauf(2); assert.equal(planer.p.vorort, null);
});
