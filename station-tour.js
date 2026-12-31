// Order “station tour”: one colony station after the other, until a replicant of ours leads the list of every one and has done the most jobs in all.
// The waiting time counts for all stations together and grows to a day (guide), so in the long run there is about one job a day, wherever it is done. The station that lacks the fewest jobs therefore comes first, and the flight only decides between equal ones.
// Each stop is an ordinary order “do station jobs at …” (p.jobs), this file only picks the next one (p.tour).
import * as M from './dashboard/model.js';
import { stations, stopAt, nextStep, goOn } from './station-jobs.js';
import { nearText } from './station-worlds.js';

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR, AGAIN = 6 * HOUR, STUCK = 8 * HOUR, PAUSE = 3 * DAY;
const code = d => d.device_code, jobs = n => n + (n === 1 ? ' job' : ' jobs'), list = l => l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l.at(-1) : l.join(''), plain = t => t.replace(/ Station$/, '');

// How each station stands: ours is the best single replicant, because the list names replicants and not accounts. lacks: jobs until it leads.
export const standings = (posts, boards, own) => posts.map(({ slug, name, place }) => {
  const l = boards[slug], n = ours => Math.max(0, ...l.filter(c => own.includes(c.replicant_code) === ours).map(c => c.jobs_completed || 0)); if (!l) return { slug, name, place, unknown: true }; const mine = n(true), best = n(false); return { slug, name, place, mine, best, lacks: Math.max(0, best + 1 - mine) };
});
// The same for all stations together, again for single replicants
export function totals(boards, own) { const sum = {}; for (const c of Object.values(boards).flat()) sum[c.replicant_code] = (sum[c.replicant_code] || 0) + (c.jobs_completed || 0); const n = ours => Math.max(0, ...Object.entries(sum).filter(([c]) => own.includes(c) === ours).map(([, x]) => x)); return { mine: n(true), best: n(false) }; }
// The star its replicant can't leave yet, because it steers the terraforming there. Once the planet is done and the carriers have left it is free.
export const bound = (p, s, c) => { const w = p.world; return w && w.who === c && !(w.ending && ![...s.devices, ...s.remote].some(d => w.lifts.includes(code(d)) && !d.travel && M.starOf(d.location) === w.star)) ? w.star : null; };

export async function runTour(planner, s, now) {
  const p = planner.p, t = p.tour, sp = planner.sp; if (!t) return; const e = s.all.find(x => x.code === t.who); if (!e) return; t.name = e.rep.name; const star = bound(p, s, t.who), u = p.jobs;
  if (u) {
    if (!u.tour || u.ending) return; if (u.bound && !star && !u.extra) delete u.bound; if (u.bound && !star && !u.job && !u.freight) { p.jobs = null; sp.save(); return; } // it may leave, and the jobs elsewhere bring more
    const n = nextStep(p, s, now); if (u.job) delete u.idle;
    if (n.held) { if (now - (u.heldAt ??= now) >= AGAIN) { delete u.heldAt; goOn(planner); planner.decision('The jobs at ' + u.station + ' are looked at anew', 'They stood still for six hours, and the tour is to go on'); } } else delete u.heldAt;
    if (n.none && !u.bound && now - (u.idle ??= now) >= STUCK) { t.rest[u.slug] = now + PAUSE; u.ending = true; sp.save(); planner.decision('The tour leaves ' + u.station + ' for three days', 'No job there could be done for eight hours'); } return;
  }
  if (now < (t.next || 0) || e.rep.travel) return;
  const posts = await stations(sp), boards = {}, own = s.all.map(x => x.code); for (const x of posts) { const r = await sp.get('/stations/' + x.slug).catch(err => { if (!(err.status >= 400 && err.status < 500) || err.status === 429) throw err; return null; }); if (r) boards[x.slug] = r.contributors || []; }
  t.board = standings(posts, boards, own); t.sum = totals(boards, own); const open = t.board.filter(x => !x.unknown && !t.skip.includes(x.slug) && !(t.rest[x.slug] > now)), behind = t.sum.mine <= t.sum.best;
  let l = star ? open.filter(x => M.starOf(x.place) === star) : open.filter(x => x.lacks > 0); const extra = !!star || !l.length; if (!star && !l.length && behind) l = open;
  if (!l.length) { t.next = now + (star ? HOUR / 2 : AGAIN); t.text = star ? 'goes on once ' + p.world.body + ' is terraformed' : open.length && !behind ? 'leads everywhere and looks again later' : 'finds no station it could go to and looks again later'; sp.save(); return; }
  const least = Math.min(...l.map(x => x.lacks)), equal = extra ? l : l.filter(x => x.lacks === least); for (const x of equal) x.time = x.place === e.rep.location ? 0 : await sp.act('POST', '/replicants/' + t.who + '/travel', { destination: x.place, dry_run: true }, 'Compares the flights to the stations').then(r => r.total_time_seconds * 1000, err => { if (err.status >= 400 && err.status < 500 && err.status !== 429) return Infinity; throw err; });
  const near = equal.filter(x => x.time <= DAY).sort((a, b) => a.time - b.time), x = near[0]; for (const y of equal) if (!(y.time <= DAY)) t.rest[y.slug] = now + PAUSE; for (const y of t.board) delete y.time; if (!x) return sp.save(); // too far, for example on the other side of the wormhole
  p.jobs = { ...stopAt(e, x, t.home, extra ? 1 : null, now), tour: true, ...(extra ? { extra, sent: now } : {}), ...(star ? { bound: true } : {}) }; delete t.next; delete t.text; sp.save(); // extra jobs get no kit from the base ahead, only what one lacks
  planner.decision('The tour goes on at ' + x.name + ' at ' + x.place, star ? t.name + ' has to stay in ' + star + ' for the terraforming, and a job there counts too' : extra ? 'It leads every station, but another helper has done more jobs in all' : jobs(x.lacks) + ' to the lead there, no station needs fewer');
}

