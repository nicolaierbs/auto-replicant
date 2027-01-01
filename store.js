// Memory of the game: remembers responses of the game server and only asks for what is out of date.
// Out of date means: an event concerned it, an arrival or completion time has passed, or it is too old.
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import * as M from './dashboard/model.js';
import { longer } from './terraform-player.js';

const MIN = 60000, HOUR = 60 * MIN;
const DYNAMIC = ['account', 'replicant', 'devices', 'supplies', 'tutorial', 'messages'];
const AFFECTS = {
  mining: ['supplies', 'devices'], salvage: ['supplies', 'devices', 'place', 'system'], transport: ['supplies', 'devices'], travel: ['replicant', 'devices', 'account', 'stars', 'tutorial'],
  print: ['replicant', 'devices', 'supplies', 'tutorial'], blueprint: ['blueprints'], message: ['messages', 'account'], experience: ['account', 'tutorial'],
  scan: ['system', 'place', 'devices', 'tutorial'], search: ['place', 'devices', 'tutorial'], site: ['place'], system: ['system', 'place'], device: ['devices', 'replicant', 'tutorial'],
  bobnet: [], simulation: ['boards', 'account', 'replicant', 'devices'], megastructure: ['boards', 'devices'], event: ['system', 'place', 'supplies', 'devices', 'tutorial']
};
const ALL = ['teleport', 'story', 'replicant']; // after that nothing known counts any more
const SOON = 8000, REST_MS = { supplies: MIN, devices: 25000, replicant: SOON, account: 2 * MIN, tutorial: 5 * MIN, messages: MIN }; // Events come in quick succession: something this young is not asked again. 8 s is less than one round of the plan. The device lists rest longer, because an arrival or a find can wait for two rounds, except after a print or when a replicant flew, whose own state must fit its vessel's. Our own commands never wait for that.
// With hundreds of devices there is an event every few seconds, and each used to make the lists of all replicants out of date. What these devices do only changes the list of their owner. Everything else may move or change devices of others, such as a Surge Plate, a print or a repair.
const ALONE = /_drone$|^(cargo_freighter|propulsor)$/, SHARED = ['device', 'print', 'repair', 'event', 'multiplayer'];
const SMALL = ['start_mining', 'retarget', 'deactivate', 'search', 'scan', 'system_scan', 'travel', 'collect_resources', 'deposit_resources', 'activate'], NO_STOCK = ['start_mining', 'retarget', 'search', 'scan', 'system_scan', 'travel', 'activate', 'stow', 'deploy', 'recall', 'attach', 'detach', 'change_owner', 'adopt', 'release', 'set_directive', 'clear_directive', 'compact', 'unfurl', 'prospect']; // own commands that only change such a device itself, and those that leave the stock alone
const LATE = 15000, SURE = 2000; // an arrival or completion is reported by an event, only if that stays away the server is asked; an event this much younger than a list is certainly not in it yet
const ownerIn = path => (/^\/replicants\/(\w+)$/.exec(path) || /^\/devices\?.*\breplicant_code=(\w+)/.exec(path) || [])[1] || null;
// Places an event concerns. Sites and salvage sites belong to their belt or planet, a moon is also part of its planet's report.
const placesOf = p => [...new Set(['location', 'scan_target', 'search_target', 'site', 'old_site', 'new_site', 'designation'].map(k => (p || {})[k]).concat(((p || {}).report || {}).site).filter(x => typeof x === 'string').map(x => x.replace(/-(SITE|SAL)-\d+$/, '')).flatMap(x => [x, x.replace(/(-\d+)-\d+$/, '$1')]))];

export const PAGE = 200, WHOLE = '/devices?limit=' + PAGE, LIST = WHOLE + '&replicant_code='; // 200 is the most the server gives at once. Without a replicant it lists the devices of the whole account.

export class Store {
  constructor(source, file, now = Date.now, every = 300) { // every: milliseconds in which changes are gathered before the file is written
    this.source = source; this.file = file; this.now = now; this.every = every; this.live = false; this.decisionLog = null; this.open = new Map(); this.cuts = {}; this.timer = null;
    this.d = { version: 1, updated: null, goal: 'mining_drone', cursor: null, responses: {}, events: [], history: [], asked: {}, stamp: {} }; // stamp: when an event made a part or a place out of date, kept because the event itself is not sent again after a restart
    try { const old = JSON.parse(readFileSync(file, 'utf8')); if (old.version === 1) this.d = { ...this.d, ...old }; } catch { /* first start */ }
    for (const a of Object.values(this.d.responses)) if (DYNAMIC.includes(a.kind)) a.t = 0; // check again after a restart
    for (const p in this.d.responses) if (/^\/devices\?/.test(p) && !p.startsWith(LIST)) delete this.d.responses[p]; delete this.d.requestTimes; // until 1.2.0 a list had 100 devices per page, and every single request was noted
  }

