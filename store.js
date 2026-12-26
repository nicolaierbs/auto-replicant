// Gedächtnis des Spielstands: merkt sich Antworten des Spielservers und fragt nur nach, was veraltet ist.
// Veraltet heißt: ein Ereignis betraf es, eine Ankunfts- oder Fertigzeit ist vorbei, oder es ist zu alt.
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import * as M from './dashboard/model.js';

const MIN = 60000, STD = 60 * MIN;
const DYNAMISCH = ['konto', 'replikant', 'geraete', 'vorrat', 'uebung', 'nachrichten'];
const BETRIFFT = {
  mining: ['vorrat', 'geraete'], salvage: ['vorrat', 'geraete', 'ort', 'system'], transport: ['vorrat', 'geraete'], travel: ['replikant', 'geraete', 'konto', 'sterne', 'uebung'],
  print: ['replikant', 'geraete', 'vorrat', 'uebung'], blueprint: ['bauplaene'], message: ['nachrichten', 'konto'], experience: ['konto', 'uebung'],
  scan: ['system', 'ort', 'geraete', 'uebung'], search: ['ort', 'geraete', 'uebung'], site: ['ort'], system: ['system', 'ort'], device: ['geraete', 'replikant', 'uebung'],
  bobnet: [], event: ['system', 'ort', 'vorrat', 'geraete', 'uebung']
};
const ALLES = ['teleport', 'story', 'replicant']; // danach gilt nichts Bekanntes mehr
const RUHE = { vorrat: 15000, konto: 2 * MIN, uebung: 5 * MIN, nachrichten: MIN }; // Ereignisse kommen dicht: So jung wird nicht erneut gefragt
// Orte, die ein Ereignis betrifft. Vorkommen und Bergungsstellen gehören zu ihrem Gürtel oder Planeten, ein Mond steht auch im Bericht seines Planeten.
const orteVon = p => [...new Set(['location', 'scan_target', 'search_target', 'site', 'old_site', 'new_site', 'designation'].map(k => (p || {})[k]).concat(((p || {}).report || {}).site).filter(x => typeof x === 'string').map(x => x.replace(/-(SITE|SAL)-\d+$/, '')).flatMap(x => [x, x.replace(/(-\d+)-\d+$/, '$1')]))];

export class Speicher {
  constructor(quelle, datei, jetzt = Date.now) {
    this.quelle = quelle; this.datei = datei; this.jetzt = jetzt; this.live = false; this.protokoll = null; this.offen = new Map(); this.marke = {}; this.timer = null;
    this.d = { version: 1, aktualisiert: null, ziel: 'mining_drone', cursor: null, antworten: {}, ereignisse: [], verlauf: [], anfragen: [] };
    try { const alt = JSON.parse(readFileSync(datei, 'utf8')); if (alt.version === 1) this.d = { ...this.d, ...alt }; } catch { /* erster Start */ }
    for (const a of Object.values(this.d.antworten)) if (DYNAMISCH.includes(a.art)) a.t = 0; // nach einem Neustart neu prüfen
  }

  art(pfad) {
    const p = pfad.split('?')[0];
    if (p === '/accounts/me') return ['konto', 10 * MIN];
    if (/^\/replicants\/\w+$/.test(p)) return ['replikant', 5 * MIN];
    if (/^\/replicants\/\w+\/stars$/.test(p)) return ['sterne', 24 * STD];
    if (/\/inventory$/.test(p)) return ['vorrat', this.baut() ? 2 * MIN : 15 * MIN];
    if (/^\/devices(\/\w+)?$/.test(p) || /^\/replicants\/\w+\/devices$/.test(p)) return ['geraete', 5 * MIN];
    if (p === '/blueprints') return ['bauplaene', 24 * STD];
    if (/^\/tutorials/.test(p)) return ['uebung', 10 * MIN];
    if (p === '/messages') return ['nachrichten', 15 * MIN];
    if (/^\/locations\/[^/-]+$/.test(p)) { const a = this.d.antworten[pfad]; return ['system', a && a.data.system_scanned === false ? 10 * MIN : 7 * 24 * STD]; }
    if (/^\/locations\/[^/]+$/.test(p)) return ['ort', this.baut(p.split('/')[2]) ? 5 * MIN : 30 * MIN]; // nur wo abgebaut wird, sinken die Vorkommen; eine Erschöpfung meldet der Server
    return ['sonst', 0];
  }
  geraete() { return Object.entries(this.d.antworten).flatMap(([p, a]) => p.startsWith('/devices?') ? a.data.devices : []); }
  baut(ort) { return this.geraete().some(d => (d.mining || d.status === 'mining') && (!ort || d.location === ort)); }
  stoerung() { return this.quelle.stoerung ? this.quelle.stoerung() : null; } // null, solange der Spielserver antwortet

