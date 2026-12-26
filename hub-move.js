// Auftrag „move hub to …“: bringt den System Hub an einen L4- oder L5-Punkt, auch in ein anderes Sternsystem, und schaltet ihn dort ein. Danach endet der Auftrag.
// Zwischen Sternen heißt das: falten, an eine Surge Plate hängen, hinfliegen, abkoppeln, entfalten. Ein System Ward dort geht erst unmittelbar vor dem Einschalten aus, beide zusammen lässt der Server nicht zu.
// Soll noch ein Replikant in den Hub kopiert werden, wartet der Auftrag darauf. Jeder Schritt richtet sich nach dem, was der Server meldet, deshalb übersteht er Neustarts und verlorene Antworten.
import * as M from './dashboard/model.js';
import { istTransporter } from './transport.js';

const kann = (d, ...f) => f.every(x => (d.features || []).includes(x)), code = d => d.device_code, name = d => M.typeName(d.device_type) + ' ' + code(d);
export const laeuft = d => /^(activ|relay|operat|online)/.test(d.status || '');
export const warte = (s, stern) => [...s.geraete, ...s.fern].filter(d => d.device_type === 'system_ward' && d.status === 'warding' && M.starOf(d.location) === stern);
// Gefaltet, offen oder gerade dabei. Nennt der Server es anders als erwartet, zählt, was zuletzt befohlen und angenommen wurde.
const form = (d, u, jetzt) => /^(compacting|unfurling)/.test(d.status || '') ? 'dabei' : d.compacted === true || /^compacted/.test(d.status || '') ? 'gefaltet' : jetzt < (u.bis || 0) ? 'dabei' : u.form || 'offen';

// Was als Nächstes dran ist: { text, tun: [Gerät, Befehl, Meldung] }, oder nur { text }, solange gewartet wird. ruht: Es hängt an etwas, das erst noch entstehen muss.
export function naechster(p, s, jetzt) {
  const u = p.umzug, alle = [...s.geraete, ...s.fern], finde = c => alle.find(d => code(d) === c), h = u.hub ? finde(u.hub) : alle.find(d => d.device_type === 'system_hub' && !laeuft(d)), klon = p.klon && (!p.klon.ziel || !h || p.klon.ziel === code(h)), wer = s.E.rep.name;
  if (!h) return u.hub ? { text: 'waits until System Hub ' + u.hub + ' is in contact again' } : { text: 'waits until it is printed' + (klon ? ' and ' + wer + ' is copied into it' : ''), ruht: true };
  const f = form(h, u, jetzt), stern = M.starOf(u.ziel), t = h.attached_to_device_code && finde(h.attached_to_device_code), los = (d, x, text, mehr) => ({ hub: code(h), text: 'next: ' + text, tun: [code(d), x, text], ...mehr }), pause = (text, mehr) => ({ hub: code(h), text, ...mehr });
  if (klon && f !== 'gefaltet') return { text: 'waits until ' + wer + ' is copied into it', ruht: true }; // gefaltet nimmt er niemanden auf, dann geht das erst am Ziel
  if (h.travel || (t && t.travel)) return pause('is on its way to ' + u.ziel);
  if (h.attached_to_device_code) return !t ? pause('waits until its Surge Plate is in contact again') : t.location === u.ziel ? los(t, { command: 'detach' }, 'detach it from ' + name(t)) : los(t, { command: 'travel', destination: u.ziel }, 'fly to ' + u.ziel + ' on ' + name(t));
  if (f === 'dabei') return pause(M.starOf(h.location) === stern ? 'is being unfolded' : 'is being folded for the flight', M.starOf(h.location) === stern ? { traeger: null } : {});
  if (h.location === u.ziel) return f === 'gefaltet' ? los(h, { command: 'unfurl' }, 'unfold it', { traeger: null, form: 'offen' }) : laeuft(h) ? { hub: code(h), text: 'is active', fertig: true } : { ...los(h, { command: 'activate' }, 'activate it', { traeger: null }), ein: true };
  if (M.starOf(h.location) === stern) return los(h, { command: 'travel', destination: u.ziel }, 'fly to ' + u.ziel, { traeger: null });
  if (f !== 'gefaltet') return los(h, { command: 'compact' }, 'fold it for the flight', { form: 'gefaltet' });
  // Ein Träger, an dem nichts hängt, oder nur Transporter, die solange stehen bleiben können. Was der Nutzer selbst gestellt hat, bleibt unberührt.
  const last = x => (x.attached_devices || []).map(y => finde(code(y)) || y), rang = x => (code(x) === u.traeger ? 0 : 4) + (x.location === h.location ? 0 : 2) + (last(x).length ? 1 : 0);
  const z = s.geraete.filter(x => kann(x, 'surge', 'attach') && !x.stowed_in_device_code && last(x).every(d => istTransporter(d) && !p.fest[code(d)])).sort((a, b) => rang(a) - rang(b))[0], l = z ? last(z) : [];
  if (!z) return pause('is folded and waits for a free Surge Plate', { ruht: true, traeger: null });
  const mit = { traeger: code(z) }; if (z.travel || z.status !== 'idle' || l.some(d => d.travel || d.cargo_used > 0 || d.status !== 'idle' || p.fracht[code(d)])) return pause('waits until ' + name(z) + ' has finished its trip', mit);
  if (z.location !== h.location) return los(z, { command: 'travel', destination: h.location }, 'bring ' + name(z) + ' to the hub', mit);
  if (l.length) return los(z, { command: 'detach' }, 'free ' + name(z) + ' for the hub', { ...mit, leihe: { traeger: code(z), geraete: l.map(code) } });
  return los(z, { command: 'attach', device: code(h) }, 'attach it to ' + name(z), mit);
}

