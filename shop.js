// Order “shop at Sol”: another replicant flies to Riker's Lunar Supplies at SOL-3-1 and buys one of each device the account can't print yet. A Cargo Freighter brings the payment, because a HEAVEN Vessel has no room for materials.
// The freighter belongs to the pilot from then on and leaves first: nothing reaches Sol from home, so it can only be steered there once the replicant is on site.
// Hardly anything from the shop fits into the hold: the server only stows devices with the feature “stow” (“Cannot stow a belt surveyor”, seen on 2026-12-28). A Surge Platform with four places goes along for them, and what has a surge drive of its own flies home by itself.
// At home an Autofactory takes each new device apart and learns its blueprint (guide: trading, decommission). That destroys the device, so the order asks first. Every step follows what the server reports, so it survives restarts and lost replies.
import * as M from './dashboard/model.js';
import { pushes, awaited } from './divert.js';
import { amount, amounts, largeLoad } from './transport.js';
import { orders } from './delivery.js';
import { ventures } from './pilots.js';

export const PLACE = 'SOL-3-1', LOAD = { structural: 100, volatiles: 100, silicates: 300 }; // what a Belt Surveyor costs, and three times what the other devices did on 2026-12-27
const STAR = 'SOL', KEEPER = 'B3DDEDE7', FIRST = 'belt_surveyor', PATIENCE = 2 * 60000, LATE = 15 * 60000, PLACES = 4, LIFT = 'surge_platform', TRIES = 3, code = d => d.device_code, name = d => M.typeName(d.device_type) + ' ' + code(d), plain = t => /^[\w-]{1,60}$/.test(t || '');
const goal = d => (d.travel || {}).final_destination || (d.travel || {}).destination || d.location, starAt = d => M.starOf(goal(d)), upper = t => t.charAt(0).toUpperCase() + t.slice(1);
const can = (d, x) => (d.features || []).includes(x), hanging = d => (d.attached_devices || []).length, gaveUp = (u, d, command) => (((u.no || {})[code(d)] || {})[command] || 0) >= TRIES;
// Its freighter and its carrier take nothing else meanwhile
export const hired = (p, d) => !!p.shop && [p.shop.freight, p.shop.lift].includes(code(d));
// Propulsors against an asteroid are urgent, so the pilot's vessel helps to print them first. After that it starts no print any more.
const pushFirst = p => pushes(p).some(k => !k.calm && !k.served) && p.prints.includes('propulsor'); // calm: hours are left, then the Autofactory is enough. served: it has all it needs
export const setsOut = (p, c) => !!p.shop && p.shop.who === c && !!p.shop.paid && !!(p.shop.lifted || p.shop.gone) && !p.shop.back && !pushFirst(p);

