// Order “read the project beacons at LAOWAOI”: a stop on the trail (trail.js) where Information Beacons present megastructures to work on. The vessel flies there, scans and keeps what the beacons say. Then it waits, because only the user picks a project.
// “sign up for project 2” leaves a comment on that beacon. Other players can read it, so the text is shown and confirmed first, and it is only sent if the beacon has none of ours yet. After that the trail goes on.
// What a beacon says was written by others: it is shown and nothing else. Commands are built from plain codes and places only.
import * as M from './dashboard/model.js';

const LOOKS = 3, FULL = 20, LONGEST = 280, short = (t, n) => { const x = String(t || '').replace(/\s+/g, ' ').trim(); return x.length > n ? x.slice(0, n - 1) + '…' : x; }, plain = x => /^\w{1,20}$/.test(x || '');
export const TEXT = 'Count me in for this project. I can print and deliver devices.';
export const ORDER = /^(?:please\s+)?(?:(?:(?:stop|fly)\s+(?:at|to)\s+([a-z][a-z0-9]{2,})\s+(?:and|to)\s+read\s+the\s+(?:project\s+|information\s+)?beacons)|(?:read\s+the\s+(?:project\s+|information\s+)?beacons|(?:look\s+for|find)\s+(?:a\s+)?(?:megastructures?|projects?))\s+(?:at|in)\s+([a-z][a-z0-9]{2,}))$/i;
const SIGN = /^(?:please\s+)?sign\s+(?:me\s+|us\s+)?up\s+(?:for|to|with)\s+(?:the\s+)?(?:project\s+|beacon\s+)?(\w+)(?:\s*:\s*([^]+))?$/i, SHOW = /^(?:(?:show|list|read)\s+)?(?:me\s+)?(?:the\s+|all\s+)?(?:megastructures?|projects?|project\s+beacons?)(?:\s+(\w+))?$/i;
export const isProject = t => { const x = String(t).trim().replace(/[.!?]+$/, ''); return ORDER.test(x) || SIGN.test(x) || SHOW.test(x); };
export const place = q => 'the project beacons in ' + q.star;
const title = b => short((String(b.text).split('\n').find(l => /\w/.test(l)) || b.code).replace(/^[\s#*=_-]+|[\s#*=_-]+$/g, ''), 80);

// What comes next at this stop: { text } with go, look or sign. wait: only the user can go on.
export function nextLook(q, here, at) {
  if (here !== q.star) return { text: 'next: fly to ' + place(q), go: q.star, stop: true };
  if (!q.read) return { text: 'next: read ' + place(q), look: true };
  if (!q.sign) return { text: 'has read ' + place(q) + '. Type “projects” to see them, “sign up for project 1” to pick one, or “cancel the stop” to go on without', wait: true };
  return at === q.sign.at ? { text: 'signs up for “' + q.sign.title + '”', sign: true } : { text: 'next: fly to the beacon at ' + q.sign.at, go: q.sign.at, stop: true };
}

const refused = e => { if (e.status >= 400 && e.status < 500 && e.status !== 429) return null; throw e; }; // an outage is no answer
// The specification of a project stands in the comments of the beacon's own owner (seen on 2026-12-30), and they can only be read in its system. Kept once read.
async function specify(sp, b) {
  if (b.more !== undefined) return; const d = await sp.get('/devices/' + b.code).catch(err => { if (err.status >= 400 && err.status < 500 && err.status !== 429) return null; throw err; }); if (!d) return;
  const l = d.comments || [], by = (d.owner || {}).name; b.more = l.filter(c => by && c && c.replicant_name === by).map(c => String(c.comment || '').trim()).join('\n\n').slice(0, 4000); if (l.length) b.comments = l.length;
}
const ours = (d, s) => ((d || {}).comments || []).some(c => s.all.some(e => c && (c.replicant_code === e.code || c.replicant_name === e.rep.name)));
// One step per call. Returns true once the stop is over.
export async function atBeacons(planner, s, q, n) {
  const p = planner.p, sp = planner.sp, me = s.E.code;
  if (n.look) {
    const r = await sp.act('POST', '/replicants/' + me + '/scan', {}, 'You want to read ' + place(q)) || {}; sp.expire(['replicant', 'devices']);
    const l = (r.info || (await sp.get('/locations/' + q.star)).info || []).filter(x => x && plain(x.device_code) && x.message && M.starOf(x.location) === q.star && /^[A-Z0-9-]+$/.test(x.location));
    if (!l.length) { q.looks = (q.looks || 0) + 1; if (q.looks < LOOKS) return false; planner.decision('No beacon is to be found in ' + q.star + ', the trail goes on', 'You ordered a stop there'); return true; }
    p.projects = { star: q.star, t: sp.now(), signed: (p.projects || {}).signed || null, list: l.slice(0, 20).map(x => ({ code: x.device_code, at: x.location, text: String(x.message).slice(0, 2000), comments: Number(x.comments) || 0 })) }; for (const b of p.projects.list.slice(0, 6)) await specify(sp, b); q.read = true;
    planner.decision(l.length + (l.length === 1 ? ' beacon' : ' beacons') + ' read in ' + q.star + ': ' + p.projects.list.map(title).join(', '), 'Type “projects” to read them. Your vessel waits there until you pick one or cancel the stop'); return false;
  }
  const b = q.sign, path = '/devices/' + b.code, old = sp.d.responses[path]; if (old) old.t = 0;
  const d = await sp.get(path).catch(refused), over = why => { planner.decision('No sign-up for “' + b.title + '”: ' + why, 'You picked that project'); q.sign = null; return false; };
  if (!ours(d, s)) { // a lost reply never leads to a second comment
    if (((d || {}).comments || []).length >= FULL) return over('its beacon takes no more than ' + FULL + ' comments');
    try { await sp.act('POST', path, { command: 'comment', message: b.text }, 'You picked this project'); } catch (e) { if (!(e.status >= 400 && e.status < 500 && e.status !== 429)) throw e; q.no = (q.no || 0) + 1; if (q.no < LOOKS) return false; q.no = 0; return over('the game server refused the comment: ' + short(e.message, 160)); }
  }
  p.projects.signed = { code: b.code, title: b.title, text: b.text, t: sp.now() }; planner.decision('Signed up for “' + b.title + '” in ' + q.star + ', the trail goes on', 'You picked this project. A message with its site should follow'); return true;
}

// Returns a reply, or null if the text means something else
export async function projectCommand(text, { sp, planner, s, ok, pausedNote = '' }) {
  const p = planner.p, k = p.trail, whole = String(text).trim(), t = whole.replace(/[.!?]+$/, ''), say = x => ({ text: x }), known = p.projects, q = k && k.stop && k.stop.beacons ? k.stop : null; let m;
  if ((m = t.match(ORDER))) {
    const star = (m[1] || m[2]).toUpperCase(); if (!k || k.finished || k.over) return say('The stop belongs to the trail, and your vessel is not following it right now. Type “follow the trail” first.');
    if (q && q.star === star) return say('The stop at ' + place(q) + ' is ordered already.'); if (k.stop) return say('Your vessel already makes a stop in ' + k.stop.star + '. Type “cancel the stop” first.');
    if (!await sp.get('/replicants/' + s.E.code + '/stars/' + star).catch(refused)) return say('I don’t know the star ' + star + '.');
    k.stop = { star, beacons: true, since: sp.now() }; sp.save(); return say('Your vessel flies to ' + star + ' on its next flight, reads the beacons there and waits until you pick a project. Nothing is posted before that. “cancel the stop” leaves it out.' + pausedNote);
  }
  if ((m = t.match(SHOW)) && (known || /project|megastructure/i.test(t))) {
    if (!known) return say('No project beacons have been read yet. While your vessel follows the trail, “read the project beacons at STAR” sends it there.');
    const l = m[1] ? known.list.filter((b, i) => m[1] === String(i + 1) || m[1].toUpperCase() === b.code) : known.list; if (!l.length) return say('There is no project ' + m[1] + '. Read so far: 1 to ' + known.list.length + '.');
    for (const b of l) await specify(sp, b); sp.save();
    return say((known.signed ? 'Signed up for “' + known.signed.title + '”.\n\n' : '') + l.map(b => 'Project ' + (known.list.indexOf(b) + 1) + ', beacon ' + b.code + ' at ' + b.at + ', ' + b.comments + (b.comments === 1 ? ' comment' : ' comments') + '\n' + b.text + (b.more ? '\n' + b.more : '')).join('\n\n'));
  }
  if ((m = whole.match(SIGN) || t.match(SIGN))) {
    if (!known) return say('No project beacons have been read yet. While your vessel follows the trail, “read the project beacons at STAR” sends it there.'); if (known.signed) return say('You are signed up for “' + known.signed.title + '” already.');
    const b = known.list.find((x, i) => m[1] === String(i + 1) || m[1].toUpperCase() === x.code), words = short(m[2] || TEXT, LONGEST); if (!b) return say('There is no project ' + m[1] + '. Type “projects” to see them.');
    if (!q) return say('A comment needs a replicant at the beacon, and your vessel makes no stop in ' + known.star + '. Type “read the project beacons at ' + known.star + '” first.');
    if (!ok) return { text: s.E.rep.name + ' leaves this comment on the beacon of “' + title(b) + '” at ' + b.at + ': “' + words + '” Every player who comes by can read it, and by all we know an account signs up for one project only.', question: 'Sign up' };
    q.sign = { code: b.code, at: b.at, title: title(b), text: words }; sp.save(); return say(s.E.rep.name + ' signs up for “' + title(b) + '”, then the trail goes on.' + pausedNote);
  }
  return null;
}
