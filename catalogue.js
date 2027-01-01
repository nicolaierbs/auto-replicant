// The catalogue of all stars (GET /stars: the same for every account, about 157,000 stars in 29 MB, asked for once a minute at most) for the 3D star map.
// It is only fetched once someone wants to see all stars, and then kept as a small file next to the memory for a week. After that the old one is shown at once while a new one arrives.
import { readFileSync, writeFileSync, renameSync, statSync } from 'node:fs';
import { CLASSES } from './dashboard/space.js';

export const KEEP = 7 * 86400000;
const byte = n => Math.min(254, Math.max(0, Math.round(Number(n) || 0)));
// Star type in one byte: “M7” is 67, 255 without a known class
export const typeByte = type => { const m = /^([OBAFGKM])(\d)?/.exec(String(type || '').toUpperCase()); return m ? CLASSES.indexOf(m[1]) * 10 + Number(m[2] || 0) : 255; };

// One small file instead of 29 MB: a head with all names, then three numbers per position, then three bytes per star (type, planets, System Hub). dashboard/space.js reads it with unpack.
export function pack(stars, t) {
  const l = stars.filter(x => x && /^[\w-]+$/.test(x.designation) && x.position && ['x', 'y', 'z'].every(k => Number.isFinite(x.position[k]))), n = l.length, head = Buffer.from(JSON.stringify({ t, n, names: l.map(x => x.designation).join(' ') })), from = 4 + head.length + 3 & ~3, out = Buffer.alloc(from + n * 15);
  out.writeUInt32LE(head.length, 0); head.copy(out, 4);
  l.forEach((x, i) => { ['x', 'y', 'z'].forEach((k, j) => out.writeFloatLE(x.position[k], from + (i * 3 + j) * 4)); const at = from + n * 12 + i * 3; out[at] = typeByte(x.spectral_type); out[at + 1] = byte(x.estimated_planets); out[at + 2] = x.has_hub ? 1 : 0; });
  return out;
}

export class Catalogue {
  constructor(sp, file) { this.sp = sp; this.file = file; this.busy = null; }
  // after: whoever needs the newest stars gets a new one, if the file is older than that. If that fails, the old one has to do.
  async get(after = 0) {
    let age = null; try { age = this.sp.now() - statSync(this.file).mtimeMs; } catch { /* never fetched */ }
    if (age === null) return this.fetch(); if (after && this.sp.now() - age < after) try { return await this.fetch(); } catch { return readFileSync(this.file); } if (age > KEEP) this.fetch().catch(() => {}); return readFileSync(this.file);
  }
  fetch() { return this.busy ||= this.load().finally(() => { this.busy = null; }); }
  async load() {
    const a = await this.sp.get('/stars'), l = (a || {}).stars || (Array.isArray(a) ? a : []); if (!l.length) throw Object.assign(new Error('The game server sent no stars'), { status: 502 });
    const out = pack(l, this.sp.now()); writeFileSync(this.file + '.new', out); renameSync(this.file + '.new', this.file); return out;
  }
}
