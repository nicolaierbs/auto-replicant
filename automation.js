// Selbstläufer für Geräte ohne Auftrag, jeder einzeln abschaltbar: Erkunden, Vorkommen räumen, Vorkommen aufgeben, Reparieren, Bergen, Heimholen.
// Geräte, die der Nutzer gestellt hat oder die ein brauchbares Vorkommen offen halten, bleiben unberührt.
import { gewaehlt } from './foothold.js';
import { belegt } from './delivery.js';
import * as M from './dashboard/model.js';
import { menge, mengen, frei as freiAn, kommt, fehlt, istTransporter, kannHin, sternweit, nachschub, zug } from './transport.js';
import { hubs, pflegelage } from './upkeep.js';
import { vorn, waehle } from './printer.js';

// Schlüssel im Plan, Befehlswort, Beschreibung
export const AUTO = [
  ['erkunden', 'explore', 'Idle Survey Drones scan and search in every system that supplies your base, keep new sites open and scan planets again: daily where intelligent life may ask for help, the others every 3 days'],
  ['raeumen', 'finish sites', 'Idle Mining Drones mine what you have least of, and empty the smallest belt site when there is no room for a new one'],
  ['loslassen', 'drop sites', 'Survey Drones give up belt sites that hold nothing you lack, as long as something else is missing, and look for new ones. One site stays open for the Mining Drones there'],
  ['nachdrucken', 'print searchers', 'When material is missing, your base belt has room for another site and no Survey Drone there is free, a new one is printed'],
  ['reparieren', 'auto repair', 'Mining Drones at 90% or less get repaired, one at a time'],
  ['bergen', 'auto salvage', 'Spare Mining Drones empty new salvage sites'],
  ['wach', 'stay awake', 'Your Mac stays awake while materials for the print list are being searched for, mined or fetched'],
  ['holen', 'auto transport', 'Salvaged material is brought to your base, except what a species has asked for'],
  ['versorgen', 'auto supply', 'What your print list and goals lack is fetched from your other star systems, by a Cargo Freighter or a Transport Hauler on a Surge Plate'],
  ['pflegen', 'auto upkeep', 'Your System Hubs keep Structural and Carbon in stock and a Maintenance Drone on patrol in their system']
];
const GUERTEL = /-BELT-\d+$/, ABNUTZUNG = 90, WENIG = 10, HOECHSTENS = 5; // mehr offene Vorkommen je Gürtel lässt der Server nicht zu
export const offene = platz => ((platz && platz.resource_sites) || []).filter(x => x.site_type !== 'salvage').length;
export const voll = platz => offene(platz) >= HOECHSTENS;

