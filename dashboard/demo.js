// Übungsbetrieb ohne Konto: bildet die dokumentierten Antwortformate im Speicher nach. Alle Namen und Zahlen sind erfunden.
import { ApiError } from './api.js';

const SPEED = 6;
const iso = t => new Date(t).toISOString();
const hex = () => Math.floor(Math.random() * 0xffffffff).toString(16).toUpperCase().padStart(8, '0');

export function createDemo({ onUnread } = {}) {
  const S = 'HAWTHORN', B = S + '-BELT-1', me = 'D3M00001', ship = 'D3M0C0DE';
  let scanned = false, sink = null, id = 1, xp = 40;
  const stock = { [B]: { structural: 60, conductive: 15, silicates: 25, carbon: 20, volatiles: 0, rares: 0 }, [S + '-2']: { structural: 40, rares: 12 } };
  const rep = { loc: S + '-KUIPER', travel: null, print: null, queue: [] };
  const feat = { mining_drone: ['cruise', 'mine', 'stow'], survey_drone: ['cruise', 'survey', 'stow'], transport_drone: ['cruise', 'transport', 'stow'], ftl_beacon: ['stow', 'relay'], empty_replicant_matrix: ['stow'] };
  const dev = (type, x = {}) => ({ device_code: hex(), device_type: type, features: feat[type] || [], status: 'stowed', location: null, stowed_in_device_code: ship, operational_capacity: 100, tags: [], ...x });
  const every = ['change_owner', 'deactivate', 'decommission', 'deploy', 'recall', 'retarget', 'start_mining', 'stow', 'travel']; // wie der echte Server: auch für verstaute Drohnen
  const devs = [dev('vessel', { device_code: ship, status: 'idle', stowed_in_device_code: null }), dev('replicant_matrix'), dev('mining_drone'), dev('mining_drone'), dev('mining_drone'), dev('survey_drone')];
  const belt = { structural: 'high', conductive: 'moderate', silicates: 'moderate', carbon: 'low', volatiles: 'low', rares: 'scarce' };
  const lvl = { scarce: .4, low: .8, moderate: 1.3, high: 2, rich: 2.6 };
  const bps = [
    ['mining_drone', 180, { structural: 100, conductive: 50, silicates: 25, carbon: 25 }, 'Mines resources in asteroid belts.'],
    ['survey_drone', 240, { structural: 70, conductive: 80, silicates: 40, rares: 10 }, 'Surveys planets, moons and belts in detail.'],
    ['transport_drone', 260, { structural: 150, conductive: 40, carbon: 60 }, 'Moves resources between locations.'],
    ['ftl_beacon', 420, { structural: 60, conductive: 140, silicates: 90, rares: 30 }, 'Keeps a system in communication range.'],
    ['empty_replicant_matrix', 900, { structural: 120, conductive: 260, silicates: 220, volatiles: 80, rares: 90 }, 'Empty storage for a copy of yourself.']
  ].map(([device_type, print_time, resources, short_description]) => ({ device_type, print_time, resources, short_description, features: feat[device_type] }));
  const sys = {
    star: { designation: S, name: null, spectral_type: 'K3', color: 'Orange', temperature_k: 4730, habitable_zone: { inner_au: .55, outer_au: 1.1 } },
    asteroid_belt: { present: true, belts: [{ designation: B, density: 'moderate', inner_radius_au: 1.5, outer_radius_au: 1.9, resources: belt }] },
    planets: [
      { designation: S + '-1', type: 'Lava', orbital_distance_au: .21, moon_count: 0, in_habitable_zone: false },
      { designation: S + '-2', type: 'Ocean World', orbital_distance_au: .82, moon_count: 2, in_habitable_zone: true, salvage: [{}] },
      { designation: S + '-3', type: 'Gas Giant', orbital_distance_au: 4.6, moon_count: 31, in_habitable_zone: false },
      { designation: S + '-4', type: 'Frozen', orbital_distance_au: 11.3, moon_count: 1, in_habitable_zone: false }],
    outer_system: { kuiper: { designation: S + '-KUIPER', distance_au: 34 }, oort: { designation: S + '-OORT', distance_au: 2100 } },
    system_tags: [], life_detected: false
  };
  const steps = [
    ['scan', 'Scan your starting system.', () => scanned], ['belt', 'Travel to the asteroid belt.', () => rep.loc === B],
    ['mine', 'Deploy a mining drone and start mining.', () => devs.some(d => d.mining)], ['print', 'Print another mining drone.', () => devs.filter(d => d.device_type === 'mining_drone').length > 3]];
  const done = new Set();
  const msgs = [{ id: 1, title: 'Welcome to practice mode', body: 'Everything runs six times as fast here, and nothing reaches the game server.', is_read: false, created_at: iso(Date.now()) }];
  const log = [];
  const fire = (event, payload, device) => {
    const e = { id: String(id++), version: 1, category: event.split('.')[0], event, device_code: device && device.device_code, device_type: device && device.device_type, star: S, payload, created_at: iso(Date.now()) };
    log.unshift(e); log.length = Math.min(log.length, 60); if (sink) sink(e);
  };
  const need = (ok, msg, code = 400) => { if (!ok) throw new ApiError(code, msg); };
  const order = [S, S + '-1', S + '-2', B, S + '-3', S + '-4', S + '-KUIPER', S + '-OORT'];
  const at = l => order.findIndex(o => l === o || (o !== S && l.startsWith(o + '-')));
  const dur = (a, b) => 10 + Math.abs(at(a) - at(b)) * 9;
  const trip = (from, to) => { const s = dur(from, to), t = Date.now(); return { type: 'cruise', origin: from, destination: to, departed_at: iso(t), arrives_at: iso(t + s * 1000 / SPEED * 2), t1: t + s * 1000 / SPEED * 2, total_time_seconds: s }; };

  const timer = setInterval(() => {
    const now = Date.now();
    if (rep.travel && now >= rep.travel.t1) { rep.loc = rep.travel.destination; rep.travel = null; fire('travel.arrived', { destination: rep.loc }); }
    for (const d of devs) {
      if (d.travel && now >= d.travel.t1) { d.location = d.travel.destination; d.travel = null; d.status = 'idle'; fire('travel.arrived', { destination: d.location }, d); }
      if (d.scan && now >= d.scan.t1) { d.scan = null; d.status = 'idle'; xp += 10; fire('scan.completed', { target: d.location }, d); }
      if (d.mining) { d.acc = (d.acc || 0) + lvl[belt[d.mining.resource_type]] * SPEED / 9; if (d.acc >= 5) { const q = Math.floor(d.acc); d.acc -= q; const s = stock[d.location] = stock[d.location] || {}; s[d.mining.resource_type] = (s[d.mining.resource_type] || 0) + q; } }
    }
    if (rep.print && now >= rep.print.t1) { const d = dev(rep.print.device_type, { status: 'idle', stowed_in_device_code: null, location: rep.loc }); devs.push(d); rep.print = null; xp += 25; fire('print.completed', { device_type: d.device_type }, d); }
    if (!rep.print && rep.queue.length && !rep.travel) {
      const b = bps.find(x => x.device_type === rep.queue[0].device_type), s = stock[rep.loc] || {};
      if (Object.entries(b.resources).every(([r, n]) => (s[r] || 0) >= n)) { for (const r in b.resources) s[r] -= b.resources[r]; rep.queue.shift(); rep.print = { device_type: b.device_type, started_at: iso(now), t1: now + b.print_time * 1000 / SPEED, completes_at: iso(now + b.print_time * 1000 / SPEED) }; fire('print.started', { device_type: b.device_type }); }
    }
    for (const [k, , f] of steps) if (!done.has(k) && f()) { done.add(k); fire('experience.gained', { amount: 10 }); }
  }, 1000);

  const pub = d => ({ ...d, acc: undefined, t1: undefined, location: d.device_code === ship ? (rep.travel ? null : rep.loc) : d.location, available_commands: d.device_type === 'mining_drone' ? every : d.device_type === 'replicant_matrix' ? ['change_owner', 'deactivate', 'deploy', 'replicate', 'stow'] : cmds(d) });
  const cmds = d => !feat[d.device_type] ? ['deactivate'] : d.stowed_in_device_code ? ['deploy'] : d.travel ? ['deactivate'] : [...(feat[d.device_type].includes('mine') ? (d.mining ? ['retarget', 'start_mining'] : ['start_mining']) : []), ...(feat[d.device_type].includes('survey') ? ['scan'] : []), ...(feat[d.device_type].includes('cruise') ? ['travel', 'recall'] : []), 'stow', 'deactivate'];
  const locs = () => Object.entries(stock).map(([location, s]) => ({ location, items: Object.entries(s).filter(([, q]) => q > 0).map(([resource_type, quantity]) => ({ resource_type, quantity })) }));

  function command(d, b) {
    need(cmds(d).includes(b.command), 'Command ' + b.command + ' is not available right now');
    if (b.command === 'deploy') { need(!rep.travel, 'Not possible while travelling'); d.stowed_in_device_code = null; d.location = rep.loc; d.status = 'idle'; fire('device.deployed', {}, d); }
    if (b.command === 'start_mining' || b.command === 'retarget') { need(belt[b.resource_type], 'Unknown resource'); need(d.location === B, 'There is nothing to mine here'); d.mining = { belt: B, resource_type: b.resource_type, started_at: iso(Date.now()) }; d.status = 'mining'; fire('mining.started', { resource_type: b.resource_type, site: B }, d); }
    if (b.command === 'scan') { const t = Date.now(); d.scan = { target: d.location, started_at: iso(t), completes_at: iso(t + 15000), t1: t + 15000 }; d.status = 'scanning'; }
    if (b.command === 'travel') { need(at(b.destination || '') >= 0, 'Unknown destination'); d.mining = null; d.travel = trip(d.location, b.destination); d.status = 'travelling'; fire('travel.departed', { destination: b.destination }, d); }
    if (b.command === 'stow' || b.command === 'recall') { need(d.location === rep.loc || b.command === 'recall', 'The vessel is not here'); d.mining = d.travel = d.scan = null; d.location = null; d.stowed_in_device_code = ship; d.status = 'stowed'; fire('device.stowed', {}, d); }
    if (b.command === 'deactivate') { d.mining = d.travel = d.scan = null; d.status = 'idle'; }
    return { status: d.status, device_code: d.device_code };
  }

  function route(method, path, body) {
    const [p, qs] = path.split('?'), q = new URLSearchParams(qs), a = p.split('/').slice(1);
    if (p === '/accounts/me') return { name: 'Practice account', experience_points_total: xp, unread_message_count: msgs.filter(m => !m.is_read).length, replicants: [{ replicant_code: me, name: 'Thistle-1', current_star: S, current_location: rep.loc, hosted_device_code: ship, experience_points: xp }] };
    if (p === '/blueprints') return { blueprints: bps };
    if (p === '/inventory') return { locations: locs(), next_cursor: null };
    if (p === '/devices') return { devices: devs.map(pub), next_cursor: null };
    if (p === '/events') return { events: log.slice(0, 40), next_cursor: null };
    if (p === '/messages') return { messages: msgs, unread_message_count: msgs.filter(m => !m.is_read).length };
    if (p === '/messages/read') { msgs.forEach(m => { m.is_read = true; }); if (onUnread) onUnread(0); return { status: 'ok' }; }
    if (p === '/tutorials') return { graduated: false, tutorials: [{ slug: 'start', name: 'First steps', order: 1, completed: done.size === steps.length, current_step: done.size + 1, total_steps: steps.length, available: true }] };
    if (a[0] === 'tutorials') return { slug: 'start', name: 'First steps', steps: steps.map(([key, description], i) => ({ key, description, completed: done.has(key), current: i === steps.findIndex(s => !done.has(s[0])) })) };
    if (a[0] === 'locations') {
      if (a[2] === 'inventory') return { star: S, locations: locs().filter(l => l.location === a[1]) };
      if (a[1] === S) { need(scanned, 'System not scanned yet', 404); return { location_type: 'star', ...sys }; }
      const pl = sys.planets.find(x => x.designation === a[1]);
      return { location: a[1], location_type: pl ? 'planet' : 'belt', ...(pl ? { planet: { ...pl, surface_temp_c: { 1: 910, 2: 14, 3: -120, 4: -190 }[a[1].slice(-1)] } } : a[1] === B ? { belt: sys.asteroid_belt.belts[0] } : {}), devices: [], resource_sites: a[1] === B ? [{ designation: B + '-SITE-0', name: 'Primary Site', resources_remaining_pct: { structural: 92, conductive: 97, silicates: 99, carbon: 100, volatiles: 100, rares: 100 } }] : [] };
    }
    if (a[0] === 'devices') { const d = devs.find(x => x.device_code === a[1]); need(d, 'Device not found', 404); return method === 'POST' ? command(d, body) : pub(d); }
    if (a[0] === 'replicants') {
      need(a[1] === me, 'Not your replicant', 403);
      if (!a[2]) return { replicant_code: me, name: 'Thistle-1', hosted_device_code: ship, status: rep.travel ? 'travelling' : rep.print ? 'printing' : 'stationary', experience_points: xp, location: rep.travel ? null : rep.loc, travel: rep.travel, printing: rep.print, print_queue: rep.queue, stowed_devices: devs.filter(d => d.stowed_in_device_code).map(d => ({ device_code: d.device_code, device_type: d.device_type })) };
      if (a[2] === 'scan') { scanned = true; fire('scan.completed', { target: S }); return sys; }
      if (a[2] === 'travel') {
        if (method === 'DELETE') { need(rep.travel, 'No active travel'); rep.loc = rep.travel.origin; rep.travel = null; return { status: 'cancelled', returning_to: rep.loc }; }
        const fern = { GOLDCREST: [4.1, 340], MAGNOLIA: [6.7, 520], JUNIPER: [8.2, 610] }[body.destination];
        if (fern && body.dry_run) return { status: 'preview', total_time_seconds: fern[1], total_distance_ly: fern[0], route: [{ leg: 1, type: 'surge' }] };
        need(at(body.destination || '') >= 0, 'Practice mode only has this one system'); need(!rep.travel, 'Already travelling'); const t = trip(rep.loc, body.destination);
        if (body.dry_run) return { status: 'preview', final_destination: body.destination, total_time_seconds: t.total_time_seconds, route: [{ leg: 1, type: 'cruise', from: rep.loc, to: body.destination, time_seconds: t.total_time_seconds }] };
        rep.travel = t; fire('travel.departed', { destination: body.destination }); return { status: 'travel_initiated', ...t };
      }
      if (a[2] === 'print') {
        if (body.command === 'clear_queue') { rep.queue = []; return { status: 'queue_cleared' }; }
        if (body.command === 'cancel') { need(rep.print, 'Nothing is printing'); const b = bps.find(x => x.device_type === rep.print.device_type), s = stock[rep.loc] = stock[rep.loc] || {}; for (const r in b.resources) s[r] = (s[r] || 0) + b.resources[r]; rep.print = null; return { status: 'cancelled' }; }
        need(bps.some(b => b.device_type === body.device_type), 'Unknown blueprint'); rep.queue.push({ device_type: body.device_type }); return { status: 'enqueued' };
      }
      if (a[2] === 'stars') return { total: 3, stars: [[S, 0, 0, 'orange'], ['GOLDCREST', 4.1, 340, 'red'], ['MAGNOLIA', 6.7, 520, 'yellow'], ['JUNIPER', 8.2, 610, 'white']].map(([designation, distance_from_replicant, estimated_travel_time, color]) => ({ designation, distance_from_replicant, estimated_travel_time, color, estimated_planets: 5, explored: designation === S && scanned })) };
    }
    throw new ApiError(404, 'Not available in practice mode: ' + p + (q.size ? '?' + q : ''));
  }
  const run = (m, p, b) => new Promise((ok, no) => setTimeout(() => { try { ok(structuredClone(route(m, p, b || {}))); } catch (e) { no(e); } }, 40));
  return {
    demo: true, get: p => run('GET', p), post: (p, b) => run('POST', p, b), patch: (p, b) => run('PATCH', p, b), del: p => run('DELETE', p),
    stream(onEvent, onState) { sink = onEvent; onState('live'); return () => { sink = null; clearInterval(timer); }; }
  };
}
