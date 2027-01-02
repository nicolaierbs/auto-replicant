// Order “NAME: switch to project 1”: another replicant changes the megastructure the account works on (megastructure.js). A beacon only takes a comment from someone who is there, and an account has only one project.
// It flies to the beacons, takes our comment off the former one and leaves one on the new one. Then a message names the system of the construction site, and only a scan there shows the site itself, so it flies on, scans and comes home.
// What follows belongs to the plan: an expedition under way looks for what the new site needs (expedition.js), and with “then NAME contributes” that replicant brings the first devices we can print (contribute.js).
// The trip is kept in p.study like a research trip (study.js), so that nothing else uses that replicant meanwhile. From the message only the name of a star the server knows is used.
import * as M from './dashboard/model.js';
import { signUp, nextLook, title, byName, words, place as beacons, SWITCH } from './megastructure.js';
import { needs, offers, progressOf, things } from './contribute.js';
import { aimAt, bring } from './expedition.js';
import { ventures } from './pilots.js';

const MIN = 60000, WAITS = 30, LOOKS = 3, MAIL = '/messages?latest=true&limit=20', refused = e => { if (e.status >= 400 && e.status < 500 && e.status !== 429) return null; throw e; }; // an outage is no answer
export const isTrip = p => !!p.study && !!p.study.q.beacons;
const vessel = e => !!e.host && /_vessel$/.test(e.host.device_type);
const engaged = (p, c) => [p.shop, p.sim, p.jobs, p.tour, p.gift, p.quest, p.world, p.study, p.hunt, p.scouting, ...ventures(p)].some(o => (o || {}).who === c) || !!(p.helps || {})[c] || !!(p.departures || {})[c];

// The system a message of the project names, sent since the sign-up
export function siteIn(messages, since) {
  const l = (messages || []).filter(m => m && m.message_type === 'story' && Date.parse(m.created_at) > since - 10 * MIN && /volunteer registration confirmed/i.test(m.body || '')).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const m = l.length && String(l[0].body).match(/construction site:\s*([A-Z]{3,})\s+system/i); return m ? m[1].toUpperCase() : null;
}
// What comes next: { text } with go, sign, ask or find
export function nextTrip(q, here, at) {
  if (q.sign) { const n = nextLook(q, here, at); return n.go ? { ...n, go: q.sign.at } : n; }
  if (!q.system) return { text: 'waits for the message that names the construction site', ask: true };
  return here !== q.system ? { text: 'next: fly to the construction site in ' + q.system, go: q.system } : { text: 'looks for the construction site in ' + q.system, find: true };
}
export async function goTrip(planner, s, now) {
  const p = planner.p, u = p.study, q = u.q, sp = planner.sp, e = s.all.find(x => x.code === u.who); if (!e || e.rep.travel || !e.rep.location) return; u.name = e.rep.name;
  const at = e.rep.location, star = M.starOf(at), n = u.over ? null : nextTrip(q, star, at); if (!n && star === M.starOf(u.back)) { p.study = null; sp.save(); return planner.decision(u.name + ' is back at ' + at + ' from ' + beacons(q), 'You ordered the switch'); }
  if (!n || n.go) { const to = n ? n.go : u.back; await sp.act('POST', '/replicants/' + u.who + '/travel', { destination: to }, n ? 'You want to work on another megastructure' : 'The switch is done'); return planner.note(u.name + ' flies to ' + to); }
  try {
    if (n.sign) { const again = q.sign.again; if (await signUp(planner, s, q)) { q.sign = null; q.since = now; u.over = !!again; } else if (!q.sign) u.over = true; return; } // again: the new beacon refused us, and the former project got its comment back
    if (n.ask) {
      if (now - (q.asked || 0) < MIN) return; q.asked = now; q.asks = (q.asks || 0) + 1; sp.expire(['messages']); const x = siteIn(((await sp.get(MAIL).catch(refused)) || {}).messages, q.since);
      if (x && await sp.get('/replicants/' + u.who + '/stars/' + x).catch(refused)) q.system = x; else if (q.asks >= WAITS) { u.over = true; planner.decision('No message has named the construction site so far, ' + u.name + ' comes home', 'You ordered the switch'); } return;
    }
    const r = await sp.act('POST', '/replicants/' + u.who + '/scan', {}, 'Only a scan shows the construction site'), key = '/locations/' + star; if (sp.d.responses[key]) sp.d.responses[key].t = 0;
    const text = JSON.stringify([r, await sp.get(key).catch(refused)]), l = [...new Set(text.match(new RegExp('\\b' + star + '-OBJ-\\d+\\b', 'g')) || [])].slice(0, 12); let site = null, place = null;
    for (const x of l) { const d = await sp.get('/locations/' + x).catch(refused); if (needs(d)) { site = x; place = d; break; } }
    if (!site) { q.looks = (q.looks || 0) + 1; if (q.looks >= LOOKS) { u.over = true; planner.decision('No construction site is to be found in ' + star + ', ' + u.name + ' comes home', 'You ordered the switch'); } return; }
    arrive(planner, s, u, site, place); await (u.then && !p.gift && bring(planner, s, { who: u.then, site, title: p.projects.signed.title, why: 'You ordered it for as soon as the site is known' }));
  } finally { sp.save(); }
}
// The site is known: what it takes goes into the log, and an expedition under way looks for the blueprints this one needs
function arrive(planner, s, u, site, place) {
  const p = planner.p, l = offers(place, s), signed = p.projects.signed ||= { title: site }, per = progressOf(place); signed.site = site; u.over = true;
  planner.decision('The site of “' + signed.title + '” is ' + site + (per === null ? '' : ', ' + per + '% done') + (l.length ? '. It still takes ' + l.map(x => things(x.type, x.n) + (x.known ? '' : ' (blueprint unknown)')).join(', ') : '. It takes nothing any more'), u.name + ' has scanned it');
  if (aimAt(p, s, { site, title: signed.title, open: needs(place), then: u.then })) planner.decision('The expedition of ' + p.quest.name + ' looks for what “' + signed.title + '” needs from now on', 'You changed the project');
}
export const tripStatus = (p, s) => { const u = p.study, e = s.all.find(x => x.code === u.who), at = e && !e.rep.travel ? e.rep.location : null; return u.over ? 'comes back to ' + u.back : at ? nextTrip(u.q, M.starOf(at), at).text : u.q.sign ? 'is on its way, next to ' + beacons(u.q) : 'is on its way to the construction site in ' + u.q.system; };

