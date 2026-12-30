// Prompt box: understands short English commands and questions, acts through store and planner, answers in text.
// Reply { text, question }: with a question nothing has happened yet, only the same input with ok: true runs it.
import * as M from './dashboard/model.js';
import { sum, amounts, richestSite, base, unassigned, demand } from './planner.js';
import { AUTO } from './automation.js';
import { active as onTrail, underway, trailCommand } from './trail.js';
import { projectCommand } from './megastructure.js';
import { contributeCommand } from './contribute.js';
import { questCommand } from './expedition.js';
import { worldCommand } from './terraform.js';
import { studyCommand } from './study.js';
import { frontIndex, assignment, crossOff } from './printer.js';
import { waitsFor, available, into, COPY_INTO, wantedHost, hostName, original } from './replicate.js';
import { others, settlers, racer, flies, mainOnly, unitOf, view, vessel, upper, atBase, ventures, keepVentures, dropVenture, mainFoothold, venturesText } from './pilots.js';
import { fleetStatus, callOffVessel } from './fleet.js';
import { tourStatus, route, knownSystems, MAX_STARS, MIN_PER_LY } from './scout.js';
import { KIT, RANGE, CREW, chosen, piece, pickDrones, focus, footholdList, minerText, minimumText, minimumAt } from './foothold.js';
import { recallNow, recallText, keepThere } from './recall.js';
import { seekStatus, queue, due, copied, noCopy, pilot, scout, linked, locate, room, vacantPilot } from './next-foothold.js';
import { beaconless, orderBeacons, populated } from './beacons.js';
import { mendable } from './wear.js';
import { nextStep as nextSolStep, slingshot, shares, away, worn } from './sol.js';
import { nextStep, resolvePoint, wardsAt, running } from './hub-move.js';
import { nextSearch, idleStatus, knownStars, posts, watch, scopes, searches, orderOf, drop } from './observatory.js';
import { asteroids, reachable, nextDivert, cancelDivert, pushes, addDivert, MOST, parseReserve, addReserve, dropReserve } from './divert.js';
import { interruptible, parseDelivery, parseBeacons, toGoText, starName, orders, owed, footholdWaits, aboard, capacity, carriers } from './delivery.js';
import { amount, isTransporter, free, parseTransport, missing, canReach, interstellar, handOver, GO_COMPLETE, canHelp, helpStatus, missingDevices, devicesText, needsText } from './transport.js';
import { openRequests, leaveRequests, handled } from './requests.js';
import { nextStep as nextShopStep, callOff, PLACE, LOAD } from './shop.js';
import { nextStep as nextJobStep, callOff as endJobs, abandon as abandonJob, goOn as resumeJobs, jobsStatus, stations } from './station-jobs.js';
import { nextStep as nextSimStep, callOff as giveUpSimulations, title as simTitle, scenarios, journal, SCENARIOS, PLACE as SIMULATOR } from './simulate.js';

export const HELP = [
  'Goals: goal autofactory, then heaven vessel (materials are collected for them in this order)',
  'Ask: status, plan, stock, devices, recommendations, decisions, why AD4828C7',
  'Print: print mining drone, print survey drone next, print cargo freighter before system hub, print 2 mining drones on the vessel (where it is now), remove mining drone',
  'Mine: mine carbon with AD4828C7, auto AD4828C7 (back to the plan)',
  'Repair: repair AD4828C7, repair all (whatever is worn at your base). What flies stays there until it is repaired',
  'Explore: scan system, scan 7FC3A741, rescan planets (free Survey Drones look at all known planets again), search, search with 7FC3A741',
  'Salvage: salvage planet 1 with 3 drones, stop salvage',
  'Transport: transport all from planet 1 to belt, transport 40 rares and 20 carbon from belt to planet 4, stop transport',
  'Requests: complete planet 4 (handed over as soon as your vessel and the materials are there), NAME: complete planet 4 (another replicant flies there, hands over and comes back), cancel complete, cancel complete planet 4, auto help on|off (every request is met by itself)',
  'Automatic, each on or off: explore, finish sites, print searchers (new Survey Drones when all are busy), drop sites (that hold nothing you lack), auto repair, auto salvage, auto transport, auto supply (from other star systems), consolidate (brings everything else to your base too), auto upkeep (of your System Hubs), auto maintenance (a Maintenance Drone for every system, before Mining Drones), auto beacons (an FTL Beacon for every populated planet), auto mining drones (at least one in every foothold), auto recall (a foothold without an open site for three hours keeps a small crew, the other drones come home), auto footholds (one new foothold after the other), auto observatory (an idle Galactic Observatory moves on to the foothold with the emptiest sky and searches there), auto vessels (another vessel when something has waited an hour for a free one and materials are plenty, every third one a Cargo Vessel), auto asteroids (Propulsors divert every incoming asteroid, before anything else), auto reserve (a reserve of Propulsors refills itself), stay awake (for example “auto repair off”)',
  'Scout: scout (your vessel visits all unexplored systems and scans them), scout ARAELAR and EELDUNYR, cancel scouting, systems (compares the scanned ones)',
  'Footholds: foothold ALUBIANA (your vessel takes an FTL Relay and drones there and sets them up), foothold ALUBIANA with 2 survey drones and 5 mining drones, next foothold (finds the system itself, scouts new stars if none is free), next foothold with 3 survey drones and 2 mining drones, then foothold ARAELAR (at once if another vessel is free and the materials last, otherwise after the one under way; two at most), foothold ARAELAR once a second replicant lives in the System Hub, foothold ALOBARAX once it is in reach (Observatories nearby look for a star in between), NAME: foothold ALUBIANA (that replicant’s vessel flies), cancel foothold (or cancel foothold ALUBIANA, if two are under way), cancel foothold ARAELAR, footholds (lists yours), keep at least 2 mining drones (no trip takes more away from a system), keep at least 1 survey drone in systems without open sites, bring spare drones home (from footholds without an open site, at once), deliveries (lists what is on the way), deliver 3 survey drones and 5 mining drones to ALUBIANA (printed at your base, a Cargo Vessel or Surge Plate takes them there), deliver 2 mining drones from CERKEUS to ALUBIANA (moves ones you have), deliver a maintenance drone to ALUBIANA (goes on patrol there), place FTL beacons at HALPLON-4 and CERKEUS-3 (tell you when the locals ask for help), cancel delivery, cancel delivery to ALUBIANA',
  'Travel: stay (cancels a planned departure), NAME: travel to belt (another replicant, right after its running print), travel to belt, travel 7FC3A741 to planet 2',
  'Replicants: replicants, replicate (copies yours into the System Hub once it is printed), replicate into the new HEAVEN Vessel (a new replicant that can fly), replicate into the Cargo Vessel or the Racing Vessel, cancel replicate, vessels (who lives where, and whether another one is due), give AD4828C7 to NAME, give all mining drones to NAME, NAME: travel to planet 2',
  'Trail: follow the trail (your vessel follows the logs of “The Long Way Home” from system to system), trail (reads the last log), trail SOL (an earlier one), take the path to STAR (where a log leaves you a choice), try all paths (your vessel chooses by itself until one leads home), let me choose the path, stop at the research centre in DELTA (your replicant studies there on the way, which unlocks blueprints), read the project beacons at STAR (a stop too, your vessel waits there for your pick), projects (what they say), sign up for project 1 (leaves a comment that other players can read, asks first), cancel the stop, cancel trail (your vessel comes home)',
  'Sol: travel to Sol (teleports there, scans it, has the slingshot there repaired if it is worn, and comes back, once a second replicant is at home and a Maintenance Drone looks after the slingshot), travel to Sol and stay, come back from Sol, cancel trip to Sol, share devices (your replicants may use each other’s), share devices off',
  'Shopping: shop at Sol (another replicant flies to Riker’s shop, buys one of each device you can’t print yet, and the Autofactory takes them apart to learn the blueprints), NAME: shop at Sol, cancel shopping',
  'Simulations: run the simulations (another replicant flies to the datacentre at MIRFAKA-OBJ-1 with Compute Cores and plays the timed scenarios for the leaderboards: four about mining, then Terraforming Training, which unlocks terraforming), NAME: run Mining Rush (also once more, for a better time), run Terraforming Training, simulations (how far it is), scenarios (what the interface offers), simulation log, go on with the simulations (after one without a score), cancel simulations',
  'Station jobs: do station jobs at Thalassa (another replicant flies to that colony station, takes one contract after another off its job board and hands them in, until it leads the station’s list; a Cargo Freighter brings the materials), NAME: do 5 station jobs at Thalassa, station jobs (how far it is), go on with the station jobs, cancel station jobs (finishes the one it has taken), abandon the station job (costs reputation)',
  'Megastructures: megastructure PLACE (what the site still takes, and what of it you can print), contribute 20 compute cores to PLACE (another replicant brings them, what is missing gets printed first, and the site keeps them), NAME: contribute …, contribution (how far it is), cancel contribution',
  'Blueprints for a megastructure: look for blueprints for PLACE at STAR and STAR (another replicant flies there with Survey Drones and two loaded freighters, has the planets with life scanned and meets requests for materials, because a request teaches the blueprints it needs), … then NAME contributes (such devices get printed and brought there at once), expedition (how far it is), go on with the expedition, cancel expedition',
  'Colony worlds: NAME: terraform COPERNICIS-3 (a Survey Drone measures the planet, the base prints the devices, Surge Carriers bring them, and that replicant steers them on site until everything suits humans), terraforming (how far it is), go on with the terraforming, cancel terraforming. NAME: research at MIRFAKA (it flies to the datacentre there, studies every open topic, which may bring blueprints, and comes back), research, cancel research',
  'System Hub: move hub to CERKEUS (folds it, flies it there, unfolds and activates it), cancel hub move',
  'Galactic Observatory: move observatory to EELDUNYR (it looks for new stars before and after the flight), look for new stars (from where it stands), observatory (where it has searched and what comes next), skip HALPLON and CERKEUS with the observatory, cancel observatory to LORRCRUSA, cancel observatory. If you have several, each gets a star of its own; move observatory C212370B to EELDUNYR names one',
  'Asteroids: divert HALPLON-OBJ-1 (Propulsors push it off its course; without their blueprint a vessel there scans the system first, which may unlock it), divert the asteroid with 6 propulsors, cancel divert, cancel divert HALPLON-OBJ-1. With auto asteroids on, every asteroid in reach is diverted by itself, before anything else. build 32 propulsors: they wait at your base for the next asteroid, and what asteroids use up is printed again (auto reserve off stops that), cancel reserve',
  'Plan: pause, resume, goal autofactory'
].join('\n');
const deliveryLines = b => b.deliveries.map(x => (x.what ? M.typeName(x.what) + 's for ' : x.help ? 'Devices for ' : x.beacon ? 'FTL Beacon for ' : 'Drones for ') + x.star + ': ' + x.text);
const whereTo = (b, clock) => b.ongoing.length ? b.ongoing.map(l => 'Printing ' + M.typeName(l.type) + ' until ' + clock(l.until) + (l.where ? ', ' + l.where : '')) : ['Printer idle'];
const hubActive = d => !!d && d.device_type === 'system_hub' && !/^(idle|stationary|deployed|travel|compact|unfurl|attach)/.test(d.status || '');
const bareWords = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const duration = s => s < 90 ? Math.round(s) + ' s' : s < 5400 ? Math.round(s / 60) + ' min' : s < 172800 ? Math.round(s / 360) / 10 + ' h' : Math.round(s / 86400) + ' days';

export function findType(text, plans) {
  const t = bareWords(text).replace(/ies$/, 'y').replace(/s$/, ''), all = plans.map(b => b.device_type); if (!t) return null;
  const exact = all.filter(x => t.includes(bareWords(x))).sort((a, b) => b.length - a.length)[0]; if (exact) return exact;
  const part = all.filter(x => bareWords(x).includes(t)); return part.length === 1 ? part[0] : null; // “controller” is enough, “drone” is ambiguous
}
export function findPlace(text, system) {
  const t = text.trim(), st = system ? M.stations(system) : [], star = st[0] && st[0].code;
  const full = st.find(s => s.code === t.toUpperCase()); if (full) return full.code;
  if (/^(the )?(asteroid )?belt$/i.test(t)) return (st.find(s => s.belt) || {}).code || null;
  const p = t.match(/^(?:planet )?(\d+)$/i); if (p) return (st.find(s => s.code === star + '-' + p[1]) || {}).code || null;
  if (/^(the )?kuiper( belt)?$/i.test(t)) return (st.find(s => /-KUIPER$/.test(s.code)) || {}).code || null;
  if (/^(the )?oort( cloud)?$/i.test(t)) return (st.find(s => /-OORT$/.test(s.code)) || {}).code || null;
  return /^[A-Z][\w-]{2,}$/i.test(t) && !/\s/.test(t) ? t.toUpperCase() : null; // another star or moon: the server checks it
}

// Several replicants: “Nico-2: travel to planet 3” and “travel Nico-2 to planet 3” mean that one. Without a name it is the one the plan belongs to.
const mask = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// “…, then Nico-4 contributes” names somebody else than the pilot, so that part is set aside
export function pilotOf(text, all) { const m = text.match(/^(.*\bblueprints?\b.*?)(,?\s+(?:and\s+)?then\s+\S+\s+(?:contributes|delivers|brings)\b.*)$/i), x = describe(m ? m[1] : text, all); return m ? { who: x.who, rest: x.rest + m[2] } : x; }
export function describe(text, all) {
  for (const e of all.slice().sort((a, b) => String(b.rep.name).length - String(a.rep.name).length)) {
    const re = new RegExp('(^|\\s)(?:(?:with|for|as|of|by)\\s+)?(?:' + [e.rep.name, e.code].filter(Boolean).map(mask).join('|') + ')(?:[’\']s)?\\s*[:,]?(?=\\s|$)', 'i');
    if (re.test(text)) return { who: e, rest: text.replace(re, ' ').replace(/\s+/g, ' ').trim() };
  }
  return { who: null, rest: text };
}

