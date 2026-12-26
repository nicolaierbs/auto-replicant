// Selbstläufer „auto upkeep“: Vorrat am Ort des System Hubs und eine Maintenance Drone auf Streife
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Speicher } from '../speicher.js';
import { Planer } from '../planer.js';
import { befehl } from '../befehle.js';
import { ausGeraet } from '../pflege.js';
import * as M from '../leitstand/model.js';

const B = 'TESTA-BELT-1', FB = 'OTHER-BELT-1', L5 = 'OTHER-3-L5', A = 'AAAA0001', SHIP = '5A1B0001', HUB = '5B0B0001', FR = 'CF000001', BOT = 'F0000001', FBOT = 'F0000002';
function welt({ inv = {}, bots = [[FBOT, FB]], hub = {} } = {}) {
  const w = { t: Date.parse('2026-01-01T10:00:00Z'), post: [], get: [], inv: { [B]: { structural: 900, carbon: 900 }, [FB]: { structural: 600, carbon: 600 }, ...inv }, detail: {} };
  const d = (device_code, device_type, x = {}) => ({ device_code, device_type, replicant_code: A, status: 'idle', location: B, stowed_in_device_code: null, attached_to_device_code: null, operational_capacity: 100, features: [], in_control_range: true, ...x }), dev = c => w.dev.find(x => x.device_code === c);
  w.dev = [d(SHIP, 'heaven_vessel', { features: ['print', 'cruise', 'surge', 'cradle'] }), d(FR, 'cargo_freighter', { features: ['surge', 'cruise', 'transport'], cargo_capacity: 500, cargo_used: 0 }), d(HUB, 'system_hub', { features: ['cruise', 'cradle', 'relay', 'modular'], location: L5, status: 'active', ...hub }), ...bots.map(([c, location]) => d(c, 'maintenance_drone', { features: ['cruise', 'repair', 'ami'], location, ami_directive: null, ami_directive_status: null }))];
  const ab = () => { for (const x of w.dev) if (x.travel && Date.parse(x.travel.arrives_at) <= w.t) { x.location = x.travel.destination; delete x.travel; } }, system = (stern, belt) => ({ system_scanned: true, star: { designation: stern }, planets: [{ designation: stern + '-3', type: 'ocean', orbital_distance_au: 3, scanned: true, moon_count: 0 }], asteroid_belt: { belts: [{ designation: belt, resources: { structural: 'high' } }] } });
  const get = async p => {
    ab(); w.get.push(p); if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicant_cooperation: 'individual', replicants: [{ replicant_code: A, current_star: 'TESTA' }] }; if (p === '/blueprints') return { blueprints: [{ device_type: 'maintenance_drone', print_time: 900, resources: { structural: 150 } }] };
    if (p.startsWith('/inventory')) return { locations: Object.entries(w.inv).map(([location, items]) => ({ location, items: { ...items } })) }; if (p === '/tutorials') return { tutorials: [] }; if (p === '/locations/TESTA') return system('TESTA', B); if (p === '/locations/OTHER') return system('OTHER', FB); if (/BELT/.test(p)) return { resource_sites: [] };
    if (p.startsWith('/devices?')) return { devices: structuredClone(w.dev) }; if (p === '/devices/' + HUB) return { ...structuredClone(dev(HUB)), ...w.detail }; if (p === '/replicants/' + A) return { name: 'T-1', location: B, hosted_device_code: SHIP, printing: null, print_queue: [] }; throw Object.assign(new Error('Not found ' + p), { status: 404 });
  };
  const post = async (p, b) => {
    ab(); const x = dev(p.split('/').pop()); w.post.push([x.device_code, b.command, b.destination || b.directive || (b.resources && JSON.stringify(b.resources)) || null].filter(Boolean).join(' '));
    if (b.command === 'travel') x.travel = { destination: b.destination, arrives_at: new Date(w.t + 60000).toISOString() }; if (b.command === 'set_directive') Object.assign(x, { ami_directive: { name: b.directive }, ami_directive_status: 'active', status: 'coordinating' });
    if (b.command === 'collect_resources') { x.cargo = b.resources; x.cargo_used = Object.values(b.resources).reduce((a, n) => a + n, 0); for (const r in b.resources) { w.inv[x.location][r] -= b.resources[r]; assert.ok(w.inv[x.location][r] >= 0); } } if (b.command === 'deposit_resources') { const i = w.inv[x.location] ||= {}; for (const r in x.cargo) i[r] = (i[r] || 0) + x.cargo[r]; x.cargo_used = 0; } return {};
  };
  const sp = new Speicher({ get, post, stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'pflege-')), 'stand.json'), () => w.t); sp.live = true; const planer = new Planer(sp); Object.assign(planer.p, { replikant: A, an: true, ort: B }); planer.sp.d.ziel = null;
  return { w, sp, planer, dev, sag: (t, ok) => befehl(t, { sp, planer, ok }), vor: async (n = 1, ms = 70000) => { for (let i = 0; i < n; i++) { w.t += ms; for (const a of Object.values(sp.d.antworten)) if (a.art !== 'bauplaene') a.t = 0; await planer.takt(); } }, wartung: (m, cap = 100) => { for (const r in m) w.inv[L5][r] -= m[r]; sp.ereignis({ id: 'e' + w.t + Math.random(), event: 'hub.maintained', device_code: HUB, location: L5, created_at: new Date(w.t).toISOString(), payload: { resources_consumed: m, capacity: cap } }); }, tipps: async () => (await planer.bild()).empfehlungen.map(e => e.text).join('\n') };
}