  kind(path) {
    const p = path.split('?')[0];
    if (p === '/accounts/me') return ['account', 10 * MIN];
    if (/^\/replicants\/\w+$/.test(p)) return ['replicant', 5 * MIN];
    if (/^\/replicants\/\w+\/stars$/.test(p)) return ['stars', 24 * HOUR];
    if (/\/inventory$/.test(p)) return ['supplies', this.atWork() ? 2 * MIN : 15 * MIN];
    if (/^\/devices(\/\w+)?$/.test(p) || /^\/replicants\/\w+\/devices$/.test(p)) return ['devices', 5 * MIN];
    if (p === '/blueprints') return ['blueprints', 24 * HOUR];
    if (/^\/tutorials/.test(p)) return ((this.d.responses['/tutorials'] || {}).data || {}).graduated ? ['graduated', 24 * HOUR] : ['tutorial', 10 * MIN]; // nothing changes there any more
    if (p === '/messages') return ['messages', 15 * MIN];
    if (/^\/stations\/\w+\/jobs$/.test(p)) return ['other', 0]; // station-jobs.js asks for the board only when it wants to take a job
    if (/^\/(leaderboards|stations)(\/|$)/.test(p) || p === '/accounts/simulations') return ['boards', 6 * HOUR];
    if (/^\/locations\/[^/-]+$/.test(p)) { const a = this.d.responses[path]; return ['system', a && a.data.system_scanned === false ? 10 * MIN : 7 * 24 * HOUR]; }
    if (/^\/locations\/[^/]+$/.test(p)) return ['place', this.atWork(p.split('/')[2]) ? 20 * MIN : 30 * MIN]; // sites only shrink where someone mines; the server reports when one is depleted
    return ['other', 0];
  }
  devices() { return Object.entries(this.d.responses).flatMap(([p, a]) => p.startsWith('/devices?') ? a.data.devices : []); }
  atWork(place) { return this.devices().some(d => (d.mining || d.status === 'mining') && (!place || d.location === place)); }
  outage() { return this.source.outage ? this.source.outage() : null; } // null while the game server answers

  isFresh(path) {
    const a = this.d.responses[path]; if (!a) return false;
    let [kind, ttl] = this.kind(path); const age = this.now() - a.t, owner = ownerIn(path), stamp = k => this.d.stamp[k] || 0;
    if (!this.live && DYNAMIC.includes(kind)) ttl = Math.min(ttl, MIN); // without the event stream only young data is reliable
    if (age >= ttl) return false; const late = a.overdue && this.now() > a.overdue + (this.live ? LATE : 1000);
    if (!late && a.t > Math.max(stamp(kind), stamp(path), owner ? stamp(kind + ' ' + owner) : 0)) return true;
    return age < (kind === 'devices' && (late || stamp('soon') > a.t) ? SOON : REST_MS[kind] || 0);
  }

  // While a replicant is plugged into a simulation (simulate.js), the server reports the virtual star cluster under its own paths. What was known before plugging in stands in for it, so that nothing from in there counts outside.
  simulation() { const u = (this.d.plan || {}).sim; return u ? u.run || u.entering || null : null; }
  frozen(path) { const k = this.simulation(); if (!k || ownerIn(path) !== k.who) return null; return path.startsWith('/devices?') ? { devices: k.real.devices, next_cursor: null } : k.real.rep; }
  isVirtual(star) { const k = this.simulation(); return !!star && (/^VIRT/.test(star) || (!!k && (star === k.star || k.stars.some(x => x.star === star)))); }
  // An event from in there: whatever the plugged-in replicant does, except with a device of its own outside
  isInside(e) { const k = this.simulation(); return !!k && !/^(simulation|blueprint|achievement)/.test(e.category || e.event || '') && (e.replicant_code === k.who || this.isVirtual(e.star)) && !k.real.devices.some(d => d.device_code === e.device_code); }
  // Asks past the memory, only for what a simulation needs
  async peek(path) { const o = this.outage(); if (o && o.wait > 0) throw Object.assign(new Error('The game server is not available'), { status: 503 }); this.tally('simulation'); return withoutMail(await this.source.get(path)); }
  // One field of all blueprints known so far: { mining_drone: … }
  costsNow(field = 'resources') { return Object.fromEntries((((this.d.responses['/blueprints'] || {}).data || {}).blueprints || []).map(b => [b.device_type, b[field]])); }

