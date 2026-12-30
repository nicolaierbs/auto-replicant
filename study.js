// Order “stop at the research centre in DELTA”: a stop on the trail (trail.js). The vessel flies there, the replicant studies every open topic, then the trail goes on.
// According to the guide a datacentre has a “replicant interface”, a device of a game character. A topic brings an achievement and blueprints, once per account, and the replicant has to be at the same place. Not seen in the game yet.
// Names of topics come from the server and only get shown; a request is built from nothing but plain codes.
// A replicant that is not on the trail can do it too (“NAME: research at MIRFAKA”, p.study): it flies there, studies and comes back to where it was. Its other orders wait that long.
import * as M from './dashboard/model.js';

const LOOKS = 3, plain = t => /^\w{1,80}$/.test(t || ''), short = (t, n) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);
export const HOME = 'DELTA';
export const ORDER = /^(?:please\s+)?(?:(?:(?:add|make)\s+(?:a\s+|the\s+)?)?stop\s+(?:over\s+)?(?:at|in)|visit|research\s+(?:at|in)|study\s+(?:at|in))\s+(?:the\s+)?(?:(?:research\s+(?:centre|center|lab)|datacent(?:re|er))(?:\s+(?:in|at|of)\s+([a-z][a-z0-9]{2,}))?|([a-z][a-z0-9]{2,})(?:\s+(?:research\s+(?:centre|center|lab)|datacent(?:re|er))))$/i;
export const PLAIN = /^(?:please\s+)?(?:research|study)\s+(?:at|in)\s+([a-z][a-z0-9]{2,})$/i;
export const CANCEL = /^(?:stop|cancel|skip)\s+(?:the\s+)?(?:stop|research|study|studies|research\s+(?:stop|centre|center))(?:\s+(?:at|in)\s+\S+(?:\s+.*)?)?$/i;
export const place = q => 'the research centre in ' + q.star;

// What comes next at this stop: { text } with go, find or study
export function nextStudy(q, here, at) {
  if (here !== q.star) return { text: 'next: fly to ' + place(q), go: q.star, stop: true };
  if (!q.sites) return { text: 'next: look for ' + place(q), find: true };
  return at !== q.sites[0].at ? { text: 'next: fly to ' + place(q) + ' at ' + q.sites[0].at, go: q.sites[0].at, stop: true } : { text: 'studies at ' + place(q), study: true };
}

const refused = e => { if (e.status >= 400 && e.status < 500 && e.status !== 429) return null; throw e; }; // an outage is no answer
// One step per call. Returns true once the stop is over.
export async function study(planner, me, q, n) {
  const sp = planner.sp, end = (text, reason) => { planner.decision(text, reason); q.result = [text, ...(q.why || [])].join('. '); sp.expire(['blueprints']); return true; };
  if (n.find) {
    const r = await sp.get('/replicants/' + me + '/scan/devices?device_type=replicant_interface').catch(refused), l = ((r || {}).devices || []).filter(d => d.device_type === 'replicant_interface' && plain(d.device_code) && M.starOf(d.location) === q.star && /^[A-Z0-9-]+$/.test(d.location));
    if (l.length) { q.sites = l.slice(0, 5).map(d => ({ code: d.device_code, at: d.location })); planner.note('Found ' + place(q) + ' at ' + q.sites[0].at); return false; }
    q.looks = (q.looks || 0) + 1; return q.looks < LOOKS ? false : end('No research centre is to be found in ' + q.star + (studies(planner.p, me) ? '' : ', the trail goes on'), 'You ordered a stop there');
  }
  const site = q.sites[0], list = await sp.get('/devices/' + site.code + '/research').catch(refused), topics = (list || {}).research || [], open = topics.filter(t => !t.completed && plain(t.topic)), t = open.find(x => !(q.tried || []).includes(x.topic));
  if (t) {
    (q.tried ||= []).push(t.topic); const title = short(t.title || t.topic, 60); q.total = (q.total || 0) + 1;
    try { const r = await sp.act('POST', '/devices/' + site.code + '/research/' + t.topic, {}, 'You want everything studied that is open at ' + place(q)) || {}, b = (r.unlocked_blueprints || []).filter(plain); (q.learned ||= []).push(title); (q.why ||= []).push('“' + title + '” unlocked ' + (b.map(M.typeName).join(', ') || 'no blueprint')); planner.decision('“' + title + '” is studied' + (b.length ? ', it unlocked ' + b.map(M.typeName).join(', ') : ''), 'It was open at ' + place(q)); sp.expire(['blueprints']); }
    catch (e) { if (!(e.status >= 400 && e.status < 500 && e.status !== 429)) { q.tried.pop(); q.total--; throw e; } (q.closed ||= []).push(title); (q.why ||= []).push('“' + title + '”: ' + short(e.message, 160)); planner.note('“' + title + '” can’t be studied: ' + short(e.message, 160)); }
    return false;
  }
  if (q.sites.length > 1) { q.sites.shift(); return false; }
  const done = q.learned || [], shut = q.closed || [];
  return end(done.length || shut.length ? 'The stop at ' + place(q) + ' is over: ' + [done.length && done.length + ' studied', shut.length && shut.length + ' not possible yet (' + shut.join(', ') + ')'].filter(Boolean).join(', ') : topics.length ? 'Everything at ' + place(q) + ' is studied already' : 'No topic is offered at ' + place(q) + ' right now', 'You ordered a stop there');
}

