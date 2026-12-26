// Transporte zwischen Orten und Hilfsgesuche fremder Arten. Handelt über den Planer, nur mit Geräten, die Fracht tragen.
import * as M from './dashboard/model.js';
import { belegt } from './delivery.js';

export const mengen = m => M.RES.filter(r => m[r] > 0).map(r => Math.floor(m[r]) + ' ' + M.RES_NAME[r]).join(', ');
export const menge = m => M.RES.reduce((a, r) => a + Math.max(0, Math.floor((m || {})[r] || 0)), 0);
export const istTransporter = d => (d.features || []).includes('transport') && !d.stowed_in_device_code;
// Was sich bewegt, wenn ein Transporter reist: er selbst oder die Surge Plate, an der er hängt. Trägt der Träger noch anderes, bleibt er in Ruhe (null).
export const zug = (d, geraete) => { if (!d.attached_to_device_code) return d; const t = geraete.find(x => x.device_code === d.attached_to_device_code); return t && (t.attached_devices || []).length < 2 ? t : null; };
export const sternweit = (d, geraete) => ((zug(d, geraete) || {}).features || []).includes('surge');
// Zwischen Sternen fliegt nur, was einen Surge-Antrieb hat oder an einem hängt
export const kannHin = (d, geraete, ...orte) => { const z = zug(d, geraete); return !!z && (sternweit(d, geraete) || orte.every(o => M.starOf(o) === M.starOf(z.travel ? z.travel.final_destination || z.travel.destination : z.location))); };
const plus = (a, b) => { for (const r in b) a[r] = (a[r] || 0) + b[r]; return a; };

// Füllt den Laderaum, das Dringendste zuerst
export function ladung(offen, vorrat, platz, vorrang = {}) {
  const l = {}; for (const r of [...M.RES].sort((a, b) => Math.max(0, vorrang[b] || 0) - Math.max(0, vorrang[a] || 0))) { const n = Math.min(platz, Math.floor(offen[r] || 0), Math.floor(vorrat[r] || 0)); if (n > 0) { l[r] = n; platz -= n; } }
  return l;
}
// Was laut Aufträgen noch an diesem Ort ankommt, und was andere Aufträge dort schon abholen wollen
export function kommt(p, ort) { const m = {}; for (const a of p.transporte) if (a.nach === ort) { plus(m, a.offen); for (const f of Object.values(p.fracht)) if (f.job === a.id && f.l) plus(m, f.l); } return m; }
export function frei(p, inv, ort) { const m = {}; for (const r of M.RES) m[r] = Math.max(0, Math.floor((inv[ort] || {})[r] || 0) - p.transporte.filter(a => a.von === ort).reduce((s, a) => s + (a.offen[r] || 0), 0)); return m; }

// Eine Ladung für die Basis: erst, was dem nächsten Druck fehlt, dann dem übernächsten und so weiter bis zu den Zielen. Leer, wenn sich der Flug noch nicht lohnt.
export function nachschub(planer, s, von, platz, lager = s.L.inv[von], eigen = null) {
  const p = planer.p, q = { transporte: p.transporte.filter(a => a !== eigen), fracht: p.fracht }, da = frei(q, { [von]: lager }, von), k = kommt(q, s.hier), stufen = planer.stufen(s), l = {}; let fehlt = {};
  let gleich = false; // reicht die Ladung, damit der nächste Druck anfangen kann?
  for (const [i, b] of stufen.entries()) {
    fehlt = Object.fromEntries(M.RES.map(r => [r, Math.max(0, Math.ceil(b[r]) - (k[r] || 0))]));
    const rest = m => Object.fromEntries(M.RES.map(r => [r, (m[r] || 0) - (l[r] || 0)])); plus(l, ladung(rest(fehlt), rest(da), platz - menge(l), fehlt));
    if (!i) gleich = menge(fehlt) > 0 && M.RES.every(r => (l[r] || 0) >= fehlt[r]);
  }
  return gleich || menge(l) >= Math.max(1, Math.min(platz, menge(fehlt)) / 2) ? l : {}; // halb voll, die Hälfte von allem, was noch fehlt, oder genug für den nächsten Druck
}

