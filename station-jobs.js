// Order “do station jobs at Thalassa”: a replicant with a vessel of its own flies to a colony station, takes one contract after another off its job board, does it and hands it in. The station ranks its helpers by jobs completed.
// The rules come from the guide (station politics): one job at a time, three without a waiting time, then one that grows for all stations together. The board can only be read on site, and giving a job up or running out of time costs reputation.
// So nothing is accepted that can't be finished in good time, and what the plan doesn't understand stays on the board.
// A Racing Vessel carries no materials. A Cargo Freighter of its own brings a mixed load from the base and later exactly what a job lacks: resources to hand over, and what the vessel prints there, first of all a Survey Drone.
// The freighter leaves without waiting for the replicant and keeps its owner: with shared devices each replicant may steer the others' where it is (guide). Until one is there it can't be reached.
import { studies } from './study.js';
import * as M from './dashboard/model.js';
import { amount, amounts } from './transport.js';
import { ventures } from './pilots.js';

export const KIT = { structural: 190, conductive: 110, silicates: 75, carbon: 75, volatiles: 30, rares: 20 }, LEAST = 3; // what the freighter takes first, and how many jobs come without a waiting time (guide)
const FREIGHT = 'cargo_freighter', SURVEY = 'survey_drone', SPARE = 2, TRIES = 3, ROOM = 500, MIN = 60000, HOUR = 60 * MIN, LOOK = 30 * MIN, LEG = 1.8 * HOUR, SHARE = .6, REPUTATION = { 1: 0, 2: 50 };
const code = d => d.device_code, can = (d, x) => (d.features || []).includes(x), goal = x => (x.travel || {}).final_destination || (x.travel || {}).destination || x.location, starAt = x => M.starOf(goal(x)), name = d => M.typeName(d.device_type) + ' ' + code(d), upper = t => t.charAt(0).toUpperCase() + t.slice(1);
const plain = t => /^[\w-]{1,60}$/.test(t || ''), short = (t, n) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n), gone = e => e.status >= 400 && e.status < 500 && e.status !== 429, due = x => { const t = (x || {}).travel || x || {}, z = t.final_arrives_at || t.arrives_at || t.completes_at; return z ? Date.parse(z) : null; };
const lacks = (need, have) => Object.fromEntries(M.RES.map(r => [r, Math.ceil((need[r] || 0) - Math.floor(have[r] || 0))]).filter(([, n]) => n > 0)), idle = d => /^(idle|reserved|inactive|deployed|stationary)$/.test(d.status || 'idle');
export const engaged = (p, d) => !!p.jobs && (p.jobs.freight === code(d) || (!!p.jobs.there && !can(d, 'cradle') && !d.stowed_in_device_code && starAt(d) === M.starOf(p.jobs.place))); // no automation touches its freighter and what it has at the station
export const works = (p, c) => !!p.jobs && p.jobs.who === c, contracted = (p, c) => works(p, c) && !!p.jobs.job;
const waitsForSim = p => !!p.sim && p.sim.who === p.jobs.who && !p.jobs.job && !(p.sim.held && !p.sim.run); // one that stands still until the user says so holds nothing up
export const setsOut = (p, c) => works(p, c) && !waitsForSim(p); // from then on its vessel starts no print for the base any more