  frisch(pfad) {
    const a = this.d.antworten[pfad]; if (!a) return false;
    let [art, ttl] = this.art(pfad); const alter = this.jetzt() - a.t;
    if (!this.live && DYNAMISCH.includes(art)) ttl = Math.min(ttl, MIN); // ohne Ereignisstrom ist nur Junges verlässlich
    if (alter >= ttl || (a.faellig && this.jetzt() > a.faellig + 1000)) return false;
    if (a.t > Math.max(this.marke[art] || 0, this.marke[pfad] || 0)) return true;
    return alter < (RUHE[art] || 0);
  }

  async get(pfad) {
    if (/^\/events\?/.test(pfad) && this.d.ereignisse.length) return { events: this.d.ereignisse.slice(0, 40), next_cursor: null };
    const einzeln = /^\/locations\/([^/]+)\/inventory$/.exec(pfad); // steht schon in der Liste aller Lager
    if (einzeln) return (await this.alle('/inventory?limit=50', 'locations')).find(l => l.location === einzeln[1]) || { items: [], location: einzeln[1], location_name: null };
    if (this.frisch(pfad)) return this.d.antworten[pfad].data;
    if (!this.offen.has(pfad)) this.offen.set(pfad, this.holen(pfad).finally(() => this.offen.delete(pfad)));
    return this.offen.get(pfad);
  }
  async holen(pfad) {
    const t = this.jetzt(), alt = this.d.antworten[pfad], weg = this.stoerung(); if (weg && weg.warten > 0 && alt) return alt.data;
    if (!weg || !weg.warten) this.zaehlen();
    try {
      const data = ohneMail(await this.quelle.get(pfad));
      if (/^\/events\?/.test(pfad)) this.d.ereignisse = data.events || [];
      else this.merken(pfad, data, t);
      this.sichern(); return data;
    } catch (e) { if (alt && !(e.status >= 400 && e.status < 500 && e.status !== 429)) return alt.data; throw e; } // Server weg: letzter bekannter Stand
  }
  merken(pfad, data, t = this.jetzt()) {
    const [art] = this.art(pfad); if (art === 'sonst') return;
    const zeiten = []; termine(data, zeiten); const f = zeiten.filter(z => z > t);
    this.d.antworten[pfad] = { art, t, ...(f.length && ['replikant', 'geraete'].includes(art) ? { faellig: Math.min(...f) } : {}), data };
  }
  zaehlen() { const n = this.jetzt(); this.d.anfragen = this.d.anfragen.filter(x => n - x < STD); this.d.anfragen.push(n); }

