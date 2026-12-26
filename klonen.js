// Auftrag „replicate“: Sind eine Empty Replicant Matrix und ein fertiger System Hub dort, wo das Schiff steht, wird die Matrix im Hub verstaut und der Replikant einmal hineinkopiert.
// Beides ist unumkehrbar oder für andere sichtbar, deshalb nur auf ausdrücklichen Auftrag und genau einmal. Danach endet der Auftrag, der Hub bleibt, wo er ist.
import * as M from './leitstand/model.js';

const typ = (d, t) => d.device_type === t, wirtTyp = 'system_hub', leer = 'empty_replicant_matrix';
const passt = (k, d) => k.ziel ? d.device_code === k.ziel : typ(d, wirtTyp);
const bewohnt = d => !!d.hosting_replicant || (d.stowed_devices || []).some(x => typ(x, 'replicant_matrix'));

// Quelle, Matrix und Hub, soweit alles am Ort des Schiffs bereitsteht
export function klonlage(p, s) {
  const E = s.E, schiff = E.rep.hosted_device_code, da = d => !d.travel && !d.attached_to_device_code && !!s.ort && d.location === s.ort;
  const hub = s.geraete.find(d => passt(p.klon, d) && da(d) && d.device_code !== schiff && !d.stowed_in_device_code && !bewohnt(d) && !/compact|unfurl/.test(d.status || '')) || null;
  const m = s.geraete.filter(d => typ(d, leer) && d.replicant_code === E.code);
  return { quelle: s.geraete.find(d => typ(d, 'replicant_matrix') && d.stowed_in_device_code === schiff) || null, hub, matrix: (hub && m.find(d => d.stowed_in_device_code === hub.device_code)) || m.find(d => da(d) || (s.ort && d.stowed_in_device_code === schiff)) || null };
}
// Worauf der Auftrag noch wartet, für Anzeige und Antworten
export function worauf(p, s) {
  const fehlt = [!s.geraete.some(d => typ(d, leer)) && 'Empty Replicant Matrix', !s.geraete.some(d => passt(p.klon, d)) && 'System Hub'].filter(Boolean), l = klonlage(p, s);
  return fehlt.length ? 'once the ' + fehlt.join(' and the ') + (fehlt.length > 1 ? ' are' : ' is') + ' printed' : l.hub && l.matrix ? 'now' : 'once your vessel, the matrix and the unfolded hub are in the same place';
}
export const klonbereit = (p, s) => { if (!p.klon) return false; const l = klonlage(p, s); return !!(l.quelle && l.hub && l.matrix); };

export async function klonen(planer, s, jetzt) {
  const p = planer.p, k = p.klon; if (!k) return;
  const fertig = (name, code) => { p.klon = null; planer.entscheidung('Replicated: ' + [name, code && '(' + code + ')'].filter(Boolean).join(' ') + ' now lives in ' + M.typeName(k.typ) + ' ' + k.hub, 'You ordered it for when the matrix and the hub are ready'); };
  // Kam die Antwort des Servers nicht an, zeigt der neue Bewohner, dass es geklappt hat
  const neu = k.gesendet && s.alle.find(e => e !== s.E && e.rep.hosted_device_code === k.hub); if (neu) return fertig(neu.rep.name, neu.code);
  if (!klonbereit(p, s)) return; const { quelle, hub, matrix } = klonlage(p, s), tun = (d, x) => planer.sp.tun('POST', '/devices/' + d.device_code, x, 'You ordered a copy of your replicant in ' + M.typeName(hub.device_type) + ' ' + hub.device_code);
  if (jetzt - (planer.bewegt[matrix.device_code] || 0) < 9000) return; planer.bewegt[matrix.device_code] = jetzt;
  if (matrix.stowed_in_device_code !== hub.device_code) { await tun(matrix, { command: 'stow', target: hub.device_code }); planer.notiz('Empty Replicant Matrix ' + matrix.device_code + ' is stowed in ' + M.typeName(hub.device_type) + ' ' + hub.device_code); return; }
  Object.assign(k, { hub: hub.device_code, typ: hub.device_type, gesendet: jetzt }); planer.sp.sichern();
  try { const r = await tun(quelle, { command: 'replicate', target: matrix.device_code }) || {}; fertig(r.new_replicant_name || 'your new replicant', r.new_replicant_code); }
  finally { planer.sp.veralten(['konto', 'geraete', 'replikant']); } // auch nach einem Fehler erst neu nachsehen, bevor es noch einmal versucht wird
}
