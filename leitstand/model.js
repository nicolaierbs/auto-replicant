// Reine Rechenfunktionen: Antworten vereinheitlichen, Förderraten messen, Drohnen verteilen.
export const RES = ['structural', 'conductive', 'silicates', 'carbon', 'volatiles', 'rares'];
export const RES_NAME = { structural: 'Structural', conductive: 'Conductive', silicates: 'Silicates', carbon: 'Carbon', volatiles: 'Volatiles', rares: 'Rares' };
// Gerätenamen wie in der Spieldokumentation: ftl_slingshot wird FTL Slingshot
export const typeName = t => String(t || '').split('_').map(w => ['ami', 'ftl', 'heaven'].includes(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
export const LEVEL = { scarce: 1, low: 2, moderate: 3, medium: 3, high: 4, rich: 5 };

// Die Doku zeigt Bestände mal als Objekt, das Schema als Liste. Beides wird {ressource: menge}.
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

// Sternsystem als geordnete Haltestellen, von innen nach außen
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
// Monde und Lagrange-Punkte gehören zur Haltestelle ihres Planeten
export function stationOf(list, loc) {
  if (!loc) return -1;
  let best = -1, len = 0;
  list.forEach((s, i) => { if ((loc === s.code || loc.startsWith(s.code + '-')) && s.code.length > len) { best = i; len = s.code.length; } });
  return best;
}
export const starOf = loc => loc ? loc.split('-')[0] : null;

// Gemessene Förderung pro Minute aus Bestandsaufnahmen; Entnahmen (Druck, Transport) zählen nicht negativ.
// Nur die letzten Minuten zählen, und jede Ressource erst ab ihrem ersten Ertrag: sonst verfälscht jede Umstellung die Prognose.
export function rates(hist, loc, minSpan = 20000, fenster = 360000) {
  if (hist.length < 2) return null;
  const ende = hist[hist.length - 1].t;
  hist = hist.slice(Math.max(0, hist.findLastIndex(h => h.t <= ende - fenster)));
  if (hist.length < 2 || ende - hist[0].t < minSpan) return null;
  const menge = (i, r) => (hist[i].inv[loc] || {})[r] || 0, out = {};
  for (const r of RES) {
    let summe = 0, ab = null;
    for (let i = 1; i < hist.length; i++) { const plus = menge(i, r) - menge(i - 1, r); if (plus > 0) { summe += plus; ab ??= hist[i - 1].t; } }
    out[r] = summe ? summe / Math.max(ende - ab, 60000) * 60000 : 0;
  }
  return RES.some(r => out[r]) ? out : null;
}

export function shortfall(cost, stock) {
  const out = {};
  for (const r in cost || {}) { const m = cost[r] - ((stock || {})[r] || 0); if (m > 0) out[r] = m; }
  return out;
}
// Minuten bis alles Fehlende da ist; null, wenn etwas gar nicht gefördert wird oder die Messung fehlt
export function eta(missing, rate) {
  const k = Object.keys(missing);
  if (!k.length) return 0;
  if (!rate) return null;
  let m = 0;
  for (const r of k) { if (!(rate[r] > 0)) return null; m = Math.max(m, missing[r] / rate[r]); }
  return m;
}

// Drohnen so auf fehlende Ressourcen verteilen, dass die langsamste möglichst früh fertig wird.
// Ausbeute je Häufigkeitsstufe ist eine Annahme: proportional zur Stufe 1 bis 5.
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

// Zwischen den Sternen ist die Geräteliste des Servers leer. Das Schiff meldet seine Ladung trotzdem.
export function fleet(devs, rep) {
  if (devs.length || !rep || !rep.hosted_device_code) return devs;
  const ship = { device_code: rep.hosted_device_code, device_type: 'heaven_vessel', features: [], status: rep.status, location: rep.location, stowed_in_device_code: null, travel: rep.travel || null };
  return [ship, ...(rep.stowed_devices || []).map(d => ({ ...d, features: [], status: 'stowed', location: null, stowed_in_device_code: ship.device_code }))];
}

// Ohne Auskunft über das Wirtsgerät gilt es als Schiff, und das hat einen Drucker
export const druckt = wirt => !wirt || wirt.device_type === 'heaven_vessel' || (wirt.features || []).includes('print');

// Falls eine Antwort keine available_commands liefert, aus den Fähigkeiten ableiten
const FEATURE = {
  cruise: ['travel', 'recall', 'decommission'], surge: ['travel'], stow: ['deploy', 'stow'], attach: ['attach', 'detach'], system_scan: ['system_scan'],
  survey: ['scan', 'search'], mine: ['start_mining', 'retarget'], transport: ['collect_resources', 'deposit_resources'], print: ['enqueue_print', 'clear_queue'],
  repair: ['repair'], relay: ['activate'], ami: ['adopt', 'release', 'set_directive', 'clear_directive', 'launch', 'withdraw', 'activate'], modular: ['compact', 'unfurl']
};
// Der Server nennt auch bei verstauten Geräten Abbau und Reise; ausführbar ist an Bord aber nur das Aussetzen.
// Die eigene Matrix bleibt an Bord: Aussetzen würde dein Bewusstsein aus dem Schiff laden.
export function commands(d) {
  if (d.in_control_range === false) return [];
  const all = allCommands(d);
  if (d.device_type === 'replicant_matrix') return all.filter(c => c === 'replicate');
  if (d.stowed_in_device_code) return all.filter(c => c === 'deploy');
  return all.filter(c => c !== 'deploy' && !(c === 'search' && d.tracking_site)); // mit offenem Vorkommen lehnt der Server eine Suche ab
}
function allCommands(d) {
  if (d.available_commands && d.available_commands.length) return d.available_commands;
  return [...new Set([...(d.features || []).flatMap(f => FEATURE[f] || []), 'deactivate'])];
}
