// Order “contribute … to …”: a replicant carries devices to the site of a megastructure and hands them over. There they are used up, and the leaderboard counts the material in them.
// First everything is printed at the base, while the vessel goes on with its other work. Once the last one is there, the vessel is taken out of everything else, loads, flies, hands over and comes back.
// Every step follows what the server reports, so it survives restarts and lost replies. From the guide (megastructures), not seen yet.
import * as M from './dashboard/model.js';
import { orders } from './delivery.js';

const TRIES = 3, BATCH = 8, PIN = 'megastructure', code = d => d.device_code, sum = o => Object.values(o || {}).reduce((a, b) => a + b, 0), gone = err => err.status >= 400 && err.status < 500 && err.status !== 429, short = (t, n = 160) => String(t || '').slice(0, n);
const loose = d => !d.travel && !d.stowed_in_device_code && !d.attached_to_device_code && !d.delivery && /^(idle|inactive|deployed)?$/.test(d.status || '');
export const things = (type, n) => n.toLocaleString('en-US') + ' ' + M.typeName(type) + (n === 1 ? '' : 's');
// From then on its vessel does nothing else, and prints nothing for the base
export const setsOut = (p, c) => !!p.gift && p.gift.who === c && !!p.gift.locked;

// What a site still takes: { type: number }. The guide shows needed and contributed, the server may also say required, current and remaining. null: that place is no megastructure.
export function needs(place) {
  const m = (place || {}).megastructure; if (!m) return null; const l = Array.isArray(m.requirements) ? m.requirements.map(x => [x.device_type || x.type, x]) : Object.entries(m.requirements || {});
  return Object.fromEntries(l.map(([t, x]) => [t, typeof x === 'number' ? x : x.complete ? 0 : x.remaining ?? Math.max(0, (x.required ?? x.needed ?? 0) - (x.current ?? x.contributed ?? 0))]).filter(([t, n]) => /^[a-z_]{1,40}$/.test(t || '') && n > 0));
}
// Seen on 2026-12-30: progress_percentage from 0 to 100, title, contributors, your_total_value. The guide says progress.
export const progressOf = place => { const m = (place || {}).megastructure || {}, n = Number(m.progress_percentage ?? m.progress); return n >= 0 ? Math.round(m.progress_percentage === undefined && n <= 1 ? n * 100 : n) : null; };
// What a site needs and what of it we could bring: the most material per hour of printing first
export function offers(place, s, room = 49) {
  return Object.entries(needs(place) || {}).map(([type, n]) => { const cost = s.costs[type], b = s.L.plans.find(x => x.device_type === type), worth = sum(cost), stock = cost ? Math.floor(Math.min(...Object.entries(cost).map(([r, x]) => (s.stock[r] || 0) / x))) : 0; return { type, n, known: !!cost, worth, time: (b || {}).print_time || 0, can: cost ? Math.min(n, stock, room) : 0 }; }).sort((a, b) => b.known - a.known || b.worth / (b.time || 1) - a.worth / (a.time || 1));
}