  async get(path) {
    const frozen = this.frozen(path); if (frozen) return frozen;
    if (/^\/events\?/.test(path) && this.d.events.length) return { events: this.d.events.slice(0, 40), next_cursor: null };
    const single = /^\/locations\/([^/]+)\/inventory$/.exec(path); // is part of the list of all storages already
    if (single) return (await this.all('/inventory?limit=50', 'locations')).find(l => l.location === single[1]) || { items: [], location: single[1], location_name: null };
    if (this.isFresh(path)) return this.d.responses[path].data;
    if (path.startsWith(LIST) && !path.includes('&cursor=') && this.together()) { await this.once(WHOLE, () => this.fetchLists()).catch(() => null); if (this.isFresh(path)) return this.d.responses[path].data; }
    return this.once(path, () => this.fetch(path));
  }
  once(path, ask) { if (!this.open.has(path)) this.open.set(path, ask().finally(() => this.open.delete(path))); return this.open.get(path); }
  // The lists of all replicants in one go if that takes fewer requests: with 578 devices of seven replicants three instead of nine (2027-01-01, the same devices in both). Not during a simulation, because nobody has seen what the server lists then.
  owners() { return (((this.d.responses['/accounts/me'] || {}).data || {}).replicants || []).map(r => r.replicant_code); }
  together() {
    const codes = this.owners(), o = this.outage(); if (codes.length < 2 || this.simulation() || (o && o.wait > 0)) return false; const size = Object.fromEntries(codes.map(c => [c, 0])), pages = n => Math.max(1, Math.ceil(n / PAGE));
    for (const [p, a] of Object.entries(this.d.responses)) if (p.startsWith(LIST) && ownerIn(p) in size) size[ownerIn(p)] += a.data.devices.length;
    return pages(codes.reduce((n, c) => n + size[c], 0)) < codes.filter(c => !this.isFresh(LIST + c)).reduce((n, c) => n + pages(size[c]), 0);
  }
  async fetchLists() {
    const t = this.now(), cut = this.cuts.devices, codes = this.owners(), list = [];
    for (let c = null, i = 0; i < 50; i++) { this.tally('devices'); const r = withoutMail(await this.source.get(WHOLE + (c === null ? '' : '&cursor=' + encodeURIComponent(c)))); list.push(...r.devices || []); c = r.next_cursor ?? null; if (c === null || c === '' || !(r.devices || []).length) break; }
    for (const c of codes) this.remember(LIST + c, { devices: list.filter(d => d.replicant_code === c), next_cursor: null }, t, cut); this.save();
  }
  async fetch(path) {
    const t = this.now(), old = this.d.responses[path], cut = this.cuts[this.kind(path)[0]], outageNow = this.outage(); if (outageNow && outageNow.wait > 0 && old) return old.data;
    if (!outageNow || !outageNow.wait) this.tally(this.kind(path)[0]);
    try {
      const data = withoutMail(await this.source.get(path)); if (path.startsWith('/inventory') && data && data.locations) data.locations = data.locations.filter(l => !this.isVirtual(M.starOf(l.location)));
      if (/^\/events\?/.test(path)) this.d.events = data.events || [];
      else this.remember(path, data, t, cut);
      this.save(); return data;
    } catch (e) { if (old && !(e.status >= 400 && e.status < 500 && e.status !== 429)) return old.data; throw e; } // server down: last known state
  }
  remember(path, data, t = this.now(), cut = this.cuts[this.kind(path)[0]]) { // cut: how often this kind was made out of date when the question went out. If a command came in between, the answer may be older than that.
    const [kind] = this.kind(path); if (kind === 'other') return;
    const times = []; dueTimes(data, times); const f = times.filter(z => z > t);
    if (path.startsWith(LIST) && !path.includes('&cursor=') && !data.next_cursor) for (const p in this.d.responses) if (p.startsWith(path + '&cursor=')) delete this.d.responses[p]; // everything fits on one page again
    this.d.responses[path] = { kind, t: cut === this.cuts[kind] ? t : 0, ...(f.length && ['replicant', 'devices'].includes(kind) ? { overdue: Math.min(...f) } : {}), data };
  }
  // How often the game server was asked, per minute and by kind, so that the status report shows what costs most
  tally(kind) { const m = Math.floor(this.now() / MIN), l = this.d.asked ??= {}; for (const k in l) if (k <= m - 60) delete l[k]; const n = l[m] ??= {}; n[kind] = (n[kind] || 0) + 1; }
  requests() { const m = Math.floor(this.now() / MIN), kinds = {}; let total = 0; for (const [k, n] of Object.entries(this.d.asked || {})) if (k > m - 60) for (const x in n) { kinds[x] = (kinds[x] || 0) + n[x]; total += n[x]; } return { total, kinds: Object.fromEntries(Object.entries(kinds).sort((a, b) => b[1] - a[1])) }; }