// What an input can change in the plan. If anything here moves, it was a decision and goes into the log.
const grounds = e => e.rep.name + (e.host && e.host.device_type === 'cargo_vessel' ? ' lives in a Cargo Vessel, and that is kept for drones and materials.' : racer(e) ? ' lives in a Racing Vessel. It meets requests and scouts, but its hold is too small for this.' : ' lives in a device that can’t fly between stars.');
const fingerprint = (p, goal) => JSON.stringify([goal, p.remote, p.on, p.prints, p.repairs, (p.transports || []).map(a => [a.id, a.open]), p.auto, p.pinned, p.departure, p.departures, p.assist, p.helps, p.noHelp, p.shop && [p.shop.who, p.shop.skip], p.sim && [p.sim.who, p.sim.list, !!p.sim.held], p.jobs && [p.jobs.who, p.jobs.slug, p.jobs.goal, !!p.jobs.ending, !!p.jobs.held], p.gift && [p.gift.who, p.gift.site, p.gift.type, p.gift.n, !!p.gift.over], p.world && [p.world.who, p.world.body, !!p.world.ending, !!p.world.held], p.study && [p.study.who, p.study.q.star, !!p.study.over], p.quest && [p.quest.who, p.quest.site, p.quest.since, !!p.quest.ending, !!p.quest.held], p.scouting && [p.scouting.open, p.scouting.who], ventures(p).map(k => [k.star, k.kit, k.who]), p.nextFoothold && [p.nextFoothold.kit], queue(p).map(q => [q.star, q.kit, q.needs]), p.sol && [p.sol.since, p.sol.sent, p.sol.stay], p.trail && [p.trail.next, p.trail.solo, p.trail.over, !!p.trail.finished, (p.trail.stop || {}).star, !!(p.trail.stop || {}).sign], orders(p).map(a => [a.star, a.open]), p.clone, p.hubMove && [p.hubMove.goal, p.hubMove.finished], (p.observatories || []).map(u => [u.hub, u.goal, u.finished]), Object.keys(p.watched || {}), pushes(p).map(k => [k.object, k.count]), p.noDivert, p.salvage, p.dismissed]);
export async function runCommand(raw, k) {
  const pr = k.sp.decisionLog; if (!pr) return execute(raw, k);
  return pr.order(String(raw || '').trim().slice(0, 400), !!k.ok, () => fingerprint(k.planner.p, k.sp.d.goal), () => execute(raw, k));
}
export async function execute(raw, { sp, planner, ok = false }) {
  const input = String(raw || '').trim().slice(0, 400), whole = input.replace(/^(please|can you|could you)\s+/i, '').replace(/[.!?]+$/, '');
  if (!whole) return { text: HELP };
  const s = await planner.state(), gift = whole.match(/^(?:give|hand over|assign)\s+(.+?)\s+to\s+(.+)$/i), named = gift || /^dismiss\b/i.test(whole) ? { who: null, rest: whole } : pilotOf(whole, s.all), text = named.rest || 'status', k = text.toLowerCase(), who = named.who || s.E;
  crossOff(planner, s, s.now); const { L, E, devices } = s, p = planner.p, tz = L.account.timezone, clock = t => new Date(t).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }), day = t => new Date(t).toLocaleDateString('en-GB', { timeZone: tz, weekday: 'long' }), dated = t => (day(t) === day(sp.now()) ? '' : 'on ' + day(t) + ' ') + 'at ' + clock(t); // more than a week ahead does not occur
  const codes = (text.toUpperCase().match(/\b[0-9A-F]{8}\b/g) || []), device = c => devices.find(d => d.device_code === c) || s.remote.find(d => d.device_code === c), foreign = codes.find(c => !device(c)), far = codes.find(c => s.remote.some(d => d.device_code === c));
  const res = M.RES.find(r => new RegExp('\\b' + r.replace(/s$/, '') + 's?\\b').test(k)), pausedNote = p.on ? '' : ' The plan is paused, type “resume” to continue it.';
  // Who flies a foothold or a tour: the one named, otherwise whoever is free, otherwise another replicant with a vessel of its own
  const flier = (l = others(s), free = scout) => { const e = named.who; if (e && e !== E && !l.includes(e)) return { text: flies(e) && !shares(s) ? e.rep.name + ' may not use the devices of ' + E.rep.name + '. Type “share devices” first.' : grounds(e) }; return e || free(p, s) || l[0] || E; };
  const act = (code, b) => sp.act('POST', '/devices/' + code, b), name = d => M.typeName(d.device_type) + ' ' + d.device_code;
  const project = named.who && named.who !== E ? null : await projectCommand(named.who ? text : input.replace(/^please\s+/i, ''), { sp, planner, s, ok, pausedNote }); if (project) return project; // before the check of the codes, because a beacon is no device of ours
  const gifts = await contributeCommand(text, { sp, planner, s, who, ok, findType, pausedNote }); if (gifts) return gifts;
  const quest = await questCommand(text, { sp, planner, s, who, ok, pausedNote, clock }); if (quest) return quest;
  const world = await worldCommand(text, { sp, planner, s, who, ok, pausedNote, clock }); if (world) return world;
  const research = await studyCommand(text, { sp, planner, s, who, pausedNote }); if (research) return research;
  if (foreign) return { text: 'You have no device ' + foreign + '. Type “devices” to see them all.' };
  if (far && !/^why\b|decision/.test(k)) return { text: name(device(far)) + ' is out of control range. One of your replicants has to be in its system, or connected to it through FTL relays.' };
  let m;
  if (gift) {
    const pausedNote = describe(gift[2], s.all).who; if (!pausedNote) return { text: s.all.length > 1 ? 'I don’t know the replicant “' + gift[2] + '”. You have ' + s.all.map(e => e.rep.name).join(' and ') + '.' : 'You have only one replicant so far, ' + E.rep.name + '.' };
    const on_ = gift[1].match(/^(.*?)\s+(?:at|on|from)\s+(.+)$/i), what = on_ ? on_[1] : gift[1], place = on_ ? findPlace(on_[2].replace(/^the /i, ''), s.system) : null, allDevices = /^(all|everything)( (of )?(my |the )?(devices|drones))?$/i.test(what.trim()), type = codes.length || allDevices ? null : findType(what.replace(/\b(all|every|my|the|an?|one|\d)\b/gi, ''), L.plans), count = Number((what.match(/\b(\d)\b/) || [])[1]) || Infinity;
    if (on_ && !place) return { text: 'I don’t know the place “' + on_[2] + '”. Try “belt”, “planet 2” or a full name.' };
    if (!codes.length && !allDevices && !type) return { text: 'Which devices? For example “give all mining drones to ' + pausedNote.rep.name + '”.' };
    // A device a replicant lives in stays with it, unless it goes to that very replicant. A matrix is not a device to give away.
    const w = (codes.length ? codes.map(device) : devices.filter(d => (!type || d.device_type === type) && (!/drones/i.test(what) || /_drone$/.test(d.device_type)) && (!place || d.location === place) && !d.stowed_in_device_code)).filter(d => d.replicant_code !== pausedNote.code && !/replicant_matrix$/.test(d.device_type) && !s.all.some(e => e !== pausedNote && e.rep.hosted_device_code === d.device_code)).slice(0, count);
    if (!w.length) return { text: 'There is nothing to hand over. ' + pausedNote.rep.name + ' already has it, or another replicant lives in it.' };
    const list = w.length > 6 ? Object.entries(w.reduce((a, d) => ({ ...a, [d.device_type]: (a[d.device_type] || 0) + 1 }), {})).map(([t, n]) => n + ' × ' + M.typeName(t)).join(', ') : w.map(name).join(', ');
    if (!ok) return { text: 'Hand over to ' + pausedNote.rep.name + ': ' + list + '? ' + pausedNote.rep.name + ' then owns ' + (w.length > 1 ? 'them' : 'it') + ', and you can hand ' + (w.length > 1 ? 'them' : 'it') + ' back the same way.' + (L.account.replicant_cooperation === 'shared' ? '' : ' Your replicants don’t share devices, so a Maintenance Drone only repairs devices of its own replicant.'), question: 'Hand over' };
    let finished = 0; for (const d of w) try { await act(d.device_code, { command: 'change_owner', target: pausedNote.code }); finished++; } catch (e) { return { text: (finished ? finished + ' of ' + w.length + ' handed over to ' + pausedNote.rep.name + ', then it stopped' : 'Nothing was handed over') + ' at ' + name(d) + ': ' + e.message, failed: true }; }
    return { text: pausedNote.rep.name + ' now owns ' + list + '.' };
  }
  const livesIn = e => e.rep.name + ' (' + e.code + '): ' + (e.rep.travel ? 'travelling to ' + e.rep.travel.destination + ', arriving ' + clock(Date.parse(e.rep.travel.arrives_at)) : 'at ' + e.rep.location) + (e.host ? ', lives in ' + M.typeName(e.host.device_type) + ' ' + e.host.device_code : '') + ', owns ' + e.devices.length + (e.devices.length === 1 ? ' device' : ' devices');
  if (/^(?:(?:my|list|show|the|all|auto)\s+)*vessels$/.test(k)) { // who lives where, and what the automation for vessels would do next
    const l = [...devices, ...s.remote].filter(d => /_vessel$/.test(d.device_type)), at = d => d.travel ? 'travelling to ' + (d.travel.final_destination || d.travel.destination) : d.location ? 'at ' + d.location : 'no contact';
    return { text: l.map(d => { const e = s.all.find(x => x.rep.hosted_device_code === d.device_code); return name(d) + ': ' + at(d) + ', ' + (e ? e.rep.name + ' lives in it' : 'nobody lives in it'); }).join('\n') + (p.auto.vessels ? '\n' + fleetStatus(p, s, sp, planner.vesselless, clock) : '\nMore vessels are only printed on order. Type “auto vessels on” to let the plan do it.') };
  }
  if (/^(?:(?:my|list|show|the|all)\s+)*(?:replicants?|clones?)$/.test(k)) return { text: s.all.map(e => livesIn(e) + (s.all.length > 1 && (e === E || others(s).includes(e)) ? '. Its vessel helps with the print list at the base' : '')).join('\n') };
  if (/^(help|\?|commands)$/.test(k)) return { text: HELP };
  const trail = await trailCommand(text, { sp, planner, s, ok, pausedNote }); if (trail) return trail;
  if (/^pause\b|^stop( the)? plan/.test(k)) { planner.halt('you asked for it'); return { text: 'The plan is paused. Drones keep mining what they are on, and a running print or repair finishes.' }; }
  if (/^(resume|continue)\b/.test(k)) { if (unassigned(p) && !Object.values(p.auto).some(Boolean)) return { text: 'The plan is empty. Add something with “print …” or “repair …”.' }; Object.assign(p, { on: true, reason: '', failed: 0, place: p.place || s.place }); for (const d of Object.values(p.printer)) d.sent = 0; sp.save(); return { text: 'The plan is running again.' }; }

  // “consolidate all materials at HALPLON” is the same as “consolidate on”, and only the base can be the place
  if ((m = k.match(/^(?:please )?(?:try to )?(?:consolidate|gather|collect) (?:(?:all|the|my|of) )*(?:materials?|resources?|everything)(?: (?:at|in|to) (?:the |my )?(\S+))?[.!]?$/))) {
    const home = p.place || s.place; if (m[1] && home && !/^(base|home)$/.test(m[1]) && ![home, M.starOf(home)].includes(m[1].toUpperCase())) return { text: 'Materials are gathered at your base, ' + home + '. For another place, use “transport all from … to …”.' };
    return runCommand('consolidate on', { sp, planner, ok });
  }
  if ((m = k.match(/^(.+?) (on|off)$/))) {
    const w = m[1].replace(/^(?:auto(?:matic(?:ally)?)? )?(explor\w*|finish.*sites?|(?:drop|release|give up).*sites?|(?:print )?(?:searchers|survey drones)|repairs?|salvage|transports?|suppl(?:y|ies)|consolidat\w*|gather\w*|maintenance(?: drones?)?|(?:ftl )?beacons?|mining drones?|miners?|recall|footholds?|(?:galactic )?observatory|asteroids?|divert\w*(?: asteroids?)?|(?:propulsor )?reserve|(?:more |new |heaven )?vessels?|help|(?:help )?requests?|(?:hub )?upkeep)$/, '$1'), e = AUTO.find(([key]) => ({ explore: /^explor/, clearSites: /^finish/, dropSites: /^(drop|release|give up) /, printSearchers: /^(print )?(searchers|survey drones)$/, repairWorn: /^repair/, salvaging: /^salvage/, fetch: /^transport/, supply: /^suppl(y|ies)$/, gather: /^(consolidat|gather)/, maintain: /^(hub )?upkeep$/, guard: /^maintenance/, beacons: /^(ftl )?beacons?$/, miners: /^(mining drones?|miners?)$/, recall: /^recall$/, footholds: /^footholds?$/, observatory: /^(galactic )?observatory$/, divert: /^(asteroids?|divert)/, reserve: /reserve$/, vessels: /^((more|new|heaven) )?vessels?$/, help: /^(help|(help )?requests?)$/, awake: /^(stay|keep)( (my |the )?mac)? awake$/ })[key].test(w));
    if (e && !codes.length) { const enable = m[2] === 'on'; p.auto = { ...p.auto, [e[0]]: enable }; if (e[0] === 'guard') p.noGuard = []; if (e[0] === 'beacons') p.noBeacon = []; if (e[0] === 'miners') p.noMiner = []; if (e[0] === 'recall') p.noRecall = []; if (e[0] === 'help') p.noHelp = []; if (e[0] === 'divert') { p.noDivert = []; p.tooLate = []; } if (e[0] === 'footholds') { p.noFoothold = []; if (!enable && (p.nextFoothold || {}).auto) p.nextFoothold = null; } if (e[0] === 'gather' && enable) p.auto.supply = true; if (enable && unassigned(p) && !p.reason) Object.assign(p, { on: true, place: p.place || s.place }); sp.save(); return { text: (enable ? 'On: ' : 'Off: ') + e[2] + '.' + (e[0] === 'footholds' && !enable && p.foothold ? ventures(p).length > 1 ? ' The ones at ' + venturesText(ventures(p)) + ' are still set up, type “cancel foothold ' + p.foothold.star + '” to stop one.' : ' The one at ' + p.foothold.star + ' is still set up, type “cancel foothold” to stop it.' : '') + (p.on ? '' : ' The plan is paused, type “resume” to continue it.') }; }
  }

  const spare = parseReserve(text); if (spare) { // Propulsors that wait at the base for the next asteroid
    if (spare.off) { const n = dropReserve(planner, s); return { text: n ? 'The reserve of ' + n + ' Propulsors is called off. Those that are printed already stay at the base.' : 'There is no reserve of Propulsors.' }; }
    const cost = s.costs.propulsor, most = 50; if (!cost) return { text: 'You don’t have the blueprint of the Propulsor yet.' }; if (spare.n > most) return { text: 'At most ' + most + ' at a time, please.' };
    await addReserve(planner, spare.n, s); const total = M.RES.filter(r => cost[r] > 0), lacks = demand(p.prints, s.costs, s.stock), short = total.filter(r => lacks[r] > 0), one = spare.n === 1;
    return { text: spare.n + (one ? ' Propulsor gets' : ' Propulsors get') + ' printed after everything else on the list and ' + (one ? 'waits' : 'wait') + ' at ' + p.place + ' for the next asteroid. ' + (one ? 'It takes ' : 'Together they take ') + total.map(r => cost[r] * spare.n + ' ' + M.RES_NAME[r]).join(', ') + (short.length ? '. Of ' + short.map(r => M.RES_NAME[r]).join(', ') + ' there is not enough for the whole list yet.' : ', which is in stock.') + (p.reserve.n > spare.n ? ' The reserve is ' + p.reserve.n + ' in all.' : '') + (p.on ? '' : pausedNote) };
  }
  if ((m = text.match(/^(?:stop|cancel|end)\s+(?:the\s+|all\s+)*deliver(?:y|ies)(?:\s+(?:to|for)\s+(\S+?))?[.!]?$/i))) {
    const l = orders(p), bareWords = m[1] && starName(m[1], l.map(x => x.star)), a = p.delivery; if (!l.length) return { text: 'No delivery is running.' }; if (bareWords && !l.some(x => x.star === bareWords)) return { text: 'No delivery to ' + bareWords + ' is running.' };
    for (const k of pushes(p)) if ((!bareWords || bareWords === k.object) && l.some(x => x.goal === k.object)) cancelDivert(planner, s, k); // otherwise it would order them again at once
    for (const x of l) if (x.open.maintenance_drone > 0 && (!bareWords || x.star === bareWords)) p.noGuard = [...new Set([...(p.noGuard || []), x.star])]; // otherwise “auto maintenance” would order it again at once
    for (const x of l) if (x.beacon && x.open.ftl_beacon > 0 && (!bareWords || x.star === bareWords)) p.noBeacon = [...new Set([...(p.noBeacon || []), x.star])]; // the same for “auto beacons”
    for (const x of l) if (x.open.mining_drone > 0 && (!bareWords || x.star === bareWords)) p.noMiner = [...new Set([...(p.noMiner || []), x.star])]; // and for “auto mining drones”
    for (const x of l) if (x.help && (!bareWords || x.star === bareWords)) p.noHelp = [...new Set([...(p.noHelp || []), x.help])]; // for “auto help”
    for (const x of l) if (x.recall && (!bareWords || x.star === bareWords)) keepThere(p, x); // and for “auto recall”
    p.deliveries = bareWords ? (p.deliveries || []).filter(x => x.star !== bareWords) : []; if (!a || (bareWords && a.star !== bareWords)) { sp.save(); return { text: 'The delivery to ' + bareWords + ' is called off. Prints on the list stay on it.' }; } for (const t in a.open) a.open[t] = s.devices.filter(d => d.device_type === t && aboard(d, a.carrier)).length; a.fetch = {};
    const leftOver = toGoText(a.open); if (!leftOver && !(a.borrowed || []).length && !(a.patrol || []).length && !a.carrier) p.delivery = null; sp.save(); return { text: 'The delivery to ' + a.star + ' is called off. ' + (leftOver ? 'What is on the way still arrives. ' : '') + 'Prints on the list stay on it.' };
  }
  if (/^(?:re-?scan (?:all |the |my )*planets|scan (?:all |the |my )*planets again)$/.test(k)) { // otherwise daily for inhabited ones, every three days for the others
    const l = Object.values(p.scans ||= {}); for (const x of l) x.t = 0; sp.save();
    return { text: 'Free Survey Drones scan your ' + l.length + ' known planets again, one drone at a time in each system. Drones that hold a site open or are searching finish that first.' + (p.auto.explore ? '' : ' Type “explore on”, it is off at the moment.') + (p.on ? '' : pausedNote) };
  }
  const beaconPlaces = parseBeacons(text); if (beaconPlaces) { // An FTL Beacon has no drive and needs nothing else: take it there, detach it, and it transmits
    const all = footholdList(p, s, sp.now()), home = p.place || s.place, fresh = [], refused = [];
    if (!carriers(p, [...devices, ...s.remote], true).length) return { text: 'That needs a Surge Plate, and you have none. Type “print surge plate”.' }; if (!s.costs.ftl_beacon) return { text: 'You have no blueprint for an FTL Beacon yet.' };
    const everyone = beaconPlaces.length === 1 && /^(?:(?:all|every|each|any|the|my|other|remaining) )*(?:populated|inhabited) (?:planets?|places?|worlds?|moons?)$/i.test(beaconPlaces[0]); if (everyone) {
      const far = beaconless(p, s, sp, false); fresh.push(...beaconless(p, s, sp)); if (far.length) refused.push('Out of reach until you have a foothold there: ' + far.join(', ') + '.');
      if (!fresh.length) return { text: [populated(p, sp.d.responses).length ? 'Every populated planet in reach has an FTL Beacon or gets one already.' : 'No populated planet is known yet.', ...refused].join(' ') };
    } else for (const x of beaconPlaces) {
      const pl = x.match(/^planet\s+(\d+)$/i), [st, ...rest] = (pl ? M.starOf(home) + '-' + pl[1] : x).toUpperCase().split('-'), star = starName(st, all.map(q => q.star)), place = [star, ...rest].join('-'), present = all.find(q => q.star === star);
      if (!rest.length || /\s/.test(place)) refused.push('“' + x + '” is not a planet or moon, name one like ' + M.starOf(home) + '-4.'); else if (!present || !present.network.length) refused.push('I can’t reach ' + place + ', there is no FTL Relay of yours in ' + star + '.');
      else if ([...devices, ...s.remote].some(d => d.device_type === 'ftl_beacon' && d.location === place)) refused.push(place + ' has a beacon already.'); else if (orders(p).some(q => q.star === place && !q.help) || fresh.includes(place)) refused.push('A beacon for ' + place + ' is ordered already.');
      else if (!await sp.get('/locations/' + place).catch(() => null)) refused.push('The game knows no place called ' + place + '.'); else fresh.push(place);
    }
    if (fresh.length) await orderBeacons(planner, s, fresh, sp.now());
    return { text: [fresh.length ? (fresh.length > 1 ? fresh.length + ' FTL Beacons are' : 'An FTL Beacon is') + ' next on the print list. A Surge Plate takes ' + (fresh.length > 1 ? 'them' : 'it') + ' to ' + fresh.join(' and ') + ' before any other delivery. Type “cancel delivery to ' + fresh[0] + '” to call it off.' : '', ...refused].filter(Boolean).join(' ') + (p.on ? '' : pausedNote) };
  }
  const parsed = parseDelivery(text); if (parsed) { // New prints go to a foothold with the Surge Plate
    const all = footholdList(p, s, sp.now()), home = p.place || s.place, names = all.map(q => q.star); parsed.star = starName(parsed.star, names); if (parsed.from) parsed.from = starName(parsed.from, names); const x = all.find(q => q.star === parsed.star);
    if (x && x.base && parsed.printJob) { for (const [t, n] of Object.entries(parsed.what)) for (let i = 0; i < n; i++) await planner.addPrint(t); return { text: toGoText(parsed.what) + ' added to the print list.' + (p.on ? '' : pausedNote) }; }
    if (parsed.from === parsed.star) return { text: 'They are in ' + parsed.star + ' already.' };
    if (!x || (x.base && !parsed.from) || !x.network.length) return { text: parsed.star + (x && x.base ? ' is your base, and new drones are printed there already.' : ' has no foothold of yours yet. Type “foothold ' + parsed.star + '” to set one up.') };
    delete p.grounded; for (const d of devices) if (d.device_type === 'cargo_vessel') delete p.pinned[d.device_code]; const [carrier] = carriers(p, [...devices, ...s.remote]); if (!carrier) return { text: 'That needs a Surge Plate, and you have none. Type “print surge plate”.' };
    const belt = (M.stations(await sp.get('/locations/' + parsed.star).catch(() => null)).find(q => q.belt) || {}).code; if (!belt) return { text: 'I know no belt in ' + parsed.star + ', so there is nowhere to set the drones down.' };
    const before = orders(p).find(q => q.star === parsed.star), a = before || { star: parsed.star, goal: belt, home, open: {}, delivered: {}, carrier: null, borrowed: [], since: sp.now() }, printJob = [], shareNote = !before && p.delivery ? ' The delivery to ' + p.delivery.star + ' shares the Surge Plate with it.' : ''; let already = 0; const register = () => { if (!before) p.delivery ? (p.deliveries ||= []).push(a) : p.delivery = a; };
    if (parsed.from) { // Existing drones from another system: first those with nothing to do there
      const toFetch = a.fetch ||= {}, there = { ...s, devices: devices.filter(d => M.starOf(d.location) === parsed.from && !d.delivery && !chosen(p, d.device_code) && !d.controller_device_code) }, w = Object.entries(parsed.what).flatMap(([t, n]) => pickDrones(p, there, t, n)), wanted = Object.values(parsed.what).reduce((n, m) => n + m, 0), min = minimumAt(p, parsed.from, sp.now()), least = minimumText({ minimum: min }), stays = least ? (min === p.minimum ? ' Every system keeps at least ' : ' ' + parsed.from + ' keeps at least ') + least + '.' : '';
      const more = interruptible(p, there.devices.filter(d => !w.includes(d)), (parsed.what.survey_drone || 0) - w.filter(d => d.device_type === 'survey_drone').length, min), open = more.filter(d => d.tracking_site); w.push(...more); // the minimum counts without those that are leaving
      const careful = !more.length ? '' : ' ' + more.map(d => d.device_code).join(' and ') + (more.length > 1 ? ' are' : ' is') + ' busy there: ' + [more.length > open.length ? (more.length - open.length === 1 ? 'one search is' : more.length - open.length + ' searches are') + ' given up' : '', open.length ? (open.length === 1 ? 'one open site closes' : open.length + ' open sites close') : ''].filter(Boolean).join(', ') + ', once the ' + M.typeName(carrier.device_type) + ' has come for ' + (more.length > 1 ? 'them' : 'it') + '.';
      if (more.length && !ok) { if (a.fetch && !before) delete a.fetch; return { text: M.typeName(carrier.device_type) + ' ' + carrier.device_code + ' takes ' + w.map(d => M.typeName(d.device_type) + ' ' + d.device_code).join(', ') + ' from ' + parsed.from + ' to ' + a.goal + '.' + careful, question: 'Take them' }; }
      if (!w.length) return { text: 'I find no free ' + Object.keys(parsed.what).map(M.typeName).join(' or ') + ' in ' + parsed.from + '.' + stays };
      for (const d of w) { toFetch[d.device_code] = d.device_type; a.open[d.device_type] = (a.open[d.device_type] || 0) + 1; } register(); sp.save();
      return { text: M.typeName(carrier.device_type) + ' ' + carrier.device_code + ' picks up ' + w.map(d => M.typeName(d.device_type) + ' ' + d.device_code).join(', ') + ' in ' + parsed.from + ' and takes ' + (w.length === 1 ? 'it' : 'them') + ' to ' + a.goal + (capacity(carrier) === 1 && w.length > 1 ? ', one per flight' : '') + '.' + careful + (w.length < wanted ? ' More are not free there.' + stays : '') + shareNote + ' Type “cancel delivery” to call it off.' + (p.on ? '' : pausedNote) };
    }
    if (parsed.what.maintenance_drone) p.noGuard = (p.noGuard || []).filter(x => x !== parsed.star);
    if (parsed.what.mining_drone) p.noMiner = (p.noMiner || []).filter(x => x !== parsed.star);
    register(); for (const [t, n] of Object.entries(parsed.what)) { // Only what all deliveries together are still missing gets printed
      a.open[t] = (a.open[t] || 0) + n; const l = orders(p), toFetch = Object.assign({}, ...l.map(q => q.fetch || {})), wanted = l.reduce((m, q) => m + (q.open[t] || 0), 0);
      const present = p.prints.filter(q => q === t).length + s.running.filter(q => q.type === t).length - footholdWaits(p, devices, t) + Object.values(toFetch).filter(q => q === t).length + devices.filter(d => d.device_type === t && !toFetch[d.device_code] && (d.delivery || l.some(q => aboard(d, q.carrier)))).length, fresh = Math.min(n, Math.max(0, wanted - present)); already += n - fresh; for (let i = 0; i < fresh; i++) printJob.push(t);
    }
    if (printJob.length) { if (unassigned(p)) Object.assign(p, { on: true, reason: '', place: base(p, s) }); const i = p.prints.findIndex(t => (s.duration[t] || 0) > 3600); p.prints.splice(i < 0 ? p.prints.length : i, 0, ...printJob); } sp.save();
    return { text: M.typeName(carrier.device_type) + ' ' + carrier.device_code + ' takes ' + toGoText(a.open) + ' from ' + home + ' to ' + belt + ' as they are printed' + (capacity(carrier) === 1 ? ', one per flight' : '') + '. ' + (already ? already + ' of them ' + (already === 1 ? 'was' : 'were') + ' on the print list already. ' : '') + (printJob.length ? printJob.length + ' more ' + (printJob.length === 1 ? 'is' : 'are') + ' on it now. ' : '') + ((carrier.attached_devices || []).length ? 'The transporter on it waits at the base during a delivery. ' : '') + (shareNote ? shareNote.trim() + ' ' : '') + 'Type “cancel delivery” to call it off.' + (p.on ? '' : pausedNote) };
  }

  if ((m = k.match(/^(?:print|build|queue|add)\s+(.+)$/)) && !/^(queue|list|plan)$/.test(m[1]) && !COPY_INTO.test(k)) {
    const ship = m[1].match(/^(.+?)\s+(?:(?:on|with|by|in|at) (?:the |my )?(?:vessel|ship)|here)$/), shipPlace = s.place || (E.rep.travel || {}).destination; if (ship) m[1] = ship[1];
    const ahead = m[1].match(/^(.+?)\s+before\s+(?:the |my )?(.+)$/), later = ahead && findType(ahead[2], L.plans); if (ahead) { m[1] = ahead[1]; if (!later || !p.prints.includes(later)) return { text: later ? 'No ' + M.typeName(later) + ' is on the print list, so nothing can go before it.' : 'I don’t know the device “' + ahead[2] + '”.' }; }
    const firstUp = /\b(next|first|now)\b/.test(m[1]), count = Math.min(5, Number((m[1].match(/\b(\d)\b/) || [])[1]) || 1), type = findType(m[1].replace(/\b(next|first|now|an?|another|one|\d)\b/g, ''), L.plans);
    if (!type) return { text: 'I don’t know which device you mean. You can print: ' + L.plans.map(b => M.typeName(b.device_type)).join(', ') + '.' };
    if (ship && shipPlace && shipPlace !== s.here) { // the vessel is somewhere else: its own list, from the stock there
      if (!E.isPrinting) return { text: E.rep.name + ' lives in a device without a printer.' };
      p.onsite = { place: shipPlace, list: [...((p.onsite || {}).list || []), ...Array(count).fill(type)] }; if (!p.dropped.includes(shipPlace)) p.dropped.push(shipPlace); if (unassigned(p) && !p.on && !p.reason) Object.assign(p, { on: true, place: p.place || s.place }); sp.save();
      const y = planner.onsiteView(s, sp.now()).pop(); return { text: (count > 1 ? count + ' × ' : '') + M.typeName(type) + ' will be printed on your vessel at ' + shipPlace + (y.until ? ', done around ' + clock(y.until) : '. ' + y.reason) + '.' + (p.on ? '' : pausedNote) };
    }
    const noContact = !s.place && !s.printer.length; if (noContact && !p.place) return { text: 'The printer rests while you travel. Try again on arrival.' };
    for (let i = 0; i < count; i++) await planner.addPrint(type, firstUp, later);
    if (noContact) return { text: (count > 1 ? count + ' × ' : '') + M.typeName(type) + ' added to the print list. The printers at ' + p.place + ' are out of contact until your vessel arrives.' + (p.on ? '' : pausedNote) }; // on the way the server lists no devices, but the list is ours
    const d = (await planner.snapshot()).prints.filter(x => x.type === type), z = firstUp ? d[0] : d[d.length - 1];
    return { text: (count > 1 ? count + ' × ' : '') + M.typeName(type) + ' added to the print list.' + (z && z.from ? ' Expected to start around ' + clock(z.from) + (z.where ? ', ' + z.where : '') + '.' : /hours/.test((z || {}).reason) ? ' It starts more than 5 hours from now.' : ' The known sites don’t hold enough for it yet.') + (p.on ? '' : pausedNote) };
  }
  if ((m = k.match(/^(?:remove|drop|unqueue)\s+(.+)$/))) {
    const c = codes.find(x => p.repairs.includes(x)); if (c) { p.repairs = p.repairs.filter(x => x !== c); sp.save(); return { text: 'Repair of ' + c + ' removed from the plan.' }; }
    const type = findType(m[1].replace(/\s+(on|from) (the |my )?(vessel|ship)$/, ''), L.plans), i = p.prints.lastIndexOf(type), j0 = p.onsite ? p.onsite.list.lastIndexOf(type) : -1;
    if (j0 >= 0) { p.onsite.list.splice(j0, 1); sp.save(); return { text: M.typeName(type) + ' removed from the prints on your vessel.' }; } if (i < 0) return { text: 'That is not in the plan.' };
    const who = assignment(p, s.printer, sp.now()), open = p.prints.findLastIndex((t, j) => t === type && !who[j]), holder = open < 0 && s.printer.find(d => d.code === who[i]);
    if (holder) { // all of them wait at a printer for material already
      const j = holder.waitingPrints.indexOf(type); if (!holder.factory || j < 0) return { text: 'The printer already has it. ' + (holder.factory ? 'Try again in a moment.' : 'Use “Clear queue” in the printer section.') };
      await act(holder.code, { command: 'dequeue_print', index: j }); p.printer[holder.code].order = null;
    }
    p.prints.splice(open < 0 ? i : open, 1); const more = callOffVessel(p, type); sp.save(); return { text: M.typeName(type) + ' removed from the print list.' + more };
  }
  if (/^repair\b/.test(k)) {
    const choice = codes.length ? codes.map(device) : /\ball\b/.test(k) ? devices.filter(d => d.operational_capacity < 100 && mendable(s, d) && !(d.device_type === 'maintenance_drone' && s.bot && d.device_code === s.bot.device_code)).sort((a, b) => a.operational_capacity - b.operational_capacity) : [];
    if (!choice.length) return { text: codes.length || /\ball\b/.test(k) ? 'Nothing needs a repair here.' : 'Which device? For example “repair AD4828C7”.' };
    const bots = devices.filter(d => d.device_type === 'maintenance_drone'), worker = choice.find(d => bots.length && !bots.some(b => s.may(b, d)));
    if (worker) return { text: 'No Maintenance Drone may repair ' + name(worker) + '. It belongs to ' + (s.all.find(e => e.code === worker.replicant_code) || E).rep.name + ', and your replicants don’t share devices. Hand over a Maintenance Drone first.' };
    const tracking = choice.find(d => d.tracking_site); if (tracking && !ok) return { text: 'A repair switches ' + name(tracking) + ' off, and ' + tracking.tracking_site + ' would be lost.', question: 'Repair anyway' };
    if (unassigned(p)) Object.assign(p, { on: true, reason: '', place: base(p, s) });
    const fresh = choice.map(d => d.device_code).filter(c => !p.repairs.includes(c) && (p.running || {}).code !== c); p.repairs.push(...fresh); sp.save();
    return { text: fresh.length ? 'Repairs planned, one at a time: ' + fresh.join(', ') + '.' + (s.bot ? '' : ' They start once a Maintenance Drone is here.') + (choice.some(d => d.location !== s.here) ? ' ' + choice.filter(d => d.location !== s.here).map(d => d.device_code).join(', ') + ' will be repaired once back at ' + s.here + '.' : '') + pausedNote : 'Already planned.' };
  }
  if (/^(stop|end|cancel) (the |all )?transports?\b/.test(k)) { const ownOnes = p.transports.filter(a => !a.remote && !a.upkeep && !a.help); if (!ownOnes.length) return { text: p.transports.length ? 'Only automatic trips are running. Type “auto supply off”, “auto upkeep off” or “cancel complete” to stop them.' : 'No transport is running.' }; for (const a of ownOnes) a.open = {}; sp.save(); return { text: 'The transports stop. What is already loaded is still delivered.' + pausedNote }; }
  const tr = parseTransport(text);
  if (tr) {
    const placeInfo = t => /^((the|my|your) )*(heaven )?(vessel|ship)$|^here$/i.test(t.trim()) ? s.place : findPlace(t.replace(/^the /i, ''), s.system), from = placeInfo(tr.from), to = placeInfo(tr.to);
    if (!from || !to || from === to) return { text: from && to ? 'Both places are the same.' : 'I don’t know the place “' + (from ? tr.to : tr.from) + '”. Try “belt”, “planet 2” or a full name.' };
    const present = free(p, L.inv, from), open = Object.fromEntries(M.RES.map(r => [r, tr.what === 'everything' || tr.what[r] === Infinity ? present[r] : tr.what[r] || 0]).filter(([, n]) => n > 0)), shortOf = M.RES.filter(r => open[r] > present[r]);
    if (shortOf.length) return { text: from + ' has only ' + shortOf.map(r => present[r] + ' ' + M.RES_NAME[r]).join(' and ') + ' free.' };
    if (!amount(open)) return { text: 'There is nothing to pick up at ' + from + '.' };
    const fleet = [...devices, ...s.remote], allT = fleet.filter(d => isTransporter(d) && (!codes.length || codes.includes(d.device_code)) && (devices.includes(d) || interstellar(d, fleet))), can = allT.filter(d => canReach(d, fleet, from, to)), near = codes.length ? [] : can.filter(d => !interstellar(d, fleet)), w = near.length ? near : can; // what can fly between stars stays free for that
    if (!w.length) return { text: allT.length || M.starOf(from) !== M.starOf(to) ? 'None of your transporters can fly that route. Between star systems it takes a Cargo Freighter, or a Transport Hauler attached to a Surge Plate.' : 'You need a Transport Drone or Transport Hauler for that. Type “print transport drone”.' };
    const h = Object.values(p.helpRequests).find(x => { const f = missing(x, L.inv); return !x.settled && x.place !== to && amount(f) && Object.keys(f).every(r => present[r] >= f[r]) && Object.keys(f).some(r => present[r] - (open[r] || 0) < f[r]); });
    if (h && !ok) return { text: 'This also takes materials that “' + h.title + '” at ' + h.place + ' asks for: ' + amounts(h.needs) + '.', question: 'Transport anyway' };
    if (unassigned(p)) Object.assign(p, { on: true, reason: '', place: base(p, s) });
    for (const d of w) delete p.pinned[d.device_code];
    p.transports.push({ id: ++p.lastTransportId, from, to, open, delivered: {}, codes: codes.length || w.length < can.length ? w.map(d => d.device_code) : null }); if (!p.dropped.includes(to) && to !== s.here) p.dropped.push(to); p.dropped = p.dropped.filter(o => o !== from); sp.save();
    const trips = Math.ceil(amount(open) / w.reduce((a, d) => a + d.cargo_capacity, 0));
    return { text: amounts(open) + ' will be brought from ' + from + ' to ' + to + ' by ' + w.map(name).join(' and ') + ', in ' + trips + (trips > 1 ? ' trips' : ' trip') + (w.length > 1 ? ' each' : '') + '.' + pausedNote };
  }
  if ((m = text.match(/^(?:stop|cancel|end) (?:the )?(?:complet\w*|help\w*|requests?)(?:\s+(?:(?:at|for|on|of)\s+)?(.+))?$/i))) { // without a name all of them; the automation leaves them alone from then on
    const plain = t => String(t || '').toLowerCase().replace(/[^\w ]/g, '').trim(), at = m[1] && findPlace(m[1], s.system), own = [p.assist, ...Object.values(p.helps || {})].filter(Boolean);
    const ids = who !== E ? [(p.helps || {})[who.code]].filter(Boolean) : openRequests(p).filter(([id, h]) => m[1] ? id === m[1].toUpperCase() || h.place === at || plain(h.title) === plain(m[1]) : own.includes(id) || handled(p, id)).map(([id]) => id); if (!ids.length) return { text: m[1] ? 'No open request is known there.' : 'No handover is planned.' };
    leaveRequests(p, ids, devices); sp.save(); return { text: 'Nothing will be handed over' + (m[1] || ids.length > 1 ? ' for ' + ids.map(id => '“' + p.helpRequests[id].title + '” at ' + p.helpRequests[id].place).join(' and ') : '') + '.' + (p.auto.help ? ' Type “complete ' + p.helpRequests[ids[0]].place + '” if you change your mind.' : '') };
  }
  const there = text.match(GO_COMPLETE);
  if ((m = there || text.match(/^(?:complete|fulfill?|resolve)\s+(?:the\s+)?(?:(?:request|event)\s+)?(?:(?:at|from|on)\s+)?(.+)$/i))) {
    const plain = t => String(t || '').toLowerCase().replace(/[^\w ]/g, '').trim(), goal = findPlace(m[1], s.system), open = Object.entries(p.helpRequests).filter(([, x]) => !x.settled), titled = open.filter(([, x]) => plain(x.title) === plain(m[1])), [des, h] = open.find(([d, x]) => d === m[1].toUpperCase() || x.place === goal) || (titled.length === 1 ? titled[0] : []);
    const things = h ? missingDevices(h, s) : []; if (things.length) { p.noHelp = (p.noHelp || []).filter(id => id !== des); delete h.stuck; sp.save(); return { text: '“' + h.title + '” at ' + h.place + ' also asks for ' + devicesText(things) + '. ' + (p.auto.help ? 'They get printed and brought there, and then a free vessel hands everything over.' + pausedNote : 'Type “auto help on” to have that printed and brought there.') }; }
    if (!h) return { text: titled.length > 1 ? 'Which one? “' + titled[0][1].title + '” is open at ' + titled.map(([, x]) => x.place).join(' and ') + '.' : 'No open request is known there.' };
    if (ok) p.noHelp = (p.noHelp || []).filter(id => id !== des);
    // Another replicant does it if it is named, or if the vessel of the plan is far away
    const gone = away(p) || underway(p), helper = who !== E ? who : gone && named.who !== E ? others(s).find(e => !(p.helps || {})[e.code]) : null;
    if (helper) {
      const n = helper.rep.name, f = missing(h, L.inv), what = n + ' flies to ' + h.place + ' and hands over ' + needsText(h) + ' for “' + h.title + '”' + (amount(f) ? ' as soon as the materials are there. ' + amounts(f) + ' still ' + (amount(f) === 1 ? 'has' : 'have') + ' to come' : '') + '.' + (h.reward ? ' You get ' + h.reward + '.' : '');
      if (!canHelp(helper)) return { text: grounds(helper) };
      if (!ok) return { text: what + ' You can’t take it back.', question: 'Hand over' };
      if (p.assist === des) p.assist = null; for (const c of Object.keys(p.helps || {})) if (p.helps[c] === des) delete p.helps[c]; (p.helps ??= {})[helper.code] = des; delete (p.departures || {})[helper.code]; sp.save(); return { text: what + ' Now: ' + helpStatus(p, s, helper.code) + '. Type “cancel complete” to call it off.' + pausedNote };
    }
    if (there && s.place !== h.place && !gone) { // “fly to … to complete …” with the vessel of the plan
      const f = missing(h, L.inv), what = 'Your vessel flies to ' + h.place + ' and hands over ' + needsText(h) + ' for “' + h.title + '”' + (amount(f) ? ' as soon as the materials are there' : '') + '.' + (h.reward ? ' You get ' + h.reward + '.' : ''); if (!ok) return { text: what + ' You can’t take it back.', question: 'Hand over' };
      p.assist = des; p.departure = h.place; sp.save(); return { text: what + ' Type “cancel complete” to call it off.' + pausedNote };
    }
    const f = missing(h, L.inv), leftOver = [amount(f) ? h.place + ' still needs ' + amounts(f) + '.' : '', s.place !== h.place ? 'Your vessel has to be at ' + h.place + ' for that. Type “travel to ' + h.place + '”.' : ''].filter(Boolean).join(' ');
    if (leftOver && !ok) return { text: leftOver + ' Hand over ' + needsText(h) + ' for “' + h.title + '” as soon as both are there? You can’t take it back.' + (h.reward ? ' You get ' + h.reward + '.' : ''), question: 'Hand over then' };
    if (leftOver) { if (unassigned(p) && !p.reason) Object.assign(p, { on: true, place: p.place || s.place }); p.assist = des; sp.save(); return { text: '“' + h.title + '” will be completed as soon as your vessel and the materials are at ' + h.place + '. Type “cancel complete” to call it off.' + (p.on ? '' : pausedNote) }; }
    if (!ok) return { text: 'Hand over ' + needsText(h) + ' for “' + h.title + '”? You can’t take it back.' + (h.reward ? ' You get ' + h.reward + '.' : ''), question: 'Hand over' };
    await handOver(planner, s, des, h); return { text: '“' + h.title + '” is completed.' + (h.reward ? ' You get ' + h.reward + '.' : '') };
  }
  if (/^(?:stop|cancel|end) (?:the )?(?:replicat\w*|clon\w*)$/.test(k)) { const z = p.clone, more = callOffVessel(p); p.clone = null; sp.save(); return { text: z ? 'Your replicant will not be copied.' + more : 'No copy is planned.' }; }
  if (/^(replicate|clone (me|myself|my replicant|nico\S*))\b/.test(k) || COPY_INTO.test(k)) {
    const want = codes[0] ? null : wantedHost(k);
    const z = codes[0] && device(codes[0]); if (z && !(z.features || []).includes('cradle')) return { text: name(z) + ' can’t house a replicant. That takes a System Hub, a Matrix Container or a vessel.' };
    if (z && s.all.some(e => e.rep.hosted_device_code === z.device_code)) return { text: 'A replicant already lives in ' + name(z) + '.' };
    const open = ['empty_replicant_matrix', ...(z ? [] : [want || 'system_hub'])].filter(t => !(t === 'system_hub' ? devices.some(d => d.device_type === t) : available(p, s, t)) && !p.prints.includes(t) && !s.running.some(x => x.type === t)); if (open.length) return { text: 'That also takes ' + open.map(t => 'a new ' + M.typeName(t)).join(' and ') + '. Type “print ' + M.typeName(open[0]).toLowerCase() + '” first.' };
    const where = z ? name(z) : hostName(want); if (!ok) return { text: 'Copy ' + original(p, s, want || (z || {}).device_type).rep.name + ' into ' + where + '? The new replicant stays for good, and the matrix is used up.', question: 'Replicate' };
    if (unassigned(p) && !p.reason) Object.assign(p, { on: true, place: p.place || s.place }); p.clone = { goal: z ? z.device_code : null, ...(want ? { want } : z && /_vessel$/.test(z.device_type) ? { want: z.device_type } : {}), since: sp.now() }; sp.save();
    return { text: original(p, s, p.clone.want).rep.name + ' will be copied into ' + where + ', ' + waitsFor(p, s) + '. Type “cancel replicate” to call it off.' + pausedNote };
  }
  if ((m = k.match(/^(?:stop|cancel|end) (?:the |my |all |all the )?(?:galactic )?observator(?:y|ies)(?: moves?| trips?| search(?:es)?)?(?: (?:(?:to|at|from|in) )?([a-z0-9_-]+))?$/))) { // the automation would order the next trip at once, so without a name it goes off too, and with one that star is left out
    const x = m[1] && M.starOf(m[1].toUpperCase()), l = searches(p).filter(u => !x || u.hub === x || M.starOf(u.goal) === x), off = p.auto.observatory && !x; if (!l.length) return { text: x ? 'No Galactic Observatory is ordered to ' + x + '.' : 'No order for a Galactic Observatory is running.' };
    for (const u of l) { if (u.borrowed) Object.assign(u, { finished: true, carrier: null }); else drop(p, u); const star = M.starOf(u.goal); if (x && p.auto.observatory && !(p.watched || {})[star]) watch(p, star, { skipped: true }, sp.now()); } if (off) p.auto = { ...p.auto, observatory: false }; sp.save();
    return { text: (l.length > 1 ? 'The Galactic Observatories stay where they are.' : 'The Galactic Observatory' + (l[0].hub ? ' ' + l[0].hub : '') + ' stays where it is.') + ' Folding, a flight or a search that has started still finishes.' + (off ? ' The automation for ' + (scopes(s).length > 1 ? 'them' : 'it') + ' is off now, type “auto observatory on” to let ' + (scopes(s).length > 1 ? 'them go on by themselves.' : 'it go on by itself.') : x && p.auto.observatory ? ' The automation sends it elsewhere, not to ' + M.starOf(l[0].goal) + '.' : '') };
  }
  if ((m = text.match(/^(?:skip|leave out)\s+(.+?)\s+(?:with|for)\s+(?:the\s+)?(?:galactic\s+)?observator(?:y|ies)[.!]?$/i))) { // for example what it had searched from before the plan kept a list
    const known = new Set([...knownStars(sp.d.responses).keys(), ...[...devices, ...s.remote].map(d => M.starOf(d.location)).filter(Boolean)]), l = m[1].toUpperCase().split(/\s*,\s*(?:AND\s+)?|\s+AND\s+/).map(x => starName(x, [...known])), wrong = l.filter(x => !known.has(x)); if (wrong.length) return { text: 'I don’t know the star ' + wrong.join(' or ') + '.' };
    for (const x of l) watch(p, x, { skipped: true }, sp.now()); sp.save(); return { text: 'No Galactic Observatory will be sent to ' + (l.length > 1 ? l.slice(0, -1).join(', ') + ' or ' + l.at(-1) : l[0]) + ' by itself.' };
  }
  if (/^(?:show |list |where is |where are )?(?:the |my |all )?(?:galactic )?observator(?:y|ies)$/.test(k)) {
    const l = scopes(s); if (!l.length) return { text: 'You have no Galactic Observatory yet. Type “print galactic observatory” first.' }; const seen = Object.entries(p.watched || {}).sort((a, b) => a[1].t - b[1].t).map(([star, x]) => star + (x.found >= 0 && x.found !== null ? ' (' + x.found + (x.found === 1 ? ' new star)' : ' new stars)') : x.refused ? ' (refused)' : x.skipped ? ' (left out)' : ''));
    const next = posts(p, s, knownStars(sp.d.responses)).slice(0, 5), says = h => { const u = orderOf(p, h); return name(h) + (h.location ? ' at ' + h.location : ' under way') + ': ' + (u ? nextSearch(p, s, sp.now(), u).text + (u.look ? ' until ' + clock(u.look.until) : '') : idleStatus(p, s, sp, h)) + '.'; };
    return { text: l.map(says).join('\n') + (seen.length ? '\nSearched from: ' + seen.join(', ') + '.' : '') + (next.length ? (next.some(x => x.towards) ? '\nNext among your other footholds: ' : '\nEmptiest sky among your other footholds: ') + next.map(x => x.star + ' (' + (x.towards ? 'towards ' + x.towards + ', ' : '') + x.known + ' known on that side, ' + x.all + ' around it)').join(', ') + '.' : '') };
  }
  const look = /^(?:prospect|(?:look|search) for (?:new |unknown |undiscovered |more )?stars)$/.test(k); // the Galactic Observatory: from where it stands, or after a flight to another system
  if (look || (m = text.match(/^(?:move|bring|send|fly|take|relocate)\s+(?:(?:the|my|an|one)\s+)?(?:galactic\s+)?observatory\s+(?:[0-9a-f]{8}\s+)?(?:to|at|in)\s+(?:the\s+)?(.+?)(?:,?\s+and\s+(?:then\s+)?(?:prospect|look|search)\b.*)?$/i))) {
    const l = scopes(s), idle = l.filter(d => !orderOf(p, d)), h = codes[0] ? l.find(d => d.device_code === codes[0]) : (look && idle.find(d => d.location && !(p.watched || {})[M.starOf(d.location)])) || idle[0] || l.find(d => orderOf(p, d).auto) || l[0], incoming = p.prints.includes('galactic_observatory') || s.running.some(x => x.type === 'galactic_observatory'); if (!h && (codes[0] || !incoming)) return { text: codes[0] ? codes[0] + ' is no Galactic Observatory.' : 'You have no Galactic Observatory yet. Type “print galactic observatory” first.' };
    let goal = look ? (h ? h.location : s.here) : await resolvePoint(sp, s, m[1]); if (!goal) return { text: look ? 'The Galactic Observatory is on its way, wait until it has arrived.' : 'I don’t know an L4 or L5 point at “' + m[1] + '”. Name a scanned system, a planet or the point itself, for example “move observatory to ' + M.starOf(s.here) + '-1-L5”.' };
    if (!look && !/-L[45]$/i.test(m[1]) && ventures(p).some(k => k.point === goal)) goal = goal.replace(/L\d$/, x => x === 'L4' ? 'L5' : 'L4'); // that one is for the FTL Relay
    const from = M.starOf(h ? h.location : s.here), star = M.starOf(goal), far = !!from && from !== star, link = [...devices, ...s.remote].some(d => /^(ftl_relay|system_hub)$/.test(d.device_type) && running(d) && M.starOf(d.location) === star) || ventures(p).some(k => k.star === star);
    if (far && !link) return { text: star + ' has no foothold of yours, so the Surge Plate could not be reached there. Type “foothold ' + star + '” first.' };
    const what = (h ? name(h) : 'The Galactic Observatory, once it is printed,') + (far ? ' looks for new stars from ' + from + ' first. Then a Surge Plate takes it to ' + goal + ', where it looks again. For the flight it is folded and unfolded, ' + duration(.3 * (s.duration.galactic_observatory || 28800)) + ' each.' : ' looks for new stars from ' + star + '.') + ' Each star can only be searched from once.'; if (!ok) return { text: what, question: far ? 'Move the Observatory' : 'Start the search' };
    if (unassigned(p) && !p.reason) Object.assign(p, { on: true, place: p.place || s.place }); const old = p.observatories.find(u => u.hub === (h ? h.device_code : null)), u = { ...((old || {}).borrowed ? { borrowed: old.borrowed } : {}), kind: 'galactic_observatory', goal, hub: h ? h.device_code : null, searched: {}, since: sp.now() }; if (old) drop(p, old); p.observatories.push(u); sp.save();
    return { text: what + ' Now: ' + nextSearch(p, s, sp.now(), u).text.replace(/^next: /, '') + '. Type “cancel observatory” to call it off.' + (p.on ? '' : pausedNote) };
  }
  if (/^(?:stop|cancel|end) (?:the )?(?:(?:system )?hub(?: move| trip)?|(?:move|moving) (?:of )?(?:the )?(?:system )?hub)$/.test(k)) { const u = p.hubMove; if (!u || u.finished) return { text: 'No move of a System Hub is planned.' }; if (u.borrowed) Object.assign(u, { finished: true, carrier: null }); else p.hubMove = null; sp.save(); return { text: 'The System Hub stays where it is. Folding or a flight that has started still finishes.' }; }
  if ((m = text.match(/^(?:move|bring|send|fly|settle|install|relocate)\s+(?:(?:the|my)\s+)?(?:system\s+)?hub\s+(?:[0-9A-F]{8}\s+)?(?:to|at|in)\s+(?:the\s+)?(.+?)(?:,?\s+and\s+(?:then\s+)?(?:activate|switch|turn)\b.*)?$/i))) {
    const goal = await resolvePoint(sp, s, m[1]); if (!goal) return { text: 'I don’t know an L4 or L5 point at “' + m[1] + '”. Name a scanned system, a planet or the point itself, for example “move hub to ' + M.starOf(s.here) + '-1-L5”.' };
    const hubs = [...devices, ...s.remote].filter(d => d.device_type === 'system_hub'), incoming = p.prints.includes('system_hub') || s.running.some(x => x.type === 'system_hub'), h = codes[0] ? device(codes[0]) : hubs.find(d => !running(d)) || (incoming ? null : hubs[0]);
    if (h ? h.device_type !== 'system_hub' : !incoming) return { text: h ? name(h) + ' is not a System Hub.' : 'You have no System Hub yet. Type “print system hub” first.' };
    if (h && h.location === goal && running(h)) return { text: name(h) + ' is already active there.' };
    const far = M.starOf(h ? h.location : s.here) !== M.starOf(goal), w = wardsAt(s, M.starOf(goal)), what = h ? name(h) : 'the System Hub';
    if (!ok) return { text: 'Bring ' + what + ' to ' + goal + ' and activate it there?' + (h && running(h) ? ' It stops protecting ' + M.starOf(h.location) + ' right away.' : '') + (far ? ' It has to be folded for the flight and unfolded there, ' + duration(.3 * (s.duration.system_hub || 57600)) + ' each.' : '') + (w.length ? ' ' + w.map(name).join(' and ') + ' gets switched off for it, a ward and a hub don’t work in the same system.' : ''), question: 'Move the hub' };
    if (unassigned(p) && !p.reason) Object.assign(p, { on: true, place: p.place || s.place }); p.hubMove = { ...((p.hubMove || {}).borrowed ? { borrowed: p.hubMove.borrowed } : {}), goal, hub: h ? h.device_code : null, since: sp.now() }; sp.save();
    return { text: 'The move to ' + goal + ' is planned. The System Hub ' + nextStep(p, s, sp.now()).text.replace(/^next: /, 'starts now: ') + '. Type “cancel hub move” to call it off.' + pausedNote };
  }
  if (who !== E && (p.departures || {})[who.code] && /^(stay|cancel (the )?(departure|flight|travel|trip))$/.test(k)) { delete p.departures[who.code]; sp.save(); return { text: who.rep.name + ' stays here.' }; }
  if (/^(stay|cancel (the )?(departure|flight|travel|trip))$/.test(k)) { const later = Object.keys(p.departures || {}).length; p.departures = {}; const auto = p.auto.footholds, z = [p.scouting, ...ventures(p)].find(o => o && o.who) || p.departure || p.scouting || p.foothold || p.nextFoothold || queue(p).length || (p.sol && !p.sol.sent) || onTrail(p); if (auto) p.auto.footholds = false; if (onTrail(p)) p.trail.finished = sp.now(); p.footholdQueue = []; if (p.sol && !p.sol.sent) p.sol = null; p.departure = p.scouting = p.nextFoothold = null; keepVentures(p, []); sp.save(); return { text: (z || later ? E.rep.travel ? 'Nothing more is planned after this flight.' : (later || z.who ? 'Your vessels stay' : 'Your vessel stays') + ' here.' : 'No departure is planned.') + (auto ? ' The automation for footholds is off now, type “auto footholds on” to go on.' : '') }; }
  if ((m = k.match(/^(?:let (?:my |the )?replicants? )?share (?:my |their |all )?devices(?: (on|off))?$/))) { // an account setting, so it always asks
    const to = m[1] === 'off' ? 'individual' : 'shared', now = s.L.account.replicant_cooperation || 'individual'; if (now === to) return { text: to === 'shared' ? 'Your replicants share all devices already.' : 'Every replicant uses only its own devices already.' };
    if (!ok) return { text: to === 'shared' ? 'Let all your replicants use each other’s devices? This changes a setting of your account at replicant.space, for all devices and replicants. Nothing changes owner, other players get no access, and “share devices off” takes it back.' : 'Let every replicant use only its own devices again? This changes a setting of your account at replicant.space.' + (p.sol ? ' The trip to Sol then waits.' : ''), question: to === 'shared' ? 'Share devices' : 'Stop sharing' };
    await sp.act('PATCH', '/accounts/me', { replicant_cooperation: to }, 'You decided how your replicants share devices'); sp.expire(['account']); sp.save(); return { text: to === 'shared' ? 'Your replicants now share all devices. Type “share devices off” to take it back.' : 'Every replicant uses only its own devices again.' };
  }
  if (/^(?:stop|cancel|end) (?:the |my )?(?:(?:trip|course|travel|journey) (?:to|for) )?sol(?: trip)?$/.test(k)) {
    const u = p.sol; if (!u) return { text: 'No trip to Sol is planned.' }; if (away(p)) { u.stay = true; sp.save(); return { text: E.rep.name + ' stays at Sol. Until it is back, its vessel at home stands empty and its orders wait. Type “come back from Sol” to bring it back.' }; }
    p.sol = null; sp.save(); return { text: u.sent ? 'The order is over. The Maintenance Drone still repairs the slingshot.' : 'The trip to Sol is called off. The slingshot stays where it is.' };
  }
  if (/^(?:cancel|stop|abandon|give up) (?:the |all )?simulations?$/.test(k)) {
    if (!p.sim) return { text: 'No simulation is ordered.' }; if (p.sim.run && !ok) return { text: 'Give up “' + simTitle(p.sim, p.sim.run.scenario) + '”? The attempt scores nothing, and its Compute Cores are spent.', question: 'Give it up' };
    return { text: await giveUpSimulations(planner) };
  }
  if (/^(?:go on|continue|resume)(?: with)?(?: the)? simulations?$/.test(k)) { if (!p.sim) return { text: 'No simulation is ordered. Type “run the simulations” for that.' }; p.sim.held = null; sp.save(); return { text: 'The simulations go on: ' + nextSimStep(p, s, sp.now()).text.replace(/^next: /, 'next, ') + '.' }; }
  if (/^(?:show |list )?(?:the )?(?:simulation )?scenarios$/.test(k)) return { text: await scenarios(planner) };
  if (/^(?:show )?(?:the )?simulations? log$/.test(k)) return { text: journal(planner) };
  if (/^(?:the )?simulations?$/.test(k)) {
    const u = p.sim, runs = ((await sp.get('/accounts/simulations').catch(() => null)) || {}).simulations || []; const l = runs.filter(x => x.score_seconds > 0).slice(0, 8).map(x => (x.scenario_name || M.typeName(x.scenario_code)) + ': ' + duration(x.score_seconds) + ', ' + x.resources_mined + ' mined');
    return { text: [u ? nextSimStep(p, s, sp.now()).text.replace(/^next: /, 'Next, ') + (u.list.length > 1 || !u.run ? '. Still to play: ' + u.list.map(c => simTitle(u, c)).join(', ') : '') : 'No simulation is ordered. Type “run the simulations” for that.', ...l].join('\n') };
  }
  if ((m = k.match(/^(?:please )?(?:run|play|enter|start|do)(?: the| all)*(?: mining| timed)? simulations?(?: (.+))?$/)) || ((m = k.match(/^(?:run|play|enter|start) (.+?)(?: simulations?| scenarios?)?$/)) && Object.values(SCENARIOS).some(([n]) => m[1].includes(n.toLowerCase())))) {
    if (p.sim) { // one more for the replicant that is at it already
      const more = Object.entries(SCENARIOS).filter(([c, [n]]) => (m[1] || '').includes(n.toLowerCase()) && !p.sim.list.includes(c)).map(([c]) => c);
      if (more.length) { const what = p.sim.name + ' plays ' + more.map(c => simTitle(p.sim, c) + ((p.sim.done || []).some(x => x.code === c) ? ' once more' : '')).join(' and ') + ' after the others' + (more.some(c => SCENARIOS[c][1]) ? ', as long as its Compute Cores last.' : '. That costs nothing.'); if (!ok) return { text: what, question: 'Add it' }; for (const c of more) { const i = p.sim.list.findIndex(x => SCENARIOS[c][1] && SCENARIOS[x] && !SCENARIOS[x][1] && !(p.sim.run && p.sim.run.scenario === x)); p.sim.list.splice(i < 0 ? p.sim.list.length : i, 0, c); } sp.save(); return { text: what }; } // what costs nothing comes last
    }
    if (p.sim) return { text: 'The simulations are ordered already: ' + nextSimStep(p, s, sp.now()).text.replace(/^next: /, 'next, ') + '.' };
    const picked = Object.entries(SCENARIOS).filter(([, [n]]) => (m[1] || '').includes(n.toLowerCase())).map(([c]) => c); if (m[1] && !picked.length) return { text: 'I know these simulations: ' + Object.values(SCENARIOS).map(([n]) => n).join(', ') + '.' };
    const list = picked.length ? picked : Object.keys(SCENARIOS), e = who !== E ? who : others(s).find(x => atBase(p, s, x)); if (!e || !flies(e)) return { text: e ? grounds(e) : 'That needs another replicant with a vessel at the base, the one of the plan stays free.' };
    const count = list.reduce((a, c) => a + SCENARIOS[c][1], 0);
    if (!shares(s)) return { text: 'Your replicants may not use each other’s devices yet. Type “share devices” first.' }; if (count && !s.costs.compute_core) return { text: 'A simulation costs Compute Cores, and you don’t know their blueprint yet.' };
    const what = e.rep.name + ' flies to the datacentre at ' + SIMULATOR + ' and plays ' + list.map(c => SCENARIOS[c][0]).join(', ') + (count ? '. That uses up ' + count + (count === 1 ? ' Compute Core' : ' Compute Cores') + ', as many as fit aboard, and brings' : '. That costs nothing and brings') + ' no XP, only a time for the leaderboard. Meanwhile it can’t do anything else, and its devices here go to another replicant at the base.';
    if (!ok) return { text: what, question: 'Run them' };
    p.sim = { who: e.code, name: e.rep.name, home: p.place || s.place, list, since: sp.now(), site: null, offers: null, run: null, done: [], logs: [] }; sp.save(); return { text: what + ' Type “simulations” to follow it, “cancel simulations” to call it off.' + pausedNote };
  }
  if (/^(?:cancel|stop|end) (?:the |all |doing )?(?:the )?(?:station |colony )?jobs?(?: (?:at|for) .+)?$/.test(k)) return { text: p.jobs ? endJobs(planner, s) : 'No station jobs are ordered.' };
  if (/^(?:abandon|give up) (?:the |this |that )?(?:station |colony )?job$/.test(k)) { if (!p.jobs || !p.jobs.job) return { text: 'No station job has been taken.' }; if (!ok) return { text: 'Abandon “' + p.jobs.job.title + '” at ' + p.jobs.station + '? That costs reputation with whoever posted it.', question: 'Abandon it' }; return { text: await abandonJob(planner) }; }
  if (/^(?:go on|continue|resume)(?: with)?(?: the)? (?:station |colony )?jobs?$/.test(k)) { if (!p.jobs) return { text: 'No station jobs are ordered. Type “do station jobs at Thalassa” for that.' }; resumeJobs(planner); return { text: 'The station jobs go on: ' + nextJobStep(p, s, sp.now()).text.replace(/^next: /, 'next, ') + '.' }; }
  if (/^(?:show )?(?:the |my )?(?:station|colony) jobs?$/.test(k)) return { text: p.jobs ? jobsStatus(p, s, sp.now(), clock) : 'No station jobs are ordered. Type “do station jobs at Thalassa” for that.' };
  if ((m = k.match(/^(?:please )?(?:(?:do|take|run|start|work|get|finish|complete) )?(?:on )?(?:the |some |all )?(?:(\d{1,2}) )?(?:station |colony )?jobs? (?:at|for|in|on) (?:the )?(.+?)(?: station)?$/))) {
    if (p.jobs) return { text: 'Station jobs are ordered already: ' + nextJobStep(p, s, sp.now()).text.replace(/^next: /, 'next, ') + '.' };
    const l = await stations(sp), at_ = l.find(x => [x.slug.replace(/_/g, ' '), x.name.toLowerCase(), x.name.toLowerCase().replace(/ station$/, ''), x.place.toLowerCase(), M.starOf(x.place).toLowerCase()].includes(m[2])); if (!at_) return { text: 'I don’t know that station. There are ' + l.map(x => x.name).join(', ') + '.' };
    const e = who !== E ? who : s.all.find(x => p.sim && x.code === p.sim.who && flies(x)) || others(s).find(x => atBase(p, s, x)); if (!e || !flies(e)) return { text: e ? grounds(e) : 'That needs another replicant with a vessel at the base, the one of the plan stays free.' };
    if (!shares(s)) return { text: 'Your replicants may not use each other’s devices yet. Type “share devices” first.' }; if (!s.costs.cargo_freighter) return { text: 'That needs a Cargo Freighter for the materials, and you don’t know its blueprint yet.' };
    const count = Number(m[1]) || null, busy = p.sim && p.sim.who === e.code, what = e.rep.name + ' flies to ' + at_.name + ' at ' + at_.place + (busy ? ', once its simulations are over,' : '') + ' and does ' + (count ? count + (count === 1 ? ' job' : ' jobs') : 'jobs, three at least, until it leads the list there') + ', one after the other. A Cargo Freighter of its own brings the materials; if there are only two so far, a third one is printed first. A job that can’t be finished in time is left alone. Afterwards ' + e.rep.name + ' stays there and the freighter comes home.';
    if (!ok) return { text: what, question: 'Do them' };
    const home = p.place || s.place; if (unassigned(p) && !p.reason) Object.assign(p, { on: true, place: home }); p.jobs = { who: e.code, name: e.rep.name, ship: e.rep.hosted_device_code, home, slug: at_.slug, station: at_.name, place: at_.place, goal: count, since: sp.now(), done: [], job: null, stats: null, board: null, no: {}, freight: null, sent: null };
    sp.save(); return { text: what + ' Type “station jobs” to follow it, “cancel station jobs” to call it off.' + (p.on ? '' : pausedNote) };
  }
  if (/^(?:cancel|stop|skip) (?:the )?(?:shopping|shop)(?: trip)?(?: (?:at|to|in) sol)?$/.test(k)) { if (!p.shop) return { text: 'No shopping is planned.' }; const text = callOff(p); sp.save(); return { text }; }
  if (/^(?:go |please )?(?:shop|shopping|(?:make |plan )?(?:a |the )?shopping trip|visit riker(?:[’']?s)?(?: shop| trading post)?)(?: (?:at|to|in) (?:sol|riker(?:[’']?s)?(?: shop| trading post)?))?$/.test(k)) {
    if (p.shop) return { text: 'The shopping at Sol is ordered already: ' + nextShopStep(p, s, sp.now()).text.replace(/^next: /, 'next, ') + '.' };
    const home = p.place || s.place, e = who !== E ? who : settlers(s).find(x => atBase(p, s, x)); if (!e || !flies(e) || racer(e)) return { text: e ? grounds(e) : 'That needs another replicant with a HEAVEN Vessel at the base.' };
    if (!shares(s)) return { text: 'Your replicants may not use each other’s devices yet. Type “share devices” first.' }; if (![...devices, ...s.remote].some(d => d.device_type === 'cargo_freighter')) return { text: 'That needs a Cargo Freighter for the payment, because a HEAVEN Vessel has no room for materials. Type “print cargo freighter”.' };
    if (!devices.some(d => d.device_type === 'autofactory')) return { text: 'That needs an Autofactory, which takes the devices apart.' };
    const what = e.rep.name + ' flies to Riker’s shop at ' + PLACE + ' and buys one of each device you can’t print yet, a Belt Surveyor first. A Cargo Freighter brings ' + amounts(LOAD) + ' as payment and belongs to ' + e.rep.name + ' from then on, and a Surge Platform carries home what doesn’t fit into the vessel; without a free one it is printed first. At home the Autofactory takes the new devices apart, which destroys them and brings their blueprints. What the shop has changes daily at 8:00 UTC.' + (p.divert && p.prints.includes('propulsor') ? ' The Propulsors for ' + p.divert.object + ' get printed first.' : '');
    if (!ok) return { text: what, question: 'Shop at Sol' };
    if (unassigned(p) && !p.reason) Object.assign(p, { on: true, place: home }); p.shop = { who: e.code, home, since: sp.now() }; sp.save(); return { text: what + ' Type “cancel shopping” to call it off.' + (p.on ? '' : pausedNote) };
  }
  if (/^(?:come|get|go|travel|bring me|return|teleport) (?:back |home |back home )?from sol$/.test(k)) { if (!away(p)) return { text: E.rep.name + ' is not at Sol.' }; Object.assign(p.sol, { stay: false, anyway: !p.sol.stay, backTries: 0, back: null, reported: null }); sp.save(); return { text: E.rep.name + ' comes back through the slingshot at Sol, once it is scanned. Type “plan” to follow it.' }; }
  if ((m = k.match(/^(?:(?:set|plot|take) (?:a |the )?course (?:for|to)|(?:travel|fly|go|jump|teleport|return|trip|journey)(?: back)? to) (?:the )?sol(?: system)?( and stay(?: there)?)?$/))) { // the last tutorial
    if (p.sol) return { text: 'The trip to Sol is ordered already: ' + nextSolStep(p, s, sp.now()).text.replace(/^next: /, 'next it will ') + '.' };
    if (!E.isPrinting) return { text: E.rep.name + ' has to live in a vessel for that.' }; const sling = slingshot(p, s), home = p.place || s.place, star = M.starOf(home); if (!sling) return { text: 'You have no FTL Slingshot, and this trip goes through one. “shop at Sol” sends another replicant there by vessel.' };
    const what = E.rep.name + ' teleports to Sol through ' + name(sling) + ', scans the system and ' + (m[1] ? 'stays there until you type “come back from Sol”' : 'comes straight back through the slingshot there') + '. If the tutorials are not finished yet, that ends the last one and releases your account into the wider game for good. It only leaves once a second replicant lives in ' + star + ' and may use the devices of ' + E.rep.name + ', the orders of your vessel are done, footholds too, and a Maintenance Drone is on patrol for the slingshot. A shot leaves it at 5%, and it needs 80% for the next one.'
      + worn(p, s);
    if (!ok) return { text: what, question: 'Travel to Sol' };
    if (unassigned(p) && !p.reason) Object.assign(p, { on: true, place: home }); p.sol = { home, since: sp.now(), slingshot: sling.device_code, stay: !!m[1] }; sp.save(); return { text: what + ' Now: it ' + nextSolStep(p, s, sp.now()).text.replace(/^next: /, 'will ') + '. Type “cancel trip to Sol” to call it off.' + (p.on ? '' : pausedNote) };
  }
  if (/^(?:stop|cancel|end) (?:the )?scout\w*(?: tour)?$/.test(k)) { const z = p.scouting, e = unitOf(s, z); p.scouting = null; sp.save(); return { text: z ? 'The scouting tour is cancelled.' + (e.rep.travel ? ' ' + upper(vessel(s, z)) + ' still finishes its flight to ' + e.rep.travel.destination + '.' : '') + ' Type “' + (z.who ? e.rep.name + ': ' : '') + 'travel to ' + z.home + '” to bring it back.' : 'No scouting tour is planned.' }; }
  if (/^(?:compare )?(?:the )?(?:scanned |explored |known )?systems$|^scout\w* (?:report|results?)$/.test(k)) { const l = knownSystems(sp, p.place || s.place); return { text: l.map(x => x.name + (x.ly ? ', ' + x.ly + ' light years from ' + M.starOf(p.place || s.place) : '') + ': ' + x.text).join('\n') || 'No system is scanned yet.' }; }
  if ((m = k.match(/^(?:start )?(?:the |a )?scout(?:ing)?(?: tour)?(?:(?: to)? (.+))?$/))) { // fly to unexplored stars one by one and scan them
    const F = flier(), mine = F === E, me = { who: mine ? null : F.code }; if (F.text) return F;
    if (mine && away(p)) return { text: E.rep.name + ' is at Sol, and its vessel at home stands empty. Order the tour once it is back.' };
    if (mine && !E.isPrinting) return { text: E.rep.name + ' lives in a device that can’t fly between stars.' };
    const r = await sp.get('/replicants/' + F.code + '/stars?per_page=50'), knows = x => x.explored || ((sp.d.responses['/locations/' + x.designation] || {}).data || {}).system_scanned, all = r.stars || [], pos = n => (all.find(x => x.designation === n) || {}).position;
    const words = (m[1] || '').toUpperCase().split(/[\s,]+/).filter(x => x && !/^(ALL|AND|THE|THEN|TO|UNEXPLORED|SYSTEMS?|STARS?|NEARBY|NEAREST|NEXT|CLOSEST|OTHER)$/.test(x)), count = words.length === 1 && /^\d+$/.test(words[0]) ? Number(words[0]) : 0, foreign = count ? null : words.find(x => !pos(x)); if (foreign) return { text: 'I don’t know a star called ' + foreign + '. Nearby: ' + all.filter(x => !knows(x)).map(x => x.designation).join(', ') + '.' };
    const w = all.filter(x => words.length && !count ? words.includes(x.designation) : !knows(x)).sort((a, b) => a.distance_from_replicant - b.distance_from_replicant), goals = w.slice(0, Math.min(count || MAX_STARS, MAX_STARS)); if (!goals.length) return { text: 'All stars in the list are explored already. Type “systems” to compare them.' };
    const home = p.place || F.rep.location || (F.rep.travel || {}).destination, start = r.replicant_position, trip = route(start, goals.map(x => ({ name: x.designation, pos: x.position })), pos(M.starOf(home)) || start);
    const what = upper(vessel(s, me)) + ' visits ' + trip.names.length + (trip.names.length === 1 ? ' system: ' : ' systems: ') + trip.names.join(', ') + '. Then it returns to ' + home + '. That is ' + Math.round(trip.ly) + ' light years, about ' + Math.ceil(trip.ly * MIN_PER_LY) + ' min of flight.' + (w.length > goals.length && !count ? ' The other ' + (w.length - goals.length) + ' are for a later tour.' : '');
    if (!ok) return { text: what + (mine ? ' Your other devices keep working meanwhile, but the plan can’t give them new orders until your vessel is back in a system with an FTL Relay.' : ''), question: 'Start the tour' };
    if (unassigned(p) && !p.reason) Object.assign(p, { on: true, place: p.place || s.place }); p.scouting = { open: trip.names, seen: [], home, since: sp.now(), ...(mine ? {} : me) }; sp.save(); return { text: what + ' Scouting tour: ' + tourStatus(p, s) + '. Type “cancel scouting” to stop it.' + (p.on ? '' : pausedNote) };
  }
  // “bring the spare drones home”: footholds without an open site keep a small crew at once, not only after three hours
  if ((m = k.match(/^(?:bring|take|fetch|call|get|send|recall) (?:(?:all|the|my|other|spare|idle|free|unneeded) )*(?:drones|devices)(?: (?:back|home))*(?: to (?:the |my )?(\S+?))?[.!]?$/)) && /^recall| (?:back|home)\b/.test(k)) {
    const home = p.place || s.place; if (m[1] && !/^(base|home)$/.test(m[1]) && ![home, M.starOf(home)].includes(m[1].toUpperCase())) return { text: 'Spare drones come back to your base, ' + home + '. For another place, use “deliver 2 mining drones from … to …”.' };
    if (unassigned(p) && !p.reason) Object.assign(p, { on: true, place: home }); const out = recallNow(p, s, sp.now()); sp.save(); return { text: recallText(p, out) + (p.on ? '' : pausedNote) };
  }
  // “always keep at minimum 2 survey and 2 mining drones and 1 maintenance drone in a system”: nothing takes more away. Only the kinds named change. “… in systems without an open site” sets the small crew.
  if ((m = k.match(/^(?:always )?keep (?:at least|at (?:a )?minimum|a minimum of|minimum) (.+?)(?: (?:in|per|at|for) (?:an?|each|every|any|all|the)? ?(?:systems?|footholds?)( without (?:an? )?(?:open )?sites?)?)?[.!]?$/))) {
    const found = [...m[1].matchAll(/(\d+|no)\s+(survey|mining|main\w*)\b/g)]; if (!found.length) return { text: 'Name the drones, for example “keep at least 2 survey drones, 2 mining drones and 1 maintenance drone”.' };
    if (m[2]) { p.crew = { ...CREW, ...p.crew }; for (const [, n, t] of found) p.crew[(t.startsWith('main') ? 'maintenance' : t) + '_drone'] = Math.min(20, Number(n) || 0); sp.save(); return { text: 'A foothold without an open site for three hours keeps ' + (minimumText({ minimum: p.crew }) || 'no drones') + '. The others come back to your base' + (p.auto.recall ? '.' : ' once “auto recall” is on.') }; }
    p.minimum = { ...p.minimum }; for (const [, n, t] of found) p.minimum[(t.startsWith('main') ? 'maintenance' : t) + '_drone'] = Math.min(20, Number(n) || 0); sp.save(); return { text: minimumText(p) ? 'Every system keeps at least ' + minimumText(p) + '. Footholds and deliveries only take what is left over.' : 'No system keeps a minimum of drones any more.' };
  }
  if (/^(?:stop|cancel|end) (?:the )?next foothold$/.test(k)) { const f = p.nextFoothold; p.nextFoothold = null; if (f && f.auto) p.auto.footholds = false; sp.save(); return { text: f ? 'The next foothold is called off.' + (f.auto ? ' The automation for footholds is off now, type “auto footholds on” to go on.' : '') + (p.scouting ? ' The scouting tour goes on, type “cancel scouting” to stop it.' : '') : 'No next foothold is ordered.' }; }
  if ((m = text.match(/^(?:(?:look for|find|seek|set ?up|establish|build|start|create|make|plan)\s+)?(?:yet\s+)?(?:(?:an?|the|my)\s+)?(?:next|another|new)\s+foothold(?:\s+with\s+(.+))?$/i))) { // the plan finds the system itself
    if (who !== E || !E.isPrinting) return { text: 'The plan sets up a foothold only with a vessel that can fly between stars.' };
    const drones = [...(m[1] || '').matchAll(/(\d+)\s+(survey|mining|maintenance)\s+drones?/gi)].map(x => piece(x[2].toLowerCase() + '_drone', Number(x[1]))), withText = drones.join(', ').replace(/, (?!.*, )/, ' and '); if (m[1] && !drones.length) return { text: 'Name the drones with numbers, for example “next foothold with 3 survey drones and 2 mining drones”.' };
    const order = { kit: withText, since: sp.now() }, status = () => seekStatus({ ...p, nextFoothold: order }, s, sp), what = 'The plan looks for the next system with a belt in reach of your relays, and your vessel scouts unexplored stars for it if none is free. Then it sets up a foothold there' + (withText && ' with ' + withText) + '.';
    if (!ok) return { text: what + ' Right now: ' + status() + '.', question: 'Look for it' };
    if (unassigned(p) && !p.reason) Object.assign(p, { on: true, place: p.place || s.place }); p.nextFoothold = order; if (withText) p.footholdKit = withText; sp.save(); return { text: what + ' Right now: ' + status() + '. Type “cancel next foothold” to call it off.' + pausedNote };
  }
  if ((m = k.match(/^(?:stop|cancel|end) (?:the )?(?:queued |next )?foothold(?: (?:at|in|on))? ([a-z][a-z0-9_]*)$/)) && !ventures(p).some(k => k.star === m[1].toUpperCase())) { // one that is still waiting its turn
    const name = m[1].toUpperCase(), found = queue(p).some(q => q.star === name); p.footholdQueue = queue(p).filter(q => q.star !== name); sp.save(); return { text: found ? 'The foothold at ' + name + ' is called off.' : 'No foothold at ' + name + ' is ordered.' };
  }
  if (/^(?:stop|cancel|end) (?:the )?foothold\b/.test(k)) { const all = ventures(p), f = all.find(x => k.endsWith(' ' + x.star.toLowerCase())) || all[0], [q] = queue(p); if (all.length > 1 && !k.endsWith(' ' + f.star.toLowerCase())) return { text: 'Footholds at ' + venturesText(all) + ' are being set up. Name the one to call off, for example “cancel foothold ' + f.star + '”.' }; if (!f && q) { p.footholdQueue = queue(p).slice(1); sp.save(); return { text: 'The foothold at ' + q.star + ' is called off.' }; } if (!f && p.nextFoothold) return execute('cancel next foothold', { sp, planner, ok }); if (f && p.auto.footholds) p.noFoothold = [...new Set([...(p.noFoothold || []), f.star])]; if (f) dropVenture(p, f); sp.save(); return { text: f ? 'The foothold at ' + f.star + ' is called off. What is on board stays there, and prints already on the list stay on it.' + (q ? ' Next is ' + q.star + '. Type “cancel foothold ' + q.star + '” to call that one off too.' : '') + (p.auto.footholds ? ' The automation leaves ' + f.star + ' out from now on and goes on with another one. Type “auto footholds off” to stop it.' : '') : 'No foothold is being set up.' }; }
  if (/^(?:show |list )?(?:my |the |all )?deliver(?:y|ies)\??$/.test(k)) return { text: deliveryLines(await planner.snapshot()).join('\n') || 'No delivery is running.' };
  if (/^(?:show |list )?(?:my |the |all )?footholds$/.test(k)) return { text: footholdList(p, s, sp.now()).map(x => x.star + (x.planned ? ', being set up: ' + x.planned : x.base ? ', your base' : '') + (x.network.length ? '. ' + x.network.join(', ') : '') + '. ' + minerText(x.miner) + (x.devices.length || x.more.length ? '. ' + [...x.devices, ...x.more].join(', ') : '') + (x.arriving ? '. To come: ' + x.arriving : '')).join('\n') || 'You have no foothold yet.' };
  const COPY = /[,;.]?\s+(?:(?:but|and)\s+)?(?:only\s+)?(?:after|once|when|as soon as)\s+(?:(?:an?|the|my)\s+)?(?:(?:second|new|other)\s+)?(?:replicant|copy|clone)\b.*$/i, needsCopy = COPY.test(text); // “… once a second replicant lives in the System Hub”
  const LINK = /[,;.]?\s+(?:(?:but|and)\s+)?(?:only\s+)?(?:once|when|as soon as)\s+(?:(?:(?:it|that|this|the system|[A-Z0-9_]+)(?:\s+is|’s|'s)?\s+)?(?:in|within)\s+(?:reach|range)|(?:(?:an?|the|my|your|one of my)\s+)?(?:ftl\s+)?relays?\s+(?:can\s+)?(?:reach|link))\b.*$/i, needsLink = !needsCopy && LINK.test(text); // “… once it is in reach”
  if ((m = text.replace(COPY, '').replace(LINK, '').match(/^(?:(?:and\s+)?(?:after (?:that|this)|afterwards|then),?\s+)?(?:(?:set(?: ?up)?|establish|build|start|create|make|plan|open)\s+)?(?:(?:an?|the|my|another)\s+)?(?:(?:new|next|first)\s+)?foothold(?:\s+(?:at|in|on|to))?(?:\s+([A-Z][A-Z0-9_]*))?(?:\s+with\s+(.+))?$/i))) { // take a relay and drones to another system
    const F = flier(settlers(s), pilot), mine = F === E, me = { who: mine ? null : F.code }, Ship = upper(vessel(s, me)); if (F.text) return F;
    if (mine && !E.isPrinting) return { text: E.rep.name + ' lives in a device that can’t fly between stars.' };
    if (!m[1] || /^with$/i.test(m[1])) return { text: 'Name a scanned system, for example “foothold ALUBIANA”. Type “systems” to compare them.' };
    if (mine && away(p)) return { text: E.rep.name + ' is at Sol, and its vessel at home stands empty. Order the foothold once it is back.' };
    if (mine && underway(p)) return { text: 'Your vessel follows the trail and sets up no foothold until it is back. Type “cancel trail” to bring it home.' };
    if (p.scouting && (p.scouting.who || null) === me.who) return { text: Ship + ' is on a scouting tour. Type “cancel scouting” first, or wait until it is done.' };
    const star = m[1].toUpperCase(), base = p.place || s.place; if (star === M.starOf(base)) return { text: star + ' is your base already.' };
    const system = await sp.get('/locations/' + star).catch(() => null), goal = await resolvePoint(sp, s, star); if (!goal) return { text: 'I don’t know the planets of ' + star + ' yet. Type “scout ' + star + '” first.' };
    const kit = { ...KIT }; if (m[2]) { const n = t => Number((m[2].match(new RegExp('(\\d+)\\s+' + t + '\\s+drones?', 'i')) || [])[1]); if (n('survey') >= 0) kit.survey_drone = n('survey'); if (n('mining') >= 0) kit.mining_drone = n('mining'); if (n('maintenance') >= 0) kit.maintenance_drone = n('maintenance'); }
    if (!s.costs.maintenance_drone || (!/maintenance/i.test(m[2] || '') && (p.auto.guard === false || [...devices, ...s.remote].some(d => d.device_type === 'maintenance_drone' && !d.stowed_in_device_code && M.starOf(d.location) === star)))) kit.maintenance_drone = 0; // without a blueprint, or where one is already
    kit.survey_drone = Math.max(1, kit.survey_drone); const network = [...devices, ...s.remote].filter(d => /^(ftl_relay|system_hub)$/.test(d.device_type) && d.location && running(d)); if (network.some(d => M.starOf(d.location) === star)) kit.ftl_relay = 0; if (needsLink) await locate(sp, s);
    const ship = devices.find(d => d.device_code === F.rep.hosted_device_code) || {}, aboard = t => devices.filter(d => d.device_type === t && d.stowed_in_device_code === ship.device_code).length, leftOver = () => Object.keys(kit).reduce((a, t) => a + Math.max(0, kit[t] - aboard(t)), 0), apart = needsLink && !linked(s, sp, star), held = apart || (needsCopy && !copied(s)), beside = ventures(p).filter(x => x.star !== star), rest = { ...p }; keepVentures(rest, beside); const parallel = beside.length > 0 && !held && room(rest, s) && vacantPilot(rest, s, F); if (parallel) await locate(sp, s); // next to another foothold: with a vessel of its own, and only where the relays reach already
    const follows = beside.length && !(parallel && linked(s, sp, star)) ? (due(p, s).filter(q => q.star !== star).at(-1) || beside.at(-1)).star : null, placeInfo = follows || held ? Infinity : ship.stow_capacity ? ship.stow_capacity - (ship.stow_used || 0) : Infinity;
    while (leftOver() > placeInfo && kit.mining_drone > aboard('mining_drone')) kit.mining_drone--; if (leftOver() > placeInfo) return { text: Ship + ' has room for ' + placeInfo + ' more devices, and that is too little for a foothold.' };
    const printJob = [], toFetch = [], print = {}, places = new Set(); for (const t of Object.keys(kit)) { const incoming = Math.max(0, p.prints.filter(x => x === t).length + s.running.filter(x => x.type === t).length - owed(p, devices, t) - footholdWaits(rest, devices, t)), present = aboard(t) + incoming, w = pickDrones(focus(rest, beside.length ? { star } : null, devices), { ...view(s, me), devices: devices.filter(d => M.starOf(d.location) !== star) }, t, kit[t] - present); for (const d of w) { places.add(d.location); toFetch.push(d.device_code); } for (let i = present + w.length; i < kit[t]; i++) printJob.push(t); print[t] = Math.max(0, kit[t] - aboard(t) - w.length); }
    const situation = async n => ((await sp.get('/locations/' + n).catch(() => null) || {}).star || {}).position, a = await situation(star), far = a && kit.ftl_relay ? Math.min(...(await Promise.all([...new Set([...network.map(d => M.starOf(d.location)), ...(follows || held ? [...ventures(p), ...(held ? queue(p) : due(p, s))].filter(q => q.star !== star).map(q => q.star) : [])])].map(situation))).filter(Boolean).map(b => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z))) : 0;
    const belt = (M.stations(system).find(x => x.belt) || {}).code || null, count = {}; for (const t of printJob) count[t] = (count[t] || 0) + 1; const cond = printJob.reduce((n, t) => n + ((s.costs[t] || {}).conductive || 0), 0);
    const careful = far > RANGE ? ' Careful: your nearest FTL Relay is ' + (Number.isFinite(far) ? Math.round(far * 10) / 10 + ' light years away' : 'unknown') + ', and relays link up to ' + RANGE + '. Without a link the plan can’t reach the drones there.' : '';
    if (held && ventures(p).some(x => x.star === star)) return { text: Ship + ' is setting up the foothold at ' + star + ' already. Type “cancel foothold” first if it should wait.' };
    if (follows || held) { // each vessel makes one trip at a time, and two are under way at most: it waits its turn, and what is free or missing is settled when it starts
      const list = Object.entries(kit).filter(([, n]) => n).map(([t, n]) => piece(t, n)).join(', '), text = (apart ? 'Once one of your relays is within ' + RANGE + ' light years of ' + star : held ? 'Once a second replicant lives in the System Hub' + (follows ? ' and the foothold at ' + follows + ' is set up' : '') : 'After the foothold at ' + follows) + ', ' + vessel(s, me) + ' takes ' + list + ' to ' + star + (belt ? '' : ', although the system has no belt') + '. It takes free drones and prints the rest once it is back at ' + base + '.' + (held ? ' Until then it holds up no other foothold.' + (apart ? ' Galactic Observatories close to it look for a star in between, and one that would bring it into reach gets the next foothold.' : noCopy(p)) : '') + (apart ? '' : careful); if (!ok) return { text, question: 'Line it up' };
      p.footholdQueue = [...queue(p).filter(q => q.star !== star), { star, kit: Object.entries(kit).filter(([t]) => /_drone$/.test(t) && (t !== 'maintenance_drone' || /maintenance/i.test(m[2] || ''))).map(([t, n]) => n + ' ' + t.replace('_', ' ') + 's').join(' and '), ...(held ? { needs: apart ? 'link' : 'copy' } : {}), ...(named.who ? { who: F.code } : {}), since: sp.now() }]; if (unassigned(p) && !p.reason) Object.assign(p, { on: true, place: p.place || s.place }); sp.save(); return { text: text + ' Type “cancel foothold ' + star + '” to call it off.' + (p.on ? '' : pausedNote) };
    }
    const what = Ship + ' takes ' + Object.entries(kit).filter(([, n]) => n).map(([t, n]) => piece(t, n)).join(', ') + ' to ' + star + (kit.ftl_relay ? ', switches the relay on at ' + goal : '') + ' and sets the drones down ' + (belt ? 'at ' + belt : 'there, although the system has no belt') + '. Then it returns to ' + base + '.' + (printJob.length ? ' First it prints ' + Object.entries(count).map(([t, n]) => piece(t, n)).join(' and ') + ' (' + cond + ' Conductive).' : '') + (places.size ? ' The rest are free ones from ' + [...places].join(' and ') + '.' : '') + careful;
    if (!ok) return { text: what, question: 'Set it up' };
    if (unassigned(p) && !p.reason) Object.assign(p, { on: true, place: p.place || s.place }); if (printJob.length) { let i = frontIndex(p, s.printer, 0, sp.now()); while (p.prints[i] === 'ftl_beacon') i++; p.prints.splice(i, 0, ...printJob); } // beacons take under two minutes and stay ahead
    p.footholdQueue = queue(p).filter(q => q.star !== star); p.noFoothold = (p.noFoothold || []).filter(x => x !== star); // ordered directly now, so it need not wait any more
    keepVentures(p, [...beside, { star, point: goal, belt, home: base, kit, fetch: toFetch, print, visited: [], refused: {}, since: sp.now(), ...(mine ? {} : me) }]); sp.save(); const upNow = (await planner.snapshot()).ventures.find(x => x.star === star);
    return { text: what + ' ' + (upNow ? 'Now: ' + upNow.text.replace(/^next: /, '') + '. ' : '') + 'Type “cancel foothold' + (beside.length ? ' ' + star : '') + '” to call it off.' + (p.on ? '' : pausedNote) };
  }
  if (/^auto\b/.test(k) && codes.length) { for (const c of codes) delete p.pinned[c]; sp.save(); return { text: codes.join(', ') + ' follows the plan again.' }; }
  if (res && (/^(mine|mining|start mining|put|move|switch|set)\b/.test(k) || codes.length)) {
    const all = /\ball\b/.test(k) ? s.drones.map(d => device(d.code)) : codes.map(device), w = all.filter(d => d.device_type === 'mining_drone' && d.location && !d.travel && !d.stowed_in_device_code && d.device_code !== (p.running || {}).code);
    if (!w.length) return { text: 'Which Mining Drone? For example “mine ' + res + ' with ' + ((s.drones[0] || {}).code || 'CODE') + '”.' };
    for (const d of w) { const placeInfo = d.location !== s.here ? await sp.get('/locations/' + d.location).catch(() => null) : null; await planner.startMining(d.device_code, !!d.mining, res, richestSite(placeInfo, res, p.totals).target); p.pinned[d.device_code] = res; delete p.clearing[d.device_code]; }
    sp.save(); return { text: w.map(d => d.device_code).join(', ') + (w.length > 1 ? ' now mine ' : ' now mines ') + M.RES_NAME[res] + '. ' + (w.length > 1 ? 'They stay' : 'It stays') + ' on it until you type “auto ' + w[0].device_code + '”.' };
  }
  if (/^(stop|end|cancel) (the )?salvag/.test(k)) { if (!p.salvage) return { text: 'No salvage is running.' }; p.salvage.back = true; sp.save(); return { text: 'The drones stop salvaging and return to ' + p.salvage.home + '.' + pausedNote }; }
  if (/^salvage\b/.test(k)) {
    const open = Object.values(p.finds).filter(f => !f.empty), word = text.replace(/^salvage\s*/i, '').replace(/\bwith\b.*$/i, '').replace(/^(at|on|from)\s+/i, '').trim(), goal = word && !/^sites?$/i.test(word) ? findPlace(word, s.system) : (open[0] || {}).place, f = open.filter(x => x.place === goal);
    if (p.salvage) return { text: 'Salvage at ' + p.salvage.place + ' is still running. Type “stop salvage” to end it first.' };
    if (!f.length) return { text: open.length ? 'No open salvage site is known there. Known: ' + [...new Set(open.map(x => x.place))].join(', ') + '.' : 'No salvage site is known yet. Scan planets and moons with a Survey Drone.' };
    const count = Number((k.match(/with (\d) /) || [])[1]) || 3, can = s.drones.filter(d => !d.pinned && !p.repairs.includes(d.code)).sort((a, b) => !!a.r - !!b.r || device(b.code).operational_capacity - device(a.code).operational_capacity), w = codes.length ? codes.filter(c => device(c).device_type === 'mining_drone') : can.slice(0, count).map(d => d.code);
    if (!w.length) return { text: 'No Mining Drone is free for that right now.' };
    if (unassigned(p)) Object.assign(p, { on: true, reason: '', place: base(p, s) });
    p.salvage = { place: goal, codes: w, home: s.here, since: sp.now(), back: false }; for (const c of w) delete p.pinned[c]; sp.save();
    return { text: w.join(', ') + (w.length > 1 ? ' go' : ' goes') + ' to ' + goal + ', mine ' + amounts(sum(f)) + ' and come back to ' + s.here + '. The materials stay at ' + goal + ' until you fetch them.' + pausedNote };
  }
  if (/^search\b/.test(k)) {
    const w = (codes.length ? codes.map(device) : devices.filter(x => s.belt && x.location === s.here)).filter(d => d.device_type === 'survey_drone' && /-BELT-\d+$/.test(d.location || '') && !d.travel && !d.stowed_in_device_code && !/^search|^scan/.test(d.status)), d = w.find(x => !x.tracking_site) || w[0];
    if (!d) return { text: 'No free Survey Drone is at an asteroid belt right now.' };
    if (d.tracking_site && !ok) return { text: name(d) + ' keeps ' + d.tracking_site + ' open. For a new search it has to give that site up.' + (remote => remote ? ' ' + name(remote) + ' is free at ' + remote.location + ', type “travel ' + remote.device_code + ' to belt” and then “search”.' : '')(devices.find(x => x.device_type === 'survey_drone' && x.status === 'idle' && !x.tracking_site && !x.travel && !x.stowed_in_device_code && x.location !== s.here)), question: 'Search anyway' };
    planner.movedAt[d.device_code] = sp.now(); if (d.tracking_site) await act(d.device_code, { command: 'deactivate' }); // with an open site the server refuses every search
    const r = await act(d.device_code, { command: 'search' }); return { text: name(d) + ' is searching ' + (d.location === s.here ? 'the belt' : d.location) + (r && r.completes_at ? ' until ' + clock(Date.parse(r.completes_at)) : '') + '.' };
  }
  if (/^scan\b/.test(k)) {
    if (codes.length) { const d = device(codes[0]); if (d.tracking_site && !ok) return { text: name(d) + ' keeps ' + d.tracking_site + ' open. A scan could interrupt that.', question: 'Scan anyway' }; await act(d.device_code, { command: 'scan' }); return { text: name(d) + ' is scanning ' + d.location + '.' }; }
    await sp.act('POST', '/replicants/' + who.code + '/scan', {}); return { text: 'System scanned.' };
  }
  if (/^activate\b/.test(k) && codes.length) { await act(codes[0], { command: 'activate' }); return { text: name(device(codes[0])) + ' activated.' }; }
  if ((m = text.match(/^(?:travel|fly|go|send|move)\b(.*?)\bto\s+(.+)$/i))) {
    const goal = findPlace(m[2], codes.length ? s.system : who.system || s.system); if (!goal) return { text: 'I don’t know the place “' + m[2] + '”. Try “belt”, “planet 2” or a full name.' };
    if (codes.length) {
      const d = device(codes[0]), pinned = d.tracking_site ? 'It keeps ' + d.tracking_site + ' open, and that site would be lost.' : d.device_type === 'system_ward' ? 'It protects this system from other players.' : hubActive(d) ? 'It stops protecting this system until it is active again at an L4 or L5 point.' : null;
      if (d.device_code !== E.rep.hosted_device_code) { if (pinned && !ok) return { text: 'Move ' + name(d) + '? ' + pinned, question: 'Move anyway' }; const r = await act(d.device_code, { command: 'travel', destination: goal }); planner.self(d.device_code); return { text: name(d) + ' is on its way to ' + goal + (r && r.arrives_at ? ', arriving ' + clock(Date.parse(r.arrives_at)) : '') + '.' }; }
    }
    if (!codes.length && who !== E) { // another replicant flies with the device it lives in
      const w = who.host, n = who.rep.name, ship = !w || /_vessel$/.test(w.device_type), trip = '/replicants/' + who.code + '/travel';
      if (ship && who.rep.printing) { // it can't leave while it prints, so it leaves right after that
        const when = ' as soon as the ' + M.typeName(who.rep.printing.device_type) + ' on its vessel is printed, at ' + clock(Date.parse(who.rep.printing.completes_at)) + '.'; if (!ok) return { text: n + ' departs to ' + goal + when, question: 'Depart' };
        planner.manual(trip, { destination: goal }); (p.departures ??= {})[who.code] = goal; sp.save(); return { text: n + ' departs to ' + goal + when + ' Type “' + n + ': stay” to call it off.' + pausedNote };
      }
      if (!ok) { const r = ship ? await sp.act('POST', trip, { destination: goal, dry_run: true }) : null; return { text: r ? n + ' needs ' + duration(r.total_time_seconds) + ' to ' + goal + '.' : 'Send ' + n + ' to ' + goal + ' together with ' + name(w) + '?' + (hubActive(w) ? ' It stops protecting this system until it is active again at an L4 or L5 point.' : ''), question: 'Depart' }; }
      if (ship) { await sp.act('POST', trip, { destination: goal }); planner.manual(trip, { destination: goal }); } else await act(w.device_code, { command: 'travel', destination: goal });
      return { text: n + ' is on its way to ' + goal + '.' };
    }
    const path = '/replicants/' + E.code + '/travel', dr = E.rep.printing, factory = s.printer.some(d => d.factory) && M.starOf(goal) === M.starOf(s.here); // in another system the plan stands still too
    const tour = () => { const z = mainOnly(p.scouting), f = mainFoothold(p), w = onTrail(p); if (z) p.scouting = null; if (f) dropVenture(p, f); if (p.helps) delete p.helps[E.code]; if ((p.departures || {})[E.code]) delete p.departures[E.code]; if (w) p.trail.finished = sp.now(); sp.save(); return (w ? ' The trail rests, type “follow the trail” to go on or “cancel trail” to bring your vessel home.' : '') + (z ? ' The scouting tour is cancelled.' : '') + (f ? ' The foothold at ' + f.star + ' is called off.' : ''); };
    if (dr) { // the server does not let it fly while printing
      const more = p.onsite && p.onsite.place === s.place ? p.onsite.list.length : 0;
      const end = clock(Date.parse(dr.completes_at)), what = M.typeName(dr.device_type);
      if (!ok) return { text: 'Your vessel can’t leave while it prints. The ' + what + ' is done at ' + end + '.' + (p.prints.length ? factory ? ' The Autofactory continues the print list.' : ' The print list then waits until you are back.' : ''), question: 'Depart after the print' };
      if (unassigned(p) && !p.reason) Object.assign(p, { on: true, place: p.place || s.place }); p.departure = goal; sp.save(); return { text: 'Your vessel departs to ' + goal + (more ? ' when all prints on it are done, about ' + clock(planner.onsiteView(s, sp.now()).pop().until || Date.parse(dr.completes_at)) : ' when the ' + what + ' is done, at ' + end) + '. Type “stay” to cancel.' + tour() + (p.on ? '' : ' The plan is paused, type “resume” to continue it.') };
    }
    if (!ok) { const r = await sp.act('POST', path, { destination: goal, dry_run: true }); return { text: 'Your vessel needs ' + duration(r.total_time_seconds) + ' to ' + goal + '.' + (M.starOf(goal) !== M.starOf(s.place) ? ' You leave this system, and deployed drones stay behind.' : '') + (p.prints.length ? factory ? ' The Autofactory continues the print list.' : ' The print list waits until you are back.' : ''), question: 'Depart' }; }
    await sp.act('POST', path, { destination: goal }); return { text: 'Your vessel is on its way to ' + goal + '.' + tour() };
  }
  if ((m = k.match(/^goals?\s+(.+)$/))) { // several goals: separated by comma or “then”, one after the other
    const w = m[1].split(/\s*(?:,|;|\bthen\b)\s*(?:then\s+|and\s+)?/).filter(Boolean), t = w.map(x => findType(x, L.plans)); if (!t.length || t.includes(null) || t.includes(undefined)) return { text: 'I don’t know that device' + (w.length > 1 ? ': ' + w.filter((_, i) => !t[i]).join(', ') : '') + '.' };
    planner.setGoals(t); return { text: 'Goal set to ' + t.map(M.typeName).join(', then ') + '.' };
  }
  if ((m = k.match(/^(?:stop|cancel|end) (?:the |all )*(?:divert\w*|diversions?|deflect\w*)(?: .+)?$/))) { const one = (k.match(/[a-z][a-z0-9_]*-obj-\d+/) || [])[0], l = pushes(p).filter(x => !one || x.object === one.toUpperCase()); for (const x of l) cancelDivert(planner, s, x); return { text: l.length ? 'The order to divert ' + l.map(x => x.object).join(', ') + ' is called off. Propulsors that push already go on, what is on the way turns round, and what is not printed yet leaves the list.' : 'No asteroid is being diverted.' }; }
  if ((m = text.match(/^(?:please\s+)?(?:divert|deflect|stop)\s+(?:the\s+)?(?:incoming\s+)?(?:(?:asteroid|rock|object)|([a-z][a-z0-9_]*-obj-\d+))(?:\s+(?:from|away from|off)\s+\S+)?(?:\s+with\s+(\d+)\s+propulsors?)?[.!]?$/i))) { // Propulsors push it aside
    const l = asteroids(sp.d.responses, sp.now()), o = m[1] ? l.find(x => x.designation === m[1].toUpperCase()) : l[0]; if (!o) return { text: m[1] ? 'No asteroid ' + m[1].toUpperCase() + ' is on its way to a planet.' : 'No asteroid is on its way to a planet that I know of.' };
    if (!reachable(s, o.star)) return { text: 'I can’t reach ' + o.designation + ', none of your devices in ' + o.star + ' is in range.' };
    if (unassigned(p) && !p.reason) Object.assign(p, { on: true, place: p.place || s.place }); const count = Math.min(MOST, Number(m[2]) || 0), order = addDivert(p, o, count, sp.now(), { auto: false }); sp.save();
    return { text: o.designation + ' hits ' + o.impact_target + ' ' + dated(o.eta) + '. ' + (s.costs.propulsor ? order.count + ' Propulsors get printed first, go to it and push it aside.' : 'You can’t print Propulsors yet. A scan of ' + o.star + ' by a vessel may unlock them; then ' + order.count + ' get printed first, go to it and push it aside.') + ' Now: ' + nextDivert(p, s, sp.now(), order).text.replace(/^next: /, '') + '. Type “cancel divert” to call it off.' + (p.on ? '' : pausedNote) };
  }
  if ((m = text.match(/^dismiss\s+(\S+)$/i))) { if (!p.dismissed.includes(m[1])) p.dismissed.push(m[1]); sp.save(); return { text: 'Recommendation dismissed.', silent: true }; }

  // Questions
  if ((m = k.match(/^(?:show |list )?(?:the )?(?:last (\d+) )?(?:decisions?|decision log)\b/)) || (/^why\b/.test(k) && codes.length)) {
    if (!sp.decisionLog) return { text: 'Decisions are not being recorded.' };
    const l = await sp.decisionLog.latest({ device: codes[0] || null, howMany: Number((m && m[1]) || (k.match(/\b(\d{1,3})\b/) || [])[1]) || 10 });
    return { text: l.map(z => clock(Date.parse(z.at)) + ' ' + (z.automation || z.source) + ': ' + (z.kind === 'action' ? [z.device, z.command, z.target].filter(Boolean).join(' ') : z.command) + (z.reason && !/^Ordered: /.test(z.reason) ? ', because: ' + z.reason : '') + (!z.ok ? ' (' + z.result + ')' : /^Waits for your confirmation/.test(z.result || '') ? ' (only asked, not confirmed)' : '')).join('\n') || 'No decision is recorded for that yet.' };
  }
  if (/recommend|suggest|what (should|next|now)|advice/.test(k)) { const e = (await planner.snapshot()).recommendations; return { text: e.length ? e.map(x => x.text + ' (since ' + clock(x.t) + (x.dueAt ? ', possible from ' + clock(x.dueAt) : '') + ')').join('\n') : 'No recommendations right now.' }; }
  if (/\b(plan|schedule|queue|jobs|when)\b/.test(k)) {
    const b = await planner.snapshot(), z = [...whereTo(b, clock), ...M.printRuns(b.prints).map(d => (d.count ? d.count + ' × ' : '') + M.typeName(d.type) + (d.from ? ' about ' + clock(d.from) + ' to ' + clock(d.until) : d.onsite ? ', ' + d.reason.replace(/^W/, 'w') : /way/.test(d.reason) ? ', waits for materials on the way' : /hours/.test(d.reason) ? ', more than 5 hours ahead' : ', not enough resources in the known sites') + (d.where ? ', ' + d.where : '')), ...b.transports.map(a => (a.remote ? 'Automatic supply' : a.upkeep ? 'Hub upkeep' : 'Transport') + ' from ' + a.from + ' to ' + a.to + ': ' + (a.open ? a.open + ' still to load' : 'last load on the way') + (a.delivered ? ', delivered ' + a.delivered : ''))];
    const goalList = b.goals || []; if (goalList.length > 1) for (const [i, g] of goalList.entries()) z.push((i ? 'Then: ' : 'Goal: ') + M.typeName(g.type) + (g.isPrinting ? ', being printed until ' + clock(g.isPrinting) : g.missing ? ', still missing' + (i ? ' in total ' : ' ') + g.missing : ', all materials are here'));
    if (p.clone) z.push('Copy of ' + original(p, s, p.clone.want).rep.name + ' into ' + into(p) + ', ' + waitsFor(p, s));
    for (const x of b.observatories || []) z.push('Galactic Observatory' + (x.code ? ' ' + x.code : '') + ' to ' + x.goal + ': ' + x.text + (x.until ? ' until ' + clock(x.until) : ''));
    if (b.reserve) z.push('Reserve: ' + M.reserveText(b.reserve, b.place));
    for (const x of b.diverts || []) z.push('Divert ' + x.object + ' from ' + x.target + ': ' + x.text + '. Impact ' + dated(x.until));
    if (b.hubMove) z.push('Move of the System Hub to ' + b.hubMove.goal + ': ' + b.hubMove.text);
    if (p.departure) z.push('Departure to ' + p.departure + ' once the printer is done'); for (const h of b.requests || []) z.push('Request “' + h.title + '” at ' + h.place + ': ' + h.text); for (const h of b.helps || []) z.push(h.name + ' completes “' + h.title + '” at ' + h.place + ': ' + h.text); for (const d of b.departures || []) z.push(d.name + ' departs to ' + d.to + ' once its printer is done');
    if (b.assist) z.push('“' + b.assist.title + '” at ' + b.assist.place + ': handed over as soon as your vessel and the materials are there');
    z.push(...deliveryLines(b));
    if (b.scouting) z.push('Scouting tour: ' + b.scouting);
    for (const x of b.ventures || []) z.push('Foothold at ' + x.star + (x.by ? ', set up by ' + x.by : '') + ': ' + x.text);
    for (const q of b.footholdQueue || []) z.push('Foothold at ' + q.star + ': ' + q.text);
    if (b.nextFoothold) z.push('Next foothold: ' + b.nextFoothold);
    if (b.sol) z.push('Trip to Sol: ' + b.sol.text);
    if (b.study) z.push('Research at ' + b.study.star + ': ' + b.study.name + ' ' + b.study.text); if (b.world) z.push('Terraforming of ' + b.world.body + ': ' + b.world.text + (b.world.until ? ' until ' + clock(b.world.until) : ''));
    if (b.quest) z.push('Expedition for blueprints: ' + b.quest.text + (b.quest.until ? ' until ' + clock(b.quest.until) : ''));
    if (b.gift) z.push('Contribution to a megastructure: ' + b.gift.text + (b.gift.until ? ' until ' + clock(b.gift.until) : ''));
    if (b.shop) z.push('Shopping at Sol: ' + b.shop.text + (b.shop.until ? ' until ' + clock(b.shop.until) : ''));
    if (b.sim) z.push('Simulations: ' + b.sim.text + (b.sim.until ? ' until ' + clock(b.sim.until) : ''));
    if (b.trail) z.push('Trail “The Long Way Home”: ' + b.trail.text + (b.trail.until ? ' until ' + clock(b.trail.until) : ''));
    if (p.running) z.push('Repairing ' + p.running.code); if (p.repairs.length) z.push('Repairs planned: ' + p.repairs.join(', ')); if (!p.on && !unassigned(p)) z.push('Paused: ' + p.reason);
    return { text: z.join('\n') };
  }
  if (/\b(stock|inventory|resources|how much|materials)\b/.test(k)) { const z = Object.entries(L.inv).filter(([, i]) => M.RES.some(r => i[r])).map(([o, i]) => o + ': ' + M.RES.filter(r => i[r]).map(r => M.RES_NAME[r] + ' ' + Math.floor(i[r])).join(', ')); return { text: z.join('\n') || 'Nothing in stock.' }; }
  if (/\b(devices|fleet|drones)\b/.test(k)) return { text: (await planner.snapshot()).devices.map(d => M.typeName(d.type) + ' ' + d.code + ': ' + d.now.text + (d.now.until ? ' until ' + (d.now.approx ? 'about ' : '') + clock(d.now.until) : '') + (d.capacity < 100 ? ', ' + Math.round(d.capacity) + '%' : '')).join('\n') };
  if (/\b(status|state|where|how is it|report)\b/.test(k)) {
    if (who !== E) return { text: livesIn(who) + (who.rep.printing ? '\nPrinting ' + M.typeName(who.rep.printing.device_type) + ' until ' + clock(Date.parse(who.rep.printing.completes_at)) : '') };
    const b = await planner.snapshot(), r = E.rep, stock = M.RES.filter(x => s.stock[x]).map(x => M.RES_NAME[x] + ' ' + Math.floor(s.stock[x])).join(', ');
    return { text: [r.travel ? 'Travelling to ' + r.travel.destination + ', arriving ' + clock(Date.parse(r.travel.arrives_at)) : 'At ' + s.place, ...whereTo(b, clock), s.drones.filter(d => d.r).length + ' Mining Drones at work', 'Stock: ' + (stock || 'none'), b.prints.length ? 'Next print: ' + M.typeName(b.prints[0].type) + (b.prints[0].from ? ' about ' + clock(b.prints[0].from) : '') : 'Print list empty', ...s.all.filter(e => e !== E).map(livesIn)].join('\n') };
  }
  return { text: 'I don’t understand that yet. Here is what works:\n' + HELP, unknown: true };
}
