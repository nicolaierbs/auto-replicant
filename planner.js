// Plan: Druckliste, Reparaturen und Verteilung der Mining Drones. Läuft im Dienst, auch wenn niemand zusieht.
// Handelt nur, solange der Plan an ist und ein Replikant im System der Basis steht. Fasst nur Drucker, Mining Drones, Transporter und die Maintenance Drone an.
import * as M from './dashboard/model.js';
import { als } from './decisions.js';
import { mengen, menge, istTransporter, kommt, transportieren, lerneHilfe, lerneGesuch, helfen, hilfeTipps, sternweit, zug } from './transport.js';
import { klonen, klonbereit, worauf } from './replicate.js';
import { kundschaften, lauf } from './scout.js';
import { naechster, umziehen, zuruecktauschen } from './hub-move.js';
import { vorkommen } from './sites.js';
import { stuetzen, naechster as fussNaechster, vormerken, bestand, nochDrucken } from './foothold.js';
import { liefern, naechsteLieferung, bestimmt, auftraege, nochZu } from './delivery.js';
import { hubs, lernePflege, pflegelage, pflegen, pflegetipps } from './upkeep.js';
import { drucken, drucker, fabrikBald, laufende, schiff, schonDa, vorn, waehle, zuordnung } from './printer.js';
import { voll, erkunden, raeumen, warten, bergung, heimholen, versorgen, fernsuche, fernabbau, freigeben, lerneScans, luecke, loslassen, nachdrucken, kurz, AUTO } from './automation.js';
export { mengen };

const MIN = 60000, ZYKLUS = 66000; // gemessene Dauer eines Abbauzyklus
const ERTRAG = { scarce: 2, low: 3, moderate: 5, medium: 5, high: 7, rich: 9 }; // low, moderate, high gemessen; scarce und rich geschätzt
const LEER = { an: false, grund: '', ort: null, replikant: null, drucke: [], reparaturen: [], laeuft: null, drucker: {}, fehler: 0, fest: {}, gesamt: {}, tempo: null, funde: {}, bergung: null, transporte: [], fracht: {}, tnr: 0, hilfe: {}, scans: {}, auto: { erkunden: true, raeumen: true, loslassen: false, nachdrucken: true, reparieren: true, bergen: true, holen: true, versorgen: true, pflegen: true, wach: true }, raeumt: {}, abgelegt: [], druckort: null, vorort: null, abflug: null, kundschaft: null, stuetzpunkt: null, lieferung: null, lieferungen: [], helfen: null, klon: null, umzug: null, pflege: {}, fern: [], zielSeit: 0, empf: {}, weg: [], log: [] };

// --- Rechnen ---
// Restmengen aller offenen Vorkommen. Ist keines mehr offen, gibt es dort nichts abzubauen; ohne Auskunft über den Ort bleibt die Menge offen. Der Server nennt Prozente, die Gesamtmengen stammen aus Scan- und Suchberichten.
export function restmengen(platz, gesamt) {
  const v = (platz && platz.resource_sites) || [], leer = platz && platz.resource_sites ? 0 : Infinity, out = {};
  for (const r of M.RES) out[r] = v.length ? v.reduce((a, s) => a + ((s.resources_remaining_pct || {})[r] || 0) / 100 * ((gesamt[s.designation] || {})[r] ?? 100), 0) : leer;
  return out;
}
// Liegen mehrere Bergungsstellen an einem Ort, verlangt der Server die Angabe, welche gemeint ist: die mit dem größten Rest
export function stelle(platz, r, gesamt) {
  const v = ((platz && platz.resource_sites) || []).filter(s => s.site_type === 'salvage'), rest = s => ((s.resources_remaining_pct || {})[r] || 0) / 100 * ((gesamt[s.designation] || {})[r] ?? 100);
  return v.length > 1 ? { target: v.reduce((a, b) => rest(b) > rest(a) ? b : a).designation } : {};
}
export function bedarf(drucke, kosten, stock) {
  const b = {}; for (const r of M.RES) b[r] = drucke.reduce((a, t) => a + ((kosten[t] || {})[r] || 0), 0) - (stock[r] || 0); return b;
}
// Mit Vorratsangabe zuerst das, wovon am wenigsten da ist. Wer schon Nötiges abbaut, wechselt nur, wenn davon mehr als doppelt so viel da ist oder die anderen Drohnen dort reichen.
// Ohne Vorratsangabe (Bergung): Eine Drohne bleibt, solange ihre Ressource für den nächsten Druck fehlt. Sonst geht sie dorthin, wo je Drohne am meisten offen ist.
export function verteile(drohnen, t1, t2, rest, ertrag, gesperrt = () => false, stock = null) {
  const ok = (t, r) => r && t[r] > 0 && rest[r] > 0, wo = Object.fromEntries(drohnen.map(d => [d.code, d.r])), zuege = [], da = r => stock[r] || 0;
  if (stock) {
    for (const d of drohnen) {
      if (d.fest || gesperrt(d.code)) continue;
      const r0 = wo[d.code], platz = r => ok(t2, r) && drohnen.filter(x => x.code !== d.code && wo[x.code] === r).length < Math.ceil(Math.min(t2[r], rest[r]) / ertrag[r]);
      const nach = M.RES.filter(platz).sort((a, b) => da(a) - da(b))[0]; if (!nach || nach === r0 || (platz(r0) && da(nach) * 2 >= da(r0))) continue;
      zuege.push({ code: d.code, von: r0, nach }); wo[d.code] = nach;
    }
    return zuege;
  }
  for (const d of drohnen) {
    const r0 = wo[d.code]; if (d.fest || ok(t1, r0) || gesperrt(d.code)) continue;
    const n = r => drohnen.filter(x => x.code !== d.code && wo[x.code] === r).length;
    const beste = t => { let b = null, w = 0; for (const r of M.RES) { if (!ok(t, r)) continue; const z = Math.ceil(Math.min(t[r], rest[r]) / ertrag[r]), v = z / (n(r) + .001); if (n(r) < z && v > w) { w = v; b = r; } } return b; };
    const nach = beste(t1) || (ok(t2, r0) ? null : beste(t2));
    if (nach && nach !== r0) { zuege.push({ code: d.code, von: r0, nach }); wo[d.code] = nach; }
  }
  return zuege;
}
// Spielt den Plan Zyklus für Zyklus durch: voraussichtliche Druckzeiten und Aufgaben je Drohne
// drucke: Typen oder { typ, code }, wenn schon feststeht, welcher Drucker es macht. drucker: { code, fabrik, typ, bis }, typ und bis für das, was dort gerade läuft.
export function vorschau({ jetzt, drohnen, stock, rest, drucke, kosten, dauer, laufend = null, drucker = [{ code: null, fabrik: false, ...laufend }], ertrag, grenze = 300 }) { // nur: was dieser Drucker allein noch anfangen darf
  stock = { ...stock }; rest = { ...rest };
  const alle = drucke.map(d => ({ code: null, ...(typeof d === 'string' ? { typ: d } : d), von: null, bis: null, bereit: null })), pr = drucker.map(d => ({ ...d, frei: d.bis || jetzt }));
  const ds = drohnen.map(d => ({ ...d, teile: [{ r: d.r, von: jetzt, bis: null }] })), neue = pr.filter(d => d.typ === 'mining_drone').map(d => d.frei), lang = d => dauer[d.typ] || 0;
  for (let i = 0, t = jetzt, offen = alle.slice(); i < grenze && offen.length; i++) {
    neue.sort((a, b) => a - b); while (neue.length && t >= neue[0]) { neue.shift(); ds.push({ code: 'neu' + i, r: null, teile: [] }); }
    const vorrat = { ...stock }; // was weiter vorn steht, behält sein Material
    for (const d of offen) {
      const k = kosten[d.typ] || {}; if (M.RES.some(r => (k[r] || 0) > (vorrat[r] || 0))) d.bereit = null; else d.bereit ??= t;
      const frei = pr.filter(x => t >= x.frei && !offen.some(o => o !== d && o.von === null && o.code && o.code === x.code)), x = d.bereit === null ? null : d.code ? frei.find(q => q.code === d.code) : waehle(pr, frei.filter(q => !q.nur || q.nur.includes(d.typ)), lang(d));
      if (x) { if (x.nur) x.nur = x.nur.filter((_, j) => j !== x.nur.indexOf(d.typ)); d.code = x.code; d.von = Math.max(x.frei, d.bereit); d.bis = x.frei = d.von + lang(d) * 1000; if (d.typ === 'mining_drone') neue.push(d.bis); for (const r of M.RES) stock[r] = (stock[r] || 0) - (k[r] || 0); }
      for (const r of M.RES) vorrat[r] = (vorrat[r] || 0) - (k[r] || 0);
    }
    offen = offen.filter(d => d.von === null); if (!offen.length) break;
    // Ist alles Material da, kommt es nur noch auf die Drucker an: gleich zum nächsten freien springen
    const schritt = offen.every(d => d.bereit !== null) ? Math.max(ZYKLUS, Math.min(...pr.map(x => x.frei).filter(f => f > t)) - t) : ZYKLUS, wohin = offen.map(d => d.typ);
    for (const z of verteile(ds, null, bedarf(wohin, kosten, stock), rest, ertrag, undefined, stock)) {
      const d = ds.find(x => x.code === z.code), l = d.teile[d.teile.length - 1]; d.r = z.nach;
      if (l && t - l.von < 1000) l.r = z.nach; else { if (l) l.bis = t; d.teile.push({ r: z.nach, von: t, bis: null }); }
    }
    for (const d of ds) if (d.r) { const m = Math.min(ertrag[d.r], Math.max(0, rest[d.r])); rest[d.r] -= m; stock[d.r] = (stock[d.r] || 0) + m; }
    t += Number.isFinite(schritt) ? schritt : ZYKLUS;
  }
  return { drucke: alle.map(({ typ, code, von, bis }) => ({ typ, code, von, bis })), drohnen: Object.fromEntries(ds.map(d => [d.code, d.teile])) };
}