// Planeten und Monde dieses Sterns ohne Scan. Monde kennt erst der Bericht ihres Planeten.
export async function unbekannt(sp, system) {
  const aus = []; for (const x of (system || {}).planets || []) {
    if (x.scanned === false) { aus.push({ code: x.designation, au: x.orbital_distance_au || 0, wohn: !!x.in_habitable_zone }); continue; }
    if (x.moon_count > 0) for (const m of ((await sp.get('/locations/' + x.designation).catch(() => null)) || {}).moons || []) if (m.scanned === false) aus.push({ code: m.designation, au: x.orbital_distance_au || 0, wohn: false, mond: true });
  }
  return aus;
}
// Planeten, die wieder einen Blick wert sind. Arten ab „intelligent“ bitten laut Anleitung etwa täglich um Hilfe, und ohne FTL Beacon erfährt man das nur durch einen neuen Scan.
// p.scans merkt sich je Ort Zeit und Lebensstufe. Wann vorher zuletzt gescannt wurde, ist nicht bekannt: Bewohnte sind dann gleich dran, die übrigen nach voller Frist.
const TAG = 86400000, BEWOHNT = /^(intelligent|spacefaring)$/, frist = e => BEWOHNT.test(e.stufe) ? TAG : 3 * TAG;
export function lerneScans(p, ereignisse) {
  const l = p.scans ||= {}; for (const e of ereignisse) if (e.event === 'scan.completed') { const r = (e.payload || {}).report || {}, x = r.planet || r.moon || {}, t = Date.parse(e.created_at); if (!x.designation || (r.moon && !r.planet && !BEWOHNT.test(x.life_stage))) continue; const v = l[x.designation]; if (!v || t > v.t || !v.stufe) l[x.designation] = { t: Math.max(t, (v || {}).t || 0), stufe: x.life_stage || 'none' }; }
}
export async function faellig(planer, system, jetzt) {
  const l = planer.p.scans ||= {}, aus = [], planeten = (system || {}).planets || [];
  for (const x of planeten) if (x.scanned !== false && !l[x.designation]) { const o = await planer.sp.get('/locations/' + x.designation).catch(() => null), stufe = ((o || {}).planet || {}).life_stage; if (o) l[x.designation] = { t: BEWOHNT.test(stufe) ? 0 : jetzt, stufe: stufe || 'none' }; }
  for (const c in l) { const x = planeten.find(q => q.scanned !== false && (c === q.designation || c.startsWith(q.designation + '-'))); if (x && jetzt - l[c].t >= frist(l[c])) aus.push({ code: c, au: x.orbital_distance_au || 0, bewohnt: BEWOHNT.test(l[c].stufe), t: l[c].t }); }
  return aus.sort((a, b) => b.bewohnt - a.bewohnt || a.t - b.t);
}
export async function erkunden(planer, s, jetzt, mangel, dringend = false, fern = false) {
  const p = planer.p, guertel = fern ? s.hier : 'the belt', stern = M.starOf(s.hier), wo = d => d.travel ? d.travel.destination : d.location;
  const alle = s.geraete.filter(d => d.device_type === 'survey_drone' && !d.stowed_in_device_code && !d.attached_to_device_code && wo(d) && M.starOf(wo(d)) === stern);
  const frei = alle.filter(d => d.status === 'idle' && !d.travel && !d.tracking_site && (p.laeuft || {}).code !== d.device_code && jetzt - (planer.bewegt[d.device_code] || 0) > 30000); if (!frei.length) return;
  const vergebenNeu = new Set(), tun = async (d, x, text, grund) => { frei.splice(frei.indexOf(d), 1); if (x.destination !== s.hier) vergebenNeu.add(d.device_code); planer.bewegt[d.device_code] = jetzt; await planer.sp.tun('POST', '/devices/' + d.device_code, x, grund); planer.notiz(d.device_code + text); };
  const vergeben = new Set(alle.filter(d => !frei.includes(d)).map(wo)), ziele = (await unbekannt(planer.sp, s.system)).filter(z => !vergeben.has(z.code));
  const au = d => ((s.system || {}).planets || []).concat({ designation: d.location, orbital_distance_au: s.guertel ? s.guertel.au : 0 }).find(x => d.location === x.designation || d.location.startsWith(x.designation + '-')).orbital_distance_au || 0;
  const scannen = async passt => {
    for (const d of [...frei].sort((a, b) => ziele.some(z => z.code === b.location) - ziele.some(z => z.code === a.location))) { // wer schon dort ist, zuerst: sonst fliegt eine zweite hin
      const z = ziele.filter(passt).sort((a, b) => (b.code === d.location) - (a.code === d.location) || b.wohn - a.wohn || Math.abs(a.au - au(d)) - Math.abs(b.au - au(d)))[0]; if (!z) return;
      ziele.splice(ziele.indexOf(z), 1); await (z.code === d.location ? tun(d, { command: 'scan' }, ' scans ' + z.code, 'Not scanned yet') : tun(d, { command: 'travel', destination: z.code }, ' travels to ' + z.code + ' to scan it', 'Not scanned yet, and the drone was free'));
    }
  };
  // In einem anderen System zuerst die Planeten: dort lagen bisher alle Bergungsstellen, bei Monden keine, und ein Scan dauert viel kürzer als eine Suche
  if (fern) await scannen(z => !z.mond);
  // Dann ein neuer Blick auf bekannte Planeten, je System immer nur eine Drohne, damit das Suchen weitergeht. Der Zeitpunkt gilt ab dem Befehl, sonst scannte sie bis zur Meldung noch einmal.
  if (frei.length && !alle.some(d => !frei.includes(d) && !d.tracking_site && wo(d) !== s.hier)) {
    const alt = (await faellig(planer, s.system, jetzt)).filter(z => !vergeben.has(z.code)), da = frei.find(d => alt.some(z => z.code === d.location)), z = da ? alt.find(q => q.code === da.location) : alt[0], d = da || (z && [...frei].sort((a, b) => Math.abs(z.au - au(a)) - Math.abs(z.au - au(b)))[0]);
    if (z) { const seit = z.t ? 'Last scanned ' + Math.round((jetzt - z.t) / 3600000) + ' h ago' : 'It has not been scanned for a while', grund = seit + (z.bewohnt ? ', and its inhabitants may ask for help again' : ', so something new may have turned up'); if (da) { p.scans[z.code].t = jetzt; await tun(d, { command: 'scan' }, ' scans ' + z.code + ' again', grund); } else await tun(d, { command: 'travel', destination: z.code }, ' travels to ' + z.code + ' to scan it again', grund); }
  }
  // Am Gürtel sucht eine. Fehlt Material für Bestelltes oder langfristige Ziele, suchen so viele, wie Vorkommen frei sind: das Suchen dauert viel länger als der Abbau. Sofort, wenn dort Wichtiges fehlt, sonst erst nach allen Scans. Wer schon an einem unbekannten Ort steht, scannt ihn zuerst. Findet sie etwas, hält sie es offen.
  const suchen = alle.filter(d => /^search/.test(d.status) || (d.travel && d.travel.destination === s.hier) || (!frei.includes(d) && !vergebenNeu.has(d.device_code) && d.status === 'idle' && d.location === s.hier && !d.tracking_site)).length, plaetze = Math.min(dringend ? HOECHSTENS : 1, HOECHSTENS - offene(s.platz));
  for (let n = suchen; s.guertel && n < plaetze && (mangel.length || !ziele.length); n++) {
    const grund = mangel.length ? 'The open belt sites are short of ' + mangel.map(r => M.RES_NAME[r]).join(', ') : 'Every planet and moon is scanned', d = frei.find(x => x.location === s.hier) || frei.find(x => !ziele.some(z => z.code === x.location)); if (!d) break;
    await (d.location === s.hier ? tun(d, { command: 'search' }, ' searches ' + guertel + ' for a new site', grund) : tun(d, { command: 'travel', destination: s.hier }, ' returns to ' + guertel + ' to search for a new site', grund));
  }
  await scannen(() => true);
}