// What a job asks for: { kind, … }. The full objectives only come with the contract, the board has a line of text (guide), so both are understood. kind null: unknown.
const flat = (o, key = '') => o && typeof o === 'object' ? Object.entries(o).flatMap(([k, v]) => flat(v, Array.isArray(o) ? key : k)) : [[key, o]];
export function read(job, posts = [], known = []) {
  const o = job.objectives && typeof job.objectives === 'object' ? job.objectives : {}, l = flat(o), text = [job.objectives_summary, job.title, job.description].filter(Boolean).join(' . '), says = String(o.type || (l.find(([k, v]) => k === 'type' && /_/.test(v)) || [])[1] || job.objectives_summary || job.title || ''), from = l.filter(([k]) => /^(station|source|origin|pickup)/.test(k)).map(([, v]) => v), home = (posts.find(x => x.slug === job.station_slug) || {}).place;
  const spots = [...l.filter(([k, v]) => typeof v === 'string' && /^[A-Z]{3,}(-[A-Z0-9]+)+$/.test(v) && !from.includes(v)).sort(([a], [b]) => /dest|target|body/.test(b) - /dest|target|body/.test(a)).map(([, v]) => v), ...(text.match(/\b[A-Z]{3,}(?:-[A-Z0-9]+)+\b/g) || [])].filter(x => x !== home), post = posts.find(x => x.slug !== job.station_slug && (l.some(([k, v]) => !/^(station|source|origin)/.test(k) && v === x.slug) || text.toLowerCase().includes(x.name.toLowerCase()) || spots.includes(x.place)));
  const items = Object.fromEntries(l.filter(([k, v]) => M.RES.includes(k) && v > 0)), one = l.map(([, v]) => v).find(v => M.RES.includes(v)), number = (l.find(([k, v]) => /quantity|amount|count|required/.test(k) && v > 0) || [])[1]; if (!Object.keys(items).length && one && number) items[one] = Number(number);
  if (!Object.keys(items).length) for (const m of (job.objectives_summary || text).matchAll(/(\d[\d,.]*)\s*(?:units? )?(?:of )?(structural|conductive|silicates?|carbon|rares?|volatiles?)\b/gi)) { const r = M.RES.find(r => r.startsWith(m[2].toLowerCase().replace(/s$/, ''))); items[r] ??= Number(m[1].replace(/\D/g, '')); }
  const lower = text.toLowerCase(), type = (l.find(([k, v]) => /device/.test(k) && typeof v === 'string' && /^[a-z]+(_[a-z]+)*$/.test(v)) || [])[1] || [...known].sort((a, b) => b.length - a.length).find(t => lower.includes(t) || lower.includes(M.typeName(t).toLowerCase())) || (text.match(/\b[a-z]+(?:_[a-z]+)+\b/) || [])[0] || null, to = (post || {}).place || spots[0] || null, body = spots.find(x => /^[A-Z]+(-\d+){1,2}$/.test(x)) || null;
  const has = Object.keys(items).length > 0, n = Number(number) || Number((lower.match(/deploy (\d+)/) || [])[1]) || 1;
  if (/gather|collect|\bmine/i.test(says) && has) return { kind: 'gather', items }; if (/scan|survey/i.test(says) && !/deploy/i.test(says) && body) return { kind: 'scan', place: body };
  if (/deploy|install/i.test(says) && type && spots[0]) return { kind: 'deploy', type, n, place: spots[0] }; if (/deliver|transport|haul|supply|freight|ship|courier|carry/i.test(says)) { if (has && to && !/courier/i.test(says)) return { kind: 'deliver', items, to, post: !!post }; if (type && to) return { kind: 'courier', type, to, post: !!post }; }
  return { kind: null };
}
export const goalText = o => o.kind === 'gather' ? 'hand over ' + amounts(o.items) : o.kind === 'scan' ? 'scan ' + o.place : o.kind === 'deploy' ? 'deploy ' + (o.n > 1 ? o.n + ' × ' : '') + M.typeName(o.type) + ' at ' + o.place : o.kind === 'deliver' ? 'bring ' + amounts(o.items) + ' to ' + o.to : o.kind === 'courier' ? 'carry ' + M.typeName(o.type) + ' to ' + o.to : 'something the plan doesn’t know';

// What the job uses up of the materials at the station: what gets handed over and what still has to be printed
const local = (s, u, t) => [...s.devices, ...s.remote].filter(d => d.device_type === t && d.in_control_range !== false && (d.stowed_in_device_code === u.ship || starAt(d) === M.starOf(u.place)));
function needOf(s, u, o, made = 0) {
  if (o.kind === 'gather' || o.kind === 'deliver') return o.items; const t = o.kind === 'scan' ? SURVEY : o.kind === 'deploy' ? o.type : null, n = o.kind === 'scan' ? (local(s, u, SURVEY).length ? 0 : 1) : Math.max(0, (o.n || 0) - made);
  return t && n ? Object.fromEntries(Object.entries(s.costs[t] || {}).map(([r, x]) => [r, x * n])) : {};
}
// Whether the plan can do a job in good time, and how long it takes about: { hours } or { no: why }
export function judge(s, u, j, now) {
  const o = j.goal, star = M.starOf(u.place), plan = t => s.L.plans.find(b => b.device_type === t), far = x => M.starOf(x) !== star, level = REPUTATION[j.tier || 1], b = plan(o.type); if (!o.kind) return { no: 'nobody knows how' }; if (u.bound && o.to && far(o.to)) return { no: 'leads away from ' + star };
  if (level === undefined || ((u.rep || {})[j.faction] || 0) < level) return { no: 'needs ' + (level || 'more') + ' reputation' }; if (o.kind === 'scan' && (far(o.place) || !s.costs[SURVEY])) return { no: 'is too far away' };
  if (o.kind === 'deploy') { if (!b) return { no: 'its blueprint is missing' }; if (Object.keys(b.components || {}).length) return { no: 'needs components' }; if (far(o.place) || !(can(b, 'cruise') || can(b, 'stow'))) return { no: 'can’t be taken there' }; }
  if (o.kind === 'courier' && !(b && (can(b, 'surge') || can(b, 'stow') || (can(b, 'cruise') && !far(o.to))))) return { no: 'doesn’t fit aboard' };
  const f = [...s.devices, ...s.remote].find(d => code(d) === u.freight), have = { ...(s.L.inv[u.place] || {}) }, lack = () => amount(lacks(needOf(s, u, o), have)); let hours = o.kind === 'gather' ? 0 : .5 + (o.kind === 'deploy' ? o.n * (b.print_time || 0) / 3600 : 0) + (far(o.to || o.place || u.place) ? 3 * (u.leg || LEG) / HOUR : 0);
  if (lack() && f && f.cargo_used > 0 && starAt(f) === star) { for (const c of f.cargo || []) have[c.resource_type] = (have[c.resource_type] || 0) + c.quantity; hours += Math.max(0, (due(f) || now) - now) / HOUR; } // on its way already
  const rest = lacks(needOf(s, u, o), have); if (amount(rest)) { if (Object.keys(rest).some(r => rest[r] > ((s.L.inv[u.home] || {})[r] || 0))) return { no: 'the base lacks ' + amounts(rest) }; hours += Math.ceil(amount(rest) / ROOM) * 2 * (u.leg || LEG) / HOUR + .5; }
  return hours > (j.hours || 24) * SHARE ? { no: 'takes too long' } : { hours };
}
export const pick = (s, u, now) => (u.board || []).filter(j => !(u.no || {})[j.id]).map(j => ({ j, x: judge(s, u, j, now) })).filter(({ x }) => !x.no).sort((a, b) => a.x.hours - b.x.hours || (a.j.tier || 1) - (b.j.tier || 1))[0] || null;
// Enough: as many as ordered, otherwise until it leads the station's list, and at least those without a waiting time. On a tour the lead is enough.
const reached = u => !!u.stats && (u.goal ? (u.done || []).length >= u.goal : (u.tour || (u.done || []).length >= LEAST) && !!u.rank && u.rank.mine > u.rank.best);