// Ein Schritt für jeden Transporter: abliefern, Auftrag wählen, hinfliegen oder laden und losfliegen
export async function transportieren(planer, s, jetzt, vorrang) {
  const p = planer.p, alle = s.geraete.filter(d => istTransporter(d) && zug(d, s.geraete)), lager = {}, geladen = new Set(), tun = async (c, x, a) => { planer.bewegt[c] = jetzt; await planer.sp.tun('POST', '/devices/' + c, x, 'Transport from ' + a.von + ' to ' + a.nach); };
  const fliegen = async (d, ziel, a) => { planer.bewegt[d.device_code] = jetzt; await tun(zug(d, s.geraete).device_code, { command: 'travel', destination: ziel }, a); };
  for (const c of Object.keys(p.fracht)) { const f = p.fracht[c]; if ([...s.geraete, ...s.fern].some(d => d.device_code === c)) delete f.weg; else if (!s.da) delete f.weg; else if (jetzt - (f.weg ??= jetzt) > 600000) delete p.fracht[c]; } // kurz nicht gemeldet ist nicht verloren
  for (const d of alle) {
    const c = d.device_code, z = zug(d, s.geraete); if (d.travel || z.travel || d.status !== 'idle' || z.status !== 'idle' || p.fest[c] || jetzt - (planer.bewegt[c] || 0) < 8000) continue;
    const f = p.fracht[c]; let a = f && p.transporte.find(x => x.id === f.job);
    if (d.cargo_used > 0) {
      if (!a || !kannHin(d, s.geraete, a.nach)) continue; // von Hand beladen oder abgekoppelt: nicht anfassen
      if (d.location !== a.nach) { await fliegen(d, a.nach, a); continue; }
      await tun(c, { command: 'deposit_resources' }, a); plus(a.geliefert, f.l || {}); delete p.fracht[c]; a = null;
    }
    if (belegt(p, s.geraete, z.device_code) && d.location === p.lieferung.heim) { delete p.fracht[c]; continue; } // gleich hängt eine Drohne daran
    if ((p.umzug || {}).traeger === z.device_code && !(a && menge(a.offen))) { delete p.fracht[c]; continue; } // der Träger wird für den System Hub gebraucht
    const zugesagt = x => alle.filter(y => y.device_code !== c && (p.fracht[y.device_code] || {}).job === x.id && !(y.cargo_used > 0) && !geladen.has(y.device_code)).reduce((n, y) => n + y.cargo_capacity, 0);
    if (!a || !menge(a.offen) || !kannHin(d, s.geraete, a.von, a.nach)) a = p.transporte.find(x => menge(x.offen) > zugesagt(x) && (!x.codes || x.codes.includes(c)) && kannHin(d, s.geraete, x.von, x.nach));
    if (!a) { delete p.fracht[c]; continue; }
    p.fracht[c] = { job: a.id, l: null };
    if (d.location !== a.von) { await fliegen(d, a.von, a); continue; }
    const hier = lager[a.von] ||= { ...(s.L.inv[a.von] || {}) }; if (a.fern) a.offen = nachschub(planer, s, a.von, d.cargo_capacity, hier, a); // seit dem Abflug hat sich Bedarf und Vorrat geändert
    const l = ladung(a.offen, hier, d.cargo_capacity, a.nach === s.hier ? vorrang : {});
    if (!menge(l)) { planer.entscheidung('Transport from ' + a.von + ' to ' + a.nach + ' ends early', a.fern ? 'Not enough is there yet' : 'Nothing is left there of ' + mengen(a.offen)); a.offen = {}; delete p.fracht[c]; continue; }
    await tun(c, { command: 'collect_resources', resources: l }, a); geladen.add(c); p.fracht[c].l = l; for (const r in l) { hier[r] -= l[r]; a.offen[r] -= l[r]; } planer.sp.sichern();
    await fliegen(d, a.nach, a);
  }
  const fertig = p.transporte.filter(a => !menge(a.offen) && !Object.values(p.fracht).some(f => f.job === a.id));
  if (fertig.length) { p.transporte = p.transporte.filter(a => !fertig.includes(a)); for (const a of fertig) if (!a.fern || menge(a.geliefert)) planer.entscheidung('Transport finished: ' + (mengen(a.geliefert) || 'nothing') + ' brought from ' + a.von + ' to ' + a.nach, a.fern ? 'The print list or your goals needed it' : 'The order is complete'); }
}