// Vorkommen bleiben offen, und jedes bindet eine Survey Drone. Fehlt Material, ist am Gürtel der Basis noch Platz für ein Vorkommen und keine dort frei, kommt eine neue ganz vorn auf die Druckliste.
export function nachdrucken(planer, s, jetzt, mangel) {
  const p = planer.p, T = 'survey_drone', kosten = s.kosten[T]; if (!mangel.length || !s.platz || !kosten || p.stuetzpunkt || p.abflug || p.kundschaft || p.drucke.includes(T) || s.laeuft.some(x => x.typ === T)) return;
  const wo = d => d.travel ? d.travel.destination : d.location, hier = s.geraete.filter(d => d.device_type === T && !d.stowed_in_device_code && M.starOf(wo(d)) === M.starOf(s.hier)), suchen = hier.filter(d => !d.tracking_site && /^search/.test(d.status)); if (hier.some(d => !d.tracking_site && !suchen.includes(d)) || offene(s.platz) + suchen.length >= HOECHSTENS) return;
  if (!waehle(s.drucker, s.drucker.filter(d => !d.schlange.length), s.dauer[T] || 0) || M.RES.some(r => (kosten[r] || 0) > (s.stock[r] || 0))) return; // nur, wenn sie gleich dran ist: sonst hielte sie anderem das Material fest
  p.drucke.splice(vorn(p, s.drucker, s.dauer[T] || 0, jetzt), 0, T); planer.entscheidung('Survey Drone added to the print list', 'The open belt sites are short of ' + mangel.map(r => M.RES_NAME[r]).join(', ') + ', there is room for another site, and all ' + hier.length + ' Survey Drones here are busy', 'print searchers');
}

// Vorkommen nach Rest, das kleinste zuerst
export const reste = (platz, gesamt) => ((platz && platz.resource_sites) || []).filter(x => x.site_type !== 'salvage').map(x => ({ code: x.designation, rest: Object.fromEntries(M.RES.map(r => [r, ((x.resources_remaining_pct || {})[r] || 0) / 100 * ((gesamt[x.designation] || {})[r] ?? 100)])) }))
  .map(x => ({ ...x, summe: M.RES.reduce((a, r) => a + x.rest[r], 0) })).filter(x => x.summe > 0).sort((a, b) => a.summe - b.summe);