// What the replicant does next: { text } with act: [path, body, message], or ask, look, accept, complete, expired, finished, mark
export function nextStep(p, s, now) {
  const u = p.jobs, e = s.all.find(x => x.code === u.who); if (!e) return { text: 'waits until its replicant reports again' }; if (studies(p, u.who)) return { text: 'goes on once ' + e.rep.name + ' is back from its research' }; const who = e.rep.name, j = u.job, star = M.starOf(u.place), fleet = [...s.devices, ...s.remote], ship = e.rep.hosted_device_code, flight = e.rep.travel, at = flight ? null : e.rep.location, there = !!at && M.starOf(at) === star, f = u.freight ? fleet.find(d => code(d) === u.freight) : null;
  const out = !!f && starAt(f) === star; if (!j && (u.ending || reached(u))) { // only somebody on site can send the freighter home
    if (out) return there ? { text: 'sends its Cargo Freighter home', ending: true } : waitsForSim(p) ? { text: who + ' fetches its Cargo Freighter from ' + u.station + ' once its simulations are over' } : flight ? { text: who + ' is on its way to ' + goal(e.rep), until: due(flight) } : { text: 'next: ' + who + ' flies to ' + u.place, act: ['/replicants/' + u.who + '/travel', { destination: u.place }, who + ' flies to ' + u.place + ' to send its freighter home'], key: u.who };
    return f && f.cargo_used > 0 && !f.travel ? { text: 'its Cargo Freighter is unloaded again' } : { text: 'is done', finished: true };
  }
  if (waitsForSim(p)) return { text: who + ' flies to ' + u.station + ' once its simulations are over' };
  if (flight) return { text: who + ' is on its way to ' + goal(e.rep) + (j ? ', “' + j.title + '”' : ''), until: due(flight) };
  const busy = e.rep.printing || (e.rep.print_queue || []).length, prints = () => ({ text: who + '’s vessel prints ' + (e.rep.printing ? M.typeName(e.rep.printing.device_type) : 'something'), until: due(e.rep.printing) });
  const fly = to => busy ? prints() : { text: 'next: ' + who + ' flies to ' + to, act: ['/replicants/' + u.who + '/travel', { destination: to }, who + ' flies to ' + to + (j ? ' for “' + j.title + '”' : ' for the station jobs')], key: u.who }, order = (d, b, text, more = {}) => ({ text: 'next: ' + text, act: ['/devices/' + code(d), b, upper(text)], key: code(d), ...more });
  const other = (p.helps || {})[u.who] || (p.departures || {})[u.who] || [...ventures(p), p.scouting].some(o => o && o.who === u.who) || (p.shop || {}).who === u.who; if (other) return { text: 'comes after the other order of ' + who, until: j ? j.until : null }; // whatever the user has it do by name
  if (!j) {
    if (at !== u.place) return fly(u.place);
    if (!u.mapped && !e.system) return { text: 'next: ' + who + ' scans ' + star, act: ['/replicants/' + u.who + '/scan', {}, who + ' scans ' + star], key: u.who, mapped: true };
    if (u.held) return { text: u.held + ' Type “go on with the station jobs” to look again', held: true }; if (!u.stats) return { text: who + ' asks how the jobs stand', ask: true };
    if (u.stats.next && u.stats.next > now) return { text: 'the stations have no new job for ' + who + ' yet, ' + count(u) + ' done', until: u.stats.next };
    if (!u.board || now - (u.looked || 0) > LOOK) return { text: who + ' looks at the job board', look: true };
    const x = pick(s, u, now); if (x) return { text: 'next: ' + who + ' takes the job “' + x.j.title + '”', accept: x.j };
    return { text: 'none of the ' + u.board.length + ' jobs on the board can be done' + (u.board.length ? ' (' + u.board.slice(0, 4).map(j => '“' + j.title + '”: ' + ((u.no || {})[j.id] || judge(s, u, j, now).no)).join(', ') + ')' : '') + ', ' + who + ' looks again', until: u.looked + LOOK, none: true };
  }

  // The job under way
  if (j.until && now > j.until) return { text: '“' + j.title + '” ran out of time', expired: true }; if (u.held) return { text: u.held + ' Type “go on with the station jobs” to try again, or “abandon the station job”', held: true, until: j.until };
  const o = j.goal, have = s.L.inv[u.place] || {}, stage = j.stage || 0, title = '“' + j.title + '”: ', wait = (text, until = null) => ({ text: title + text, until }), hand = place => at !== place ? fly(place) : { text: 'next: ' + who + ' hands in “' + j.title + '”', complete: true }, made = () => local(s, u, o.type).filter(d => !(j.before || []).includes(code(d)));
  const missing = lacks(needOf(s, u, o, o.kind === 'deploy' ? made().length + (e.rep.printing ? 1 : 0) : 0), have), supply = () => wait('waits for ' + amounts(missing) + (f && f.travel ? ', its freighter is on its way' : ' from the base'), f && f.travel ? due(f) : null);
  const print = t => { if (busy) return prints(); if (j.printed > now) return wait('waits for ' + M.typeName(t)); if (amount(missing)) return supply(); if (at !== u.place) return fly(u.place); return { text: title + 'next: print ' + M.typeName(t), act: ['/replicants/' + u.who + '/print', { device_type: t }, who + ' prints ' + M.typeName(t) + ' for “' + j.title + '”'], key: u.who, printed: now + (s.duration[t] || 0) * 1000 + 45000 }; };
  const bring = (d, to) => { // takes a device to a place, by itself if it can. null: it stands there.
    if (d.travel) return wait(name(d) + ' is on its way to ' + goal(d), due(d)); if (d.stowed_in_device_code) return at === to ? order(d, { command: 'deploy' }, 'set ' + name(d) + ' down at ' + to) : fly(to); if (d.location === to) return null; if (!idle(d)) return wait(name(d) + ' is still busy', due(d.scan));
    if (can(d, 'surge') || (can(d, 'cruise') && M.starOf(d.location) === M.starOf(to))) return order(d, { command: 'travel', destination: to }, 'send ' + name(d) + ' to ' + to); return at !== d.location ? fly(d.location) : order(d, { command: 'stow', target: ship }, 'take ' + name(d) + ' aboard');
  };
  if (o.kind === 'gather') return amount(missing) ? supply() : hand(u.place);
  if (o.kind === 'scan') { // first the drone alone. If that isn't enough for the station, it comes back first, then the vessel goes along.
    const d = local(s, u, SURVEY)[0]; if (!d) return print(SURVEY); const to = j.parent && !j.seen ? j.parent : o.place;
    if (!j.scanned) { if (stage > 1 && at !== to) return fly(to); const b = bring(d, to); if (b) return b; if (d.scan || !idle(d)) return wait('scans ' + to, due(d.scan)); if (j.asked && now - j.asked > 20000) return { text: title + to + ' is scanned', mark: to === o.place ? { scanned: now } : { seen: now, asked: null } }; return j.asked ? wait('scans ' + to) : order(d, { command: 'scan' }, 'scan ' + to, { mark: { asked: now } }); }
    return (stage > 0 && bring(d, u.place)) || hand(u.place);
  }
  if (o.kind === 'deploy') {
    const l = made(); if (l.length < o.n && !j.set) return print(o.type); if (!j.set) for (const d of l.slice(0, o.n)) { const b = bring(d, o.place); if (b) return b; if (stage > 0 && !(j.on || []).includes(code(d)) && (d.available_commands || []).includes('activate')) return order(d, { command: 'activate' }, 'switch on ' + name(d), { mark: { on: [...(j.on || []), code(d)] } }); }
    return hand(u.place);
  }
  if (o.kind === 'deliver' && !j.brought) {
    if (!f) return wait('waits for a Cargo Freighter'); const load = Object.fromEntries((f.cargo || []).map(c => [c.resource_type, c.quantity])), loaded = f.cargo_used > 0 && !amount(lacks(o.items, load)) && (f.location !== u.place || u.loaded); // what it brought from the base gets unloaded first
    if (f.travel) { if (loaded && goal(f) === o.to && M.starOf(o.to) !== star && at !== o.to) return fly(o.to); return wait('its freighter is on its way to ' + goal(f), due(f)); }
    if (f.location === o.to && loaded) return M.starOf(at) === M.starOf(o.to) ? order(f, { command: 'deposit_resources', resources: { ...o.items } }, 'unload ' + amounts(o.items) + ' at ' + o.to, { mark: { brought: now } }) : fly(o.to); if (loaded) return order(f, { command: 'travel', destination: o.to }, 'send ' + name(f) + ' to ' + o.to);
    return amount(missing) || f.location !== u.place || f.cargo_used > 0 ? supply() : order(f, { command: 'collect_resources', resources: { ...o.items } }, 'load ' + amounts(o.items));
  }
  if (o.kind === 'courier') { const d = j.thing && fleet.find(d => code(d) === j.thing); if (!d) return wait('waits for ' + M.typeName(o.type)); const b = bring(d, o.to); if (b && !(d.travel && M.starOf(o.to) !== star)) return b; if (b) return at === o.to ? b : fly(o.to); }
  return hand(o.post && (M.starOf(o.to) !== star || at === o.to) ? o.to : u.place);
}
const count = u => (u.done || []).length + ((u.done || []).length === 1 ? ' job' : ' jobs');