// What the prompt box understands about it. who: the replicant that was named, or null. null: the text is about something else.
export async function tripCommand(text, { sp, planner, s, who, ok, pausedNote = '' }) {
  const p = planner.p, t = String(text).trim().replace(/[.!?]+$/, ''), say = x => ({ text: x }), m = t.match(SWITCH), known = p.projects;
  if (isTrip(p) && /^(?:cancel|stop) (?:the |my )?(?:switch|project switch|project change|research|trip)$/i.test(t)) { p.study.over = true; sp.save(); return say('The switch is called off' + (p.study.q.sign ? '' : ', the sign-up stays') + ', ' + p.study.name + ' comes back to ' + p.study.back + '.'); }
  if (isTrip(p) && /^(?:the |my |show )?(?:switch|project switch|research)$/i.test(t)) return say(p.study.name + ' ' + tripStatus(p, s) + '.');
  if (!m) return null; if (!known) return say('No project beacons have been read yet. While your vessel follows the trail, “read the project beacons at STAR” sends it there.');
  const b = byName(known.list, m[1].trim()); if (!b) return say('There is no project ' + m[1].trim() + '. Type “projects” to see them.'); if (known.signed && known.signed.code === b.code) return say('You are signed up for “' + title(b) + '” already.');
  if (p.study) return say(p.study.name + ' is on another trip, one at a time.'); if (who && who === s.E) return say('The vessel of the plan stays at the base. Name another replicant, for example “NAME: switch to project ' + m[1].trim() + '”.');
  const free = s.all.filter(e => e !== s.E && vessel(e) && !engaged(p, e.code)), e = who || free.find(e => e.host.device_type === 'heaven_vessel' && !e.rep.travel) || free.find(e => e.host.device_type === 'heaven_vessel'); if (!e) return say('No other replicant with a HEAVEN Vessel is free right now.');
  if (!vessel(e)) return say(e.rep.name + ' has no vessel to fly there.'); if (!free.includes(e)) return say(e.rep.name + ' has another order that needs its vessel.');
  const next = m[2] ? s.all.find(x => x !== s.E && x !== e && x.rep.name.toLowerCase() === m[2].toLowerCase()) : null; if (m[2] && !(next && vessel(next))) return say('I know no replicant “' + m[2].slice(0, 30) + '” with a vessel that could bring the devices.');
  const own = words(m[3]), old = known.signed && byName(known.list, known.signed.code), back = p.place || e.rep.location;
  const what = e.rep.name + ' flies to ' + b.at + ', ' + (known.signed ? 'deletes our comment on the beacon of “' + (old ? title(old) : known.signed.title) + '” and ' : '') + 'leaves this one on the beacon of “' + title(b) + '”: “' + own + '” Every player who comes by can read it, and an account has one project only. Then it flies to the construction site, scans it and comes back to ' + back + '.' + (next ? ' As soon as the site is known, ' + next.rep.name + ' brings as many devices as half the stock pays for, and the site keeps them.' : '');
  if (!ok) return { text: what, question: 'Switch' };
  p.study = { who: e.code, name: e.rep.name, back, then: next ? next.code : null, q: { star: M.starOf(b.at), beacons: true, read: true, since: sp.now(), sign: { code: b.code, at: b.at, title: title(b), text: own } } }; if (old) Object.assign(known.signed, { title: title(old), at: old.at }); sp.save(); return say(what + ' Type “switch” to follow it, “cancel switch” to call it off.' + pausedNote);
}