// Beschäftigt freie Drohnen: zuerst das, wovon am wenigsten da ist, und davon das kleinste Vorkommen. Ist am Gürtel kein Platz für ein neues Vorkommen (eng), zuerst das kleinste ganz leeren.
export async function raeumen(planer, s, jetzt, drohnen, gesperrt, eng = false) {
  const p = planer.p, orte = reste(s.platz, p.gesamt), da = {}, z = (o, r) => da[o + r] || 0;
  const offen = drohnen.filter(d => { const o = d.r && orte.find(x => x.code === p.raeumt[d.code]); if (o && o.rest[d.r] > 0) { da[o.code + d.r] = z(o.code, d.r) + 1; return false; } return !gesperrt(d.code); });
  const st = r => s.stock[r] || 0, paare = orte.flatMap((o, i) => M.RES.map(r => ({ o, r, i }))).sort((a, b) => (eng ? a.i - b.i : 0) || st(a.r) - st(b.r) || a.i - b.i);
  for (const d of offen) {
    const x = paare.find(({ o, r }) => o.rest[r] > 0 && z(o.code, r) < Math.ceil(o.rest[r] / s.ertrag[r])); if (!x) return; const { o, r } = x;
    da[o.code + r] = z(o.code, r) + 1; if (r === d.r && !p.raeumt[d.code]) continue; planer.bewegt[d.code] = jetzt; p.raeumt[d.code] = o.code; delete p.fest[d.code];
    await planer.abbauen(d.code, d.r, r, o.code, 'The drone was free, and ' + (eng ? kurz(o.code) + ' has the least left: ' + Math.ceil(o.summe) + ' units' : 'of the open resources you have the least ' + M.RES_NAME[r] + ' in stock: ' + Math.floor(st(r)))); planer.notiz(d.code + ' now mines ' + M.RES_NAME[r] + ' at ' + kurz(o.code));
  }
}
// Die am stärksten abgenutzte Mining Drone kommt auf die Reparaturliste, wenn dort nichts mehr steht
export function warten(planer, s) {
  const p = planer.p; if (!s.bot || p.laeuft || p.reparaturen.length) return;
  const kap = c => s.geraete.find(d => d.device_code === c).operational_capacity, d = s.drohnen.filter(x => !x.fest && kap(x.code) <= ABNUTZUNG && s.darf(s.bot, s.geraete.find(q => q.device_code === x.code))).sort((a, b) => kap(a.code) - kap(b.code))[0];
  if (d) { p.reparaturen.push(d.code); planer.entscheidung('Repair of ' + d.code + ' planned', 'It is at ' + Math.round(kap(d.code)) + '%, the limit is ' + ABNUTZUNG + '%', 'auto repair'); }
}
// Zur Bergung gehen nur Drohnen, die für keinen Druck abbauen, höchstens drei
export function bergung(planer, s, uebrig) {
  const p = planer.p; if (p.bergung) return; const f = Object.values(p.funde).find(x => !x.leer && M.starOf(x.ort) === M.starOf(s.hier)); if (!f) return;
  const kap = c => s.geraete.find(d => d.device_code === c).operational_capacity, w = uebrig.filter(d => !d.fest && !gewaehlt(p, d.code) && (!d.r || p.raeumt[d.code]) && !p.reparaturen.includes(d.code) && d.code !== (p.laeuft || {}).code).sort((a, b) => kap(b.code) - kap(a.code)).slice(0, 3).map(d => d.code); if (!w.length) return;
  for (const c of w) { delete p.raeumt[c]; delete p.fest[c]; } p.bergung = { ort: f.ort, codes: w, heim: s.hier, seit: planer.sp.jetzt(), zurueck: false }; planer.entscheidung(w.join(', ') + ' will salvage ' + f.ort, 'New salvage site ' + f.name + ', and these drones were not needed for prints', 'auto salvage');
}
// Holt Geborgenes und Belohnungen zur Basis. Was ein offenes Gesuch noch braucht, bleibt liegen, ebenso alles, was der Nutzer selbst irgendwohin gebracht hat.
export function heimholen(planer, s) {
  const p = planer.p, inv = s.L.inv, w = s.geraete.filter(d => istTransporter(d) && !p.fest[d.device_code] && kannHin(d, s.geraete, s.hier)), nah = w.filter(d => !sternweit(d, s.geraete)); if (p.transporte.some(a => !a.fern) || !w.length) return;
  const gesuche = Object.values(p.hilfe), offen = gesuche.filter(h => !h.erledigt), halten = {};
  for (const h of offen) { const da = kommt(p, h.ort), f = fehlt(h, inv); for (const r in f) halten[r] = (halten[r] || 0) + Math.max(0, f[r] - (da[r] || 0)); }
  const orte = [...new Set([...Object.values(p.funde).map(f => f.ort).filter(o => !p.abgelegt.includes(o)), ...gesuche.filter(h => h.erledigt).map(h => h.ort)])].filter(o => o !== s.hier && M.starOf(o) === M.starOf(s.hier) && !offen.some(h => h.ort === o) && !(p.bergung && p.bergung.ort === o));
  for (const o of orte) {
    const l = freiAn(p, inv, o), hol = {}; for (const r of M.RES) { const bleibt = Math.min(l[r], halten[r] || 0); halten[r] = (halten[r] || 0) - bleibt; if (l[r] > bleibt) hol[r] = l[r] - bleibt; }
    if (menge(hol) >= WENIG) { p.transporte.push({ id: ++p.tnr, von: o, nach: s.hier, offen: hol, geliefert: {}, codes: nah.length && nah.length < w.length ? nah.map(d => d.device_code) : null }); planer.entscheidung('Material from ' + o + ' will be brought to ' + s.hier, 'No open request needs it there', 'auto transport'); return; }
  }
}
// Holt aus anderen Sternsystemen, was Drucken und Zielen fehlt. Je Transporter ein Auftrag für einen Flug, danach wird neu entschieden. Was der Nutzer selbst irgendwohin gebracht hat oder ein Gesuch dort braucht, bleibt liegen.
export function versorgen(planer, s) {
  const hubOrte = [...s.geraete, ...s.fern].filter(d => d.device_type === 'system_hub').map(d => d.location); // was dort liegt, braucht der Hub selbst
  const p = planer.p; if (!p.auto.versorgen) { for (const a of p.transporte) if (a.fern) a.offen = {}; return; } // was schon geladen ist, kommt noch an
  const orte = Object.keys(s.L.inv).filter(o => M.starOf(o) !== M.starOf(s.hier) && !hubOrte.includes(o) && !p.abgelegt.includes(o) && !Object.values(p.hilfe).some(h => !h.erledigt && h.ort === o)); if (!orte.length) return;
  for (const d of s.geraete) {
    const c = d.device_code; if (!istTransporter(d) || !sternweit(d, s.geraete) || d.travel || d.status !== 'idle' || d.cargo_used > 0 || p.fest[c] || p.fracht[c] || (p.umzug || {}).traeger === zug(d, s.geraete).device_code || belegt(p, s.geraete, zug(d, s.geraete).device_code)) continue;
    if (p.transporte.some(a => a.fern ? a.codes.includes(c) : menge(a.offen) && (!a.codes || a.codes.includes(c)))) continue; // Aufträge des Nutzers gehen vor
    const erst = planer.stufen(s)[0] || {}, da = kommt(p, s.hier), eilig = l => M.RES.reduce((n, r) => n + Math.min(l[r] || 0, Math.max(0, (erst[r] || 0) - (da[r] || 0))), 0);
    const x = orte.map(o => ({ o, l: nachschub(planer, s, o, d.cargo_capacity) })).filter(q => menge(q.l)).sort((a, b) => eilig(b.l) - eilig(a.l) || menge(b.l) - menge(a.l) || (b.o === d.location) - (a.o === d.location))[0]; if (!x) continue;
    p.transporte.push({ id: ++p.tnr, von: x.o, nach: s.hier, offen: x.l, geliefert: {}, codes: [c], fern: true });
    planer.entscheidung(c + ' fetches material from ' + x.o, 'The print list or your goals lack ' + mengen(x.l) + ', and it is there', 'auto supply');
  }
}
// Freie Survey Drones in einem anderen Sternsystem erkunden es und suchen an seinem Gürtel weiter. Was sie finden, halten sie offen.
export async function fernsuche(planer, s, jetzt, mangel) {
  const heim = M.starOf(s.hier), hole = pfad => planer.sp.get(pfad).catch(() => null);
  const sterne = new Set(s.geraete.filter(d => d.device_type === 'survey_drone' && d.status === 'idle' && !d.travel && !d.tracking_site && !d.stowed_in_device_code && !d.attached_to_device_code).map(d => M.starOf(d.location)).filter(x => x && x !== heim));
  for (const stern of sterne) {
    const system = await hole('/locations/' + stern), st = M.stations(system), orte = s.geraete.map(d => d.location || '').filter(o => GUERTEL.test(o) && M.starOf(o) === stern), zahl = o => orte.filter(x => x === o).length;
    const hier = [...new Set(orte)].sort((a, b) => zahl(b) - zahl(a))[0] || (st.find(x => x.belt) || {}).code; // der Gürtel, an dem schon gearbeitet wird
    await erkunden(planer, { ...s, hier: hier || stern, system, guertel: hier ? st.find(x => x.code === hier) || { au: 0 } : null, platz: hier ? await hole('/locations/' + hier) : null }, jetzt, mangel, true, true);
  }
}
// Was der Druckliste und den Zielen fehlt und nirgends in Aussicht ist: nicht unterwegs, nicht in einem anderen System auf Lager, in keinem offenen Vorkommen
const rest = (x, r, gesamt) => ((x.resources_remaining_pct || {})[r] || 0) / 100 * ((gesamt[x.designation] || {})[r] ?? 100);
export async function luecke(planer, s) {
  const p = planer.p, n = planer.fuersZiel(s), da = { ...s.kommt }, dazu = m => { for (const r of M.RES) da[r] = (da[r] || 0) + (m[r] || 0); }; if (!M.RES.some(r => n[r] > 0)) return [];
  const orte = new Set([s.platz ? s.hier : null, ...s.geraete.filter(d => d.mining || d.tracking_site).map(d => d.location), ...Object.values(p.funde).filter(f => !f.leer).map(f => f.ort)].filter(Boolean));
  for (const o of orte) for (const x of ((o === s.hier && s.platz) || await planer.sp.get('/locations/' + o)).resource_sites || []) dazu(Object.fromEntries(M.RES.map(r => [r, rest(x, r, p.gesamt)])));
  if (planer.holt(s)) for (const o of Object.keys(s.L.inv)) if (M.starOf(o) !== M.starOf(s.hier) && !p.abgelegt.includes(o)) dazu(freiAn(p, s.L.inv, o));
  return M.RES.filter(r => n[r] > (da[r] || 0));
}
// Hält eine Survey Drone ein Vorkommen offen, in dem nichts Gebrauchtes mehr steckt, während anderes fehlt, gibt sie es auf und wird frei zum Suchen. Je Schritt höchstens eine, dann wird neu gerechnet.
export async function loslassen(planer, s, jetzt, mangel) {
  if (!mangel.length) return; const p = planer.p, inv = s.L.inv, n = planer.fuersZiel(s), will = new Set(M.RES.filter(r => n[r] > 0));
  for (const h of Object.values(p.hilfe)) if (!h.erledigt) for (const [r, m] of Object.entries(fehlt(h, inv))) if (m > 0) will.add(r);
  for (const h of hubs(p, s)) { const je = pflegelage(p, s, h).je; for (const r in je) if (Object.values(inv).reduce((a, l) => a + (l[r] || 0), 0) < 4 * je[r]) will.add(r); }
  for (const d of s.geraete) {
    const c = d.device_code, daheim = d.location === s.hier; if (d.device_type !== 'survey_drone' || !d.tracking_site || d.travel || !GUERTEL.test(d.location || '') || (p.laeuft || {}).code === c || p.reparaturen.includes(c) || jetzt - (planer.bewegt[c] || 0) < 30000) continue;
    if (daheim ? !s.da || !s.platz : M.starOf(d.location) === M.starOf(s.hier) || !p.auto.versorgen) continue; // nur, wo danach auch weiter gesucht wird
    const platz = daheim ? s.platz : await planer.sp.get('/locations/' + d.location), x = ((platz || {}).resource_sites || []).find(q => q.designation === d.tracking_site); if (!x || !x.resources_remaining_pct) continue; // ohne Auskunft nichts aufgeben
    const drin = M.RES.filter(r => rest(x, r, p.gesamt) >= 1); if (drin.some(r => will.has(r))) continue;
    // Mining Drones sollen nicht leer stehen: Das letzte Vorkommen, das noch etwas hergibt, bleibt offen, solange welche am Gürtel sind
    if (drin.length && s.geraete.some(q => q.device_type === 'mining_drone' && q.location === d.location && !q.travel && !q.stowed_in_device_code) && !platz.resource_sites.some(q => q !== x && !q.depleted && M.RES.some(r => rest(q, r, p.gesamt) >= 1))) continue;
    const suchen = s.geraete.filter(q => q.device_type === 'survey_drone' && ((q.travel || {}).destination || q.location) === d.location && !q.tracking_site && (q.travel || /^search/.test(q.status))).length; if (offene(platz) - 1 + suchen >= HOECHSTENS) continue; // kein Platz für ein neues
    await planer.sp.tun('POST', '/devices/' + c, { command: 'deactivate' }, (drin.length ? 'It only holds ' + drin.map(r => M.RES_NAME[r]).join(', ') : 'It is empty') + ', and no known source covers the missing ' + mangel.map(r => M.RES_NAME[r]).join(', '));
    planer.notiz(c + ' gives up ' + kurz(d.tracking_site) + ' at ' + d.location + ', which only had ' + (drin.map(r => M.RES_NAME[r]).join(', ') || 'nothing') + ' left'); return;
  }
}
// Bergungsstellen eines Systems, die noch etwas hergeben, mit dem, was laut Server übrig ist
async function offeneFunde(planer, stern) {
  const l = []; for (const [key, f] of Object.entries(planer.p.funde)) {
    if (f.leer || M.starOf(f.ort) !== stern) continue; const x = (((await planer.sp.get('/locations/' + f.ort)) || {}).resource_sites || []).find(q => q.designation === key), pct = x && x.resources_remaining_pct;
    const da = M.RES.filter(r => (f.mengen[r] || 0) * (pct ? pct[r] || 0 : 100) / 100 >= 1), summe = da.reduce((a, r) => a + f.mengen[r] * (pct ? pct[r] : 100) / 100, 0); if (summe) l.push({ f, da, summe }); else if (pct) f.leer = true;
  }
  return l;
}
// Ein AMI Mining Controller lässt seine Drohnen stehen, wenn an ihrem Ort nichts mehr zu seiner Vorgabe passt. Ist im selben System sonst noch etwas offen, gibt er sie ab, und der Plan setzt sie ein.
const RUHE = 2 * 60000;
export async function freigeben(planer, s, jetzt) {
  const p = planer.p, seit = planer.ruhig ??= {}, ab = {};
  for (const d of s.geraete) {
    const c = d.device_code, ami = d.controller_device_code; if (d.device_type !== 'mining_drone') continue;
    if (!ami || d.status !== 'idle' || d.mining || d.travel || d.stowed_in_device_code || !d.location || !s.geraete.some(x => x.device_code === ami)) { delete seit[c]; continue; }
    seit[c] ??= jetzt; if (jetzt - seit[c] < RUHE) continue; // zwischen zwei Aufträgen steht jede kurz
    const hier = (((await planer.sp.get('/locations/' + d.location)) || {}).resource_sites || []).some(x => !x.depleted && M.RES.some(r => rest(x, r, p.gesamt) >= 1));
    if (hier || (p.auto.bergen && (await offeneFunde(planer, M.starOf(d.location))).length)) (ab[ami] ??= []).push(c);
  }
  for (const ami in ab) {
    await planer.sp.tun('POST', '/devices/' + ami, { command: 'release', targets: ab[ami] }, 'These Mining Drones were idle while other sites in their system are still open'); for (const c of ab[ami]) { delete seit[c]; delete p.fest[c]; }
    planer.sp.veralten(['geraete']); planer.notiz('AMI Mining Controller ' + ami + ' hands over ' + ab[ami].join(', ') + ', the plan uses them to finish open sites');
  }
}
// Freie Mining Drones in einem anderen Sternsystem, etwa nach einer Reparatur, bauen dort weiter ab: erst, was gebraucht wird, davon das mit dem kleinsten Vorrat an der Basis. Liegt das nur in einer neuen Bergungsstelle, fliegen bis zu drei hin. Ist ihr Ort leer, fliegen sie zum Gürtel, an dem dort gearbeitet wird. Was ein AMI Mining Controller steuert, bleibt ihm überlassen.
export async function fernabbau(planer, s, jetzt) {
  const p = planer.p, z = planer.fuersZiel(s), st = r => s.stock[r] || 0, geschickt = {};
  for (const d of s.geraete) {
    const c = d.device_code, stern = M.starOf(d.location); const unnuetz = d.mining && !(z[d.mining.resource_type] > 0) && p.fest[c] !== d.mining.resource_type; if (d.device_type !== 'mining_drone' || !(unnuetz || (d.status === 'idle' && !d.mining)) || d.travel || !stern || stern === M.starOf(s.hier) || d.stowed_in_device_code || d.attached_to_device_code || d.lieferung || d.controller_device_code || jetzt - (planer.bewegt[c] || 0) < 70000) continue;
    if ((p.bergung && p.bergung.codes.includes(c)) || s.geraete.some(x => x.repair && x.repair.target_device_code === c && !(x.repair.progress_percent >= 100))) continue;
    const orte = ((await planer.sp.get('/locations/' + d.location)) || {}).resource_sites || [];
    const w = orte.flatMap(x => M.RES.map(r => ({ x, r }))).filter(q => rest(q.x, q.r, p.gesamt) >= 1).sort((a, b) => (z[b.r] > 0) - (z[a.r] > 0) || st(a.r) - st(b.r) || rest(b.x, b.r, p.gesamt) - rest(a.x, a.r, p.gesamt))[0];
    if (!w && !d.mining) for (const f of Object.values(p.funde)) if (f.ort === d.location) f.leer = true;
    const dort = o => s.geraete.filter(x => x.device_type === 'mining_drone' && ((x.travel || {}).destination || x.location) === o).length + (geschickt[o] || 0), f = p.auto.bergen && !gewaehlt(p, c) && !(w && z[w.r] > 0) && Object.values(p.funde).find(x => !x.leer && M.starOf(x.ort) === stern && x.ort !== d.location && M.RES.some(r => z[r] > 0 && x.mengen[r] >= 1) && dort(x.ort) < 3);
    // Gibt es am eigenen Ort nichts mehr, leeren sie, was im System sonst noch offen ist, auch wenn es gerade niemand braucht: dorthin, wo je Drohne am meisten liegt
    const q = !f && !w && !d.mining && p.auto.bergen && !gewaehlt(p, c) && (await offeneFunde(planer, stern)).filter(x => x.f.ort !== d.location && x.summe / (dort(x.f.ort) + 1) >= 20).sort((a, b) => b.summe / (dort(b.f.ort) + 1) - a.summe / (dort(a.f.ort) + 1))[0];
    if (q) { geschickt[q.f.ort] = (geschickt[q.f.ort] || 0) + 1; planer.bewegt[c] = jetzt; delete p.fest[c]; await planer.sp.tun('POST', '/devices/' + c, { command: 'travel', destination: q.f.ort }, 'Nothing is open at ' + d.location + ', and ' + q.f.name + ' at ' + q.f.ort + ' still holds ' + q.da.map(r => M.RES_NAME[r]).join(', ')); planer.notiz(c + ' travels to ' + q.f.ort + ' to finish ' + q.f.name); continue; }
    if (f) { geschickt[f.ort] = (geschickt[f.ort] || 0) + 1; planer.bewegt[c] = jetzt; delete p.fest[c]; if (unnuetz) await planer.sp.tun('POST', '/devices/' + c, { command: 'deactivate' }, 'You have enough ' + M.RES_NAME[d.mining.resource_type]); await planer.sp.tun('POST', '/devices/' + c, { command: 'travel', destination: f.ort }, 'New salvage site ' + f.name + ' holds ' + M.RES.filter(r => z[r] > 0 && f.mengen[r] >= 1).map(r => M.RES_NAME[r]).join(', ') + ', which you lack'); planer.notiz(c + ' travels to ' + f.ort + ' to salvage ' + f.name); continue; }
    if (unnuetz) continue; // baut weiter ab, bis es Besseres gibt
    const guertel = !w && s.geraete.map(x => x.location || '').find(o => /-BELT-\d+$/.test(o) && M.starOf(o) === stern && o !== d.location); if (!w && !guertel) continue;
    planer.bewegt[c] = jetzt; delete p.fest[c];
    if (w) { await planer.abbauen(c, false, w.r, orte.length > 1 ? w.x.designation : undefined, 'The drone was free at ' + d.location + ', and you have ' + Math.floor(st(w.r)) + ' ' + M.RES_NAME[w.r] + ' at your base'); planer.notiz(c + ' now mines ' + M.RES_NAME[w.r] + ' at ' + d.location); }
    else { await planer.sp.tun('POST', '/devices/' + c, { command: 'travel', destination: guertel }, 'Nothing is left to mine at ' + d.location); planer.notiz(c + ' travels to ' + guertel + ', nothing is left at ' + d.location); }
  }
}
export const kurz = o => o.replace(/^.*-SITE-/, 'Site ');
