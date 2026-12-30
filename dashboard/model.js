// Pure calculations: unify responses, measure mining rates, distribute drones.
export const RES = ['structural', 'conductive', 'silicates', 'carbon', 'volatiles', 'rares'];
export const RES_NAME = { structural: 'Structural', conductive: 'Conductive', silicates: 'Silicates', carbon: 'Carbon', volatiles: 'Volatiles', rares: 'Rares' };
// Device names as in the game docs: ftl_slingshot becomes FTL Slingshot
export const typeName = t => String(t || '').split('_').map(w => ['ami', 'ftl', 'heaven'].includes(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
export const LEVEL = { scarce: 1, low: 2, moderate: 3, medium: 3, high: 4, rich: 5 };

// The docs show stocks as an object in some places, the schema as a list. Both become {resource: amount}.
export function items(x) {
  const out = {};
  if (Array.isArray(x)) for (const i of x) out[i.resource_type] = (out[i.resource_type] || 0) + Number(i.quantity || 0);
  else if (x) for (const k in x) out[k] = Number(x[k]) || 0;
  return out;
}
export function inventory(res) {
  const out = {};
  for (const l of (res && res.locations) || []) out[l.location] = items(l.items);
  if (res && res.location && !out[res.location]) out[res.location] = items(res.items);
  return out;
}

// Stock of several places added up per resource, and all resources of a stock as one number. Only whole units count.
export const everywhere = inv => Object.fromEntries(RES.map(r => [r, Object.values(inv || {}).reduce((a, m) => a + Math.floor((m || {})[r] || 0), 0)]));
export const total = stock => RES.reduce((a, r) => a + Math.floor((stock || {})[r] || 0), 0);

// Star system as ordered stops, from the inside out
export function stations(sys) {
  if (!sys || !sys.star) return [];
  const hz = sys.star.habitable_zone, list = [];
  for (const p of sys.planets || []) list.push({ code: p.designation, name: p.name, kind: 'planet', type: p.type || 'Planet', au: p.orbital_distance_au, moons: p.moon_count || 0, hz: p.in_habitable_zone, salvage: (p.salvage || []).length });
  for (const b of (sys.asteroid_belt && sys.asteroid_belt.belts) || []) list.push({ code: b.designation, kind: 'belt', type: 'Asteroid belt', au: ((b.inner_radius_au || 0) + (b.outer_radius_au || 0)) / 2, belt: b, hz: hz && b.inner_radius_au >= hz.inner_au && b.outer_radius_au <= hz.outer_au });
  const o = sys.outer_system || {};
  if (o.kuiper) list.push({ code: o.kuiper.designation, kind: 'outer', type: 'Kuiper belt', au: o.kuiper.distance_au });
  if (o.oort) list.push({ code: o.oort.designation, kind: 'outer', type: 'Oort cloud', au: o.oort.distance_au });
  list.sort((a, b) => (a.au ?? 1e9) - (b.au ?? 1e9));
  list.unshift({ code: sys.star.designation, name: sys.star.name, kind: 'star', type: 'Star ' + (sys.star.spectral_type || ''), au: 0, color: sys.star.color });
  return list;
}
// Moons and Lagrange points belong to the stop of their planet
export function stationOf(list, loc) {
  if (!loc) return -1;
  let best = -1, len = 0;
  list.forEach((s, i) => { if ((loc === s.code || loc.startsWith(s.code + '-')) && s.code.length > len) { best = i; len = s.code.length; } });
  return best;
}
export const starOf = loc => loc ? loc.split('-')[0] : null;

// Measured yield per minute from snapshots of the stock; withdrawals (prints, transports) do not count as negative.
// Only the last minutes count, and each resource only from its first yield on, otherwise every change distorts the forecast.
export function rates(hist, loc, minSpan = 20000, windowMs = 360000) {
  if (hist.length < 2) return null;
  const end = hist[hist.length - 1].t;
  hist = hist.slice(Math.max(0, hist.findLastIndex(h => h.t <= end - windowMs)));
  if (hist.length < 2 || end - hist[0].t < minSpan) return null;
  const amount = (i, r) => (hist[i].inv[loc] || {})[r] || 0, out = {};
  for (const r of RES) {
    let sum = 0, firstYield = null;
    for (let i = 1; i < hist.length; i++) { const plus = amount(i, r) - amount(i - 1, r); if (plus > 0) { sum += plus; firstYield ??= hist[i - 1].t; } }
    out[r] = sum ? sum / Math.max(end - firstYield, 60000) * 60000 : 0;
  }
  return RES.some(r => out[r]) ? out : null;
}

export function shortfall(cost, stock) {
  const out = {};
  for (const r in cost || {}) { const m = cost[r] - ((stock || {})[r] || 0); if (m > 0) out[r] = m; }
  return out;
}
// Minutes until everything missing is there; null if something is not mined at all or not measured yet
export function eta(missing, rate) {
  const k = Object.keys(missing);
  if (!k.length) return 0;
  if (!rate) return null;
  let m = 0;
  for (const r of k) { if (!(rate[r] > 0)) return null; m = Math.max(m, missing[r] / rate[r]); }
  return m;
}

// Distribute drones over missing resources so that the slowest one is done as early as possible.
// Yield per abundance level is an assumption: proportional to levels 1 to 5.
export function distribute(drones, missing, belt) {
  const need = Object.keys(missing).filter(r => !belt || belt[r] === undefined || LEVEL[belt[r]]);
  if (!need.length || !drones.length) return [];
  const f = r => (belt && LEVEL[belt[r]]) || 3, n = {};
  for (let i = 0; i < drones.length; i++) {
    const r = need.reduce((a, b) => missing[b] / (f(b) * ((n[b] || 0) + .001)) > missing[a] / (f(a) * ((n[a] || 0) + .001)) ? b : a);
    n[r] = (n[r] || 0) + 1;
  }
  const left = { ...n }, free = [], plan = [];
  for (const d of drones) { const cur = d.mining && d.mining.resource_type; if (left[cur] > 0) left[cur]--; else free.push(d); }
  for (const r of need) while (left[r] > 0) { left[r]--; const d = free.shift(); plan.push({ d, from: d.mining && d.mining.resource_type, to: r }); }
  return plan;
}

// Between the stars the server's device list is empty. The vessel still reports its load.
export function fleet(devs, rep) {
  if (devs.length || !rep || !rep.hosted_device_code) return devs;
  const ship = { device_code: rep.hosted_device_code, device_type: 'heaven_vessel', features: [], status: rep.status, location: rep.location, stowed_in_device_code: null, travel: rep.travel || null };
  return [ship, ...(rep.stowed_devices || []).map(d => ({ ...d, features: [], status: 'stowed', location: null, stowed_in_device_code: ship.device_code }))];
}

// Without information about the host device it counts as a vessel, and that has a printer
export const isPrinting = host => !host || host.device_type === 'heaven_vessel' || (host.features || []).includes('print');

// If a response has no available_commands, derive them from the features
const FEATURE = {
  cruise: ['travel', 'recall', 'decommission'], surge: ['travel'], stow: ['deploy', 'stow'], attach: ['attach', 'detach'], system_scan: ['system_scan'],
  survey: ['scan', 'search'], mine: ['start_mining', 'retarget'], transport: ['collect_resources', 'deposit_resources'], print: ['enqueue_print', 'clear_queue'],
  repair: ['repair'], relay: ['activate'], ami: ['adopt', 'release', 'set_directive', 'clear_directive', 'launch', 'withdraw', 'activate'], modular: ['compact', 'unfurl']
};
// The server reports mining and travel for stowed devices too, but aboard only deploying is possible.
// Our own matrix stays aboard: deploying it would unload your mind from the vessel.
export function commands(d) {
  if (d.in_control_range === false) return [];
  const all = allCommands(d);
  if (d.device_type === 'replicant_matrix') return all.filter(c => c === 'replicate');
  if (d.stowed_in_device_code) return all.filter(c => c === 'deploy');
  return all.filter(c => c !== 'deploy' && !(c === 'search' && d.tracking_site)); // with an open site the server refuses a search
}
function allCommands(d) {
  if (d.available_commands && d.available_commands.length) return d.available_commands;
  return [...new Set([...(d.features || []).flatMap(f => FEATURE[f] || []), 'deactivate'])];
}
// Four or more prints of the same kind in a row become one line with a count
export function printRuns(prints) {
  const out = []; for (let i = 0; i < prints.length;) {
    let j = i; while (j < prints.length && prints[j].type === prints[i].type && !prints[j].onsite === !prints[i].onsite) j++; const run = prints.slice(i, j); i = j; if (run.length < 4) { out.push(...run); continue; }
    const timed = run.filter(d => d.from); out.push({ ...run[0], count: run.length, where: [...new Set(run.map(d => d.where).filter(Boolean))].join(' and '), from: timed.length === run.length ? Math.min(...run.map(d => d.from)) : null, until: timed.length === run.length ? Math.max(...run.map(d => d.until)) : null, reason: (run.find(d => !d.from) || {}).reason });
  } return out;
}
// A time in a simulation to the second: 44:14, 5:51:41 or 3 d 23:28:06
export function stopwatch(s) {
  s = Math.max(0, Math.round(s || 0)); const two = n => String(n).padStart(2, '0'), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return (d ? d + ' d ' : '') + (d || h ? h + ':' + two(m) : m) + ':' + two(s % 60);
}
export const reserveText = (x, place) => (x.ready < x.n ? x.ready + ' of ' : '') + x.n + (x.n === 1 ? ' Propulsor waits' : ' Propulsors wait') + ' at ' + place + ' for the next asteroid' + reserveRest(x);
function reserveRest(x) { const back = Math.min(x.back || 0, x.n - x.ready), rest = x.n - x.ready - back; return (back ? ', ' + back + (back === 1 ? ' comes' : ' come') + ' back from asteroids' : '') + (rest ? back ? ', and ' + rest + (rest === 1 ? ' is' : ' are') + ' still to be printed' : ', the others are still to be printed' : ''); }
