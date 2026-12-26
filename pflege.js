// Selbstläufer „auto upkeep“: hält aktive System Hubs in Schuss. Dafür verlangt der Server Structural und Carbon am Ort des Hubs und eine Maintenance Drone, die in seinem System Streife fliegt.
// Wie viel eine Wartung kostet, legt der Server beim Druck fest. Es wird vom Gerät oder aus dem ersten Bericht (hub.maintained) gelernt, bis dahin gilt das Beispiel der Dokumentation.
import * as M from './leitstand/model.js';
import { frei, kannHin, kommt, menge, mengen, istTransporter, sternweit, zug } from './transport.js';

const ANNAHME = { structural: 50, carbon: 25 }, SOLL = 4, MELDE = 2, WENIG = 10, TAG = 86400000, code = d => d.device_code; // Vorrat für vier Wartungen, nachgefüllt unter zwei
// Ein Hub im Dienst steht entfaltet an einem L4- oder L5-Punkt. Wer gerade umziehen soll, zählt erst am Ziel.
export const hubs = (p, s) => [...s.geraete, ...s.fern].filter(d => d.device_type === 'system_hub' && /-L[45]$/.test(d.location || '') && !d.travel && !d.attached_to_device_code && !/^(compact|unfurl)/.test(d.status || '') && !(p.umzug && !p.umzug.fertig && (!p.umzug.hub || p.umzug.hub === code(d))));
const zahlen = x => { if (!x || typeof x !== 'object') return {}; if (Array.isArray(x)) return Object.fromEntries(x.filter(y => y && M.RES.includes(y.resource_type)).map(y => [y.resource_type, Number(y.quantity ?? y.amount ?? y.required) || 0])); if (M.RES.some(r => x[r] > 0)) return Object.fromEntries(M.RES.filter(r => x[r] > 0).map(r => [r, Number(x[r])])); return Object.values(x).map(zahlen).find(menge) || {}; };
export const ausGeraet = d => { for (const [k, v] of Object.entries(d || {})) if (/upkeep|maint/i.test(k)) { const m = zahlen(v); if (menge(m)) return m; } return null; };
const lerne = (k, m) => { k.menge = Object.fromEntries(M.RES.map(r => [r, Math.max(m[r] || 0, (k.menge || {})[r] || 0)]).filter(([, n]) => n > 0)); };
export function lernePflege(p, ereignisse) { for (const e of ereignisse) if (e.event === 'hub.maintained' && e.device_code) { const m = zahlen((e.payload || {}).resources_consumed); if (menge(m)) lerne(p.pflege[e.device_code] ||= {}, m); } }

// Lage eines Hubs: Kosten einer Wartung, Vorrat, Streife, und was fehlt, wenn etwas fehlt
const streife = d => (d.ami_directive || {}).name === 'patrol' && !/paus|inactive|stopp/i.test(d.ami_directive_status || '');
export function pflegelage(p, s, h) {
  const k = p.pflege[code(h)] || {}, je = k.menge || ANNAHME, da = s.L.inv[h.location] || {}, stern = M.starOf(h.location), bots = [...s.geraete, ...s.fern].filter(d => d.device_type === 'maintenance_drone' && !d.stowed_in_device_code && M.starOf(d.travel ? d.travel.destination : d.location) === stern);
  return { je, da, bekannt: !!k.menge, bots, streife: bots.some(streife), reicht: Math.min(...Object.keys(je).map(r => Math.floor((da[r] || 0) / je[r]))) };
}

