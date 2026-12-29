// Orders “move observatory to …” and “look for new stars”: the Galactic Observatory searches where it stands, flies folded on a Surge Plate to another system, unfolds there and searches again. Then the order ends.
// Each star can only be searched from once, and only if few stars are known in the direction it looks. If the server refuses for that reason, that costs nothing, so it tries before the flight too.
// Automation “auto observatory”: whenever it has nothing to do, it goes to the foothold with the emptiest sky and searches there, until it has searched from all of them (redeploy).
import * as M from './dashboard/model.js';
import { nextStep as nextMove, moveHub, form, running, resolvePoint } from './hub-move.js';
import { orders } from './delivery.js';

const TYPE = 'galactic_observatory', MIN = 60000, HOUR = 3600000, NEAR = 40, code = d => d.device_code;
const SIGHT = 10; // light years: every star found so far was within 9.9 of the Observatory
const DENSE = 8; // the guide's example expects 16.8 stars in that sphere, so about 8 in the half it looks at. With as many known, nothing new is to be found
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const observatory = (p, s) => [...s.devices, ...s.remote].find(d => p.observatory && p.observatory.hub ? code(d) === p.observatory.hub : d.device_type === TYPE);

// The direction with the fewest known stars in the half of the sky it faces, and among those the one that points furthest away from all of them. The server judges by that half too.
export function emptiest(own, others, counted = others) {
  const from = o => o.map(q => ['x', 'y', 'z'].map(k => q[k] - own[k])).filter(v => Math.hypot(...v) > .01), l = from(others), c = from(counted); if (!l.length) return null;
  const dot = (a, b) => a.reduce((n, x, i) => n + x * b[i], 0), sum = [0, 1, 2].map(i => l.reduce((n, v) => n + v[i], 0)); let best = null;
  for (let i = 0, n = 400; i < n; i++) { const y = 1 - 2 * (i + .5) / n, r = Math.sqrt(1 - y * y), w = i * 2.399963, v = [Math.cos(w) * r, y, Math.sin(w) * r], known = c.filter(x => dot(x, v) > 0).length, pull = dot(sum, v); if (!best || known < best.known || (known === best.known && pull < best.pull)) best = { known, pull, v }; }
  return { direction: best.v.map(x => Math.round(x * 1000) / 1000), known: best.known };
}

// All stars whose position is in memory: the newest star list wins, and what a scan has shown completes it. After trips to Sol or along the trail some are thousands of light years away.
export function knownStars(responses) {
  const l = new Map(), entries = Object.entries(responses);
  for (const [, a] of entries.filter(([k, a]) => /^\/replicants\/\w+\/stars\b/.test(k) && a.data && a.data.stars).sort((x, y) => x[1].t - y[1].t)) for (const x of a.data.stars) if (x.position) l.set(x.designation, { star: x.designation, position: x.position, color: x.color, type: x.spectral_type, explored: !!x.explored });
  for (const [k, a] of entries) {
    const n = (k.match(/^\/locations\/([^/-]+)$/) || [])[1], d = a.data; if (!n || !d || !d.system_scanned || !(d.star || {}).position) continue;
    l.set(n, { star: n, position: d.star.position, color: d.star.color, type: d.star.spectral_type, explored: true, planets: (d.planets || []).length, belt: M.stations(d).some(q => q.belt), life: !!d.life_detected });
  }
  return l;
}
// Where to look from this star: known counts the stars in sight on that side, all those around it. Among equally empty sides the one that points away from everything known nearby wins.
// Positions never change, so the result holds until another star becomes known.
const skies = new Map();
export function sky(star, stars) {
  const own = stars.get(star); if (!own) return null; const { x, y, z } = own.position, key = [x, y, z, stars.size].join(); if (skies.has(key)) return skies.get(key); if (skies.size > 500) skies.clear(); const around = [...stars.values()].filter(x => x !== own && distance(x.position, own.position) <= NEAR).map(x => x.position), close = around.filter(x => distance(x, own.position) <= SIGHT);
  const v = emptiest(own.position, around, close), out = v && { ...v, all: close.length }; skies.set(key, out); return out;
}
// The star list only names the stars around a replicant, so it takes one whose vessel is close by. The vessel of the plan may be on the trail, 28,000 light years away.
export async function lookAround(sp, s, star) {
  const able = e => !e.rep.travel && e.rep.location && (!e.host || /_vessel$/.test(e.host.device_type)), known = knownStars(sp.d.responses), at = x => (known.get(M.starOf(x)) || {}).position, here = at(star), close = e => { const x = at(e.rep.location); return M.starOf(e.rep.location) === star || (x && here && distance(x, here) <= NEAR); };
  const e = s.all.find(x => able(x) && close(x)); if (e) await sp.get('/replicants/' + e.code + '/stars?per_page=50').catch(() => null); return knownStars(sp.d.responses);
}

