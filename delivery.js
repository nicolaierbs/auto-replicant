// Auftrag „deliver … to …“: Neu Gedrucktes, mit „from STAR“ auch Vorhandenes, fliegt an einer Surge Plate zu einem Stützpunkt, ohne dass das Schiff mitmuss. Ein Cargo Freighter trägt nur Material, keine Geräte.
// Hängt an der Plate sonst ein Transporter, wartet er solange an der Basis und kommt danach wieder daran. Jeder Schritt richtet sich nach dem, was der Server meldet, deshalb übersteht der Auftrag Neustarts und verlorene Antworten.
import * as M from './dashboard/model.js';
import { istTransporter } from './transport.js';

const code = d => d.device_code, name = d => M.typeName(d.device_type) + ' ' + code(d), kann = (d, ...f) => f.every(x => (d.features || []).includes(x));
const stueck = (t, n) => n + ' ' + M.typeName(t) + (n === 1 ? '' : 's');
export const nochZu = offen => Object.entries(offen).filter(([, n]) => n > 0).map(([t, n]) => stueck(t, n)).join(', ').replace(/, (?!.*, )/, ' and ');

// Was mitsoll: was schon an einem Träger des Auftrags hängt, was der Auftrag anderswo ausgesucht hat (holen: Code und Art), dann, was seit der Bestellung an der Basis gedruckt wurde und noch nichts zu tun hat. Nie mehr, als bestellt ist.
// Mehrere Aufträge teilen sich einen Träger: p.lieferung ist dran, p.lieferungen warten. Ergebnis: Code des Geräts und der Ort, für den es bestimmt ist.
export const auftraege = p => [p.lieferung, ...(p.lieferungen || [])].filter(Boolean);
export function bestimmt(p, geraete) {
  const aus = new Map(); for (const a of auftraege(p)) for (const t in a.offen) {
    const holen = a.holen || {};
    const w = geraete.filter(d => d.device_type === t && !aus.has(code(d)) && !d.stowed_in_device_code && !d.controller_device_code && !d.travel), haengt = w.filter(d => a.traeger && d.attached_to_device_code === a.traeger);
    const wahl = w.filter(d => holen[code(d)] && !d.attached_to_device_code && d.location), offen = Object.keys(holen).filter(c => holen[c] === t && !haengt.some(d => code(d) === c)).length;
    const neu = w.filter(d => !holen[code(d)] && !d.attached_to_device_code && d.location === a.heim && (d.status === 'idle' || a.bake) && !d.tracking_site && !p.fest[code(d)] && !p.reparaturen.includes(code(d)) && Date.parse(d.created_at) >= a.seit).sort((x, y) => Date.parse(x.created_at) - Date.parse(y.created_at));
    for (const d of [...haengt, ...wahl, ...neu.slice(0, Math.max(0, a.offen[t] - haengt.length - offen))]) aus.set(code(d), a.stern);
  }
  return aus;
}

