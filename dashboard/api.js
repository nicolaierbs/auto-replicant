// Access to the game API, directly with a key or through the local service (control.js) without one.
// The key only ever goes to BASE and never into a URL.
export const BASE = 'https://api.replicant.space';

const DOWN = [502, 503, 504], PAUSES = [30, 60, 120, 300]; // seconds of rest after the first, second, … failed attempt

// Behind the login of Home Assistant every request is answered with a plain “401: Unauthorized” once that login has run out, for example while the computer slept. The game server and our service always answer in JSON.
export const lockedOut = (status, data) => status === 401 && !data;

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function createApi(token, { onUnread, base = BASE, headers = {} } = {}) {
  const credentials = token ? 'omit' : 'same-origin'; // only our own service: Home Assistant recognises who is signed in by its cookie
  const auth = { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers };
  let pauseUntil = 0, streak = 0, probing = false;
  const open = new Map(); // merge identical GET requests
  // If the game server is down, everything rests and a single request probes at growing intervals. This does not apply to the local service.
  const isDown = res => { if (!token || Date.now() < pauseUntil) return; pauseUntil = Date.now() + (Number(res && res.headers.get('Retry-After')) || PAUSES[Math.min(streak, PAUSES.length - 1)]) * 1000; streak++; };
  const present = () => { if (streak) streak = pauseUntil = 0; };

  async function call(method, path, body) {
    const wait = pauseUntil - Date.now();
    if (streak && (wait > 0 || probing)) throw new ApiError(503, 'The game server is not available, next try in ' + Math.max(1, Math.ceil(wait / 1000)) + ' s');
    if (wait > 0) throw new ApiError(429, 'Rate limit reached, try again in ' + Math.ceil(wait / 1000) + ' s');
    const probes = streak > 0; if (probes) probing = true;
    try { return await send(method, path, body); } finally { if (probes) probing = false; }
  }
  async function send(method, path, body) {
    const res = await fetch(base + '/v1' + path, {
      method,
      headers: { ...auth, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store', credentials, referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(path === '/stars' ? 120000 : 30000) // the catalogue of all stars is 29 MB, and otherwise a hanging connection must not block anything
    }).catch(e => { isDown(); throw e; });
    if (DOWN.includes(res.status)) isDown(res); else present();
    if (res.status === 429) pauseUntil = Date.now() + (Number(res.headers.get('Retry-After')) || 30) * 1000;
    const unread = res.headers.get('X-Replicant-Space-Unread-Count');
    if (unread !== null && onUnread) onUnread(Number(unread));
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(path === '/stars' ? text : dated(text)) : null; } catch { /* not JSON */ }
    if (!res.ok) throw Object.assign(new ApiError(res.status, (data && (data.error || data.message || data.status)) || 'Error ' + res.status), { locked: !token && lockedOut(res.status, data) }, data && data.detail ? { detail: data.detail } : {});
    return data;
  }

  return {
    get(path) {
      if (!open.has(path)) open.set(path, call('GET', path).finally(() => open.delete(path)));
      return open.get(path);
    },
    post: (path, body) => call('POST', path, body || {}),
    patch: (path, body) => call('PATCH', path, body || {}),
    del: path => call('DELETE', path),
    // null while the game server answers, otherwise the milliseconds until the next attempt
    outage: () => streak ? { wait: Math.max(0, pauseUntil - Date.now()) } : null,

    // Event stream that resumes. EventSource cannot send an Authorization header, hence fetch.
    stream(onEvent, onState, fromCursor = null) {
      const ctl = new AbortController();
      let last = fromCursor, delay = 2000;
      (async () => {
        while (!ctl.signal.aborted) {
          const restMs = streak ? pauseUntil - Date.now() : 0; if (restMs > 0) { await new Promise(r => setTimeout(r, restMs + 1000)); continue; }
          try {
            const res = await fetch(base + '/v1/events/stream' + (last ? '?cursor=' + encodeURIComponent(last) : ''), {
              headers: { ...auth, Accept: 'text/event-stream' },
              signal: ctl.signal, cache: 'no-store', credentials, referrerPolicy: 'no-referrer'
            });
            if (DOWN.includes(res.status)) isDown(res);
            if (!res.ok) throw new ApiError(res.status, 'Event stream: error ' + res.status);
            present(); onState('live'); delay = 2000;
            const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
            let buf = '';
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              buf += value.replace(/\r/g, '');
              let i;
              while ((i = buf.indexOf('\n\n')) >= 0) {
                const f = parseFrame(buf.slice(0, i)); buf = buf.slice(i + 2);
                if (f.id) last = f.id;
                if (f.data) onEvent(f.data);
              }
            }
          } catch (e) {
            if (ctl.signal.aborted) return;
            if (token && (e.status === 401 || e.status === 403)) { onState('off'); return; } // without a key the login comes back by itself
          }
          onState('offline');
          await new Promise(r => setTimeout(r, delay)); delay = Math.min(delay * 2, 60000);
        }
      })();
      return () => ctl.abort();
    }
  };
}

// The server means UTC, but the times of the station jobs come without a zone (seen on 2026-12-31), and the browser and Node would take those for local ones
export const dated = text => text.replace(/"(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?)"/g, '"$1Z"');

export function parseFrame(block) {
  let id = null; const data = [];
  for (const line of block.split('\n')) {
    if (line.startsWith('id:')) id = line.slice(3).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
  }
  let obj = null;
  if (data.length) try { obj = JSON.parse(dated(data.join('\n'))); if (id && !obj.id) obj.id = id; } catch { /* incomplete */ }
  return { id, data: obj };
}