// What comes next: { text } with act: [path, body, message] or take, buy, finished. stuck: worth a message, because it does not go on by itself.
export function nextStep(p, s, now) {
  const u = p.shop, e = s.all.find(x => x.code === u.who); if (!e) return { text: 'waits until its replicant reports again' };
  const who = e.rep.name, ship = e.rep.hosted_device_code, fleet = [...s.devices, ...s.remote], f = u.freight ? fleet.find(d => code(d) === u.freight) : null, flight = e.rep.travel, at = flight ? null : e.rep.location, there = !!at && M.starOf(at) === STAR, got = u.got || [], known = t => s.L.plans.some(b => b.device_type === t);
  const fly = to => ({ text: 'next: ' + who + ' flies to ' + to, act: ['/replicants/' + u.who + '/travel', { destination: to }, who + ' flies to ' + to], key: u.who }), order = (d, b, text, more = {}) => ({ text: 'next: ' + text, act: ['/devices/' + code(d), b, upper(text)], key: code(d), ...more });
  // The carrier on its way to the shop: a free one from the base with enough places, otherwise a new one is printed. null: there is none to wait for
  const lift = u.lift ? fleet.find(d => code(d) === u.lift) : null, carry = places => {
    if (!u.lift) {
      const x = s.devices.filter(d => can(d, 'surge') && can(d, 'attach') && !can(d, 'cradle') && d.location === u.home && !d.travel && d.status === 'idle' && !hanging(d) && !d.stowed_in_device_code && !d.attached_to_device_code && !p.pinned[code(d)] && !largeLoad(p, code(d), true) && !orders(p).some(a => a.carrier === code(d)) && (d.attach_capacity || 1) >= places).sort((a, b) => (a.attach_capacity || 1) - (b.attach_capacity || 1))[0];
      if (x) return { text: 'next: take ' + name(x) + ' along for what doesn’t fit into the vessel', hire: code(x) }; if (!s.costs[LIFT]) return null;
      const wait = { text: 'waits until a Surge Platform is printed for what doesn’t fit into the vessel' }; return p.prints.includes(LIFT) || s.running.some(x => x.type === LIFT) || s.printer.some(d => d.waitingPrints.includes(LIFT)) ? wait : { ...wait, print: true };
    }
    if (!lift || lift.travel) return { text: 'waits until its carrier ' + u.lift + ' has arrived', until: lift && lift.travel.arrives_at ? Date.parse(lift.travel.final_arrives_at || lift.travel.arrives_at) : null };
    if (lift.location !== u.home) return order(lift, { command: 'travel', destination: PLACE }, 'bring ' + name(lift) + ' to ' + PLACE);
    if (lift.replicant_code !== u.who && !u.own) return order(lift, { command: 'change_owner', target: u.who }, 'hand ' + name(lift) + ' over to ' + who + ', who steers it at Sol');
    return order(lift, { command: 'travel', destination: PLACE }, 'send ' + name(lift) + ' to ' + PLACE + ' for what doesn’t fit into the vessel');
  };

  if (!u.gone && !there) { // at home: first the payment sets off, then the carrier, then the vessel
    const lifting = u.lifted || u.skip || gaveUp(u, { device_code: u.lift }, 'travel') ? null : carry(PLACES); if (lifting && (lifting.hire || lifting.print)) return lifting;
    if (!u.paid) {
      if (!u.freight) { const x = s.devices.find(d => d.device_type === 'cargo_freighter' && d.location === u.home && !d.travel && d.status === 'idle' && !(d.cargo_used > 0) && !d.attached_to_device_code && !p.pinned[code(d)]); return x ? { text: 'next: load ' + name(x), take: code(x) } : { text: 'waits until a Cargo Freighter is empty at ' + u.home }; }
      if (!f || f.travel || f.status !== 'idle' || f.in_control_range === false) return { text: 'waits until Cargo Freighter ' + u.freight + ' is free' };
      if (f.location !== u.home) return order(f, { command: 'travel', destination: u.home }, 'bring ' + name(f) + ' to ' + u.home);
      if (f.replicant_code !== u.who && !u.kept) return order(f, { command: 'change_owner', target: u.who }, 'hand ' + name(f) + ' over to ' + who + ', who steers it at Sol');
      if (!(f.cargo_used > 0)) { const stock = s.L.inv[u.home] || {}; return M.RES.some(r => (LOAD[r] || 0) > (stock[r] || 0)) ? { text: 'waits until ' + amounts(LOAD) + ' are in stock' } : order(f, { command: 'collect_resources', resources: { ...LOAD } }, 'load ' + amounts(LOAD) + ' into ' + name(f)); }
      return order(f, { command: 'travel', destination: PLACE }, 'send ' + name(f) + ' to ' + PLACE + ' with the payment');
    }
    if (lifting) return lifting;
    if (flight) return { text: 'waits until ' + who + ' has arrived at ' + goal(e.rep) };
    if ((p.helps || {})[u.who] || (p.departures || {})[u.who] || [...ventures(p), p.scouting].some(o => o && o.who === u.who)) return { text: 'comes after the other order of ' + who };
    if (pushFirst(p)) return { text: who + ' leaves once the Propulsors for ' + awaited(p, s).object + ' are printed, the payment is on its way' };
    if (e.rep.printing || (e.rep.print_queue || []).length) return { text: who + ' leaves once its vessel has finished printing, the payment is on its way' };
    return fly(PLACE);
  }
  if (flight) return { text: who + ' is on its way to ' + goal(e.rep), until: flight.arrives_at ? Date.parse(flight.arrives_at) : null };

  if (there) {
    if (!u.bought) {
      if (at !== PLACE) return fly(PLACE);
      if (!f || f.travel || starAt(f) !== STAR || f.in_control_range === false || f.status !== 'idle') return { text: who + ' is at ' + PLACE + ' and waits for the payment in Cargo Freighter ' + u.freight, stuck: now - (u.there || now) > LATE && !(f && f.travel) };
      if (f.location !== PLACE) return order(f, { command: 'travel', destination: PLACE }, 'bring ' + name(f) + ' to ' + PLACE);
      if (f.cargo_used > 0) return order(f, { command: 'deposit_resources' }, 'unload the payment at ' + PLACE);
      return { text: 'next: ' + who + ' buys what you can’t print yet', buy: true };
    }
    const mine = s.devices.filter(d => d.location === PLACE && !d.travel && !d.attached_to_device_code && !d.stowed_in_device_code && got.includes(d.device_type));
    const g = mine.find(d => can(d, 'stow') && !gaveUp(u, d, 'stow')); if (g) return order(g, { command: 'stow', target: ship }, 'take ' + name(g) + ' aboard');
    const y = mine.find(d => can(d, 'surge') && !gaveUp(u, d, 'travel')); if (y) return order(y, { command: 'travel', destination: u.home }, 'send ' + name(y) + ' home, it flies by itself');
    if (got.some(t => !fleet.some(d => d.device_type === t)) && now - u.bought < PATIENCE) return { text: who + ' waits for the delivery at ' + PLACE };
    const rest = mine.filter(d => !gaveUp(u, d, 'attach')), here = lift && !lift.travel && lift.location === PLACE;
    if (rest.length && here && hanging(lift) < (lift.attach_capacity || 1)) return order(lift, { command: 'attach', device: code(rest[0]) }, 'attach ' + name(rest[0]) + ' to ' + name(lift));
    // Once the carrier is on its way home, nobody calls it back
    const step = !here && !u.returned && (rest.length || (lift && lift.travel)) && !gaveUp(u, { device_code: u.lift }, 'travel') ? carry(rest.length) : null; if (step) return step.act || step.hire || step.print ? step : { ...step, text: who + ' stays at ' + PLACE + (rest.length ? ' with ' + rest.map(name).join(', ') : '') + ' and ' + step.text };
    if (here) return order(lift, { command: 'travel', destination: u.home }, 'send ' + name(lift) + ' home' + (hanging(lift) ? ' with ' + lift.attached_devices.map(x => M.typeName(x.device_type || (fleet.find(d => code(d) === code(x)) || {}).device_type)).join(', ') : ''), { returned: true });
    if (f && !f.travel && starAt(f) === STAR && f.in_control_range !== false && f.status === 'idle') {
      const rest = Object.fromEntries(M.RES.map(r => [r, Math.min(LOAD[r] || 0, Math.floor((s.L.inv[PLACE] || {})[r] || 0))]).filter(([, n]) => n > 0)); if (!u.rest && !(f.cargo_used > 0) && amount(rest)) return order(f, { command: 'collect_resources', resources: rest }, 'load the rest of the payment, ' + amounts(rest), { rest: true });
      return order(f, { command: 'travel', destination: u.home }, 'send ' + name(f) + ' home');
    }
    return { ...fly(u.home), behind: mine.map(name) };
  }

  if (at !== u.home) return fly(u.home); // back home
  const stowed = fleet.find(d => d.stowed_in_device_code === ship && got.includes(d.device_type)); if (stowed) return order(stowed, { command: 'deploy' }, 'unload ' + name(stowed));
  if (lift && !lift.travel && lift.location === u.home && hanging(lift)) return order(lift, { command: 'detach' }, 'unload ' + name(lift));
  const fresh = s.devices.find(d => d.location === u.home && !d.travel && got.includes(d.device_type) && !known(d.device_type) && !(u.apart || []).includes(d.device_type) && !/decommission/.test(d.status || '')); if (fresh) return order(fresh, { command: 'decommission' }, 'take ' + name(fresh) + ' apart to learn its blueprint', { apart: fresh.device_type });
  const late = [f, lift, ...fleet.filter(d => got.includes(d.device_type))].filter(d => d && d.travel && goal(d) === u.home); if (late.length) return { text: who + ' is back, ' + late.map(name).join(', ') + (late.length > 1 ? ' are' : ' is') + ' still on the way' };
  if (f && f.location === u.home && f.cargo_used > 0 && f.status === 'idle') return order(f, { command: 'deposit_resources' }, 'unload ' + name(f));
  return { text: 'is done', finished: true };
}

