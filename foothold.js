// Auftrag „foothold“: Das Schiff bringt ein FTL Relay, Survey Drones und Mining Drones in ein anderes Sternsystem, schaltet das Relay an einem L4- oder L5-Punkt ein, setzt die Drohnen am Gürtel ab und fliegt zurück.
// Was fehlt, druckt es vorher. Sonst nimmt es Drohnen, die nichts zu tun haben, auch aus anderen Systemen auf dem Weg. Jeder Schritt richtet sich nach dem, was der Server meldet, deshalb übersteht der Auftrag Neustarts und verlorene Antworten.
import * as M from './dashboard/model.js';
import { laeuft } from './hub-move.js';
import { auftraege } from './delivery.js';

export const SATZ = { ftl_relay: 1, survey_drone: 3, mining_drone: 4 }, REICHWEITE = 7.5; // Lichtjahre zwischen zwei FTL Relays
const TYPEN = Object.keys(SATZ), GEDULD = 5 * 60000, code = d => d.device_code, name = d => M.typeName(d.device_type) + ' ' + code(d);
export const stueck = (t, n) => n + ' ' + (n === 1 ? M.typeName(t) : M.typeName(t).replace(/y$/, 'ie').replace(/x$/, 'xe') + 's');
const anBord = (s, t) => s.geraete.filter(d => d.device_type === t && d.stowed_in_device_code === s.E.rep.hosted_device_code);
const fehlt = (k, s, t) => Math.max(0, (k.satz[t] || 0) - anBord(s, t).length);

// Mitkommen darf, was niemand braucht: nichts, das der Nutzer selbst gestellt hat, das ein AMI steuert, ein Vorkommen offen hält oder repariert wird
export function frei(p, d, wer) {
  const c = code(d), k = p.stuetzpunkt || {}; if (!SATZ[d.device_type] || (d.replicant_code && d.replicant_code !== wer) || !d.location || d.travel || d.lieferung || d.stowed_in_device_code || d.attached_to_device_code || d.controller_device_code || d.tracking_site || p.fest[c] || p.reparaturen.includes(c) || (p.laeuft || {}).code === c || (p.bergung && p.bergung.codes.includes(c)) || ((k.nein || {})[c] || 0) >= 3) return false;
  return ruht(d) || (d.device_type === 'mining_drone' && !!d.mining);
}
// Ein FTL Relay, das nicht läuft, meldet der Server als „inactive“. Steht es an einem L-Punkt, hat es jemand mit Absicht ausgeschaltet.
const ruht = d => d.status === 'idle' || d.status === 'reserved' || (d.device_type === 'ftl_relay' && d.status === 'inactive' && !/-L\d$/.test(d.location || ''));
// Ausgesuchtes bleibt ausgesucht, auch während es gerade fliegt: Darauf wartet das Schiff, statt Beschäftigte von anderswo zu nehmen
export const gewaehlt = (p, c) => !!p.stuetzpunkt && (p.stuetzpunkt.holen || []).includes(c);
const kommt = (p, d, wer) => !!d.travel && gewaehlt(p, code(d)) && frei(p, { ...d, travel: null, status: 'idle', location: d.travel.final_destination || d.travel.destination }, wer);
// Beim Auftrag ausgesucht wird dort, wo die meisten einer Art stehen, damit kein Gürtel leer ausgeht (holen). Freie vor beschäftigten.
export function aussuchen(p, s, t, n) {
  const zahl = {}; for (const d of s.geraete) if (d.device_type === t && d.location) zahl[d.location] = (zahl[d.location] || 0) + 1;
  return s.geraete.filter(d => d.device_type === t && frei(p, d, s.E.code)).sort((a, b) => zahl[b.location] - zahl[a.location] || ruht(b) - ruht(a)).slice(0, Math.max(0, n));
}
// Was solange keinen anderen Auftrag bekommt: hier, was gleich eingeladen wird, und in anderen Systemen ausgesuchte Survey Drones, denn eine angefangene Suche ließe sie über eine Stunde nicht weg. Ausgesuchte Mining Drones bauen ab, bis das Schiff kommt.
// Reicht das Ausgesuchte nicht, kommt dazu, was hier frei steht, etwa frisch Gedrucktes, und zuletzt Beschäftigtes.
export function vormerken(p, E, geraete) {
  const k = p.stuetzpunkt, ort = E.rep.location, aus = new Set(); if (!k || !ort || M.starOf(ort) === k.stern) return aus;
  for (const t of TYPEN) {
    const w = geraete.filter(d => d.device_type === t && frei(p, d, E.code)), n = (k.satz[t] || 0) - geraete.filter(d => d.device_type === t && d.stowed_in_device_code === E.rep.hosted_device_code).length; if (n <= 0) continue;
    const fliegt = geraete.filter(d => d.device_type === t && kommt(p, d, E.code)).length, fest = w.filter(d => (k.holen || []).includes(code(d))).slice(0, n), rest = w.filter(d => !fest.includes(d)), hier = rest.filter(d => d.location === ort), still = hier.filter(ruht).slice(0, Math.max(0, n - fest.length - fliegt)), anderswo = rest.filter(d => ruht(d) && offen(k, d, ort)).length;
    for (const d of fest) if (d.location === ort || (t === 'survey_drone' && ruht(d))) aus.add(code(d)); for (const d of [...still, ...hier.filter(d => !ruht(d)).slice(0, Math.max(0, n - fest.length - fliegt - still.length - anderswo))]) aus.add(code(d));
  }
  return aus;
}
const offen = (k, d, ort) => d.location !== ort && (!k.besucht.includes(d.location) || d.device_type === 'ftl_relay' || (k.holen || []).includes(code(d))) && M.starOf(d.location) !== k.stern; // ein Halt, der noch lohnt
// Drucke, auf die der Auftrag noch wartet. Was schon ausgesucht ist, zählt mit, sonst hielten ihn auch Drucke auf, die der Nutzer für etwas anderes bestellt hat. Nur für sie bleibt der Drucker des Schiffs in Betrieb.
const da = (p, s, t) => s.geraete.filter(d => d.device_type === t && (d.reserviert || (gewaehlt(p, code(d)) && (frei(p, d, s.E.code) || kommt(p, d, s.E.code))))).length, laeuftNoch = (s, t) => s.laeuft.filter(x => x.typ === t).length;
export const druckt = (p, s) => TYPEN.filter(t => fehlt(p.stuetzpunkt, s, t) > da(p, s, t) && (p.drucke.includes(t) || laeuftNoch(s, t)));
// Was der Drucker des Schiffs dafür noch anfangen darf, jede Art so oft, wie sie fehlt. Alles andere wartet, bis es zurück ist.
export const nochDrucken = (p, s) => TYPEN.flatMap(t => Array(Math.max(0, fehlt(p.stuetzpunkt, s, t) - da(p, s, t) - laeuftNoch(s, t))).fill(t));