// What its freighter does next, next to the replicant: the first load, whatever a job lacks later, and home in the end
export function nextLoad(p, s, now) {
  const u = p.jobs, j = u.job, star = M.starOf(u.place), fleet = [...s.devices, ...s.remote], e = s.all.find(x => x.code === u.who), there = !!e && !e.rep.travel && M.starOf(e.rep.location) === star, f = u.freight ? fleet.find(d => code(d) === u.freight) : null, stock = s.L.inv[u.home] || {}, have = s.L.inv[u.place] || {}, ending = !j && (u.ending || reached(u));
  const missing = j ? lacks(needOf(s, u, j.goal, j.goal.kind === 'deploy' ? local(s, u, j.goal.type).filter(d => !(j.before || []).includes(code(d))).length + (e && e.rep.printing ? 1 : 0) : 0), have) : {}, wanted = !ending && (!u.sent || amount(missing) > 0);
  const order = (b, text, more = {}) => ({ act: ['/devices/' + u.freight, b, upper(text)], key: u.freight, text: 'next: ' + text, ...more });
  if (!u.freight) {
    if (!wanted) return null; const l = fleet.filter(d => d.device_type === FREIGHT && (p.shop || {}).freight !== code(d)), x = l.length > SPARE && l.find(d => d.location === u.home && d.in_control_range !== false && !d.travel && idle(d) && !(d.cargo_used > 0) && !d.attached_to_device_code && !p.pinned[code(d)]);
    if (x) return { text: 'next: load ' + name(x), take: code(x) }; const coming = p.prints.includes(FREIGHT) || s.running.some(x => x.type === FREIGHT) || s.printer.some(d => d.waitingPrints.includes(FREIGHT));
    return { text: l.length > SPARE ? 'waits until a Cargo Freighter is free at ' + u.home : 'waits until a Cargo Freighter is printed', print: l.length <= SPARE && !coming, seeks: l.length > SPARE }; // the base keeps two for itself
  }
  if (!f || f.travel) return { text: 'its freighter is on its way' + (f ? ' to ' + goal(f) : ''), until: f ? due(f) : null }; if (!idle(f)) return { text: 'waits until ' + name(f) + ' is free' };
  if (M.starOf(f.location) === M.starOf(u.home)) {
    if (f.in_control_range === false) return { text: 'waits until ' + name(f) + ' can be reached' }; if (!wanted) return f.cargo_used > 0 ? order({ command: 'deposit_resources' }, 'unload ' + name(f)) : { text: 'its freighter works for the base again', release: true };
    if (f.location !== u.home) return order({ command: 'travel', destination: u.home }, 'bring ' + name(f) + ' to ' + u.home); if (f.cargo_used > 0) return order({ command: 'travel', destination: u.place }, 'send ' + name(f) + ' to ' + u.place + ' with materials for the station jobs', { sent: true });
    // First what the job lacks, then what other jobs may need
    const room = f.cargo_capacity || ROOM, load = {}; let left = room; for (const l of [missing, KIT]) for (const r of M.RES) { const n = Math.min(left, (l[r] || 0), Math.floor(stock[r] || 0) - (load[r] || 0)); if (n > 0) { load[r] = (load[r] || 0) + n; left -= n; } }
    return amount(load) >= Math.min(room, amount(missing) || amount(KIT)) * .8 ? order({ command: 'collect_resources', resources: load }, 'load ' + amounts(load) + ' for the station jobs') : { text: 'waits until ' + amounts(amount(missing) ? missing : KIT) + ' are in stock' };
  }
  if (j && j.goal.kind === 'deliver' && !j.brought && (f.cargo_used > 0 ? f.location !== u.place || u.loaded : !amount(missing))) return { text: 'its freighter is needed for “' + j.title + '”' };
  if (!there && !(e && !e.rep.travel && M.starOf(e.rep.location) === M.starOf(f.location))) return { text: 'its freighter waits at ' + f.location };
  if (f.cargo_used > 0) return f.location === u.place ? order({ command: 'deposit_resources' }, 'unload ' + name(f) + ' at ' + u.station) : order({ command: 'travel', destination: u.place }, 'bring ' + name(f) + ' to ' + u.place);
  if (ending || amount(missing)) return order({ command: 'travel', destination: u.home }, 'send ' + name(f) + ' home' + (ending ? '' : ' for ' + amounts(missing)), { home: true }); return { text: 'its freighter waits at ' + f.location };
}