// Was als Nächstes dran ist: { text, tun: [Gerät, Befehl, Meldung] }, oder nur { text }, solange gewartet wird
export function naechsteLieferung(p, s) {
  const a = p.lieferung, alle = [...s.geraete, ...s.fern], finde = c => alle.find(d => code(d) === c), last = t => (t.attached_devices || []).map(x => finde(code(x)) || x), los = (d, x, text, mehr) => ({ text: 'next: ' + text, tun: [code(d), x, text], ...mehr });
  // Eine Maintenance Drone geht am Ziel gleich auf Streife: Dort sucht und repariert sie Abgenutztes selbst, der Plan repariert nur an der Basis
  const w = (a.streife || []).map(finde).find(d => d && d.status === 'idle' && !d.travel && !d.attached_to_device_code && !(d.ami_directive || {}).name); if (w) return los(w, { command: 'set_directive', directive: 'patrol' }, 'put ' + name(w) + ' on patrol in ' + a.stern, { wacht: code(w) });
  // Gibt es an der Basis eine zweite, leere Surge Plate, wartet der Transporter nicht länger, sondern fliegt mit ihr weiter
  const steht = (a.leihe || []).map(finde).find(d => d && !d.attached_to_device_code && !d.travel && d.status === 'idle' && !p.fest[code(d)]), frei2 = steht && s.geraete.find(x => kann(x, 'surge', 'attach') && code(x) !== a.traeger && code(x) !== (p.umzug || {}).traeger && !last(x).length && !x.travel && x.status === 'idle' && !x.stowed_in_device_code && !x.attached_to_device_code && !p.fest[code(x)] && x.location === steht.location);
  if (frei2) return { text: 'next: attach ' + name(steht) + ' to ' + name(frei2), tun: [code(frei2), { command: 'attach', device: code(steht) }, name(steht) + ' flies with ' + name(frei2) + ' from now on'], versorgt: code(steht) };
  const offen = nochZu(a.offen), bereit = s.geraete.filter(d => d.lieferung === a.stern && !d.attached_to_device_code && !d.travel), u = p.umzug || {}, holen = a.holen || {};
  let t = a.traeger && finde(a.traeger); if (a.traeger && !t) return { text: 'waits until the Surge Plate ' + a.traeger + ' is in contact again' };
  // Wer noch abbaut, hört erst auf
  const an = (t, d, mehr) => d.mining ? los(d, { command: 'deactivate' }, 'stop ' + name(d) + ' for its flight', mehr) : los(t, { command: 'attach', device: code(d) }, 'attach ' + name(d) + ' to ' + name(t), mehr);
  if (t && t.travel) return { text: name(t) + ' is on its way to ' + (t.travel.final_destination || t.travel.destination) + (last(t).length ? ' with ' + last(t).map(name).join(', ') : '') };
  const geladen = t ? last(t).filter(d => d.device_type in a.offen) : [], platz = t ? (t.attach_capacity || 1) - last(t).length : 0;
  if (geladen.length) {
    if (t.location === a.ziel) return los(t, { command: 'detach' }, 'set down ' + geladen.map(name).join(', ') + ' at ' + a.ziel, { da: geladen });
    const auch = platz > 0 && bereit.find(d => d.location === t.location); if (auch) return an(t, auch);
    return los(t, { command: 'travel', destination: a.ziel }, 'fly to ' + a.ziel + ' with ' + geladen.map(name).join(', '));
  }
  if (t && code(t) === u.traeger) return { text: 'waits until ' + name(t) + ' has moved the System Hub' };
  const leihe = (a.leihe || []).map(finde).filter(d => d && !d.attached_to_device_code);
  if (!bereit.length || !offen) {
    if (t && t.location !== a.heim) return los(t, { command: 'travel', destination: a.heim }, 'bring ' + name(t) + ' back to ' + a.heim);
    if (t && leihe.length && !last(t).length) return leihe[0].location === a.heim && leihe[0].status === 'idle' ? los(leihe[0], null, 'attach ' + name(leihe[0]) + ' to ' + name(t) + ' again', { tun: [code(t), { command: 'attach', device: code(leihe[0]) }, name(leihe[0]) + ' is back on ' + name(t)], zurueck: true }) : leihe[0].status === 'idle' && !leihe[0].travel && !p.fracht[code(leihe[0])] ? los(leihe[0], { command: 'travel', destination: a.heim }, 'bring ' + name(leihe[0]) + ' back to ' + a.heim) : { text: 'waits until ' + name(leihe[0]) + ' is back at ' + a.heim };
    return offen ? { text: 'waits until ' + (Object.keys(holen).length ? Object.keys(holen).join(', ') + ' can be picked up, ' : a.bake ? 'it is printed, ' : 'the next drone is printed, ') + offen + ' to go' } : { text: 'is done', fertig: true };
  }
  // Der Träger mit den meisten Plätzen, der leer ist oder nur Transporter trägt, die solange stehen bleiben können. Was der Nutzer selbst gestellt hat oder der System Hub braucht, bleibt unberührt.
  t ||= s.geraete.filter(x => kann(x, 'surge', 'attach') && !x.stowed_in_device_code && !p.fest[code(x)] && code(x) !== u.traeger && code(x) !== (u.leihe || {}).traeger && last(x).every(d => istTransporter(d) && !p.fest[code(d)])).sort((x, y) => (y.attach_capacity || 1) - (x.attach_capacity || 1) || (y.location === a.heim) - (x.location === a.heim) || last(x).length - last(y).length)[0];
  if (!t) return { text: 'waits for a free Surge Plate, ' + offen + ' to go' }; const mit = { traeger: code(t) }, dran = last(t);
  if (t.travel || t.status !== 'idle' || dran.some(d => d.travel || d.cargo_used > 0 || d.status !== 'idle' || (p.fracht[code(d)] && t.location !== a.heim))) return { text: 'waits until ' + name(t) + ' is free, ' + offen + ' to go', ...mit };
  if (code(t) === u.traeger || dran.some(d => !istTransporter(d))) return { text: 'waits until ' + name(t) + ' is free, ' + offen + ' to go' }; // etwa für den System Hub
  if (dran.length && t.location !== a.heim) return los(t, { command: 'travel', destination: a.heim }, 'bring ' + name(t) + ' to ' + a.heim, mit);
  if (dran.length) return los(t, { command: 'detach' }, dran.map(name).join(', ') + ' makes room on ' + name(t), { ...mit, leihen: dran.map(code) });
  // Erst, was am selben Ort steht, dann Ausgesuchtes, das anderswo wartet, dann frisch Gedrucktes
  const d = bereit.find(d => d.location === t.location) || bereit.find(d => holen[code(d)]) || bereit[0];
  return d.location === t.location ? an(t, d, mit) : los(t, { command: 'travel', destination: d.location }, 'fly to ' + d.location + ' for ' + name(d), mit);
}