// Was als Nächstes dran ist: { text, tun: [[Pfad, Befehl, Meldung], …] }, oder nur { text }, solange gewartet wird
export function naechster(p, s, jetzt) {
  const k = p.stuetzpunkt, { rep } = s.E, ort = s.ort, geraet = (d, b, text) => ['/devices/' + code(d), b, text], flug = (ziel, warum = '') => ({ text: 'next: fly to ' + ziel + warum, tun: [['/replicants/' + s.E.code + '/travel', { destination: ziel }, 'Your vessel flies to ' + ziel + warum]] });
  if (rep.travel || !ort) return { text: 'your vessel is on its way to ' + ((rep.travel || {}).final_destination || (rep.travel || {}).destination || k.stern) };
  if (M.starOf(ort) === k.stern) {
    const netz = s.geraete.filter(d => /^(ftl_relay|system_hub)$/.test(d.device_type) && M.starOf(d.location) === k.stern), steht = netz.find(d => d.device_type === 'ftl_relay' && !d.travel), [relais] = anBord(s, 'ftl_relay'), an = netz.some(laeuft);
    if (!an && steht) return { da: true, text: 'next: activate the FTL Relay', tun: [geraet(steht, { command: 'activate' }, name(steht) + ' is switched on at ' + steht.location)] };
    if (!an && relais) return ort !== k.punkt ? { ...flug(k.punkt, ' to place the FTL Relay'), da: true } : { da: true, text: 'next: place the FTL Relay', tun: [geraet(relais, { command: 'deploy' }, name(relais) + ' is placed at ' + ort)] };
    const drohnen = [...anBord(s, 'survey_drone'), ...anBord(s, 'mining_drone')];
    if (drohnen.length) return k.guertel && ort !== k.guertel ? { ...flug(k.guertel, ' to set down the drones'), da: true } : { da: true, text: 'next: set down the drones', tun: drohnen.map(d => geraet(d, { command: 'deploy' }, name(d) + ' is set down at ' + ort)) };
    // Eine sucht sofort, damit die Mining Drones bald etwas zu tun haben. Die übrigen erkunden erst die Planeten.
    const sucher = s.geraete.find(d => d.device_type === 'survey_drone' && d.location === k.guertel && d.status === 'idle' && !d.tracking_site); if (k.guertel && !k.sucht && sucher) return { da: true, sucht: true, text: 'next: search the belt', tun: [geraet(sucher, { command: 'search' }, code(sucher) + ' searches ' + k.guertel + ' for a site')] };
    const verbunden = s.geraete.some(d => d.location && M.starOf(d.location) !== k.stern); if (!verbunden && jetzt - (k.da || jetzt) < GEDULD) return { da: true, text: 'waits until the FTL Relay is linked to your other systems' };
    return { da: true, fertig: true, verbunden, text: 'is set up' };
  }
  const schiff = s.geraete.find(d => code(d) === rep.hosted_device_code) || {}, platz = schiff.stow_capacity ? schiff.stow_capacity - (schiff.stow_used || 0) : Infinity, hier = s.geraete.filter(d => d.reserviert && d.location === ort).sort((a, b) => TYPEN.indexOf(a.device_type) - TYPEN.indexOf(b.device_type));
  if (hier.length && platz > 0) return { text: 'next: take ' + hier.slice(0, platz).map(name).join(', ') + ' on board', tun: hier.slice(0, platz).map(d => d.mining ? geraet(d, { command: 'deactivate' }, code(d) + ' stops mining, it moves to ' + k.stern) : geraet(d, { command: 'stow' }, name(d) + ' is on board for ' + k.stern)) };
  const druck = druckt(p, s); if (druck.length && platz > 0) return ort === k.heim ? { text: 'waits until the ' + druck.map(M.typeName).join(' and the ') + (druck.length > 1 ? ' are' : ' is') + ' printed' } : flug(k.heim, ' to pick up what is being printed');
  if (rep.printing || (rep.print_queue || []).length) return { text: 'leaves once your vessel has finished printing' };
  const zahl = {}, warte = []; if (platz > 0) for (const t of TYPEN) { const fliegt = s.geraete.filter(d => d.device_type === t && kommt(p, d, s.E.code)), n = fehlt(k, s, t) - fliegt.length; if (fehlt(k, s, t)) warte.push(...fliegt); if (n <= 0 && !fehlt(k, s, t)) continue; const w = s.geraete.filter(d => d.device_type === t && frei(p, d, s.E.code) && offen(k, d, ort)), fest = w.filter(d => (k.holen || []).includes(code(d))); for (const d of fest.length >= n ? fest : [...fest, ...w.filter(d => !fest.includes(d) && ruht(d))]) zahl[d.location] = (zahl[d.location] || 0) + 1; }
  // Ohne Relay lohnt der Weg nicht: erst ist eines da, dann geht es los
  const relaisFehlt = k.satz.ftl_relay && !anBord(s, 'ftl_relay').length; if (relaisFehlt && !s.geraete.some(d => d.device_type === 'ftl_relay' && frei(p, d, s.E.code))) return { text: 'waits for a free FTL Relay', klemmt: true };
  const [halt] = Object.keys(zahl).sort((a, b) => (b === k.heim) - (a === k.heim) || zahl[b] - zahl[a]); if (halt) return { ...flug(halt, ' to pick up free drones for ' + k.stern) };
  if (warte.length) return { text: 'waits until ' + warte.map(code).join(', ') + (warte.length > 1 ? ' have' : ' has') + ' arrived at ' + [...new Set(warte.map(d => d.travel.final_destination || d.travel.destination))].join(', ') };
  if (relaisFehlt) return { text: 'waits for a free FTL Relay', klemmt: true };
  if (!anBord(s, 'survey_drone').length) return { text: 'waits for a free Survey Drone', klemmt: true };
  return flug(k.satz.ftl_relay ? k.punkt : k.guertel || k.punkt, ' to set up the foothold');
}