  // Our own commands: afterwards counts as out of date what they may have changed, also after a refusal, so that the next try looks first. What only concerns a device itself makes just the list of its owner out of date, and a Survey Drone its place too, because it keeps sites open. Events report the rest; without them everything counts as out of date.
  async act(method, path, body, reason = null, inside = false) { // inside: a command within a simulation, it changes nothing out here
    const outageNow = this.outage(); if (!outageNow || !outageNow.wait) this.tally('commands'); const real = !(body && body.dry_run), logCommand = (r, e) => { if (real && this.decisionLog) this.decisionLog.action(method, path, body, reason, r, e); };
    const r = await this.source[{ POST: 'post', PATCH: 'patch', DELETE: 'del' }[method]](path, body).catch(e => {
      if (/depleted or removed/.test(e.message)) for (const o of placesOf({ site: (body || {}).target })) if (this.d.responses['/locations/' + o]) this.d.responses['/locations/' + o].t = 0; // we remembered a site that is gone: look again before the next try
      logCommand(null, e); if (real && !inside && e.status !== 429) this.afterCommand(path, body, true); throw e;
    }); logCommand(r);
    if (inside) return r; if (real) this.afterCommand(path, body);
    if (/^\/replicants\/\w+\/scan$/.test(path) && r && r.star && r.planets) this.remember('/locations/' + r.star.designation, { location_type: 'star', system_scanned: true, ...r });
    this.save(); return r;
  }
  expire(kinds = [...DYNAMIC, 'place']) { for (const k of kinds) this.outdate(k); }
  // The lists of one replicant or, without a name, of all of them
  outdate(kind, owner) { this.cuts[kind] = (this.cuts[kind] || 0) + 1; for (const [p, a] of Object.entries(this.d.responses)) if (a.kind === kind && (!owner || ownerIn(p) === owner)) a.t = 0; }
  // The replicants a device concerns: the one that lives in it, null for all. Nobody lives in a drone, and an Empty Replicant Matrix may be about to become somebody.
  livesIn(code, type) { const a = type && Object.entries(this.d.responses).find(([, a]) => a.kind === 'replicant' && code && a.data.hosted_device_code === code); return a ? [ownerIn(a[0])] : !type || /matrix/.test(type) ? null : []; }
  afterCommand(path, body, failed = false) {
    const [, where, code, more] = path.split('/'), c = (body || {}).command; if (where === 'jobs') return this.expire(['supplies', 'devices', 'account', 'boards']); if (!this.live || !['devices', 'replicants', 'locations'].includes(where)) return this.expire();
    const again = o => { const a = this.d.responses['/locations/' + o]; if (a && a.kind === 'place') a.t = 0; }, renew = l => l ? l.forEach(r => this.outdate('replicant', r)) : this.outdate('replicant');
    if (where === 'locations') { this.expire(DYNAMIC); return placesOf({ location: code }).forEach(again); }
    if (where === 'replicants') { this.expire(/^(scan|travel)$/.test(more || '') ? ['devices'] : ['devices', 'supplies']); return renew([code]); }
    const d = this.devices().find(d => d.device_code === code), alone = d && d.replicant_code && ALONE.test(d.device_type); if (d && d.device_type === 'survey_drone') again(d.location);
    if (alone && !failed && ['start_mining', 'retarget'].includes(c) && body.resource_type) { mines(d, { resource_type: body.resource_type }); return; } // the server reports it a few seconds later, and until then the plan must not take the drone for a free one
    this.outdate('devices', alone && SMALL.includes(c) ? d.replicant_code : null); if (d && !c && !more) return; // settings of a device
    if (!NO_STOCK.includes(c) && !(alone && c === 'deactivate')) this.outdate('supplies'); renew(!d || more ? null : this.livesIn(code, d.device_type));
  }
  // What a drone mines stands in the event in full, and so does what ran out for good. Both go straight into the memory instead of asking the server again. Returns false if that is not certain: the drone or the site is unknown, or its list was asked for at about the same time.
  applyMining(e) {
    const x = e.payload || {}, c = e.device_code; if (e.event === 'mining.resource_depleted') return !!c; if (!c || !/^mining\.(started|stopped|retargeted|relocated)$/.test(e.event)) return false; // the stop or the next site follows
    const a = Object.entries(this.d.responses).find(([p, a]) => p.startsWith('/devices?') && a.data.devices.some(d => d.device_code === c)), t = Date.parse(e.created_at || '') || this.now(), type = x.new_resource || x.resource_type;
    if (!a || t < a[1].t + SURE || [...this.open.keys()].some(p => p.startsWith('/devices?'))) return false; const d = a[1].data.devices.find(d => d.device_code === c);
    if (e.event === 'mining.stopped') { delete d.mining; d.status = 'idle'; return true; } if (!type) return false;
    mines(d, { resource_type: type, ...Object.fromEntries(['availability', 'density', 'cycle_time_seconds'].filter(k => k in x).map(k => [k, x[k]])), ...(e.event === 'mining.started' ? { belt: x.location, quantity_mined: 0, started_at: e.created_at } : {}) }); return true;
  }
  applyDepleted(e, place) {
    const x = e.payload || {}, a = this.d.responses['/locations/' + place], l = (a && a.data.resource_sites) || [], q = l.find(y => y.designation === (x.old_site || x.site)), r = x.resource || x.resource_type; if (!q) return false;
    if (e.event === 'site.depleted') { a.data.resource_sites = l.filter(y => y !== q); return true; }
    if (!/^mining\.(resource_depleted|relocated)$/.test(e.event) || !q.resources_remaining_pct || !(r in q.resources_remaining_pct)) return false; q.resources_remaining_pct[r] = 0; return true;
  }
  // What an event makes out of date. The start of a search or of mining only changes the device, and where a drone flies does not matter for vessel, account and star list.
  affected(e, area) {
    if (/^((scan|search|mining)\.started|mining\.(relocated|retargeted))$/.test(e.event)) return ['devices'];
    if (area !== 'travel') return AFFECTS[area] || ['devices', 'tutorial'];
    const ship = !e.device_code || Object.values(this.d.responses).some(a => a.kind === 'replicant' && a.data.hosted_device_code === e.device_code), { origin, destination } = e.payload || {};
    return !ship ? ['devices'] : AFFECTS.travel.filter(x => x !== 'stars' || !origin || !destination || M.starOf(origin) !== M.starOf(destination));
  }
  // The report of a Terraform Monitor comes with every tick of its planet. Only the last one counts (terraform.js), the seven readings also stay as its course for the dashboard, and it makes nothing out of date.
  applyReport(e) {
    const { body, attributes, effects, warnings, anomaly } = e.payload, l = this.d.terraform ||= {}, t = Date.parse(e.created_at || e.timestamp || '') || this.now(); if (e.id) this.d.cursor = e.id; if (l[body] && (l[body].id === e.id || l[body].t >= t)) return false;
    l[body] = { id: e.id, t, payload: { body, attributes, effects, warnings, anomaly }, course: longer((l[body] || {}).course, t, attributes) }; this.save(); return true;
  }
  applyEvent(e) {
    if (e.id && this.d.events.some(x => x.id === e.id)) return false;
    if (e.event === 'terraform.status' && !this.isInside(e) && (e.payload || {}).body && e.payload.attributes) return this.applyReport(e);
    if (this.isInside(e)) { (this.simEvents ??= []).unshift(e); this.simEvents.length = Math.min(this.simEvents.length, 60); if (e.id) this.d.cursor = e.id; return false; }
    this.d.events.unshift(withoutMail(e)); this.d.events.length = Math.min(this.d.events.length, 80); if (e.id) this.d.cursor = e.id;
    const area = String(e.category || e.event || '').split('.')[0], kinds = ALL.includes(area) ? [] : [...this.affected(e, area)], now = this.now(), places = placesOf(e.payload);
    const rock = area === 'system' && (e.payload || {}).object_designation; if (rock) { kinds.splice(0, kinds.length, ...(/diverted|impacted/.test(e.event) ? ['devices'] : [])); for (const o of [rock, M.starOf(rock)]) this.d.stamp['/locations/' + o] = now; } // an asteroid only changes its own system, not every star map
    if (ALL.includes(area)) this.expire([...DYNAMIC, 'place', 'stars']);
    if (/depleted/.test(e.event)) kinds.push('place'); if (e.event === 'mining.relocated') for (const o of places) this.applyDepleted(e, o);
    const known = this.applyMining(e); if (e.event === 'site.depleted') for (const d of this.devices()) if (d.tracking_site && d.tracking_site === (e.payload || {}).site) this.d.stamp['devices ' + d.replicant_code] = now; // the Survey Drone that kept it open is free
    const all = places.length ? places : e.location ? placesOf(e) : [], stars = [...new Set([e.star, ...all.map(M.starOf)].filter(Boolean))], alone = ALONE.test(e.device_type || '') && e.replicant_code && !SHARED.includes(area);
    // Only what the event is about: its places, their systems, the list of the owner, and the replicant that lives in the device
    for (const kind of new Set(kinds)) {
      if (kind === 'place' && places.length) { for (const o of places) if (!this.applyDepleted(e, o)) this.d.stamp['/locations/' + o] = now; }
      else if (kind === 'system' && stars.length) for (const o of stars) this.d.stamp['/locations/' + o] = now;
      else if (kind === 'devices' && known) continue;
      else if (kind === 'devices' && alone) this.d.stamp['devices ' + e.replicant_code] = now;
      else if (kind === 'replicant' && this.livesIn(e.device_code, e.device_type)) for (const r of this.livesIn(e.device_code, e.device_type)) this.d.stamp['replicant ' + r] = this.d.stamp.soon = now;
      else this.d.stamp[kind] = now;
    }
    if (area === 'print' || kinds.includes('replicant') && !e.device_type) this.d.stamp.soon = now; this.save(); return true;
  }