export const studies = (p, c) => !!p.study && p.study.who === c;
export async function goStudying(planner, s) {
  const p = planner.p, u = p.study, sp = planner.sp, e = s.all.find(x => x.code === u.who); if (!e || e.rep.travel) return; const at = e.rep.location, n = u.over ? null : nextStudy(u.q, M.starOf(at), at), to = n ? n.go : u.back; u.name = e.rep.name;
  if (!n && M.starOf(at) === M.starOf(u.back)) { p.study = null; sp.save(); return planner.decision(u.name + ' is back at ' + at + ' from ' + place(u.q), 'You ordered the research'); }
  if (!n || n.go) { await sp.act('POST', '/replicants/' + u.who + '/travel', { destination: to }, n ? 'You ordered research there' : 'The research is over'); return planner.note(u.name + ' flies to ' + to); }
  try { if (await study(planner, u.who, u.q, n)) { u.over = true; p.studied = { star: u.q.star, by: u.name, t: sp.now(), text: u.q.result }; } } finally { sp.save(); }
}
export const studyStatus = (p, s) => { const u = p.study, e = s.all.find(x => x.code === u.who), at = e && !e.rep.travel ? e.rep.location : null; return u.over ? 'comes back to ' + u.back : at ? nextStudy(u.q, M.starOf(at), at).text : 'is on its way to ' + place(u.q); };
// Only for a replicant that is named and isn't the one of the plan, whose research is a stop on the trail. null: the text is about something else.
export async function studyCommand(text, { sp, planner, s, who, pausedNote }) {
  const p = planner.p, t = text.trim().replace(/['’]s\b/g, '').replace(/[.!?]+$/, ''), m = t.match(ORDER) || t.match(PLAIN);
  if (/^(?:the |my |show )?research$/i.test(t)) return { text: p.study ? p.study.name + ' ' + studyStatus(p, s) + '.' : 'No replicant is out for research. “NAME: research at STAR” sends one.' + (p.studied ? ' The last one was ' + p.studied.by + ' in ' + p.studied.star + ': ' + p.studied.text + '.' : '') };
  if (p.study && CANCEL.test(t)) { p.study.over = true; sp.save(); return { text: 'The research is called off, ' + p.study.name + ' comes back to ' + p.study.back + '.' }; }
  if (!m || !who || who === s.E) return null; const star = (m[1] || m[2] || HOME).toUpperCase(), e = who; if (p.study) return { text: p.study.name + ' ' + studyStatus(p, s) + '. One replicant at a time.' };
  if (!e.host || !/_vessel$/.test(e.host.device_type)) return { text: e.rep.name + ' has no vessel to fly there.' }; if (e.rep.travel || !e.rep.location) return { text: e.rep.name + ' is on its way somewhere, try again once it has arrived.' };
  if ([p.quest, p.shop, p.gift, p.sim].some(o => (o || {}).who === e.code) || (p.helps || {})[e.code] || (p.departures || {})[e.code]) return { text: e.rep.name + ' has another order that needs its vessel.' };
  if (!await sp.get('/replicants/' + e.code + '/stars/' + star).catch(refused)) return { text: 'I don’t know the star ' + star + '.' };
  p.study = { who: e.code, name: e.rep.name, back: e.rep.location, q: { star, since: sp.now() } }; sp.save(); return { text: e.rep.name + ' flies to ' + place(p.study.q) + ', studies every topic that is open there and comes back to ' + e.rep.location + '. Its other orders wait that long. Type “research” to follow it.' + pausedNote };
}