// Wer ist dran? Gewechselt wird nur, solange am Träger nichts von diesem Auftrag hängt. Beacons gehen vor, sie sind schnell gesetzt; sonst der Auftrag, für den etwas bereitsteht. Träger und wartender Transporter gehen an den nächsten über.
export function reihum(p, s) {
  const l = p.lieferungen ||= [], a = p.lieferung; if (!l.length) return null;
  const bereit = x => s.geraete.some(d => d.lieferung === x.stern && !d.attached_to_device_code && !d.travel), t = a && a.traeger && [...s.geraete, ...s.fern].find(d => code(d) === a.traeger), fertig = a && !nochZu(a.offen);
  if (a && (((a.streife || []).length) || (a.traeger && (!t || t.travel || s.geraete.some(d => d.attached_to_device_code === a.traeger && d.device_type in a.offen))))) return null;
  const n = l.find(x => x.bake && bereit(x)) || l.find(bereit) || (!a || fertig ? l[0] : null); if (!n || (a && !fertig && bereit(a) && !(n.bake && !a.bake))) return null;
  l.splice(l.indexOf(n), 1); if (a) { n.traeger = a.traeger; n.leihe = a.leihe || []; a.traeger = null; a.leihe = []; if (!fertig) l.unshift(a); } p.lieferung = n; return fertig ? a : null;
}
const erledigt = (planer, a) => planer.entscheidung('Delivery to ' + a.stern + ' finished: ' + nochZu(a.geliefert), 'The order is complete');
export async function liefern(planer, s, jetzt) {
  const p = planer.p, weg = reihum(p, s); if (weg) { erledigt(planer, weg); planer.sp.sichern(); } const a = p.lieferung; if (!a) return; const n = naechsteLieferung(p, s);
  if (n.traeger && n.traeger !== a.traeger) { a.traeger = n.traeger; planer.sp.sichern(); }
  if (n.fertig) { p.lieferung = null; erledigt(planer, a); planer.sp.sichern(); return; }
  if (!n.tun || jetzt - (planer.bewegt[n.tun[0]] || 0) < 9000) return; const [c, x, text] = n.tun; planer.bewegt[c] = jetzt;
  if (n.leihen) { a.leihe = n.leihen; for (const q of p.transporte) if (q.fern && q.codes.some(y => n.leihen.includes(y))) q.offen = {}; for (const y of n.leihen) { delete p.fracht[y]; planer.bewegt[y] = jetzt; } planer.sp.sichern(); }
  try { await planer.sp.tun('POST', '/devices/' + c, x, n.wacht ? 'It looks after your devices in ' + a.stern : n.versorgt ? 'A second Surge Plate is free, so it need not wait for the delivery' : 'You ordered ' + (a.bake ? 'an FTL Beacon' : 'drones') + ' for ' + a.stern); } finally { planer.sp.veralten(['geraete']); }
  if (n.versorgt) a.leihe = a.leihe.filter(y => y !== n.versorgt);
  if (n.wacht) a.streife = a.streife.filter(y => y !== n.wacht);
  if (n.da) for (const d of n.da) { if (a.holen) delete a.holen[code(d)]; if (d.device_type === 'maintenance_drone') a.streife = [...(a.streife || []), code(d)]; a.offen[d.device_type]--; a.geliefert[d.device_type] = (a.geliefert[d.device_type] || 0) + 1; } if (n.zurueck) { a.leihe = []; if (!nochZu(a.offen)) a.traeger = null; }
  planer.notiz('Delivery to ' + a.stern + ': ' + text); planer.sp.sichern();
}
// „deliver 3 survey drones and 5 mining drones to ALUBIANA“, „print 5 mining drones for ALUBIANA“, „at ALUBIANA, print …“ oder „build a maintenance drone and deliver it to ALUBIANA“
// Mit „from CERKEUS“ kommen vorhandene Drohnen von dort, gedruckt wird dann nichts
export function leseLieferung(text) {
  let von = null; const satz = String(text).replace(/\s+from\s+(?:the\s+)?([a-z][a-z0-9_]*)(?:-[a-z0-9-]*)?(?=[\s.!?]|$)/i, (_, x) => { von = x.toUpperCase(); return ''; });
  const m = (von ? satz.replace(/^\s*(?:move|take|transfer|transport|carry|fly)\s/i, 'deliver ') : satz).trim().replace(/[.!?]+$/, '').replace(/^(?:print|build)\s+(.+?)[,\s]+(?:and|then)\s+(?:then\s+)?(?:deliver|bring|send|ship|take)\s+(?:it|them|those)\s+to\s+/i, 'deliver $1 to ').match(/^(?:at\s+([a-z][a-z0-9_]*)\s*,?\s+)?(deliver|bring|send|ship|print|build)\s+(.+?)(?:\s+(?:to|for|at|in)\s+([a-z][a-z0-9_]*))?$/i); if (!m || !!m[1] === !!m[4]) return null;
  const WORT = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }, was = {}; let rest = m[3];
  rest = rest.replace(/(\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten)?\s*(?:more\s+|new\s+)?(survey|mining|maintenance)\s+dr\w+/gi, (_, n, t) => { was[t.toLowerCase() + '_drone'] = Math.min(20, (was[t.toLowerCase() + '_drone'] || 0) + (Number(n) || WORT[String(n).toLowerCase()] || 1)); return ''; });
  return Object.values(was).some(n => n > 0) && !rest.replace(/\band\b|[,&+\s]/gi, '') ? { was, stern: (m[1] || m[4]).toUpperCase(), ...(von ? { von } : {}), druck: /^(print|build)$/i.test(m[2]) } : null;
}
// „place FTL Beacons at HALPLON-4 and CERKEUS-3“: die Orte, wie sie dastehen
export function leseBaken(text) {
  const m = String(text).trim().replace(/[.!?]+$/, '').match(/^(?:place|put|drop|deploy|deliver|bring|send|print|build|set up)\s+(?:(?:\d|an?|the|one|two|three)\s+)?(?:new\s+)?(?:ftl\s+)?beacons?(?:\s+and\s+(?:place|put|drop|deploy|deliver|bring|send)\s+(?:it|them|one))?\s+(?:at|to|in|on|for)\s+(.+)$/i);
  return m ? m[1].split(/\s*,\s*(?:and\s+)?|\s+and\s+/i).map(x => x.replace(/^(?:at|to|on)\s+/i, '').trim()).filter(Boolean) : null;
}
// Ein bekannter Stern, auch leicht verschrieben (Cerkus für CERKEUS), wenn nur einer gemeint sein kann
export function sternName(wort, bekannt) {
  const w = String(wort).toUpperCase(); if (bekannt.includes(w) || w.length < 4) return w;
  const abstand = (a, b) => { let z = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { const n = [i]; for (let j = 1; j <= b.length; j++) n[j] = Math.min(n[j - 1] + 1, z[j] + 1, z[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); z = n; } return z[b.length]; };
  const nah = bekannt.filter(b => abstand(w, b) <= 2); return nah.length === 1 ? nah[0] : w;
}
// Solange etwas mitsoll oder schon hängt, bekommt ein Transporter an diesem Träger keine neue Fahrt
export const belegt = (p, geraete, traeger) => !!p.lieferung && p.lieferung.traeger === traeger && geraete.some(d => d.lieferung);