// What comes next: { text } with acts: [[path, body, message]], give: [codes], print: number, lock or finished
export function nextStep(p, s) {
  const u = p.gift, e = s.all.find(x => x.code === u.who); if (!e) return { text: 'waits until its replicant reports again' };
  const who = e.rep.name, ship = e.rep.hosted_device_code, fleet = [...s.devices, ...s.remote], v = fleet.find(d => code(d) === ship) || {}, flight = e.rep.travel, at = flight ? null : e.rep.location, mine = fleet.filter(d => d.device_type === u.type), hold = mine.filter(d => d.stowed_in_device_code === ship);
  const open = Math.max(0, u.n - (u.given || 0)), over = !!u.over || !open, fly = to => ({ text: 'next: ' + who + ' flies to ' + to, acts: [['/replicants/' + u.who + '/travel', { destination: to }, who + ' flies to ' + to]] }), few = (l, f, text) => ({ text, acts: l.slice(0, BATCH).map(f) });
  const lacking = () => { const ready = mine.filter(d => d.location === u.home && loose(d)).length, lacks = open - hold.length - ready, coming = p.prints.filter(t => t === u.type).length + s.running.filter(x => x.type === u.type).length + s.printer.reduce((a, x) => a + x.waitingPrints.filter(t => t === u.type).length, 0); return lacks > 0 ? { text: 'waits until ' + things(u.type, open) + ' are printed, ' + (open - lacks) + ' are ready', ...(coming < lacks ? { print: lacks - coming } : {}) } : null; };
  if (!u.locked) {
    const l = lacking(); if (l) return l; if (flight || at !== u.home) return { text: 'has everything ready and waits until ' + who + ' is back at ' + u.home };
    if ((p.departures || {})[u.who] || v.status !== 'idle' || v.printing || (e.rep.print_queue || []).length || v.cargo_used > 0 || orders(p).some(a => a.carrier === ship) || (p.freight || {})[ship]) return { text: 'has everything ready and waits until ' + who + '’s vessel is free' };
    return { text: 'next: load ' + who + '’s vessel', lock: true };
  }
  if (flight) return { text: who + ' is on its way to ' + (flight.final_destination || flight.destination) + (hold.length ? ' with ' + things(u.type, hold.length) : ''), until: Date.parse(flight.final_arrives_at || flight.arrives_at) || null };
  if (at === u.home && !u.gone) {
    const l = lacking(); if (l) return l; const lacks = open - hold.length, room = (v.stow_capacity ?? 50) - (v.stow_used ?? 0);
    if (lacks > 0 && room > 0 && !over) return few(mine.filter(d => d.location === u.home && loose(d)).slice(0, Math.min(lacks, room)), d => d.replicant_code !== u.who && !(u.kept || []).includes(code(d)) ? ['/devices/' + code(d), { command: 'change_owner', target: u.who }, 'hand ' + M.typeName(u.type) + ' ' + code(d) + ' over to ' + who] : ['/devices/' + code(d), { command: 'stow', target: ship }, 'take ' + M.typeName(u.type) + ' ' + code(d) + ' aboard'], 'loads ' + things(u.type, open) + ', ' + hold.length + ' are aboard');
    if (over || !hold.length) return hold.length ? few(hold, d => ['/devices/' + code(d), { command: 'deploy' }, 'unload ' + M.typeName(u.type) + ' ' + code(d)], 'unloads') : { text: 'is done', finished: true };
    return e.rep.printing || (e.rep.print_queue || []).length ? { text: who + ' leaves once its vessel has finished printing' } : fly(u.site);
  }
  if (at === u.site && !over) {
    if (hold.length) return few(hold, d => ['/devices/' + code(d), { command: 'deploy' }, 'set down ' + M.typeName(u.type) + ' ' + code(d)], who + ' unloads at ' + u.site);
    const here = mine.filter(d => d.location === u.site && loose(d) && (u.codes || []).includes(code(d))); if (here.length) return { text: 'next: hand over ' + things(u.type, here.length) + ' at ' + u.site, give: here.map(code) };
  }
  if (at === u.home) return hold.length ? few(hold, d => ['/devices/' + code(d), { command: 'deploy' }, 'unload ' + M.typeName(u.type) + ' ' + code(d)], 'unloads what was left over') : { text: 'is done', finished: true };
  return over || u.empty || !hold.length ? fly(u.home) : fly(u.site);
}

