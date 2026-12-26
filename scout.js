// Auftrag „scout“: Das Schiff fliegt unerforschte Sterne auf dem kürzesten Weg ab, scannt jedes System und kehrt zur Basis zurück.
// Der Auftrag wartet, bis alle Drucke des Schiffs fertig sind. Wer das Schiff von Hand steuert, beendet ihn.
import * as M from './dashboard/model.js';

export const HOECHSTENS = 12, MIN_JE_LY = 0.5; // gemessen: rund 30 s je Lichtjahr
const abstand = (a, b) => a && b ? Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) : 0;

// Kürzester Weg vom Start über alle Sterne nach Hause (Held-Karp, für bis zu zwölf Sterne in Millisekunden)
export function route(start, sterne, heim) {
  const n = sterne.length, voll = (1 << n) - 1, best = new Map(); if (!n) return { namen: [], ly: abstand(start, heim) };
  for (let j = 0; j < n; j++) best.set((1 << j) * n + j, [abstand(start, sterne[j].pos), -1]);
  for (let m = 1; m <= voll; m++) for (let j = 0; j < n; j++) {
    const hier = best.get(m * n + j); if (!hier) continue;
    for (let i = 0; i < n; i++) if (!(m & (1 << i))) { const z = (m | (1 << i)) * n + i, w = hier[0] + abstand(sterne[j].pos, sterne[i].pos); if (!best.has(z) || w < best.get(z)[0]) best.set(z, [w, j]); }
  }
  let ly = Infinity, j = 0; for (let i = 0; i < n; i++) { const w = best.get(voll * n + i)[0] + abstand(sterne[i].pos, heim); if (w < ly) { ly = w; j = i; } }
  const namen = []; for (let m = voll, i = j; i >= 0;) { namen.unshift(sterne[i].name); const v = best.get(m * n + i)[1]; m &= ~(1 << i); i = v; }
  const weit = n => abstand(start, sterne.find(x => x.name === n).pos); if (abstand(start, heim) < 1e-9 && weit(namen[0]) > weit(namen[n - 1])) namen.reverse(); // eine Rundreise ist in beiden Richtungen gleich lang: das Nächste zuerst
  return { namen, ly };
}

// Was ein Scan über ein System verrät, in einem Satz
export function befund(d) {
  const pl = d.planets || [], g = ((d.asteroid_belt || {}).belts || []).map(b => 'belt with ' + M.RES.map(r => [r, (b.resources || {})[r]]).filter(([, x]) => x && x !== 'none').sort((a, b) => stufe(b[1]) - stufe(a[1])).map(([r, x]) => M.RES_NAME[r] + ' ' + x).join(', '));
  return [pl.length + (pl.length === 1 ? ' planet' : ' planets'), ...(g.length ? g : ['no belt']), d.life_detected ? 'life detected' : '', (d.active_location_events || []).length ? d.active_location_events.length + ' open request' + (d.active_location_events.length > 1 ? 's' : '') + ' or event' + (d.active_location_events.length > 1 ? 's' : '') : ''].filter(Boolean).join('; ');
}
const stufe = x => ['scarce', 'low', 'moderate', 'high', 'abundant'].indexOf(x);

// Alle gescannten Systeme aus dem Gedächtnis, die mit viel Conductive zuerst
export function systeme(sp, basis) {
  const l = Object.entries(sp.d.antworten).filter(([k, a]) => /^\/locations\/[^/-]+$/.test(k) && a.data && a.data.system_scanned && a.data.planets).map(([k, a]) => ({ name: k.slice(11), d: a.data })), pos = x => (x && x.d.star || {}).position, heim = pos(l.find(x => x.name === M.starOf(basis)));
  const guete = x => Math.max(-1, ...((x.d.asteroid_belt || {}).belts || []).map(b => stufe((b.resources || {}).conductive)));
  return l.map(x => ({ name: x.name, text: befund(x.d), ly: heim && pos(x) && pos(x) !== heim ? Math.round(abstand(heim, pos(x)) * 10) / 10 : 0, g: guete(x) })).sort((a, b) => b.g - a.g || a.ly - b.ly);
}

