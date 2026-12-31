// Automation “auto terraforming”: while the tour of the colony stations waits at one, its replicant terraforms the world that station was built for. Between two jobs there is up to a day (guide), and somebody has to be on site for a terraforming anyway.
// A station is at the same distance from the star as its world (guide), otherwise the habitable zone counts. Left out is where somebody lives, where another player is at work and what suits humans already. One world per station.
// Its replicant can't leave before the world is done, so nothing starts that would hold it up: the base has to have the materials for everything after the print list, the Atmospheric Regulator and its parts included, and there have to be at least two jobs to go.
import * as M from './dashboard/model.js';
import { demand } from './planner.js';
import { HUMANS, conditions, inside } from './terraform-player.js';
import { BASIC, regulatorSet, newWorld } from './terraform.js';
import { amount, amounts } from './transport.js';

const LEFT = 2, SAME = .01, MONITOR = 'terraform_monitor', INHABITED = /^(intelligent|spacefaring)$/, code = d => d.device_code, short = (t, n = 40) => String(t || '').slice(0, n);

// The planets of a system worth it, the one of the station first
export function choices(system, au) {
  const own = x => !!au && Math.abs((x.orbital_distance_au || 0) - au) <= au * SAME, l = ((system || {}).planets || []).filter(x => x.designation && !/gas|giant/i.test(x.type || '') && !INHABITED.test(x.life_stage || '') && (own(x) || x.in_habitable_zone));
  return l.sort((a, b) => own(b) - own(a) || Math.abs(a.orbital_distance_au - au) - Math.abs(b.orbital_distance_au - au)).map(x => x.designation);
}
// Everything a world needs at least. More devices follow once it is measured (terraform.js).
export const kit = s => [...Object.keys(BASIC), 'maintenance_drone', ...([...s.devices, ...s.remote].some(d => d.device_type === 'surge_carrier') ? [] : ['surge_carrier']), ...regulatorSet(s)];

const refused = err => { if (err.status >= 400 && err.status < 500 && err.status !== 429) return null; throw err; };
async function look(sp, s, u, e) {
  const post = await sp.get('/locations/' + u.place).catch(refused) || {}, l = choices(e.system, (post.megastructure || post).orbital_distance_au); if (!l.length) return { no: 'no planet there is worth it' };
  const r = await sp.get('/replicants/' + u.who + '/scan/devices?device_type=' + MONITOR).catch(refused), ours = new Set([...s.devices, ...s.remote].map(code)), busy = ((r || {}).devices || []).filter(d => d.device_type === MONITOR && !ours.has(code(d))).map(d => d.location); let no = '';
  for (const body of l) { const x = conditions(((await sp.get('/locations/' + body).catch(refused)) || {}).planet); if (busy.includes(body)) no ||= 'another player terraforms ' + body; else if (x && inside(x, HUMANS).length === 7) no ||= body + ' suits humans already'; else return { body }; }
  return { no };
}

export async function settle(planner, s, now) {
  const p = planner.p, u = p.jobs, sp = planner.sp; if (!p.tour || !u || !u.tour || u.extra || u.ending || !u.there || !u.rank || p.world) return; const star = M.starOf(u.place), e = s.all.find(x => x.code === u.who), left = u.rank.best + 1 - u.rank.mine;
  if (left < LEFT || !e || e === s.E || !e.system || !/_vessel$/.test((e.host || {}).device_type || '') || (p.noWorld || []).includes(star) || (p.worlds || []).some(w => M.starOf(w.body) === star)) { if (u.near) delete u.near.lacks; return; }
  if (!u.near) { u.near = await look(sp, s, u, e); sp.save(); if (u.near.no) planner.decision('No world gets terraformed at ' + u.station + ': ' + u.near.no, 'The tour stays there for a while'); } const { body } = u.near; if (!body) return;
  const l = kit(s), unknown = [...new Set(l)].filter(t => !s.costs[t]); if (unknown.length) { u.near.lacks = 'the blueprint of the ' + M.typeName(unknown[0]); return; }
  const lack = demand([...p.prints, ...l], s.costs, s.stock); if (amount(lack)) { const first = !u.near.lacks; u.near.lacks = amounts(lack) + ' more'; if (first) planner.decision(body + ' gets terraformed once the base has ' + u.near.lacks, short(u.name) + ' stays at ' + u.station + ' for a while, and a terraforming needs somebody on site'); return; }
  if (u.job && u.job.goal.to && M.starOf(u.job.goal.to) !== star) return; // it comes back first
  p.world = { ...newWorld(p, s, e, body, now), auto: true }; u.bound = true; delete u.near.lacks; sp.save(); planner.decision(p.world.name + ' terraforms ' + body + ' between the jobs at ' + u.station, u.station + ' still takes ' + left + ' jobs, and the base has the materials');
}
// For the texts of the tour
export const nearText = p => { const u = p.jobs, n = u && u.near; return p.world && u && p.world.who === u.who && p.world.star === M.starOf(u.place) ? ', terraforms ' + p.world.body + ' meanwhile' : n && n.lacks && p.auto.worlds && !p.world ? ', ' + n.body + ' gets terraformed once your base has ' + n.lacks : ''; };
