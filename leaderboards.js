// Data of the Leaderboards tab: the fastest in the simulations, who gave most to the megastructures, and who did the most jobs at the colony stations.
// The game itself has no page for this, only its API. The memory keeps each board for six hours (store.js), and while the tab is closed nobody asks for them.
const NAME = /^[\w-]+$/, MOST = 10, listOf = (x, key) => (x || {})[key] || [];

// Equal results share a place. Our own stay in the list, however far down they are.
export function ranked(list, by) {
  const l = [...list].sort((a, b) => b[by] - a[by] || a.name.localeCompare(b.name)); l.forEach((x, i) => { x.rank = i && l[i - 1][by] === x[by] ? l[i - 1].rank : i + 1; });
  return l.filter((x, i) => i < MOST || x.mine);
}

export async function leaderboards(sp) {
  const failed = [], ask = path => sp.get(path).catch(e => { if (e.status === 401) throw e; failed.push(path); return null; });
  const [sims, mega, places, me, runs] = await Promise.all(['/leaderboards/simulations', '/leaderboards/megastructure', '/stations', '/accounts/me', '/accounts/simulations'].map(ask));
  if (!sims && !mega && !places) throw Object.assign(new Error('The game server sent no leaderboards'), { status: 502 });
  const own = new Set(listOf(me, 'replicants').map(r => r.replicant_code)), mine = e => own.has(e.replicant_code), title = e => String(e.replicant_name || e.name || e.replicant_code || 'unknown');
  const scenarios = listOf(sims, 'scenarios').filter(x => NAME.test(x.scenario_code)), run = scenarios.filter(x => x.completions > 0).slice(0, 20), posts = listOf(places, 'stations').filter(x => NAME.test(x.slug)).slice(0, 30);
  const [boards, details] = await Promise.all([run.map(x => '/leaderboards/simulations/' + x.scenario_code), posts.map(x => '/stations/' + x.slug)].map(l => Promise.all(l.map(ask)))), helpers = new Map();
  const simulations = run.map((x, i) => ({ code: x.scenario_code, name: x.scenario_name, finished: x.completions, best: Math.min(...listOf(runs, 'simulations').filter(y => y.scenario_code === x.scenario_code && y.score_seconds > 0).map(y => y.score_seconds)), entries: listOf(boards[i], 'entries').map(e => ({ rank: e.rank, name: title(e), seconds: e.score_seconds, at: Date.parse(e.completed_at) || null, mine: mine(e) })) }));
  for (const x of simulations) if (!Number.isFinite(x.best)) x.best = null; // our own best time, which only shows in the list if it is among the ten fastest
  // A station lists replicants, not accounts, so those of one player stand side by side
  const stations = posts.map((x, i) => {
    const l = listOf(details[i], 'contributors').map(c => ({ name: title(c), jobs: c.jobs_completed || 0, mine: mine(c), code: c.replicant_code }));
    for (const { code, ...c } of l) { const h = helpers.get(code) || { ...c, jobs: 0, stations: 0 }; h.jobs += c.jobs; h.stations++; helpers.set(code, h); }
    return { slug: x.slug, name: x.name, star: String(x.location || '').split('-')[0], known: !!details[i], entries: ranked(l.map(({ code, ...c }) => c), 'jobs') };
  }).sort((a, b) => (b.entries[0] || { jobs: 0 }).jobs - (a.entries[0] || { jobs: 0 }).jobs || a.name.localeCompare(b.name));
  return { failed: { simulations: !sims || failed.some(p => p.startsWith('/leaderboards/simulations/')), megastructures: !mega, stations: !places || failed.some(p => p.startsWith('/stations/')) },
    simulations, untried: scenarios.filter(x => !(x.completions > 0)).map(x => x.scenario_name), stations, helpers: ranked(helpers.values(), 'jobs'),
    megastructures: listOf(mega, 'entries').map(e => ({ rank: e.rank, name: title(e), value: e.value, times: e.contribution_count, mine: !!me && e.name === me.name })) }; // here the names are those of the accounts
}
