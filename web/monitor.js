// Live network monitor: what the whole device is downloading and uploading right now.
//
// Browsers can't see device-wide traffic, so the numbers come from native code:
//   desktop (Tauri)   → src-tauri/src/meter.rs          via invoke('net_counters')
//   Android / iOS     → plugins/net-monitor             via Capacitor's NetMonitor plugin
// On the plain website the screen explains this and links to the apps.

const $ = (id) => document.getElementById(id);
const WINDOW = 60;            // seconds shown in the chart
const MIN_SCALE = 10_000;     // bytes/s: keeps an idle line from looking like noise
const UNIT_KEY = 'netneedle.units';
const RELEASES = 'https://github.com/DewanTechUS/NetNeedle/releases/latest';

// ---- Where the numbers come from ---------------------------------------------

let pluginProxy;
function source() {
  const tauri = window.__TAURI__?.core;
  if (tauri?.invoke) return { platform: 'desktop', read: () => tauri.invoke('net_counters') };

  const cap = window.Capacitor;
  if (cap?.isNativePlatform?.() && cap.registerPlugin) {
    pluginProxy ??= cap.registerPlugin('NetMonitor');
    const p = pluginProxy;
    const platform = cap.getPlatform();
    return {
      platform,
      read: () => p.getCounters(),
      meter: platform === 'android'
        ? { get: () => p.getStatusBarMeter(), start: () => p.startStatusBarMeter(), stop: () => p.stopStatusBarMeter() }
        : null,
    };
  }
  return null;
}

// ---- Formatting ---------------------------------------------------------------

let bits = localStorage.getItem(UNIT_KEY) === 'bits';

/** bytes/s → ['1.2', 'MB/s'] or, in bits mode, ['9.6', 'Mbps'] */
function rateParts(bytesPerSec) {
  const v0 = Math.max(0, bytesPerSec || 0) * (bits ? 8 : 1);
  const units = bits ? ['bps', 'Kbps', 'Mbps', 'Gbps'] : ['B/s', 'KB/s', 'MB/s', 'GB/s'];
  let v = v0, i = 0;
  while (v >= 999.5 && i < units.length - 1) { v /= 1000; i++; }
  return [v < 10 && i > 0 ? v.toFixed(1) : String(Math.round(v)), units[i]];
}
const rate = (b) => rateParts(b).join(' ');

