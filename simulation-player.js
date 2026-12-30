// Plays a simulation: what to do next in the virtual star cluster, worked out from what the server reports there. Asks nothing itself (simulate.js does), so it can be tested.
// The idea: settle at a dense belt, dig where most comes out, print Mining Drones as long as each still pays off, let Survey Drones look for the next site meanwhile, and move on once a belt runs dry.
// Salvage at the planets: each drone gets a twentieth of what the wreck once held every 40 s, and that is the only thing in there that doesn't run three times as fast (seen on 2026-12-30). So only a big wreck beats a good belt, but any beats a poor one.
// Everything else runs three times as fast there. Yields and cycles were measured outside on 2026-12-30: a cycle takes 66 s in a dense belt, 86 s in a moderate and 156 s in a sparse one.
import * as M from './dashboard/model.js';

export const SPEED = 3;
// What a refusal is remembered by: the command and, for a flight, where to
export const keyOf = b => [b.command, b.resource_type || b.device_type || b.destination].filter(Boolean).join(' ');
const YIELD = { scarce: 1, low: 3, moderate: 5, medium: 5, high: 7, rich: 9 }, CYCLE = { dense: 66, moderate: 86, sparse: 156 };
const SIZE = { structural: 160, silicates: 57, conductive: 43, carbon: 41, rares: 12, volatiles: 12 }; // times the yield: about what a fresh site holds, until a report says more
// What wrecks hold on average, by name (106 real ones, until 2026-12-30), until a report says more. CUT: seconds per cycle there, PART: into how many cycles a resource is split.
export const WRECKS = { 'Orbital Debris Field': { conductive: 99, structural: 149 }, 'Abandoned Habitat Module': { carbon: 121, structural: 243, volatiles: 97 }, 'Mineral Deposit': { silicates: 127, structural: 191 }, 'Crashed Vessel': { carbon: 84, conductive: 168, structural: 253 }, 'Signal Beacon Cluster': { carbon: 20, conductive: 50, rares: 140, volatiles: 70 }, 'Ejected Instrument Package': { rares: 145, silicates: 30, volatiles: 80 }, 'Dormant Relay Station': { conductive: 60, rares: 135, structural: 30, volatiles: 70 }, 'Alien Artifact': { rares: 315, silicates: 236 }, 'Crashed Survey Probe': { conductive: 40, rares: 150, volatiles: 75 }, 'Derelict Survey Probe': { conductive: 199, rares: 60, silicates: 149 }, 'Abandoned Research Station': { conductive: 341, rares: 136, silicates: 272 }, 'Power Core Remnant': { conductive: 258, rares: 137, volatiles: 103 } };
const CUT = 40, PART = 20, HOP = 15, VIEW = 160;
// STAY: cycles a drone stays with what it digs, because each change costs the one it has started. FINE: which resources of a belt count as good, as a share of its best one. BETTER: how much more a wreck must bring than the belt before a drone leaves for it. FIRM: seconds a decision for a print holds. ENOUGH: below that no planet gets scanned any more.
const STAY = 4, FINE = .6, BETTER = 1.5, FIRM = 600, ENOUGH = 300;
const GOOD = 0.075, LOOK = 3, SITES = 5, FOUND = 900, SEARCHERS = 4, MOVE = 200, AHEAD = 300, PAUSE = 45000, code = d => d.device_code, sum = o => Object.values(o).reduce((a, b) => a + b, 0);