const left = t => (t.board || []).filter(x => x.lacks > 0 && !t.skip.includes(x.slug)).sort((a, b) => a.lacks - b.lacks), leads = t => (t.board || []).filter(x => x.mine && !x.lacks).length;
export const tourView = p => { const t = p.tour, l = left(t); return { name: t.name, leads: leads(t), of: (t.board || []).length, lacks: l.reduce((a, x) => a + x.lacks, 0), mine: (t.sum || {}).mine || 0, best: (t.sum || {}).best || 0, text: p.jobs ? 'now at ' + p.jobs.station + nearText(p) : t.text || 'picks the next station' }; };
export function tourStatus(p) {
  const t = p.tour, v = tourView(p), l = left(t); if (!t.board) return 'Tour of the colony stations by ' + t.name + ': ' + v.text + '.';
  return 'Tour of the colony stations by ' + t.name + ': ' + v.text + '. When it last looked, your replicants led ' + v.leads + ' of ' + v.of + ' stations. ' + (l.length ? 'Missing until the lead: ' + l.map(x => plain(x.name) + ' ' + x.lacks).join(', ') + '. ' : '') + 'In all, your best helper has done ' + jobs(v.mine) + ', the best other ' + v.best + '.' + (l.length ? ' The stations allow about one job a day in the long run, so the rest takes about ' + v.lacks + ' days.' : '');
}
// “station tour”, “do station jobs at all stations without Tianjin”: { skip } with the names, otherwise null
export function parseTour(k) {
  const m = k.match(/^(?:please )?(?:(?:do|start|begin|make|go on) )?(?:(?:a|the|with a|with the) )?(?:station|colony) tour(?: (?:without|except|but not) (.+))?$/) || k.match(/^(?:please )?(?:do|take|run|start|work) (?:on )?(?:the )?(?:station |colony )?jobs? (?:at|for|in|on) (?:all|every|each)(?: of)?(?: the)?(?: other)?(?: colony)? ?stations?(?: (?:without|except|but not) (.+))?$/) || k.match(/^(?:get|be|stay) on top (?:at|of|in) (?:all|every|each)(?: of)?(?: the)?(?: other)?(?: colony)? stations?(?: (?:without|except|but not) (.+))?$/);
  return m && { skip: m[1] ? m[1].split(/,| and /).map(x => x.trim().replace(/ station$/, '')).filter(Boolean) : [] };
}
export async function tourCommand({ skip }, { sp, planner, s, who, ok, home, note }) {
  const p = planner.p; if (p.tour) return { text: tourStatus(p) }; const posts = await stations(sp), out = skip.map(n => [n, posts.find(x => [x.slug.replace(/_/g, ' '), plain(x.name).toLowerCase(), M.starOf(x.place).toLowerCase()].includes(n))]), odd = out.filter(([, x]) => !x); if (odd.length) return { text: 'I don’t know the station ' + list(odd.map(([n]) => n)) + '. There are ' + list(posts.map(x => x.name)) + '.' };
  const w = bound(p, s, who.code), what = who.rep.name + ' goes from one colony station to the next and does jobs until one of your replicants leads the list of ' + (out.length ? 'every one but ' + list(out.map(([, x]) => x.name)) : 'all ' + posts.length) + '. The station that lacks the fewest jobs comes first. The stations allow about one job a day in the long run, so this takes weeks, and ' + who.rep.name + ' does nothing else meanwhile.' + (w ? ' It leaves ' + w + ' once ' + p.world.body + ' is terraformed.' : '') + (p.jobs ? ' What it has begun at ' + p.jobs.station + ' comes first.' : '');
  if (!ok) return { text: what, question: 'Start the tour' }; p.tour = { who: who.code, name: who.rep.name, home, since: sp.now(), skip: out.map(([, x]) => x.slug), rest: {} }; sp.save(); return { text: what + ' Type “station tour” to follow it, “cancel station tour” to call it off.' + note };
}