// --- Handeln ---
export class Planer {
  constructor(sp) { this.sp = sp; sp.d.plan = { ...structuredClone(LEER), ...(sp.d.plan || {}) }; sp.d.plan.auto = { ...LEER.auto, ...sp.d.plan.auto }; this.bewegt = {}; this.sperre = {}; this.klage = {}; this.beschaeftigt = false; this.arbeit = false; }
  get p() { return this.sp.d.plan; }
  notiz(text, wer = 'plan') { this.p.log.unshift({ t: this.sp.jetzt(), wer, text }); this.p.log.length = Math.min(this.p.log.length, 40); this.sp.sichern(); }
  // Entscheidung ohne eigenen Befehl an den Server, etwa eine Pause
  entscheidung(text, grund = null, automatik = null) { this.notiz(text); if (this.sp.protokoll) als(automatik ? { quelle: 'automation', automatik } : {}, () => this.sp.protokoll.notieren({ command: text, reason: grund })); }
  halt(grund) { if (!this.p.an) return; this.p.an = false; this.arbeit = false; this.p.grund = grund; this.entscheidung('Plan paused', grund); }

  async stand() {
    // Der Plan gehört einem Replikanten: Sein Schiff druckt und fliegt. Die Geräte der übrigen arbeiten mit, solange sie in Reichweite sind.
    const L = await this.sp.lage(), p = this.p, E = L.einheiten.find(e => e.code === p.replikant) || L.einheiten[0], ort = E.rep.location, hier = p.ort || ort; if (!p.replikant) p.replikant = E.code;
    const alle = [E, ...L.einheiten.filter(e => e !== E)], alles = [...new Map(alle.flatMap(e => e.geraete).reverse().map(d => [d.device_code, d])).values()].reverse(), mit = bestimmt(p, alles.filter(d => d.in_control_range !== false)), roh = alles.map(d => mit.has(d.device_code) ? { ...d, lieferung: mit.get(d.device_code), status: d.status === 'idle' ? 'reserved' : d.status } : d), vor = vormerken(p, E, roh.filter(d => d.in_control_range !== false)), sicht = roh.map(d => vor.has(d.device_code) ? { ...d, reserviert: true, status: d.status === 'idle' ? 'reserved' : d.status } : d), geraete = sicht.filter(d => d.in_control_range !== false), stern = M.starOf(hier);
    // Ist kein Replikant im System der Basis, reicht die Steuerung über FTL Relays: der Server meldet, welche Geräte in Reichweite sind
    const nah = alle.some(e => stern && M.starOf(e.rep.location) === stern), da = nah || geraete.some(d => d.location === hier && d.in_control_range === true), eigen = alle.find(e => e.system && e.stern === stern);
    const system = eigen ? eigen.system : (da && await this.sp.get('/locations/' + stern).catch(() => null)) || E.system, einheit = c => alle.find(e => e.code === c);
    // Darf ein Gerät an einem anderen arbeiten? Innerhalb eines Replikanten immer, sonst nur, wenn das Konto oder der andere Replikant es freigibt.
    const darf = (a, b) => a.replicant_code === b.replicant_code || L.konto.replicant_cooperation === 'shared' || ((einheit(b.replicant_code) || { rep: {} }).rep.cohort_permission === 'public');
    if ('marke' in p) { p.drucker[E.rep.hosted_device_code] ??= { marke: p.marke, auftrag: p.auftrag || null, gesendet: p.gesendet || 0 }; delete p.marke; delete p.auftrag; delete p.gesendet; } // ältere Speicherstände kannten nur das Schiff
    for (const e of this.sp.d.ereignisse) { // Gesamtmengen aus Berichten lernen
      const b = (e.payload || {}).report || {};
      if (b.site && b.resources && !p.gesamt[b.site]) p.gesamt[b.site] = b.resources;
      for (const s of (b.belt && b.belt.resource_sites) || []) if (!p.gesamt[s.designation]) p.gesamt[s.designation] = Object.fromEntries(Object.entries(s.resources).map(([r, x]) => [r, x.original]));
    }
    for (const e of this.sp.d.ereignisse.slice().reverse()) { // Bergungsorte: Fund, Restmengen, Erschöpfung
      const b = e.payload || {}, neu = e.event === 'salvage.discovered' ? [b] : ((b.report || {}).salvage || []);
      for (const f of neu) if (!p.funde[f.designation]) { const m = f.resources || f.resources_remaining || {}; p.funde[f.designation] = { ort: f.location, name: f.name, mengen: m, leer: !!f.depleted }; p.gesamt[f.designation] = m; }
      if (e.event === 'salvage.depleted' && p.funde[b.site]) p.funde[b.site].leer = true;
    }
    // An FTL Beacon reports a new request only as an in-game message, so each new message makes the plan look at the list of active requests once
    const post = Math.max(0, ...this.sp.d.ereignisse.filter(e => e.event === 'message.new').map(e => Date.parse(e.created_at))); if (post > (p.postSeit || 0) && roh.some(d => d.device_type === 'ftl_beacon')) { const r = await this.sp.get('/accounts/events?status=active&limit=20').catch(() => null); if (r) { for (const g of r.events || []) lerneGesuch(p, g); p.postSeit = post; } }
    lerneHilfe(p, this.sp.d.ereignisse); lerneScans(p, this.sp.d.ereignisse); lernePflege(p, this.sp.d.ereignisse);
    const guertel = system ? M.stations(system).find(s => s.code === hier && s.belt) : null, platz = guertel ? await this.sp.get('/locations/' + hier).catch(() => null) : null;
    const ertrag = Object.fromEntries(M.RES.map(r => [r, ERTRAG[guertel && guertel.belt.resources[r]] || 5]));
    const kosten = Object.fromEntries(L.plaene.map(b => [b.device_type, b.resources || {}])), dauer = Object.fromEntries(L.plaene.map(b => [b.device_type, b.print_time || 0]));
    const drohnen = geraete.filter(d => d.device_type === 'mining_drone' && d.location === hier && !d.travel && !d.stowed_in_device_code && (d.mining || d.status === 'idle') && d.device_code !== (p.laeuft || {}).code && !(p.bergung && p.bergung.codes.includes(d.device_code)))
      .map(d => ({ code: d.device_code, r: d.mining ? d.mining.resource_type : null, fest: !!(d.mining && p.fest[d.device_code] === d.mining.resource_type) }));
    const bots = geraete.filter(d => d.device_type === 'maintenance_drone' && d.location === hier && !d.travel && !d.stowed_in_device_code && !d.lieferung && !(d.ami_directive || {}).name), bot = bots.find(d => d.device_code === (p.laeuft || {}).bot) || bots.find(d => p.reparaturen.some(c => { const x = geraete.find(q => q.device_code === c); return x && x.location === hier && darf(d, x); })) || bots[0]; // eine laufende Reparatur gehört zu ihrem Bot
    const laeuft = laufende(sicht, ...alle.map(e => e.rep)), dr = drucker(geraete, E.rep, hier, ort === hier && E.druckt);
    return { L, E, alle, system, da, darf, rep: E.rep, geraete, fern: sicht.filter(d => !geraete.includes(d)), drucker: dr, laeuft, bald: dr.some(d => d.fabrik) ? null : fabrikBald(laeuft, this.sp.d.ereignisse, this.sp.jetzt()), ort, hier, guertel, platz, ertrag, kosten, dauer, drohnen, bot, stock: L.inv[hier] || {}, kommt: kommt(p, hier), rest: restmengen(platz, p.gesamt) };
  }