// What comes next, in the same form as for the System Hub: { text, act }, { text, search: star }, { text, finished } or only { text } while waiting
export function nextSearch(p, s, now) {
  const u = p.observatory, h = observatory(p, s); if (!h || h.travel || h.attached_to_device_code) return nextMove(p, s, now, u);
  const star = M.starOf(h.location), goal = M.starOf(u.goal), more = { hub: code(h) }, f = form(h, u, now);
  if (u.look) return now < u.look.until || /^prospect/.test(h.status || '') ? { ...more, text: 'looks for new stars from ' + u.look.star, dormant: star === goal } : { ...more, text: 'has finished looking', done: true };
  if (f === 'open' && !(u.searched || {})[star]) return { ...more, text: 'next: look for new stars from ' + star, search: star };
  if (f === 'open' && star === goal) return { ...more, text: 'is done', finished: true };
  if (star !== goal && !u.carrier && ![...s.devices, ...s.remote].some(d => /^(ftl_relay|system_hub)$/.test(d.device_type) && !d.travel && running(d) && M.starOf(d.location) === goal)) return { ...more, text: 'waits until ' + goal + ' has a running FTL Relay', dormant: true };
  // Nobody waits for the automation, but an asteroid does not wait either: with less than three hours left the Propulsors get the Surge Plate first
  const hurry = u.auto && f === 'compact' && orders(p).find(a => a.what === 'propulsor' && a.until - now < 3 * HOUR && Object.values(a.open).some(n => n > 0)); if (hurry) return { ...more, text: 'is folded and waits until the Propulsors for ' + hurry.goal + ' are on their way', dormant: true, carrier: null };
  return nextMove(p, s, now, u);
}

// --- Automation ---
export const watch = (p, star, x, now) => { (p.watched ??= {})[star] = { t: now, ...x }; };
// Footholds it has not searched from yet and whose sky is empty enough, the emptiest first. One that an asteroid is about to hit comes last.
export function posts(p, s, stars) {
  const reach = new Set([...s.devices, ...s.remote].filter(d => /^(ftl_relay|system_hub)$/.test(d.device_type) && !d.travel && d.location && running(d)).map(d => M.starOf(d.location))), hit = new Set([p.divert, ...(p.diverts || [])].filter(Boolean).map(k => k.star));
  return [...reach].filter(x => !(p.watched || {})[x]).map(star => ({ star, ...sky(star, stars) })).filter(x => x.known < DENSE).sort((a, b) => hit.has(a.star) - hit.has(b.star) || a.known - b.known || a.all - b.all || (a.star < b.star ? -1 : 1));
}
const atRest = d => !!d && /^(idle|compacted)/.test(d.status || '') && !d.travel && !!d.location && !d.attached_to_device_code && !d.stowed_in_device_code;
export function idleStatus(p, s, sp) {
  const h = observatory({}, s); if (!h || (p.observatory && !p.observatory.finished)) return null; const [next] = posts(p, s, knownStars(sp.d.responses));
  return !p.auto.observatory ? 'has nothing to do' : next ? next.star + ' is next' : 'has searched from every foothold with an empty sky, the next foothold gives it a new one';
}
export async function redeploy(planner, s, now) {
  const p = planner.p, sp = planner.sp, h = s.devices.find(d => d.device_type === TYPE); if (p.observatory || !atRest(h)) { planner.watchIdle = null; return; }
  if (now - (planner.watchIdle ??= now) < 2 * MIN) return; const here = M.starOf(h.location), stars = await lookAround(sp, s, here), fresh = !(p.watched || {})[here], [next] = posts(p, s, stars); if (!fresh && !next) return;
  const star = fresh ? here : next.star, goal = fresh ? h.location : await resolvePoint(sp, s, star); if (!goal) return; planner.watchIdle = null;
  p.observatory = { kind: TYPE, goal, hub: code(h), searched: fresh ? {} : { [here]: p.watched[here] }, since: now, auto: true }; sp.save();
  planner.decision(fresh ? 'The Galactic Observatory will look for new stars from ' + star : 'The Galactic Observatory moves to ' + goal + ' to look for new stars there', fresh ? 'It was idle and has not searched from there yet' : 'It was idle, and ' + (next.known ? 'only ' + next.known : 'no') + (next.known === 1 ? ' star is' : ' stars are') + ' known on the emptiest side of ' + star, 'auto observatory');
}

