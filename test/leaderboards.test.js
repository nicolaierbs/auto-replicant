// The Leaderboards tab: gathered from the game's own boards, with our own marked, and cheap to open again
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { leaderboards, ranked } from '../leaderboards.js';
import { Store } from '../store.js';
import { permitted } from '../control.js';
import { stopwatch } from '../dashboard/model.js';

const HOUR = 3600000, player = (rank, name, code, score_seconds) => ({ rank, name, replicant_code: code, score_seconds, completed_at: '2026-12-01T10:00:00.000001' }), helper = (replicant_name, replicant_code, jobs_completed) => ({ replicant_name, replicant_code, jobs_completed });
const game = () => ({
  '/accounts/me': { name: 'Tester', replicants: [{ name: 'Mine-1', replicant_code: 'AAAA0001' }, { name: 'Mine-2', replicant_code: 'AAAA0002' }] }, '/accounts/simulations': { simulations: [] },
  '/leaderboards/simulations': { scenarios: [{ scenario_code: 'rush', scenario_name: 'Rush', completions: 2, best_time_seconds: 60 }, { scenario_code: 'never', scenario_name: 'Never', completions: 0, best_time_seconds: null }, { scenario_code: '../devices', scenario_name: 'Odd', completions: 3 }] },
  '/leaderboards/simulations/rush': { entries: [player(1, 'Other', 'BBBB0001', 60), player(2, 'Mine-1', 'AAAA0001', 90)] },
  '/leaderboards/megastructure': { entries: [{ rank: 1, name: 'Mine-1', value: 9, contribution_count: 2 }, { rank: 2, name: 'Tester', value: 3, contribution_count: 1 }] },
  '/stations': { stations: [{ slug: 'quiet', name: 'Quiet', location: 'BOOP-OBJ-1' }, { slug: 'busy', name: 'Busy', location: 'SOL-OBJ-1' }, { slug: 'third', name: 'Third', location: 'SOL-OBJ-2' }] },
  '/stations/quiet': { contributors: [] }, '/stations/busy': { contributors: [helper('Other', 'BBBB0001', 5), helper('Mine-2', 'AAAA0002', 1)] }, '/stations/third': { contributors: [helper('Other', 'BBBB0001', 2), helper('Third', 'CCCC0001', 7)] }
});
function world() {
  const w = { asked: [], refuse: {}, now: 1e12, replies: game() };
  w.sp = new Store({ get: async p => { w.asked.push(p); if (w.refuse[p]) throw Object.assign(new Error('no'), { status: w.refuse[p] }); return w.replies[p]; } }, join(mkdtempSync(join(tmpdir(), 'boards-')), 'state.json'), () => w.now); w.sp.live = true; return w;
}

test('leaderboards: every board at once, our own marked, and what nobody has done yet', async () => {
  const w = world(), b = await leaderboards(w.sp);
  assert.deepEqual(b.simulations.map(x => [x.name, x.finished, x.best, x.entries.map(e => [e.rank, e.name, e.seconds, e.mine])]), [['Rush', 2, null, [[1, 'Other', 60, false], [2, 'Mine-1', 90, true]]]]); assert.deepEqual(b.untried, ['Never']);
  assert.deepEqual(b.helpers.map(h => [h.rank, h.name, h.jobs, h.stations, h.mine]), [[1, 'Other', 7, 2, false], [1, 'Third', 7, 1, false], [3, 'Mine-2', 1, 1, true]], 'jobs of all stations together, and equal ones share a place');
  assert.deepEqual(b.stations.map(x => [x.name, x.star, x.entries.length]), [['Third', 'SOL', 2], ['Busy', 'SOL', 2], ['Quiet', 'BOOP', 0]]);
  assert.deepEqual(b.megastructures.map(e => e.mine), [false, true], 'this board has the names of accounts, not of replicants'); assert.deepEqual(b.failed, { simulations: false, megastructures: false, stations: false });
  assert.ok(!w.asked.some(p => p.includes('..')), 'a strange code never becomes part of an address'); assert.ok(!JSON.stringify(b).includes('BBBB0001'), 'codes of others are of no use on the page');
  for (const p of w.asked) assert.ok(permitted('GET', p), p);
});
test('leaderboards: opening the tab again costs nothing for six hours, unless something of ours counted', async () => {
  const w = world(), boards = () => w.asked.filter(p => !p.startsWith('/accounts/me')).length; await leaderboards(w.sp); const once = boards(); assert.equal(once, 8);
  w.now += 5 * HOUR; await leaderboards(w.sp); assert.equal(boards(), once); w.now += 1.1 * HOUR; await leaderboards(w.sp); assert.equal(boards(), 2 * once);
  w.now += 1000; w.sp.applyEvent({ id: '1', event: 'simulation.completed', category: 'simulation', payload: {} }); w.now += 1000; await leaderboards(w.sp); assert.equal(boards(), 3 * once);
});
test('leaderboards: one board that fails leaves the others, and our own best time counts outside the ten fastest', async () => {
  const w = world(); w.refuse['/leaderboards/megastructure'] = w.refuse['/stations/busy'] = 500; w.replies['/leaderboards/simulations/rush'].entries.pop(); w.replies['/accounts/simulations'].simulations = [{ scenario_code: 'rush', score_seconds: 200 }, { scenario_code: 'rush', score_seconds: 150 }, { scenario_code: 'rush', score_seconds: null }];
  const b = await leaderboards(w.sp); assert.deepEqual(b.failed, { simulations: false, megastructures: true, stations: true }); assert.equal(b.simulations[0].best, 150); assert.equal(b.stations.find(x => x.name === 'Busy').known, false); assert.equal(b.helpers[0].name, 'Third');
  for (const p of ['/leaderboards/simulations', '/stations']) w.refuse[p] = 500; w.now += 7 * HOUR; w.sp.d.responses = {}; await assert.rejects(leaderboards(w.sp), /no leaderboards/);
  w.refuse['/stations'] = 401; await assert.rejects(leaderboards(w.sp), e => e.status === 401);
});
test('leaderboards: ten places, our own further down too, and times to the second', () => {
  const l = ranked(Array.from({ length: 14 }, (_, i) => ({ name: 'P' + i, jobs: 100 - i, mine: i === 12 })), 'jobs'); assert.equal(l.length, 11); assert.deepEqual([l[10].name, l[10].rank], ['P12', 13]);
  assert.deepEqual([2654, 21101, 343686, 59, 0].map(stopwatch), ['44:14', '5:51:41', '3 d 23:28:06', '0:59', '0:00']);
});