// The order for one station. goal: how many jobs, without one until a replicant of ours leads its list.
export const stopAt = (e, x, home, goal, now) => ({ who: e.code, name: e.rep.name, ship: e.rep.hosted_device_code, home, slug: x.slug, station: x.name, place: x.place, goal, since: now, done: [], job: null, stats: null, board: null, no: {}, freight: null, sent: null });

const listOf = r => (r.jobs || []).filter(x => x && Number.isInteger(x.id)), stationsOf = r => ((r || {}).stations || []).filter(x => plain(x.slug) && plain(x.location)).map(x => ({ slug: x.slug, name: short(x.name, 40), place: x.location, jobs: x.available_jobs || 0 }));
export const stations = async sp => stationsOf(await sp.get('/stations'));
// A contract as the plan keeps it
const contract = (u, x, posts, known, s, said) => { const own = read({ station_slug: u.slug, ...x }, posts, known), g = own.kind || !said ? own : said, l = x.provided ? flat(x.provided).filter(([, v]) => typeof v === 'string' && plain(v)) : [], got = ((l.find(([k]) => /code/.test(k)) || l.find(([, v]) => /^[0-9A-F]{8}$/.test(v)) || [])[1]) || null; return { id: x.id, title: short(x.title, 60) || 'Job ' + x.id, tier: x.tier || 1, faction: x.faction || null, goal: g, hours: x.deadline_hours || 24, reward: short(x.rewards_summary, 80), until: x.expires_at ? Date.parse(x.expires_at) : null, ...(s ? { thing: got, before: g.kind === 'deploy' ? local(s, u, g.type).map(code) : [] } : {}) }; };
const begin = (planner, u, x, s, posts, known, said) => {
  u.job = contract(u, x, posts, known, s, said); planner.sp.save(); planner.decision(u.name + ' took the job “' + u.job.title + '” at ' + u.station + ': ' + goalText(u.job.goal) + (u.job.reward ? ' for ' + u.job.reward : ''), 'You ordered the station jobs');
  if (!u.job.goal.kind || (u.job.goal.kind === 'courier' && !u.job.thing)) { u.held = 'The plan doesn’t understand what “' + u.job.title + '” asks for: ' + short(JSON.stringify(x.objectives || x.objectives_summary || ''), 300) + '.'; planner.decision(u.held, 'The job needs you'); }
};

