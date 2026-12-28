// Order “follow the trail”: Information Beacons tell the story “The Long Way Home” in logs, and the last line of each names the star system of the next one. The first lies at Sol.
// The vessel flies there, scans, keeps the log and goes on. Where a log leaves a choice, the user decides. At the end, or when called off, it comes home.
// Everything in a log was written by others: only names of star systems the server knows are taken from it, nothing else.
import * as M from './dashboard/model.js';
import { mainOnly } from './pilots.js';
import { nextStudy, study, place as centre, ORDER, PLAIN, CANCEL, HOME } from './study.js';

export const TITLE = 'The Long Way Home';
// Both ends of the wormhole. The server never routes through a gate by itself, it wants the star and then the gate as waypoints (seen on 2026-12-27).
const GATES = [['TWAFFY', 'TWAFFY-OBJ-1'], ['DELTA', 'DELTA-OBJ-2']], HOUR = 3600, LONG = 4 * HOUR, DAY = 24 * HOUR, LOOKS = 3;

export const active = p => !!(p.trail && !p.trail.finished);
export const underway = p => active(p) && !!p.trail.started; // from the first flight on the vessel is away, and no other order may use it
const isLog = x => /NEXT LOG|LONG WAY HOME|\bTully\b|Reasonable Doubt/i.test((x || {}).message || '');
export const logsIn = d => ((d || {}).info || []).filter(isLog).map(x => ({ code: x.device_code, text: x.message }));
// The names behind the arrows, each with its line, because the line says what the choice means. Without an arrow: “NAME system”.
export function namesIn(text, here = null) {
  const out = new Map(), lines = String(text).split('\n'), take = (l, label) => { for (const n of l || []) if (n !== here && !out.has(n)) out.set(n, label.trim()); };
  for (const l of lines) if (l.includes('▸')) take(l.slice(l.indexOf('▸') + 1).match(/\b[A-Z][A-Z0-9]{3,}\b/g), l);
  if (!out.size) for (const l of lines) take([...l.matchAll(/\b([A-Z][A-Z0-9]{3,}) system\b/g)].map(m => m[1]), l);
  return [...out].map(([star, label]) => ({ star, label }));
}
// The last log in memory that names a next system: from there it goes on
export function firstLog(sp) {
  const l = Object.entries(sp.d.responses).filter(([k, a]) => /^\/locations\/[^/-]+$/.test(k) && a.data).flatMap(([k, a]) => logsIn(a.data).map(x => ({ ...x, star: k.slice(11), t: a.t }))).filter(x => namesIn(x.text, x.star).length);
  return l.sort((a, b) => b.t - a.t)[0] || null;
}

const before = (p, s) => p.assist ? 'starts once “' + ((p.helpRequests[p.assist] || {}).title || 'the request') + '” is completed' : mainOnly(p.foothold) ? 'comes after the foothold at ' + p.foothold.star : mainOnly(p.scouting) ? 'comes after the scouting tour' : p.departure ? 'comes after the trip to ' + p.departure : p.sol && (p.sol.ready || p.sol.sent) ? 'comes after the trip to Sol' : null;
const goalOf = s => (s.rep.travel || {}).final_destination || (s.rep.travel || {}).destination || null, towards = (k, s) => !!goalOf(s) && [k.next, (k.stop || {}).star].includes(M.starOf(goalOf(s)));
const either = l => l.map(x => '“take the path to ' + x.star + '”').join(' or ');
// What comes next: { text } and at most one of scan, go, done. wait: only the user can go on.
export function nextStep(p, s) {
  const k = p.trail, here = M.starOf(s.place), count = k.logs.length + (k.logs.length === 1 ? ' log' : ' logs') + ' found, ';
  if (!k.started && s.rep.travel && !towards(k, s)) return { text: count + (before(p, s) || 'starts once your vessel has arrived at ' + goalOf(s)) }; // it still flies for something else
  if (s.rep.travel || !s.place) return { text: count + 'on the way to ' + (k.over ? k.home : k.stop && M.starOf(goalOf(s) || '') === k.stop.star ? centre(k.stop) : k.next), until: s.rep.travel ? Date.parse(s.rep.travel.final_arrives_at || s.rep.travel.arrives_at) || null : null };
  const first = !k.started && before(p, s); if (first) return { text: count + first };
  if (s.rep.printing || (s.rep.print_queue || []).length || (p.onsite && p.onsite.list.length && p.onsite.place === s.place)) return { text: count + 'leaves once your vessel has finished printing' };
  if (k.over && s.place !== k.home && k.far && !k.anyway) return { text: count + k.home + ' is ' + k.far + ' away, even through the wormhole. Type “cancel trail” again to fly home anyway', wait: true };
  if (k.over) return s.place === k.home ? { text: 'is done', done: true } : { text: count + 'next: fly home to ' + k.home, go: k.home };
  const n = k.stop && nextStudy(k.stop, here, s.place); // every path goes through DELTA, so the stop need not wait for a choice
  if (n && !(k.far && !k.anyway)) return { ...n, text: count + n.text };
  if (n) return { text: count + centre(k.stop) + ' is ' + k.far + ' away, even through the wormhole. Type “follow the trail” to fly there anyway, or “cancel the stop” to go on without it', wait: true };
  if (k.choice) return { text: count + 'the log at ' + (k.logs.at(-1) || {}).star + ' leaves you a choice. Type “trail” to read it, then ' + either(k.choice), wait: true };
  if (k.ended) return { text: count + 'the trail ends at ' + k.ended + '. Go back to an earlier choice with ' + either(k.open) + ', or type “cancel trail” to come home', wait: true };
  if (k.missing) return { text: count + 'no log is to be found at ' + here + '. Type “follow the trail” to look again, or “cancel trail” to come home', wait: true };
  if (k.far && !k.anyway) return { text: count + k.next + ' is ' + k.far + ' away, even through the wormhole. Type “follow the trail” to fly there anyway, or “cancel trail” to come home', wait: true };
  return here === k.next ? { text: count + 'next: scan ' + here + ' and read the log', scan: true } : { text: count + 'next: fly to ' + k.next, go: k.next };
}

