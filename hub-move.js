// Order “move hub to …”: takes the System Hub to an L4 or L5 point, in another star system too, and switches it on there. Then the order ends.
// Between stars that means: compact, attach to a Surge Plate, fly there, detach, unfurl. A System Ward there is switched off only right before switching the hub on, the server does not allow both together.
// A Galactic Observatory flies the same way (observatory.js); its order names its kind.
// If a replicant is still to be copied into the hub, the order waits for it. Every step follows what the server reports, so it survives restarts and lost replies.
import * as M from './dashboard/model.js';
import { isTransporter } from './transport.js';

const can = (d, ...f) => f.every(x => (d.features || []).includes(x)), code = d => d.device_code, name = d => M.typeName(d.device_type) + ' ' + code(d);
export const running = d => /^(activ|relay|operat|online)/.test(d.status || '');
export const wardsAt = (s, star) => [...s.devices, ...s.remote].filter(d => d.device_type === 'system_ward' && d.status === 'warding' && M.starOf(d.location) === star);
// Compact, open or changing. If the server calls it something unexpected, what was last ordered and accepted counts.
export const form = (d, u, now) => /^(compacting|unfurling)/.test(d.status || '') ? 'changing' : d.compacted === true || /^compacted/.test(d.status || '') ? 'compact' : now < (u.until || 0) ? 'changing' : u.form || 'open';

// What comes next: { text, act: [device, command, message] }, or only { text } while waiting. dormant: it depends on something that does not exist yet.
export function nextStep(p, s, now, u = p.hubMove) {
  const rest = [p.hubMove, ...(p.observatories || [])].filter(x => x && x !== u), hub = !u.kind, type = u.kind || 'system_hub', what = M.typeName(type), it = hub ? 'the hub' : 'the Observatory', all = [...s.devices, ...s.remote], lookup = c => all.find(d => code(d) === c), h = u.hub ? lookup(u.hub) : all.find(d => d.device_type === type && (!hub || !running(d)) && !rest.some(x => x.hub === code(d))), clone = hub && p.clone && (!p.clone.goal || !h || p.clone.goal === code(h)), who = s.E.rep.name;
  if (!h) return u.hub ? { text: 'waits until ' + what + ' ' + u.hub + ' is in contact again' } : { text: 'waits until it is printed' + (clone ? ' and ' + who + ' is copied into it' : ''), dormant: true };
  const f = form(h, u, now), star = M.starOf(u.goal), t = h.attached_to_device_code && lookup(h.attached_to_device_code), launch = (d, x, text, more) => ({ hub: code(h), text: 'next: ' + text, act: [code(d), x, text], ...more }), pause = (text, more) => ({ hub: code(h), text, ...more });
  if (clone && f !== 'compact') return { text: 'waits until ' + who + ' is copied into it', dormant: true }; // while compact it takes nobody in, so that only works at the destination
  if (h.travel || (t && t.travel)) return pause('is on its way to ' + u.goal);
  if (h.attached_to_device_code) return !t ? pause('waits until its Surge Plate is in contact again') : t.location === u.goal ? launch(t, { command: 'detach' }, 'detach it from ' + name(t)) : launch(t, { command: 'travel', destination: u.goal }, 'fly to ' + u.goal + ' on ' + name(t));
  if (f === 'changing') return pause(M.starOf(h.location) === star ? 'is being unfolded' : 'is being folded for the flight', M.starOf(h.location) === star ? { carrier: null } : {});
  if (h.location === u.goal) return f === 'compact' ? launch(h, { command: 'unfurl' }, 'unfold it', { carrier: null, form: 'open' }) : running(h) || !hub ? { hub: code(h), text: 'is active', finished: true } : { ...launch(h, { command: 'activate' }, 'activate it', { carrier: null }), switchOn: true };
  if (M.starOf(h.location) === star) return launch(h, { command: 'travel', destination: u.goal }, 'fly to ' + u.goal, { carrier: null });
  if (f !== 'compact') return launch(h, { command: 'compact' }, 'fold it for the flight', { form: 'compact' });
  // Between the stars nobody can steer the one it has called, so it isn't among the devices in reach. It is still coming: until 1.16.1 another one was called every minute, and on 2027-01-01 four carriers flew to one Observatory.
  const called = u.carrier && lookup(u.carrier); if (called && called.travel) return pause('waits until ' + name(called) + ' has finished its trip', { carrier: code(called) });
  // A carrier with nothing on it, or only transporters that can wait meanwhile. What the user has placed is left alone.
  const last = x => (x.attached_devices || []).map(y => lookup(code(y)) || y), rank = x => (code(x) === u.carrier ? 0 : 4) + (x.location === h.location ? 0 : 2) + (last(x).length ? 1 : 0);
  const z = s.devices.filter(x => can(x, 'surge', 'attach') && !can(x, 'cradle') && !x.stowed_in_device_code && code(x) !== (p.shop || {}).lift && !(p.deliveries || []).some(a => a.carrier === code(x)) && !rest.some(o => [o.carrier, (o.borrowed || {}).carrier].includes(code(x))) && last(x).every(d => isTransporter(d) && !p.pinned[code(d)])).sort((a, b) => rank(a) - rank(b))[0], l = z ? last(z) : [];
  if (!z) return pause('is folded and waits for a free Surge Plate', { dormant: true, carrier: null });
  const patch = { carrier: code(z) }; if (z.travel || z.status !== 'idle' || l.some(d => d.travel || d.cargo_used > 0 || d.status !== 'idle' || p.freight[code(d)])) return pause('waits until ' + name(z) + ' has finished its trip', patch);
  if (z.location !== h.location) return launch(z, { command: 'travel', destination: h.location }, 'bring ' + name(z) + ' to ' + it, patch);
  if (l.length) return launch(z, { command: 'detach' }, 'free ' + name(z) + ' for ' + it, { ...patch, borrowed: { carrier: code(z), devices: l.map(code) } });
  return launch(z, { command: 'attach', device: code(h) }, 'attach it to ' + name(z), patch);
}