// What a scenario asks for. mined: everything ever mined counts, also what gets printed away. stock: what lies around everywhere. pile: what lies at the best single place.
// terraform: a planet to be changed, terraform-player.js plays that one.
export function kindOf(o) {
  const t = [o.code, o.name, o.description].join(' '); return /terraform/i.test(t) ? 'terraform' : /gatherer|single (?:location|place)|one (?:location|place)/i.test(t) ? 'pile' : /resource[_ ]hunter|accumulate|across/i.test(t) ? 'stock' : 'mined';
}
export const worth = b => { const l = M.RES.map(r => YIELD[(b.resources || {})[r]] || 0).sort((x, y) => y - x); return (l[0] + l[1] + l[2]) / 3 / (CYCLE[b.density] || 100); };
// What the open sites still hold per resource. The server gives percentages, a report the totals.
export function left(belt, sites, totals) {
  return Object.fromEntries(M.RES.map(r => [r, (sites || []).reduce((a, x) => a + ((x.resources_remaining_pct || {})[r] || 0) / 100 * ((totals[x.designation] || {})[r] ?? SIZE[r] * (YIELD[(belt.resources || {})[r]] || 0)), 0)]));
}
export function progress(k) { const l = Object.values(k.stock).map(M.total), all = l.reduce((a, b) => a + b, 0); return k.kind === 'pile' ? Math.max(0, ...l) : k.kind === 'stock' ? all : all + k.spent; }
const far = (a, b) => a && b ? Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) : 1e6;
// Stars worth a look. Not every one on the list can be reached: seen on 2026-12-30, “Unknown star designation” for all of them.
const unseen = k => k.stars.filter(x => !k.maps[x.star] && !(k.lost || []).includes(x.star));
// The planets around a star that have been looked at: k.bodies is { place: { scanned, sites: [{ id, name, pct }] } }
const bodies = (k, star) => Object.entries(k.bodies || {}).filter(([at]) => M.starOf(at) === star);
export function wrecks(k, star, now) {
  return bodies(k, star).flatMap(([at, b]) => b.sites.flatMap(x => Object.entries(x.pct || {}).filter(([r, n]) => n > 0 && !((k.dry[at + ' ' + r] || 0) > now)).map(([r, n]) => { const full = (k.totals[x.id] || {})[r] ?? (WRECKS[x.name] || {})[r] ?? 100; return { at, id: x.id, r, per: Math.max(1, full / PART), rest: full * n / 100, alone: b.sites.length === 1 }; })));
}
const belts = k => Object.entries(k.maps).flatMap(([star, m]) => m.belts.map(b => ({ ...b, star })));

