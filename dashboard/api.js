// Zugriff auf die Spiel-API, direkt mit Schlüssel oder über den lokalen Dienst (control.js) ohne Schlüssel.
// Der Schlüssel geht ausschließlich an BASE und steht nie in einer URL.
export const BASE = 'https://api.replicant.space';

const WEG = [502, 503, 504], STUFEN = [30, 60, 120, 300]; // Sekunden Ruhe nach dem ersten, zweiten, … vergeblichen Versuch

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function createApi(token, { onUnread, base = BASE, headers = {} } = {}) {
  const auth = { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers };
  let pauseUntil = 0, serie = 0, probe = false;
  const open = new Map(); // gleiche GET-Anfragen zusammenlegen
  // Ist der Spielserver weg, ruht alles und nur eine einzelne Anfrage fühlt vor, in wachsenden Abständen. Zum lokalen Dienst hin gilt das nicht.
  const weg = res => { if (!token || Date.now() < pauseUntil) return; pauseUntil = Date.now() + (Number(res && res.headers.get('Retry-After')) || STUFEN[Math.min(serie, STUFEN.length - 1)]) * 1000; serie++; };
  const da = () => { if (serie) serie = pauseUntil = 0; };

  async function call(method, path, body) {
    const wait = pauseUntil - Date.now();
    if (serie && (wait > 0 || probe)) throw new ApiError(503, 'The game server is not available, next try in ' + Math.max(1, Math.ceil(wait / 1000)) + ' s');
    if (wait > 0) throw new ApiError(429, 'Rate limit reached, try again in ' + Math.ceil(wait / 1000) + ' s');
    const fuehlt = serie > 0; if (fuehlt) probe = true;
    try { return await senden(method, path, body); } finally { if (fuehlt) probe = false; }
  }
  async function senden(method, path, body) {
    const res = await fetch(base + '/v1' + path, {
      method,
      headers: { ...auth, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(30000) // eine hängende Verbindung darf nichts blockieren
    }).catch(e => { weg(); throw e; });
    if (WEG.includes(res.status)) weg(res); else da();
    if (res.status === 429) pauseUntil = Date.now() + (Number(res.headers.get('Retry-After')) || 30) * 1000;
    const unread = res.headers.get('X-Replicant-Space-Unread-Count');
    if (unread !== null && onUnread) onUnread(Number(unread));
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* kein JSON */ }
    if (!res.ok) throw new ApiError(res.status, (data && (data.error || data.message || data.status)) || 'Error ' + res.status);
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
    // null, solange der Spielserver antwortet, sonst die Millisekunden bis zum nächsten Versuch
    stoerung: () => serie ? { warten: Math.max(0, pauseUntil - Date.now()) } : null,

    // Ereignisstrom mit Wiederaufnahme. EventSource kann keinen Authorization-Header senden, daher fetch.
    stream(onEvent, onState, ab = null) {
      const ctl = new AbortController();
      let last = ab, delay = 2000;
      (async () => {
        while (!ctl.signal.aborted) {
          const ruhe = serie ? pauseUntil - Date.now() : 0; if (ruhe > 0) { await new Promise(r => setTimeout(r, ruhe + 1000)); continue; }
          try {
            const res = await fetch(base + '/v1/events/stream' + (last ? '?cursor=' + encodeURIComponent(last) : ''), {
              headers: { ...auth, Accept: 'text/event-stream' },
              signal: ctl.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer'
            });
            if (WEG.includes(res.status)) weg(res);
            if (!res.ok) throw new ApiError(res.status, 'Event stream: error ' + res.status);
            da(); onState('live'); delay = 2000;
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
            if (e.status === 401 || e.status === 403) { onState('off'); return; }
          }
          onState('offline');
          await new Promise(r => setTimeout(r, delay)); delay = Math.min(delay * 2, 60000);
        }
      })();
      return () => ctl.abort();
    }
  };
}

export function parseFrame(block) {
  let id = null; const data = [];
  for (const line of block.split('\n')) {
    if (line.startsWith('id:')) id = line.slice(3).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
  }
  let obj = null;
  if (data.length) try { obj = JSON.parse(data.join('\n')); if (id && !obj.id) obj.id = id; } catch { /* unvollständig */ }
  return { id, data: obj };
}