  async takt() {
    if (!this.p.an) this.arbeit = false;
    if (!this.p.an || this.beschaeftigt) return;
    const weg = () => { const w = this.sp.stoerung(); if (w && !this.ohneServer) this.notiz('The game server is not available. The plan waits and tries again by itself.'); if (!w && this.ohneServer) this.notiz('The game server is back, the plan goes on.'); this.ohneServer = !!w; return w; };
    const vorher = weg(); if (vorher && vorher.warten > 0) return; // nicht anklopfen, solange der Server weg ist
    this.beschaeftigt = true;
    try { await als({ quelle: 'plan', automatik: null, grund: null, taten: null }, async () => { const s = await this.stand(); if (!weg()) await this.schritt(s); }); this.p.fehler = 0; } // auf altem Stand nichts entscheiden
    catch (e) { if (weg()) return; if (++this.p.fehler >= 5) this.halt('the game server refused several times: ' + e.message); else if (this.p.fehler === 1) this.notiz('Will try again: ' + e.message); }
    finally { this.beschaeftigt = false; }
  }
  // Ein bestimmtes Vorkommen nimmt der Server nur bei start_mining an, und das nur bei stehender Drohne
  async abbauen(code, bisher, r, target, grund = null) {
    const tun = x => this.sp.tun('POST', '/devices/' + code, x, grund); if (!target) return tun({ command: bisher ? 'retarget' : 'start_mining', resource_type: r });
    if (bisher) await tun({ command: 'deactivate' }); return tun({ command: 'start_mining', resource_type: r, target });
  }
  // Nebenarbeiten halten den Plan nicht auf: nach einem Fehler ruhen nur sie eine Weile
  async versuch(was, pause, tun, automatik = null) { const t = this.sp.jetzt(); if (t < (this.sperre[was] || 0)) return; try { await als(automatik ? { quelle: 'automation', automatik } : {}, tun); } catch (e) { this.sperre[was] = t + pause; if (this.klage[was] !== e.message) this.entscheidung(was + ' had a problem and tries again in ' + pause / MIN + ' min: ' + e.message); this.klage[was] = e.message; } }
  async schritt(s) {
    const p = this.p, jetzt = this.sp.jetzt(), { rep } = s;
    // Gibt es etwas, das ohne wachen Rechner liegen bliebe? Drucke, für die bekannte Vorkommen nicht reichen, zählen nur, solange dafür gesucht oder Fehlendes abgebaut wird.
    const offen = bedarf(p.drucke, s.kosten, s.stock), sammelt = p.auto.wach && s.drucker.length && M.RES.some(r => offen[r] > 0) && s.geraete.some(d => (d.location === s.hier || (this.holt(s) && M.starOf(d.location) !== M.starOf(s.hier))) && (d.mining ? offen[d.mining.resource_type] > 0 : /^search/.test(d.status)));
    this.arbeit = !!(sammelt || (p.vorort && p.vorort.liste.length && s.ort === p.vorort.ort) || s.laeuft.length || p.abflug || p.kundschaft || p.stuetzpunkt || (p.lieferung && ((p.lieferung.leihe || []).length || (p.lieferung.streife || []).length)) || s.geraete.some(d => d.lieferung) || p.helfen || klonbereit(p, s) || (p.umzug && (p.umzug.leihe || !naechster(p, s, jetzt).ruht)) || p.laeuft || p.bergung || (p.transporte.some(a => !a.fern || p.auto.wach) && s.geraete.some(istTransporter)) || (s.bot && p.reparaturen.some(c => s.geraete.some(d => d.device_code === c && d.location === s.hier))) || (s.drucker.length && p.drucke.length && !Object.entries(bedarf([p.drucke[0]], s.kosten, s.stock)).some(([r, n]) => n > 0 && n > s.rest[r])));
    // Was der Nutzer dem Schiff zum Drucken an einen anderen Ort bringen ließ, ist wieder frei, sobald es dort fertig gedruckt hat
    const druckt = !!(rep.printing || (rep.print_queue || []).length || (p.vorort && p.vorort.liste.length)); if (druckt && s.ort && s.ort !== s.hier && p.abgelegt.includes(s.ort)) p.druckort = s.ort; else if (!druckt && p.druckort) { p.abgelegt = p.abgelegt.filter(o => o !== p.druckort); p.druckort = null; this.sp.sichern(); }
    if (p.vorort) await this.versuch('Printing on your vessel', MIN, () => this.vorOrt(s, jetzt));
    this.weiter(s); if (p.auto.holen && s.guertel) heimholen(this, s); if (p.ort) versorgen(this, s);
    if (p.auto.pflegen && p.ort) await this.versuch('The hub upkeep', 5 * MIN, () => pflegen(this, s, jetzt), 'auto upkeep');
    if (p.bergung) await this.versuch('The salvage', MIN, () => this.bergen(s, jetzt));
    if (auftraege(p).length) await this.versuch('The delivery', MIN, () => liefern(this, s, jetzt));
    if (p.transporte.length) await this.versuch('The transport', MIN, () => transportieren(this, s, jetzt, p.drucke.length ? bedarf([p.drucke[0]], s.kosten, s.stock) : {}));
    let fehlend; const luecken = async () => fehlend ??= await luecke(this, s);
    if (p.auto.loslassen && p.auto.erkunden) await this.versuch('Giving up a site', 10 * MIN, async () => loslassen(this, s, jetzt, await luecken()), 'drop sites');
    if (p.auto.erkunden && s.guertel && s.da) await this.versuch('Exploring', 10 * MIN, () => erkunden(this, s, jetzt, this.mangel(s), this.knapp(s).length > 0), 'explore');
    if (p.auto.nachdrucken && p.auto.erkunden && s.guertel && s.da) nachdrucken(this, s, jetzt, this.mangel(s));
    if (p.auto.erkunden && p.auto.versorgen) await this.versuch('Searching in another system', 10 * MIN, async () => fernsuche(this, s, jetzt, await luecken()), 'explore');
    if (p.auto.raeumen) await this.versuch('Taking over idle drones', 5 * MIN, () => freigeben(this, s, jetzt), 'finish sites');
    if (p.auto.raeumen && p.auto.versorgen) await this.versuch('Mining in another system', 5 * MIN, () => fernabbau(this, s, jetzt), 'finish sites');
    if (p.klon) await this.versuch('Replicating', 5 * MIN, () => klonen(this, s, jetzt));
    if (p.umzug) await this.versuch('Moving the System Hub', 5 * MIN, () => umziehen(this, s, jetzt));
    if (p.umzug) await this.versuch('Reuniting the Surge Plate with its transporter', 5 * MIN, () => zuruecktauschen(this, s, jetzt));
    if (p.abflug && !rep.printing && !rep.travel && !(p.vorort && p.vorort.ort === s.ort)) { // bestellter Abflug, sobald der Drucker fertig ist
      const ziel = p.abflug; if (s.ort === ziel) p.abflug = null; else { await this.versuch('The departure', MIN, async () => { await this.sp.tun('POST', '/replicants/' + s.E.code + '/travel', { destination: ziel }, 'You ordered this departure for after the print'); p.abflug = null; this.notiz('Your vessel departs to ' + ziel); }); return; }
    }
    if (p.helfen) await this.versuch('The request', MIN, () => helfen(this, s));
    if (p.kundschaft) await this.versuch('The scouting tour', MIN, () => kundschaften(this, s, jetzt));
    if (p.stuetzpunkt) await this.versuch('The foothold', MIN, () => stuetzen(this, s, jetzt));
    // Nur der Drucker des Schiffs braucht es an der Basis. Autofactory, Mining Drones und Reparaturen dort laufen weiter, solange irgendein Replikant im selben System steht oder Relays sie steuerbar halten.
    if (!p.ort || !s.da) return;
    await drucken(this, s, jetzt);
    if (p.auto.reparieren) warten(this, s);
    await this.reparieren(s, jetzt);
    const dr1 = s.drohnen.filter(d => d.code !== (p.laeuft || {}).code), ruht = c => jetzt - (this.bewegt[c] || 0) < 70000;
    const zuege = p.drucke.length ? verteile(dr1, null, bedarf(p.drucke, s.kosten, s.stock), s.rest, s.ertrag, ruht, s.stock) : [];
    // Wer für die Druckliste nicht gebraucht wird und nichts tut, sammelt für das Ziel
    const nach = Object.fromEntries(zuege.map(z => [z.code, z.nach])), z3 = this.fuersZiel(s);
    // Alle Plätze am Gürtel belegt und trotzdem Mangel: erst das kleinste Vorkommen leeren, damit eine Suche wieder möglich ist
    const erstRaeumen = p.auto.raeumen && voll(s.platz) && this.mangel(s).length;
    if (!erstRaeumen) zuege.push(...verteile(dr1.map(d => ({ ...d, r: nach[d.code] || d.r })), null, z3, s.rest, s.ertrag, c => ruht(c) || !!nach[c] || (!!dr1.find(d => d.code === c).r && !p.raeumt[c]), s.stock));
    for (const z of zuege) {
      this.bewegt[z.code] = jetzt; delete p.fest[z.code]; delete p.raeumt[z.code];
      await this.sp.tun('POST', '/devices/' + z.code, { command: z.von ? 'retarget' : 'start_mining', resource_type: z.nach }, nach[z.code] && bedarf(p.drucke, s.kosten, s.stock)[z.nach] > 0 ? 'The print list still needs ' + Math.ceil(bedarf(p.drucke, s.kosten, s.stock)[z.nach]) + ' ' + M.RES_NAME[z.nach] : 'The drone was free, and the goal ' + M.typeName(this.sp.d.ziel || 'none') + ' still needs ' + M.RES_NAME[z.nach]); this.notiz(z.code + ' now mines ' + M.RES_NAME[z.nach]);
    }
    // Wer etwas abbaut, das niemand bestellt hat, wechselt zu dem, wovon weniger als halb so viel da ist
    const b2 = bedarf(p.drucke, s.kosten, s.stock), unnoetig = r => !(b2[r] > 0 || z3[r] > 0) && M.RES.some(x => s.rest[x] > 0 && (s.stock[x] || 0) * 2 < (s.stock[r] || 0));
    // Erst die Drucke, dann die Bergung, dann alles Übrige am Gürtel
    const uebrig = () => dr1.filter(d => !zuege.some(z => z.code === d.code) && !(p.bergung && p.bergung.codes.includes(d.code)));
    if (p.auto.bergen && s.platz) bergung(this, s, uebrig());
    if (p.auto.raeumen && s.platz) await this.versuch('Finishing sites', 10 * MIN, () => raeumen(this, s, jetzt, uebrig().filter(d => !d.fest && (!d.r || p.raeumt[d.code] || unnoetig(d.r))), ruht, !!erstRaeumen), 'finish sites');
  }
  // Steht das Schiff woanders als an der Basis, druckt es dort eine eigene Liste vom Vorrat dieses Orts. Sein Drucker nimmt immer nur einen Auftrag an.
  async vorOrt(s, jetzt) {
    const p = this.p, v = p.vorort, { rep } = s, l = rep.printing; if (v.unklar && l && l.device_type === v.unklar.typ && Date.parse(l.started_at) > v.unklar.t - 5000) v.liste.shift(); // die Antwort ging verloren, der Druck läuft aber
    delete v.unklar; if (!v.liste.length) { p.vorort = null; this.sp.sichern(); return; }
    const typ = v.liste[0], da = s.L.inv[v.ort] || {}; if (rep.travel || s.ort !== v.ort || l || (rep.print_queue || []).length || M.RES.some(r => ((s.kosten[typ] || {})[r] || 0) > (da[r] || 0))) return;
    v.unklar = { typ, t: jetzt }; await this.sp.tun('POST', '/replicants/' + s.E.code + '/print', { device_type: typ }, 'You ordered it for your vessel at ' + v.ort); delete v.unklar; v.liste.shift(); this.notiz('Your vessel prints ' + M.typeName(typ) + ' at ' + v.ort);
  }
  vorOrtBild(s, jetzt) {
    const v = this.p.vorort; if (!v) return []; const da = { ...(s.L.inv[v.ort] || {}) }, l = s.rep.printing; let t = s.ort === v.ort ? Math.max(jetzt, l ? Date.parse(l.completes_at) : 0) : null;
    return v.liste.map(typ => {
      const k = s.kosten[typ] || {}, reicht = M.RES.every(r => (k[r] || 0) <= (da[r] || 0)); if (reicht) for (const r of M.RES) da[r] = (da[r] || 0) - (k[r] || 0); else t = null; const von = t; if (t !== null) t += (s.dauer[typ] || 0) * 1000;
      return { typ, code: s.rep.hosted_device_code, wo: 'Your vessel at ' + v.ort, vorort: true, status: this.p.an ? 'planned' : 'paused', von, bis: t, ...(von === null ? { grund: s.ort !== v.ort ? 'Waits for your vessel' : reicht ? 'Waits for the print before it' : 'Waits for materials there' } : {}) };
    });
  }
  // Was die Druckliste braucht oder jeder Druck braucht, die offenen Vorkommen am Gürtel aber nicht mehr hergeben
  mangel(s) { const k = this.knapp(s); return s.platz ? M.RES.filter(r => (['structural', 'conductive', 'carbon'].includes(r) && !(s.rest[r] > 0)) || k.includes(r)) : []; }
  // Davon das, was für Bestelltes und langfristige Ziele wirklich fehlt
  knapp(s) { const n = this.p.fern.length ? this.fuersZiel(s) : bedarf(this.p.drucke, s.kosten, s.stock); return s.platz ? M.RES.filter(r => n[r] > 0 && n[r] > s.rest[r] + (s.kommt[r] || 0)) : []; }
  // Ziele der Reihe nach: das aktuelle, dann die langfristigen. Was schon auf der Druckliste steht, zählt nicht doppelt, und was gerade gedruckt wird, ist bezahlt.
  ziele(s) { return [this.sp.d.ziel, ...this.p.fern].filter(t => s.kosten[t]); }
  wunschliste(s, zahl = Infinity) { const l = [...this.p.drucke, ...s.laeuft.map(x => x.typ)], z = this.ziele(s).slice(0, zahl).filter(t => { const i = l.indexOf(t); if (i >= 0) l.splice(i, 1); return i < 0; }); return [...this.p.drucke, ...z]; }
  fuersZiel(s, zahl) { return bedarf(this.wunschliste(s, zahl), s.kosten, s.stock); }
  // Fehlbedarf bis zum ersten, zweiten, dritten … Stück der Liste
  stufen(s) { return this.wunschliste(s).map((_, i, l) => bedarf(l.slice(0, i + 1), s.kosten, s.stock)); }
  // Bringt gerade jemand von selbst Material aus einem anderen Sternsystem?
  holt(s) { return this.p.an && this.p.auto.versorgen && s.geraete.some(d => istTransporter(d) && !this.p.fest[d.device_code] && sternweit(d, s.geraete)) && Object.entries(s.L.inv).some(([o, m]) => M.starOf(o) !== M.starOf(s.hier) && menge(m)); }
  setzeZiele(typen) { this.sp.d.ziel = typen[0] || null; this.p.fern = typen.slice(1); this.p.zielSeit = this.sp.jetzt(); this.sp.sichern(); }
  weiter(s) { // Ziel gedruckt: das nächste rückt nach
    const p = this.p, z = this.sp.d.ziel; if (!p.fern.length || !this.sp.d.ereignisse.some(e => e.event === 'print.completed' && (e.payload || {}).device_type === z && Date.parse(e.created_at) > p.zielSeit)) return;
    this.setzeZiele(p.fern.slice()); this.entscheidung('Next goal: ' + M.typeName(this.sp.d.ziel), M.typeName(z) + ' is printed');
  }
  // Bergung: hinschicken, alles abbauen, zurückholen. Jede Drohne bekommt je Schritt höchstens einen Befehl.
  async bergen(s, jetzt) {
    const p = this.p, b = p.bergung, tun = async (c, x) => { this.bewegt[c] = jetzt; await this.sp.tun('POST', '/devices/' + c, x, b.zurueck ? 'The salvage at ' + b.ort + ' has ended' : 'Salvage order for ' + b.ort); };
    if (!b.codes.some(c => s.geraete.some(d => d.device_code === c))) { if (b.codes.some(c => s.fern.some(d => d.device_code === c)) || !s.da || jetzt - (b.weg ??= jetzt) < 10 * MIN) return; } else delete b.weg; // außer Reichweite oder kurz nicht gemeldet ist nicht verloren
    const da = b.codes.map(c => s.geraete.find(d => d.device_code === c)).filter(Boolean), platz = da.some(d => d.location === b.ort && !d.travel) ? await this.sp.get('/locations/' + b.ort) : null;
    const rest = platz ? restmengen(platz, p.gesamt) : null; if (rest && !(platz.resource_sites || []).length) for (const r of M.RES) rest[r] = 0;
    if (rest && !b.zurueck && !M.RES.some(r => rest[r] > 0)) { b.zurueck = true; for (const f of Object.values(p.funde)) if (f.ort === b.ort) f.leer = true; this.entscheidung('Salvage at ' + b.ort + ' is finished, the drones return to ' + b.heim, 'All salvage sites there are empty'); }
    b.codes = da.filter(d => !(b.zurueck && d.location === b.heim && !d.travel)).map(d => d.device_code);
    if (!b.codes.length) { p.bergung = null; this.sp.sichern(); return; }
    const frei = da.filter(d => b.codes.includes(d.device_code) && !d.travel && d.device_code !== (p.laeuft || {}).code && jetzt - (this.bewegt[d.device_code] || 0) > 30000), ziel = b.zurueck ? b.heim : b.ort;
    for (const d of frei) if (d.location !== ziel) { await tun(d.device_code, { command: 'travel', destination: ziel }); this.notiz(d.device_code + ' travels to ' + ziel); }
    if (b.zurueck || !rest) return;
    const dort = da.filter(d => d.location === b.ort && !d.travel).map(d => ({ code: d.device_code, r: d.mining ? d.mining.resource_type : null })), e = Object.fromEntries(M.RES.map(r => [r, 5]));
    for (const z of verteile(dort, rest, rest, rest, e, c => !frei.some(d => d.device_code === c))) { this.bewegt[z.code] = jetzt; await this.abbauen(z.code, z.von, z.nach, stelle(platz, z.nach, p.gesamt).target, 'Salvage at ' + b.ort + ': ' + Math.floor(rest[z.nach]) + ' ' + M.RES_NAME[z.nach] + ' left there'); this.notiz(z.code + ' now salvages ' + M.RES_NAME[z.nach] + ' at ' + b.ort); }
  }
  async reparieren(s, jetzt) {
    const p = this.p, finde = c => s.geraete.find(d => d.device_code === c); if (!s.bot) return;
    if (p.laeuft) {
      if (s.bot.status !== 'idle' || jetzt - p.laeuft.seit < 20000) return;
      const d = finde(p.laeuft.code), nun = d ? d.operational_capacity : null;
      if (nun > p.laeuft.von) p.tempo = (jetzt - p.laeuft.seit) / (nun - p.laeuft.von);
      this.notiz(p.laeuft.code + (nun > p.laeuft.von ? ' repaired, now at ' + Math.round(nun) + '%' : ' was not repaired, still at ' + Math.round(nun) + '%')); p.laeuft = null;
    }
    while (s.bot.status === 'idle' && p.reparaturen.length && !p.laeuft) {
      // Wer gerade woanders ist, behält seinen Platz in der Liste und kommt nach der Rückkehr dran
      const code = p.reparaturen.find(c => { const x = finde(c); return !x || x.operational_capacity >= 100 || (x.location === s.hier && !x.travel && s.darf(s.bot, x)); }), d = finde(code); if (!code) return;
      const weg = () => { p.reparaturen = p.reparaturen.filter(c => c !== code); };
      if (!d || d.operational_capacity >= 100) { weg(); this.entscheidung('Repair of ' + code + ' skipped', d ? 'no wear' : 'device not found'); continue; }
      await this.sp.tun('POST', '/devices/' + s.bot.device_code, { command: 'repair', target: code }, 'Planned repair, ' + code + ' is at ' + Math.round(d.operational_capacity) + '%');
      weg(); p.laeuft = { code, bot: s.bot.device_code, seit: jetzt, von: d.operational_capacity }; this.notiz('Repair of ' + code + ' started');
    }
  }
  // Was der Nutzer selbst drückt, geht vor
  vonHand(pfad, b) {
    const wer = (pfad.match(/^\/replicants\/(\w+)\/(travel|teleport)$/) || [])[1]; if (wer && this.p.kundschaft && (!this.p.replikant || wer === this.p.replikant)) { this.p.kundschaft = null; this.notiz('The scouting tour ends, because you steer your vessel yourself'); }
    if (wer && this.p.stuetzpunkt && (!this.p.replikant || wer === this.p.replikant)) { this.notiz('The foothold at ' + this.p.stuetzpunkt.stern + ' is called off, because you steer your vessel yourself'); this.p.stuetzpunkt = null; }
    const code = (pfad.match(/^\/devices\/(\w+)$/) || [])[1];
    if (code && this.p.lieferung && this.p.lieferung.traeger === code) { this.notiz('The delivery to ' + this.p.lieferung.stern + ' is called off, because you steer its carrier yourself'); this.p.lieferung = null; this.p.lieferungen = []; }
    if ((['clear_queue', 'cancel', 'dequeue_print'].includes(b.command) || (b.command === 'deactivate' && this.p.drucker[code])) && this.p.drucke.length) this.halt('you changed the printer by hand');
    if (code && ['start_mining', 'retarget'].includes(b.command)) { this.p.fest[code] = b.resource_type; delete this.p.raeumt[code]; this.sp.sichern(); }
    if (code && ['travel', 'collect_resources', 'deposit_resources', 'recall'].includes(b.command)) this.selbst(code);
  }
  // Ein Transporter, den der Nutzer selbst schickt oder belädt, macht erst mit dem nächsten Transportauftrag wieder mit
  selbst(code) { const alle = Object.values(this.sp.d.antworten).filter(a => a.art === 'geraete' && a.data.devices).flatMap(a => a.data.devices).filter(Boolean), d = alle.find(x => x.device_code === code); for (const c of [d && istTransporter(d) ? code : null, ...((d || {}).attached_devices || []).filter(x => alle.some(y => y.device_code === x.device_code && istTransporter(y))).map(x => x.device_code)]) if (c) { this.p.fest[c] = 'hand'; delete this.p.fracht[c]; this.sp.sichern(); } }
  async dazu(typ, zuerst) {
    const p = this.p, s = await this.stand();
    if (ohneAuftrag(p)) Object.assign(p, { an: true, grund: '', ort: basis(p, s.ort) || p.ort });
    if (!p.drucke.length) schonDa(p, s.drucker);
    zuerst ? p.drucke.splice(vorn(p, s.drucker, s.dauer[typ] || 0, this.sp.jetzt()), 0, typ) : p.drucke.push(typ); this.sp.sichern();
  }