export async function stuetzen(planer, s, jetzt) {
  const p = planer.p, k = p.stuetzpunkt, sp = planer.sp; if (!k || p.abflug || p.helfen || p.kundschaft) return;
  const n = naechster(p, s, jetzt); if (n.da) k.da ??= jetzt;
  if (n.klemmt && k.gemeldet !== n.text) { k.gemeldet = n.text; planer.notiz('The foothold at ' + k.stern + ' ' + n.text); sp.sichern(); } // sonst merkt niemand, dass es nicht weitergeht
  if (n.fertig) {
    p.stuetzpunkt = null; sp.sichern(); planer.entscheidung('The foothold at ' + k.stern + ' is set up' + (n.verbunden ? '' : ', but its FTL Relay has no link to your other systems yet'), 'You ordered it');
    if (k.heim && k.heim !== s.ort) { await sp.tun('POST', '/replicants/' + s.E.code + '/travel', { destination: k.heim }, 'The foothold at ' + k.stern + ' is set up, back to the base'); sp.veralten(['replikant', 'geraete']); planer.notiz('Your vessel flies to ' + k.heim); }
    return;
  }
  for (const [pfad, b, text] of n.tun || []) {
    const c = pfad.split('/')[2]; if (jetzt - (planer.bewegt[c] || 0) < 9000) continue; planer.bewegt[c] = jetzt;
    try { await sp.tun('POST', pfad, b, 'You ordered a foothold at ' + k.stern); } catch (e) { if (b.command === 'stow' && !sp.stoerung()) (k.nein ??= {})[c] = (k.nein[c] || 0) + 1; throw e; } finally { sp.veralten(['replikant', 'geraete']); }
    if (b.destination && !k.besucht.includes(s.ort)) k.besucht.push(s.ort); if (n.sucht) k.sucht = true; planer.notiz(text); sp.sichern();
  }
}

