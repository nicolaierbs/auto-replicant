// Order “shop at Sol”: another replicant flies to Riker's Lunar Supplies at SOL-3-1 and buys one of each device the account can't print yet. A Cargo Freighter brings the payment, because a HEAVEN Vessel has no room for materials.
// The freighter belongs to the pilot from then on and leaves first: nothing reaches Sol from home, so it can only be steered there once the replicant is on site.
// At home an Autofactory takes each new device apart and learns its blueprint (guide: trading, decommission). That destroys the device, so the order asks first. Every step follows what the server reports, so it survives restarts and lost replies.
import * as M from './dashboard/model.js';
import { pushes, awaited } from './divert.js';
import { amount, amounts } from './transport.js';

export const PLACE = 'SOL-3-1', LOAD = { structural: 100, volatiles: 100, silicates: 300 }; // what a Belt Surveyor costs, and three times what the other devices did on 2026-12-27
const STAR = 'SOL', KEEPER = 'B3DDEDE7', FIRST = 'belt_surveyor', PATIENCE = 2 * 60000, LATE = 15 * 60000, code = d => d.device_code, name = d => M.typeName(d.device_type) + ' ' + code(d), plain = t => /^[\w-]{1,60}$/.test(t || '');
const goal = d => (d.travel || {}).final_destination || (d.travel || {}).destination || d.location, starAt = d => M.starOf(goal(d)), upper = t => t.charAt(0).toUpperCase() + t.slice(1);
// Its freighter takes no other transports meanwhile
export const hired = (p, d) => !!p.shop && p.shop.freight === code(d);
// Propulsors against an asteroid are urgent, so the pilot's vessel helps to print them first. After that it starts no print any more.
const pushFirst = p => pushes(p).some(k => !k.calm && !k.served) && p.prints.includes('propulsor'); // calm: hours are left, then the Autofactory is enough. served: it has all it needs
export const setsOut = (p, c) => !!p.shop && p.shop.who === c && !!p.shop.paid && !p.shop.back && !pushFirst(p);