export async function doJobs(planner, s, now) {
  const p = planner.p, u = p.jobs, sp = planner.sp; if (!u) return; const e = s.all.find(x => x.code === u.who); if (e) { u.name = e.rep.name; u.ship = e.rep.hosted_device_code; u.there = !e.rep.travel && M.starOf(e.rep.location) === M.starOf(u.place) && !waitsForSim(p); }
  const n = nextStep(p, s, now), known = s.L.plans.map(b => b.device_type); if (n.ending && !u.ending) { u.ending = true; sp.save(); }
  if (n.finished) { const r = u.rank; p.jobs = null; sp.save(); return planner.decision('The station jobs at ' + u.station + ' are over: ' + (u.name || 'its replicant') + ' did ' + count(u) + (r ? ', place ' + r.place + ' on the station’s list' : '') + (u.tour && p.tour ? '' : ' and stays where it is'), 'You ordered them'); }
  if (n.expired) { const j = u.job; u.job = u.held = u.stats = u.board = null; sp.expire(['boards']); sp.save(); return planner.decision('“' + j.title + '” at ' + u.station + ' ran out of time, that costs reputation there', 'Its deadline has passed'); }
  if (n.ask) {
    const r = await sp.get('/jobs'), x = listOf(r).find(x => x.status === 'accepted' || !x.status), t = r.stats || {}, mine = Object.entries(((r.reputation || {})[u.slug] || {}).factions || {}); u.rep = Object.fromEntries(mine.map(([k, v]) => [k, v.reputation || 0])); u.stats = { next: t.next_available_at ? Date.parse(t.next_available_at) : null, window: t.jobs_in_window || 0, done: t.jobs_completed || 0 }; u.total = u.stats.done;
    if (x && x.station_slug === u.slug) return begin(planner, u, x, s, await stations(sp), known); // its contract, if the reply got lost
    if (x) { u.held = 'Another job is still open, “' + short(x.title, 60) + '” at ' + short(x.station_name, 40) + ', and only one at a time is allowed.'; planner.decision(u.held, 'The jobs at ' + u.station + ' wait for it'); }
    const c = ((await sp.get('/stations/' + u.slug)).contributors || []).map(x => ({ n: x.jobs_completed || 0, mine: s.all.some(e => e.code === x.replicant_code), name: short(x.replicant_name, 40) })), own = Math.max(0, ...c.filter(x => x.mine).map(x => x.n)), rest = c.filter(x => !x.mine); u.rank = { mine: own, best: Math.max(0, ...rest.map(x => x.n)), place: rest.filter(x => x.n > own).length + 1 }; sp.save(); return;
  }
  if (n.look) {
    const posts = await stations(sp), l = listOf(await sp.get('/stations/' + u.slug + '/jobs')); u.board = []; u.looked = now; for (const id in u.refused || {}) if (now - u.refused[id] >= HOUR) { delete u.no[id]; delete u.refused[id]; }
    for (const x of l) { let j = contract(u, x, posts, known); if (!j.goal.kind) { const more = await sp.get('/jobs/' + x.id).catch(() => null); if (more) j = contract(u, { ...x, ...more }, posts, known); } u.board.push(j); } // the text wasn't enough, the job itself may say more
    sp.save(); planner.decision(u.station + ' offers ' + (u.board.map(j => '“' + j.title + '” (' + goalText(j.goal) + ', ' + j.hours + ' h)').join(', ') || 'nothing'), 'You ordered the station jobs'); return;
  }
  if (n.accept) { // a refusal rests for an hour, because it may only have been the waiting time
    const j = n.accept, posts = await stations(sp); u.stats = null; sp.save(); // before the command: a lost reply shows at the next question
    try { const r = await sp.act('POST', '/jobs/' + j.id + '/accept', {}, 'You ordered the station jobs'); u.board = null; begin(planner, u, { id: j.id, title: j.title, tier: j.tier, faction: j.faction, deadline_hours: j.hours, rewards_summary: j.reward, ...(r.job || r) }, s, posts, known, j.goal); }
    catch (err) { if (gone(err)) { (u.no ||= {})[j.id] = 'was refused (' + short(err.message, 80) + ')'; (u.refused ||= {})[j.id] = now; planner.decision(u.station + ' refused “' + j.title + '”: ' + short(err.message, 160), 'The next one gets its turn'); sp.save(); return; } throw err; }
    return;
  }
  if (n.complete) {
    const j = u.job, finish = () => { (u.done ||= []).push({ id: j.id, title: j.title, t: now }); u.job = u.stats = u.board = u.held = null; u.no = {}; sp.expire(['boards', 'supplies', 'devices', 'account']); sp.save(); planner.decision(u.name + ' finished “' + j.title + '” for ' + u.station + (j.reward ? ', reward: ' + j.reward : ''), 'You ordered the station jobs'); }; if (j.again > now) return;
    try { await sp.act('POST', '/jobs/' + j.id + '/complete', {}, 'You ordered the station jobs'); finish(); }
    catch (err) {
      if (!gone(err)) throw err; const r = await sp.get('/jobs'); if (!listOf(r).some(x => x.id === j.id) && (r.stats || {}).jobs_completed > (u.total || 0)) return finish(); // the reply got lost the first time
      j.stage = (j.stage || 0) + 1; j.again = now + MIN; if (j.goal.kind === 'scan' && j.stage > 1) Object.assign(j, { scanned: null, asked: null }); // the next way of doing it
      planner.decision(u.station + ' doesn’t take “' + j.title + '” yet: ' + short(err.message, 200), j.stage < TRIES ? 'The plan tries it another way' : 'It was refused ' + TRIES + ' times'); if (j.stage >= TRIES) u.held = 'The station refused “' + j.title + '”: ' + short(err.message, 200) + '.'; sp.save();
    } return;
  }
  if (!n.act) { if (n.mark) { Object.assign(u.job, n.mark); sp.save(); } return; } if (now - (planner.movedAt[n.key] || 0) < 9000) return; const [path, b, text] = n.act; planner.movedAt[n.key] = now; if (n.mapped) u.mapped = now;
  try { await sp.act('POST', path, b, 'You ordered the station jobs'); delete u.stumbled; if (n.mark) Object.assign(u.job, n.mark); if (n.printed) u.job.printed = n.printed; if (u.freight === n.key) u.loaded = b.command === 'collect_resources'; sp.save(); }
  catch (err) {
    const o = (u.job || {}).goal || {}, moon = /^([A-Z]+-\d+)-\d+$/.exec(o.kind === 'scan' ? o.place : ''); if (!gone(err)) throw err;
    if (moon && b.destination === o.place && !u.job.parent) { u.job.parent = moon[1]; sp.save(); return; } // a moon nobody has seen yet: its planet first
    if (u.job && (u.stumbled = (u.stumbled || 0) + 1) >= 2 * TRIES) { u.stumbled = 0; u.held = 'The server refused to ' + text.charAt(0).toLowerCase() + text.slice(1) + ': ' + short(err.message, 200) + '.'; planner.decision(u.held, 'It was refused several times'); } sp.save(); throw err;
  } finally { sp.expire(['devices', 'replicant', 'supplies']); }
  planner.note(text);
}
export async function loadJobs(planner, s, now) {
  const p = planner.p, u = p.jobs, sp = planner.sp; if (!u) return; const n = nextLoad(p, s, now), seeks = !!(n && n.seeks); if (!!u.seeks !== seeks) { u.seeks = seeks; sp.save(); } if (!n) return;
  if (n.take) { u.freight = n.take; planner.movedAt[n.take] = now; sp.save(); return; } if (n.release) { u.freight = null; sp.save(); return; }
  if (n.print) { await planner.addPrint(FREIGHT, true); return planner.decision('A Cargo Freighter goes to the front of the print list', 'The station jobs need one of their own, and two stay for the base'); }
  if (!n.act || now - (planner.movedAt[n.key] || 0) < 9000) return; const [path, b, text] = n.act; planner.movedAt[n.key] = now;
  try { const r = await sp.act('POST', path, b, 'You ordered the station jobs'); if (n.sent || n.home) { const t = due(r); if (t > now && t - now < 12 * HOUR) u.leg = t - now; } if (n.sent) u.sent = now; if (n.home && u.ending) u.freight = null; u.loaded = false; sp.save(); }
  catch (err) { if (gone(err) && (u.balks = (u.balks || 0) + 1) === TRIES && u.sent && b.command !== 'collect_resources') planner.decision('The freighter of the station jobs doesn’t obey: ' + short(err.message, 200), 'It was refused ' + TRIES + ' times'); throw err; }
  finally { sp.expire(['devices', 'supplies']); }
  delete u.balks; planner.note(text);
}