function size(bytes) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = Math.max(0, bytes || 0), i = 0;
  while (v >= 999.5 && i < units.length - 1) { v /= 1000; i++; }
  return `${v < 10 && i > 0 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

// ---- State --------------------------------------------------------------------

const els = {};
let src = null;
let timer = 0;
let active = false;
let prev = null;          // last reading
let resumed = true;       // next reading follows a pause: count bytes, don't plot a rate
const hist = [];          // [{ at, d, u }] newest last, bytes/s
const totals = { d: 0, u: 0, peakD: 0, peakU: 0 };
let latest = null;        // last raw reading (for "since device started")

export function initMonitor() {
  for (const id of ['m-down', 'm-down-unit', 'm-up', 'm-up-unit', 'm-chart', 'm-tip', 'm-scale', 'm-sess-down',
    'm-sess-up', 'm-boot-down', 'm-boot-up', 'm-mob-row', 'm-mob-down', 'm-mob-up', 'm-peak-down', 'm-peak-up',
    'm-units', 'm-meter', 'm-meter-toggle', 'm-meter-msg', 'm-note', 'm-live', 'm-web', 'm-table-body', 'm-desk-link',
    'm-android-link']) els[id] = $(id);

  src = source();
  document.body.dataset.monitor = src ? src.platform : 'web';
  els['m-desk-link'].href = RELEASES;
  els['m-android-link'].href = RELEASES;

  if (!src) return;

  els['m-note'].textContent = {
    desktop: 'Closing the window keeps NetNeedle running in the tray, with your live speed there. Use Quit in the tray menu to stop it.',
    android: 'Counts all apps on this device, on Wi-Fi and mobile data.',
    ios: 'Counts all apps on this device, on Wi-Fi and mobile data, while NetNeedle is open.',
  }[src.platform] || '';

  els['m-units'].addEventListener('click', () => {
    bits = !bits;
    localStorage.setItem(UNIT_KEY, bits ? 'bits' : 'bytes');
    render();
  });

  setupChartHover();
  setupMeter();
  window.addEventListener('resize', () => active && drawChart());
  document.addEventListener('visibilitychange', () => (document.hidden ? pause() : active && resume()));
}

export function setMonitorActive(on) {
  active = on;
  if (!src) return;
  on ? resume() : pause();
}

function resume() {
  if (timer || document.hidden) return;
  resumed = true;
  tick();
  timer = setInterval(tick, 1000);
}

function pause() {
  clearInterval(timer);
  timer = 0;
}

async function tick() {
  let r;
  try {
    r = await src.read();
  } catch (e) {
    console.error(e);
    els['m-note'].textContent = "This device isn't reporting network statistics right now.";
    return;
  }
  latest = r;
  if (prev && r.t > prev.t) {
    const dRx = r.rx - prev.rx, dTx = r.tx - prev.tx;
    if (dRx >= 0 && dTx >= 0) {          // counters reset or wrapped: skip this one reading
      totals.d += dRx;
      totals.u += dTx;
      if (!resumed) {
        const secs = (r.t - prev.t) / 1000;
        const d = dRx / secs, u = dTx / secs;
        hist.push({ at: Date.now(), d, u });
        if (hist.length > WINDOW) hist.shift();
        totals.peakD = Math.max(totals.peakD, d);
        totals.peakU = Math.max(totals.peakU, u);
      }
    }
    resumed = false;
  }
  prev = r;
  render();
}

// ---- Rendering ----------------------------------------------------------------

function render() {
  const last = hist[hist.length - 1] || { d: 0, u: 0 };
  [els['m-down'].textContent, els['m-down-unit'].textContent] = rateParts(last.d);
  [els['m-up'].textContent, els['m-up-unit'].textContent] = rateParts(last.u);
  els['m-units'].textContent = bits ? 'Show in MB/s' : 'Show in Mbps';

  els['m-sess-down'].textContent = size(totals.d);
  els['m-sess-up'].textContent = size(totals.u);
  els['m-peak-down'].textContent = rate(totals.peakD);
  els['m-peak-up'].textContent = rate(totals.peakU);
  if (latest) {
    els['m-boot-down'].textContent = size(latest.bootRx ?? latest.rx);
    els['m-boot-up'].textContent = size(latest.bootTx ?? latest.tx);
    const hasMobile = (latest.mobileRx || 0) + (latest.mobileTx || 0) > 0;
    els['m-mob-row'].hidden = !hasMobile;
    if (hasMobile) {
      els['m-mob-down'].textContent = size(latest.mobileRx);
      els['m-mob-up'].textContent = size(latest.mobileTx);
    }
  }
  drawChart();
  renderTable();
}

function niceMax(v) {
  const x = Math.max(v, MIN_SCALE) * (bits ? 8 : 1);
  const p = 10 ** Math.floor(Math.log10(x));
  const m = [1, 2, 5, 10].find((s) => s * p >= x);
  return (m * p) / (bits ? 8 : 1);
}

let geom = null; // for hover

function drawChart() {
  const svg = els['m-chart'];
  const w = Math.max(240, svg.clientWidth || 600);
  const h = Math.max(120, svg.clientHeight || 170);
  const pad = { l: 6, r: 6, t: 10, b: 22 };
  const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
  const max = niceMax(Math.max(0, ...hist.map((p) => Math.max(p.d, p.u))));
  const x = (i) => pad.l + iw * ((WINDOW - hist.length + i) / (WINDOW - 1));
  const y = (v) => pad.t + ih - (Math.min(v, max) / max) * ih;
  geom = { x, w, pad, iw, n: hist.length };

  const line = (k) => hist.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p[k]).toFixed(1)}`).join('');
  const area = (k) => hist.length < 2 ? '' :
    `${line(k)}L${x(hist.length - 1).toFixed(1)} ${pad.t + ih}L${x(0).toFixed(1)} ${pad.t + ih}Z`;

  const grid = [0, 0.5, 1].map((f) => {
    const gy = (pad.t + ih - f * ih).toFixed(1);
    return `<line class="grid${f === 0 ? ' base' : ''}" x1="${pad.l}" x2="${w - pad.r}" y1="${gy}" y2="${gy}"/>`;
  }).join('');

  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.innerHTML = `${grid}
    <path class="area down" d="${area('d')}"/><path class="area up" d="${area('u')}"/>
    <path class="line up" d="${line('u')}"/><path class="line down" d="${line('d')}"/>
    <text class="axis" x="${pad.l}" y="${h - 6}">60 s ago</text>
    <text class="axis" x="${w - pad.r}" y="${h - 6}" text-anchor="end">now</text>
    <line class="cross" id="m-cross" y1="${pad.t}" y2="${pad.t + ih}" x1="-10" x2="-10"/>`;
  els['m-scale'].textContent = `Scale: up to ${rate(max)}`;
}