  // Eigene Befehle: danach gelten Geräte, Schiff und Vorrat als veraltet, bei einer Survey Drone auch ihr Ort, denn sie hält Vorkommen offen. Den Rest melden die Ereignisse; ohne sie gilt alles als veraltet.
  async tun(methode, pfad, body, grund = null) {
    const weg = this.stoerung(); if (!weg || !weg.warten) this.zaehlen(); const echt = !(body && body.dry_run), merke = (r, e) => { if (echt && this.protokoll) this.protokoll.handlung(methode, pfad, body, grund, r, e); };
    const r = await this.quelle[{ POST: 'post', PATCH: 'patch', DELETE: 'del' }[methode]](pfad, body).catch(e => { merke(null, e); throw e; }); merke(r);
    if (echt) this.nachBefehl(pfad);
    if (/^\/replicants\/\w+\/scan$/.test(pfad) && r && r.star && r.planets) this.merken('/locations/' + r.star.designation, { location_type: 'star', system_scanned: true, ...r });
    this.sichern(); return r;
  }
  veralten(arten = [...DYNAMISCH, 'ort']) { for (const a of Object.values(this.d.antworten)) if (arten.includes(a.art)) a.t = 0; }
  nachBefehl(pfad) {
    const [, wo, code] = pfad.split('/'); if (!this.live || !['devices', 'replicants'].includes(wo)) return this.veralten();
    this.veralten(['geraete', 'replikant', 'vorrat']); const g = this.geraete().find(d => d.device_code === code && d.device_type === 'survey_drone'), a = g && this.d.antworten['/locations/' + g.location]; if (a && a.art === 'ort') a.t = 0;
  }
  // Was ein Ereignis veralten lässt. Der Beginn einer Suche ändert nur das Gerät, und wohin eine Drohne fliegt, ist für Schiff, Konto und Sternliste gleich.
  betroffen(e, bereich) {
    if (/^(scan|search)\.started$/.test(e.event)) return ['geraete'];
    if (bereich !== 'travel') return BETRIFFT[bereich] || ['geraete', 'uebung'];
    const schiff = !e.device_code || Object.values(this.d.antworten).some(a => a.art === 'replikant' && a.data.hosted_device_code === e.device_code), { origin, destination } = e.payload || {};
    return !schiff ? ['geraete'] : BETRIFFT.travel.filter(x => x !== 'sterne' || !origin || !destination || M.starOf(origin) !== M.starOf(destination));
  }
  ereignis(e) {
    if (e.id && this.d.ereignisse.some(x => x.id === e.id)) return false;
    this.d.ereignisse.unshift(ohneMail(e)); this.d.ereignisse.length = Math.min(this.d.ereignisse.length, 80); if (e.id) this.d.cursor = e.id;
    const bereich = String(e.category || e.event || '').split('.')[0], arten = ALLES.includes(bereich) ? [] : this.betroffen(e, bereich), jetzt = this.jetzt(), orte = orteVon(e.payload);
    if (ALLES.includes(bereich)) this.veralten([...DYNAMISCH, 'ort', 'sterne']);
    if (/depleted/.test(e.event)) arten.push('ort');
    for (const art of new Set(arten)) if (art !== 'ort' || !orte.length) this.marke[art] = jetzt; else for (const o of orte) this.marke['/locations/' + o] = jetzt;
    this.sichern(); return true;
  }

  async alle(pfad, feld) {
    let out = [], c = null;
    for (let i = 0; i < 10; i++) { const r = await this.get(pfad + (c === null ? '' : '&cursor=' + encodeURIComponent(c))); out = out.concat(r[feld] || []); c = r.next_cursor ?? null; if (c === null || c === '' || !(r[feld] || []).length) break; }
    return out;
  }