  async all(path, field) {
    let out = [], c = null;
    for (let i = 0; i < 10; i++) { const r = await this.get(path + (c === null ? '' : '&cursor=' + encodeURIComponent(c))); out = out.concat(r[field] || []); c = r.next_cursor ?? null; if (c === null || c === '' || !(r[field] || []).length) break; }
    return out;
  }

  // Everything needed for a decision. Fetches only parts that are out of date.
  // Between the stars the server leaves devices out of the list. Until shortly after arrival, what was last known about them counts.
  withFlight(code, list) {
    const f = this.d.inFlight ??= {}, present = new Set(list.map(d => d.device_code)), out = [...list];
    for (const d of list) { const t = (list.find(x => x.device_code === d.attached_to_device_code) || d).travel; if (t) f[d.device_code] = { code, until: Date.parse(t.final_arrives_at || t.arrives_at), d: { ...d, travel: t } }; else delete f[d.device_code]; }
    for (const [c, x] of Object.entries(f)) if (x.code === code && !present.has(c)) { if (this.now() < x.until + 120000) out.push(x.d); else delete f[c]; }
    return out;
  }
  // The server only lists devices in range: none while flying between the stars, and in a system without a link to the relay network only those there. The others stay known with their last state, but cannot be reached.
  fleet(code, rep, list) {
    const f = this.d.fleet ??= {}, out = this.withFlight(code, list); if (!list.length && !(rep && rep.travel)) return out;
    const ship = (rep || {}).hosted_device_code, at = list.length ? [] : M.fleet([], rep), present = new Set([...at, ...out].map(d => d.device_code)), old = f[code] || [], star = d => M.starOf(d.location || (d.travel || {}).final_destination || (d.travel || {}).destination || (d.stowed_in_device_code ? (old.find(x => x.device_code === d.stowed_in_device_code) || {}).location : null));
    // If a device is missing although its system is in range, it no longer exists
    const near = new Set([M.starOf((rep || {}).location), ...list.filter(d => d.device_code !== ship && d.stowed_in_device_code !== ship).map(star)]), rest = old.filter(d => !list.some(x => x.device_code === d.device_code) && d.stowed_in_device_code !== ship && (!list.length || (star(d) && !near.has(star(d)))));
    if (list.length) f[code] = [...list, ...rest];
    const past = x => x && Date.parse(x.final_arrives_at || x.arrives_at || x.completes_at) <= this.now();
    return [...at, ...out, ...rest.filter(d => !present.has(d.device_code)).map(d => ({ ...d, in_control_range: false, remembered: true, ...(past(d.travel) ? { location: d.travel.final_destination || d.travel.destination, travel: null, status: 'idle' } : {}), ...(past(d.printing) ? { printing: null, status: 'idle' } : {}), ...(past(d.search || d.scan) ? { search: null, scan: null, status: 'idle' } : {}) }))];
  }
  async situation() {
    const account = await this.get('/accounts/me'), empty = () => null;
    const [plan, storage, tutorialSteps] = await Promise.all([this.get('/blueprints'), this.all('/inventory?limit=50', 'locations'), this.get('/tutorials')]);
    const inv = M.inventory({ locations: storage }), t = (this.d.responses['/inventory?limit=50'] || {}).t, v = this.d.history;
    if (t && (!v.length || v[v.length - 1].t < t)) { v.push({ t, inv }); while (v.length > 2 && t - v[0].t > 30 * MIN) v.shift(); }
    const open = (tutorialSteps.tutorials || []).filter(x => !x.completed && x.available !== false).sort((a, b) => a.order - b.order)[0];
    const steps = open ? await this.get('/tutorials/' + open.slug) : null, raw = [];
    for (const r of account.replicants || []) {
      const code = r.replicant_code, rep = await this.get('/replicants/' + code), star = M.starOf(rep.location) || (rep.travel ? null : r.current_star);
      const [devices, system] = await Promise.all([this.all(LIST + code, 'devices').then(l => this.fleet(code, rep, l)), star ? this.get('/locations/' + star).catch(empty) : null]);
      raw.push({ code, rep, devices, system: system && system.system_scanned !== false ? system : null, star });
    }
    const real = new Set(raw.flatMap(e => e.devices.filter(d => !d.remembered).map(d => d.device_code))); for (const e of raw) e.devices = e.devices.filter(d => !d.remembered || !real.has(d.device_code)); // with another replicant by now
    // A clone can live in a device that belongs to another replicant. Only a host with a printer prints.
    const allDevices = raw.flatMap(e => e.devices), units = raw.map(e => { const host = allDevices.find(d => d.device_code === e.rep.hosted_device_code) || null, ownOnes = host && !e.devices.length ? [] : M.fleet(e.devices, e.rep); return { ...e, devices: ownOnes.map(d => ({ replicant_code: e.code, ...d })), host, isPrinting: M.isPrinting(host) }; });
    this.save();
    return { account, plans: plan.blueprints || [], inv, history: v, tutorial: steps, units, goal: this.d.goal };
  }

