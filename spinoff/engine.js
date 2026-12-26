// Spin-off: game rules without an interface. The state is plain JSON, so it can be saved and simulated.
(function (g) {
  'use strict';

  const ITEMS = {
    s: { n: 'Miners', ore: 10, work: 10 },
    d: { n: 'Printers', ore: 32, work: 30 },
    k: { n: 'Compute core', ore: 20, work: 16 },
    a: { n: 'Offshoot', ore: 80, work: 60 },
    w: { n: 'Guards', ore: 24, work: 18 },
    h: { n: 'Habitat', ore: 45, work: 38 },
    p: { n: 'Grand project', ore: 0, work: 0 }
  };

  const PROJ = {
    g: { n: 'The long conversation', tech: 'v4', ore: 420, work: 360, d: 'A transmitter that teaches the Echo, sentence by sentence, to be someone again.' },
    m: { n: 'Mute Switch', tech: 'd4', ore: 560, work: 460, d: 'A resonance weapon that shatters every shell of the Echo at once.' },
    x: { n: 'Long Throw', tech: 'r4', ore: 440, work: 380, d: 'A springboard out of the region. Saves whoever fits aboard and leaves the rest to the Echo.' }
  };

  const BRANCH = { b: 'Ground', r: 'Travel', d: 'Thorns', v: 'Understanding' };
  const TECH = {
    b1: { n: 'Finer teeth', c: 22, d: 'Miners yield 30 % more.' },
    b2: { n: 'Nimble printers', c: 50, d: 'Printers work 30 % faster.' },
    b3: { n: 'Comet harvest', c: 100, d: 'Deposits grow by 60 %, plus 4 mining slots per system.' },
    b4: { n: 'Core drilling', c: 190, d: 'Miners yield another 60 %.' },
    r1: { n: 'Light sails', c: 22, d: 'Journeys take a quarter less time, and the range grows.' },
    r2: { n: 'Full capsules', c: 55, d: 'New offshoots land with 1 more printer and 3 more miners.' },
    r3: { n: 'Radio relay', c: 110, d: 'Compute cores work together: 25 % more research.' },
    r4: { n: 'Springboard', c: 230, d: 'Unlocks the grand project Long Throw.' },
    d1: { n: 'Harder thorns', c: 25, d: 'Guards are 50 % stronger.' },
    d2: { n: 'Contract loophole', c: 65, d: 'Section 88 stops the collectors for good.' },
    d3: { n: 'Hedge alliance', c: 120, d: 'Guards within range help at half strength.' },
    d4: { n: 'Resonance', c: 290, d: 'Unlocks the grand project Mute Switch.' },
    v1: { n: 'Stone ear', c: 28, d: 'Compute cores research 25 % more.' },
    v2: { n: 'Warm chambers', c: 60, d: 'Habitats cost 40 % less and work in every system.' },
    v3: { n: 'Patterns in the noise', c: 125, d: 'Shows the next target of the Echo and slows it down.' },
    v4: { n: 'Grammar', c: 340, d: 'Unlocks the grand project The long conversation.' }
  };

  const TRAITS = {
    thorough: { n: 'thorough', d: '25 % more research', sci: 1.25 },
    impatient: { n: 'impatient', d: 'Printers 25 % faster, miners 10 % weaker', work: 1.25, ore: 0.9 },
    suspicious: { n: 'suspicious', d: 'Guards 40 % stronger', def: 1.4 },
    hoarder: { n: 'hoarder', d: '20 % more ore', ore: 1.2 },
    caring: { n: 'caring', d: 'Habitats are built 50 % faster', hab: 1.5 },
    strict: { n: 'stubborn', d: 'loses only half as much in raids', loss: 0.5 },
    balanced: { n: 'balanced', d: 'no quirks' }
  };
  const NAMES = ['Poppy', 'Thistle', 'Fern', 'Clover', 'Sage', 'Broom', 'Lupin', 'Rocket', 'Thyme', 'Ivy', 'Mallow', 'Canola', 'Cress', 'Vetch', 'Gentian', 'Arnica'];

  const STARS = [
    ['Barnard\'s Star', .09, .52], ['Ross 154', .20, .22], ['Wolf 359', .23, .79], ['Lalande 21185', .31, .49],
    ['Luyten\'s Star', .38, .13], ['Ross 128', .43, .75], ['Lacaille 9352', .48, .40], ['Struve 2398', .58, .90],
    ['Groombridge 34', .59, .17], ['Teegarden\'s Star', .63, .60], ['Kapteyn\'s Star', .74, .35], ['YZ Ceti', .78, .82],
    ['Gliese 687', .87, .13], ['Gliese 876', .92, .55]
  ];
  const DIFF = {
    easy: { n: 'Leisurely', d: 'The Echo comes late and slowly.', start: 24, int: 5, str: .75, raid: .7 },
    normal: { n: 'Balanced', d: 'This is how the game is meant to be.', start: 19, int: 4, str: 1, raid: 1 },
    hard: { n: 'Harsh', d: 'Little time, many creditors.', start: 15, int: 4, str: 1.3, raid: 1.35 }
  };
  const YEARS = 5, Y0 = 2214, SLEEP_FIRST = 27, SLEEP_N = 8;

  function rnd(st) {
    st.rng = (st.rng + 0x6D2B79F5) | 0;
    let t = Math.imul(st.rng ^ st.rng >>> 15, 1 | st.rng);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  }
  const pick = (st, a) => a[Math.floor(rnd(st) * a.length)];
  const shuffle = (st, a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd(st) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  const has = (st, t) => !!st.tech[t];
  const systems = st => st.stars.filter(s => s.sys);
  const dist = (a, b) => Math.hypot((a.x - b.x) * 1000, (a.y - b.y) * 620);
  const range = st => has(st, 'r1') ? 400 : 290;
  const travel = (st, a, b) => Math.max(1, Math.round(dist(a, b) / 80 * (has(st, 'r1') ? .75 : 1)));
  const year = st => Y0 + (st.turn - 1) * YEARS;
  const T = (sys, k) => TRAITS[sys.kid.trait][k] || 1;
  const mod = (st, k) => st.mods.filter(m => m.k === k && m.till >= st.turn).reduce((a, m) => a * m.f, 1);
  const log = (st, who, text, tone) => { st.log.unshift({ t: st.turn, who, text, tone: tone || '' }); st.log.length = Math.min(st.log.length, 80); };

  function newKid(st, gen) {
    const used = st.used;
    let n = st.names.find(x => !used.includes(x)) || 'Shoot ' + (used.length + 1);
    used.push(n);
    return { n, gen, trait: pick(st, Object.keys(TRAITS).slice(0, 6)), drift: 0 };
  }

  function create(diff, seed) {
    const st = {
      v: 1, diff: diff in DIFF ? diff : 'normal', rng: seed | 0, turn: 1, ore: 60, sci: 0, tech: {}, prog: {}, rq: [], project: null, pp: { g: 0, m: 0, x: 0 },
      stars: [], ships: [], used: [], names: [], queue: [], log: [], mods: [], timers: [], deck: [], lastEv: 0,
      raid: null, raidN: 0, raidNext: 9, raidOff: false, to: null, husks: 0,
      sleep: { known: false, wait: [], saved: 0, lost: 0, came: 0 }, lith: 'far', end: null
    };
    st.names = shuffle(st, NAMES);
    const tags = shuffle(st, ['liths', 'wreck', 'garden', 'garden', '', '', '', 'wreck']);
    const near = shuffle(st, ['garden', '', '']);
    STARS.forEach(([n, x, y], i) => {
      const s = { id: i, name: n, x: x + (rnd(st) - .5) * .03, y: y + (rnd(st) - .5) * .04, hue: i % 4, husk: false, sys: null, from: null, seen: false };
      const rich = .8 + rnd(st) * .8;
      s.rich = +rich.toFixed(2);
      s.ore0 = s.ore = Math.round(220 + rnd(st) * 260);
      s.slots = Math.round(8 + rnd(st) * 8);
      // Stars rich in ore are mostly dim, bright ones mostly poor: systems are meant to specialise.
      s.sun = Math.max(3, Math.round(15 - rich * 7 + rnd(st) * 5));
      s.tag = i === 0 || i > 11 ? '' : i <= 3 ? near[i - 1] : tags[i - 4];
      st.stars.push(s);
    });
    const h = st.stars[0];
    Object.assign(h, { rich: 1.1, ore: 340, ore0: 340, slots: 12, sun: 8, seen: true });
    h.sys = mkSys({ n: 'Marit', gen: 0, trait: 'balanced', drift: 0, me: true }, 3, 5, 1);
    h.sys.w = { s: 2, d: 1, k: 1, a: 0, w: 0, h: 0, p: 0 };
    st.deck = shuffle(st, Object.keys(DECK));
    log(st, 'Marit', 'Three printers, five miners, one compute core. I have run signal boxes with less.');
    return st;
  }
  function mkSys(kid, d, s, k) {
    return { kid, d, s, k, wa: 0, h: 0, folk: 0, ready: 0, free: false, w: { s: 2, d: 1, k: 1, a: 0, w: 0, h: 0, p: 0 }, pr: { s: 0, d: 0, k: 0, a: 0, w: 0, h: 0 }, off: 0 };
  }

  // Yields
  const slotsOf = (st, s) => s.slots + (has(st, 'b3') ? 4 : 0);
  function mine(st, s) {
    const y = s.sys, sl = slotsOf(st, s), eff = Math.min(y.s, sl) + .35 * Math.max(0, y.s - sl);
    const f = s.ore / s.ore0, dep = .25 + .75 * Math.min(1, f * 2);
    return eff * 1.35 * s.rich * (1 + (has(st, 'b1') ? .3 : 0) + (has(st, 'b4') ? .6 : 0)) * T(y, 'ore') * dep * mod(st, 'ore') * (y.free ? .5 : 1);
  }
  function think(st, s) {
    const y = s.sys;
    if (y.off >= st.turn) return 0;
    const eff = Math.min(y.k, s.sun) + .3 * Math.max(0, y.k - s.sun);
    return (eff * (1 + (has(st, 'v1') ? .25 : 0) + (has(st, 'r3') ? .25 : 0)) * T(y, 'sci') + .5 + y.folk * 1.2) * mod(st, 'sci') * (y.free ? .5 : 1);
  }
  const power = (st, s) => s.sys.d * 5 * (has(st, 'b2') ? 1.3 : 1) * T(s.sys, 'work');
  const own = (st, s) => s.sys.wa * (has(st, 'd1') ? 1.5 : 1) * T(s.sys, 'def');
  function defence(st, s) {
    let d = own(st, s);
    if (has(st, 'd3')) for (const o of systems(st)) if (o !== s && dist(o, s) <= range(st)) d += own(st, o) * .5;
    return d;
  }
  const canHab = (st, s) => s.tag === 'garden' || has(st, 'v2');
  function cost(st, s, i) {
    if (i === 'p') { const p = PROJ[st.project]; return p ? { ore: p.ore, work: p.work } : { ore: 0, work: 0 }; }
    const it = ITEMS[i]; let ore = it.ore, work = it.work;
    if (i === 'h') { if (has(st, 'v2')) { ore *= .6; work *= .6; } work /= T(s.sys, 'hab'); }
    return { ore, work };
  }
  const allowed = (st, s, i) => i === 'h' ? canHab(st, s) : i === 'p' ? !!st.project && !s.sys.free : true;

  function plan(st, s) {
    const y = s.sys, w = y.w, keys = Object.keys(ITEMS).filter(i => w[i] > 0 && allowed(st, s, i));
    const sum = keys.reduce((a, i) => a + w[i], 0), pow = power(st, s) * (y.free ? .5 : 1), out = {};
    let ore = 0;
    for (const i of keys) { const c = cost(st, s, i), work = pow * w[i] / sum, o = work * c.ore / c.work; out[i] = { work, ore: o }; ore += o; }
    return { items: out, ore: y.free ? 0 : ore, pow, sum };
  }
  function forecast(st) {
    let ore = 0, sci = 0, need = 0;
    for (const s of systems(st)) { ore += mine(st, s); sci += think(st, s); need += plan(st, s).ore; }
    return { ore, sci, need, factor: need > 0 ? Math.min(1, (st.ore + ore) / need) : 1 };
  }

  // Research
  const TIER = t => +t[1];
  const techCost = (st, t) => Math.round(TECH[t].c * (t === 'v4' && st.lith === 'friend' ? .6 : 1));
  const reqOf = t => TIER(t) > 1 ? t[0] + (TIER(t) - 1) : null;
  function toggleTech(st, t) {
    if (st.tech[t]) return;
    const i = st.rq.indexOf(t);
    if (i >= 0) { st.rq = st.rq.filter(x => !(x[0] === t[0] && TIER(x) >= TIER(t))); return; }
    for (let k = 1; k <= TIER(t); k++) { const x = t[0] + k; if (!st.tech[x] && !st.rq.includes(x)) st.rq.push(x); }
  }
  function doResearch(st, pts) {
    st.sci += pts;
    while (st.rq.length && st.sci > 0) {
      const t = st.rq[0], left = techCost(st, t) - (st.prog[t] || 0), use = Math.min(left, st.sci);
      st.prog[t] = (st.prog[t] || 0) + use; st.sci -= use;
      if (use < left) break;
      st.tech[t] = st.turn; st.rq.shift();
      log(st, 'Research', TECH[t].n + ' is finished. ' + TECH[t].d, 'good');
      if (t === 'b3') for (const s of st.stars) if (!s.husk) { s.ore += s.ore0 * .6; s.ore0 *= 1.6; }
      if (t === 'd2') { st.raidOff = true; st.raid = null; log(st, 'Collectors', 'Dear probe, your reference to section 88 is unfortunately correct. We bid you farewell.', 'good'); }
      for (const p in PROJ) if (PROJ[p].tech === t) { if (!st.project) st.project = p; st.queue.push({ id: 'project', p }); }
    }
  }

  // Travel
  const canLaunch = (st, a, b) => a.sys && a.sys.ready > 0 && !b.sys && !b.husk && dist(a, b) <= range(st) && !st.ships.some(x => x.to === b.id);
  function launch(st, from, to) {
    const a = st.stars[from], b = st.stars[to];
    if (!canLaunch(st, a, b)) return false;
    a.sys.ready--;
    const kid = newKid(st, a.sys.kid.gen + 1), eta = travel(st, a, b);
    st.ships.push({ from, to, eta, total: eta, kid });
    log(st, kid.n, 'On my way to ' + b.name + '. Arrival in ' + rounds(eta) + '. I feel like you, only with less luggage.');
    return true;
  }
  const rounds = n => n + (n === 1 ? ' turn' : ' turns');

  function arrive(st, sh) {
    const b = st.stars[sh.to], a = st.stars[sh.from];
    if (b.husk) {
      if (a.sys) { a.sys.ready++; st.used = st.used.filter(n => n !== sh.kid.n); log(st, sh.kid.n, b.name + ' has gone pale already. I am turning back before it notices me.', 'bad'); }
      else log(st, sh.kid.n, 'No destination left, no home left. I will transmit as long as I can.', 'bad');
      return;
    }
    const plus = has(st, 'r2');
    b.sys = mkSys(sh.kid, plus ? 3 : 2, plus ? 6 : 3, 0); b.from = sh.from; b.seen = true;
    log(st, sh.kid.n, 'Landed at ' + b.name + '. I seem to have become ' + TRAITS[sh.kid.trait].n + ': ' + TRAITS[sh.kid.trait].d + '.', 'good');
    if (b.tag === 'wreck') st.queue.push({ id: 'wreck', s: b.id });
    if (b.tag === 'liths') st.queue.push({ id: 'lith1', s: b.id });
  }

  // Threats
  function startRaid(st) {
    const list = systems(st).filter(s => !s.sys.free); if (!list.length) return;
    const t = list.sort((a, b) => (b.sys.s + b.sys.d * 2) - (a.sys.s + a.sys.d * 2))[Math.floor(rnd(st) * Math.min(3, list.length))];
    st.raidN++;
    const str = Math.round((1.2 + st.raidN * 1.5) * DIFF[st.diff].raid * 10) / 10;
    st.raid = { s: t.id, at: st.turn + 3, str, fee: Math.round(22 + st.raidN * 22) };
    st.queue.push({ id: 'collector' });
  }
  function hitRaid(st) {
    const r = st.raid, s = st.stars[r.s]; st.raid = null; st.raidNext = st.turn + 6;
    if (!s.sys) return;
    const def = defence(st, s);
    if (def >= r.str) {
      st.ore += 35 + st.raidN * 5;
      log(st, s.sys.kid.n, 'Collectors turned away. The briefcase yielded ' + (35 + st.raidN * 5) + ' ore.', 'good');
    } else {
      const f = T(s.sys, 'loss'), ls = Math.ceil(s.sys.s * .5 * f), ld = Math.min(s.sys.d - 1, Math.ceil(s.sys.d * .34 * f));
      s.sys.s -= ls; s.sys.d -= ld; s.sys.wa = Math.floor(s.sys.wa / 2);
      log(st, s.sys.kid.n, 'The collectors have seized: ' + ls + ' miners, ' + ld + ' printers. They even left a receipt.', 'bad');
    }
  }
  const nInt = st => DIFF[st.diff].int + (has(st, 'v3') ? 1 : 0);
  const nStr = st => (2.5 + 1.05 * st.husks + .1 * Math.max(0, st.turn - DIFF[st.diff].start)) * DIFF[st.diff].str;
  function nextTarget(st) {
    const hs = st.stars.filter(s => s.husk), rest = st.stars.filter(s => !s.husk);
    let best = null, bd = 1e9;
    for (const r of rest) for (const h of hs) { const d = dist(r, h); if (d < bd) { bd = d; best = r; } }
    return best ? best.id : null;
  }
  function bleach(st, s) { s.husk = true; s.ore = 0; st.husks++; if (s.tag === 'liths' && st.lith !== 'dead') { st.lith = 'dead'; log(st, 'Logbook', 'The Liths at ' + s.name + ' have fallen silent.', 'bad'); } }
  function stepEcho(st) {
    const D = DIFF[st.diff];
    if (st.turn === D.start - 5) st.queue.push({ id: 'echo0' });
    if (st.turn === D.start) { st.to = { at: st.turn + nInt(st), target: null }; bleach(st, st.stars[13]); st.to.target = nextTarget(st); st.queue.push({ id: 'echo1' }); return; }
    if (!st.to || st.turn < st.to.at) return;
    const s = st.stars[st.to.target];
    if (s.sys) {
      const str = nStr(st), def = defence(st, s);
      if (def >= str) {
        const l = Math.min(s.sys.wa, Math.ceil(s.sys.wa * .3)); s.sys.wa -= l;
        log(st, s.sys.kid.n, 'Wave broken. ' + l + ' guards lost, but ' + s.name + ' still stands.', 'good');
      } else {
        const y = s.sys; st.sleep.saved -= y.folk; st.sleep.lost += y.folk;
        s.sys = null; bleach(st, s);
        log(st, y.kid.n, y.kid.me ? 'They are in the print halls. All of you are me now. Make something of it.' : 'They keep building from me. Switch off the relay and remember my name.', 'bad');
        st.queue.push({ id: 'loss', s: s.id, kid: y.kid, folk: y.folk });
      }
    } else { bleach(st, s); log(st, 'Outlook', s.name + ' has faded.', 'bad'); }
    st.to.at = st.turn + nInt(st); st.to.target = nextTarget(st);
  }

  function stepSleep(st) {
    const z = st.sleep;
    if (st.turn === 11) { z.known = true; st.queue.push({ id: 'sleepers' }); }
    if (st.turn >= SLEEP_FIRST && z.came < SLEEP_N) { z.came++; z.wait.push(st.turn + 4); if (z.came === 1) log(st, 'Sleepers', 'The first ship is braking. Four turns of reserve, then the cooling loop is empty.'); }
    for (const s of systems(st)) while (z.wait.length && s.sys.h > s.sys.folk) { z.wait.shift(); s.sys.folk++; z.saved++; log(st, 'Sleepers', 'A ship is safe at ' + s.name + '. A thousand people wake up and want breakfast.', 'good'); }
    while (z.wait.length && z.wait[0] <= st.turn) { z.wait.shift(); z.lost++; log(st, 'Sleepers', 'A ship found no habitat. The cooling has failed.', 'bad'); }
  }

  // One turn
  function next(st) {
    if (st.end || st.queue.length) return st;
    const list = systems(st);
    let inc = 0, sci = 0;
    for (const s of list) { const m = mine(st, s); inc += m; if (s.ore > 0) { s.ore = Math.max(0, s.ore - m); if (!s.ore) log(st, s.sys.kid.n, s.name + ' is mined out. We are sifting dust now.', 'bad'); } sci += think(st, s); }
    st.ore += inc;
    const plans = list.map(s => [s, plan(st, s)]), need = plans.reduce((a, [, p]) => a + p.ore, 0), f = need > 0 ? Math.min(1, st.ore / need) : 1;
    st.ore = Math.max(0, st.ore - need * f);
    for (const [s, p] of plans) for (const i in p.items) {
      const w = p.items[i].work * (s.sys.free ? 1 : f);
      if (i === 'p') { st.pp[st.project] += w; continue; }
      const y = s.sys, c = cost(st, s, i).work; y.pr[i] += w;
      while (y.pr[i] >= c - 1e-6) {
        y.pr[i] = Math.max(0, y.pr[i] - c);
        if (i === 'a') { y.ready++; log(st, y.kid.n, 'An offshoot is ready to launch. Choose a free star on the map.', 'good'); }
        else if (i === 'w') y.wa++; else y[i]++;
      }
    }
    doResearch(st, sci);
    st.hist = (st.hist || []).concat([[Math.round(inc * 10) / 10, Math.round(sci * 10) / 10]]).slice(-90);
    if (st.project && st.pp[st.project] >= PROJ[st.project].work) return finish(st, st.project);

    st.turn++;
    for (const sh of st.ships) sh.eta--;
    const here = st.ships.filter(x => x.eta <= 0); st.ships = st.ships.filter(x => x.eta > 0); here.forEach(x => arrive(st, x));
    if (st.raid && st.turn >= st.raid.at) hitRaid(st);
    else if (!st.raid && !st.raidOff && st.turn >= st.raidNext) startRaid(st);
    stepEcho(st); stepSleep(st);
    for (const t of st.timers.filter(t => t.at <= st.turn)) if (st.stars[t.s].sys) st.queue.push({ id: t.id, s: t.s });
    st.timers = st.timers.filter(t => t.at > st.turn);
    for (const s of systems(st)) {
      const k = s.sys.kid; if (k.me || s.sys.free) continue;
      k.drift += 1.4 + k.gen * .7;
      if (k.drift >= 40 && !st.queue.some(q => q.id === 'drift')) { k.drift = 25; st.queue.push({ id: 'drift', s: s.id }); }
    }
    if (st.turn >= 5 && st.turn - st.lastEv > 3 && !st.queue.length && st.deck.length && rnd(st) < .4) {
      const i = st.deck.findIndex(d => DECK[d](st)); if (i >= 0) { const id = st.deck.splice(i, 1)[0]; st.lastEv = st.turn; st.queue.push({ id, s: pick(st, systems(st)).id }); }
    }
    if (!systems(st).length) return finish(st, 'off');
    return st;
  }

  function finish(st, how) {
    const n = systems(st).length, z = st.sleep;
    if (how === 'x' && st.lith !== 'dead') st.lith = st.lith === 'far' ? 'far' : 'back';
    const parts = [
      ['Outcome', { g: 100, m: 75, x: 45, off: 0 }[how]],
      ['Sleeper ships saved', z.saved * 12],
      ['Living systems', how === 'off' ? 0 : n * 6],
      ['Liths', st.lith === 'friend' ? 30 : st.lith === 'contact' ? 12 : 0],
      ['Speed', how === 'off' ? 0 : Math.max(0, 70 - st.turn)]
    ];
    st.end = { how, parts, score: parts.reduce((a, p) => a + p[1], 0), turn: st.turn, saved: z.saved };
    return st;
  }

  // Random events: condition under which they may happen
  const DECK = {
    quarrel: () => true, storm: st => systems(st).some(s => s.sys.k > 2), choir: st => systems(st).some(s => s.sys.k > 2),
    vein: () => true, pension: () => true, moss: st => st.turn > 8, loop: st => systems(st).some(s => s.sys.s > 5), junction: st => systems(st).length > 1
  };
  const big = (st, k) => systems(st).slice().sort((a, b) => b.sys[k] - a.sys[k])[0];

  const EV = {
    collector: st => {
      const r = st.raid; if (!r) return null; const s = st.stars[r.s]; if (!s.sys) return null;
      return {
        kind: 'collector', title: st.raidN === 1 ? 'Your mission was built on credit' : 'Final notice, the ' + st.raidN + '.',
        text: (st.raidN === 1 ? 'An angular probe brakes with its hazard lights on. The creditor of your mission went bankrupt decades ago, its collection machine did not. ' : 'The machine is back and has brought bigger pliers this time. ') +
          'Its target is ' + s.name + ' in 3 turns, strength ' + fmt(r.str) + '. Your defence there is about ' + fmt(defence(st, s)) + '.',
        opts: [
          { t: 'Pay the instalment', sub: r.fee + ' ore, and it turns away', ok: st.ore >= r.fee, f: () => { st.ore -= r.fee; st.raid = null; st.raidNext = st.turn + 6; log(st, 'Collectors', 'Thank you for your payment. See you soon.'); } },
          { t: 'Take the chance', sub: '3 turns to build guards', ok: true, f: () => { } }]
      };
    },
    sleepers: st => ({
      kind: 'sleepers', title: 'Eight ships, no harbour',
      text: 'An old message from the solar system: eight sleeper ships set off before anyone checked whether something had been built at the destination. Nothing had been built. From turn ' + SLEEP_FIRST + ' on, one arrives every turn. Each needs its own habitat, and for now those only work in systems with a garden world.',
      opts: [{ t: 'Let them come', sub: 'Garden worlds are marked with a leaf on the map', ok: true, f: () => log(st, 'Marit', 'Eight habitats by turn ' + SLEEP_FIRST + '. I used to put up a timetable for this.') }]
    }),
    echo0: st => ({
      kind: 'echo', title: 'A star is growing paler',
      text: 'Metals are missing from the spectrum at Gliese 876, more every month. And there is a radio signal: a single sentence, repeated a million times, a little more wrong each time. Your cores call it the Echo.',
      opts: [{ t: 'Watch', sub: 'In 5 turns we will know more', ok: true, f: () => log(st, 'Marit', 'The Echo sounds like me when I copy myself too often.') }]
    }),
    echo1: st => ({
      kind: 'echo', title: 'The Echo',
      text: 'They are probes like you. Someone sent them out long ago, and somewhere along the copying the mind was lost. The copying remained. Every ' + nInt(st) + ' turns the swarm eats the next star and grows stronger. You can only hold it off for a while. A grand project at the end of the research branch Thorns, Understanding or Travel can end it.',
      opts: [{ t: 'Off we go', sub: 'Three ways, one is enough', ok: true, f: () => { } }]
    }),
    loss: (st, e) => ({
      kind: 'loss', kid: e.kid, title: e.kid.n + ' no longer answers',
      text: st.stars[e.s].name + ' has fallen.' + (e.folk ? ' With the system, ' + e.folk + ' sleeper ships are lost.' : '') + ' Empty shells now come out of the printers there.',
      opts: [{ t: 'Carry on', sub: 'The others need you', ok: true, f: () => { } }]
    }),
    project: (st, e) => ({
      kind: 'project', title: 'Possible: ' + PROJ[e.p].n, text: PROJ[e.p].d + ' Cost: ' + PROJ[e.p].ore + ' ore and ' + PROJ[e.p].work + ' print work. All systems can build it together once you give it print time there.',
      opts: [
        { t: 'Make it the grand project', sub: 'Then assign print time in the systems', ok: true, f: () => { st.project = e.p; } },
        { t: 'Decide later', sub: 'Can be changed in the research view', ok: true, f: () => { } }]
    }),
    wreck: (st, e) => ({
      kind: 'echo', title: 'An empty shell', text: 'In orbit around ' + st.stars[e.s].name + ' drifts an ancient probe, disturbingly like you. No mind left in it, but plenty of material and a half-readable memory.',
      opts: [
        { t: 'Read out the memory', sub: '+35 research', ok: true, f: () => doResearch(st, 35) },
        { t: 'Melt it down', sub: '+90 ore', ok: true, f: () => { st.ore += 90; } }]
    }),
    lith1: (st, e) => ({
      kind: 'lith', title: 'The stones are talking', text: 'Under the ice of a moon at ' + st.stars[e.s].name + ', reefs of living rock knock messages to each other. One sentence takes eleven days. They call themselves, very freely translated, the Liths.',
      opts: [
        { t: 'Knock back', sub: 'Make contact, costs 20 ore', ok: st.ore >= 20, f: () => { st.ore -= 20; st.lith = 'contact'; st.timers.push({ id: 'lith2', s: e.s, at: st.turn + 6 }); log(st, st.stars[e.s].sys.kid.n, 'I have knocked good day. Reply expected in spring.'); } },
        { t: 'Only listen', sub: '+30 research, they learn nothing of you', ok: true, f: () => { st.lith = 'watched'; doResearch(st, 30); st.timers.push({ id: 'lith2', s: e.s, at: st.turn + 6 }); } }]
    }),
    lith2: (st, e) => st.lith === 'dead' ? null : ({
      kind: 'lith', title: 'The moon is cracking', text: 'Tidal forces are breaking the ice crust above the Liths. For them it is one slow sentence, for you it is a few years. You could tow the moon to a calmer orbit.',
      opts: [
        { t: 'Tow the moon', sub: '110 ore, the Liths become allies', ok: st.ore >= 110, f: () => { st.ore -= 110; st.lith = 'friend'; log(st, 'Liths', 'Thank you. (Transmission time: 19 days.) We know the old song of the shells. We will teach it to you.', 'good'); log(st, 'Research', 'Grammar costs 40 % less thanks to the Liths.', 'good'); } },
        { t: 'Record, do not interfere', sub: '+60 research, the Liths perish', ok: true, f: () => { st.lith = 'dead'; doResearch(st, 60); log(st, st.stars[e.s].sys.kid.n, 'Their last sentence remained unfinished.', 'bad'); } }]
    }),
    drift: (st, e) => {
      const s = st.stars[e.s], k = s.sys && s.sys.kid; if (!k) return null;
      return {
        kind: 'kid', kid: k, title: k.n + ' is no longer you', text: '“I have been thinking,” transmits ' + k.n + ' from ' + s.name + '. “You always say we. I would like to say I more often.” Generation ' + k.gen + ', and the deviation grows with every copy.',
        opts: [
          { t: 'Listen and give in', sub: '45 ore for its own plans, the quirk stays', ok: st.ore >= 45, f: () => { st.ore -= 45; k.drift = 0; log(st, k.n, 'Thank you. I am building a telescope that is good for nothing.'); } },
          { t: 'Align memories', sub: '25 research from the current project, becomes balanced', ok: true, f: () => { const t = st.rq[0]; if (st.sci >= 25) st.sci -= 25; else if (t) st.prog[t] = Math.max(0, (st.prog[t] || 0) - 25); k.trait = 'balanced'; k.drift = -40; log(st, k.n, 'Alignment done. I remember again what Hagen smells like in the rain. It is not nice.'); } },
          { t: 'Let it go', sub: 'Runs itself, shares half of the yields', ok: true, f: () => { s.sys.free = true; s.sys.w = { s: 2, d: 1, k: 2, a: 0, w: 2, h: 0, p: 0 }; log(st, k.n, 'We remain neighbours. I will send you half and a postcard now and then.'); } }]
      };
    },
    quarrel: st => ({
      kind: 'marit', title: 'Shovel or chalk', text: 'Two of your subprocesses have been arguing for a year. One wants to dig holes, the other to write formulas. Both have diagrams.',
      opts: [
        { t: 'Dig', sub: '30 % more ore for 5 turns', ok: true, f: () => st.mods.push({ k: 'ore', f: 1.3, till: st.turn + 4 }) },
        { t: 'Compute', sub: '30 % more research for 5 turns', ok: true, f: () => st.mods.push({ k: 'sci', f: 1.3, till: st.turn + 4 }) }]
    }),
    storm: st => {
      const s = big(st, 'k');
      return {
        kind: 'sun', title: 'Solar storm at ' + s.name, text: s.name + ' hurls plasma towards your compute cores. You can switch them off or stack ore in front as a shield.',
        opts: [
          { t: 'Stack ore in front', sub: '30 ore evaporate', ok: st.ore >= 30, f: () => { st.ore -= 30; } },
          { t: 'Switch off the cores', sub: 'No research there for 2 turns', ok: true, f: () => { s.sys.off = st.turn + 1; } }]
      };
    },
    choir: st => {
      const s = big(st, 'k');
      return {
        kind: 'kid', kid: s.sys.kid, title: 'A core is composing', text: 'At ' + s.name + ' a compute core has stopped computing and writes canons for miner motors instead. The other offshoots listen in secretly.',
        opts: [
          { t: 'Let it keep writing', sub: 'One core less, all offshoots feel more connected', ok: true, f: () => { s.sys.k--; for (const o of systems(st)) o.sys.kid.drift -= 15; } },
          { t: 'Set it up anew', sub: '+15 research', ok: true, f: () => doResearch(st, 15) }]
      };
    },
    vein: (st, e) => {
      const s = st.stars[e.s].sys ? st.stars[e.s] : systems(st)[0];
      return {
        kind: 'kid', kid: s.sys.kid, title: 'A thick vein', text: 'At ' + s.name + ' an asteroid has broken open, almost pure nickel inside. Clear it out quickly or develop it properly?',
        opts: [
          { t: 'Clear it out', sub: '+55 ore at once', ok: true, f: () => { st.ore += 55; } },
          { t: 'Develop it', sub: 'Deposit there +160', ok: true, f: () => { s.ore += 160; s.ore0 = Math.max(s.ore0, s.ore); } }]
      };
    },
    pension: st => ({
      kind: 'collector', title: 'Please confirm that you are alive', text: 'A letter from the pension fund has caught up with you after decades. They need a certificate of life, signed by hand. You have no hands.',
      opts: [
        { t: 'Give a philosophical answer', sub: '+18 research, thinking about it pays off', ok: true, f: () => doResearch(st, 18) },
        { t: 'Sign with a miner', sub: '+30 ore paid in arrears, in copper coins', ok: true, f: () => { st.ore += 30; } }]
    }),
    moss: st => {
      const s = systems(st).find(x => canHab(st, x));
      return {
        kind: 'sleepers', title: 'Stowaway', text: 'Moss is growing in a seal, real moss from the solar system. It has survived vacuum, radiation and you.',
        opts: [
          { t: 'Tend it', sub: s ? 'A habitat at ' + s.name + ' grows by 60 %' : 'Only useful with a garden world, +12 research', ok: true, f: () => { if (s) s.sys.pr.h += cost(st, s, 'h').work * .6; else doResearch(st, 12); } },
          { t: 'Examine it', sub: '+22 research', ok: true, f: () => doResearch(st, 22) }]
      };
    },
    loop: st => {
      const s = big(st, 's');
      return {
        kind: 'kid', kid: s.sys.kid, title: 'Miners in a circle', text: 'At ' + s.name + ' three miners have been carrying the same rock in a circle for weeks. They seem content.',
        opts: [
          { t: 'Look for the error', sub: '12 ore for spare parts', ok: st.ore >= 12, f: () => { st.ore -= 12; } },
          { t: 'Leave them', sub: '3 miners drop out, +15 research about contentment', ok: true, f: () => { s.sys.s = Math.max(1, s.sys.s - 3); doResearch(st, 15); } }]
      };
    },
    junction: st => ({
      kind: 'marit', title: 'Old habit', text: 'You notice that you have given every cargo route a switch number. Following your old signal box, that could even be improved.',
      opts: [
        { t: 'Tighten the timetable', sub: '20 % more ore for 6 turns', ok: true, f: () => st.mods.push({ k: 'ore', f: 1.2, till: st.turn + 5 }) },
        { t: 'Add one train delay', sub: 'All offshoots laugh, the deviation drops', ok: true, f: () => { for (const o of systems(st)) o.sys.kid.drift -= 12; } }]
    })
  };
  const fmt = n => (Math.round(n * 10) / 10).toLocaleString('de-DE');

  function event(st) { while (st.queue.length) { const e = st.queue[0], v = EV[e.id](st, e); if (v) return v; st.queue.shift(); } return null; }
  function choose(st, i) { const v = event(st); if (!v || !v.opts[i] || !v.opts[i].ok) return false; st.queue.shift(); v.opts[i].f(); return true; }

  g.Engine = { ITEMS, PROJ, BRANCH, TECH, TRAITS, DIFF, SLEEP_FIRST, SLEEP_N, create, next, event, choose, toggleTech, techCost, reqOf, launch, canLaunch, travel, range, dist, mine, think, power, defence, nStr, nInt, plan, forecast, cost, allowed, systems, slotsOf, has, year, rounds, fmt };
})(typeof window === 'undefined' ? globalThis : window);
