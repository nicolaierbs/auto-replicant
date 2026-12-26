// Orders “move observatory to …” and “look for new stars”: the Galactic Observatory searches where it stands, flies folded on a Surge Plate to another system, unfolds there and searches again. Then the order ends.
// Each star can only be searched from once, and only if few stars are known in the direction it looks. If the server refuses for that reason, that costs nothing, so it tries before the flight too.
import * as M from './dashboard/model.js';
import { nextStep as nextMove, moveHub, form, running } from './hub-move.js';

const TYPE = 'galactic_observatory', HOUR = 3600000, code = d => d.device_code;
export const observatory = (p, s) => [...s.devices, ...s.remote].find(d => p.observatory && p.observatory.hub ? code(d) === p.observatory.hub : d.device_type === TYPE);

// The direction with the fewest known stars in the half of the sky it faces, and among those the one that points furthest away from all of them. The server judges by that half too.
export function emptiest(own, others) {
  const l = others.map(o => ['x', 'y', 'z'].map(k => o[k] - own[k])).filter(v => Math.hypot(...v) > .01); if (!l.length) return null;
  const dot = (a, b) => a.reduce((n, x, i) => n + x * b[i], 0), sum = [0, 1, 2].map(i => l.reduce((n, v) => n + v[i], 0)); let best = null;
  for (let i = 0, n = 400; i < n; i++) { const y = 1 - 2 * (i + .5) / n, r = Math.sqrt(1 - y * y), w = i * 2.399963, v = [Math.cos(w) * r, y, Math.sin(w) * r], known = l.filter(x => dot(x, v) > 0).length, pull = dot(sum, v); if (!best || known < best.known || (known === best.known && pull < best.pull)) best = { known, pull, v }; }
  return { direction: best.v.map(x => Math.round(x * 1000) / 1000), known: best.known };
}

// What comes next, in the same form as for the System Hub: { text, act }, { text, search: star }, { text, finished } or only { text } while waiting
export function nextSearch(p, s, now) {
  const u = p.observatory, h = observatory(p, s); if (!h || h.travel || h.attached_to_device_code) return nextMove(p, s, now, u);
  const star = M.starOf(h.location), goal = M.starOf(u.goal), more = { hub: code(h) }, f = form(h, u, now);
  if (u.look) return now < u.look.until || /^prospect/.test(h.status || '') ? { ...more, text: 'looks for new stars from ' + u.look.star, dormant: star === goal } : { ...more, text: 'has finished looking', done: true };
  if (f === 'open' && !(u.searched || {})[star]) return { ...more, text: 'next: look for new stars from ' + star, search: star };
  if (f === 'open' && star === goal) return { ...more, text: 'is done', finished: true };
  if (star !== goal && !u.carrier && ![...s.devices, ...s.remote].some(d => /^(ftl_relay|system_hub)$/.test(d.device_type) && !d.travel && running(d) && M.starOf(d.location) === goal)) return { ...more, text: 'waits until ' + goal + ' has a running FTL Relay', dormant: true };
  return nextMove(p, s, now, u);
}

export async function runObservatory(planner, s, now) {
  const p = planner.p, u = p.observatory, sp = planner.sp; if (!u) return; const over = () => { u.finished = true; if (!u.borrowed) p.observatory = null; sp.save(); }; if (u.finished) return over();
  const n = nextSearch(p, s, now); if (n.hub) u.hub = n.hub; u.searched ??= {};
  if (n.done) {
    const { star, started } = u.look, e = sp.d.events.find(x => x.event === 'prospect.completed' && (!x.device_code || x.device_code === u.hub) && Date.parse(x.created_at) >= started - 5000), found = e ? (e.payload || {}).stars || [] : null;
    u.searched[star] = { found }; u.look = null; sp.expire(['stars']); sp.save();
    planner.decision('The Galactic Observatory ' + (found && found.length ? 'found ' + found.length + (found.length === 1 ? ' new star' : ' new stars') + ' from ' + star + ': ' + found.join(', ') + '. Type “scout” to visit them' : found ? 'found no new stars from ' + star : 'has finished looking from ' + star + '. Type “scout” to see whether new stars are listed'), 'You ordered the search'); return;
  }
  if (n.search) {
    if (now - (planner.movedAt[u.hub] || 0) < 9000) return; planner.movedAt[u.hub] = now;
    const r = await sp.get('/replicants/' + s.E.code + '/stars?per_page=50').catch(() => null), l = (r && r.stars) || [], own = l.find(x => x.designation === n.search), view = own && emptiest(own.position, l.filter(x => x !== own).map(x => x.position)); let refused;
    for (const direction of view ? [view.direction, null] : [null]) { // the default looks away from Sol
      try {
        const a = await sp.act('POST', '/devices/' + u.hub, { command: 'prospect', ...(direction ? { direction } : {}) }, 'You ordered the search for new stars' + (direction ? ', and in this direction ' + (view.known || 'no') + (view.known === 1 ? ' star is' : ' stars are') + ' known' : '')) || {};
        u.look = { star: n.search, direction, started: now, until: Date.parse(a.completes_at) || now + HOUR }; sp.save(); planner.note('The Galactic Observatory looks for new stars from ' + n.search); return;
      } catch (e) { if (!(e.status >= 400 && e.status < 500 && e.status !== 429)) throw e; refused = e; }
    }
    if (!/no new stars|already/i.test(refused.message) && n.search === M.starOf(u.goal)) throw refused; // some other obstacle: it tries again
    const d = refused.detail || {}; u.searched[n.search] = { refused: refused.message }; sp.save();
    planner.decision('The Galactic Observatory can’t find new stars from ' + n.search + ': ' + refused.message + (d.outward_neighbours >= 0 ? ' (' + d.outward_neighbours + ' known stars in that direction, ' + d.neighbours + ' in all, ' + d.expected + ' expected)' : ''), 'The server refused the search'); return;
  }
  if (n.finished) { planner.note('The Galactic Observatory stays at ' + u.goal + ', its order is done'); return over(); }
  await moveHub(planner, s, now, 'observatory', n);
}