export async function umziehen(planer, s, jetzt) {
  const p = planer.p, u = p.umzug; if (!u) return; if (u.fertig) { if (!u.leihe) { p.umzug = null; planer.sp.sichern(); } return; }
  const n = naechster(p, s, jetzt), tun = (c, x) => { planer.bewegt[c] = jetzt; return planer.sp.tun('POST', '/devices/' + c, x, 'You ordered the System Hub to ' + u.ziel + ' and activated there'); };
  const h = [...s.geraete, ...s.fern].find(d => code(d) === (n.hub || u.hub)), st = (h || {}).status || ''; if (/^compact/.test(st)) u.form = 'gefaltet'; else if (/^unfurl/.test(st)) u.form = 'offen'; // auch wenn die Antwort auf den Befehl verloren ging
  if (n.hub) u.hub = n.hub; if ('traeger' in n) u.traeger = n.traeger;
  const fertig = () => { u.fertig = true; planer.entscheidung('System Hub ' + u.hub + ' is active at ' + u.ziel, 'You ordered it there'); if (!u.leihe) p.umzug = null; planer.sp.sichern(); };
  if (n.fertig) return fertig(); if (!n.tun || jetzt - (planer.bewegt[n.tun[0]] || 0) < 9000) return; const [c, x, text] = n.tun;
  if (n.ein) {
    const w = warte(s, M.starOf(u.ziel)); for (const d of w) { await tun(code(d), { command: 'deactivate' }); planer.notiz(name(d) + ' is switched off for the System Hub'); }
    try { await tun(c, x); } catch (e) { if (/already/i.test(e.message)) return fertig(); for (const d of w) await tun(code(d), { command: 'activate' }).catch(() => {}); throw e; } // bis zum nächsten Versuch schützt wieder der Ward
    return fertig();
  }
  if (n.leihe) { u.leihe = n.leihe; for (const a of p.transporte) if (a.fern && a.codes.some(q => n.leihe.geraete.includes(q))) a.offen = {}; planer.sp.sichern(); }
  const r = await tun(c, x) || {}; if (n.form) { u.form = n.form; u.bis = Date.parse(r.completes_at) || jetzt + 60000; }
  planer.notiz('System Hub ' + u.hub + ', done: ' + text);
}
// Die Surge Plate holt danach den Transporter wieder ab, der für den Hub Platz gemacht hat
export async function zuruecktauschen(planer, s, jetzt) {
  const p = planer.p, u = p.umzug, l = u && u.leihe; if (!l || u.traeger) return;
  const finde = c => [...s.geraete, ...s.fern].find(d => code(d) === c), t = finde(l.traeger), d = l.geraete.map(finde).find(x => x && !x.attached_to_device_code && !p.fest[code(x)]);
  if (!d) { delete u.leihe; planer.sp.sichern(); return; }
  if (!t || t.travel || t.status !== 'idle' || d.travel || d.status !== 'idle' || p.fracht[code(d)] || (t.attached_devices || []).some(x => !l.geraete.includes(code(x))) || jetzt - (planer.bewegt[l.traeger] || 0) < 9000) return;
  planer.bewegt[l.traeger] = jetzt; await planer.sp.tun('POST', '/devices/' + l.traeger, t.location === d.location ? { command: 'attach', device: code(d) } : { command: 'travel', destination: d.location }, 'It carried the System Hub, now it carries ' + name(d) + ' again');
  planer.notiz(name(t) + (t.location === d.location ? ' carries ' + name(d) + ' again' : ' flies back to ' + d.location));
}

// „CERKEUS“, „CERKEUS-6“ oder „CERKEUS-6-L5“. Ohne Angabe der Planet, an dem Schiffe ankommen, und dort der Punkt, an dem kein FTL Relay steht.
export async function punkt(sp, s, text) {
  const m = text.trim().toUpperCase().match(/^([A-Z][A-Z0-9_]*)(?:-(\d+))?(?:-(L[45]))?$/); if (!m) return null;
  const system = await sp.get('/locations/' + m[1]).catch(() => null), planeten = ((system || {}).planets || []).map(x => x.designation), pl = m[1] + '-' + (m[2] || (String(system && system.entry_point).match(/-(\d+)-L[45]$/) || [])[1] || 1); if (!planeten.includes(pl)) return null;
  return pl + '-' + (m[3] || ['L4', 'L5'].find(q => ![...s.geraete, ...s.fern].some(d => d.device_type === 'ftl_relay' && d.location === pl + '-' + q)) || 'L4');
}
