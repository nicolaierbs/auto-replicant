// Eingabefeld: versteht kurze englische Befehle und Fragen, handelt über Speicher und Planer, antwortet in Text.
// Antwort { text, frage }: Bei frage ist nichts passiert, erst dieselbe Eingabe mit ok: true führt es aus.
import * as M from './dashboard/model.js';
import { summe, mengen, stelle, basis, ohneAuftrag } from './planner.js';
import { AUTO } from './automation.js';
import { vorn, zuordnung } from './printer.js';
import { worauf } from './replicate.js';
import { lauf, route, systeme, HOECHSTENS, MIN_JE_LY } from './scout.js';
import { SATZ, REICHWEITE, stueck, aussuchen, bestand, minertext } from './foothold.js';
import { naechster, punkt, warte, laeuft } from './hub-move.js';
import { leseLieferung, leseBaken, nochZu, sternName, auftraege } from './delivery.js';
import { menge, istTransporter, frei, leseTransport, fehlt, kannHin, sternweit, uebergeben } from './transport.js';

export const HILFE = [
  'Goals: goal autofactory, then heaven vessel (materials are collected for them in this order)',
  'Ask: status, plan, stock, devices, recommendations, decisions, why AD4828C7',
  'Print: print mining drone, print survey drone next, print 2 mining drones on the vessel (where it is now), remove mining drone',
  'Mine: mine carbon with AD4828C7, auto AD4828C7 (back to the plan)',
  'Repair: repair AD4828C7, repair all',
  'Explore: scan system, scan 7FC3A741, rescan planets (free Survey Drones look at all known planets again), search, search with 7FC3A741',
  'Salvage: salvage planet 1 with 3 drones, stop salvage',
  'Transport: transport all from planet 1 to belt, transport 40 rares and 20 carbon from belt to planet 4, stop transport',
  'Requests: complete planet 4 (handed over as soon as your vessel and the materials are there), cancel complete',
  'Automatic, each on or off: explore, finish sites, print searchers (new Survey Drones when all are busy), drop sites (that hold nothing you lack), auto repair, auto salvage, auto transport, auto supply (from other star systems), auto upkeep (of your System Hubs), stay awake (for example “auto repair off”)',
  'Scout: scout (your vessel visits all unexplored systems and scans them), scout ARAELAR and EELDUNYR, cancel scouting, systems (compares the scanned ones)',
  'Footholds: foothold ALUBIANA (your vessel takes an FTL Relay and drones there and sets them up), foothold ALUBIANA with 2 survey drones and 5 mining drones, cancel foothold, footholds (lists yours), deliver 3 survey drones and 5 mining drones to ALUBIANA (printed at your base, a Surge Plate takes them there), deliver 2 mining drones from CERKEUS to ALUBIANA (moves ones you have), deliver a maintenance drone to ALUBIANA (goes on patrol there), place FTL beacons at HALPLON-4 and CERKEUS-3 (tell you when the locals ask for help), cancel delivery, cancel delivery to ALUBIANA',
  'Travel: stay (cancels a planned departure), travel to belt, travel 7FC3A741 to planet 2',
  'Replicants: replicants, replicate (copies yours into the System Hub once it is printed), cancel replicate, give AD4828C7 to NAME, give all mining drones to NAME, NAME: travel to planet 2',
  'System Hub: move hub to CERKEUS (folds it, flies it there, unfolds and activates it), cancel hub move',
  'Plan: pause, resume, goal autofactory'
].join('\n');
const wohin = (b, uhr) => b.laufende.length ? b.laufende.map(l => 'Printing ' + M.typeName(l.typ) + ' until ' + uhr(l.bis) + (l.wo ? ', ' + l.wo : '')) : ['Printer idle'];
const hubAktiv = d => !!d && d.device_type === 'system_hub' && !/^(idle|stationary|deployed|travel|compact|unfurl|attach)/.test(d.status || '');
const nur = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const dauer = s => s < 90 ? Math.round(s) + ' s' : s < 5400 ? Math.round(s / 60) + ' min' : s < 172800 ? Math.round(s / 360) / 10 + ' h' : Math.round(s / 86400) + ' days';

export function findeTyp(text, plaene) {
  const t = nur(text).replace(/s$/, ''), alle = plaene.map(b => b.device_type); if (!t) return null;
  const genau = alle.filter(x => t.includes(nur(x))).sort((a, b) => b.length - a.length)[0]; if (genau) return genau;
  const teil = alle.filter(x => nur(x).includes(t)); return teil.length === 1 ? teil[0] : null; // „controller“ reicht, „drone“ ist mehrdeutig
}
export function findeOrt(text, system) {
  const t = text.trim(), st = system ? M.stations(system) : [], stern = st[0] && st[0].code;
  const voll = st.find(s => s.code === t.toUpperCase()); if (voll) return voll.code;
  if (/^(the )?(asteroid )?belt$/i.test(t)) return (st.find(s => s.belt) || {}).code || null;
  const p = t.match(/^(?:planet )?(\d+)$/i); if (p) return (st.find(s => s.code === stern + '-' + p[1]) || {}).code || null;
  if (/^(the )?kuiper( belt)?$/i.test(t)) return (st.find(s => /-KUIPER$/.test(s.code)) || {}).code || null;
  if (/^(the )?oort( cloud)?$/i.test(t)) return (st.find(s => /-OORT$/.test(s.code)) || {}).code || null;
  return /^[A-Z][\w-]{2,}$/i.test(t) && !/\s/.test(t) ? t.toUpperCase() : null; // anderer Stern oder Mond: der Server prüft
}

// Mehrere Replikanten: „Nico-2: travel to planet 3“ und „travel Nico-2 to planet 3“ meinen diesen. Ohne Namen ist der gemeint, dem der Plan gehört.
const maske = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function nenne(text, alle) {
  for (const e of alle.slice().sort((a, b) => String(b.rep.name).length - String(a.rep.name).length)) {
    const re = new RegExp('(^|\\s)(?:(?:with|for|as|of|by)\\s+)?(?:' + [e.rep.name, e.code].filter(Boolean).map(maske).join('|') + ')(?:[’\']s)?\\s*[:,]?(?=\\s|$)', 'i');
    if (re.test(text)) return { wer: e, rest: text.replace(re, ' ').replace(/\s+/g, ' ').trim() };
  }
  return { wer: null, rest: text };
}

