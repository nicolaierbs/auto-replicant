// Neuer Blick auf bekannte Planeten: bewohnte täglich, die übrigen alle drei Tage, je System eine Drohne nach der anderen
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { erkunden, lerneScans } from '../automation.js';

const STD = 3600000, T0 = Date.parse('2026-01-05T10:00:00Z'), B = 'HOME-BELT-1', STUFE = { 'HOME-1': 'none', 'HOME-2': 'intelligent', 'HOME-3': 'prebiotic' };
function welt(drohnen, scans = {}) {
  const w = { t: T0, post: [], geholt: [] }, planeten = Object.keys(STUFE).map((designation, i) => ({ designation, orbital_distance_au: i + 1, scanned: true, moon_count: 0 })), p = { scans, auto: {}, laeuft: null };
  w.dev = drohnen.map(([location, mehr], i) => ({ device_code: 'S' + i, device_type: 'survey_drone', status: 'idle', location, ...mehr }));
  const planer = { p, bewegt: {}, notiz: x => w.post.push(x), sp: { get: async pfad => { const o = pfad.split('/')[2]; w.geholt.push(o); return { planet: { life_stage: STUFE[o] } }; }, tun: async (_, pfad, b, grund) => { const d = w.dev.find(x => pfad.endsWith(x.device_code)); w.grund = grund; if (b.command === 'travel') Object.assign(d, { travel: { destination: b.destination }, status: 'travelling', location: null }); else Object.assign(d, { status: b.command + 'ning' }); if (b.command === 'search') d.status = 'searching'; } } };
  const s = () => ({ hier: B, geraete: w.dev, system: { planets: planeten }, guertel: { au: 2.5 }, platz: { resource_sites: [] } });
  return { w, p, planer, los: (mangel = ['conductive'], dringend = true) => erkunden(planer, s(), w.t, mangel, dringend), vor: ms => { w.t += ms; for (const d of w.dev) if (d.travel) Object.assign(d, { location: d.travel.destination, travel: null, status: 'idle' }); else if (d.status === 'scanning') d.status = 'idle'; } };
}
test('der bewohnte Planet ist gleich dran, die übrigen erst nach drei Tagen; eine Drohne schaut nach, die andere sucht', async () => {
  const { w, p, los, vor } = welt([[B], [B]]); await los(); assert.deepEqual(w.post, ['S0 travels to HOME-2 to scan it again', 'S1 searches the belt for a new site']); assert.match(w.grund, /short of/); assert.equal(p.scans['HOME-2'].stufe, 'intelligent');
  vor(5 * 60000); await los(); assert.equal(w.post.at(-1), 'S0 scans HOME-2 again'); assert.match(w.grund, /not been scanned for a while, and its inhabitants may ask for help again/); assert.equal(p.scans['HOME-2'].t, w.t);
  vor(5 * 60000); w.post.length = 0; w.geholt.length = 0; await los(); assert.deepEqual(w.post, ['S0 returns to the belt to search for a new site'], 'danach zurück, nicht noch einmal'); assert.deepEqual(w.geholt, [], 'die Lebensstufen sind gemerkt, keine neue Anfrage');
});
test('nach drei Tagen kommen die übrigen dran, bewohnte zuerst, und nie zwei Drohnen zugleich', async () => {
  const { w, los } = welt([[B], [B], [B]], { 'HOME-1': { t: T0 - 73 * STD, stufe: 'none' }, 'HOME-2': { t: T0 - 25 * STD, stufe: 'intelligent' }, 'HOME-3': { t: T0 - 71 * STD, stufe: 'prebiotic' } }); await los([], false);
  assert.equal(w.post.filter(x => /again/.test(x)).length, 1); assert.match(w.post[0], /travels to HOME-2 to scan it again/); w.t += 40000; await los([], false); assert.equal(w.post.filter(x => /again/.test(x)).length, 1);
});
test('wer ein Vorkommen offen hält oder sucht, bleibt, und ohne fällige Planeten ändert sich nichts', async () => {
  const alt = { 'HOME-1': { t: 0, stufe: 'none' }, 'HOME-2': { t: 0, stufe: 'intelligent' }, 'HOME-3': { t: 0, stufe: 'none' } };
  const a = welt([[B, { status: 'tracking', tracking_site: 'X' }], [B, { status: 'searching' }]], alt); await a.los(); assert.deepEqual(a.w.post, []);
  const frisch = Object.fromEntries(Object.entries(alt).map(([c, x]) => [c, { ...x, t: T0 - STD }])), b = welt([[B]], frisch); await b.los(); assert.deepEqual(b.w.post, ['S0 searches the belt for a new site']);
});
test('Scans lernt der Plan aus den Meldungen, Monde nur, wenn dort jemand wohnt', () => {
  const p = {}, m = (report, h) => ({ event: 'scan.completed', created_at: new Date(T0 + h * STD).toISOString(), payload: { report } }); lerneScans(p, [m({ planet: { designation: 'A-1', life_stage: 'intelligent' }, moons: [] }, 5), m({ planet: { designation: 'A-1', life_stage: 'complex' } }, 1), m({ moon: { designation: 'A-1-1', life_stage: 'none' } }, 2), m({ moon: { designation: 'A-1-2', life_stage: 'spacefaring' } }, 2), m({}, 3)]);
  assert.deepEqual(p.scans, { 'A-1': { t: T0 + 5 * STD, stufe: 'intelligent' }, 'A-1-2': { t: T0 + 2 * STD, stufe: 'spacefaring' } });
});