// One offer of the shop: a single kind of device for nothing but materials
function offer(t) {
  const d = Object.entries((t.rewards || {}).devices || {}), cost = (t.criteria || {}).resources || {}, want = (t.criteria || {}).devices; if (d.length !== 1 || !plain(d[0][0]) || !plain(t.trade_code) || !(t.current_stock > 0) || (want && Object.keys(want).length)) return null;
  return Object.entries(cost).every(([r, n]) => M.RES.includes(r) && n >= 0) ? { code: t.trade_code, type: d[0][0], n: d[0][1], cost } : null;
}
export const choose = (shop, plans, stock, room, tried = []) => (shop.trades || []).map(offer).filter(x => x && !tried.includes(x.code) && !plans.some(b => b.device_type === x.type) && x.n <= room && Object.entries(x.cost).every(([r, n]) => n <= Math.floor(stock[r] || 0)))
  .sort((a, b) => (b.type === FIRST) - (a.type === FIRST) || amount(a.cost) - amount(b.cost))[0] || null;

async function buy(planner, s, u, now) {
  const sp = planner.sp, key = '/locations/' + STAR, e = s.all.find(x => x.code === u.who), end = (text, reason) => { u.bought = now; sp.save(); planner.decision(text, reason); }; if (!u.looked) { u.looked = now; if (sp.d.responses[key]) sp.d.responses[key].t = 0; } // the stock changes daily
  if (u.skip) return end('Nothing is bought at ' + PLACE + ', the freighter comes home', 'You called the shopping off');
  const shop = ((await sp.get(key)).shops || []).find(x => x.location === PLACE && x.owner_replicant_code === KEEPER && plain(x.controller_code)); if (!shop) return end('Riker’s shop is not at ' + PLACE + ' right now', 'Without it there is nothing to buy');
  const ship = [...s.devices, ...s.remote].find(d => code(d) === e.rep.hosted_device_code) || {}, x = choose(shop, s.L.plans, s.L.inv[PLACE] || {}, (ship.stow_capacity || 0) - (ship.stow_used || 0) - (u.got || []).length, u.tried); if (!x) return end(e.rep.name + ' is done at Riker’s shop, bought: ' + ((u.got || []).map(M.typeName).join(', ') || 'nothing'), 'Nothing else there is new to you and affordable');
  (u.tried ||= []).push(x.code); (u.got ||= []).push(x.type); sp.save(); // before the command: a lost reply must not buy it twice
  try { await sp.act('POST', '/devices/' + shop.controller_code + '/trades/' + x.code, {}, 'You can’t print it yet, and taking it apart brings its blueprint'); planner.decision('Bought ' + M.typeName(x.type) + ' for ' + amounts(x.cost), 'You ordered the shopping at Sol'); }
  catch (err) { if (!(err.status >= 400 && err.status < 500) || err.status === 429) throw err; u.got = u.got.filter(t => t !== x.type); planner.note(M.typeName(x.type) + ' can’t be bought: ' + err.message); }
  finally { sp.expire(['devices', 'supplies']); }
}

