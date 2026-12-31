// Printers: every Autofactory and vessel at the base, also those of other replicants. Splits the print list between them and remembers what was ordered where.
import * as M from './dashboard/model.js';
import { stillToPrint, focus } from './foothold.js';
import { mainOnly, view, ventures, mainFoothold } from './pilots.js';
import { setsOff } from './trail.js';
import { setsOut } from './shop.js';
import { helping } from './transport.js';
import { plugged, mayPrint } from './simulate.js';
import { setsOut as offToStation } from './station-jobs.js';
import { setsOut as offToSite } from './contribute.js';
import { setsOut as offExploring } from './expedition.js';
import { factoryOnly, REGULATOR } from './terraform.js';
import { studies } from './study.js';
import { hunts, mayPrint as forBill } from './bill.js';

const MIN = 60000, LONG = 3600; // seconds: longer prints would tie up the vessel for too long, it can neither fly nor do anything else meanwhile
const types = l => (l || []).map(q => typeof q === 'string' ? q : q.device_type);
const time = d => d && (d.started_at || d.completes_at);

// What can be used now. The vessel only counts at the base; a compacted Autofactory does not print. crew: other replicants whose vessels are at the base too.
export function printer(devices, rep, here, present, crew = []) {
  const f = devices.filter(d => d.device_type === 'autofactory' && d.location === here && !d.travel && !d.stowed_in_device_code && !d.attached_to_device_code && d.in_control_range !== false && !/compact|unfurl|offline/.test(d.status || '')).map(d => ({ code: d.device_code, factory: true, printJob: d.printing || null, waitingPrints: types(d.print_queue) }));
  return [...f, ...(present ? [ship(rep)] : []), ...crew.map(e => ({ ...ship(e.rep), unit: e.code, name: e.rep.name + '’s vessel' }))];
}
// What a printer may start: null for anything, otherwise only these. Before leaving for a foothold a vessel prints only what goes along, and whoever is about to leave prints nothing.
export function limits(p, s, d) {
  if (d.factory) return null; const own = d.unit ? ventures(p).find(k => k.who === d.unit) : mainFoothold(p), kit = () => stillToPrint(focus(p, own, s.devices), view(s, own));
  if (hunts(p, d.unit || (s.E || {}).code)) return forBill(p); if (d.unit) return (p.scouting || {}).who === d.unit || (p.departures || {})[d.unit] || setsOut(p, d.unit) || offToStation(p, d.unit) || offToSite(p, d.unit) || offExploring(p, d.unit) || studies(p, d.unit) || helping(p, s, d.unit) ? [] : plugged(p, d.unit) ? mayPrint(p, d.unit) : own ? kit() : null;
  return p.departure || (s.E && helping(p, s, s.E.code)) || mainOnly(p.scouting) || (p.sol && p.sol.ready) || setsOff(p, s) ? [] : own ? kit() : null;
}
export const ship = rep => ({ code: rep.hosted_device_code, factory: false, printJob: rep.printing || null, waitingPrints: types(rep.print_queue) });
// Everything being printed right now, wherever. It is paid for since the start.
export const ongoing = (devices, ...reps) => [...reps.map(r => ({ code: r.hosted_device_code, d: r.printing })), ...devices.filter(d => !reps.some(r => r.hosted_device_code === d.device_code)).map(d => ({ code: d.device_code, d: d.printing }))].filter(x => x.d)
  .map(x => ({ code: x.code, type: x.d.device_type, from: x.d.started_at ? Date.parse(x.d.started_at) : null, until: x.d.completes_at ? Date.parse(x.d.completes_at) : null }));

// Is an Autofactory being built or has just been finished? Then the end of that print, otherwise null. Long prints wait for it, even if it shows up late in the device list.
export function factorySoon(running, events, now) {
  const l = running.find(x => x.type === 'autofactory'); if (l) return l.until || now;
  const e = events.find(x => x.event === 'print.completed' && (x.payload || {}).device_type === 'autofactory' && now - Date.parse(x.created_at) < 5 * MIN); return e ? Date.parse(e.created_at) : null;
}

