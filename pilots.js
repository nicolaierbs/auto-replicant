// Who flies: a foothold or a scouting tour goes to another replicant with a vessel of its own, if there is one, so that the vessel of the plan's replicant stays free for the trail, requests and Sol.
// Such an order carries the code of its pilot in who. Without who it is the vessel of the plan, as with everything else.
import * as M from './dashboard/model.js';

// Devices of others can only be used if the account or their owner allows it (guide: replicant_cooperation, cohort_permission)
export const shares = s => s.L.account.replicant_cooperation === 'shared' || s.E.rep.cohort_permission === 'public';
// A Racing Vessel holds only five devices, too few for a foothold or a shopping trip. It hands over what was asked for and scouts, before anyone else does.
export const flies = e => !!e.host && /^(heaven|racing)_vessel$/.test(e.host.device_type), racer = e => flies(e) && e.host.device_type === 'racing_vessel';
export const others = s => shares(s) ? s.all.filter(e => e !== s.E && flies(e)).sort((x, y) => racer(y) - racer(x)) : [];
export const settlers = s => others(s).filter(e => !racer(e));
export const unitOf = (s, order) => (order && order.who && s.all.find(e => e.code === order.who)) || s.main || s.E;
// Footholds being set up (the user's wish since 2026-12-30: two at once): p.foothold was ordered first, p.footholds are the others. Each has a vessel of its own, and what one has picked, reserved or waits to have printed the others leave alone.
export const ventures = p => [p.foothold, ...(p.footholds || [])].filter(Boolean);
export function keepVentures(p, l) { p.foothold = l[0] || null; p.footholds = l.slice(1); }
export const dropVenture = (p, k) => keepVentures(p, ventures(p).filter(x => x !== k));
export const flying = (p, s, e) => ventures(p).find(k => (k.who || s.E.code) === e.code) || null; // the one this replicant sets up
export const mainFoothold = p => ventures(p).find(k => !k.who) || null; // the one that ties the vessel of the plan
export const venturesText = l => l.map(k => k.star).join(' and ');
// The same state seen from the pilot of an order
export const view = (s, order) => { const e = unitOf(s, order); return e === s.E ? s : { ...s, main: s.main || s.E, E: e, rep: e.rep, place: e.rep.location }; };
export const mainOnly = order => order && !order.who ? order : null; // only these tie the vessel of the plan
export const vessel = (s, order) => order && order.who ? unitOf(s, order).rep.name + '’s vessel' : 'your vessel';
export const upper = t => t.charAt(0).toUpperCase() + t.slice(1);
export const atBase = (p, s, e) => !e.rep.travel && !!e.rep.location && M.starOf(e.rep.location) === M.starOf(p.place || s.here);