  // --- Bild für Oberfläche und Eingabefeld ---
  async bild() {
    const s = await this.stand(), p = this.p, jetzt = this.sp.jetzt(), { rep } = s, zeit = x => x ? Date.parse(x) : null;
    // Ist das Schiff fort und keine Autofactory da, rechnet der Zeitplan, als wäre es zurück
    const dr = s.drucker.length ? s.drucker : drucker(s.fern.map(d => ({ ...d, in_control_range: true })), rep, s.hier, false), alle = [...(dr.length ? dr : [schiff(rep)]), ...(s.bald ? [{ code: 'bald', fabrik: true, druck: null, schlange: [], bis: s.bald }] : [])], fabriken = alle.filter(d => d.fabrik), wer = zuordnung(p, alle, jetzt), wo = c => !c || !fabriken.length ? '' : c === rep.hosted_device_code ? 'Your vessel' : s.alle.some(e => e !== s.E && e.rep.hosted_device_code === c) ? s.alle.find(e => e.rep.hosted_device_code === c).rep.name : 'Autofactory' + (fabriken.length > 1 ? ' ' + c : '');
    const laufende = s.laeuft.map(x => ({ ...x, wo: wo(x.code) })), laufend = laufende.find(x => x.code === rep.hosted_device_code) || null;
    const fremd = alle.flatMap(d => { const eigene = p.drucke.filter((_, i) => wer[i] === d.code); return d.schlange.filter(t => { const i = eigene.indexOf(t); if (i >= 0) eigene.splice(i, 1); return i < 0; }).map(typ => ({ typ, code: d.code })); }); // von Hand eingereiht
    const reihe = [...fremd, ...p.drucke.map((typ, i) => ({ typ, code: wer[i] }))], v = vorschau({ jetzt, drohnen: s.drohnen, stock: s.stock, rest: s.rest, drucke: reihe, kosten: s.kosten, dauer: s.dauer, drucker: alle.map(d => ({ code: d.code, fabrik: d.fabrik, bis: d.bis, ...(p.stuetzpunkt && !d.fabrik ? { nur: nochDrucken(p, s) } : {}), ...laufende.find(x => x.code === d.code) })), ertrag: s.ertrag });
    const drucke = v.drucke.map((d, i) => {
      const b = bedarf(v.drucke.slice(0, i + 1).map(q => q.typ), s.kosten, s.stock), kann = alle.filter(x => waehle(alle, [x], s.dauer[d.typ] || 0)), code = d.code || (kann.length === 1 ? kann[0].code : null); // ein Name nur, wenn es feststeht
      return { ...d, code, wo: wo(code), status: reihe[i].code ? 'waiting for resources' : p.an ? 'planned' : 'paused', ...(d.von ? {} : { grund: M.RES.some(r => b[r] > s.rest[r] + (s.kommt[r] || 0)) ? this.holt(s) ? 'Waits for materials on the way from another star system' : 'Known sites hold too little' : M.RES.some(r => b[r] > s.rest[r]) ? 'Waits for materials on the way' : p.stuetzpunkt && kann.some(x => !x.fabrik) ? 'Once your vessel is back from ' + p.stuetzpunkt.stern : 'More than 5 hours ahead' }) };
    });
    const dort = this.vorOrtBild(s, jetzt), botAb = s.bot ? jetzt : [...laufende, ...drucke].filter(d => d.typ === 'maintenance_drone').map(d => d.bis)[0] || null;
    // Ende der laufenden Reparatur meldet der Server, die folgenden rechnen mit dem gemessenen Tempo
    const rb = s.bot && s.bot.repair, ende = !p.laeuft ? null : rb && rb.progress_percent < 100 ? zeit(rb.started_at) + rb.eta_seconds * 1000 / (1 - rb.progress_percent / 100) : p.tempo ? p.laeuft.seit + p.tempo * (100 - p.laeuft.von) : null;
    const tempo = p.tempo || (ende && p.laeuft.von < 100 ? (ende - p.laeuft.seit) / (100 - p.laeuft.von) : null), start = {};
    let naechste = p.laeuft ? ende : botAb;
    for (const c of p.reparaturen) { if (s.geraete.some(x => x.device_code === c && x.location !== s.hier)) continue; start[c] = naechste; const d = s.geraete.find(x => x.device_code === c); naechste = naechste && tempo && d ? naechste + tempo * (100 - d.operational_capacity) : null; }
    const rep_ = c => { const i = p.reparaturen.indexOf(c); return i < 0 ? null : s.geraete.some(x => x.device_code === c && x.location !== s.hier) ? { text: 'Repair once it is back' } : { text: 'Repair', ...(start[c] ? { ab: start[c], etwa: true } : i || p.laeuft ? { nach: i ? p.reparaturen[i - 1] : p.laeuft.code } : {}) }; };
    const mehrere = s.alle.length > 1, name = c => (s.alle.find(e => e.code === c) || { rep: { name: c } }).rep.name;
    const geraete = [...s.geraete, ...s.fern].map(d => {
      const c = d.device_code, wirt = s.alle.find(e => e.rep.hosted_device_code === c), x = { code: c, typ: d.device_type, kap: d.operational_capacity, danach: [], ...(mehrere ? { von: name(d.replicant_code) } : {}), ...(mehrere && wirt ? { bewohnt: wirt.rep.name } : {}) }, teile = v.drohnen[c];
      if (s.fern.includes(d)) { // was es zuletzt tat, das läuft beim Server weiter
        const f = d.travel || d.printing || d.search || d.scan, tut = d.travel ? 'Travelling to ' + (d.travel.final_destination || d.travel.destination) : d.printing ? 'Printing ' + M.typeName(d.printing.device_type) : d.mining ? 'Mining ' + M.RES_NAME[d.mining.resource_type] + ' at ' + d.location : d.tracking_site ? 'Keeps ' + d.tracking_site.replace(/^.*-SITE-/, 'Site ') + ' open' : d.stowed_in_device_code ? 'On board' : wort(d.status) + (d.location ? ' at ' + d.location : '');
        return { ...x, jetzt: { text: tut + ', out of control range', ...(f && (f.final_arrives_at || f.arrives_at || f.completes_at) ? { bis: zeit(f.final_arrives_at || f.arrives_at || f.completes_at) } : {}) } };
      }
      if (d.stowed_in_device_code) return { ...x, jetzt: { text: 'On board' } };
      const fr = p.fracht[c], tj = fr && p.transporte.find(a => a.id === fr.job), rb_ = rep_(c), dann = [...(tj ? [{ text: fr.l ? 'Unload ' + mengen(fr.l) + (d.travel ? '' : ' at ' + tj.nach) : 'Load at ' + tj.von }] : []), ...(rb_ ? [rb_] : [])];
      const fahrt = d.travel && ((zug(d, s.geraete) || {}).travel || d.travel); // über mehrere Etappen zählt das Ziel am Ende
      if (fahrt) return { ...x, jetzt: { text: 'Travelling to ' + (fahrt.final_destination || fahrt.destination), bis: zeit(fahrt.final_arrives_at || fahrt.arrives_at) }, danach: dann };
      if (istTransporter(d) && (p.laeuft || {}).code !== c) return { ...x, jetzt: { text: wort(d.status) + ' at ' + d.location + (p.fest[c] ? ' (set by you)' : '') }, danach: dann };
      if ((p.laeuft || {}).code === c) return { ...x, jetzt: { text: 'Being repaired', ...(ende ? { bis: ende, etwa: true } : {}) }, danach: p.drucke.length ? [{ text: 'Back to mining' }] : [] };
      if (c === rep.hosted_device_code || d.device_type === 'autofactory') { const l = laufende.find(q => q.code === c), y = alle.find(q => q.code === c); return { ...x, jetzt: l ? { text: 'Printing ' + M.typeName(l.typ), bis: l.bis } : { text: y && y.schlange.length ? 'Waiting for resources' : wort(d.status) }, danach: [...dort, ...drucke].filter(q => q.code === c).slice(0, 1).map(q => ({ text: 'Print ' + M.typeName(q.typ), ab: q.von, etwa: true })) }; }
      if (d.device_type === 'maintenance_drone' && s.bot && c !== s.bot.device_code) return { ...x, jetzt: { text: wort(d.status) } };
      if (d.device_type === 'maintenance_drone') return { ...x, jetzt: { text: p.laeuft ? 'Repairing ' + p.laeuft.code : wort(d.status), ...(ende ? { bis: ende, etwa: true } : {}) }, danach: p.reparaturen.slice(0, 3).map(r => ({ text: 'Repair ' + r, ...(start[r] ? { ab: start[r], etwa: true } : {}) })) };
      if (d.device_type === 'system_ward') return { ...x, jetzt: { text: d.status === 'warding' ? 'Keeps other players from mining here' : wort(d.status) } };
      if (d.device_type === 'system_hub' && hubs(p, s).includes(d)) { const l = pflegelage(p, s, d); return { ...x, jetzt: { text: wort(d.status) + ' at ' + d.location }, danach: [{ text: 'Upkeep stock for ' + l.reicht + (l.reicht === 1 ? ' service' : ' services') + (l.streife ? '' : ', no patrol') }] }; }
      if (d.tracking_site) return { ...x, jetzt: { text: 'Keeps ' + d.tracking_site.replace(/^.*-SITE-/, 'Site ') + ' open' } };
      const bg = p.bergung && p.bergung.codes.includes(c) ? p.bergung : null;
      if (d.mining && d.location !== s.hier) return { ...x, jetzt: { text: 'Mining ' + M.RES_NAME[d.mining.resource_type] + ' at ' + d.location }, danach: bg ? [{ text: 'Back to ' + bg.heim }] : [] };
      if (bg) return { ...x, jetzt: { text: wort(d.status) }, danach: [{ text: 'Salvage at ' + bg.ort }] };
      if (teile && teile.length) {
        const abbau = r => r ? 'Mining ' + M.RES_NAME[r] : 'Idle', [a, ...n] = teile, r = rep_(c);
        const dn = n.slice(0, 2).map(q => ({ text: abbau(q.r), ab: q.von, etwa: true })); if (r) dn.push(r);
        dn.sort((q, w) => (q.ab ?? 9e15) - (w.ab ?? 9e15)); return { ...x, jetzt: { text: abbau(a.r) + (s.drohnen.find(q => q.code === c).fest ? ' (set by you)' : a.r && p.raeumt[c] ? ' at ' + kurz(p.raeumt[c]) : ''), ...(a.bis ? { bis: a.bis, etwa: true } : {}) }, danach: dn };
      }
      const f = d.search || d.scan; return { ...x, jetzt: { text: wort(d.status), ...(f && f.completes_at ? { bis: zeit(f.completes_at) } : {}) } };
    });
    const offeneZiele = zahl => { const l = s.laeuft.map(x => x.typ); return this.ziele(s).slice(0, zahl).filter(t => { const i = l.indexOf(t); if (i >= 0) l.splice(i, 1); return i < 0; }); }; // nur die Ziele selbst, die übrige Druckliste steht daneben
    return { an: p.an, ort: p.ort, replikanten: s.alle.map(e => ({ code: e.code, name: e.rep.name, plan: e === s.E, ort: e.rep.location || (e.rep.travel || {}).destination || null, faehrt: !!e.rep.travel, wirt: e.wirt ? { code: e.wirt.device_code, typ: e.wirt.device_type } : null, geraete: e.geraete.length })), abflug: p.abflug, kundschaft: p.kundschaft ? lauf(p, s) : null, stuetzpunkt: p.stuetzpunkt ? { stern: p.stuetzpunkt.stern, text: fussNaechster(p, s, jetzt).text } : null, stuetzpunkte: bestand(p, s, jetzt), lieferung: p.lieferung ? { stern: p.lieferung.stern, text: naechsteLieferung(p, s).text } : null, lieferungen: auftraege(p).map(a => ({ stern: a.stern, bake: !!a.bake, text: a === p.lieferung ? naechsteLieferung(p, s).text : s.geraete.some(d => d.lieferung === a.stern) ? 'waits for the Surge Plate, ' + nochZu(a.offen) + ' to go' : 'waits until ' + (a.bake ? 'it is' : 'the next drone is') + ' printed, ' + nochZu(a.offen) + ' to go' })), helfen: p.helfen && p.hilfe[p.helfen] ? { titel: p.hilfe[p.helfen].titel, ort: p.hilfe[p.helfen].ort } : null, klon: p.klon ? worauf(p, s) : null, umzug: p.umzug && !p.umzug.fertig ? { ziel: p.umzug.ziel, text: naechster(p, s, jetzt).text } : null, auto: AUTO.map(([k, wort, text]) => ({ text, an: !!p.auto[k], befehl: wort + (p.auto[k] ? ' off' : ' on') })), wach: this.arbeit && !!this.wachhalten, bergung: p.bergung, transporte: p.transporte.map(a => ({ von: a.von, nach: a.nach, fern: !!a.fern, pflege: !!a.pflege, offen: mengen(a.offen), geliefert: mengen(a.geliefert) })), grund: p.grund, wartet: p.an && !dr.length ? 'The printer continues when your vessel is back at ' + p.ort : p.an && p.ort && !s.da && !rep.travel ? 'The plan waits. None of your replicants is in the system of ' + p.ort + '.' : '',
      ziele: this.ziele(s).map((typ, i) => ({ typ, druckt: (laufende.find(x => x.typ === typ) || {}).bis || null, fehlt: mengen(Object.fromEntries(Object.entries(bedarf(offeneZiele(i + 1), s.kosten, s.stock)).filter(([, n]) => n > 0).map(([r, n]) => [r, Math.ceil(n)]))) })), laufend, laufende, drucke: [...dort, ...drucke], geraete, vorkommen: await vorkommen(this, s, p.drucke.length ? bedarf(p.drucke, s.kosten, s.stock) : {}), empfehlungen: this.empfehlungen(s, { drucke, laufende, botAb, jetzt }), log: p.log };
  }
  empfehlungen(s, { drucke, laufende, botAb, jetzt }) {
    const p = this.p, neu = [], add = (id, text, befehl = null, am = null) => neu.push({ id, text, befehl, am });
    if (!p.an && (p.grund || !ohneAuftrag(p))) add('resume', 'Resume the plan. It is paused: ' + p.grund, 'resume');
    if (p.ort && s.ort && !s.drucker.length && !p.abflug && M.starOf(s.ort) === M.starOf(p.ort) && !Object.values(p.hilfe).some(h => !h.erledigt && h.ort === s.ort)) add('back', 'Fly back to ' + p.ort + '. The printer waits for your vessel there.', 'travel to ' + p.ort);
    const offen = p.drucke.length ? bedarf(p.drucke, s.kosten, s.stock) : {}, knapp = M.RES.filter(r => offen[r] > 0 && offen[r] > s.rest[r] + (s.kommt[r] || 0)), sucher = s.geraete.filter(d => d.device_type === 'survey_drone' && !d.stowed_in_device_code && !d.travel);
    // Suchen kann nur eine freie Survey Drone am Gürtel. Ist die freie woanders, muss sie erst zurück.
    const amOrt = sucher.some(d => d.location === s.hier && d.status === 'idle' && !d.tracking_site), fern = !amOrt && sucher.find(d => d.status === 'idle' && !d.tracking_site && M.starOf(d.location) === M.starOf(s.hier)), suche = fern ? 'travel ' + fern.device_code + ' to ' + s.hier : 'search', erst = fern ? ' First bring Survey Drone ' + fern.device_code + ' back from ' + fern.location + '.' : amOrt ? '' : ' Your Survey Drones are busy, so this takes another one.', selbst = p.an && p.auto.erkunden, sucheJetzt = amOrt || fern ? suche : 'print survey drone', suchtSelbst = selbst && (amOrt || fern);
    const sucht = s.geraete.some(d => d.device_type === 'survey_drone' && d.location === s.hier && /^search/.test(d.status)), fehltDort = s.platz ? ['structural', 'conductive', 'carbon'].filter(r => !(s.rest[r] > 0)) : [];
    if (!knapp.length && fehltDort.length && !sucht && !suchtSelbst && (amOrt || fern || !p.drucke.includes('survey_drone'))) add('site-leer', 'Search the belt for another site. The open sites have no ' + fehltDort.map(r => M.RES_NAME[r]).join(', ').replace(/, ([^,]*)$/, ' or $1') + ' left.' + erst, sucheJetzt);
    if (knapp.length && !sucht && !suchtSelbst && (amOrt || fern || !p.drucke.includes('survey_drone'))) add('site-' + knapp.join('-'), 'Search the belt for another site. The open sites hold too little ' + knapp.map(r => M.RES_NAME[r]).join(' and ') + ' for your print list.' + erst, sucheJetzt);
    for (const [id, text, b] of [...hilfeTipps(p, s), ...pflegetipps(p, s)]) add(id, text, b);
    const orte = p.bergung ? [] : [...new Set(Object.values(p.funde).filter(f => !f.leer).map(f => f.ort))].filter(o => M.starOf(o) === M.starOf(s.hier));
    if (s.guertel && s.drohnen.length > 1 && !(p.an && p.auto.bergen)) for (const o of orte) { const f = Object.values(p.funde).filter(x => x.ort === o && !x.leer), m = summe(f); add('salvage-' + o, 'Salvage ' + o + ': ' + f.map(x => x.name).join(' and ') + ' hold ' + mengen(m) + '.', 'salvage ' + o + ' with ' + Math.min(3, s.drohnen.length - 1) + (s.drohnen.length > 2 ? ' drones' : ' drone')); }
    const planeten = ((s.system || {}).planets || []).filter(x => x.scanned === false).sort((a, b) => !!b.in_habitable_zone - !!a.in_habitable_zone), ziel = planeten[0];
    const frei = sucher.find(d => d.status === 'idle' && d.location === s.hier), dort = sucher.find(d => d.status === 'idle' && planeten.some(x => x.designation === d.location));
    if (selbst) { /* erkundet von allein */ }
    else if (dort) add('scan-' + dort.location, 'Scan ' + dort.location + ' with Survey Drone ' + dort.device_code + '.', 'scan ' + dort.device_code);
    else if (ziel && frei && sucher.some(d => d !== frei && d.location === s.hier)) add('explore-' + frei.device_code, 'Send Survey Drone ' + frei.device_code + ' to ' + ziel.designation + (ziel.in_habitable_zone ? ', the planet in the habitable zone' : '') + ', to look for salvage.', 'travel ' + frei.device_code + ' to ' + ziel.designation);
    else if (ziel) { const n = [...laufende, ...drucke].find(d => d.typ === 'survey_drone'); if (n && sucher.length) add('explore', 'Send the new Survey Drone to ' + ziel.designation + (ziel.in_habitable_zone ? ', the planet in the habitable zone' : '') + ', to look for salvage.', null, n.bis); }
    for (const d of s.geraete) if (d.device_type === 'mining_drone' && d.operational_capacity < 95 && !(p.an && p.auto.reparieren) && botAb && !p.reparaturen.includes(d.device_code) && (p.laeuft || {}).code !== d.device_code) add('repair-' + d.device_code, 'Repair Mining Drone ' + d.device_code + ', it is at ' + Math.round(d.operational_capacity) + '%.', 'repair ' + d.device_code, botAb > jetzt ? botAb : null);
    const ruhig = s.drohnen.filter(d => !d.r).map(d => d.code), z3 = this.fuersZiel(s), was = M.RES.filter(r => s.rest[r] > 0 && s.rest[r] < Infinity).sort((a, b) => Math.max(0, z3[b]) - Math.max(0, z3[a]) || (s.stock[a] || 0) - (s.stock[b] || 0))[0];
    if (ruhig.length && was && s.guertel && !(p.an && (p.auto.raeumen || z3[was] > 0))) add('idle', (ruhig.length > 1 ? ruhig.length + ' Mining Drones are' : 'Mining Drone ' + ruhig[0] + ' is') + ' idle. The belt still has ' + M.RES_NAME[was] + '.', 'mine ' + was + ' with ' + ruhig.join(' '));
    if (!p.drucke.length) { // was gerade gedruckt wird, ist kein Vorschlag mehr
      const z = this.ziele(s).find(t => !laufende.some(x => x.typ === t)), kann = s.drucker.filter(d => waehle(s.drucker, [d], z ? s.dauer[z] || 0 : 0)), am = kann.length && kann.every(d => d.druck) ? Math.min(...kann.map(d => (laufende.find(x => x.code === d.code) || {}).bis || jetzt)) : null;
      add('next-print', 'Choose the next print, the list is empty.' + (z ? ' Your goal is ' + M.typeName(z) + '.' : ''), z ? 'print ' + M.typeName(z) : null, am);
    }
    const ward = s.geraete.find(d => d.device_type === 'system_ward' && d.status !== 'warding' && !d.travel && !d.stowed_in_device_code && !s.geraete.some(h => h.device_type === 'system_hub' && M.starOf(h.location) === M.starOf(d.location))); if (ward) add('ward', 'Activate System Ward ' + ward.device_code + ', other players can mine here right now.', 'activate ' + ward.device_code);
    const alt = p.empf; p.empf = Object.fromEntries(neu.map(e => [e.id, alt[e.id] || jetzt])); p.weg = p.weg.filter(id => p.empf[id]);
    if (Object.keys(alt).join() !== Object.keys(p.empf).join()) this.sp.sichern();
    return neu.filter(e => !p.weg.includes(e.id)).map(e => ({ ...e, t: p.empf[e.id] }));
  }
}
export const summe = funde => { const m = {}; for (const f of funde) for (const r in f.mengen) m[r] = (m[r] || 0) + f.mengen[r]; return m; };
// Die Basis bleibt, solange das Schiff im selben System ist. Sonst zöge eine Bestellung von unterwegs den ganzen Betrieb um.
export const basis = (p, ort) => p.ort && ort && M.starOf(p.ort) === M.starOf(ort) ? p.ort : ort;
export const ohneAuftrag = p => !p.drucke.length && !p.reparaturen.length && !p.transporte.length && !p.bergung;
const wort = s => String(s || '').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