// Who takes a print: a free Autofactory first. The vessel only helps with short prints while there is an Autofactory.
// Terraforming devices only go to an Autofactory.
export const choose = (all, free, duration, type = '') => free.find(d => d.factory) || (factoryOnly(type) ? null : free.find(d => duration <= LONG || !all.some(x => x.factory))) || null;

// For each entry of the print list: the printer it lies with already, otherwise null
export function assignment(p, all, now) {
  const who = p.prints.map(() => null), take = (type, code) => { const i = p.prints.findIndex((t, j) => t === type && !who[j]); if (i >= 0) who[i] = code; };
  for (const d of all) { d.waitingPrints.forEach(t => take(t, d.code)); const m = p.printer[d.code]; if (!d.waitingPrints.length && m && m.order && now - m.sent <= MIN) take(m.order, d.code); }
  return who;
}
const memo = (p, code) => p.printer[code] ||= { stamp: null, order: null, sent: 0 };
export const alreadyThere = (p, all) => { for (const d of all) if (d.printJob) memo(p, d.code).stamp = time(d.printJob); }; // what is running does not count for the list
// Position for “next”: at the front, unless every suitable printer is booked further ahead. What only waits for material in an Autofactory can be overtaken. What a printer has only just received is paid for.
export function frontIndex(p, all, duration, now) { const w = assignment(p, all, now); if (choose(all, all.filter(d => !d.waitingPrints.length || (d.factory && !d.printJob)), duration)) return 0; let i = 0; while (w[i]) i++; return i; }