export async function pflegen(planer, s, jetzt) {
  const p = planer.p, orte = hubs(p, s).map(h => h.location);
  for (const h of hubs(p, s)) {
    const k = p.pflege[code(h)] ||= {}, m = ausGeraet(h); if (m) lerne(k, m); // die Liste nennt es vielleicht nicht, dann einmal am Tag das Gerät selbst fragen
    else if (!k.menge && jetzt - (k.gefragt || 0) > TAG) { k.gefragt = jetzt; const n = ausGeraet(await planer.sp.get('/devices/' + code(h)).catch(() => null)); if (n) lerne(k, n); }
    const l = pflegelage(p, s, h), ort = h.location, stern = M.starOf(ort);
    if (!l.streife) { // die Drohne, die der Plan an der Basis für Reparaturen nutzt, bleibt dafür frei
      const d = l.bots.find(x => x.status === 'idle' && !x.travel && x.in_control_range !== false && !(s.bot && code(s.bot) === code(x)) && jetzt - (planer.bewegt[code(x)] || 0) > 60000);
      if (d) { planer.bewegt[code(d)] = jetzt; await planer.sp.tun('POST', '/devices/' + code(d), { command: 'set_directive', directive: 'patrol' }, 'System Hub ' + code(h) + ' needs a Maintenance Drone on patrol in ' + stern); planer.notiz(code(d) + ' patrols ' + stern + ' and looks after System Hub ' + code(h)); }
    }
    const unterwegs = kommt(p, ort), hat = r => (l.da[r] || 0) + (unterwegs[r] || 0); if (Object.keys(l.je).every(r => hat(r) >= MELDE * l.je[r])) continue;
    const fehlt = Object.fromEntries(Object.keys(l.je).map(r => [r, Math.ceil(SOLL * l.je[r] - hat(r))]).filter(([, n]) => n > 0)), eilig = Object.keys(l.je).some(r => hat(r) < l.je[r]);
    // Woher: wo am meisten vom Fehlenden liegt, bei gleicher Menge im selben System. Was der Nutzer selbst irgendwohin gebracht hat, ein Gesuch braucht oder ein anderer Hub, bleibt liegen.
    const quellen = Object.keys(s.L.inv).filter(o => !orte.includes(o) && (o === s.hier || !p.abgelegt.includes(o)) && !Object.values(p.hilfe).some(x => !x.erledigt && x.ort === o)).map(o => { const f = frei(p, s.L.inv, o); return { o, m: Object.fromEntries(Object.keys(fehlt).map(r => [r, Math.min(fehlt[r], f[r])]).filter(([, n]) => n > 0)) }; })
      .filter(q => menge(q.m) >= (eilig ? Math.min(WENIG, menge(fehlt)) : menge(fehlt) / 2)).sort((a, b) => menge(b.m) - menge(a.m) || (M.starOf(b.o) === stern) - (M.starOf(a.o) === stern));
    for (const q of quellen) {
      const w = s.geraete.filter(d => { const z = zug(d, s.geraete); return istTransporter(d) && z && !p.fest[code(d)] && (p.umzug || {}).traeger !== code(z) && kannHin(d, s.geraete, q.o, ort); }).sort((a, b) => sternweit(a, s.geraete) - sternweit(b, s.geraete) || !!p.fracht[code(a)] - !!p.fracht[code(b)] || b.cargo_capacity - a.cargo_capacity)[0]; if (!w) continue;
      p.transporte.push({ id: ++p.tnr, von: q.o, nach: ort, offen: q.m, geliefert: {}, codes: [code(w)], pflege: true });
      planer.entscheidung(mengen(q.m) + ' will be brought from ' + q.o + ' to System Hub ' + code(h), 'Its upkeep stock is below ' + MELDE + ' services', 'auto upkeep'); break;
    }
  }
  // Kann niemand mehr fahren, etwa weil der Nutzer den Transporter selbst nutzt, wird neu geplant
  for (const a of p.transporte) if (a.pflege && !a.codes.some(c => (p.fracht[c] || {}).job === a.id) && !a.codes.some(c => { const d = [...s.geraete, ...s.fern].find(x => code(x) === c); return d && !p.fest[c]; })) a.offen = {};
}
// Was der Nutzer selbst lösen muss
export function pflegetipps(p, s) {
  const aus = []; for (const h of hubs(p, s)) {
    const l = pflegelage(p, s, h), stern = M.starOf(h.location), wer = 'System Hub ' + code(h) + ' at ' + h.location, kap = h.operational_capacity, neu = !l.bots.length || (stern === M.starOf(s.hier) && l.bots.length < 2);
    if (!l.streife && (neu || !p.auto.pflegen)) aus.push(['hub-patrol-' + code(h), wer + ' needs a Maintenance Drone on patrol in ' + stern + '.' + (neu ? ' ' + (stern === M.starOf(s.hier) ? 'The one at your base repairs what the plan asks for.' : 'Take one there on board your vessel.') : ''), !neu ? 'auto upkeep on' : s.geraete.some(d => d.device_type === 'maintenance_drone' && s.bot && code(d) !== code(s.bot) && d.status === 'idle') || p.drucke.includes('maintenance_drone') ? null : 'print maintenance drone']);
    if (!l.reicht && !p.transporte.some(a => a.nach === h.location && a.pflege)) aus.push(['hub-stock-' + code(h), wer + (kap < 100 ? ' is at ' + Math.round(kap) + '% and' : '') + ' has too little for its upkeep. One service takes ' + (l.bekannt ? '' : 'about ') + mengen(l.je) + '.', p.auto.pflegen ? null : 'auto upkeep on']);
  }
  return aus;
}
