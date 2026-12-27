// Order “stop at the research centre in DELTA”: a stop on the trail (trail.js). The vessel flies there, the replicant studies every open topic, then the trail goes on.
// According to the guide a datacentre has a “replicant interface”, a device of a game character. A topic brings an achievement and blueprints, once per account, and the replicant has to be at the same place. Not seen in the game yet.
// Names of topics come from the server and only get shown; a request is built from nothing but plain codes.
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
  const sp = planner.sp, end = (text, reason) => { planner.decision(text, reason); sp.expire(['blueprints']); return true; };
  if (n.find) {
    const r = await sp.get('/replicants/' + me + '/scan/devices?device_type=replicant_interface').catch(refused), l = ((r || {}).devices || []).filter(d => d.device_type === 'replicant_interface' && plain(d.device_code) && M.starOf(d.location) === q.star && /^[A-Z0-9-]+$/.test(d.location));
    if (l.length) { q.sites = l.slice(0, 5).map(d => ({ code: d.device_code, at: d.location })); planner.note('Found ' + place(q) + ' at ' + q.sites[0].at); return false; }
    q.looks = (q.looks || 0) + 1; return q.looks < LOOKS ? false : end('No research centre is to be found in ' + q.star + ', the trail goes on', 'You ordered a stop there');
  }
  const site = q.sites[0], list = await sp.get('/devices/' + site.code + '/research').catch(refused), topics = (list || {}).research || [], open = topics.filter(t => !t.completed && plain(t.topic)), t = open.find(x => !(q.tried || []).includes(x.topic));
  if (t) {
    (q.tried ||= []).push(t.topic); const title = short(t.title || t.topic, 60); q.total = (q.total || 0) + 1;
    try { const r = await sp.act('POST', '/devices/' + site.code + '/research/' + t.topic, {}, 'You want everything studied that is open at ' + place(q)) || {}, b = (r.unlocked_blueprints || []).filter(plain); (q.learned ||= []).push(title); planner.decision('“' + title + '” is studied' + (b.length ? ', it unlocked ' + b.map(M.typeName).join(', ') : ''), 'It was open at ' + place(q)); sp.expire(['blueprints']); }
    catch (e) { if (!(e.status >= 400 && e.status < 500 && e.status !== 429)) { q.tried.pop(); q.total--; throw e; } (q.closed ||= []).push(title); planner.note('“' + title + '” can’t be studied: ' + short(e.message, 160)); }
    return false;
  }
  if (q.sites.length > 1) { q.sites.shift(); return false; }
  const done = q.learned || [], shut = q.closed || [];
  return end(done.length || shut.length ? 'The stop at ' + place(q) + ' is over: ' + [done.length && done.length + ' studied', shut.length && shut.length + ' not possible yet (' + shut.join(', ') + ')'].filter(Boolean).join(', ') : topics.length ? 'Everything at ' + place(q) + ' is studied already' : 'No topic is offered at ' + place(q) + ' right now', 'You ordered a stop there');
}