// One round. k is the memory of the run and remembers the camp, v what the server just reported: { now, devices, sites, costs, times }. Returns { text, acts }, each act { path, body, text } and in the right order.
export function nextMoves(k, v) {
  const { now, devices, costs, times } = v, acts = [], ship = devices.find(d => code(d) === k.ship); if (!ship) return { text: 'waits for the vessel', acts };
  const rep = '/replicants/' + k.who, refused = (c, what) => ((k.no || {})[c + ' ' + what] || {}).until > now, add = (path, body, text, more = {}) => { if (refused(path, keyOf(body))) return false; acts.push({ path, body, text, ...more }); return true; }, tell = (d, body, text) => add('/devices/' + code(d), body, text);
  const here = ship.travel ? null : ship.location, star = M.starOf(here), printing = !!ship.printing || (ship.print_queue || []).length > 0, digs = !!ship.mining || /^mining/.test(ship.status || ''), dug = (ship.mining || {}).resource_type || (/\((\w+)\)/.exec(ship.status || '') || [])[1] || (digs ? k.dug : null);
  const drones = devices.filter(d => /^(mining|survey)_drone$/.test(d.device_type)), aboard = drones.filter(d => d.stowed_in_device_code), loose = drones.filter(d => !d.stowed_in_device_code), idle = d => !d.travel && !d.mining && !d.tracking_site && !d.scan && !d.search && /^(idle|deployed|stationary)?$/.test(d.status || '');
  const fly = (to, text) => { if (digs) add(rep + '/mine', {}, 'the vessel stops mining', { method: 'DELETE' }); add(rep + '/travel', { destination: to }, text); };
  // Everything in this system comes aboard before the vessel leaves for another one. What finds no room keeps mining here.
  const pack = to => {
    const free = (ship.stow_capacity || 10) - Math.max(ship.stow_used || 0, devices.filter(d => d.stowed_in_device_code === k.ship).length), l = loose.filter(d => !d.travel && M.starOf(d.location) === star && d.location === here && !refused('/devices/' + code(d), keyOf({ command: 'stow' }))).sort((a, b) => (b.device_type === 'survey_drone') - (a.device_type === 'survey_drone')).filter((d, i, all) => d.device_type === 'survey_drone' ? all.filter(x => x.device_type === 'survey_drone').indexOf(d) < 2 : true).slice(0, Math.max(0, free));
    for (const d of l) idle(d) ? tell(d, { command: 'stow', target: k.ship }, 'comes aboard') : tell(d, { command: 'deactivate' }, 'stops, the vessel moves on');
    if (!l.length) fly(to, 'flies to ' + to); return { text: l.length ? 'packs up for ' + to : 'flies to ' + to, acts };
  };
  if (ship.travel) return { text: 'is on its way to ' + (ship.travel.final_destination || ship.travel.destination), acts };
  if (!here) return { text: 'waits for the vessel', acts };
  if (!k.maps[star]) { add(rep + '/scan', {}, 'scans ' + star, { scan: star }); return { text: 'scans ' + star, acts }; }
  if (!k.camp) { // where to dig: a good belt that is known, otherwise look at the next star, and after a few of them take the best
    const open = unseen(k), pos = (k.stars.find(x => x.star === star) || {}).pos, fresh = belts(k).filter(b => !k.used.includes(b.at)).sort((a, b) => worth(b) - worth(a)), next = open.sort((a, b) => far(pos, a.pos) - far(pos, b.pos))[0];
    const best = fresh[0], pick = best && (worth(best) >= GOOD || !next || Object.keys(k.maps).length >= LOOK + k.used.length) ? best : null;
    if (pick) k.camp = pick.at; else if (next) return printing ? { text: 'finishes a print, then flies to ' + next.star, acts } : pack(next.star); else k.camp = (belts(k).sort((a, b) => worth(b) - worth(a))[0] || {}).at || null;
    if (!k.camp) return { text: 'finds no asteroid belt', acts };
  }
  const base = M.starOf(k.camp), belt = belts(k).find(b => b.at === k.camp); if (star !== base) return printing ? { text: 'finishes a print, then flies to ' + k.camp, acts } : pack(k.camp);
  const cut = CUT, wreck = k.kind === 'pile' ? [] : wrecks(k, base, now), goes = d => (d.travel || {}).final_destination || (d.travel || {}).destination || d.location, crew = loose.filter(d => d.device_type === 'mining_drone' && M.starOf(goes(d)) === base), away = crew.filter(d => goes(d) !== k.camp).map(d => ({ d, at: goes(d), r: d.mining ? d.mining.resource_type : null })), rich = r => YIELD[(belt.resources || {})[r]] || 0, known = left(belt, v.sites || [], k.totals);
  const plain = Math.max(...M.RES.map(r => (k.dry[k.camp + ' ' + r] || 0) > now || !(known[r] > 0) ? 0 : rich(r))) / ((CYCLE[belt.density] || 100) / SPEED); // what a drone gets per second at the belt
  // The best wreck for a drone: what it brings there within the next few minutes, flight included, shared with those that are there already
  const lure = from => wreck.map(x => { const n = away.filter(a => a.at === x.at && (a.r === x.r || !a.r)).length, time = VIEW - (from === x.at ? 0 : HOP); return { ...x, gain: x.per / cut * Math.min(time, x.rest / x.per * cut / (n + 1)) / VIEW }; }).sort((a, b) => b.gain - a.gain)[0];
  const set = (d, x) => { const m = { d, at: x.at, r: d.location === x.at ? x.r : null }; if (d.location === x.at ? !tell(d, { command: 'start_mining', resource_type: x.r, ...(x.alone ? {} : { target: x.id }) }, 'mines ' + M.RES_NAME[x.r] + ' at ' + x.at) : !tell(d, { command: 'travel', destination: x.at }, 'flies to the salvage at ' + x.at)) return false; const i = away.findIndex(a => a.d === d); if (i >= 0) away.splice(i, 1); away.push(m); return true; };
  for (const d of crew) if (idle(d) && (d.location !== k.camp || wreck.length)) { const i = away.findIndex(a => a.d === d); if (i >= 0) away.splice(i, 1); const x = lure(d.location); if (x && x.gain > plain * (d.location === k.camp ? 1 : .8) && set(d, x)) { d.sent = true; continue; } if (d.location !== k.camp && tell(d, { command: 'travel', destination: k.camp }, 'flies to the belt')) d.sent = true; }
  const unknown = () => bodies(k, base).filter(([at, b]) => !b.scanned && !loose.some(d => d.device_type === 'survey_drone' && goes(d) === at)).map(([at]) => at), looks = k.kind !== 'pile' && k.target - progress(k) > ENOUGH;
  for (const d of loose) if (d.device_type === 'survey_drone' && idle(d) && M.starOf(d.location) === base) {
    const b = (k.bodies || {})[d.location]; if (looks && b && !b.scanned && tell(d, { command: 'scan' }, 'scans ' + d.location)) { d.sent = true; continue; }
    if (d.location !== k.camp && tell(d, { command: 'travel', destination: k.camp }, 'flies to the belt')) d.sent = true;
  }
  if (here !== k.camp && k.bodies) for (const d of aboard) tell(d, { command: 'deploy' }, 'is set down at ' + here); // from here each flies where it is needed
  if (here !== k.camp) { if (!printing) fly(k.camp, 'flies to ' + k.camp); return { text: 'moves to ' + k.camp, acts }; }

  for (const d of aboard) tell(d, { command: 'deploy' }, 'is set down at ' + k.camp);
  const at = loose.filter(d => d.location === k.camp && !d.travel && !d.sent), miners = at.filter(d => d.device_type === 'mining_drone').map(d => ({ d, r: d.mining ? d.mining.resource_type : null })), surveys = at.filter(d => d.device_type === 'survey_drone'), sites = v.sites || [];
  const cycle = (CYCLE[belt.density] || 100) / SPEED, stay = Math.max(PAUSE, STAY * cycle * 1000), y = r => YIELD[(belt.resources || {})[r]] || 0, on = r => miners.filter(m => m.r === r).length + (digs && dug === r ? 1 : 0), dry = r => (k.dry[k.camp + ' ' + r] || 0) > now;
  const rest = left(belt, sites, k.totals); for (const r of M.RES) if (dry(r)) rest[r] = 0; const fine = Math.max(3, FINE * Math.max(...M.RES.map(y))), plenty = sum(Object.fromEntries(M.RES.map(r => [r, y(r) >= 3 ? rest[r] : 0]))), prime = sum(Object.fromEntries(M.RES.map(r => [r, y(r) >= fine ? rest[r] : 0]))), stock = k.stock[k.camp] || {};
  const done = progress(k), miss = Math.max(0, k.target - done), speed = Math.max(.05, sum(Object.fromEntries(miners.map((m, i) => [i, (m.r ? y(m.r) : 5) / cycle]))) + away.length * .2), eta = miss / speed, searching = surveys.filter(d => /^search/.test(d.status || '')), tracking = surveys.filter(d => d.tracking_site);
  // What the vessel prints next: a Survey Drone if the sites won't last until it has found another one, otherwise a Mining Drone, both only while they still pay off
  const best = Math.max(...M.RES.map(r => rest[r] > 0 ? y(r) : 0), 3) / cycle, lasts = prime + FOUND * searching.length + sum(Object.fromEntries(wreck.map((x, i) => [i, x.rest]))), all = drones.filter(d => d.device_type === 'survey_drone').length, long = t => (times[t] || 600) / SPEED, price = t => sum(costs[t] || {});
  // Where a belt has little of what a print needs, digging that up costs more than the new drone brings
  const top = best * cycle, dig = t => { const l = M.shortfall(costs[t], stock), n = r => l[r] / y(r); return Object.keys(l).some(r => !y(r) || !rest[r]) ? null : { time: sum(Object.fromEntries(Object.keys(l).map(r => [r, n(r)]))) * cycle / (miners.length + 1), lost: sum(Object.fromEntries(Object.keys(l).map(r => [r, n(r) * Math.max(0, top - y(r))]))) }; };
  const soonest = miss / Math.max(speed, .85 * best * (crew.length + 1)); // how long the rest takes at most if everyone digs up what gives most: digging slowly for a print must not make the print look worthwhile
  const pays = t => { const x = costs[t] && dig(t); if (!x) return false; return t === 'survey_drone' ? eta > long(t) + x.time + 240 : best * (soonest - long(t) - x.time) > x.lost + (k.kind === 'mined' ? 2 * top : price(t) * 1.2); };
  const pick = () => [all < Math.min(SEARCHERS, 1 + Math.ceil(miss / 1500)) && lasts < miss * 1.1 && prime + FOUND * searching.length < speed * (long('survey_drone') + (dig('survey_drone') || { time: 0 }).time + AHEAD) && pays('survey_drone') ? 'survey_drone' : null, pays('mining_drone') ? 'mining_drone' : null].find(Boolean) || null;
  // A decision for a print holds for a while: changing one's mind every few seconds sent the drones back and forth, and each time a started cycle was lost
  const had = k.next && now - k.next.t < (k.next.type ? FIRM : 60) * 1000 && (!k.next.type || dig(k.next.type)) ? k.next : null, lost = !had && k.next && k.next.type && now - k.next.t < FIRM * 1000, type = had ? had.type : lost ? null : pick(); if (!had) k.next = { type, t: now }; // lost: something for it can't be dug up any more, so nothing gets printed for a minute
  const need = type ? M.shortfall(costs[type], stock) : {};
  // Mining Drones: first what the next print lacks, so that everything for it is there at the same time, then whatever gives most and lasts. Work is counted in cycles of one drone.
  const work = r => rest[r] > 0 && y(r) ? Math.ceil((need[r] || 0) / y(r)) : 0, hands = miners.length + (printing ? 0 : 1), ends = printing ? Date.parse((ship.printing || {}).completes_at) - now || 0 : 0, share = Math.max(1, sum(Object.fromEntries(M.RES.map(r => [r, work(r)]))) / Math.max(1, hands), ends / 1000 / cycle), short = (r, n = on(r)) => work(r) - n * share; // whole cycles, so that a single missing unit gets a drone too
  const choose = () => {
    const open = M.RES.filter(r => y(r) > 0 && rest[r] > on(r) * y(r)); if (!open.length) return null;
    return open.filter(r => short(r) > .3).sort((a, b) => short(b) - short(a))[0] || open.sort((a, b) => y(b) * Math.min(1, rest[b] / ((on(b) + 1) * y(b) * 6)) - y(a) * Math.min(1, rest[a] / ((on(a) + 1) * y(a) * 6)))[0];
  };
  for (const m of miners) if (!m.r && idle(m.d)) { const r = choose(); if (r && tell(m.d, { command: 'start_mining', resource_type: r }, 'mines ' + M.RES_NAME[r])) { m.r = r; k.turned[code(m.d)] = now; } }
  for (const m of miners) { // one that digs up little moves on to more, and one that isn’t needed where it is goes for what the next print still lacks
    if (!m.d.mining || now - (k.turned[code(m.d)] || 0) < stay) continue; const r = choose(), spare = short(m.r, on(m.r) - 1) <= .3, lacks = r && short(r) > .3 && spare, more = r && y(r) >= 2 * y(m.r) && spare && rest[r] > 6 * y(r); if (!r || r === m.r || !(lacks || more)) continue;
    if (tell(m.d, { command: 'retarget', resource_type: r }, 'now mines ' + M.RES_NAME[r])) { k.turned[code(m.d)] = now; m.r = r; }
  }
  // Drones at the belt leave for a wreck that was found meanwhile, if it brings clearly more and nothing for the next print depends on them
  if (wreck.length) for (const m of miners) if (m.d.mining && now - (k.turned[code(m.d)] || 0) >= PAUSE && short(m.r, on(m.r) - 1) <= .3) { const x = lure(k.camp); if (x && x.gain > Math.max(BETTER * y(m.r) / cycle, plain * 1.1) && tell(m.d, { command: 'deactivate' }, 'leaves for the salvage at ' + x.at)) { k.turned[code(m.d)] = now; away.push({ d: m.d, at: x.at, r: x.r }); m.r = null; } }
  // Survey Drones: each keeps the site it found open, so it is only free again once that one is empty
  const poor = q => { const x = sites.find(z => z.designation === q); return !!x && !M.RES.some(r => y(r) >= fine && ((x.resources_remaining_pct || {})[r] || 0) > 0); };
  const empty = q => { const x = sites.find(z => z.designation === q); return !!v.sites && (!x || !sum(Object.fromEntries(M.RES.map(r => [r, y(r) >= 3 ? (x.resources_remaining_pct || {})[r] || 0 : 0])))); };
  for (const d of tracking) if (now - (k.turned[code(d)] || 0) > PAUSE && empty(d.tracking_site)) { tell(d, { command: 'deactivate' }, 'lets go of an empty site'); k.turned[code(d)] = now; }
  const hunts = k.hunts ||= {}, hunt = (420 + 240 * (hunts[k.camp] || 0)) / SPEED; // each search takes longer than the one before (measured outside)
  if (!searching.length && !surveys.some(idle) && miss > speed * hunt && prime < speed * hunt) { const d = tracking.find(x => now - (k.turned[code(x)] || 0) > PAUSE && poor(x.tracking_site)); if (d && tell(d, { command: 'deactivate' }, 'gives up a site with little left')) k.turned[code(d)] = now; }
  if (lasts < miss * 1.6) for (const d of surveys.filter(idle).slice(0, Math.max(0, SITES - sites.length - searching.length))) if (tell(d, { command: 'search' }, 'looks for a new site')) { k.turned[code(d)] = now; hunts[k.camp] = (hunts[k.camp] || 0) + 1; d.sent = true; }
  if (looks) for (const d of surveys) if (idle(d) && !d.sent) { const to = unknown().find(x => !surveys.some(o => o.sent === x)); if (to && tell(d, { command: 'travel', destination: to }, 'flies to ' + to)) d.sent = to; } // whoever the belt doesn't need looks for wrecks at the planets
  // The vessel prints, and digs as long as it has nothing to print
  // A belt that is mined out is only left if the next site takes longer than the move, and hardly ever for a poorer one
  const wait = Math.min(...searching.map(d => (Date.parse((d.scan || d.search || {}).completes_at) - now) / 1000 || 0), surveys.some(idle) ? hunt : Infinity), gain = Math.max(unseen(k).length ? GOOD : 0, ...belts(k).filter(b => b.at !== k.camp && !k.used.includes(b.at)).map(worth)) / worth(belt);
  const over = k.kind !== 'pile' && miss > 150 && !away.length && !!v.sites && plenty < Math.max(20, miners.length * 5) && gain > 0 && wait > (gain >= .6 ? MOVE : MOVE * 6);
  if (over) { if (printing) return { text: k.camp + ' is mined out, one more print, then on to the next belt', acts }; k.used.push(k.camp); k.camp = null; return { text: 'moves on, ' + base + ' is mined out', acts }; }
  if (!printing) {
    if (type && !Object.keys(M.shortfall(costs[type], stock)).length) { if (digs) add(rep + '/mine', {}, 'the vessel stops mining', { method: 'DELETE' }); add(rep + '/print', { device_type: type }, 'prints a ' + M.typeName(type), { print: type }); k.next = null; }
    else { const r = choose(); if (digs && r && r !== dug && now - (k.turned.ship || 0) >= stay && short(dug, on(dug) - 1) <= .3 && (short(r) > .3 || y(r) >= 2 * y(dug))) { k.turned.ship = now; add(rep + '/mine', {}, 'the vessel stops mining', { method: 'DELETE' }); } // it starts again with the next round
      else if (!digs && r && add(rep + '/mine', { resource_type: r }, 'the vessel mines ' + M.RES_NAME[r])) { k.dug = r; k.turned.ship = now; } }
  }
  return { text: Math.floor(done).toLocaleString('en-US') + ' of ' + k.target.toLocaleString('en-US') + ' with ' + crew.length + (crew.length === 1 ? ' Mining Drone' : ' Mining Drones') + ' at ' + k.camp + (away.length ? ', ' + away.length + ' of them at salvage' : ''), acts };
}