// What comes next: { text } with act: [path, body, message] or take, buy, finished. stuck: worth a message, because it does not go on by itself.
export function nextStep(p, s, now) {
  const u = p.shop, e = s.all.find(x => x.code === u.who); if (!e) return { text: 'waits until its replicant reports again' };
  const who = e.rep.name, ship = e.rep.hosted_device_code, fleet = [...s.devices, ...s.remote], f = u.freight ? fleet.find(d => code(d) === u.freight) : null, flight = e.rep.travel, at = flight ? null : e.rep.location, there = !!at && M.starOf(at) === STAR, got = u.got || [], known = t => s.L.plans.some(b => b.device_type === t);
  const fly = to => ({ text: 'next: ' + who + ' flies to ' + to, act: ['/replicants/' + u.who + '/travel', { destination: to }, who + ' flies to ' + to], key: u.who }), order = (d, b, text, more = {}) => ({ text: 'next: ' + text, act: ['/devices/' + code(d), b, upper(text)], key: code(d), ...more });

  if (!u.gone && !there) { // at home: first the payment sets off, then the vessel
    if (!u.paid) {
      if (!u.freight) { const x = s.devices.find(d => d.device_type === 'cargo_freighter' && d.location === u.home && !d.travel && d.status === 'idle' && !(d.cargo_used > 0) && !d.attached_to_device_code && !p.pinned[code(d)]); return x ? { text: 'next: load ' + name(x), take: code(x) } : { text: 'waits until a Cargo Freighter is empty at ' + u.home }; }
      if (!f || f.travel || f.status !== 'idle' || f.in_control_range === false) return { text: 'waits until Cargo Freighter ' + u.freight + ' is free' };
      if (f.location !== u.home) return order(f, { command: 'travel', destination: u.home }, 'bring ' + name(f) + ' to ' + u.home);
      if (f.replicant_code !== u.who && !u.kept) return order(f, { command: 'change_owner', target: u.who }, 'hand ' + name(f) + ' over to ' + who + ', who steers it at Sol');
      if (!(f.cargo_used > 0)) { const stock = s.L.inv[u.home] || {}; return M.RES.some(r => (LOAD[r] || 0) > (stock[r] || 0)) ? { text: 'waits until ' + amounts(LOAD) + ' are in stock' } : order(f, { command: 'collect_resources', resources: { ...LOAD } }, 'load ' + amounts(LOAD) + ' into ' + name(f)); }
      return order(f, { command: 'travel', destination: PLACE }, 'send ' + name(f) + ' to ' + PLACE + ' with the payment');
    }
    if (flight) return { text: 'waits until ' + who + ' has arrived at ' + goal(e.rep) };
    if ((p.helps || {})[u.who] || (p.departures || {})[u.who] || [p.foothold, p.scouting].some(o => o && o.who === u.who)) return { text: 'comes after the other order of ' + who };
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
    const left = u.left || {}, g = s.devices.find(d => d.location === PLACE && !d.travel && got.includes(d.device_type) && !left[code(d)]); if (g) return order(g, { command: 'stow', target: ship }, 'take ' + name(g) + ' aboard');
    if (got.some(t => !fleet.some(d => d.device_type === t && (d.stowed_in_device_code === ship || left[code(d)]))) && now - u.bought < PATIENCE) return { text: who + ' waits for the delivery at ' + PLACE };
    if (f && !f.travel && starAt(f) === STAR && f.in_control_range !== false && f.status === 'idle') {
      const rest = Object.fromEntries(M.RES.map(r => [r, Math.min(LOAD[r] || 0, Math.floor((s.L.inv[PLACE] || {})[r] || 0))]).filter(([, n]) => n > 0)); if (!u.rest && !(f.cargo_used > 0) && amount(rest)) return order(f, { command: 'collect_resources', resources: rest }, 'load the rest of the payment, ' + amounts(rest), { rest: true });
      return order(f, { command: 'travel', destination: u.home }, 'send ' + name(f) + ' home');
    }
    return fly(u.home);
  }

  if (at !== u.home) return fly(u.home); // back home
  const stowed = fleet.find(d => d.stowed_in_device_code === ship && got.includes(d.device_type)); if (stowed) return order(stowed, { command: 'deploy' }, 'unload ' + name(stowed));
  const fresh = s.devices.find(d => d.location === u.home && !d.travel && got.includes(d.device_type) && !known(d.device_type) && !(u.apart || []).includes(d.device_type) && !/decommission/.test(d.status || '')); if (fresh) return order(fresh, { command: 'decommission' }, 'take ' + name(fresh) + ' apart to learn its blueprint', { apart: fresh.device_type });
  if (f && f.travel) return { text: who + ' is back, Cargo Freighter ' + u.freight + ' is still on its way' };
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
  const p = planner.p, u = p.shop, sp = planner.sp; if (!u) return; const e = s.all.find(x => x.code === u.who), f = u.freight && [...s.devices, ...s.remote].find(d => code(d) === u.freight), mark = k => { if (!u[k]) { u[k] = now; sp.save(); } };
  if (f && starAt(f) === STAR) mark('paid'); if (e && goal(e.rep) && M.starOf(goal(e.rep)) === STAR) mark('gone'); if (e && !e.rep.travel && e.rep.location === PLACE) mark('there'); if (e && u.gone && !e.rep.travel && e.rep.location === u.home) mark('back');
  const n = nextStep(p, s, now);
  if (n.stuck && u.reported !== n.text) { u.reported = n.text; planner.note('The shopping at Sol: ' + n.text); }
  if (n.take) { u.freight = n.take; planner.movedAt[n.take] = now; sp.save(); return; }
  if (n.finished) { p.shop = null; sp.save(); planner.decision('The shopping at Sol is finished' + ((u.apart || []).length ? ', the Autofactory takes apart: ' + u.apart.map(M.typeName).join(', ') : ''), 'You ordered it'); return; }
  if (n.buy) return buy(planner, s, u, now);
  if (!n.act || now - (planner.movedAt[n.key] || 0) < 9000) return; const [path, b, text] = n.act; planner.movedAt[n.key] = now;
  try { await sp.act('POST', path, b, 'You ordered the shopping at Sol'); }
  catch (err) { const no = err.status >= 400 && err.status < 500 && err.status !== 429; if (no && b.command === 'change_owner') u.kept = true; if (no && b.command === 'stow') { const k = (u.tries ||= {})[n.key] = ((u.tries || {})[n.key] || 0) + 1; if (k >= 3) (u.left ||= {})[n.key] = err.message; } sp.save(); throw err; }
  finally { sp.expire(['devices', 'replicant', 'supplies']); }
  if (n.rest) u.rest = now; if (n.apart) (u.apart ||= []).push(n.apart); planner.note(text);
}
// “cancel shopping”. If the payment is under way already, the replicant still has to fetch the freighter.
export function callOff(p) { const u = p.shop; if (!u.paid) { p.shop = null; return 'The shopping at Sol is called off.'; } if (u.bought) return 'Everything is bought already, it just comes home.'; u.skip = true; return 'Nothing will be bought. The payment is on its way to Sol already, so the flight goes ahead to bring the freighter back.'; }
