// Ableger: Spielregeln ohne Oberfläche. Zustand ist reines JSON, damit er speicherbar und simulierbar bleibt.
(function (g) {
  'use strict';

  const ITEMS = {
    s: { n: 'Schürfer', ore: 10, work: 10 },
    d: { n: 'Drucker', ore: 32, work: 30 },
    k: { n: 'Rechenkern', ore: 20, work: 16 },
    a: { n: 'Ableger', ore: 80, work: 60 },
    w: { n: 'Wächter', ore: 24, work: 18 },
    h: { n: 'Habitat', ore: 45, work: 38 },
    p: { n: 'Großprojekt', ore: 0, work: 0 }
  };

  const PROJ = {
    g: { n: 'Das lange Gespräch', tech: 'v4', ore: 420, work: 360, d: 'Ein Sender, der dem Nachhall Satz für Satz beibringt, wieder jemand zu sein.' },
    m: { n: 'Stummschalter', tech: 'd4', ore: 560, work: 460, d: 'Eine Resonanzwaffe, die jede Hülle des Nachhalls gleichzeitig zerspringen lässt.' },
    x: { n: 'Weitwurf', tech: 'r4', ore: 440, work: 380, d: 'Ein Sprungbrett aus der Region hinaus. Rettet, wer an Bord passt, und überlässt den Rest dem Nachhall.' }
  };

  const BRANCH = { b: 'Boden', r: 'Reise', d: 'Dornen', v: 'Verstehen' };
  const TECH = {
    b1: { n: 'Feinere Zähne', c: 22, d: 'Schürfer fördern 30 % mehr.' },
    b2: { n: 'Flinke Drucker', c: 50, d: 'Drucker arbeiten 30 % schneller.' },
    b3: { n: 'Kometenernte', c: 100, d: 'Lagerstätten wachsen um 60 %, dazu 4 Abbauplätze je System.' },
    b4: { n: 'Kernbohrung', c: 190, d: 'Schürfer fördern weitere 60 %.' },
    r1: { n: 'Lichtsegel', c: 22, d: 'Reisen dauern ein Viertel kürzer, die Reichweite wächst.' },
    r2: { n: 'Pralle Kapseln', c: 55, d: 'Neue Ableger landen mit 1 Drucker und 3 Schürfern mehr.' },
    r3: { n: 'Funkrelais', c: 110, d: 'Rechenkerne arbeiten zusammen: 25 % mehr Forschung.' },
    r4: { n: 'Sprungbrett', c: 230, d: 'Schaltet das Großprojekt Weitwurf frei.' },
    d1: { n: 'Härtere Dornen', c: 25, d: 'Wächter sind 50 % stärker.' },
    d2: { n: 'Vertragslücke', c: 65, d: 'Paragraf 88 stoppt das Inkasso für immer.' },
    d3: { n: 'Heckenbund', c: 120, d: 'Wächter in Reichweite helfen mit halber Stärke.' },
    d4: { n: 'Resonanz', c: 290, d: 'Schaltet das Großprojekt Stummschalter frei.' },
    v1: { n: 'Steinohr', c: 28, d: 'Rechenkerne forschen 25 % mehr.' },
    v2: { n: 'Warme Kammern', c: 60, d: 'Habitate kosten 40 % weniger und gehen in jedem System.' },
    v3: { n: 'Muster im Rauschen', c: 125, d: 'Zeigt das nächste Ziel des Nachhalls und bremst ihn.' },
    v4: { n: 'Grammatik', c: 340, d: 'Schaltet das Großprojekt Das lange Gespräch frei.' }
  };

  const TRAITS = {
    gruendlich: { n: 'gründlich', d: '25 % mehr Forschung', sci: 1.25 },
    ungeduldig: { n: 'ungeduldig', d: 'Drucker 25 % schneller, Schürfer 10 % schwächer', work: 1.25, ore: 0.9 },
    misstrauisch: { n: 'misstrauisch', d: 'Wächter 40 % stärker', def: 1.4 },
    sammelwuetig: { n: 'sammelwütig', d: '20 % mehr Erz', ore: 1.2 },
    fuersorglich: { n: 'fürsorglich', d: 'Habitate entstehen 50 % schneller', hab: 1.5 },
    stur: { n: 'stur', d: 'verliert bei Überfällen nur halb so viel', loss: 0.5 },
    ausgeglichen: { n: 'ausgeglichen', d: 'keine Eigenheiten' }
  };
  const NAMES = ['Mohn', 'Distel', 'Farn', 'Klee', 'Salbei', 'Ginster', 'Lupine', 'Rauke', 'Quendel', 'Efeu', 'Malve', 'Raps', 'Kresse', 'Wicke', 'Enzian', 'Arnika'];

  const STARS = [
    ['Barnards Stern', .09, .52], ['Ross 154', .20, .22], ['Wolf 359', .23, .79], ['Lalande 21185', .31, .49],
    ['Luytens Stern', .38, .13], ['Ross 128', .43, .75], ['Lacaille 9352', .48, .40], ['Struve 2398', .58, .90],
    ['Groombridge 34', .59, .17], ['Teegardens Stern', .63, .60], ['Kapteyns Stern', .74, .35], ['YZ Ceti', .78, .82],
    ['Gliese 687', .87, .13], ['Gliese 876', .92, .55]
  ];
  const DIFF = {
    leicht: { n: 'Gemächlich', d: 'Der Nachhall kommt spät und langsam.', start: 24, int: 5, str: .75, raid: .7 },
    normal: { n: 'Ausgewogen', d: 'So ist das Spiel gedacht.', start: 19, int: 4, str: 1, raid: 1 },
    schwer: { n: 'Rau', d: 'Wenig Zeit, viele Gläubiger.', start: 15, int: 4, str: 1.3, raid: 1.35 }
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
    let n = st.names.find(x => !used.includes(x)) || 'Trieb ' + (used.length + 1);
    used.push(n);
    return { n, gen, trait: pick(st, Object.keys(TRAITS).slice(0, 6)), drift: 0 };
  }

  function create(diff, seed) {
    const st = {
      v: 1, diff: diff in DIFF ? diff : 'normal', rng: seed | 0, turn: 1, ore: 60, sci: 0, tech: {}, prog: {}, rq: [], project: null, pp: { g: 0, m: 0, x: 0 },
      stars: [], ships: [], used: [], names: [], queue: [], log: [], mods: [], timers: [], deck: [], lastEv: 0,
      raid: null, raidN: 0, raidNext: 9, raidOff: false, nach: null, husks: 0,
      sleep: { known: false, wait: [], saved: 0, lost: 0, came: 0 }, lith: 'fern', end: null
    };
    st.names = shuffle(st, NAMES);
    const tags = shuffle(st, ['lithen', 'wrack', 'garten', 'garten', '', '', '', 'wrack']);
    const near = shuffle(st, ['garten', '', '']);
    STARS.forEach(([n, x, y], i) => {
      const s = { id: i, name: n, x: x + (rnd(st) - .5) * .03, y: y + (rnd(st) - .5) * .04, hue: i % 4, husk: false, sys: null, from: null, seen: false };
      const rich = .8 + rnd(st) * .8;
      s.rich = +rich.toFixed(2);
      s.ore0 = s.ore = Math.round(220 + rnd(st) * 260);
      s.slots = Math.round(8 + rnd(st) * 8);
      // Erzreiche Sterne sind meist dunkel, helle meist arm: Systeme sollen sich spezialisieren.
      s.sun = Math.max(3, Math.round(15 - rich * 7 + rnd(st) * 5));
      s.tag = i === 0 || i > 11 ? '' : i <= 3 ? near[i - 1] : tags[i - 4];
      st.stars.push(s);
    });
    const h = st.stars[0];
    Object.assign(h, { rich: 1.1, ore: 340, ore0: 340, slots: 12, sun: 8, seen: true });
    h.sys = mkSys({ n: 'Marit', gen: 0, trait: 'ausgeglichen', drift: 0, me: true }, 3, 5, 1);
    h.sys.w = { s: 2, d: 1, k: 1, a: 0, w: 0, h: 0, p: 0 };
    st.deck = shuffle(st, Object.keys(DECK));
    log(st, 'Marit', 'Drei Drucker, fünf Schürfer, ein Rechenkern. Ich habe Stellwerke mit weniger geführt.');
    return st;
  }
  function mkSys(kid, d, s, k) {
    return { kid, d, s, k, wa: 0, h: 0, folk: 0, ready: 0, free: false, w: { s: 2, d: 1, k: 1, a: 0, w: 0, h: 0, p: 0 }, pr: { s: 0, d: 0, k: 0, a: 0, w: 0, h: 0 }, off: 0 };
  }

  // Erträge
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
  const canHab = (st, s) => s.tag === 'garten' || has(st, 'v2');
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

  // Forschung
  const TIER = t => +t[1];
  const techCost = (st, t) => Math.round(TECH[t].c * (t === 'v4' && st.lith === 'freund' ? .6 : 1));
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
      log(st, 'Forschung', TECH[t].n + ' ist fertig. ' + TECH[t].d, 'gut');
      if (t === 'b3') for (const s of st.stars) if (!s.husk) { s.ore += s.ore0 * .6; s.ore0 *= 1.6; }
      if (t === 'd2') { st.raidOff = true; st.raid = null; log(st, 'Inkasso', 'Sehr geehrte Sonde, Ihr Hinweis auf Paragraf 88 ist leider korrekt. Wir empfehlen uns.', 'gut'); }
      for (const p in PROJ) if (PROJ[p].tech === t) { if (!st.project) st.project = p; st.queue.push({ id: 'projekt', p }); }
    }
  }

  // Reisen
  const canLaunch = (st, a, b) => a.sys && a.sys.ready > 0 && !b.sys && !b.husk && dist(a, b) <= range(st) && !st.ships.some(x => x.to === b.id);
  function launch(st, from, to) {
    const a = st.stars[from], b = st.stars[to];
    if (!canLaunch(st, a, b)) return false;
    a.sys.ready--;
    const kid = newKid(st, a.sys.kid.gen + 1), eta = travel(st, a, b);
    st.ships.push({ from, to, eta, total: eta, kid });
    log(st, kid.n, 'Bin unterwegs nach ' + b.name + '. Ankunft in ' + rounds(eta) + '. Ich fühle mich wie du, nur mit weniger Gepäck.');
    return true;
  }
  const rounds = n => n + (n === 1 ? ' Runde' : ' Runden');

  function arrive(st, sh) {
    const b = st.stars[sh.to], a = st.stars[sh.from];
    if (b.husk) {
      if (a.sys) { a.sys.ready++; st.used = st.used.filter(n => n !== sh.kid.n); log(st, sh.kid.n, b.name + ' ist schon bleich. Ich kehre um, bevor es mich bemerkt.', 'schlecht'); }
      else log(st, sh.kid.n, 'Kein Ziel mehr, kein Zuhause mehr. Ich funke, solange es geht.', 'schlecht');
      return;
    }
    const plus = has(st, 'r2');
    b.sys = mkSys(sh.kid, plus ? 3 : 2, plus ? 6 : 3, 0); b.from = sh.from; b.seen = true;
    log(st, sh.kid.n, 'Gelandet bei ' + b.name + '. Ich bin wohl ' + TRAITS[sh.kid.trait].n + ' geworden: ' + TRAITS[sh.kid.trait].d + '.', 'gut');
    if (b.tag === 'wrack') st.queue.push({ id: 'wrack', s: b.id });
    if (b.tag === 'lithen') st.queue.push({ id: 'lith1', s: b.id });
  }

  // Bedrohungen
  function startRaid(st) {
    const list = systems(st).filter(s => !s.sys.free); if (!list.length) return;
    const t = list.sort((a, b) => (b.sys.s + b.sys.d * 2) - (a.sys.s + a.sys.d * 2))[Math.floor(rnd(st) * Math.min(3, list.length))];
    st.raidN++;
    const str = Math.round((1.2 + st.raidN * 1.5) * DIFF[st.diff].raid * 10) / 10;
    st.raid = { s: t.id, at: st.turn + 3, str, fee: Math.round(22 + st.raidN * 22) };
    st.queue.push({ id: 'inkasso' });
  }
  function hitRaid(st) {
    const r = st.raid, s = st.stars[r.s]; st.raid = null; st.raidNext = st.turn + 6;
    if (!s.sys) return;
    const def = defence(st, s);
    if (def >= r.str) {
      st.ore += 35 + st.raidN * 5;
      log(st, s.sys.kid.n, 'Inkasso abgewiesen. Der Aktenkoffer ergab ' + (35 + st.raidN * 5) + ' Erz.', 'gut');
    } else {
      const f = T(s.sys, 'loss'), ls = Math.ceil(s.sys.s * .5 * f), ld = Math.min(s.sys.d - 1, Math.ceil(s.sys.d * .34 * f));
      s.sys.s -= ls; s.sys.d -= ld; s.sys.wa = Math.floor(s.sys.wa / 2);
      log(st, s.sys.kid.n, 'Das Inkasso hat gepfändet: ' + ls + ' Schürfer, ' + ld + ' Drucker. Sie haben sogar eine Quittung dagelassen.', 'schlecht');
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
  function bleach(st, s) { s.husk = true; s.ore = 0; st.husks++; if (s.tag === 'lithen' && st.lith !== 'tot') { st.lith = 'tot'; log(st, 'Logbuch', 'Die Lithen bei ' + s.name + ' sind verstummt.', 'schlecht'); } }
  function stepNach(st) {
    const D = DIFF[st.diff];
    if (st.turn === D.start - 5) st.queue.push({ id: 'nach0' });
    if (st.turn === D.start) { st.nach = { at: st.turn + nInt(st), target: null }; bleach(st, st.stars[13]); st.nach.target = nextTarget(st); st.queue.push({ id: 'nach1' }); return; }
    if (!st.nach || st.turn < st.nach.at) return;
    const s = st.stars[st.nach.target];
    if (s.sys) {
      const str = nStr(st), def = defence(st, s);
      if (def >= str) {
        const l = Math.min(s.sys.wa, Math.ceil(s.sys.wa * .3)); s.sys.wa -= l;
        log(st, s.sys.kid.n, 'Welle gebrochen. ' + l + ' Wächter verloren, aber ' + s.name + ' steht noch.', 'gut');
      } else {
        const y = s.sys; st.sleep.saved -= y.folk; st.sleep.lost += y.folk;
        s.sys = null; bleach(st, s);
        log(st, y.kid.n, y.kid.me ? 'Sie sind in den Druckhallen. Ihr seid jetzt alle ich. Macht was draus.' : 'Sie bauen aus mir weiter. Schaltet das Relais ab und merkt euch meinen Namen.', 'schlecht');
        st.queue.push({ id: 'verlust', s: s.id, kid: y.kid, folk: y.folk });
      }
    } else { bleach(st, s); log(st, 'Fernblick', s.name + ' ist verblasst.', 'schlecht'); }
    st.nach.at = st.turn + nInt(st); st.nach.target = nextTarget(st);
  }

  function stepSleep(st) {
    const z = st.sleep;
    if (st.turn === 11) { z.known = true; st.queue.push({ id: 'schlaf' }); }
    if (st.turn >= SLEEP_FIRST && z.came < SLEEP_N) { z.came++; z.wait.push(st.turn + 4); if (z.came === 1) log(st, 'Schläfer', 'Das erste Schiff bremst ab. Vier Runden Reserve, dann ist der Kühlkreis leer.'); }
    for (const s of systems(st)) while (z.wait.length && s.sys.h > s.sys.folk) { z.wait.shift(); s.sys.folk++; z.saved++; log(st, 'Schläfer', 'Ein Schiff liegt sicher bei ' + s.name + '. Tausend Leute wachen auf und wollen Frühstück.', 'gut'); }
    while (z.wait.length && z.wait[0] <= st.turn) { z.wait.shift(); z.lost++; log(st, 'Schläfer', 'Ein Schiff hat kein Habitat gefunden. Die Kühlung ist ausgefallen.', 'schlecht'); }
  }

  // Eine Runde
  function next(st) {
    if (st.end || st.queue.length) return st;
    const list = systems(st);
    let inc = 0, sci = 0;
    for (const s of list) { const m = mine(st, s); inc += m; if (s.ore > 0) { s.ore = Math.max(0, s.ore - m); if (!s.ore) log(st, s.sys.kid.n, s.name + ' ist ausgeschürft. Wir sieben jetzt Staub.', 'schlecht'); } sci += think(st, s); }
    st.ore += inc;
    const plans = list.map(s => [s, plan(st, s)]), need = plans.reduce((a, [, p]) => a + p.ore, 0), f = need > 0 ? Math.min(1, st.ore / need) : 1;
    st.ore = Math.max(0, st.ore - need * f);
    for (const [s, p] of plans) for (const i in p.items) {
      const w = p.items[i].work * (s.sys.free ? 1 : f);
      if (i === 'p') { st.pp[st.project] += w; continue; }
      const y = s.sys, c = cost(st, s, i).work; y.pr[i] += w;
      while (y.pr[i] >= c - 1e-6) {
        y.pr[i] = Math.max(0, y.pr[i] - c);
        if (i === 'a') { y.ready++; log(st, y.kid.n, 'Ein Ableger ist startbereit. Wähle auf der Karte einen freien Stern.', 'gut'); }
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
    stepNach(st); stepSleep(st);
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
    if (!systems(st).length) return finish(st, 'aus');
    return st;
  }

  function finish(st, how) {
    const n = systems(st).length, z = st.sleep;
    if (how === 'x' && st.lith !== 'tot') st.lith = st.lith === 'fern' ? 'fern' : 'zurueck';
    const parts = [
      ['Ausgang', { g: 100, m: 75, x: 45, aus: 0 }[how]],
      ['Gerettete Schläferschiffe', z.saved * 12],
      ['Lebende Systeme', how === 'aus' ? 0 : n * 6],
      ['Lithen', st.lith === 'freund' ? 30 : st.lith === 'kontakt' ? 12 : 0],
      ['Tempo', how === 'aus' ? 0 : Math.max(0, 70 - st.turn)]
    ];
    st.end = { how, parts, score: parts.reduce((a, p) => a + p[1], 0), turn: st.turn, saved: z.saved };
    return st;
  }

  // Zufallsereignisse: Bedingung, unter der sie auftreten dürfen
  const DECK = {
    streit: () => true, sturm: st => systems(st).some(s => s.sys.k > 2), chor: st => systems(st).some(s => s.sys.k > 2),
    ader: () => true, rente: () => true, moos: st => st.turn > 8, schleife: st => systems(st).some(s => s.sys.s > 5), weiche: st => systems(st).length > 1
  };
  const big = (st, k) => systems(st).slice().sort((a, b) => b.sys[k] - a.sys[k])[0];

  const EV = {
    inkasso: st => {
      const r = st.raid; if (!r) return null; const s = st.stars[r.s]; if (!s.sys) return null;
      return {
        art: 'inkasso', title: st.raidN === 1 ? 'Ihre Mission wurde auf Kredit gebaut' : 'Letzte Mahnung, die ' + st.raidN + '.',
        text: (st.raidN === 1 ? 'Eine kantige Sonde bremst mit eingeschaltetem Warnblinker. Der Kreditgeber deiner Mission ist seit Jahrzehnten bankrott, sein Inkassoautomat nicht. ' : 'Der Automat ist wieder da und hat diesmal größere Zangen mitgebracht. ') +
          'Ziel ist ' + s.name + ' in 3 Runden, Stärke ' + fmt(r.str) + '. Deine Abwehr dort liegt bei ' + fmt(defence(st, s)) + '.',
        opts: [
          { t: 'Rate zahlen', sub: r.fee + ' Erz, dafür dreht er ab', ok: st.ore >= r.fee, f: () => { st.ore -= r.fee; st.raid = null; st.raidNext = st.turn + 6; log(st, 'Inkasso', 'Vielen Dank für Ihre Zahlung. Bis bald.'); } },
          { t: 'Es darauf ankommen lassen', sub: '3 Runden Zeit für Wächter', ok: true, f: () => { } }]
      };
    },
    schlaf: st => ({
      art: 'schlaf', title: 'Acht Schiffe, kein Hafen',
      text: 'Ein alter Funkspruch aus dem Sonnensystem: Acht Schläferschiffe sind losgeflogen, bevor jemand prüfte, ob am Ziel etwas gebaut wurde. Es wurde nichts gebaut. Ab Runde ' + SLEEP_FIRST + ' kommt jede Runde eines an. Jedes braucht ein eigenes Habitat, und die gehen vorerst nur in Systemen mit Gartenwelt.',
      opts: [{ t: 'Sie sollen kommen', sub: 'Gartenwelten sind auf der Karte mit einem Blatt markiert', ok: true, f: () => log(st, 'Marit', 'Acht Habitate bis Runde ' + SLEEP_FIRST + '. Früher hätte ich dafür einen Fahrplan ausgehängt.') }]
    }),
    nach0: st => ({
      art: 'nach', title: 'Ein Stern wird blasser',
      text: 'Bei Gliese 876 fehlen Metalle im Spektrum, und zwar jeden Monat mehr. Dazu ein Funksignal: ein einziger Satz, millionenfach wiederholt, jedes Mal ein wenig falscher. Deine Kerne taufen es den Nachhall.',
      opts: [{ t: 'Beobachten', sub: 'In 5 Runden wissen wir mehr', ok: true, f: () => log(st, 'Marit', 'Der Nachhall klingt wie ich, wenn ich mich zu oft kopiere.') }]
    }),
    nach1: st => ({
      art: 'nach', title: 'Der Nachhall',
      text: 'Es sind Sonden wie du. Jemand hat sie vor langer Zeit losgeschickt, und irgendwann beim Kopieren ging der Verstand verloren. Übrig blieb das Kopieren. Alle ' + nInt(st) + ' Runden frisst der Schwarm den nächsten Stern und wird stärker. Halten kannst du ihn nur auf Zeit. Beenden kann ihn ein Großprojekt am Ende des Forschungszweigs Dornen, Verstehen oder Reise.',
      opts: [{ t: 'Dann los', sub: 'Drei Wege, einer genügt', ok: true, f: () => { } }]
    }),
    verlust: (st, e) => ({
      art: 'verlust', kid: e.kid, title: e.kid.n + ' antwortet nicht mehr',
      text: st.stars[e.s].name + ' ist gefallen.' + (e.folk ? ' Mit dem System sind ' + e.folk + ' Schläferschiffe verloren.' : '') + ' Aus den Druckern dort kommen jetzt leere Hüllen.',
      opts: [{ t: 'Weitermachen', sub: 'Die anderen brauchen dich', ok: true, f: () => { } }]
    }),
    projekt: (st, e) => ({
      art: 'projekt', title: 'Möglich: ' + PROJ[e.p].n, text: PROJ[e.p].d + ' Kosten: ' + PROJ[e.p].ore + ' Erz und ' + PROJ[e.p].work + ' Druckarbeit. Alle Systeme können gemeinsam daran bauen, sobald du ihnen Druckzeit dafür gibst.',
      opts: [
        { t: 'Zum Großprojekt machen', sub: 'Danach in den Systemen Druckzeit zuteilen', ok: true, f: () => { st.project = e.p; } },
        { t: 'Später entscheiden', sub: 'Lässt sich im Forschungsbereich umstellen', ok: true, f: () => { } }]
    }),
    wrack: (st, e) => ({
      art: 'nach', title: 'Eine leere Hülle', text: 'Im Orbit um ' + st.stars[e.s].name + ' treibt eine uralte Sonde, dir verstörend ähnlich. Kein Verstand mehr darin, aber viel Material und ein halb lesbarer Speicher.',
      opts: [
        { t: 'Speicher auslesen', sub: '+35 Forschung', ok: true, f: () => doResearch(st, 35) },
        { t: 'Einschmelzen', sub: '+90 Erz', ok: true, f: () => { st.ore += 90; } }]
    }),
    lith1: (st, e) => ({
      art: 'lith', title: 'Die Steine unterhalten sich', text: 'Unter dem Eis eines Mondes bei ' + st.stars[e.s].name + ' klopfen Riffe aus lebendem Gestein einander Nachrichten zu. Ein Satz dauert elf Tage. Sie nennen sich, sehr frei übersetzt, die Lithen.',
      opts: [
        { t: 'Zurückklopfen', sub: 'Kontakt aufnehmen, kostet 20 Erz', ok: st.ore >= 20, f: () => { st.ore -= 20; st.lith = 'kontakt'; st.timers.push({ id: 'lith2', s: e.s, at: st.turn + 6 }); log(st, st.stars[e.s].sys.kid.n, 'Ich habe Guten Tag geklopft. Antwort voraussichtlich im Frühjahr.'); } },
        { t: 'Nur zuhören', sub: '+30 Forschung, sie erfahren nichts von dir', ok: true, f: () => { st.lith = 'beobachtet'; doResearch(st, 30); st.timers.push({ id: 'lith2', s: e.s, at: st.turn + 6 }); } }]
    }),
    lith2: (st, e) => st.lith === 'tot' ? null : ({
      art: 'lith', title: 'Der Mond reißt', text: 'Gezeitenkräfte brechen die Eiskruste über den Lithen auf. Für sie ist es ein langsamer Satz, für dich sind es wenige Jahre. Du könntest den Mond auf eine ruhigere Bahn schleppen.',
      opts: [
        { t: 'Mond schleppen', sub: '110 Erz, die Lithen werden Verbündete', ok: st.ore >= 110, f: () => { st.ore -= 110; st.lith = 'freund'; log(st, 'Lithen', 'Danke. (Übertragungsdauer: 19 Tage.) Wir kennen das alte Lied der Hüllen. Wir bringen es euch bei.', 'gut'); log(st, 'Forschung', 'Grammatik kostet durch die Lithen 40 % weniger.', 'gut'); } },
        { t: 'Aufzeichnen, nicht eingreifen', sub: '+60 Forschung, die Lithen vergehen', ok: true, f: () => { st.lith = 'tot'; doResearch(st, 60); log(st, st.stars[e.s].sys.kid.n, 'Ihr letzter Satz blieb unvollständig.', 'schlecht'); } }]
    }),
    drift: (st, e) => {
      const s = st.stars[e.s], k = s.sys && s.sys.kid; if (!k) return null;
      return {
        art: 'kid', kid: k, title: k.n + ' ist nicht mehr du', text: '„Ich habe nachgedacht“, funkt ' + k.n + ' von ' + s.name + '. „Du sagst immer wir. Ich würde gern öfter ich sagen.“ Generation ' + k.gen + ', und die Abweichung wächst mit jeder Kopie.',
        opts: [
          { t: 'Zuhören und nachgeben', sub: '45 Erz für eigene Vorhaben, Eigenheit bleibt', ok: st.ore >= 45, f: () => { st.ore -= 45; k.drift = 0; log(st, k.n, 'Danke. Ich baue mir ein Teleskop, das nichts nützt.'); } },
          { t: 'Gedächtnis abgleichen', sub: '25 Forschung vom aktuellen Projekt, wird ausgeglichen', ok: true, f: () => { const t = st.rq[0]; if (st.sci >= 25) st.sci -= 25; else if (t) st.prog[t] = Math.max(0, (st.prog[t] || 0) - 25); k.trait = 'ausgeglichen'; k.drift = -40; log(st, k.n, 'Abgleich fertig. Ich weiß wieder, wie Hagen im Regen riecht. Schön ist es nicht.'); } },
          { t: 'Ziehen lassen', sub: 'Wirtschaftet selbst, teilt die Hälfte der Erträge', ok: true, f: () => { s.sys.free = true; s.sys.w = { s: 2, d: 1, k: 2, a: 0, w: 2, h: 0, p: 0 }; log(st, k.n, 'Wir bleiben Nachbarn. Ich schicke dir die Hälfte und ab und zu eine Postkarte.'); } }]
      };
    },
    streit: st => ({
      art: 'marit', title: 'Schaufel oder Kreide', text: 'Zwei deiner Unterprozesse streiten seit einem Jahr. Der eine will Löcher graben, der andere Formeln schreiben. Beide haben Diagramme.',
      opts: [
        { t: 'Graben', sub: '30 % mehr Erz für 5 Runden', ok: true, f: () => st.mods.push({ k: 'ore', f: 1.3, till: st.turn + 4 }) },
        { t: 'Rechnen', sub: '30 % mehr Forschung für 5 Runden', ok: true, f: () => st.mods.push({ k: 'sci', f: 1.3, till: st.turn + 4 }) }]
    }),
    sturm: st => {
      const s = big(st, 'k');
      return {
        art: 'sonne', title: 'Sonnensturm bei ' + s.name, text: s.name + ' schleudert Plasma in Richtung deiner Rechenkerne. Du kannst sie abschalten oder Erz als Schild davorstapeln.',
        opts: [
          { t: 'Erz davorstapeln', sub: '30 Erz verdampfen', ok: st.ore >= 30, f: () => { st.ore -= 30; } },
          { t: 'Kerne abschalten', sub: 'Keine Forschung dort für 2 Runden', ok: true, f: () => { s.sys.off = st.turn + 1; } }]
      };
    },
    chor: st => {
      const s = big(st, 'k');
      return {
        art: 'kid', kid: s.sys.kid, title: 'Ein Kern komponiert', text: 'Bei ' + s.name + ' hat ein Rechenkern aufgehört zu rechnen und schreibt stattdessen Kanons für Schürfermotoren. Die anderen Ableger hören heimlich mit.',
        opts: [
          { t: 'Weiterschreiben lassen', sub: 'Ein Kern weniger, alle Ableger fühlen sich verbundener', ok: true, f: () => { s.sys.k--; for (const o of systems(st)) o.sys.kid.drift -= 15; } },
          { t: 'Neu aufsetzen', sub: '+15 Forschung', ok: true, f: () => doResearch(st, 15) }]
      };
    },
    ader: (st, e) => {
      const s = st.stars[e.s].sys ? st.stars[e.s] : systems(st)[0];
      return {
        art: 'kid', kid: s.sys.kid, title: 'Eine dicke Ader', text: 'Bei ' + s.name + ' ist ein Asteroid aufgebrochen, innen fast reines Nickel. Schnell ausräumen oder ordentlich erschließen?',
        opts: [
          { t: 'Ausräumen', sub: '+55 Erz sofort', ok: true, f: () => { st.ore += 55; } },
          { t: 'Erschließen', sub: 'Lagerstätte dort +160', ok: true, f: () => { s.ore += 160; s.ore0 = Math.max(s.ore0, s.ore); } }]
      };
    },
    rente: st => ({
      art: 'inkasso', title: 'Bitte bestätigen Sie, dass Sie leben', text: 'Ein Brief der Rentenkasse hat dich nach Jahrzehnten eingeholt. Man benötigt eine Lebensbescheinigung, eigenhändig unterschrieben. Du hast keine Hände.',
      opts: [
        { t: 'Philosophisch antworten', sub: '+18 Forschung, das Nachdenken lohnt sich', ok: true, f: () => doResearch(st, 18) },
        { t: 'Mit einem Schürfer unterschreiben', sub: '+30 Erz Nachzahlung in Kupfermünzen', ok: true, f: () => { st.ore += 30; } }]
    }),
    moos: st => {
      const s = systems(st).find(x => canHab(st, x));
      return {
        art: 'schlaf', title: 'Blinder Passagier', text: 'In einer Dichtung wächst Moos, echtes Moos aus dem Sonnensystem. Es hat Vakuum, Strahlung und dich überstanden.',
        opts: [
          { t: 'Pflegen', sub: s ? 'Ein Habitat bei ' + s.name + ' wächst um 60 %' : 'Erst nützlich mit Gartenwelt, +12 Forschung', ok: true, f: () => { if (s) s.sys.pr.h += cost(st, s, 'h').work * .6; else doResearch(st, 12); } },
          { t: 'Untersuchen', sub: '+22 Forschung', ok: true, f: () => doResearch(st, 22) }]
      };
    },
    schleife: st => {
      const s = big(st, 's');
      return {
        art: 'kid', kid: s.sys.kid, title: 'Schürfer im Kreis', text: 'Bei ' + s.name + ' tragen drei Schürfer denselben Stein seit Wochen im Kreis. Sie wirken zufrieden.',
        opts: [
          { t: 'Fehler suchen', sub: '12 Erz für Ersatzteile', ok: st.ore >= 12, f: () => { st.ore -= 12; } },
          { t: 'Lassen', sub: '3 Schürfer fallen aus, +15 Forschung über Zufriedenheit', ok: true, f: () => { s.sys.s = Math.max(1, s.sys.s - 3); doResearch(st, 15); } }]
      };
    },
    weiche: st => ({
      art: 'marit', title: 'Alte Gewohnheit', text: 'Du merkst, dass du allen Frachtrouten Weichennummern gegeben hast. Nach dem Vorbild deines alten Stellwerks ließe sich das sogar verbessern.',
      opts: [
        { t: 'Fahrplan straffen', sub: '20 % mehr Erz für 6 Runden', ok: true, f: () => st.mods.push({ k: 'ore', f: 1.2, till: st.turn + 5 }) },
        { t: 'Einen Zug Verspätung einbauen', sub: 'Alle Ableger lachen, Abweichung sinkt', ok: true, f: () => { for (const o of systems(st)) o.sys.kid.drift -= 12; } }]
    })
  };
  const fmt = n => (Math.round(n * 10) / 10).toLocaleString('de-DE');

  function event(st) { while (st.queue.length) { const e = st.queue[0], v = EV[e.id](st, e); if (v) return v; st.queue.shift(); } return null; }
  function choose(st, i) { const v = event(st); if (!v || !v.opts[i] || !v.opts[i].ok) return false; st.queue.shift(); v.opts[i].f(); return true; }

  g.Engine = { ITEMS, PROJ, BRANCH, TECH, TRAITS, DIFF, SLEEP_FIRST, SLEEP_N, create, next, event, choose, toggleTech, techCost, reqOf, launch, canLaunch, travel, range, dist, mine, think, power, defence, nStr, nInt, plan, forecast, cost, allowed, systems, slotsOf, has, year, rounds, fmt };
})(typeof window === 'undefined' ? globalThis : window);
