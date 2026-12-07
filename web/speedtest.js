// NetNeedle speed engine — no dependencies.
// Measures ping, download and upload against an HTTP speed endpoint
// (Cloudflare's public one by default, or your own — see config.js).

const now = () => performance.now();
const median = (a) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export class AbortedError extends Error {
  constructor() { super('aborted'); this.name = 'AbortedError'; }
}

export const DEFAULTS = {
  downURL: 'https://speed.cloudflare.com/__down',
  upURL: 'https://speed.cloudflare.com/__up',
  durationMs: 8000,   // length of each of the download / upload phases
  warmupMs: 1500,     // ignored at the start of each phase (TCP ramp-up)
  streams: 4,         // parallel connections
  maxBytes: 250e6,    // per phase, so fast lines don't burn through mobile data
  pingCount: 10,
};

export class SpeedTest {
  constructor(config = {}) {
    this.cfg = { ...DEFAULTS, ...config };
    this.aborted = false;
    this.inflight = new Set();
  }

  abort() {
    this.aborted = true;
    for (const c of this.inflight) c.abort();
  }

  /**
   * Runs the full test. Callbacks:
   *  onPhase(name)                'ping' | 'download' | 'upload'
   *  onPing({ ping, jitter })
   *  onSpeed(phase, mbps)        live value, ~10x per second
   *  onServer({ colo, city, country })
   */
  async run({ onPhase, onPing, onSpeed, onServer } = {}) {
    onPhase?.('ping');
    const ping = await this.ping(onPing, onServer);

    onPhase?.('download');
    const down = await this.measure('download', (v) => onSpeed?.('download', v));

    onPhase?.('upload');
    const up = await this.measure('upload', (v) => onSpeed?.('upload', v));

    return {
      ping: ping.ping,
      jitter: ping.jitter,
      download: down.mbps,
      upload: up.mbps,
      bytesUsed: down.bytes + up.bytes,
      server: ping.server,
    };
  }

  async ping(onPing, onServer) {
    const times = [];
    let server = null;
    globalThis.performance?.clearResourceTimings?.(); // keep the browser's timing buffer from filling up
    // The first request opens the connection, so it isn't counted.
    for (let i = 0; i <= this.cfg.pingCount; i++) {
      this.check();
      const url = `${this.cfg.downURL}?bytes=0&r=${Math.random()}`;
      const t0 = now();
      const res = await this.fetch(url);
      await res.arrayBuffer();
      const t = latencyOf(url, now() - t0, res.headers.get('server-timing'));
      if (i === 0) {
        server = {
          colo: res.headers.get('cf-meta-colo'),
          city: res.headers.get('cf-meta-city'),
          country: res.headers.get('cf-meta-country'),
        };
        onServer?.(server);
        continue;
      }
      times.push(t);
      onPing?.({ ping: median(times), jitter: jitterOf(times) });
    }
    return { ping: median(times), jitter: jitterOf(times), server };
  }

  async measure(kind, onTick) {
    const { durationMs, warmupMs, streams, maxBytes } = this.cfg;
    const phaseCtrls = new Set();
    let total = 0;
    let stop = false;
    let lastError = null;
    const add = (n) => { total += n; };
    const isDone = () => stop || this.aborted;

    const loop = kind === 'download'
      ? () => this.downLoop(add, isDone, phaseCtrls)
      : () => this.upLoop(add, isDone, phaseCtrls);

    const workers = Array.from({ length: streams }, () =>
      loop().catch((e) => { if (!isDone()) lastError = e; }));

    const start = now();
    const samples = [[start, 0]];

    await new Promise((resolve) => {
      const tick = () => {
        const t = now();
        samples.push([t, total]);
        onTick(rate(samples, t - 1000));
        const allFailed = lastError && total === 0 && t - start > 3000;
        if (this.aborted || allFailed || t - start >= durationMs || total >= maxBytes) {
          stop = true;
          resolve();
          return;
        }
        setTimeout(tick, 100);
      };
      setTimeout(tick, 100);
    });

    for (const c of phaseCtrls) { c.abort(); this.inflight.delete(c); }
    await Promise.allSettled(workers);
    this.check();
    if (total === 0) throw lastError || new Error('No data could be transferred');

    // Final figure: everything after the warm-up window.
    const end = samples[samples.length - 1];
    const warm = samples.find(([t]) => t - start >= warmupMs);
    const from = warm && end[0] - warm[0] > 1000 ? warm : samples[0];
    const mbps = ((end[1] - from[1]) * 8) / ((end[0] - from[0]) / 1000) / 1e6;
    return { mbps, bytes: total };
  }