export const jobsView = (p, s, now) => { const u = p.jobs, n = nextStep(p, s, now), l = nextLoad(p, s, now); return { text: n.text, until: n.until || null, held: !!n.held, job: u.job ? { title: u.job.title, until: u.job.until } : null, station: u.station, done: (u.done || []).length, freight: l && !l.act ? l.text : null, freightUntil: (l && l.until) || null }; };
export function jobsStatus(p, s, now, time) {
  const u = p.jobs, v = jobsView(p, s, now), at = t => t ? ' until ' + time(t) : ''; return [upper(v.text) + at(v.until) + '.', ...(u.job ? ['Job: ' + goalText(u.job.goal) + (u.job.until ? ', deadline ' + time(u.job.until) : '') + '.'] : []), ...(v.freight ? [upper(v.freight) + at(v.freightUntil) + '.'] : []), ...((u.done || []).length ? ['Done: ' + u.done.map(x => '“' + x.title + '”').join(', ') + '.'] : []), ...(u.rank ? ['On the list of ' + u.station + ': ' + u.rank.mine + (u.rank.mine === 1 ? ' job' : ' jobs') + ', the best other has ' + u.rank.best + '.'] : []), ...((u.board || []).length ? ['On the board: ' + u.board.map(j => '“' + j.title + '” (' + goalText(j.goal) + ')').join(', ') + '.'] : [])].join('\n');
}
// “cancel station jobs”: a contract gets finished first, because giving it up costs reputation, and the freighter has to be fetched
export function callOff(planner, s) {
  const p = planner.p, u = p.jobs, f = [...s.devices, ...s.remote].find(d => code(d) === u.freight), out = f && starAt(f) === M.starOf(u.place); u.ending = true; if (u.job) { planner.sp.save(); return 'No new job gets taken. “' + u.job.title + '” is finished first, because giving it up costs reputation. Type “abandon the station job” to give it up.'; }
  if (out) { planner.sp.save(); return 'No job gets taken. Cargo Freighter ' + u.freight + ' is at ' + u.station + ' or on its way there, so ' + (u.name || 'its replicant') + ' still has to send it home from there.'; } if (!(f && f.cargo_used > 0)) p.jobs = null; planner.sp.save(); return 'The station jobs are called off.' + (p.jobs ? ' Cargo Freighter ' + u.freight + ' is unloaded again.' : '');
}
// “go on with the station jobs”: look at everything anew. A contract the plan did not understand gets read again.
export function goOn(planner) {
  const u = planner.p.jobs, j = u.job; Object.assign(u, { held: null, stats: null, board: null, no: {}, stumbled: 0 }); if (j && (!j.goal.kind || (j.goal.kind === 'courier' && !j.thing))) u.job = null; else if (j) Object.assign(j, { stage: 0, again: 0, scanned: null, asked: null }); planner.sp.save();
}
export async function abandon(planner) {
  const u = planner.p.jobs, j = u.job, sp = planner.sp; await sp.act('DELETE', '/jobs/' + j.id, {}, 'You gave the job up'); u.job = u.held = u.stats = u.board = null; (u.no ||= {})[j.id] = 'was given up'; sp.expire(['boards']); sp.save(); return '“' + j.title + '” is given up.';
}
