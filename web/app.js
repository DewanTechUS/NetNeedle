import { SpeedTest, AbortedError } from './speedtest.js';
import config from './config.js';
import { initMonitor, setMonitorActive } from './monitor.js';

const $ = (id) => document.getElementById(id);
const els = {
  headline: $('headline'), sub: $('sub'), go: $('go'), server: $('server'),
  arc: $('arc'), needle: $('needle'), ticks: $('ticks'), readout: $('readout'), unit: $('unit'),
  down: $('v-download'), up: $('v-upload'), ping: $('v-ping'), jitter: $('v-jitter'), verdict: $('verdict'),
  actions: $('actions'), share: $('share'), history: $('history'), list: $('history-list'), clear: $('clear'),
};
const FOOTNOTE = 'Free · No sign-up · Results stay on your device';

// ---- Gauge -------------------------------------------------------------

const SCALES = {
  normal: [0, 5, 10, 25, 50, 100, 250, 500, 1000],
  fast: [0, 10, 50, 100, 250, 500, 1000, 2500, 5000],
};
let scale = SCALES.normal;

// Speed (Mbps) → position on the dial, 0..1. Evenly spaced stops keep slow and fast lines readable.
function toDial(mbps) {
  const s = scale;
  if (mbps <= 0) return 0;
  if (mbps >= s[s.length - 1]) return 1;
  const i = s.findIndex((v) => v > mbps);
  return (i - 1 + (mbps - s[i - 1]) / (s[i] - s[i - 1])) / (s.length - 1);
}

function drawTicks() {
  const step = 270 / (scale.length - 1);
  els.ticks.innerHTML = scale.map((v, i) => {
    const a = ((225 - step * i) * Math.PI) / 180;
    const x = 150 + 92 * Math.cos(a);
    const y = 150 - 92 * Math.sin(a) + 4;
    return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle">${v >= 1000 ? `${v / 1000}k` : v}</text>`;
  }).join('');
}

let shown = 0;   // value currently drawn
let target = 0;  // value the needle is easing toward
let rafId = 0;

function setDial(mbps) {
  target = Math.max(0, mbps || 0);
  if (target > 950 && scale !== SCALES.fast) { scale = SCALES.fast; drawTicks(); }
  if (!rafId) rafId = requestAnimationFrame(frame);
}

function frame() {
  shown += (target - shown) * 0.12;
  if (Math.abs(target - shown) < 0.01) shown = target;
  const t = toDial(shown);
  els.needle.setAttribute('transform', `translate(150 150) rotate(${(-135 + 270 * t).toFixed(2)})`);
  els.arc.style.strokeDashoffset = String(100 - t * 100);
  els.arc.classList.toggle('on', t > 0.004);
  if (phase !== 'ping') els.readout.textContent = fmt(shown);
  rafId = shown === target ? 0 : requestAnimationFrame(frame);
}

// ---- Words -------------------------------------------------------------

function fmt(mbps) {
  if (!mbps) return '0';
  if (mbps < 10) return mbps.toFixed(1);
  return Math.round(mbps).toLocaleString();
}

function rating(d) {
  if (d < 3) return { word: 'slow', color: 'var(--up-b)' };
  if (d < 10) return { word: 'okay', color: 'var(--up-a)' };
  if (d < 25) return { word: 'good', color: 'var(--down-a)' };
  if (d < 100) return { word: 'fast', color: 'var(--down-a)' };
  return { word: 'very fast', color: 'var(--down-b)' };
}

function verdictFor({ download: d, upload: u, ping: p }) {
  let line;
  if (d < 3) line = 'Messages and basic browsing are fine, but video may stall.';
  else if (d < 10) line = 'Good enough for browsing, music and standard-quality video.';
  else if (d < 25) line = 'Comfortable for HD streaming and video calls.';
  else if (d < 100) line = 'Plenty for 4K streaming, gaming and video calls, even with a few people online.';
  else line = 'Enough for 4K on several screens, big downloads and everything in between.';
  if (u < 3) line += ' Uploads are slow, so sending large files will take a while.';
  if (p > 100) line += ' Ping is a little high, so online games might feel laggy.';
  return line;
}

const TEXT = {
  idle: ['Internet speed test', 'Check your download and upload speed in about 20 seconds.'],
  ping: ['Checking latency…', 'Connecting to the nearest test server.'],
  download: ['Testing download speed…', 'Hang tight, this only takes a few seconds.'],
  upload: ['Testing upload speed…', 'Almost there.'],
  stopped: ['Test stopped', 'Run it again whenever you like.'],
  error: ["Couldn't run the test", "We couldn't reach the test server. Check your connection and try again."],
  offline: ["You're offline", 'Connect to Wi-Fi or mobile data, then run the test.'],
};

// ---- State -------------------------------------------------------------

let phase = 'idle';
let test = null;
let lastResult = null;
let place = '';

function setPhase(p) {
  phase = p;
  document.body.dataset.phase = p;
  if (TEXT[p]) {
    els.headline.textContent = TEXT[p][0];
    els.sub.textContent = TEXT[p][1];
  }
  if (p === 'ping') { els.unit.textContent = 'ms'; els.readout.textContent = '–'; }
  else els.unit.textContent = 'Mbps';
  if (p === 'download' || p === 'upload') { shown = 0; setDial(0); }
}

function resetResults() {
  scale = SCALES.normal;
  drawTicks();
  for (const el of [els.down, els.up, els.ping, els.jitter]) el.textContent = '–';
  els.verdict.textContent = '';
  els.actions.hidden = true;
  els.server.textContent = FOOTNOTE;
  place = '';
}