test('Hub-Pflege: bringt aus dem eigenen System Vorrat für vier Wartungen, schickt eine Drohne auf Streife und hört dann auf', async () => {
  const u = welt(), { w, vor, planer } = u; await vor(8); assert.deepEqual(w.post, [FBOT + ' set_directive patrol', FR + ' travel ' + FB, FR + ' collect_resources {"structural":200,"carbon":100}', FR + ' travel ' + L5, FR + ' deposit_resources']); assert.deepEqual(w.inv[L5], { structural: 200, carbon: 100 }); assert.equal(planer.p.fehler, 0); assert.equal(planer.p.transporte.length, 0);
  const b = await planer.bild(); assert.equal(b.geraete.find(d => d.code === HUB).danach[0].text, 'Upkeep stock for 4 services'); assert.doesNotMatch(await u.tipps(), /Hub/); assert.equal(w.get.filter(p => p === '/devices/' + HUB).length, 1, 'die Kosten werden höchstens einmal am Tag erfragt');
  u.wartung({ structural: 50, carbon: 25 }); await vor(3); assert.equal(w.post.length, 5, 'drei Wartungen reichen noch'); u.wartung({ structural: 50, carbon: 25 }); u.wartung({ structural: 50, carbon: 25 }); await vor(6); assert.deepEqual(w.inv[L5], { structural: 200, carbon: 100 });
});
test('Hub-Pflege: lernt die echten Kosten aus dem Gerät oder aus dem ersten Bericht', async () => {
  const u = welt(); u.w.detail = { upkeep: { resources: { structural: 120, carbon: 60 } } }; await u.vor(8); await u.vor(12); assert.ok(u.w.inv[L5].structural >= 240 && u.w.inv[L5].carbon >= 120);
  const e = welt(); await e.vor(8); e.wartung({ structural: 80, carbon: 60 }); assert.deepEqual(e.w.inv[L5], { structural: 120, carbon: 40 }); await e.vor(8); assert.deepEqual(e.w.inv[L5], { structural: 320, carbon: 240 });
  assert.deepEqual(ausGeraet({ maintenance_requirements: [{ resource_type: 'structural', quantity: 7 }, { resource_type: 'carbon', quantity: 3 }] }), { structural: 7, carbon: 3 }); assert.equal(ausGeraet({ operational_capacity: 5, cargo: { carbon: 3 } }), null); assert.equal(ausGeraet(null), null);
});
test('Hub-Pflege: ohne Vorrat nebenan kommt er von der Basis, und auto supply räumt den Hub nicht leer', async () => {
  const u = welt({ inv: { [FB]: {}, [L5]: { structural: 5000, carbon: 5000 } } }), { w } = u; u.sp.d.ziel = 'maintenance_drone'; w.inv[B] = { structural: 0, carbon: 900 }; await u.vor(5); assert.ok(!w.post.some(x => x.startsWith(FR)), 'was am Hub liegt, bleibt dort');
  const b = welt({ inv: { [FB]: { carbon: 3 } } }); await b.vor(6); assert.deepEqual(b.w.post.filter(x => x.startsWith(FR)), [FR + ' collect_resources {"structural":200,"carbon":100}', FR + ' travel ' + L5, FR + ' deposit_resources']);
  const l = welt({ inv: { [B]: {}, [FB]: { structural: 60 } } }); await l.vor(8); assert.deepEqual(l.w.inv[L5], { structural: 60 }, 'im Notfall auch wenig'); assert.match(await l.tipps(), /System Hub 5B0B0001 at OTHER-3-L5 has too little for its upkeep\. One service takes about 50 Structural, 25 Carbon/);
});
test('Hub-Pflege: nicht unterwegs, nicht gefaltet, nicht vor dem Umzug, und abschaltbar', async () => {
  for (const hub of [{ status: 'compacted' }, { status: 'unfurling' }, { location: B }, { travel: { destination: 'OTHER-9-L4', arrives_at: '2027-01-01T00:00:00Z' } }]) { const u = welt({ hub }); await u.vor(3); assert.deepEqual(u.w.post, [], JSON.stringify(hub)); }
  const z = welt({ hub: { location: 'TESTA-3-L4', status: 'idle' } }); z.planer.p.umzug = { ziel: L5, hub: HUB, seit: 0 }; await z.vor(1); assert.ok(!z.w.post.some(x => /collect|patrol/.test(x)));
  const u = welt(); assert.match((await u.sag('auto upkeep off')).text, /^Off: /); await u.vor(3); assert.deepEqual(u.w.post, []); assert.match(await u.tipps(), /needs a Maintenance Drone on patrol in OTHER\.\n?/); await u.sag('auto upkeep on'); await u.vor(2); assert.ok(u.w.post.includes(FBOT + ' set_directive patrol'));
  await u.sag('plan').then(r => assert.match(r.text, /Hub upkeep from OTHER-BELT-1 to OTHER-3-L5/)); assert.match((await u.sag('stop transport')).text, /Only automatic trips/);
});
test('Hub-Pflege: die Drohne der Basis bleibt für Reparaturen frei, erst eine zweite geht auf Streife', async () => {
  const u = welt({ bots: [[BOT, B]], hub: { location: 'TESTA-3-L5' } }); await u.vor(3); assert.ok(!u.w.post.some(x => /patrol/.test(x))); assert.match(await u.tipps(), /needs a Maintenance Drone on patrol in TESTA\. The one at your base repairs what the plan asks for/);
  u.w.dev.push({ ...u.dev(BOT), device_code: FBOT }); await u.vor(3); assert.deepEqual(u.w.post.filter(x => /patrol/.test(x)), [FBOT + ' set_directive patrol']); assert.equal((await u.planer.stand()).bot.device_code, BOT);
  const f = welt({ bots: [] }); await f.vor(2); assert.match(await f.tipps(), /patrol in OTHER\. Take one there on board your vessel/); assert.equal(M.starOf(L5), 'OTHER');
});