  // Alles, was für eine Entscheidung nötig ist. Holt nur veraltete Teile.
  // Zwischen den Sternen lässt der Server Geräte aus der Liste weg. Bis kurz nach der Ankunft gilt, was zuletzt von ihnen bekannt war.
  mitFlug(code, liste) {
    const f = this.d.imFlug ??= {}, da = new Set(liste.map(d => d.device_code)), aus = [...liste];
    for (const d of liste) { const t = (liste.find(x => x.device_code === d.attached_to_device_code) || d).travel; if (t) f[d.device_code] = { code, bis: Date.parse(t.final_arrives_at || t.arrives_at), d: { ...d, travel: t } }; else delete f[d.device_code]; }
    for (const [c, x] of Object.entries(f)) if (x.code === code && !da.has(c)) { if (this.jetzt() < x.bis + 120000) aus.push(x.d); else delete f[c]; }
    return aus;
  }
  // Der Server nennt nur Geräte in Reichweite: im Flug zwischen den Sternen keines, in einem System ohne Verbindung zum Relaisnetz nur die dort. Die übrigen bleiben mit ihrem letzten Stand bekannt, sind aber nicht erreichbar.
  flotte(code, rep, liste) {
    const f = this.d.flotte ??= {}, aus = this.mitFlug(code, liste); if (!liste.length && !(rep && rep.travel)) return aus;
    const schiff = (rep || {}).hosted_device_code, an = liste.length ? [] : M.fleet([], rep), da = new Set([...an, ...aus].map(d => d.device_code)), alt = f[code] || [], stern = d => M.starOf(d.location || (d.travel || {}).final_destination || (d.travel || {}).destination || (d.stowed_in_device_code ? (alt.find(x => x.device_code === d.stowed_in_device_code) || {}).location : null));
    // Fehlt ein Gerät, obwohl sein System in Reichweite ist, gibt es das nicht mehr
    const nah = new Set([M.starOf((rep || {}).location), ...liste.filter(d => d.device_code !== schiff && d.stowed_in_device_code !== schiff).map(stern)]), rest = alt.filter(d => !liste.some(x => x.device_code === d.device_code) && d.stowed_in_device_code !== schiff && (!liste.length || (stern(d) && !nah.has(stern(d)))));
    if (liste.length) f[code] = [...liste, ...rest];
    const vorbei = x => x && Date.parse(x.final_arrives_at || x.arrives_at || x.completes_at) <= this.jetzt();
    return [...an, ...aus, ...rest.filter(d => !da.has(d.device_code)).map(d => ({ ...d, in_control_range: false, gemerkt: true, ...(vorbei(d.travel) ? { location: d.travel.final_destination || d.travel.destination, travel: null, status: 'idle' } : {}), ...(vorbei(d.printing) ? { printing: null, status: 'idle' } : {}), ...(vorbei(d.search || d.scan) ? { search: null, scan: null, status: 'idle' } : {}) }))];
  }
  async lage() {
    const konto = await this.get('/accounts/me'), leer = () => null;
    const [plan, lager, ueb] = await Promise.all([this.get('/blueprints'), this.alle('/inventory?limit=50', 'locations'), this.get('/tutorials')]);
    const inv = M.inventory({ locations: lager }), t = (this.d.antworten['/inventory?limit=50'] || {}).t, v = this.d.verlauf;
    if (t && (!v.length || v[v.length - 1].t < t)) { v.push({ t, inv }); while (v.length > 2 && t - v[0].t > 30 * MIN) v.shift(); }
    const offen = (ueb.tutorials || []).filter(x => !x.completed && x.available !== false).sort((a, b) => a.order - b.order)[0];
    const schritte = offen ? await this.get('/tutorials/' + offen.slug) : null, roh = [];
    for (const r of konto.replicants || []) {
      const code = r.replicant_code, rep = await this.get('/replicants/' + code), stern = M.starOf(rep.location) || (rep.travel ? null : r.current_star);
      const [geraete, system] = await Promise.all([this.alle('/devices?limit=100&replicant_code=' + code, 'devices').then(l => this.flotte(code, rep, l)), stern ? this.get('/locations/' + stern).catch(leer) : null]);
      roh.push({ code, rep, geraete, system: system && system.system_scanned !== false ? system : null, stern });
    }
    const echt = new Set(roh.flatMap(e => e.geraete.filter(d => !d.gemerkt).map(d => d.device_code))); for (const e of roh) e.geraete = e.geraete.filter(d => !d.gemerkt || !echt.has(d.device_code)); // inzwischen bei einem anderen Replikanten
    // Ein Klon kann in einem Gerät wohnen, das einem anderen Replikanten gehört. Nur ein Wirt mit Drucker druckt.
    const alleG = roh.flatMap(e => e.geraete), einheiten = roh.map(e => { const wirt = alleG.find(d => d.device_code === e.rep.hosted_device_code) || null, eigene = wirt && !e.geraete.length ? [] : M.fleet(e.geraete, e.rep); return { ...e, geraete: eigene.map(d => ({ replicant_code: e.code, ...d })), wirt, druckt: M.druckt(wirt) }; });
    this.sichern();
    return { konto, plaene: plan.blueprints || [], inv, verlauf: v, uebung: schritte, einheiten, ziel: this.d.ziel };
  }