// Was eine Eingabe am Plan ändern kann. Verschiebt sich hier etwas, war es eine Entscheidung und kommt ins Protokoll.
const abdruck = (p, ziel) => JSON.stringify([ziel, p.fern, p.an, p.drucke, p.reparaturen, (p.transporte || []).map(a => [a.id, a.offen]), p.auto, p.fest, p.abflug, p.helfen, p.kundschaft && p.kundschaft.offen, p.stuetzpunkt && [p.stuetzpunkt.stern, p.stuetzpunkt.satz], auftraege(p).map(a => [a.stern, a.offen]), p.klon, p.umzug && [p.umzug.ziel, p.umzug.fertig], p.bergung, p.weg]);
export async function befehl(roh, k) {
  const pr = k.sp.protokoll; if (!pr) return ausfuehren(roh, k);
  return pr.auftrag(String(roh || '').trim().slice(0, 400), !!k.ok, () => abdruck(k.planer.p, k.sp.d.ziel), () => ausfuehren(roh, k));
}
async function ausfuehren(roh, { sp, planer, ok = false }) {
  const eingabe = String(roh || '').trim().slice(0, 400), ganz = eingabe.replace(/^(please|can you|could you)\s+/i, '').replace(/[.!?]+$/, '');
  if (!ganz) return { text: HILFE };
  const s = await planer.stand(), gabe = ganz.match(/^(?:give|hand over|assign)\s+(.+?)\s+to\s+(.+)$/i), genannt = gabe || /^dismiss\b/i.test(ganz) ? { wer: null, rest: ganz } : nenne(ganz, s.alle), text = genannt.rest || 'status', k = text.toLowerCase(), wer = genannt.wer || s.E;
  const { L, E, geraete } = s, p = planer.p, tz = L.konto.timezone, uhr = t => new Date(t).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
  const codes = (text.toUpperCase().match(/\b[0-9A-F]{8}\b/g) || []), geraet = c => geraete.find(d => d.device_code === c) || s.fern.find(d => d.device_code === c), fremd = codes.find(c => !geraet(c)), weit = codes.find(c => s.fern.some(d => d.device_code === c));
  const res = M.RES.find(r => new RegExp('\\b' + r.replace(/s$/, '') + 's?\\b').test(k)), an = p.an ? '' : ' The plan is paused, type “resume” to continue it.';
  const tun = (code, b) => sp.tun('POST', '/devices/' + code, b), name = d => M.typeName(d.device_type) + ' ' + d.device_code;
  if (fremd) return { text: 'You have no device ' + fremd + '. Type “devices” to see them all.' };
  if (weit && !/^why\b|decision/.test(k)) return { text: name(geraet(weit)) + ' is out of control range. One of your replicants has to be in its system, or connected to it through FTL relays.' };
  let m;
  if (gabe) {
    const an = nenne(gabe[2], s.alle).wer; if (!an) return { text: s.alle.length > 1 ? 'I don’t know the replicant “' + gabe[2] + '”. You have ' + s.alle.map(e => e.rep.name).join(' and ') + '.' : 'You have only one replicant so far, ' + E.rep.name + '.' };
    const an_ = gabe[1].match(/^(.*?)\s+(?:at|on|from)\s+(.+)$/i), was = an_ ? an_[1] : gabe[1], ort = an_ ? findeOrt(an_[2].replace(/^the /i, ''), s.system) : null, alleG = /^(all|everything)( (of )?(my |the )?(devices|drones))?$/i.test(was.trim()), typ = codes.length || alleG ? null : findeTyp(was.replace(/\b(all|every|my|the|an?|one|\d)\b/gi, ''), L.plaene), zahl = Number((was.match(/\b(\d)\b/) || [])[1]) || Infinity;
    if (an_ && !ort) return { text: 'I don’t know the place “' + an_[2] + '”. Try “belt”, “planet 2” or a full name.' };
    if (!codes.length && !alleG && !typ) return { text: 'Which devices? For example “give all mining drones to ' + an.rep.name + '”.' };
    // Ein Gerät, in dem ein Replikant wohnt, bleibt bei ihm, außer es geht an den Bewohner selbst. Eine Matrix ist kein Gerät zum Verschenken.
    const w = (codes.length ? codes.map(geraet) : geraete.filter(d => (!typ || d.device_type === typ) && (!/drones/i.test(was) || /_drone$/.test(d.device_type)) && (!ort || d.location === ort) && !d.stowed_in_device_code)).filter(d => d.replicant_code !== an.code && !/replicant_matrix$/.test(d.device_type) && !s.alle.some(e => e !== an && e.rep.hosted_device_code === d.device_code)).slice(0, zahl);
    if (!w.length) return { text: 'There is nothing to hand over. ' + an.rep.name + ' already has it, or another replicant lives in it.' };
    const liste = w.length > 6 ? Object.entries(w.reduce((a, d) => ({ ...a, [d.device_type]: (a[d.device_type] || 0) + 1 }), {})).map(([t, n]) => n + ' × ' + M.typeName(t)).join(', ') : w.map(name).join(', ');
    if (!ok) return { text: 'Hand over to ' + an.rep.name + ': ' + liste + '? ' + an.rep.name + ' then owns ' + (w.length > 1 ? 'them' : 'it') + ', and you can hand ' + (w.length > 1 ? 'them' : 'it') + ' back the same way.' + (L.konto.replicant_cooperation === 'shared' ? '' : ' Your replicants don’t share devices, so a Maintenance Drone only repairs devices of its own replicant.'), frage: 'Hand over' };
    let fertig = 0; for (const d of w) try { await tun(d.device_code, { command: 'change_owner', target: an.code }); fertig++; } catch (e) { return { text: (fertig ? fertig + ' of ' + w.length + ' handed over to ' + an.rep.name + ', then it stopped' : 'Nothing was handed over') + ' at ' + name(d) + ': ' + e.message, fehler: true }; }
    return { text: an.rep.name + ' now owns ' + liste + '.' };
  }
  const wohnt = e => e.rep.name + ' (' + e.code + '): ' + (e.rep.travel ? 'travelling to ' + e.rep.travel.destination + ', arriving ' + uhr(Date.parse(e.rep.travel.arrives_at)) : 'at ' + e.rep.location) + (e.wirt ? ', lives in ' + M.typeName(e.wirt.device_type) + ' ' + e.wirt.device_code : '') + ', owns ' + e.geraete.length + (e.geraete.length === 1 ? ' device' : ' devices');
  if (/^(?:(?:my|list|show|the|all)\s+)*(?:replicants?|clones?)$/.test(k)) return { text: s.alle.map(e => wohnt(e) + (e === E && s.alle.length > 1 ? '. Its vessel helps with the print list' : '')).join('\n') };
  if (/^(help|\?|commands)$/.test(k)) return { text: HILFE };
  if (/^pause\b|^stop( the)? plan/.test(k)) { planer.halt('you asked for it'); return { text: 'The plan is paused. Drones keep mining what they are on, and a running print or repair finishes.' }; }
  if (/^(resume|continue)\b/.test(k)) { if (ohneAuftrag(p) && !Object.values(p.auto).some(Boolean)) return { text: 'The plan is empty. Add something with “print …” or “repair …”.' }; Object.assign(p, { an: true, grund: '', fehler: 0, ort: p.ort || s.ort }); for (const d of Object.values(p.drucker)) d.gesendet = 0; sp.sichern(); return { text: 'The plan is running again.' }; }

  if ((m = k.match(/^(.+?) (on|off)$/))) {
    const w = m[1].replace(/^(?:auto(?:matic(?:ally)?)? )?(explor\w*|finish.*sites?|(?:drop|release|give up).*sites?|(?:print )?(?:searchers|survey drones)|repairs?|salvage|transports?|suppl(?:y|ies)|(?:hub )?upkeep)$/, '$1'), e = AUTO.find(([key]) => ({ erkunden: /^explor/, raeumen: /^finish/, loslassen: /^(drop|release|give up) /, nachdrucken: /^(print )?(searchers|survey drones)$/, reparieren: /^repair/, bergen: /^salvage/, holen: /^transport/, versorgen: /^suppl(y|ies)$/, pflegen: /^(hub )?upkeep$/, wach: /^(stay|keep)( (my |the )?mac)? awake$/ })[key].test(w));
    if (e && !codes.length) { const ein = m[2] === 'on'; p.auto = { ...p.auto, [e[0]]: ein }; if (ein && ohneAuftrag(p) && !p.grund) Object.assign(p, { an: true, ort: p.ort || s.ort }); sp.sichern(); return { text: (ein ? 'On: ' : 'Off: ') + e[2] + '.' + (p.an ? '' : ' The plan is paused, type “resume” to continue it.') }; }
  }

  if ((m = text.match(/^(?:stop|cancel|end)\s+(?:the\s+|all\s+)*deliver(?:y|ies)(?:\s+(?:to|for)\s+(\S+?))?[.!]?$/i))) {
    const l = auftraege(p), nur = m[1] && sternName(m[1], l.map(x => x.stern)), a = p.lieferung; if (!l.length) return { text: 'No delivery is running.' }; if (nur && !l.some(x => x.stern === nur)) return { text: 'No delivery to ' + nur + ' is running.' };
    p.lieferungen = nur ? (p.lieferungen || []).filter(x => x.stern !== nur) : []; if (!a || (nur && a.stern !== nur)) { sp.sichern(); return { text: 'The delivery to ' + nur + ' is called off. Prints on the list stay on it.' }; } for (const t in a.offen) a.offen[t] = s.geraete.filter(d => d.device_type === t && d.attached_to_device_code && d.attached_to_device_code === a.traeger).length; a.holen = {};
    const noch = nochZu(a.offen); if (!noch && !(a.leihe || []).length && !(a.streife || []).length && !a.traeger) p.lieferung = null; sp.sichern(); return { text: 'The delivery to ' + a.stern + ' is called off. ' + (noch ? 'What is on the way still arrives. ' : '') + 'Prints on the list stay on it.' };
  }
  if (/^(?:re-?scan (?:all |the |my )*planets|scan (?:all |the |my )*planets again)$/.test(k)) { // sonst täglich bei Bewohnten, alle drei Tage bei den übrigen
    const l = Object.values(p.scans ||= {}); for (const x of l) x.t = 0; sp.sichern();
    return { text: 'Free Survey Drones scan your ' + l.length + ' known planets again, one drone at a time in each system. Drones that hold a site open or are searching finish that first.' + (p.auto.erkunden ? '' : ' Type “explore on”, it is off at the moment.') + (p.an ? '' : an) };
  }
  const baken = leseBaken(text); if (baken) { // Ein FTL Beacon hat keinen Antrieb und braucht nichts weiter: hinbringen, abkoppeln, es sendet
    const alle = bestand(p, s, sp.jetzt()), heim = p.ort || s.ort, neu = [], nein = [];
    if (![...geraete, ...s.fern].some(d => ['surge', 'attach'].every(f => (d.features || []).includes(f)))) return { text: 'That needs a Surge Plate, and you have none. Type “print surge plate”.' }; if (!s.kosten.ftl_beacon) return { text: 'You have no blueprint for an FTL Beacon yet.' };
    for (const x of baken) {
      const pl = x.match(/^planet\s+(\d+)$/i), [st, ...rest] = (pl ? M.starOf(heim) + '-' + pl[1] : x).toUpperCase().split('-'), stern = sternName(st, alle.map(q => q.stern)), ort = [stern, ...rest].join('-'), da = alle.find(q => q.stern === stern);
      if (!rest.length || /\s/.test(ort)) nein.push('“' + x + '” is not a planet or moon, name one like ' + M.starOf(heim) + '-4.'); else if (!da || !da.netz.length) nein.push('I can’t reach ' + ort + ', there is no FTL Relay of yours in ' + stern + '.');
      else if ([...geraete, ...s.fern].some(d => d.device_type === 'ftl_beacon' && d.location === ort)) nein.push(ort + ' has a beacon already.'); else if (auftraege(p).some(q => q.stern === ort) || neu.includes(ort)) nein.push('A beacon for ' + ort + ' is ordered already.');
      else if (!await sp.get('/locations/' + ort).catch(() => null)) nein.push('The game knows no place called ' + ort + '.'); else neu.push(ort);
    }
    for (const ort of neu) { const a = { stern: ort, ziel: ort, heim, bake: true, offen: { ftl_beacon: 1 }, geliefert: {}, traeger: null, leihe: [], seit: sp.jetzt() }; p.lieferung ? (p.lieferungen ||= []).push(a) : p.lieferung = a; await planer.dazu('ftl_beacon', true); }
    sp.sichern(); return { text: [neu.length ? (neu.length > 1 ? neu.length + ' FTL Beacons are' : 'An FTL Beacon is') + ' next on the print list. A Surge Plate takes ' + (neu.length > 1 ? 'them' : 'it') + ' to ' + neu.join(' and ') + ' before any other delivery. Type “cancel delivery to ' + neu[0] + '” to call it off.' : '', ...nein].filter(Boolean).join(' ') + (p.an ? '' : an) };
  }
  const lief = leseLieferung(text); if (lief) { // Neu Gedrucktes mit der Surge Plate zu einem Stützpunkt
    const alle = bestand(p, s, sp.jetzt()), heim = p.ort || s.ort, namen = alle.map(q => q.stern); lief.stern = sternName(lief.stern, namen); if (lief.von) lief.von = sternName(lief.von, namen); const x = alle.find(q => q.stern === lief.stern);
    if (x && x.basis && lief.druck) { for (const [t, n] of Object.entries(lief.was)) for (let i = 0; i < n; i++) await planer.dazu(t); return { text: nochZu(lief.was) + ' added to the print list.' + (p.an ? '' : an) }; }
    if (lief.von === lief.stern) return { text: 'They are in ' + lief.stern + ' already.' };
    if (!x || (x.basis && !lief.von) || !x.netz.length) return { text: lief.stern + (x && x.basis ? ' is your base, and new drones are printed there already.' : ' has no foothold of yours yet. Type “foothold ' + lief.stern + '” to set one up.') };
    const traeger = [...geraete, ...s.fern].find(d => ['surge', 'attach'].every(f => (d.features || []).includes(f))); if (!traeger) return { text: 'That needs a Surge Plate, and you have none. Type “print surge plate”.' };
    const guertel = (M.stations(await sp.get('/locations/' + lief.stern).catch(() => null)).find(q => q.belt) || {}).code; if (!guertel) return { text: 'I know no belt in ' + lief.stern + ', so there is nowhere to set the drones down.' };
    const vorher = auftraege(p).find(q => q.stern === lief.stern), a = vorher || { stern: lief.stern, ziel: guertel, heim, offen: {}, geliefert: {}, traeger: null, leihe: [], seit: sp.jetzt() }, druck = [], reihe = !vorher && p.lieferung ? ' The delivery to ' + p.lieferung.stern + ' shares the Surge Plate with it.' : ''; let schon = 0; const merken = () => { if (!vorher) p.lieferung ? (p.lieferungen ||= []).push(a) : p.lieferung = a; };
    if (lief.von) { // Vorhandene Drohnen aus einem anderen System: zuerst, wer dort gerade nichts zu tun hat
      const holen = a.holen ||= {}, dort = { ...s, geraete: geraete.filter(d => M.starOf(d.location) === lief.von && !d.lieferung && !d.controller_device_code) }, w = Object.entries(lief.was).flatMap(([t, n]) => aussuchen(p, dort, t, n)), soll = Object.values(lief.was).reduce((n, m) => n + m, 0);
      if (!w.length) return { text: 'I find no free ' + Object.keys(lief.was).map(M.typeName).join(' or ') + ' in ' + lief.von + '.' };
      for (const d of w) { holen[d.device_code] = d.device_type; a.offen[d.device_type] = (a.offen[d.device_type] || 0) + 1; } merken(); sp.sichern();
      return { text: M.typeName(traeger.device_type) + ' ' + traeger.device_code + ' picks up ' + w.map(d => M.typeName(d.device_type) + ' ' + d.device_code).join(', ') + ' in ' + lief.von + ' and takes ' + (w.length === 1 ? 'it' : 'them') + ' to ' + a.ziel + ((traeger.attach_capacity || 1) === 1 && w.length > 1 ? ', one per flight' : '') + '.' + (w.length < soll ? ' More are not free there.' : '') + reihe + ' Type “cancel delivery” to call it off.' + (p.an ? '' : an) };
    }
    merken(); for (const [t, n] of Object.entries(lief.was)) { // Gedruckt wird nur, was für alle Lieferungen zusammen noch fehlt
      a.offen[t] = (a.offen[t] || 0) + n; const l = auftraege(p), holen = Object.assign({}, ...l.map(q => q.holen || {})), soll = l.reduce((m, q) => m + (q.offen[t] || 0), 0);
      const da = p.drucke.filter(q => q === t).length + s.laeuft.filter(q => q.typ === t).length + Object.values(holen).filter(q => q === t).length + geraete.filter(d => d.device_type === t && !holen[d.device_code] && (d.lieferung || l.some(q => q.traeger && d.attached_to_device_code === q.traeger))).length, neu = Math.min(n, Math.max(0, soll - da)); schon += n - neu; for (let i = 0; i < neu; i++) druck.push(t);
    }
    if (druck.length) { if (ohneAuftrag(p)) Object.assign(p, { an: true, grund: '', ort: basis(p, s.ort) || p.ort }); const i = p.drucke.findIndex(t => (s.dauer[t] || 0) > 3600); p.drucke.splice(i < 0 ? p.drucke.length : i, 0, ...druck); } sp.sichern();
    return { text: M.typeName(traeger.device_type) + ' ' + traeger.device_code + ' takes ' + nochZu(a.offen) + ' from ' + heim + ' to ' + guertel + ' as they are printed' + ((traeger.attach_capacity || 1) === 1 ? ', one per flight' : '') + '. ' + (schon ? schon + ' of them ' + (schon === 1 ? 'was' : 'were') + ' on the print list already. ' : '') + (druck.length ? druck.length + ' more ' + (druck.length === 1 ? 'is' : 'are') + ' on it now. ' : '') + ((traeger.attached_devices || []).length ? 'The transporter on it waits at the base during a delivery. ' : '') + (reihe ? reihe.trim() + ' ' : '') + 'Type “cancel delivery” to call it off.' + (p.an ? '' : an) };
  }

  if ((m = k.match(/^(?:print|build|queue|add)\s+(.+)$/)) && !/^(queue|list|plan)$/.test(m[1])) {
    const schiff = m[1].match(/^(.+?)\s+(?:(?:on|with|by|in|at) (?:the |my )?(?:vessel|ship)|here)$/), ortS = s.ort || (E.rep.travel || {}).destination; if (schiff) m[1] = schiff[1];
    const zuerst = /\b(next|first|now)\b/.test(m[1]), zahl = Math.min(5, Number((m[1].match(/\b(\d)\b/) || [])[1]) || 1), typ = findeTyp(m[1].replace(/\b(next|first|now|an?|another|one|\d)\b/g, ''), L.plaene);
    if (!typ) return { text: 'I don’t know which device you mean. You can print: ' + L.plaene.map(b => M.typeName(b.device_type)).join(', ') + '.' };
    if (schiff && ortS && ortS !== s.hier) { // das Schiff steht woanders: eigene Liste, vom Vorrat dort
      if (!E.druckt) return { text: E.rep.name + ' lives in a device without a printer.' };
      p.vorort = { ort: ortS, liste: [...((p.vorort || {}).liste || []), ...Array(zahl).fill(typ)] }; if (!p.abgelegt.includes(ortS)) p.abgelegt.push(ortS); if (ohneAuftrag(p) && !p.an && !p.grund) Object.assign(p, { an: true, ort: p.ort || s.ort }); sp.sichern();
      const y = planer.vorOrtBild(s, sp.jetzt()).pop(); return { text: (zahl > 1 ? zahl + ' × ' : '') + M.typeName(typ) + ' will be printed on your vessel at ' + ortS + (y.bis ? ', done around ' + uhr(y.bis) : '. ' + y.grund) + '.' + (p.an ? '' : an) };
    }
    if (!s.ort && !s.drucker.length) return { text: 'The printer rests while you travel. Try again on arrival.' };
    for (let i = 0; i < zahl; i++) await planer.dazu(typ, zuerst);
    const d = (await planer.bild()).drucke.filter(x => x.typ === typ), z = zuerst ? d[0] : d[d.length - 1];
    return { text: (zahl > 1 ? zahl + ' × ' : '') + M.typeName(typ) + ' added to the print list.' + (z && z.von ? ' Expected to start around ' + uhr(z.von) + (z.wo ? ', ' + z.wo : '') + '.' : /hours/.test((z || {}).grund) ? ' It starts more than 5 hours from now.' : ' The known sites don’t hold enough for it yet.') + (p.an ? '' : an) };
  }
  if ((m = k.match(/^(?:remove|drop|unqueue)\s+(.+)$/))) {
    const c = codes.find(x => p.reparaturen.includes(x)); if (c) { p.reparaturen = p.reparaturen.filter(x => x !== c); sp.sichern(); return { text: 'Repair of ' + c + ' removed from the plan.' }; }
    const typ = findeTyp(m[1].replace(/\s+(on|from) (the |my )?(vessel|ship)$/, ''), L.plaene), i = p.drucke.lastIndexOf(typ), j0 = p.vorort ? p.vorort.liste.lastIndexOf(typ) : -1;
    if (j0 >= 0) { p.vorort.liste.splice(j0, 1); sp.sichern(); return { text: M.typeName(typ) + ' removed from the prints on your vessel.' }; } if (i < 0) return { text: 'That is not in the plan.' };
    const wer = zuordnung(p, s.drucker, sp.jetzt()), offen = p.drucke.findLastIndex((t, j) => t === typ && !wer[j]), bei = offen < 0 && s.drucker.find(d => d.code === wer[i]);
    if (bei) { // alle liegen schon bei einem Drucker und warten dort auf Material
      const j = bei.schlange.indexOf(typ); if (!bei.fabrik || j < 0) return { text: 'The printer already has it. ' + (bei.fabrik ? 'Try again in a moment.' : 'Use “Clear queue” in the printer section.') };
      await tun(bei.code, { command: 'dequeue_print', index: j }); p.drucker[bei.code].auftrag = null;
    }
    p.drucke.splice(offen < 0 ? i : offen, 1); sp.sichern(); return { text: M.typeName(typ) + ' removed from the print list.' };
  }
  if (/^repair\b/.test(k)) {
    const wahl = codes.length ? codes.map(geraet) : /\ball\b/.test(k) ? geraete.filter(d => d.device_type === 'mining_drone' && d.operational_capacity < 100 && d.location === s.hier).sort((a, b) => a.operational_capacity - b.operational_capacity) : [];
    if (!wahl.length) return { text: codes.length || /\ball\b/.test(k) ? 'Nothing needs a repair here.' : 'Which device? For example “repair AD4828C7”.' };
    const bots = geraete.filter(d => d.device_type === 'maintenance_drone'), zu = wahl.find(d => bots.length && !bots.some(b => s.darf(b, d)));
    if (zu) return { text: 'No Maintenance Drone may repair ' + name(zu) + '. It belongs to ' + (s.alle.find(e => e.code === zu.replicant_code) || E).rep.name + ', and your replicants don’t share devices. Hand over a Maintenance Drone first.' };
    const spur = wahl.find(d => d.tracking_site); if (spur && !ok) return { text: 'A repair switches ' + name(spur) + ' off, and ' + spur.tracking_site + ' would be lost.', frage: 'Repair anyway' };
    if (ohneAuftrag(p)) Object.assign(p, { an: true, grund: '', ort: basis(p, s.ort) });
    const neu = wahl.map(d => d.device_code).filter(c => !p.reparaturen.includes(c) && (p.laeuft || {}).code !== c); p.reparaturen.push(...neu); sp.sichern();
    return { text: neu.length ? 'Repairs planned, one at a time: ' + neu.join(', ') + '.' + (s.bot ? '' : ' They start once a Maintenance Drone is here.') + (wahl.some(d => d.location !== s.hier) ? ' ' + wahl.filter(d => d.location !== s.hier).map(d => d.device_code).join(', ') + ' will be repaired once back at ' + s.hier + '.' : '') + an : 'Already planned.' };
  }
  if (/^(stop|end|cancel) (the |all )?transports?\b/.test(k)) { const eigene = p.transporte.filter(a => !a.fern && !a.pflege); if (!eigene.length) return { text: p.transporte.length ? 'Only automatic trips are running. Type “auto supply off” or “auto upkeep off” to stop them.' : 'No transport is running.' }; for (const a of eigene) a.offen = {}; sp.sichern(); return { text: 'The transports stop. What is already loaded is still delivered.' + an }; }
  const tr = leseTransport(text);
  if (tr) {
    const platz = t => /^((the|my|your) )*(heaven )?(vessel|ship)$|^here$/i.test(t.trim()) ? s.ort : findeOrt(t.replace(/^the /i, ''), s.system), von = platz(tr.von), nach = platz(tr.nach);
    if (!von || !nach || von === nach) return { text: von && nach ? 'Both places are the same.' : 'I don’t know the place “' + (von ? tr.nach : tr.von) + '”. Try “belt”, “planet 2” or a full name.' };
    const da = frei(p, L.inv, von), offen = Object.fromEntries(M.RES.map(r => [r, tr.was === 'alles' || tr.was[r] === Infinity ? da[r] : tr.was[r] || 0]).filter(([, n]) => n > 0)), knapp = M.RES.filter(r => offen[r] > da[r]);
    if (knapp.length) return { text: von + ' has only ' + knapp.map(r => da[r] + ' ' + M.RES_NAME[r]).join(' and ') + ' free.' };
    if (!menge(offen)) return { text: 'There is nothing to pick up at ' + von + '.' };
    const alleT = geraete.filter(d => istTransporter(d) && (!codes.length || codes.includes(d.device_code))), kann = alleT.filter(d => kannHin(d, geraete, von, nach)), nah = codes.length ? [] : kann.filter(d => !sternweit(d, geraete)), w = nah.length ? nah : kann; // was zwischen Sternen fliegen kann, bleibt dafür frei
    if (!w.length) return { text: alleT.length || M.starOf(von) !== M.starOf(nach) ? 'None of your transporters can fly that route. Between star systems it takes a Cargo Freighter, or a Transport Hauler attached to a Surge Plate.' : 'You need a Transport Drone or Transport Hauler for that. Type “print transport drone”.' };
    const h = Object.values(p.hilfe).find(x => { const f = fehlt(x, L.inv); return !x.erledigt && x.ort !== nach && menge(f) && Object.keys(f).every(r => da[r] >= f[r]) && Object.keys(f).some(r => da[r] - (offen[r] || 0) < f[r]); });
    if (h && !ok) return { text: 'This also takes materials that “' + h.titel + '” at ' + h.ort + ' asks for: ' + mengen(h.braucht) + '.', frage: 'Transport anyway' };
    if (ohneAuftrag(p)) Object.assign(p, { an: true, grund: '', ort: basis(p, s.ort) });
    for (const d of w) delete p.fest[d.device_code];
    p.transporte.push({ id: ++p.tnr, von, nach, offen, geliefert: {}, codes: codes.length || w.length < kann.length ? w.map(d => d.device_code) : null }); if (!p.abgelegt.includes(nach) && nach !== s.hier) p.abgelegt.push(nach); p.abgelegt = p.abgelegt.filter(o => o !== von); sp.sichern();
    const fahrten = Math.ceil(menge(offen) / w.reduce((a, d) => a + d.cargo_capacity, 0));
    return { text: mengen(offen) + ' will be brought from ' + von + ' to ' + nach + ' by ' + w.map(name).join(' and ') + ', in ' + fahrten + (fahrten > 1 ? ' trips' : ' trip') + (w.length > 1 ? ' each' : '') + '.' + an };
  }
  if (/^(?:stop|cancel|end) (?:the )?(?:complet\w*|help\w*|request)$/.test(k)) { const z = p.helfen; p.helfen = null; sp.sichern(); return { text: z ? 'Nothing will be handed over.' : 'No handover is planned.' }; }
  if ((m = text.match(/^(?:complete|fulfill?|resolve)\s+(?:the\s+)?(?:(?:request|event)\s+)?(?:(?:at|from|on)\s+)?(.+)$/i))) {
    const ziel = findeOrt(m[1], s.system), [des, h] = Object.entries(p.hilfe).find(([d, x]) => !x.erledigt && (d === m[1].toUpperCase() || x.ort === ziel)) || [];
    if (!h) return { text: 'No open request is known there.' };
    const f = fehlt(h, L.inv), noch = [menge(f) ? h.ort + ' still needs ' + mengen(f) + '.' : '', s.ort !== h.ort ? 'Your vessel has to be at ' + h.ort + ' for that. Type “travel to ' + h.ort + '”.' : ''].filter(Boolean).join(' ');
    if (h.geraete.length && noch) return { text: noch };
    if (noch && !ok) return { text: noch + ' Hand over ' + mengen(h.braucht) + ' for “' + h.titel + '” as soon as both are there? You can’t take it back.' + (h.lohn ? ' You get ' + h.lohn + '.' : ''), frage: 'Hand over then' };
    if (noch) { if (ohneAuftrag(p) && !p.grund) Object.assign(p, { an: true, ort: p.ort || s.ort }); p.helfen = des; sp.sichern(); return { text: '“' + h.titel + '” will be completed as soon as your vessel and the materials are at ' + h.ort + '. Type “cancel complete” to call it off.' + (p.an ? '' : an) }; }
    if (!ok) return { text: 'Hand over ' + mengen(h.braucht) + ' for “' + h.titel + '”? You can’t take it back.' + (h.lohn ? ' You get ' + h.lohn + '.' : ''), frage: 'Hand over' };
    await uebergeben(planer, s, des, h); return { text: '“' + h.titel + '” is completed.' + (h.lohn ? ' You get ' + h.lohn + '.' : '') };
  }
  if (/^(?:stop|cancel|end) (?:the )?(?:replicat\w*|clon\w*)$/.test(k)) { const z = p.klon; p.klon = null; sp.sichern(); return { text: z ? 'Your replicant will not be copied.' : 'No copy is planned.' }; }
  if (/^(replicate|clone (me|myself|my replicant|nico\S*))\b/.test(k)) {
    const z = codes[0] && geraet(codes[0]); if (z && !(z.features || []).includes('cradle')) return { text: name(z) + ' can’t house a replicant. That takes a System Hub, a Matrix Container or a vessel.' };
    if (z && s.alle.some(e => e.rep.hosted_device_code === z.device_code)) return { text: 'A replicant already lives in ' + name(z) + '.' };
    const offen = ['empty_replicant_matrix', ...(z ? [] : ['system_hub'])].filter(t => !geraete.some(d => d.device_type === t) && !p.drucke.includes(t) && !s.laeuft.some(x => x.typ === t)); if (offen.length) return { text: 'That also takes ' + offen.map(t => 'a new ' + M.typeName(t)).join(' and ') + '. Type “print ' + M.typeName(offen[0]).toLowerCase() + '” first.' };
    const wo = z ? name(z) : 'the System Hub'; if (!ok) return { text: 'Copy ' + E.rep.name + ' into ' + wo + '? The new replicant stays for good, and the matrix is used up.', frage: 'Replicate' };
    if (ohneAuftrag(p) && !p.grund) Object.assign(p, { an: true, ort: p.ort || s.ort }); p.klon = { ziel: z ? z.device_code : null, seit: sp.jetzt() }; sp.sichern();
    return { text: E.rep.name + ' will be copied into ' + wo + ', ' + worauf(p, s) + '. Type “cancel replicate” to call it off.' + an };
  }
  if (/^(?:stop|cancel|end) (?:the )?(?:(?:system )?hub(?: move| trip)?|(?:move|moving) (?:of )?(?:the )?(?:system )?hub)$/.test(k)) { const u = p.umzug; if (!u || u.fertig) return { text: 'No move of a System Hub is planned.' }; if (u.leihe) Object.assign(u, { fertig: true, traeger: null }); else p.umzug = null; sp.sichern(); return { text: 'The System Hub stays where it is. Folding or a flight that has started still finishes.' }; }
  if ((m = text.match(/^(?:move|bring|send|fly|settle|install|relocate)\s+(?:(?:the|my)\s+)?(?:system\s+)?hub\s+(?:[0-9A-F]{8}\s+)?(?:to|at|in)\s+(?:the\s+)?(.+?)(?:,?\s+and\s+(?:then\s+)?(?:activate|switch|turn)\b.*)?$/i))) {
    const ziel = await punkt(sp, s, m[1]); if (!ziel) return { text: 'I don’t know an L4 or L5 point at “' + m[1] + '”. Name a scanned system, a planet or the point itself, for example “move hub to ' + M.starOf(s.hier) + '-1-L5”.' };
    const hubs = [...geraete, ...s.fern].filter(d => d.device_type === 'system_hub'), kommt = p.drucke.includes('system_hub') || s.laeuft.some(x => x.typ === 'system_hub'), h = codes[0] ? geraet(codes[0]) : hubs.find(d => !laeuft(d)) || (kommt ? null : hubs[0]);
    if (h ? h.device_type !== 'system_hub' : !kommt) return { text: h ? name(h) + ' is not a System Hub.' : 'You have no System Hub yet. Type “print system hub” first.' };
    if (h && h.location === ziel && laeuft(h)) return { text: name(h) + ' is already active there.' };
    const weit = M.starOf(h ? h.location : s.hier) !== M.starOf(ziel), w = warte(s, M.starOf(ziel)), was = h ? name(h) : 'the System Hub';
    if (!ok) return { text: 'Bring ' + was + ' to ' + ziel + ' and activate it there?' + (h && laeuft(h) ? ' It stops protecting ' + M.starOf(h.location) + ' right away.' : '') + (weit ? ' It has to be folded for the flight and unfolded there, ' + dauer(.3 * (s.dauer.system_hub || 57600)) + ' each.' : '') + (w.length ? ' ' + w.map(name).join(' and ') + ' gets switched off for it, a ward and a hub don’t work in the same system.' : ''), frage: 'Move the hub' };
    if (ohneAuftrag(p) && !p.grund) Object.assign(p, { an: true, ort: p.ort || s.ort }); p.umzug = { ...((p.umzug || {}).leihe ? { leihe: p.umzug.leihe } : {}), ziel, hub: h ? h.device_code : null, seit: sp.jetzt() }; sp.sichern();
    return { text: 'The move to ' + ziel + ' is planned. The System Hub ' + naechster(p, s, sp.jetzt()).text.replace(/^next: /, 'starts now: ') + '. Type “cancel hub move” to call it off.' + an };
  }
  if (/^(stay|cancel (the )?(departure|flight|travel|trip))$/.test(k)) { const z = p.abflug || p.kundschaft || p.stuetzpunkt; p.abflug = p.kundschaft = p.stuetzpunkt = null; sp.sichern(); return { text: z ? E.rep.travel ? 'Nothing more is planned after this flight.' : 'Your vessel stays here.' : 'No departure is planned.' }; }
  if (/^(?:stop|cancel|end) (?:the )?scout\w*(?: tour)?$/.test(k)) { const z = p.kundschaft; p.kundschaft = null; sp.sichern(); return { text: z ? 'The scouting tour is cancelled.' + (E.rep.travel ? ' Your vessel still finishes its flight to ' + E.rep.travel.destination + '.' : '') + ' Type “travel to ' + z.heim + '” to bring it back.' : 'No scouting tour is planned.' }; }
  if (/^(?:compare )?(?:the )?(?:scanned |explored |known )?systems$|^scout\w* (?:report|results?)$/.test(k)) { const l = systeme(sp, p.ort || s.ort); return { text: l.map(x => x.name + (x.ly ? ', ' + x.ly + ' light years from ' + M.starOf(p.ort || s.ort) : '') + ': ' + x.text).join('\n') || 'No system is scanned yet.' }; }
  if ((m = k.match(/^(?:start )?(?:the |a )?scout(?:ing)?(?: tour)?(?:(?: to)? (.+))?$/))) { // unerforschte Sterne der Reihe nach anfliegen und scannen
    if (wer !== E) return { text: 'The plan flies a scouting tour only with the vessel of ' + E.rep.name + '.' };
    if (!E.druckt) return { text: E.rep.name + ' lives in a device that can’t fly between stars.' };
    const r = await sp.get('/replicants/' + E.code + '/stars?per_page=50'), kennt = x => x.explored || ((sp.d.antworten['/locations/' + x.designation] || {}).data || {}).system_scanned, alle = r.stars || [], pos = n => (alle.find(x => x.designation === n) || {}).position;
    const worte = (m[1] || '').toUpperCase().split(/[\s,]+/).filter(x => x && !/^(ALL|AND|THE|THEN|TO|UNEXPLORED|SYSTEMS?|STARS?|NEARBY|NEAREST|NEXT|CLOSEST|OTHER)$/.test(x)), zahl = worte.length === 1 && /^\d+$/.test(worte[0]) ? Number(worte[0]) : 0, fremd = zahl ? null : worte.find(x => !pos(x)); if (fremd) return { text: 'I don’t know a star called ' + fremd + '. Nearby: ' + alle.filter(x => !kennt(x)).map(x => x.designation).join(', ') + '.' };
    const w = alle.filter(x => worte.length && !zahl ? worte.includes(x.designation) : !kennt(x)).sort((a, b) => a.distance_from_replicant - b.distance_from_replicant), ziele = w.slice(0, Math.min(zahl || HOECHSTENS, HOECHSTENS)); if (!ziele.length) return { text: 'All stars in the list are explored already. Type “systems” to compare them.' };
    const heim = p.ort || s.ort || (E.rep.travel || {}).destination, start = r.replicant_position, weg = route(start, ziele.map(x => ({ name: x.designation, pos: x.position })), pos(M.starOf(heim)) || start);
    const was = 'Your vessel visits ' + weg.namen.length + (weg.namen.length === 1 ? ' system: ' : ' systems: ') + weg.namen.join(', ') + '. Then it returns to ' + heim + '. That is ' + Math.round(weg.ly) + ' light years, about ' + Math.ceil(weg.ly * MIN_JE_LY) + ' min of flight.' + (w.length > ziele.length && !zahl ? ' The other ' + (w.length - ziele.length) + ' are for a later tour.' : '');
    if (!ok) return { text: was + ' Your other devices keep working meanwhile, but the plan can’t give them new orders until your vessel is back in a system with an FTL Relay.', frage: 'Start the tour' };
    if (ohneAuftrag(p) && !p.grund) Object.assign(p, { an: true, ort: p.ort || s.ort }); p.kundschaft = { offen: weg.namen, gesehen: [], heim, seit: sp.jetzt() }; sp.sichern(); return { text: was + ' Scouting tour: ' + lauf(p, s) + '. Type “cancel scouting” to stop it.' + (p.an ? '' : an) };
  }
  if (/^(?:stop|cancel|end) (?:the )?foothold\b/.test(k)) { const f = p.stuetzpunkt; p.stuetzpunkt = null; sp.sichern(); return { text: f ? 'The foothold at ' + f.stern + ' is called off. What is on board stays there, and prints already on the list stay on it.' : 'No foothold is being set up.' }; }
  if (/^(?:show |list )?(?:my |the |all )?footholds$/.test(k)) return { text: bestand(p, s, sp.jetzt()).map(x => x.stern + (x.geplant ? ', being set up: ' + x.geplant : x.basis ? ', your base' : '') + (x.netz.length ? '. ' + x.netz.join(', ') : '') + '. ' + minertext(x.miner) + (x.geraete.length || x.mehr.length ? '. ' + [...x.geraete, ...x.mehr].join(', ') : '') + (x.zugang ? '. To come: ' + x.zugang : '')).join('\n') || 'You have no foothold yet.' };
  if ((m = text.match(/^(?:(?:set ?up|establish|build|start|create|make|plan|open)\s+)?(?:(?:an?|the|my|another)\s+)?(?:(?:new|next|first)\s+)?foothold(?:\s+(?:at|in|on|to))?(?:\s+([A-Z][A-Z0-9_]*))?(?:\s+with\s+(.+))?$/i))) { // Relay und Drohnen in ein anderes System bringen
    if (wer !== E) return { text: 'The plan sets up a foothold only with the vessel of ' + E.rep.name + '.' };
    if (!E.druckt) return { text: E.rep.name + ' lives in a device that can’t fly between stars.' };
    if (!m[1] || /^with$/i.test(m[1])) return { text: 'Name a scanned system, for example “foothold ALUBIANA”. Type “systems” to compare them.' };
    if (p.kundschaft) return { text: 'Your vessel is on a scouting tour. Type “cancel scouting” first, or wait until it is done.' };
    const stern = m[1].toUpperCase(), basis = p.ort || s.ort; if (stern === M.starOf(basis)) return { text: stern + ' is your base already.' };
    const system = await sp.get('/locations/' + stern).catch(() => null), ziel = await punkt(sp, s, stern); if (!ziel) return { text: 'I don’t know the planets of ' + stern + ' yet. Type “scout ' + stern + '” first.' };
    const satz = { ...SATZ }; if (m[2]) { const n = t => Number((m[2].match(new RegExp('(\\d+)\\s+' + t + '\\s+drones?', 'i')) || [])[1]); if (n('survey') >= 0) satz.survey_drone = n('survey'); if (n('mining') >= 0) satz.mining_drone = n('mining'); }
    satz.survey_drone = Math.max(1, satz.survey_drone); const netz = [...geraete, ...s.fern].filter(d => /^(ftl_relay|system_hub)$/.test(d.device_type) && d.location && laeuft(d)); if (netz.some(d => M.starOf(d.location) === stern)) satz.ftl_relay = 0;
    const schiff = geraete.find(d => d.device_code === E.rep.hosted_device_code) || {}, bord = t => geraete.filter(d => d.device_type === t && d.stowed_in_device_code === schiff.device_code).length, noch = () => Object.keys(satz).reduce((a, t) => a + Math.max(0, satz[t] - bord(t)), 0), platz = schiff.stow_capacity ? schiff.stow_capacity - (schiff.stow_used || 0) : Infinity;
    while (noch() > platz && satz.mining_drone > bord('mining_drone')) satz.mining_drone--; if (noch() > platz) return { text: 'Your vessel has room for ' + platz + ' more devices, and that is too little for a foothold.' };
    const druck = [], holen = [], orte = new Set(); for (const t of Object.keys(satz)) { const kommt = p.drucke.filter(x => x === t).length + s.laeuft.filter(x => x.typ === t).length, da = bord(t) + kommt, w = aussuchen(p, { ...s, geraete: geraete.filter(d => M.starOf(d.location) !== stern) }, t, satz[t] - da); for (const d of w) { orte.add(d.location); holen.push(d.device_code); } for (let i = da + w.length; i < satz[t]; i++) druck.push(t); }
    const lage = async n => ((await sp.get('/locations/' + n).catch(() => null) || {}).star || {}).position, a = await lage(stern), weit = a && satz.ftl_relay ? Math.min(...(await Promise.all([...new Set(netz.map(d => M.starOf(d.location)))].map(lage))).filter(Boolean).map(b => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z))) : 0;
    const guertel = (M.stations(system).find(x => x.belt) || {}).code || null, zahl = {}; for (const t of druck) zahl[t] = (zahl[t] || 0) + 1; const cond = druck.reduce((n, t) => n + ((s.kosten[t] || {}).conductive || 0), 0);
    const was = 'Your vessel takes ' + Object.entries(satz).filter(([, n]) => n).map(([t, n]) => stueck(t, n)).join(', ') + ' to ' + stern + (satz.ftl_relay ? ', switches the relay on at ' + ziel : '') + ' and sets the drones down ' + (guertel ? 'at ' + guertel : 'there, although the system has no belt') + '. Then it returns to ' + basis + '.' + (druck.length ? ' First it prints ' + Object.entries(zahl).map(([t, n]) => stueck(t, n)).join(' and ') + ' (' + cond + ' Conductive).' : '') + (orte.size ? ' The rest are free ones from ' + [...orte].join(' and ') + '.' : '') + (weit > REICHWEITE ? ' Careful: your nearest FTL Relay is ' + (Number.isFinite(weit) ? Math.round(weit * 10) / 10 + ' light years away' : 'unknown') + ', and relays link up to ' + REICHWEITE + '. Without a link the plan can’t reach the drones there.' : '');
    if (!ok) return { text: was, frage: 'Set it up' };
    if (ohneAuftrag(p) && !p.grund) Object.assign(p, { an: true, ort: p.ort || s.ort }); if (druck.length) p.drucke.splice(vorn(p, s.drucker, 0, sp.jetzt()), 0, ...druck);
    p.stuetzpunkt = { stern, punkt: ziel, guertel, heim: basis, satz, holen, besucht: [], nein: {}, seit: sp.jetzt() }; sp.sichern(); const jetztDran = (await planer.bild()).stuetzpunkt;
    return { text: was + ' ' + (jetztDran ? 'Now: ' + jetztDran.text.replace(/^next: /, '') + '. ' : '') + 'Type “cancel foothold” to call it off.' + (p.an ? '' : an) };
  }
  if (/^auto\b/.test(k) && codes.length) { for (const c of codes) delete p.fest[c]; sp.sichern(); return { text: codes.join(', ') + ' follows the plan again.' }; }
  if (res && (/^(mine|mining|start mining|put|move|switch|set)\b/.test(k) || codes.length)) {
    const alle = /\ball\b/.test(k) ? s.drohnen.map(d => geraet(d.code)) : codes.map(geraet), w = alle.filter(d => d.device_type === 'mining_drone' && d.location && !d.travel && !d.stowed_in_device_code && d.device_code !== (p.laeuft || {}).code);
    if (!w.length) return { text: 'Which Mining Drone? For example “mine ' + res + ' with ' + ((s.drohnen[0] || {}).code || 'CODE') + '”.' };
    for (const d of w) { const platz = d.location !== s.hier ? await sp.get('/locations/' + d.location).catch(() => null) : null; await planer.abbauen(d.device_code, !!d.mining, res, stelle(platz, res, p.gesamt).target); p.fest[d.device_code] = res; delete p.raeumt[d.device_code]; }
    sp.sichern(); return { text: w.map(d => d.device_code).join(', ') + (w.length > 1 ? ' now mine ' : ' now mines ') + M.RES_NAME[res] + '. ' + (w.length > 1 ? 'They stay' : 'It stays') + ' on it until you type “auto ' + w[0].device_code + '”.' };
  }
  if (/^(stop|end|cancel) (the )?salvag/.test(k)) { if (!p.bergung) return { text: 'No salvage is running.' }; p.bergung.zurueck = true; sp.sichern(); return { text: 'The drones stop salvaging and return to ' + p.bergung.heim + '.' + an }; }
  if (/^salvage\b/.test(k)) {
    const offen = Object.values(p.funde).filter(f => !f.leer), wort = text.replace(/^salvage\s*/i, '').replace(/\bwith\b.*$/i, '').replace(/^(at|on|from)\s+/i, '').trim(), ziel = wort && !/^sites?$/i.test(wort) ? findeOrt(wort, s.system) : (offen[0] || {}).ort, f = offen.filter(x => x.ort === ziel);
    if (p.bergung) return { text: 'Salvage at ' + p.bergung.ort + ' is still running. Type “stop salvage” to end it first.' };
    if (!f.length) return { text: offen.length ? 'No open salvage site is known there. Known: ' + [...new Set(offen.map(x => x.ort))].join(', ') + '.' : 'No salvage site is known yet. Scan planets and moons with a Survey Drone.' };
    const zahl = Number((k.match(/with (\d) /) || [])[1]) || 3, kann = s.drohnen.filter(d => !d.fest && !p.reparaturen.includes(d.code)).sort((a, b) => !!a.r - !!b.r || geraet(b.code).operational_capacity - geraet(a.code).operational_capacity), w = codes.length ? codes.filter(c => geraet(c).device_type === 'mining_drone') : kann.slice(0, zahl).map(d => d.code);
    if (!w.length) return { text: 'No Mining Drone is free for that right now.' };
    if (ohneAuftrag(p)) Object.assign(p, { an: true, grund: '', ort: basis(p, s.ort) });
    p.bergung = { ort: ziel, codes: w, heim: s.hier, seit: sp.jetzt(), zurueck: false }; for (const c of w) delete p.fest[c]; sp.sichern();
    return { text: w.join(', ') + (w.length > 1 ? ' go' : ' goes') + ' to ' + ziel + ', mine ' + mengen(summe(f)) + ' and come back to ' + s.hier + '. The materials stay at ' + ziel + ' until you fetch them.' + an };
  }
  if (/^search\b/.test(k)) {
    const w = (codes.length ? codes.map(geraet) : geraete.filter(x => s.guertel && x.location === s.hier)).filter(d => d.device_type === 'survey_drone' && /-BELT-\d+$/.test(d.location || '') && !d.travel && !d.stowed_in_device_code && !/^search|^scan/.test(d.status)), d = w.find(x => !x.tracking_site) || w[0];
    if (!d) return { text: 'No free Survey Drone is at an asteroid belt right now.' };
    if (d.tracking_site && !ok) return { text: name(d) + ' keeps ' + d.tracking_site + ' open. For a new search it has to give that site up.' + (fern => fern ? ' ' + name(fern) + ' is free at ' + fern.location + ', type “travel ' + fern.device_code + ' to belt” and then “search”.' : '')(geraete.find(x => x.device_type === 'survey_drone' && x.status === 'idle' && !x.tracking_site && !x.travel && !x.stowed_in_device_code && x.location !== s.hier)), frage: 'Search anyway' };
    planer.bewegt[d.device_code] = sp.jetzt(); if (d.tracking_site) await tun(d.device_code, { command: 'deactivate' }); // mit einem offenen Vorkommen lehnt der Server jede Suche ab
    const r = await tun(d.device_code, { command: 'search' }); return { text: name(d) + ' is searching ' + (d.location === s.hier ? 'the belt' : d.location) + (r && r.completes_at ? ' until ' + uhr(Date.parse(r.completes_at)) : '') + '.' };
  }
  if (/^scan\b/.test(k)) {
    if (codes.length) { const d = geraet(codes[0]); if (d.tracking_site && !ok) return { text: name(d) + ' keeps ' + d.tracking_site + ' open. A scan could interrupt that.', frage: 'Scan anyway' }; await tun(d.device_code, { command: 'scan' }); return { text: name(d) + ' is scanning ' + d.location + '.' }; }
    await sp.tun('POST', '/replicants/' + wer.code + '/scan', {}); return { text: 'System scanned.' };
  }
  if (/^activate\b/.test(k) && codes.length) { await tun(codes[0], { command: 'activate' }); return { text: name(geraet(codes[0])) + ' activated.' }; }
  if ((m = text.match(/^(?:travel|fly|go|send|move)\b(.*?)\bto\s+(.+)$/i))) {
    const ziel = findeOrt(m[2], codes.length ? s.system : wer.system || s.system); if (!ziel) return { text: 'I don’t know the place “' + m[2] + '”. Try “belt”, “planet 2” or a full name.' };
    if (codes.length) {
      const d = geraet(codes[0]), fest = d.tracking_site ? 'It keeps ' + d.tracking_site + ' open, and that site would be lost.' : d.device_type === 'system_ward' ? 'It protects this system from other players.' : hubAktiv(d) ? 'It stops protecting this system until it is active again at an L4 or L5 point.' : null;
      if (d.device_code !== E.rep.hosted_device_code) { if (fest && !ok) return { text: 'Move ' + name(d) + '? ' + fest, frage: 'Move anyway' }; const r = await tun(d.device_code, { command: 'travel', destination: ziel }); planer.selbst(d.device_code); return { text: name(d) + ' is on its way to ' + ziel + (r && r.arrives_at ? ', arriving ' + uhr(Date.parse(r.arrives_at)) : '') + '.' }; }
    }
    if (!codes.length && wer !== E) { // ein weiterer Replikant fliegt mit dem Gerät, in dem er wohnt
      const w = wer.wirt, n = wer.rep.name, schiff = !w || w.device_type === 'heaven_vessel', weg = '/replicants/' + wer.code + '/travel';
      if (wer.rep.printing) return { text: n + ' can’t leave while its vessel prints. The ' + M.typeName(wer.rep.printing.device_type) + ' is done at ' + uhr(Date.parse(wer.rep.printing.completes_at)) + '.' };
      if (!ok) { const r = schiff ? await sp.tun('POST', weg, { destination: ziel, dry_run: true }) : null; return { text: r ? n + ' needs ' + dauer(r.total_time_seconds) + ' to ' + ziel + '.' : 'Send ' + n + ' to ' + ziel + ' together with ' + name(w) + '?' + (hubAktiv(w) ? ' It stops protecting this system until it is active again at an L4 or L5 point.' : ''), frage: 'Depart' }; }
      if (schiff) await sp.tun('POST', weg, { destination: ziel }); else await tun(w.device_code, { command: 'travel', destination: ziel });
      return { text: n + ' is on its way to ' + ziel + '.' };
    }
    const pfad = '/replicants/' + E.code + '/travel', dr = E.rep.printing, fabrik = s.drucker.some(d => d.fabrik) && M.starOf(ziel) === M.starOf(s.hier); // in einem anderen System steht auch der Plan still
    const tour = () => { const z = p.kundschaft, f = p.stuetzpunkt; p.kundschaft = p.stuetzpunkt = null; return (z ? ' The scouting tour is cancelled.' : '') + (f ? ' The foothold at ' + f.stern + ' is called off.' : ''); };
    if (dr) { // der Server lässt während eines Drucks nicht fliegen
      const mehr = p.vorort && p.vorort.ort === s.ort ? p.vorort.liste.length : 0;
      const ende = uhr(Date.parse(dr.completes_at)), was = M.typeName(dr.device_type);
      if (!ok) return { text: 'Your vessel can’t leave while it prints. The ' + was + ' is done at ' + ende + '.' + (p.drucke.length ? fabrik ? ' The Autofactory continues the print list.' : ' The print list then waits until you are back.' : ''), frage: 'Depart after the print' };
      if (ohneAuftrag(p) && !p.grund) Object.assign(p, { an: true, ort: p.ort || s.ort }); p.abflug = ziel; sp.sichern(); return { text: 'Your vessel departs to ' + ziel + (mehr ? ' when all prints on it are done, about ' + uhr(planer.vorOrtBild(s, sp.jetzt()).pop().bis || Date.parse(dr.completes_at)) : ' when the ' + was + ' is done, at ' + ende) + '. Type “stay” to cancel.' + tour() + (p.an ? '' : ' The plan is paused, type “resume” to continue it.') };
    }
    if (!ok) { const r = await sp.tun('POST', pfad, { destination: ziel, dry_run: true }); return { text: 'Your vessel needs ' + dauer(r.total_time_seconds) + ' to ' + ziel + '.' + (M.starOf(ziel) !== M.starOf(s.ort) ? ' You leave this system, and deployed drones stay behind.' : '') + (p.drucke.length ? fabrik ? ' The Autofactory continues the print list.' : ' The print list waits until you are back.' : ''), frage: 'Depart' }; }
    await sp.tun('POST', pfad, { destination: ziel }); return { text: 'Your vessel is on its way to ' + ziel + '.' + tour() };
  }
  if ((m = k.match(/^goals?\s+(.+)$/))) { // mehrere Ziele: durch Komma oder „then“ getrennt, der Reihe nach
    const w = m[1].split(/\s*(?:,|;|\bthen\b)\s*(?:then\s+|and\s+)?/).filter(Boolean), t = w.map(x => findeTyp(x, L.plaene)); if (!t.length || t.includes(null) || t.includes(undefined)) return { text: 'I don’t know that device' + (w.length > 1 ? ': ' + w.filter((_, i) => !t[i]).join(', ') : '') + '.' };
    planer.setzeZiele(t); return { text: 'Goal set to ' + t.map(M.typeName).join(', then ') + '.' };
  }
  if ((m = text.match(/^dismiss\s+(\S+)$/i))) { if (!p.weg.includes(m[1])) p.weg.push(m[1]); sp.sichern(); return { text: 'Recommendation dismissed.', still: true }; }

  // Fragen
  if ((m = k.match(/^(?:show |list )?(?:the )?(?:last (\d+) )?(?:decisions?|decision log)\b/)) || (/^why\b/.test(k) && codes.length)) {
    if (!sp.protokoll) return { text: 'Decisions are not being recorded.' };
    const l = await sp.protokoll.letzte({ geraet: codes[0] || null, anzahl: Number((m && m[1]) || (k.match(/\b(\d{1,3})\b/) || [])[1]) || 10 });
    return { text: l.map(z => uhr(Date.parse(z.at)) + ' ' + (z.automation || z.source) + ': ' + (z.kind === 'action' ? [z.device, z.command, z.target].filter(Boolean).join(' ') : z.command) + (z.reason && !/^Ordered: /.test(z.reason) ? ', because: ' + z.reason : '') + (!z.ok ? ' (' + z.result + ')' : /^Waits for your confirmation/.test(z.result || '') ? ' (only asked, not confirmed)' : '')).join('\n') || 'No decision is recorded for that yet.' };
  }
  if (/recommend|suggest|what (should|next|now)|advice/.test(k)) { const e = (await planer.bild()).empfehlungen; return { text: e.length ? e.map(x => x.text + ' (since ' + uhr(x.t) + (x.am ? ', possible from ' + uhr(x.am) : '') + ')').join('\n') : 'No recommendations right now.' }; }
  if (/\b(plan|schedule|queue|jobs|when)\b/.test(k)) {
    const b = await planer.bild(), z = [...wohin(b, uhr), ...b.drucke.map(d => M.typeName(d.typ) + (d.von ? ' about ' + uhr(d.von) + ' to ' + uhr(d.bis) : d.vorort ? ', ' + d.grund.replace(/^W/, 'w') : /way/.test(d.grund) ? ', waits for materials on the way' : /hours/.test(d.grund) ? ', more than 5 hours ahead' : ', not enough resources in the known sites') + (d.wo ? ', ' + d.wo : '')), ...b.transporte.map(a => (a.fern ? 'Automatic supply' : a.pflege ? 'Hub upkeep' : 'Transport') + ' from ' + a.von + ' to ' + a.nach + ': ' + (a.offen ? a.offen + ' still to load' : 'last load on the way') + (a.geliefert ? ', delivered ' + a.geliefert : ''))];
    const zl = b.ziele || []; if (zl.length > 1) for (const [i, g] of zl.entries()) z.push((i ? 'Then: ' : 'Goal: ') + M.typeName(g.typ) + (g.druckt ? ', being printed until ' + uhr(g.druckt) : g.fehlt ? ', still missing' + (i ? ' in total ' : ' ') + g.fehlt : ', all materials are here'));
    if (p.klon) z.push('Copy of ' + E.rep.name + ' into the ' + (p.klon.ziel ? 'device ' + p.klon.ziel : 'System Hub') + ', ' + worauf(p, s));
    if (b.umzug) z.push('Move of the System Hub to ' + b.umzug.ziel + ': ' + b.umzug.text);
    if (p.abflug) z.push('Departure to ' + p.abflug + ' once the printer is done');
    if (b.helfen) z.push('“' + b.helfen.titel + '” at ' + b.helfen.ort + ': handed over as soon as your vessel and the materials are there');
    if (b.kundschaft) z.push('Scouting tour: ' + b.kundschaft);
    if (b.stuetzpunkt) z.push('Foothold at ' + b.stuetzpunkt.stern + ': ' + b.stuetzpunkt.text);
    if (p.laeuft) z.push('Repairing ' + p.laeuft.code); if (p.reparaturen.length) z.push('Repairs planned: ' + p.reparaturen.join(', ')); if (!p.an && !ohneAuftrag(p)) z.push('Paused: ' + p.grund);
    return { text: z.join('\n') };
  }
  if (/\b(stock|inventory|resources|how much|materials)\b/.test(k)) { const z = Object.entries(L.inv).filter(([, i]) => M.RES.some(r => i[r])).map(([o, i]) => o + ': ' + M.RES.filter(r => i[r]).map(r => M.RES_NAME[r] + ' ' + Math.floor(i[r])).join(', ')); return { text: z.join('\n') || 'Nothing in stock.' }; }
  if (/\b(devices|fleet|drones)\b/.test(k)) return { text: (await planer.bild()).geraete.map(d => M.typeName(d.typ) + ' ' + d.code + ': ' + d.jetzt.text + (d.jetzt.bis ? ' until ' + (d.jetzt.etwa ? 'about ' : '') + uhr(d.jetzt.bis) : '') + (d.kap < 100 ? ', ' + Math.round(d.kap) + '%' : '')).join('\n') };
  if (/\b(status|state|where|how is it|report)\b/.test(k)) {
    if (wer !== E) return { text: wohnt(wer) + (wer.rep.printing ? '\nPrinting ' + M.typeName(wer.rep.printing.device_type) + ' until ' + uhr(Date.parse(wer.rep.printing.completes_at)) : '') };
    const b = await planer.bild(), r = E.rep, stock = M.RES.filter(x => s.stock[x]).map(x => M.RES_NAME[x] + ' ' + Math.floor(s.stock[x])).join(', ');
    return { text: [r.travel ? 'Travelling to ' + r.travel.destination + ', arriving ' + uhr(Date.parse(r.travel.arrives_at)) : 'At ' + s.ort, ...wohin(b, uhr), s.drohnen.filter(d => d.r).length + ' Mining Drones at work', 'Stock: ' + (stock || 'none'), b.drucke.length ? 'Next print: ' + M.typeName(b.drucke[0].typ) + (b.drucke[0].von ? ' about ' + uhr(b.drucke[0].von) : '') : 'Print list empty', ...s.alle.filter(e => e !== E).map(wohnt)].join('\n') };
  }
  return { text: 'I don’t understand that yet. Here is what works:\n' + HILFE, unbekannt: true };
}