// Alle Systeme mit laufendem FTL Relay oder System Hub, dazu die Basis und was gerade eingerichtet wird: für die oberste Zeile der Oberfläche
// Mining Drones stehen für sich: wie viele zum System gehören (auch unterwegs zu einem Ort darin), wie viele davon abbauen und wie viele das Schiff noch bringt
const WICHTIG = /^(survey_drone|system_hub|system_ward|autofactory)$/;
export const minertext = m => stueck('mining_drone', m.zahl) + (m.zahl ? ', ' + (m.baut === m.zahl ? 'all' : m.baut || 'none') + ' mining' : '') + (m.kommt ? ', ' + m.kommt + ' to come' : '');
export function bestand(p, s, jetzt) {
  const alle = [...s.geraete, ...s.fern], heim = M.starOf(p.ort || s.hier), l = new Map(), ort = d => d.location || (d.travel || {}).final_destination || (d.travel || {}).destination || null;
  const zugang = (stern, t) => auftraege(p).reduce((n, a) => n + (a.stern === stern ? a.offen[t] || 0 : 0), 0); // was die Surge Plate noch bringt
  const miner = stern => { const w = alle.filter(d => d.device_type === 'mining_drone' && !d.stowed_in_device_code && M.starOf(ort(d)) === stern), k = p.stuetzpunkt; return { zahl: w.length, baut: w.filter(d => d.mining && !d.travel).length, kommt: (k && k.stern === stern ? Math.max(0, (k.satz.mining_drone || 0) - w.length) : 0) + Math.max(0, zugang(stern, 'mining_drone') - w.filter(d => d.attached_to_device_code && d.attached_to_device_code === (p.lieferung || {}).traeger).length) }; }; // was schon hinfliegt, steht in der Zahl
  if (heim) l.set(heim, { netz: [] }); for (const d of alle) if (/^(ftl_relay|system_hub)$/.test(d.device_type) && !d.travel && d.location && laeuft(d)) { const x = M.starOf(d.location); if (!l.has(x)) l.set(x, { netz: [] }); l.get(x).netz.push(M.typeName(d.device_type) + ' at ' + d.location); }
  const aus = [...l].map(([stern, x]) => {
    const hier = alle.filter(d => !d.stowed_in_device_code && !d.travel && M.starOf(d.location) === stern), zahl = { survey_drone: 0 }; for (const d of hier) if (!/^(ftl_relay|mining_drone)$/.test(d.device_type) && !s.alle.some(e => e.rep.hosted_device_code === d.device_code)) zahl[d.device_type] = (zahl[d.device_type] || 0) + 1;
    return { stern, basis: stern === heim, miner: miner(stern), zugang: ['survey_drone', 'maintenance_drone'].filter(t => zugang(stern, t)).map(t => stueck(t, zugang(stern, t))).join(' and '), netz: x.netz, wer: s.alle.filter(e => M.starOf(e.rep.location) === stern).map(e => e.rep.name), geraete: Object.entries(zahl).filter(([t, n]) => n && WICHTIG.test(t)).map(([t, n]) => stueck(t, n)), mehr: Object.entries(zahl).filter(([t, n]) => n && !WICHTIG.test(t)).map(([t, n]) => stueck(t, n)), anzahl: Object.entries(zahl).reduce((a, [t, n]) => a + (WICHTIG.test(t) ? 0 : n), 0), kontakt: hier.some(d => s.geraete.includes(d)) };
  }).sort((a, b) => b.basis - a.basis || a.stern.localeCompare(b.stern));
  const k = p.stuetzpunkt; if (k) { const x = aus.find(q => q.stern === k.stern), text = naechster(p, s, jetzt).text; if (x) x.geplant = text; else aus.push({ stern: k.stern, basis: false, miner: miner(k.stern), netz: [], wer: [], geraete: [], mehr: [], anzahl: 0, kontakt: true, geplant: text }); }
  return aus;
}