export async function goShopping(planner, s, now) {
  const p = planner.p, u = p.shop, sp = planner.sp; if (!u) return; const e = s.all.find(x => x.code === u.who), find = c => c && [...s.devices, ...s.remote].find(d => code(d) === c), f = find(u.freight), lift = find(u.lift), mark = k => { if (!u[k]) { u[k] = now; sp.save(); } };
  if (f && starAt(f) === STAR) mark('paid'); if (lift ? starAt(lift) === STAR : !u.lift && !s.costs[LIFT]) mark('lifted'); if (e && goal(e.rep) && M.starOf(goal(e.rep)) === STAR) mark('gone'); if (e && !e.rep.travel && e.rep.location === PLACE) mark('there'); if (e && u.gone && !e.rep.travel && e.rep.location === u.home) mark('back');
  const n = nextStep(p, s, now);
  if (n.stuck && u.reported !== n.text) { u.reported = n.text; planner.note('The shopping at Sol: ' + n.text); }
  if (n.take || n.hire) { u[n.take ? 'freight' : 'lift'] = n.take || n.hire; planner.movedAt[n.take || n.hire] = now; sp.save(); return; }
  if (n.print) { const i = p.prints.findIndex(t => t !== 'propulsor'); p.prints.splice(i < 0 ? p.prints.length : i, 0, LIFT); sp.save(); planner.decision('A Surge Platform goes on the print list', 'What Riker sells doesn’t fit into a vessel, and the platform carries four devices home'); return; }
  if (n.finished) { p.shop = null; sp.save(); planner.decision('The shopping at Sol is finished' + ((u.apart || []).length ? ', the Autofactory takes apart: ' + u.apart.map(M.typeName).join(', ') : ''), 'You ordered it'); return; }
  if (n.buy) return buy(planner, s, u, now);
  if (!n.act || now - (planner.movedAt[n.key] || 0) < 9000) return; const [path, b, text] = n.act; planner.movedAt[n.key] = now;
  try { await sp.act('POST', path, b, 'You ordered the shopping at Sol'); }
  catch (err) { const no = err.status >= 400 && err.status < 500 && err.status !== 429; if (no && b.command === 'change_owner') u[n.key === u.lift ? 'own' : 'kept'] = true; if (no && ['stow', 'attach', 'travel'].includes(b.command)) { const l = (u.no ||= {})[b.device || n.key] ||= {}; l[b.command] = (l[b.command] || 0) + 1; } sp.save(); throw err; }
  finally { sp.expire(['devices', 'replicant', 'supplies']); }
  if (n.behind && n.behind.length) planner.decision(n.behind.join(', ') + (n.behind.length > 1 ? ' stay' : ' stays') + ' at ' + PLACE, 'Neither the vessel nor its carrier could take that along');
  if (n.rest) u.rest = now; if (n.returned) u.returned = now; if (n.apart) (u.apart ||= []).push(n.apart); planner.note(text);
}
// “cancel shopping”. If the payment is under way already, the replicant still has to fetch the freighter, and the carrier too.
export function callOff(p) { const u = p.shop; if (!u.paid) { p.shop = null; return 'The shopping at Sol is called off.'; } if (u.bought) return 'Everything is bought already, it just comes home.'; u.skip = true; return 'Nothing will be bought. The payment is on its way to Sol already, so the flight goes ahead to bring the freighter back' + (u.lifted && u.lift ? ', and Surge Platform ' + u.lift + ' too' : '') + '.'; }
