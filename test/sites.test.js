// List of all sites for the dashboard: everything from memory, few requests
import test from 'node:test';
import assert from 'node:assert/strict';
import { deposits } from '../sites.js';

const B = 'TESTA-BELT-1', F = 'OTHER-BELT-1';
function world() {
  const get = [], d = (device_code, location, x = {}) => ({ device_code, location, ...x }), place = (t, l) => ({ t, data: { resource_sites: l.map(([designation, resources_remaining_pct]) => ({ designation, resources_remaining_pct })) } });
  const responses = { ['/locations/' + F]: place(1000, [[F + '-SITE-3', { silicates: 50, structural: 0 }], [F + '-SITE-10', { carbon: 10 }]]), ['/locations/OTHER-1']: place(5, [['OTHER-1-SAL-1', { rares: 0 }]]) };
  const p = { totals: { [B + '-SITE-0']: { carbon: 5 }, [F + '-SITE-3']: { silicates: 81, structural: 40 }, [F + '-SITE-2']: { rares: 5 } }, finds: { 'TESTA-5-SAL-1': { place: 'TESTA-5', name: 'Derelict Probe', amounts: { conductive: 153, rares: 0 }, empty: false }, 'OTHER-1-SAL-1': { place: 'OTHER-1', name: 'Beacon', amounts: { rares: 9 }, empty: true } } };
  const s = { here: B, devices: [d('S1', B, { status: 'searching' }), d('M1', F, { mining: { resource_type: 'silicates' } }), d('M2', F, { mining: { resource_type: 'silicates' } }), d('S2', F, { tracking_site: F + '-SITE-3' }), d('W', 'TESTA-OORT')], remote: [] };
  return { get, s, planner: { p, sp: { d: { responses }, get: async x => { get.push(x); if (!responses[x]) throw new Error('gone'); return responses[x].data; } } } };
}
test('sites: all systems, the base first, with what is left in units, and empty ones separate', async () => {
  const { get, s, planner } = world(), v = await deposits(planner, s, { conductive: 12.2, carbon: -3 }); assert.deepEqual(v.places.map(o => o.place), ['TESTA-5', B, F].sort((a, b) => (b.startsWith('TESTA')) - (a.startsWith('TESTA')) || a.localeCompare(b)));
  const o = Object.fromEntries(v.places.map(x => [x.place, x])); assert.deepEqual(o[F].sites, [{ code: F + '-SITE-3', rest: { silicates: 41 }, name: 'Site 3', salvage: false }, { code: F + '-SITE-10', rest: { carbon: 10 }, percent: true, name: 'Site 10', salvage: false }], 'without a known total it stays at percentages');
  assert.deepEqual([o[F].minedBy, o[F].asOf, o[B].sites, o[B].searching], [{ silicates: 2 }, 1000, [], 1]); assert.deepEqual(o['TESTA-5'].sites.map(x => [x.name, x.rest, x.salvage]), [['Derelict Probe', { conductive: 153 }, true]]); assert.deepEqual(v.missing, { conductive: 13 });
  assert.deepEqual(v.empty, [{ place: B, names: ['Site 0'] }, { place: F, names: ['Site 2'] }, { place: 'OTHER-1', names: ['Beacon'] }]); assert.deepEqual(get, ['/locations/' + F], 'it only asks where someone is working');
});