export async function runObservatory(planner, s, now) {
  const p = planner.p, u = p.observatory, sp = planner.sp; if (!u) return; const over = () => { u.finished = true; if (!u.borrowed) p.observatory = null; sp.save(); }; if (u.finished) return over();
  const n = nextSearch(p, s, now), why = u.auto ? 'It was idle' : 'You ordered the search'; if (n.hub) u.hub = n.hub; u.searched ??= {};
  if (n.done) {
    const { star, started } = u.look, e = sp.d.events.find(x => x.event === 'prospect.completed' && (!x.device_code || x.device_code === u.hub) && Date.parse(x.created_at) >= started - 5000), found = e ? (e.payload || {}).stars || [] : null;
    u.searched[star] = { found }; watch(p, star, { found: found ? found.length : null }, now); u.look = null; sp.expire(['stars']); sp.save();
    planner.decision('The Galactic Observatory ' + (found && found.length ? 'found ' + found.length + (found.length === 1 ? ' new star' : ' new stars') + ' from ' + star + ': ' + found.join(', ') + (p.auto.footholds ? '. The next vessel that is free scouts them' : '. Type “scout” to visit them') : found ? 'found no new stars from ' + star : 'has finished looking from ' + star + '. Type “scout” to see whether new stars are listed'), why); return;
  }
  if (n.search) {
    if (now - (planner.movedAt[u.hub] || 0) < 9000) return; planner.movedAt[u.hub] = now;
    const view = sky(n.search, await lookAround(sp, s, n.search)); let refused;
    for (const direction of view ? [view.direction, null] : [null]) { // the default looks away from Sol
      try {
        const a = await sp.act('POST', '/devices/' + u.hub, { command: 'prospect', ...(direction ? { direction } : {}) }, why + (u.auto ? '' : ' for new stars') + (direction ? ', and in this direction ' + (view.known || 'no') + (view.known === 1 ? ' star is' : ' stars are') + ' known within ' + SIGHT + ' light years' : '')) || {};
        u.look = { star: n.search, direction, started: now, until: Date.parse(a.completes_at) || now + HOUR }; sp.save(); planner.note('The Galactic Observatory looks for new stars from ' + n.search); return;
      } catch (e) { if (!(e.status >= 400 && e.status < 500 && e.status !== 429)) throw e; refused = e; }
    }
    if (!/no new stars|already/i.test(refused.message) && n.search === M.starOf(u.goal)) throw refused; // some other obstacle: it tries again
    const d = refused.detail || {}; u.searched[n.search] = { refused: refused.message }; watch(p, n.search, { refused: refused.message }, now); sp.save();
    planner.decision('The Galactic Observatory can’t find new stars from ' + n.search + ': ' + refused.message + (d.outward_neighbours >= 0 ? ' (' + d.outward_neighbours + ' known stars in that direction, ' + d.neighbours + ' in all, ' + d.expected + ' expected)' : ''), 'The server refused the search'); return;
  }
  if (n.finished) { if (!u.auto) planner.note('The Galactic Observatory stays at ' + u.goal + ', its order is done'); return over(); }
  await moveHub(planner, s, now, 'observatory', n);
}
