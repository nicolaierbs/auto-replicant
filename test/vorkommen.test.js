// Liste aller Vorkommen für die Oberfläche: alles aus dem Speicher, sparsam nachgefragt
import test from 'node:test';
import assert from 'node:assert/strict';
import { vorkommen } from '../vorkommen.js';

const B = 'TESTA-BELT-1', F = 'OTHER-BELT-1';
function welt() {
  const get = [], d = (device_code, location, x = {}) => ({ device_code, location, ...x }), ort = (t, l) => ({ t, data: { resource_sites: l.map(([designation, resources_remaining_pct]) => ({ designation, resources_remaining_pct })) } });
  const antworten = { ['/locations/' + F]: ort(1000, [[F + '-SITE-3', { silicates: 50, structural: 0 }], [F + '-SITE-10', { carbon: 10 }]]), ['/locations/OTHER-1']: ort(5, [['OTHER-1-SAL-1', { rares: 0 }]]) };
  const p = { gesamt: { [B + '-SITE-0']: { carbon: 5 }, [F + '-SITE-3']: { silicates: 81, structural: 40 }, [F + '-SITE-2']: { rares: 5 } }, funde: { 'TESTA-5-SAL-1': { ort: 'TESTA-5', name: 'Derelict Probe', mengen: { conductive: 153, rares: 0 }, leer: false }, 'OTHER-1-SAL-1': { ort: 'OTHER-1', name: 'Beacon', mengen: { rares: 9 }, leer: true } } };
  const s = { hier: B, geraete: [d('S1', B, { status: 'searching' }), d('M1', F, { mining: { resource_type: 'silicates' } }), d('M2', F, { mining: { resource_type: 'silicates' } }), d('S2', F, { tracking_site: F + '-SITE-3' }), d('W', 'TESTA-OORT')], fern: [] };
  return { get, s, planer: { p, sp: { d: { antworten }, get: async x => { get.push(x); if (!antworten[x]) throw new Error('weg'); return antworten[x].data; } } } };
}
test('Vorkommen: alle Systeme, die Basis zuerst, mit Resten in Einheiten, und was leer ist getrennt', async () => {
  const { get, s, planer } = welt(), v = await vorkommen(planer, s, { conductive: 12.2, carbon: -3 }); assert.deepEqual(v.orte.map(o => o.ort), ['TESTA-5', B, F].sort((a, b) => (b.startsWith('TESTA')) - (a.startsWith('TESTA')) || a.localeCompare(b)));
  const o = Object.fromEntries(v.orte.map(x => [x.ort, x])); assert.deepEqual(o[F].sites, [{ code: F + '-SITE-3', rest: { silicates: 41 }, name: 'Site 3', bergung: false }, { code: F + '-SITE-10', rest: { carbon: 10 }, prozent: true, name: 'Site 10', bergung: false }], 'ohne bekannte Gesamtmenge bleiben es Prozente');
  assert.deepEqual([o[F].abbau, o[F].stand, o[B].sites, o[B].sucht], [{ silicates: 2 }, 1000, [], 1]); assert.deepEqual(o['TESTA-5'].sites.map(x => [x.name, x.rest, x.bergung]), [['Derelict Probe', { conductive: 153 }, true]]); assert.deepEqual(v.fehlt, { conductive: 13 });
  assert.deepEqual(v.leer, [{ ort: B, namen: ['Site 0'] }, { ort: F, namen: ['Site 2'] }, { ort: 'OTHER-1', namen: ['Beacon'] }]); assert.deepEqual(get, ['/locations/' + F], 'gefragt wird nur, wo gearbeitet wird');
});