const own = d => d.factory ? ' with Autofactory ' + d.code : d.unit ? ' on ' + d.name : '';
// Take started prints off the list. Before every order, because it counts what is on the list and what is running, and a print that has just started would count twice.
export function crossOff(planner, s, now) {
  const p = planner.p, all = s.printer; if (!p.on || !s.present) return;
  for (const d of all) {
    const m = memo(p, d.code), key = time(d.printJob); if (!key || key === m.stamp) continue;
    m.stamp = key; const type = d.printJob.device_type, who = assignment(p, all, now), open = p.prints.map((_, i) => i).filter(i => !who[i] || who[i] === d.code);
    const i = m.order === type ? open.find(j => p.prints[j] === type) : p.prints[open[0]] === type ? open[0] : undefined; if (i === undefined) continue;
    p.prints.splice(i, 1); m.sent = 0; m.order = null; planner.note('Printing ' + M.typeName(type) + own(d));
  }
}
// Components: devices a print uses up besides materials, five Compute Cores for a Processing Array. They have to lie at the base with nothing else to do. For each entry of the print list what it still lacks, { type: number }; the parts of a regulator are kept for it by the order.
export function lackingParts(p, s) {
  const at = s.devices.filter(d => d.location === s.here && !d.travel && !d.stowed_in_device_code && !d.attached_to_device_code), have = {}, kept = {}, parts = (p.world || {}).parts || [];
  for (const d of at) { const t = d.device_type; if (parts.includes(d.device_code)) kept[t] = (kept[t] || 0) + 1; else if (/^(idle|inactive)?$/.test(d.status || '') && !d.delivery && !d.reserved && !d.kept && !d.busy && !d.stays && !p.pinned[d.device_code]) have[t] = (have[t] || 0) + 1; }
  return p.prints.map(type => { const lack = {}; for (const [t, n] of Object.entries((s.components || {})[type] || {})) { let open = n; for (const from of type === REGULATOR ? [kept, have] : [have]) { const x = Math.min(open, from[t] || 0); if (x) { from[t] -= x; open -= x; } } if (open) lack[t] = open; } return lack; });
}
// What nobody is printing yet goes on the list right ahead of the print that needs it. Not at once, because a finished one takes a moment to show up.
function addParts(planner, s, now) {
  const p = planner.p, lack = lackingParts(p, s), since = planner.partsSince ||= {}, short = {}; for (const l of lack) for (const t in l) short[t] = (short[t] || 0) + l[t];
  for (const t in since) if (!short[t]) delete since[t];
  for (const t in short) {
    const n = short[t] - p.prints.filter(x => x === t).length - s.running.filter(x => x.type === t).length; if (n <= 0 || !s.costs[t]) { delete since[t]; continue; } if (now - (since[t] ??= now) < MIN) continue;
    const i = lackingParts(p, s).findIndex(l => l[t]), type = p.prints[i]; p.prints.splice(i, 0, ...Array(n).fill(t)); delete since[t]; planner.sp.save(); planner.decision(n + ' ' + M.typeName(t) + (n === 1 ? ' goes' : 's go') + ' on the print list', M.typeName(type) + ' is made of ' + (n === 1 ? 'it' : 'them'));
  }
}
// One step: serve free printers in order
export async function runPrinters(planner, s, now) {
  crossOff(planner, s, now); addParts(planner, s, now); const p = planner.p, all = s.printer, withNew = s.soon ? [...all, { factory: true }] : all;
  // If something in an Autofactory only waits for material, it makes way for a print further up that has everything and finds no other free printer
  for (const d of all) {
    const lying = assignment(p, all, now), i = lying.indexOf(d.code); if (!d.factory || d.printJob || d.waitingPrints.length !== 1 || i < 1 || now < (planner.lock['Autofactory ' + d.code] || 0)) continue;
    const present = { ...s.stock }, others = all.filter(x => x !== d && !x.printJob && !x.waitingPrints.length), type = p.prints.slice(0, i).find((t, j) => { const k = s.costs[t] || {}, enough = !M.RES.some(r => (k[r] || 0) > (present[r] || 0)); for (const r of M.RES) present[r] = (present[r] || 0) - (k[r] || 0); return enough && !lying[j] && !choose(all, others, s.duration[t] || 0, t); }); if (!type) continue;
    await planner.attempt('Autofactory ' + d.code, 2 * MIN, async () => { await planner.sp.act('POST', '/devices/' + d.code, { command: 'dequeue_print', index: 0 }, M.typeName(type) + ' is further up the print list and has all its materials'); Object.assign(memo(p, d.code), { order: null, sent: 0 }); planner.note(M.typeName(p.prints[i]) + ' makes room for ' + M.typeName(type) + ' in Autofactory ' + d.code); }); return;
  }
  const who = assignment(p, all, now), supplies = { ...s.stock }, lock = d => d.unit ? 'Printing on ' + d.name : 'Autofactory ' + d.code, only = new Map(all.map(d => [d, limits(p, s, d)]));
  const free = s.hold ? [] : all.filter(d => !d.printJob && !d.waitingPrints.length && !who.includes(d.code) && now - memo(p, d.code).sent > MIN && (!(d.factory || d.unit) || now >= (planner.lock[lock(d)] || 0)) && (!only.get(d) || only.get(d).length));
  // The order is the priority: what is further up keeps its material. Only the first one that has to wait is ordered ahead.
  let waiting = false; const lack = lackingParts(p, s); // without its components a print would only block the Autofactory
  for (const [i, type] of [...p.prints].entries()) {
    const k = s.costs[type] || {}, missing = M.RES.some(r => (k[r] || 0) > (supplies[r] || 0)), d = !who[i] && !(missing && waiting) && !Object.keys(lack[i]).length ? choose(withNew, free.filter(x => !only.get(x) || only.get(x).includes(type)), s.duration[type] || 0, type) : null;
    for (const r of M.RES) supplies[r] = (supplies[r] || 0) - (k[r] || 0);
    if (!d || missing) waiting = true; if (!d) continue;
    free.splice(free.indexOf(d), 1); const m = memo(p, d.code); m.sent = now; m.order = type;
    if (!d.factory && !d.unit) { await planner.sp.act('POST', '/replicants/' + s.E.code + '/print', { device_type: type }, 'Next on the print list, and the printer is free'); continue; }
    // If the Autofactory or the vessel of another replicant refuses, only that rests briefly, the rest of the plan goes on
    await planner.attempt(lock(d), 2 * MIN, () => d.unit ? planner.sp.act('POST', '/replicants/' + d.unit + '/print', { device_type: type }, 'Next on the print list, and ' + d.name + ' is free at the base') : planner.sp.act('POST', '/devices/' + d.code, { command: 'enqueue_print', device_type: type }, 'Next on the print list, and the Autofactory is free'));
    if ((planner.lock[lock(d)] || 0) > now) m.order = null;
  }
}