// Erst fertig drucken: Der Server lässt ein druckendes Schiff nicht fliegen. Auch ein bestellter Flug und eine zugesagte Übergabe gehen vor.
const vorher = (p, s) => p.helfen ? 'once “' + ((p.hilfe[p.helfen] || {}).titel || 'the request') + '” is completed' : p.abflug ? 'after the trip to ' + p.abflug : druckt(p, s) ? 'once your vessel has finished printing' : '';
const druckt = (p, s) => !!(s.rep.printing || (s.rep.print_queue || []).length || (p.vorort && p.vorort.ort === s.ort && p.vorort.liste.length));
export function lauf(p, s) {
  const k = p.kundschaft, von = k.offen.length + k.gesehen.length, rest = k.offen.length > 1 ? ', then ' + (k.offen.length - 1) + ' more' : '', zahl = k.gesehen.length ? k.gesehen.length + ' of ' + von + ' scanned, ' : '';
  const erst = vorher(p, s); if (erst) return zahl + (k.gesehen.length ? 'continues' : 'starts') + ' with ' + (k.offen[0] || k.heim) + rest + ', ' + erst;
  if (s.rep.travel) return zahl + (k.offen.length ? 'on the way to ' + k.offen[0] + rest : 'returning to ' + k.heim);
  return zahl + (k.offen.length ? 'next is ' + k.offen[0] + rest : 'returning to ' + k.heim);
}

export async function kundschaften(planer, s, jetzt) {
  const p = planer.p, k = p.kundschaft, sp = planer.sp; if (!k || s.rep.travel || !s.ort || vorher(p, s)) return;
  const hier = M.starOf(s.ort), senden = async (was, x, grund) => { try { return await sp.tun('POST', '/replicants/' + s.E.code + '/' + was, x, grund); } finally { sp.veralten(['replikant', 'geraete']); } }; // auch nach einem Fehler erst neu nachsehen
  // Lehnt der Server etwas dreimal ab, geht es ohne diesen Stern weiter. Ein Ausfall zählt nicht.
  const schritt = async (stern, tun) => {
    try { const r = await tun(); k.fehl = 0; return r; }
    catch (e) { if (!sp.stoerung() && (k.fehl = (k.fehl || 0) + 1) >= 3) { k.fehl = 0; if (stern) { k.offen = k.offen.filter(x => x !== stern); planer.entscheidung(stern + ' is left out of the scouting tour', 'The server refused three times: ' + e.message); } else { p.kundschaft = null; planer.entscheidung('The scouting tour ends at ' + s.ort, 'The way back was refused three times: ' + e.message); } sp.sichern(); } throw e; }
  };
  if (k.offen.includes(hier)) {
    await schritt(hier, () => senden('scan', {}, 'Scouting tour: ' + hier + ' was not explored yet'));
    k.offen = k.offen.filter(x => x !== hier); k.gesehen.push(hier); sp.sichern();
    const d = await sp.get('/locations/' + hier).catch(() => null); planer.notiz(hier + ' scanned' + (d && d.planets ? ': ' + befund(d) : ''));
  }
  if (!k.offen.length && (s.ort === k.heim || (!k.gesehen.length && M.starOf(k.heim) === hier))) { p.kundschaft = null; sp.sichern(); planer.entscheidung('Scouting tour finished, ' + k.gesehen.length + (k.gesehen.length === 1 ? ' system' : ' systems') + ' scanned. Type “systems” to compare them', 'All ordered stars were visited'); return; }
  const ziel = k.offen[0] || k.heim; await schritt(k.offen[0] || null, () => senden('travel', { destination: ziel }, k.offen.length ? 'Scouting tour: ' + ziel + ' is not explored yet' : 'Scouting tour finished, back to the base'));
  planer.notiz('Your vessel flies to ' + ziel + (k.offen.length ? ' to scan it' : ', the scouting tour is done'));
}