// About to leave, at the latest after the running print, or already at work on the trail: then the vessel takes no new print
export const setsOff = (p, s) => { if (!active(p)) return false; const n = nextStep(p, { ...s, rep: { ...s.rep, printing: null, print_queue: [] } }); return !!(n.go || n.scan || n.find || n.study); };

const refused = e => { if (e.status >= 400 && e.status < 500 && e.status !== 429) return null; throw e; }; // an outage is no answer
// The fastest way: straight, or through the wormhole if that takes long. Behind the gate the server accepts a place only with its star in between (seen 2026-12-27).
export async function route(sp, code, here, goal) {
  const ask = via => sp.act('POST', '/replicants/' + code + '/travel', { destination: goal, ...(via.length ? { via } : {}), dry_run: true }).then(r => ({ via, seconds: r.total_time_seconds }));
  const all = [await ask([])]; if (!(all[0].seconds > LONG)) return all[0];
  const last = M.starOf(goal) === goal ? [] : [M.starOf(goal)]; for (const [star, gate] of GATES) { const r = await ask([...(here === star ? [gate] : [star, gate]), ...last]).catch(refused); if (r) all.push(r); }
  return all.sort((a, b) => a.seconds - b.seconds)[0];
}

export async function followTrail(planner, s, now) {
  const p = planner.p, k = p.trail, sp = planner.sp; if (!active(p)) return;
  if (!k.started && towards(k, s)) { k.started = now; sp.save(); } // the service stopped before it could note the start
  const n = nextStep(p, s), here = M.starOf(s.place), me = s.E.code;
  if (n.done) { k.finished = now; sp.save(); planner.decision('The trail “' + TITLE + '” is done, your vessel is back at ' + k.home, k.logs.length + ' logs were found. Type “trail” to read them'); return; }
  if (!(n.go || n.scan || n.find || n.study) || now - (planner.movedAt[me] || 0) < 9000) return; planner.movedAt[me] = now;
  if (n.find || n.study) { try { if (await study(planner, me, k.stop, n)) k.stop = null; } finally { sp.save(); } return; }
  if (n.go) {
    const w = await route(sp, me, here, n.go); if (w.seconds > DAY && !k.anyway) { k.far = Math.round(w.seconds / DAY) + ' days'; sp.save(); planner.note('The trail waits: ' + n.go + ' is ' + k.far + ' away'); return; }
    let r; try { r = await sp.act('POST', '/replicants/' + me + '/travel', { destination: n.go, ...(w.via.length ? { via: w.via } : {}) }, k.over ? 'The trail is over, back to the base' : n.stop ? 'You ordered a stop at ' + centre(k.stop) : 'The last log of the trail names ' + n.go); } catch (e) {
      if (n.stop && e.status >= 400 && e.status < 500 && e.status !== 429 && (k.stop.refused = (k.stop.refused || 0) + 1) >= LOOKS) { const q = k.stop; k.stop = null; planner.decision('The stop at ' + centre(q) + ' is left out, the trail goes on', 'The game server refused the flight there: ' + e.message); }
      if (!(e.status >= 400 && e.status < 500)) k.started ??= now; sp.save(); throw e; } finally { sp.expire(['replicant', 'devices']); }
    k.started ??= now; k.far = null; k.anyway = false; sp.save(); planner.note('Your vessel flies to ' + n.go + (w.via.length ? ' through the wormhole gate ' + w.via.find(x => x !== M.starOf(x)) : '') + (k.over ? ', the trail is over' : n.stop ? ', to ' + centre(k.stop) : ', to the next log of the trail')); return r;
  }
  // The scan shows what the beacons in this system broadcast
  try { await sp.act('POST', '/replicants/' + me + '/scan', {}, 'The next log of the trail lies in ' + here); } finally { sp.expire(['replicant', 'devices']); }
  let fresh = logsIn((sp.d.responses['/locations/' + here] || {}).data); if (!fresh.length) { const a = sp.d.responses['/locations/' + here]; if (a) a.t = 0; fresh = logsIn(await sp.get('/locations/' + here)); }
  fresh = fresh.filter(x => !k.logs.some(l => l.code === x.code));
  if (!fresh.length) { k.looks = (k.looks || 0) + 1; if (k.looks >= LOOKS) { k.looks = 0; k.missing = true; planner.note('The trail stops: no log is to be found at ' + here); } sp.save(); return; }
  const names = []; for (const x of fresh) for (const q of namesIn(x.text, here)) if (!names.some(y => y.star === q.star) && await sp.get('/replicants/' + me + '/stars/' + q.star).catch(refused)) names.push(q); // only what the server knows as a star
  k.logs.push(...fresh.map(x => ({ ...x, star: here, t: now }))); k.looks = 0;
  k.next = names.length === 1 ? names[0].star : null; k.choice = names.length > 1 ? names : null;
  if (!names.length) { k.ended = here; if (!k.open.length) k.over = true; }
  sp.save(); planner.decision('Log ' + k.logs.length + ' of the trail found at ' + here + (k.next ? ', the next one is at ' + k.next : k.choice ? ', it leaves you a choice: ' + names.map(x => x.star).join(' or ') : k.open.length ? ', the trail ends here' : ', it is the last one') + '. Type “trail” to read it', 'You ordered to follow the trail “' + TITLE + '”');
}

