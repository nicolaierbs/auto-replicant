// Drucker: das Schiff und jede Autofactory an der Basis. Teilt die Druckliste auf sie auf und merkt sich, was wo bestellt ist.
import * as M from './leitstand/model.js';
import { nochDrucken } from './stuetzpunkt.js';

const MIN = 60000, LANG = 3600; // Sekunden: längere Drucke hielten das Schiff zu lange fest, es kann dabei weder fliegen noch sonst etwas tun
const typen = l => (l || []).map(q => typeof q === 'string' ? q : q.device_type);
const zeit = d => d && (d.started_at || d.completes_at);

// Was jetzt nutzbar ist. Das Schiff zählt nur, wenn es an der Basis steht; eine zusammengefaltete Autofactory druckt nicht.
export function drucker(geraete, rep, hier, da) {
  const f = geraete.filter(d => d.device_type === 'autofactory' && d.location === hier && !d.travel && !d.stowed_in_device_code && !d.attached_to_device_code && d.in_control_range !== false && !/compact|unfurl|offline/.test(d.status || '')).map(d => ({ code: d.device_code, fabrik: true, druck: d.printing || null, schlange: typen(d.print_queue) }));
  return da ? [...f, schiff(rep)] : f;
}
export const schiff = rep => ({ code: rep.hosted_device_code, fabrik: false, druck: rep.printing || null, schlange: typen(rep.print_queue) });
// Alles, was gerade gedruckt wird, egal wo. Bezahlt ist es seit dem Start.
export const laufende = (geraete, ...reps) => [...reps.map(r => ({ code: r.hosted_device_code, d: r.printing })), ...geraete.filter(d => !reps.some(r => r.hosted_device_code === d.device_code)).map(d => ({ code: d.device_code, d: d.printing }))].filter(x => x.d)
  .map(x => ({ code: x.code, typ: x.d.device_type, von: x.d.started_at ? Date.parse(x.d.started_at) : null, bis: x.d.completes_at ? Date.parse(x.d.completes_at) : null }));

// Entsteht gerade eine Autofactory oder ist sie eben fertig geworden? Dann das Ende des Drucks, sonst null. Lange Drucke warten auf sie, auch falls sie erst mit Verzug in der Geräteliste steht.
export function fabrikBald(laeuft, ereignisse, jetzt) {
  const l = laeuft.find(x => x.typ === 'autofactory'); if (l) return l.bis || jetzt;
  const e = ereignisse.find(x => x.event === 'print.completed' && (x.payload || {}).device_type === 'autofactory' && jetzt - Date.parse(x.created_at) < 5 * MIN); return e ? Date.parse(e.created_at) : null;
}

// Wer einen Druck übernimmt: zuerst eine freie Autofactory. Das Schiff hilft nur bei kurzen Drucken, solange es eine Autofactory gibt.
export const waehle = (alle, frei, dauer) => frei.find(d => d.fabrik) || frei.find(d => dauer <= LANG || !alle.some(x => x.fabrik)) || null;

// Je Eintrag der Druckliste: bei welchem Drucker er schon liegt, sonst null
export function zuordnung(p, alle, jetzt) {
  const wer = p.drucke.map(() => null), nimm = (typ, code) => { const i = p.drucke.findIndex((t, j) => t === typ && !wer[j]); if (i >= 0) wer[i] = code; };
  for (const d of alle) { d.schlange.forEach(t => nimm(t, d.code)); const m = p.drucker[d.code]; if (!d.schlange.length && m && m.auftrag && jetzt - m.gesendet <= MIN) nimm(m.auftrag, d.code); }
  return wer;
}
const merker = (p, code) => p.drucker[code] ||= { marke: null, auftrag: null, gesendet: 0 };
export const schonDa = (p, alle) => { for (const d of alle) if (d.druck) merker(p, d.code).marke = zeit(d.druck); }; // was schon läuft, zählt nicht zur Liste
// Stelle für „next“: ganz vorn, außer jeder passende Drucker ist schon weiter verplant. Was in einer Autofactory nur auf Material wartet, lässt sich überholen. Was ein Drucker eben erst bekommen hat, ist schon bezahlt.
export function vorn(p, alle, dauer, jetzt) { const w = zuordnung(p, alle, jetzt); if (waehle(alle, alle.filter(d => !d.schlange.length || (d.fabrik && !d.druck)), dauer)) return 0; let i = 0; while (w[i]) i++; return i; }