export async function contribute(planner, s, now) {
  const p = planner.p, u = p.gift, sp = planner.sp; if (!u) return; const e = s.all.find(x => x.code === u.who); if (!e) return; u.name = e.rep.name; if (u.locked) p.pinned[e.rep.hosted_device_code] = PIN; // nothing else sends it away meanwhile
  const at = e.rep.travel ? null : e.rep.location; if (u.locked && !u.gone && M.starOf(at || (e.rep.travel || {}).final_destination || (e.rep.travel || {}).destination) !== M.starOf(u.home)) { u.gone = now; sp.save(); }
  if (u.lost && at === u.site) { const l = new Set([...s.devices, ...s.remote].map(code)); u.given = Math.max(u.given || 0, (u.codes || []).filter(c => !l.has(c)).length); u.lost = false; sp.save(); } // the reply got lost: whatever is gone was accepted
  const n = nextStep(p, s);
  if (n.print) { for (let i = 0; i < n.print; i++) await planner.addPrint(u.type); planner.decision(things(u.type, n.print) + (n.print === 1 ? ' goes' : ' go') + ' on the print list', 'You ordered the contribution to ' + u.site); return; }
  if (n.lock) { u.locked = now; p.pinned[e.rep.hosted_device_code] = PIN; sp.save(); return; }
  if (n.finished) { p.gift = null; delete p.pinned[e.rep.hosted_device_code]; sp.save(); planner.decision('The contribution to ' + u.site + ' is finished: ' + things(u.type, u.given || 0) + ' handed over' + (u.why ? '. ' + u.why : ''), 'You ordered it'); return; }
  if (n.give) {
    try {
      const r = await sp.act('POST', '/locations/' + u.site + '/contribute', { devices: n.give }, 'You ordered the contribution'), took = (r && r.accepted) || [], no = (r && r.rejected) || []; u.given = (u.given || 0) + took.length;
      if (!took.length || no.length) { u.over = true; u.why = things(u.type, no.length || n.give.length) + (no.length === 1 ? ' was' : ' were') + ' not accepted' + (no[0] && no[0].reason ? ': ' + short(no[0].reason) : ''); }
      planner.decision(u.name + ' handed over ' + things(u.type, took.length) + ' at ' + u.site, 'You ordered the contribution');
    } catch (err) { if (!gone(err)) { u.lost = true; sp.save(); throw err; } if ((u.refused = (u.refused || 0) + 1) >= TRIES) { u.over = true; u.why = 'The site refused: ' + short(err.message); planner.decision(u.why, 'It was refused ' + TRIES + ' times'); } sp.save(); throw err; }
    finally { sp.expire(['devices', 'boards']); }
    sp.save(); return;
  }
  if (!n.acts || !n.acts.length || now - (planner.movedAt['gift'] || 0) < 9000) return; planner.movedAt['gift'] = now;
  try {
    for (const [path, b, text] of n.acts) {
      try { await sp.act('POST', path, b, 'You ordered the contribution to a megastructure'); if (b.command === 'stow') (u.codes ||= []).push(path.split('/')[2]); if (b.destination) planner.note(text); }
      catch (err) { if (b.command === 'change_owner' && gone(err)) { (u.kept ||= []).push(path.split('/')[2]); continue; } throw err; }
    }
  } finally { sp.expire(['devices', 'replicant']); sp.save(); }
}
// “cancel contribution”. What is aboard comes home again, what is handed over is gone.
export function callOff(p) {
  const u = p.gift; if (!u.locked) { p.gift = null; return 'The contribution is called off. What is printed already stays at the base.'; }
  u.over = true; return u.gone ? u.name + ' comes home without handing over anything more.' : 'The contribution is called off, the vessel gets unloaded.';
}

export function startGift(planner, s, { e, site, title, type, n }) { planner.p.gift = { who: e.code, name: e.rep.name, home: planner.p.place || s.place, site, title, type, n, given: 0, codes: [], since: planner.sp.now() }; planner.sp.save(); }