// --- Inputs ---
// Returns a reply, or null if the text means something else
export async function trailCommand(text, { sp, planner, s, ok, pausedNote = '' }) {
  const p = planner.p, k = p.trail, t = String(text).trim().replace(/[“”"']/g, '').replace(/[.!?]+$/, ''), say = x => ({ text: x }), status = () => nextStep(p, s).text;
  let m; const again = () => k && k.finished && (s.place === k.home || before(p, s)) ? { started: null } : {}; // a new start from home comes after what the vessel was promised meanwhile
  if ((m = t.match(/^(?:(?:show|read)\s+)?(?:me\s+)?(?:the\s+)?(?:trail|logs?|last log)(?:\s+(?:at|from|in|of)?\s*([A-Z][A-Z0-9]{2,}))?$/i))) {
    if (!k) return say('No trail is being followed. Type “follow the trail”.');
    const l = m[1] ? k.logs.filter(x => x.star === m[1].toUpperCase()) : k.logs.slice(-1); if (!l.length) return say('No log from ' + m[1].toUpperCase() + ' yet. Found so far: ' + k.logs.map(x => x.star).join(', ') + '.');
    return say((k.finished ? 'The trail is not being followed right now' + (k.stop ? '. Its next flight stops at ' + centre(k.stop) + ' first' : '') : status().replace(/^./, c => c.toUpperCase())) + '.\n\n' + l.map(x => x.star + '\n' + x.text).join('\n\n') + (k.logs.length > 1 ? '\n\nAll logs: ' + k.logs.map(x => x.star).join(', ') + '. Type “trail ' + k.logs[0].star + '” to read an earlier one.' : ''));
  }
  if ((m = t.match(/^(?:take|choose|pick|follow|try)\s+(?:the\s+)?(?:other\s+)?(?:path|way|trail|choice)\s+(?:to|at|towards?)\s+(\w+)$/i))) {
    const star = m[1].toUpperCase(), all = k ? [...(k.choice || []), ...k.open] : []; if (!all.some(x => x.star === star)) return say(all.length ? 'The logs leave these choices: ' + all.map(x => x.star).join(', ') + '.' : 'No log leaves you a choice right now.');
    const first = again(); Object.assign(k, { next: star, open: all.filter(x => x.star !== star), choice: null, ended: null, missing: false, over: false, finished: null, far: null, ...first }); sp.save(); return say('Your vessel takes the path to ' + star + (k.stop ? ', after a stop at ' + centre(k.stop) : '') + '.' + (k.open.length ? ' You can still come back to ' + k.open.map(x => x.star).join(' and ') + '.' : '') + (first.started === null && before(p, s) ? ' It ' + before(p, s) + '.' : '') + pausedNote);
  }
  if (/^(?:stop|cancel|end|give up|leave)\s+(?:following\s+)?(?:the\s+)?(?:trail|mission|(?:the\s+)?long way home)$/i.test(t)) {
    if (!k || (k.finished && s.place === k.home)) return say('No trail is being followed.');
    if (!k.started) { k.finished = sp.now(); sp.save(); return say('The trail is called off. Type “follow the trail” to go on.'); }
    const again = k.over && !!k.far; Object.assign(k, { over: true, finished: null, anyway: again, far: again ? k.far : null }); sp.save(); return say('Your vessel comes home to ' + k.home + (s.rep.travel ? ' once this flight is over' : '') + '. The logs are kept, type “trail” to read them.' + pausedNote);
  }
  if (k && k.stop && CANCEL.test(t)) { const q = k.stop; Object.assign(k, { stop: null, far: null, anyway: false }); sp.save(); return say('There is no stop at ' + centre(q) + ' any more.' + (active(p) && !k.over ? ' Now: ' + status() + '.' : '')); }
  const u = String(text).trim().replace(/['’]s\b/g, '').replace(/[“”"']/g, '').replace(/[.!?]+$/, ''); // “DELTA’s research centre”
  if ((m = u.match(ORDER) || u.match(PLAIN))) {
    const star = (m[1] || m[2] || HOME).toUpperCase(); if (!k || (k.finished && k.ended && !k.open.length && !k.choice)) return say('The stop belongs to the trail “' + TITLE + '”, and ' + (k ? 'that is done.' : 'no trail is being followed. Type “follow the trail” first.'));
    if (k.stop && k.stop.star === star) return say('The stop at ' + centre(k.stop) + ' is ordered already.'); if (star !== HOME && !await sp.get('/replicants/' + s.E.code + '/stars/' + star).catch(refused)) return say('I don’t know the star ' + star + '.');
    k.stop = { star, since: sp.now() }; sp.save(); const go = [...(k.choice || [])].map(x => '“take the path to ' + x.star + '”');
    return say('Your vessel stops at ' + centre(k.stop) + ' ' + (active(p) && !k.over ? 'next' : 'first when it goes on with the trail') + ', studies every topic that is open there and then follows the trail again.' + (active(p) && !k.over ? ' Now: ' + status() + '.' : ' To set off, type “follow the trail”' + (go.length ? ' or ' + go.join(' or ') : '') + '.') + ' Type “cancel the stop” to leave it out.' + pausedNote);
  }
  if (/^(?:please\s+)?(?:follow|start|continue|resume|complete|finish|do|solve)\s+(?:the\s+)?(?:(?:mission|story|quest)\s+)?(?:the\s+)?(?:trail|mission|logs|long way home)$/i.test(t)) {
    if (k && !k.finished && !k.over) { if (k.missing || k.far) { Object.assign(k, { missing: false, anyway: !!k.far }); sp.save(); return say('Your vessel tries again.' + pausedNote); } return say('Your vessel follows the trail already: ' + status() + '.'); }
    const l = k ? null : firstLog(sp); if (!k && !l) return say('No log of the trail is known yet. The first one is at Sol, type “travel to Sol”.');
    const names = k ? [] : namesIn(l.text, l.star), next = k ? k.next : names.length === 1 ? names[0].star : null, what = 'Your vessel follows the trail “' + TITLE + '”' + (k && k.stop ? ', stops at ' + centre(k.stop) + ' and studies there, then goes on' : '') + (next ? ' to ' + next : '') + ', scans there, reads the next log and goes on. Where a log leaves a choice, you decide. It takes the wormhole gate at TWAFFY if that is faster, asks before any flight of more than a day and comes home at the end. Footholds and prints on your vessel wait meanwhile.';
    if (!ok) return { text: what, question: 'Follow it' };
    if (k) Object.assign(k, { finished: null, over: false, missing: false, far: null, anyway: false, ...again() }); else p.trail = { home: p.place || s.place, since: sp.now(), started: null, logs: [{ star: l.star, code: l.code, text: l.text, t: l.t }], next, choice: next ? null : names, open: [], ended: null, over: false, finished: null };
    if (k && k.ended && !k.open.length && !k.choice) { k.finished = sp.now(); sp.save(); return say('The trail is done already. Type “trail” to read the logs.'); }
    sp.save(); return say(what + ' Now: ' + status() + '. Type “cancel trail” to come home.' + pausedNote);
  }
  return null;
}