  sichern() { if (!this.timer) this.timer = setTimeout(() => this.schreiben(), 300); }
  schreiben() {
    clearTimeout(this.timer); this.timer = null; this.d.aktualisiert = new Date(this.jetzt()).toISOString();
    ablegen(this.datei, JSON.stringify(this.d, null, 1));
  }
  async kurz() { const text = kurzlage(await this.lage(), this); ablegen(join(dirname(this.datei), 'summary.md'), text); return text; }
}

function ablegen(datei, text) { mkdirSync(dirname(datei), { recursive: true }); writeFileSync(datei + '.neu', text, { mode: 0o600 }); renameSync(datei + '.neu', datei); }
function ohneMail(x) {
  if (Array.isArray(x)) return x.map(ohneMail);
  if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).filter(([k, v]) => !(k === 'email' && typeof v === 'string')).map(([k, v]) => [k, ohneMail(v)]));
  return x;
}
function termine(x, out) { if (x && typeof x === 'object') for (const k in x) { if ((k === 'arrives_at' || k === 'completes_at') && x[k]) { const z = Date.parse(x[k]); if (z) out.push(z); } else termine(x[k], out); } }

// --- Kurzlage: eine Seite Text, aus der sich der nächste Zug ableiten lässt ---
const n1 = n => String(Math.round(n * 10) / 10);
const mengen = o => M.RES.filter(r => o[r]).map(r => r + ' ' + Math.floor(o[r])).join(', ');
const dauer = ms => { const s = Math.max(0, Math.round(ms / 1000)); return s < 120 ? s + ' s' : s < 7200 ? Math.round(s / 60) + ' min' : n1(s / 3600) + ' h'; };
const imDruck = (E, typ) => [E.rep, ...E.geraete].some(x => x.printing && x.printing.device_type === typ); // bezahlt, also fehlt dafür nichts mehr
export function vorschlaege(L, E) {
  const { rep, geraete, system, code } = E, ort = rep.location, out = [];
  if (!ort || rep.travel) return out;
  const drohnen = geraete.filter(d => d.device_type === 'mining_drone' && !d.travel), bord = drohnen.filter(d => d.stowed_in_device_code);
  const guertel = system ? M.stations(system).filter(s => s.belt) : [], hier = guertel.find(g => g.code === ort);
  const ziel = imDruck(E, L.ziel) ? null : L.plaene.find(b => b.device_type === L.ziel), fehlt = ziel ? M.shortfall(ziel.resources, L.inv[ort]) : {};
  if (!system) out.push(['Scan system', 'scan ' + code]);
  if (ziel && hier && E.druckt && !Object.keys(fehlt).length && !rep.printing && !(rep.print_queue || []).length) out.push(['Print goal, everything is here', 'druck ' + code + ' ' + ziel.device_type]);
  if (hier) {
    for (const d of bord) out.push(['Deploy drone', 'geraet ' + d.device_code + ' deploy']);
    const bereit = drohnen.filter(d => d.location === ort && !d.stowed_in_device_code), bedarf = Object.keys(fehlt).length ? fehlt : { structural: 1 };
    for (const m of M.distribute(bereit, bedarf, hier.belt.resources)) out.push([m.from ? 'Retarget from ' + m.from : 'Put idle drone to work', 'geraet ' + m.d.device_code + ' ' + (m.from ? 'retarget' : 'start_mining') + ' \'{"resource_type":"' + m.to + '"}\'']);
  } else if (guertel.length && bord.length && !rep.printing) {
    const wert = g => M.RES.reduce((a, r) => a + (M.LEVEL[g.belt.resources[r]] || 0), 0);
    const g = guertel.slice().sort((a, b) => wert(b) - wert(a))[0]; out.push(['Travel to the richest belt', 'reise ' + code + ' ' + g.code]);
  }
  return out;
}
export function kurzlage(L, S) {
  const jetzt = S.jetzt(), z = [], ms = t => Date.parse(t) - jetzt;
  z.push('# Status ' + new Date(jetzt).toLocaleString('en-GB', { timeZone: L.konto.timezone }), '', (S.stoerung() ? 'The game server is not available, this is the last known state. Next try in ' + dauer(S.stoerung().warten) : S.live ? 'Event stream live' : 'Event stream not connected') + ', ' + S.d.anfragen.length + ' requests in the last hour. XP ' + (L.konto.experience_points_total || 0) + ', unread messages ' + (L.konto.unread_message_count || 0) + '.');
  if (L.uebung) { const s = L.uebung.steps || [], j = s.find(x => x.current); z.push('', 'Tutorial ' + L.uebung.name + ': ' + s.filter(x => x.completed).length + ' of ' + s.length + (j ? ', now ' + j.key : '')); }
  for (const E of L.einheiten) {
    const { rep, geraete, system, code } = E, ort = rep.location, stock = L.inv[ort] || {}, rate = ort && M.rates(L.verlauf, ort);
    z.push('', '## ' + rep.name + ' (' + code + ')', '');
    z.push('- Location: ' + (rep.travel ? 'travelling to ' + rep.travel.destination + ', ' + dauer(ms(rep.travel.arrives_at)) : 'at ' + ort) + (rep.printing ? '; printing ' + rep.printing.device_type + ', ' + dauer(ms(rep.printing.completes_at)) : E.druckt ? '; printer idle' : '; lives in ' + M.typeName(E.wirt.device_type) + ' ' + E.wirt.device_code + ', no printer') + ((rep.print_queue || []).length ? '; print queue ' + rep.print_queue.map(q => q.device_type).join(', ') : ''));
    z.push('- System ' + (E.stern || 'none') + ': ' + (system ? M.stations(system).slice(1).map(s => s.code.slice(E.stern.length + 1) + ' ' + (s.belt ? 'belt (' + M.RES.map(r => r.slice(0, 4) + ' ' + s.belt.resources[r]).join(', ') + ')' : (s.kind === 'planet' ? '(planet, ' + s.type + ')' : s.type) + (s.hz ? ', habitable zone' : '') + (s.salvage ? ', salvage' : ''))).join('; ') + (system.life_detected ? '. Life detected' : '') : 'not scanned'));
    const g = {}; for (const d of geraete) { const k = d.device_type + ' ' + (d.stowed_in_device_code ? 'on board' : d.travel ? 'travelling to ' + d.travel.destination : d.mining ? 'mining ' + d.mining.resource_type + ' at ' + d.location : d.status + ' at ' + d.location); (g[k] = g[k] || []).push(d.device_code); }
    z.push('- Devices: ' + (Object.entries(g).map(([k, c]) => c.length + ' ' + k + ' [' + c.join(' ') + ']').join('; ') || 'none of its own'));
    if (rate && M.RES.some(r => rate[r] > .05)) z.push('- Mining rate per minute: ' + M.RES.filter(r => rate[r] > .05).map(r => r + ' ' + n1(rate[r])).join(', '));
    const bau = L.plaene.map(b => { const f = M.shortfall(b.resources, stock), k = Object.keys(f), e = k.length ? M.eta(f, rate) : 0; return { b, f, k, e }; }).sort((a, b) => a.k.length - b.k.length);
    z.push('- Printable: ' + (bau.filter(x => !x.k.length).map(x => x.b.device_type).join(', ') || 'nothing'));
    const zi = bau.find(x => x.b.device_type === L.ziel); if (zi && imDruck(E, L.ziel)) z.push('- Goal ' + L.ziel + ': being printed'); else if (zi && zi.k.length) z.push('- Goal ' + L.ziel + ': missing ' + mengen(zi.f) + (zi.e !== null ? '; ready in about ' + dauer(zi.e * MIN) : '; time not measurable yet'));
    const v = vorschlaege(L, E); if (v.length) z.push('', 'Possible moves (node control.js …):', '', ...v.slice(0, 8).map(([t, c]) => '- ' + t + ': `' + c + '`'));
  }
  const lager = Object.entries(L.inv).filter(([, i]) => mengen(i)); z.push('', '## Inventory', '', ...(lager.length ? lager.map(([o, i]) => '- ' + o + ': ' + mengen(i)) : ['None.']));
  z.push('', '## Latest events', '', ...S.d.ereignisse.slice(0, 8).map(e => '- ' + String(e.created_at).slice(11, 16) + ' ' + e.event + (e.device_code ? ' ' + e.device_code : '') + (e.location ? ' ' + e.location : '')), '');
  return z.join('\n');
}