// --- Eingaben ---
const FORM = /^(?:transport|bring|haul|carry|deliver)\s+(.+?)\s+from\s+(.+?)\s+to\s+(.+?)(?:\s+(?:with|using)\s+(.+))?$/i;
export function mengenAus(text) {
  const t = text.trim().toLowerCase(); if (/^(all|everything)( (of )?(the )?(materials?|resources?|stock))?$/.test(t)) return 'alles';
  const aus = {}; for (const x of t.split(/\s*,\s*(?:and\s+)?|\s+and\s+/)) { const m = x.match(/^(\d+|all)\s+(?:units? of\s+|the\s+)?([a-z]+)$/), r = m && M.RES.find(q => q.replace(/s$/, '') === m[2].replace(/s$/, '')); if (!r) return null; aus[r] = m[1] === 'all' ? Infinity : Number(m[1]); }
  return aus;
}
export function leseTransport(text) { const m = String(text).trim().replace(/[.!?]+$/, '').match(FORM), was = m && mengenAus(m[1]); return was && [m[2], m[3]].every(o => o.split(/\s+/).length < 4) ? { was, von: m[2], nach: m[3] } : null; }

// --- Hilfsgesuche ---
export function lerneGesuch(p, g) { const k = [g.criteria || {}].flat()[0] || {}, w = g.rewards || {}; if (g.designation && !p.hilfe[g.designation]) p.hilfe[g.designation] = { ort: g.location, titel: g.title, braucht: k.resources || {}, geraete: k.devices || [], lohn: [mengen(w.resources || {}), w.xp ? w.xp + ' XP' : ''].filter(Boolean).join(' and '), erledigt: false }; }
export function lerneHilfe(p, ereignisse) {
  for (const e of ereignisse.slice().reverse()) {
    const b = e.payload || {}, g = e.event === 'event.discovered' ? b : (b.report || {}).location_event;
    if (g) lerneGesuch(p, g);
    if (e.event === 'event.completed' && p.hilfe[b.designation]) p.hilfe[b.designation].erledigt = true;
  }
}
export const fehlt = (h, inv) => { const m = {}; for (const r in h.braucht) { const n = h.braucht[r] - Math.floor((inv[h.ort] || {})[r] || 0); if (n > 0) m[r] = n; } return m; };
// Zugesagte Übergabe: sobald Schiff und Material am Ort sind, genau einmal
export const uebergeben = async (planer, s, id, h) => { const p = planer.p; await planer.sp.tun('POST', '/locations/' + h.ort + '/events/' + id, {}, 'You agreed to complete “' + h.titel + '”'); h.erledigt = true; if (p.helfen === id) p.helfen = null; p.abgelegt = p.abgelegt.filter(o => o !== h.ort); planer.sp.sichern(); }; // der Lohn liegt am Ort und darf abgeholt werden
export async function helfen(planer, s) {
  const p = planer.p, id = p.helfen, h = p.hilfe[id]; if (!h || h.erledigt) { p.helfen = null; planer.sp.sichern(); return; }
  if (s.rep.travel || s.ort !== h.ort || menge(fehlt(h, s.L.inv))) return;
  await uebergeben(planer, s, id, h); planer.notiz('“' + h.titel + '” at ' + h.ort + ' is completed.' + (h.lohn ? ' You get ' + h.lohn : ''));
}
export function hilfeTipps(p, s) {
  const aus = [], inv = s.L.inv;
  for (const [id, h] of Object.entries(p.hilfe)) {
    if (h.erledigt || id === p.helfen || M.starOf(h.ort) !== M.starOf(s.hier)) continue;
    const wer = '“' + h.titel + '” at ' + h.ort, f = fehlt(h, inv), lohn = h.lohn ? ' You get ' + h.lohn + '.' : '';
    if (h.geraete.length) { aus.push([id, wer + ' also asks for devices, look at the message about it.' + lohn, null]); continue; }
    if (!menge(f)) { aus.push(s.ort === h.ort ? [id + '-ready', 'Complete ' + wer + ', everything is there.' + lohn, 'complete ' + h.ort] : [id + '-fly', 'Fly to ' + h.ort + ' to complete “' + h.titel + '”, the materials are there.' + lohn, 'travel to ' + h.ort]); continue; }
    if (p.transporte.some(a => a.nach === h.ort)) continue;
    const von = Object.keys(inv).find(o => { const m = frei(p, inv, o); return o !== h.ort && Object.keys(f).every(r => m[r] >= f[r]); }), hat = s.geraete.some(d => istTransporter(d) && kannHin(d, s.geraete, ...(von ? [von] : []), h.ort));
    aus.push([id, wer + ' asks for ' + mengen(f) + (von ? ', and ' + von + ' has it.' : '. No place of yours has all of it yet.') + lohn + (von && !hat ? ' You need a Transport Drone first.' : ''), von && hat ? 'transport ' + M.RES.filter(r => f[r]).map(r => f[r] + ' ' + r).join(' and ') + ' from ' + von + ' to ' + h.ort : null]);
  }
  return aus;
}