  save() { if (!this.timer) this.timer = setTimeout(() => this.writeOut(), this.every); }
  writeOut() {
    clearTimeout(this.timer); this.timer = null; this.d.updated = new Date(this.now()).toISOString();
    writeAtomic(this.file, JSON.stringify(this.d, null, 1));
  }
  async summary() { const text = summaryText(await this.situation(), this); writeAtomic(join(dirname(this.file), 'summary.md'), text); return text; }
}

function writeAtomic(file, text) { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file + '.new', text, { mode: 0o600 }); renameSync(file + '.new', file); }
function withoutMail(x) {
  if (Array.isArray(x)) return x.map(withoutMail);
  if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).filter(([k, v]) => !(k === 'email' && typeof v === 'string')).map(([k, v]) => [k, withoutMail(v)]));
  return x;
}
function mines(d, x) { d.mining = { ...d.mining, ...x }; d.status = 'mining (' + d.mining.resource_type + ')'; }
function dueTimes(x, out) { if (x && typeof x === 'object') for (const k in x) { if ((k === 'arrives_at' || k === 'completes_at') && x[k]) { const z = Date.parse(x[k]); if (z) out.push(z); } else dueTimes(x[k], out); } }

// --- Status report: one page of text to derive the next move from ---
const n1 = n => String(Math.round(n * 10) / 10);
const amounts = o => M.RES.filter(r => o[r]).map(r => r + ' ' + Math.floor(o[r])).join(', ');
const duration = ms => { const s = Math.max(0, Math.round(ms / 1000)); return s < 120 ? s + ' s' : s < 7200 ? Math.round(s / 60) + ' min' : n1(s / 3600) + ' h'; };
const inPrint = (E, type) => [E.rep, ...E.devices].some(x => x.printing && x.printing.device_type === type); // paid for, so nothing is missing for it any more
export function suggestions(L, E) {
  const { rep, devices, system, code } = E, place = rep.location, out = [];
  if (!place || rep.travel) return out;
  const drones = devices.filter(d => d.device_type === 'mining_drone' && !d.travel), aboard = drones.filter(d => d.stowed_in_device_code);
  const belt = system ? M.stations(system).filter(s => s.belt) : [], here = belt.find(g => g.code === place);
  const goal = inPrint(E, L.goal) ? null : L.plans.find(b => b.device_type === L.goal), missing = goal ? M.shortfall(goal.resources, L.inv[place]) : {};
  if (!system) out.push(['Scan system', 'scan ' + code]);
  if (goal && here && E.isPrinting && !Object.keys(missing).length && !rep.printing && !(rep.print_queue || []).length) out.push(['Print goal, everything is here', 'print ' + code + ' ' + goal.device_type]);
  if (here) {
    for (const d of aboard) out.push(['Deploy drone', 'device ' + d.device_code + ' deploy']);
    const ready = drones.filter(d => d.location === place && !d.stowed_in_device_code), demand = Object.keys(missing).length ? missing : { structural: 1 };
    for (const m of M.distribute(ready, demand, here.belt.resources)) out.push([m.from ? 'Retarget from ' + m.from : 'Put idle drone to work', 'device ' + m.d.device_code + ' ' + (m.from ? 'retarget' : 'start_mining') + ' \'{"resource_type":"' + m.to + '"}\'']);
  } else if (belt.length && aboard.length && !rep.printing) {
    const worth = g => M.RES.reduce((a, r) => a + (M.LEVEL[g.belt.resources[r]] || 0), 0);
    const g = belt.slice().sort((a, b) => worth(b) - worth(a))[0]; out.push(['Travel to the richest belt', 'travel ' + code + ' ' + g.code]);
  }
  return out;
}
const KIND_NAME = { devices: 'device lists', replicant: 'replicants', supplies: 'stock', place: 'places', system: 'star maps', stars: 'star lists', boards: 'leaderboards', simulation: 'simulation', tutorial: 'tutorials', graduated: 'tutorials' }; // what costs most comes first
const asked = r => r.total + ' requests in the last hour' + (r.total ? ' (' + Object.entries(r.kinds).slice(0, 5).map(([k, n]) => n + ' ' + (KIND_NAME[k] || k)).join(', ') + ')' : '');
export function summaryText(L, S) {
  const now = S.now(), z = [], ms = t => Date.parse(t) - now;
  z.push('# Status ' + new Date(now).toLocaleString('en-GB', { timeZone: L.account.timezone }), '', (S.outage() ? 'The game server is not available, this is the last known state. Next try in ' + duration(S.outage().wait) : S.live ? 'Event stream live' : 'Event stream not connected') + ', ' + asked(S.requests()) + '. XP ' + (L.account.experience_points_total || 0) + ', unread messages ' + (L.account.unread_message_count || 0) + '.');
  if (L.tutorial) { const s = L.tutorial.steps || [], j = s.find(x => x.current); z.push('', 'Tutorial ' + L.tutorial.name + ': ' + s.filter(x => x.completed).length + ' of ' + s.length + (j ? ', now ' + j.key : '')); }
  for (const E of L.units) {
    const { rep, devices, system, code } = E, place = rep.location, stock = L.inv[place] || {}, rate = place && M.rates(L.history, place);
    z.push('', '## ' + rep.name + ' (' + code + ')', '');
    z.push('- Location: ' + (rep.travel ? 'travelling to ' + rep.travel.destination + ', ' + duration(ms(rep.travel.arrives_at)) : 'at ' + place) + (rep.printing ? '; printing ' + rep.printing.device_type + ', ' + duration(ms(rep.printing.completes_at)) : E.isPrinting ? '; printer idle' : '; lives in ' + M.typeName(E.host.device_type) + ' ' + E.host.device_code + ', no printer') + ((rep.print_queue || []).length ? '; print queue ' + rep.print_queue.map(q => q.device_type).join(', ') : ''));
    z.push('- System ' + (E.star || 'none') + ': ' + (system ? M.stations(system).slice(1).map(s => s.code.slice(E.star.length + 1) + ' ' + (s.belt ? 'belt (' + M.RES.map(r => r.slice(0, 4) + ' ' + s.belt.resources[r]).join(', ') + ')' : (s.kind === 'planet' ? '(planet, ' + s.type + ')' : s.type) + (s.hz ? ', habitable zone' : '') + (s.salvage ? ', salvage' : ''))).join('; ') + (system.life_detected ? '. Life detected' : '') : 'not scanned'));
    const g = {}; for (const d of devices) { const k = d.device_type + ' ' + (d.stowed_in_device_code ? 'on board' : d.travel ? 'travelling to ' + d.travel.destination : d.mining ? 'mining ' + d.mining.resource_type + ' at ' + d.location : d.status + ' at ' + d.location); (g[k] = g[k] || []).push(d.device_code); }
    z.push('- Devices: ' + (Object.entries(g).map(([k, c]) => c.length + ' ' + k + ' [' + c.join(' ') + ']').join('; ') || 'none of its own'));
    if (rate && M.RES.some(r => rate[r] > .05)) z.push('- Mining rate per minute: ' + M.RES.filter(r => rate[r] > .05).map(r => r + ' ' + n1(rate[r])).join(', '));
    const buildable = L.plans.map(b => { const f = M.shortfall(b.resources, stock), k = Object.keys(f), e = k.length ? M.eta(f, rate) : 0; return { b, f, k, e }; }).sort((a, b) => a.k.length - b.k.length);
    z.push('- Printable: ' + (buildable.filter(x => !x.k.length).map(x => x.b.device_type).join(', ') || 'nothing'));
    const goalRow = buildable.find(x => x.b.device_type === L.goal); if (goalRow && inPrint(E, L.goal)) z.push('- Goal ' + L.goal + ': being printed'); else if (goalRow && goalRow.k.length) z.push('- Goal ' + L.goal + ': missing ' + amounts(goalRow.f) + (goalRow.e !== null ? '; ready in about ' + duration(goalRow.e * MIN) : '; time not measurable yet'));
    const v = suggestions(L, E); if (v.length) z.push('', 'Possible moves (node control.js …):', '', ...v.slice(0, 8).map(([t, c]) => '- ' + t + ': `' + c + '`'));
  }
  const storage = Object.entries(L.inv).filter(([, i]) => amounts(i)); z.push('', '## Inventory', '', ...(storage.length ? storage.map(([o, i]) => '- ' + o + ': ' + amounts(i)) : ['None.']));
  z.push('', '## Latest events', '', ...S.d.events.slice(0, 8).map(e => '- ' + String(e.created_at).slice(11, 16) + ' ' + e.event + (e.device_code ? ' ' + e.device_code : '') + (e.location ? ' ' + e.location : '')), '');
  return z.join('\n');
}