function showDone(r) {
  setPhase('done');
  const { word, color } = rating(r.download);
  els.headline.innerHTML = `Your internet is <em>${word}</em>`;
  els.headline.style.setProperty('--rating', color);
  els.sub.textContent = `Tested just now with ${config.providerName}${place ? ` · ${place}` : ''}`;
  els.down.textContent = fmt(r.download);
  els.up.textContent = fmt(r.upload);
  els.ping.textContent = Math.round(r.ping);
  els.jitter.textContent = Math.round(r.jitter);
  els.verdict.textContent = verdictFor(r);
  els.server.textContent = `This test used about ${Math.max(1, Math.round(r.bytesUsed / 1e6))} MB of data`;
  els.actions.hidden = false;
  setDial(r.download);
}

async function start() {
  if (!navigator.onLine) { setPhase('offline'); return; }
  resetResults();
  els.go.textContent = 'Stop';
  els.go.classList.add('stop');
  test = new SpeedTest(config);

  try {
    const result = await test.run({
      onPhase: setPhase,
      onServer: (s) => { place = [s.city, s.colo && `(${s.colo})`].filter(Boolean).join(' '); },
      onPing: ({ ping, jitter }) => {
        els.ping.textContent = els.readout.textContent = Math.round(ping);
        els.jitter.textContent = Math.round(jitter);
      },
      onSpeed: (kind, mbps) => {
        setDial(mbps);
        (kind === 'download' ? els.down : els.up).textContent = fmt(mbps);
      },
    });
    lastResult = result;
    showDone(result);
    saveHistory(result);
    if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(12); // a small tap on Android
  } catch (e) {
    if (!(e instanceof AbortedError)) console.error(e);
    setPhase(e instanceof AbortedError ? 'stopped' : navigator.onLine ? 'error' : 'offline');
    setDial(0);
  } finally {
    test = null;
    els.go.textContent = 'Test again';
    els.go.classList.remove('stop');
  }
}

els.go.addEventListener('click', () => (test ? test.abort() : start()));

// ---- Share -------------------------------------------------------------

els.share.addEventListener('click', async () => {
  if (!lastResult) return;
  const r = lastResult;
  const text = `My internet speed: ↓ ${fmt(r.download)} Mbps download · ↑ ${fmt(r.upload)} Mbps upload · ${Math.round(r.ping)} ms ping. Tested with NetNeedle.`;
  try {
    if (navigator.share) await navigator.share({ text });
    else {
      await navigator.clipboard.writeText(text);
      els.share.textContent = 'Copied to clipboard';
      setTimeout(() => (els.share.textContent = 'Share result'), 1800);
    }
  } catch { /* share sheet closed */ }
});

// ---- History (kept only on this device) --------------------------------

const KEY = 'netneedle.history';
const loadHistory = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };

function saveHistory(r) {
  const h = loadHistory();
  h.unshift({ t: Date.now(), d: r.download, u: r.upload, p: r.ping });
  try { localStorage.setItem(KEY, JSON.stringify(h.slice(0, 20))); } catch { /* storage full or blocked */ }
  renderHistory();
}

const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
function ago(t) {
  const s = (t - Date.now()) / 1000;
  if (s > -60) return 'Just now';
  if (s > -3600) return rtf.format(Math.round(s / 60), 'minute');
  if (s > -86400) return rtf.format(Math.round(s / 3600), 'hour');
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function renderHistory() {
  const h = loadHistory();
  els.history.hidden = h.length === 0;
  els.list.innerHTML = h.slice(0, 8).map((r) => `
    <li><span class="when">${ago(r.t)}</span><span class="d">↓ ${fmt(r.d)}</span><span class="u">↑ ${fmt(r.u)}</span><span>${Math.round(r.p)} ms</span></li>`).join('');
}

els.clear.addEventListener('click', () => { localStorage.removeItem(KEY); renderHistory(); });

// ---- Tabs: Speed test / Live monitor -----------------------------------

const TAB_KEY = 'netneedle.tab';
const tabs = { test: $('tab-test'), monitor: $('tab-monitor') };
const views = { test: $('view-test'), monitor: $('view-monitor') };

function showTab(name, remember = true) {
  for (const k of Object.keys(tabs)) {
    const on = k === name;
    tabs[k].setAttribute('aria-selected', String(on));
    tabs[k].tabIndex = on ? 0 : -1;
    views[k].hidden = !on;
  }
  setMonitorActive(name === 'monitor');
  if (remember) { try { localStorage.setItem(TAB_KEY, name); } catch { /* private mode */ } }
}

for (const [name, btn] of Object.entries(tabs)) {
  btn.addEventListener('click', () => showTab(name));
  btn.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const next = name === 'test' ? 'monitor' : 'test';
    showTab(next);
    tabs[next].focus();
  });
}

// ---- Boot --------------------------------------------------------------

drawTicks();
renderHistory();
initMonitor();

// ?run or #run starts the speed test straight away (handy for demos); #monitor opens the monitor.
const params = new URLSearchParams(location.search);
if (params.has('run') || location.hash === '#run') {
  showTab('test', false);
  start();
} else if (location.hash === '#monitor' || params.has('monitor')) {
  showTab('monitor', false);
} else {
  showTab(localStorage.getItem(TAB_KEY) === 'monitor' ? 'monitor' : 'test', false);
}

// Offline support for the website / installed web app. Native shells bundle the files already.
const isNativeShell = !!window.Capacitor?.isNativePlatform?.() || '__TAURI_INTERNALS__' in window;
if ('serviceWorker' in navigator && location.protocol === 'https:' && !isNativeShell) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