// Ein Schritt: Begonnenes von der Liste nehmen, dann freie Drucker der Reihe nach versorgen
export async function drucken(planer, s, jetzt) {
  const p = planer.p, alle = s.drucker, mitNeuer = s.bald ? [...alle, { fabrik: true }] : alle, eigen = d => d.fabrik ? ' with Autofactory ' + d.code : '';
  for (const d of alle) {
    const m = merker(p, d.code), key = zeit(d.druck); if (!key || key === m.marke) continue;
    m.marke = key; const typ = d.druck.device_type, wer = zuordnung(p, alle, jetzt), offen = p.drucke.map((_, i) => i).filter(i => !wer[i] || wer[i] === d.code);
    const i = m.auftrag === typ ? offen.find(j => p.drucke[j] === typ) : p.drucke[offen[0]] === typ ? offen[0] : undefined; if (i === undefined) continue;
    p.drucke.splice(i, 1); m.gesendet = 0; m.auftrag = null; planer.notiz('Printing ' + M.typeName(typ) + eigen(d));
  }
  // Wartet in einer Autofactory etwas nur auf Material, macht es Platz für einen Druck, der weiter vorn steht, alles hat und sonst keinen freien Drucker findet
  for (const d of alle) {
    const liegt = zuordnung(p, alle, jetzt), i = liegt.indexOf(d.code); if (!d.fabrik || d.druck || d.schlange.length !== 1 || i < 1 || jetzt < (planer.sperre['Autofactory ' + d.code] || 0)) continue;
    const da = { ...s.stock }, andere = alle.filter(x => x !== d && !x.druck && !x.schlange.length), typ = p.drucke.slice(0, i).find((t, j) => { const k = s.kosten[t] || {}, reicht = !M.RES.some(r => (k[r] || 0) > (da[r] || 0)); for (const r of M.RES) da[r] = (da[r] || 0) - (k[r] || 0); return reicht && !liegt[j] && !waehle(alle, andere, s.dauer[t] || 0); }); if (!typ) continue;
    await planer.versuch('Autofactory ' + d.code, 2 * MIN, async () => { await planer.sp.tun('POST', '/devices/' + d.code, { command: 'dequeue_print', index: 0 }, M.typeName(typ) + ' is further up the print list and has all its materials'); Object.assign(merker(p, d.code), { auftrag: null, gesendet: 0 }); planer.notiz(M.typeName(p.drucke[i]) + ' makes room for ' + M.typeName(typ) + ' in Autofactory ' + d.code); }); return;
  }
  const wer = zuordnung(p, alle, jetzt), vorrat = { ...s.stock }, sperre = d => 'Autofactory ' + d.code;
  const nur = p.stuetzpunkt ? nochDrucken(p, s) : null; // vor dem Abflug zu einem Stützpunkt druckt das Schiff nur, was dorthin mitkommt
  const frei = alle.filter(d => !d.druck && !d.schlange.length && !wer.includes(d.code) && jetzt - merker(p, d.code).gesendet > MIN && (d.fabrik ? jetzt >= (planer.sperre[sperre(d)] || 0) : !p.abflug && !p.kundschaft && (!nur || nur.length)));
  // Die Reihenfolge ist der Vorrang: Was weiter vorn steht, behält sein Material. Auf Vorrat bestellt wird nur das erste, das warten muss.
  let wartet = false;
  for (const [i, typ] of [...p.drucke].entries()) {
    const k = s.kosten[typ] || {}, fehlt = M.RES.some(r => (k[r] || 0) > (vorrat[r] || 0)), d = !wer[i] && !(fehlt && wartet) ? waehle(mitNeuer, frei.filter(x => x.fabrik || !nur || nur.includes(typ)), s.dauer[typ] || 0) : null;
    for (const r of M.RES) vorrat[r] = (vorrat[r] || 0) - (k[r] || 0);
    if (!d || fehlt) wartet = true; if (!d) continue;
    frei.splice(frei.indexOf(d), 1); const m = merker(p, d.code); m.gesendet = jetzt; m.auftrag = typ;
    if (!d.fabrik) { await planer.sp.tun('POST', '/replicants/' + s.E.code + '/print', { device_type: typ }, 'Next on the print list, and the printer is free'); continue; }
    // Lehnt die Autofactory ab, ruht nur sie kurz, der übrige Plan läuft weiter
    await planer.versuch(sperre(d), 2 * MIN, () => planer.sp.tun('POST', '/devices/' + d.code, { command: 'enqueue_print', device_type: typ }, 'Next on the print list, and the Autofactory is free'));
    if ((planer.sperre[sperre(d)] || 0) > jetzt) m.auftrag = null;
  }
}