export async function moveHub(planner, s, now, u = planner.p.hubMove, step = null) {
  const p = planner.p; if (!u) return; if (u.finished) { if (!u.borrowed && u === p.hubMove) { p.hubMove = null; planner.sp.save(); } return; }
  const n = step || nextStep(p, s, now, u), what = M.typeName(u.kind || 'system_hub'), act = (c, x) => { planner.movedAt[c] = now; return planner.sp.act('POST', '/devices/' + c, x, u.auto ? 'The ' + what + ' was idle, and from ' + M.starOf(u.goal) + ' it can find new stars' : 'You ordered the ' + what + ' to ' + u.goal + (u.kind ? '' : ' and activated there')); };
  const h = [...s.devices, ...s.remote].find(d => code(d) === (n.hub || u.hub)), st = (h || {}).status || ''; if (/^compact/.test(st)) u.form = 'compact'; else if (/^unfurl/.test(st)) u.form = 'open'; // even if the reply to the command was lost
  if (n.hub) u.hub = n.hub; if ('carrier' in n) u.carrier = n.carrier;
  const finished = () => { u.finished = true; planner.decision('System Hub ' + u.hub + ' is active at ' + u.goal, 'You ordered it there'); if (!u.borrowed) p.hubMove = null; planner.sp.save(); };
  if (n.finished) return finished(); if (!n.act || now - (planner.movedAt[n.act[0]] || 0) < 9000) return; const [c, x, text] = n.act;
  if (n.switchOn) {
    const w = wardsAt(s, M.starOf(u.goal)); for (const d of w) { await act(code(d), { command: 'deactivate' }); planner.note(name(d) + ' is switched off for the System Hub'); }
    try { await act(c, x); } catch (e) { if (/already/i.test(e.message)) return finished(); for (const d of w) await act(code(d), { command: 'activate' }).catch(() => {}); throw e; } // the ward protects again until the next attempt
    return finished();
  }
  if (n.borrowed) { u.borrowed = n.borrowed; for (const a of p.transports) if (a.remote && a.codes.some(q => n.borrowed.devices.includes(q))) a.open = {}; planner.sp.save(); }
  const r = await act(c, x) || {}; if (n.form) { u.form = n.form; u.until = Date.parse(r.completes_at) || now + 60000; }
  planner.note(what + ' ' + u.hub + ', done: ' + text);
}
// Afterwards the Surge Plate picks up the transporter that made room for the hub
export async function swapBack(planner, s, now, u = planner.p.hubMove) {
  const p = planner.p, l = u && u.borrowed; if (!l || u.carrier) return;
  const lookup = c => [...s.devices, ...s.remote].find(d => code(d) === c), t = lookup(l.carrier), d = l.devices.map(lookup).find(x => x && !x.attached_to_device_code && !p.pinned[code(x)]);
  if (!d) { delete u.borrowed; planner.sp.save(); return; }
  if (!t || t.travel || t.status !== 'idle' || d.travel || d.status !== 'idle' || p.freight[code(d)] || (t.attached_devices || []).some(x => !l.devices.includes(code(x))) || now - (planner.movedAt[l.carrier] || 0) < 9000) return;
  planner.movedAt[l.carrier] = now; await planner.sp.act('POST', '/devices/' + l.carrier, t.location === d.location ? { command: 'attach', device: code(d) } : { command: 'travel', destination: d.location }, 'It carried the ' + M.typeName(u.kind || 'system_hub') + ', now it carries ' + name(d) + ' again');
  planner.note(name(t) + (t.location === d.location ? ' carries ' + name(d) + ' again' : ' flies back to ' + d.location));
}

// “CERKEUS”, “CERKEUS-6” or “CERKEUS-6-L5”. Without details the planet where ships arrive, and there the point without an FTL Relay.
export async function resolvePoint(sp, s, text) {
  const m = text.trim().toUpperCase().match(/^([A-Z][A-Z0-9_]*)(?:-(\d+))?(?:-(L[45]))?$/); if (!m) return null;
  const system = await sp.get('/locations/' + m[1]).catch(() => null), planets = ((system || {}).planets || []).map(x => x.designation), pl = m[1] + '-' + (m[2] || (String(system && system.entry_point).match(/-(\d+)-L[45]$/) || [])[1] || 1); if (!planets.includes(pl)) return null;
  return pl + '-' + (m[3] || ['L4', 'L5'].find(q => ![...s.devices, ...s.remote].some(d => d.device_type === 'ftl_relay' && d.location === pl + '-' + q)) || 'L4');
}