function setupChartHover() {
  const svg = els['m-chart'], tip = els['m-tip'];
  const hide = () => { tip.hidden = true; svg.querySelector('#m-cross')?.setAttribute('x1', -10); svg.querySelector('#m-cross')?.setAttribute('x2', -10); };
  svg.addEventListener('pointerleave', hide);
  svg.addEventListener('pointermove', (e) => {
    if (!geom || !geom.n) return hide();
    const box = svg.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * geom.w;
    const slot = Math.round(((px - geom.pad.l) / geom.iw) * (WINDOW - 1));
    const i = Math.min(geom.n - 1, Math.max(0, slot - (WINDOW - geom.n)));
    const p = hist[i];
    const cx = geom.x(i);
    const cross = svg.querySelector('#m-cross');
    cross.setAttribute('x1', cx); cross.setAttribute('x2', cx);
    const ago = Math.round((Date.now() - p.at) / 1000);
    tip.innerHTML = `<span class="when">${ago <= 1 ? 'Now' : `${ago} s ago`}</span>
      <span><i class="sw down"></i>Download <b>${rate(p.d)}</b></span>
      <span><i class="sw up"></i>Upload <b>${rate(p.u)}</b></span>`;
    tip.hidden = false;
    const left = (cx / geom.w) * box.width;
    tip.style.left = `${Math.min(Math.max(left, 80), box.width - 80)}px`;
  });
}

function renderTable() {
  const body = els['m-table-body'];
  if (!body.closest('details')?.open) return;
  body.innerHTML = hist.slice(-10).reverse().map((p) =>
    `<tr><td>${new Date(p.at).toLocaleTimeString()}</td><td>${rate(p.d)}</td><td>${rate(p.u)}</td></tr>`).join('');
}

// ---- Android status-bar meter -------------------------------------------------

async function setupMeter() {
  const m = src.meter;
  els['m-meter'].hidden = !m;
  if (!m) return;
  const toggle = els['m-meter-toggle'], msg = els['m-meter-msg'];
  try {
    const s = await m.get();
    toggle.checked = !!s.enabled;
    if (s.enabled) await m.start();   // bring it back if the system stopped it
  } catch { /* leave it off */ }

  toggle.addEventListener('change', async () => {
    msg.textContent = '';
    toggle.disabled = true;
    try {
      const s = toggle.checked ? await m.start() : await m.stop();
      toggle.checked = !!s.enabled;
    } catch (e) {
      toggle.checked = false;
      msg.textContent = e?.message || "Couldn't turn on the status-bar meter.";
    } finally {
      toggle.disabled = false;
    }
  });
}