  async downLoop(add, isDone, ctrls) {
    let size = 1e6;
    while (!isDone()) {
      const t0 = now();
      const res = await this.fetch(`${this.cfg.downURL}?bytes=${size}&r=${Math.random()}`, ctrls);
      if (!res.ok) throw new Error(`Server replied ${res.status}`);
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        add(value.byteLength);
        if (isDone()) { reader.cancel().catch(() => {}); return; }
      }
      // Grow requests on fast lines so per-request overhead doesn't skew results.
      if (now() - t0 < 1000) size = Math.min(size * 2, 50e6);
    }
  }

  async upLoop(add, isDone, ctrls) {
    let size = 256e3;
    while (!isDone()) {
      const t0 = now();
      await this.uploadOnce(makePayload(size), add, ctrls);
      if (now() - t0 < 1500) size = Math.min(size * 2, 32e6);
    }
  }

  uploadOnce(blob, add, ctrls) {
    // XHR rather than fetch: it is the only portable way to get upload progress.
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const handle = { abort: () => xhr.abort() };
      let sent = 0;
      const done = (fn) => (arg) => { ctrls.delete(handle); this.inflight.delete(handle); fn(arg); };
      xhr.upload.onprogress = (e) => { add(e.loaded - sent); sent = e.loaded; };
      xhr.onload = done(() => {
        if (xhr.status >= 400) return reject(new Error(`Server replied ${xhr.status}`));
        add(blob.size - sent);
        resolve();
      });
      xhr.onerror = done(() => reject(new Error('Network error during upload')));
      xhr.onabort = done(() => reject(new AbortedError()));
      ctrls.add(handle);
      this.inflight.add(handle);
      xhr.open('POST', `${this.cfg.upURL}?r=${Math.random()}`);
      xhr.send(blob);
    });
  }

  async fetch(url, phaseCtrls) {
    this.check();
    const ctrl = new AbortController();
    this.inflight.add(ctrl);
    phaseCtrls?.add(ctrl);
    try {
      return await fetch(url, { cache: 'no-store', signal: ctrl.signal });
    } catch (e) {
      if (this.aborted || e.name === 'AbortError') throw new AbortedError();
      throw e;
    } finally {
      // The body may still be streaming; keep the controller until the phase ends.
      if (!phaseCtrls) this.inflight.delete(ctrl);
    }
  }

  check() {
    if (this.aborted) throw new AbortedError();
  }
}

function rate(samples, since) {
  const last = samples[samples.length - 1];
  let first = samples[0];
  for (const s of samples) { if (s[0] >= since) { first = s; break; } }
  const dt = (last[0] - first[0]) / 1000;
  return dt > 0 ? ((last[1] - first[1]) * 8) / dt / 1e6 : 0;
}

// Network round-trip time for one tiny request: the browser's precise timing when
// available (request sent → first byte back), minus the time the server reports it
// spent thinking, so a busy server doesn't look like a slow connection.
function latencyOf(url, fallbackMs, serverTiming) {
  let ms = fallbackMs;
  const entry = globalThis.performance?.getEntriesByName?.(url)?.pop();
  if (entry && entry.responseStart > 0 && entry.requestStart > 0) ms = entry.responseStart - entry.requestStart;
  const durs = [...(serverTiming || '').matchAll(/dur=([\d.]+)/g)].map((m) => +m[1]);
  const server = durs.length ? Math.max(...durs) : 0;
  return Math.max(1, ms - server);
}

function jitterOf(times) {
  if (times.length < 2) return 0;
  let sum = 0;
  for (let i = 1; i < times.length; i++) sum += Math.abs(times[i] - times[i - 1]);
  return sum / (times.length - 1);
}

// Random (incompressible) upload payload built from one reusable 1 MB chunk.
let chunk;
function makePayload(size) {
  if (!chunk) {
    chunk = new Uint8Array(1 << 20);
    for (let i = 0; i < chunk.length; i += 65536) crypto.getRandomValues(chunk.subarray(i, i + 65536));
  }
  const parts = Math.max(1, Math.round(size / chunk.length));
  if (size < chunk.length) return new Blob([chunk.subarray(0, size)]);
  return new Blob(Array(parts).fill(chunk));
}
