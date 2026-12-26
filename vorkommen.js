// Alle bekannten Vorkommen und Bergungsstellen in allen Sternsystemen, für die Oberfläche.
// Alles stammt aus dem Speicher. Nachgefragt wird nur nach Orten, an denen eigene Drohnen arbeiten oder ein Vorkommen offen halten, und auch das nur, wenn die Antwort veraltet ist.
import * as M from './leitstand/model.js';

const ortVon = c => c.replace(/-(SITE|SAL)-\d+$/, ''), nr = c => Number((c.match(/-(\d+)$/) || [])[1] || 0);
export async function vorkommen(planer, s, fehlt = {}) {
  const p = planer.p, sp = planer.sp, bekannt = [...new Set([...Object.keys(p.gesamt), ...Object.keys(p.funde)])], alle = [...s.geraete, ...s.fern], orte = [], leer = [];
  const namen = [...new Set([...bekannt.map(ortVon), ...alle.filter(d => /-BELT-\d+$/.test(d.location || '')).map(d => d.location)])];
  for (const ort of namen) {
    const hier = alle.filter(d => d.location === ort && !d.travel && !d.stowed_in_device_code), pfad = '/locations/' + ort, aktiv = hier.some(d => d.mining || d.tracking_site);
    const platz = aktiv ? await sp.get(pfad).catch(() => null) : null, a = sp.d.antworten[pfad] || {}, da = (platz || a.data || {}).resource_sites || [], sites = [];
    for (const x of da) {
      const g = p.gesamt[x.designation], pct = x.resources_remaining_pct || {}, rest = Object.fromEntries(M.RES.map(r => [r, Math.round(g ? (pct[r] || 0) / 100 * (g[r] || 0) : pct[r] || 0)]).filter(([, n]) => n > 0));
      if (Object.keys(rest).length && !(p.funde[x.designation] || {}).leer) sites.push({ code: x.designation, rest, ...(g ? {} : { prozent: true }) });
    }
    for (const [c, f] of Object.entries(p.funde)) if (f.ort === ort && !f.leer && !sites.some(x => x.code === c)) sites.push({ code: c, rest: Object.fromEntries(M.RES.filter(r => f.mengen[r] > 0).map(r => [r, Math.round(f.mengen[r])])) });
    for (const x of sites) Object.assign(x, { name: (p.funde[x.code] || {}).name || 'Site ' + nr(x.code), bergung: /-SAL-/.test(x.code) });
    const abbau = {}; for (const d of hier) if (d.mining) abbau[d.mining.resource_type] = (abbau[d.mining.resource_type] || 0) + 1;
    const weg = bekannt.filter(c => ortVon(c) === ort && !sites.some(x => x.code === c)).sort((x, y) => nr(x) - nr(y)); if (weg.length) leer.push({ ort, namen: weg.map(c => (p.funde[c] || {}).name || 'Site ' + nr(c)) });
    if (sites.length || /-BELT-\d+$/.test(ort)) orte.push({ ort, stand: a.t || null, sites: sites.sort((x, y) => nr(x.code) - nr(y.code)), abbau, sucht: hier.filter(d => /^search/.test(d.status || '')).length });
  }
  const heim = M.starOf(s.hier); orte.sort((a, b) => (M.starOf(b.ort) === heim) - (M.starOf(a.ort) === heim) || a.ort.localeCompare(b.ort));
  return { orte, leer, fehlt: Object.fromEntries(M.RES.map(r => [r, Math.ceil(fehlt[r] || 0)]).filter(([, n]) => n > 0)) };
}