// What the prompt box understands about it. null: the text is about something else.
export async function contributeCommand(text, { sp, planner, s, who, ok, findType, pausedNote }) {
  const p = planner.p, k = text.toLowerCase().replace(/[.!?]+$/, ''); let m;
  if (/^(?:the |my |show )?contributions?$/.test(k)) return { text: p.gift ? status(p, s) : 'No contribution to a megastructure is ordered. “contribute 20 compute cores to PLACE” orders one.' };
  if (/^(?:cancel|stop) (?:the |my )?contributions?$/.test(k)) { if (!p.gift) return { text: 'No contribution is ordered.' }; const t = callOff(p); sp.save(); return { text: t }; }
  const look = k.match(/^(?:show )?(?:the )?(?:megastructure|site)(?: at)? ([a-z]+(?:-[a-z0-9]+)+)$/), order = text.match(/^(?:please )?contribute (?:(\d{1,2}) |an? )?(.+?) to (?:the )?(?:megastructure |site )?(?:at )?([A-Z]+(?:-[A-Z0-9]+)+)[.!?]*$/i); if (!look && !order) return null;
  const site = (look ? look[1] : order[3]).toUpperCase(), key = '/locations/' + site; if (sp.d.responses[key]) sp.d.responses[key].t = 0; // how much is still needed changes by the minute
  const place = await sp.get(key), open = needs(place); if (!open) return { text: site + ' is no megastructure, or nobody has scanned it yet.' };
  const name = short((place.megastructure || {}).title || (place.megastructure || {}).name || place.name || site, 60), per = progressOf(place), list = offers(place, s);
  const mine = Number((place.megastructure || {}).your_total_value) || 0, none = list.length && !list.some(x => x.known) ? ['You can print none of it. A blueprint for one of these devices has to come first.'] : [];
  if (look) return { text: [name + ' at ' + site + (per === null ? '' : ', ' + per + '% done') + (list.length ? '. It still takes:' : '. It takes nothing any more.'), ...list.map(x => things(x.type, x.n) + ': ' + (x.known ? x.worth + ' material each, ' + Math.round(x.time / 6) / 10 + ' min to print, stock for ' + x.can : 'blueprint unknown')), ...none, ...(mine ? ['You have brought ' + mine.toLocaleString('en-US') + ' material so far.'] : [])].join('\n') };
  if (p.gift) return { text: 'A contribution is ordered already: ' + status(p, s) };
  const type = findType(order[2], s.L.plans); if (!type) return { text: 'I don’t know that device. ' + name + ' takes ' + (list.filter(x => x.known).map(x => M.typeName(x.type)).join(', ') || 'nothing you can print') + '.' }; if (!open[type]) return { text: name + ' takes no ' + M.typeName(type) + (list.length ? ', but ' + list.map(x => things(x.type, x.n)).join(', ') : ' and nothing else either') + '.' };
  const l = s.all.filter(e => e !== s.E && e.host && /_vessel$/.test(e.host.device_type) && e.host.device_type !== 'racing_vessel').sort((a, b) => (b.host.device_type === 'cargo_vessel') - (a.host.device_type === 'cargo_vessel')), e = who && who !== s.E ? who : l[0]; if (!e || !l.includes(e)) return { text: e ? e.rep.name + ' has no vessel with enough room.' : 'That needs another replicant with a vessel, the one of the plan stays free.' };
  const v = [...s.devices, ...s.remote].find(d => code(d) === e.rep.hosted_device_code) || {}, room = (v.stow_capacity || 10) - 1, n = Math.min(order[1] ? Number(order[1]) : /^contribute an? /i.test(text) ? 1 : room, room, open[type]), cost = s.costs[type] || {}, total = Object.entries(cost).map(([r, x]) => x * n + ' ' + M.RES_NAME[r]).join(', ');
  const what = e.rep.name + ' brings ' + things(type, n) + ' to ' + name + ' at ' + site + ' and hands ' + (n === 1 ? 'it' : 'them') + ' over. What the base lacks is printed first (' + total + ' in all, ' + sum(cost) * n + ' for the leaderboard), and until everything is there ' + e.rep.name + ' goes on with its other work. The site keeps what it gets.'; if (!ok) return { text: what, question: 'Contribute' };
  startGift(planner, s, { e, site, title: name, type, n }); return { text: what + ' Type “contribution” to follow it, “cancel contribution” to call it off.' + (p.on ? '' : pausedNote) };
}
export const status = (p, s) => { const u = p.gift, n = nextStep(p, s); return things(u.type, u.n) + ' for ' + (u.title || u.site) + ': ' + n.text.replace(/^next: /, 'next, ') + (u.given ? ', ' + u.given + ' handed over' : '') + '.'; };
