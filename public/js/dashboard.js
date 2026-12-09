import { hostedPhoneUrl, isHosted, joinHostedRoom, roomCode } from './channel.js?v=3';
import { CRAFTS, mountScene } from './scene.js?v=12';

const MODES = [
  { id: 'attitude', name: 'Attitude', copy: 'The craft matches the phone. Tilt rolls and pitches it. A twist yaws.' },
  { id: 'pilot', name: 'Pilot', copy: 'Tilt forward to accelerate. Side tilt banks and turns. A twist adds yaw.' },
  { id: 'hover', name: 'Hover', copy: 'Tilt slides the craft up, down, and sideways. A twist rotates it in place.' },
  { id: 'freefly', name: 'Free fly', copy: 'The ship matches the phone. Lean forward to dive, lean left to turn left. The slider sets speed.' },
];

const settings = loadSettings();
const history = [];
const stamps = [];
const keys = new Set();
const sim = { pitch: 0, roll: 0, yaw: 0, throttle: 0.42 };

const els = {
  dot: document.getElementById('status-dot'),
  status: document.getElementById('status-label'),
  linkState: document.getElementById('link-state'),
  hz: document.getElementById('link-hz'),
  pitch: document.getElementById('pitch'),
  roll: document.getElementById('roll'),
  yaw: document.getElementById('yaw'),
  pitchMeter: document.getElementById('pitch-meter'),
  rollMeter: document.getElementById('roll-meter'),
  yawMeter: document.getElementById('yaw-meter'),
  raw: document.getElementById('raw'),
  graph: document.getElementById('graph'),
  phoneUrl: document.getElementById('phone-url'),
  copy: document.getElementById('copy-url'),
  qr: document.getElementById('qr'),
  pairHint: document.getElementById('pair-hint'),
  craft: document.getElementById('craft'),
  modes: document.getElementById('modes'),
  modeCopy: document.getElementById('mode-copy'),
  sensitivity: document.getElementById('sensitivity'),
  sensVal: document.getElementById('sens-val'),
  smoothing: document.getElementById('smoothing'),
  smoothVal: document.getElementById('smooth-val'),
  reset: document.getElementById('reset'),
  toast: document.getElementById('toast'),
  clock: document.getElementById('clock'),
  craftName: document.getElementById('craft-name'),
  craftClass: document.getElementById('craft-class'),
  spd: document.getElementById('hud-spd'),
  alt: document.getElementById('hud-alt'),
  hdg: document.getElementById('hud-hdg'),
};

const scene = mountScene(document.getElementById('view'));
window.__lumen = scene;

let phoneOnline = false;
let phoneStreaming = false;
let lastPacket = 0;
let shown = { pitch: 0, roll: 0, yaw: 0, alpha: null, beta: null, gamma: null };
let socket;
let retry = 0;
let phoneUrl = '';
let hostedSend = null;

CRAFTS.forEach((craft) => {
  const option = document.createElement('option');
  option.value = craft.id;
  option.textContent = `${craft.name} — ${craft.klass}`;
  els.craft.append(option);
});

MODES.forEach((mode) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = mode.name;
  button.dataset.mode = mode.id;
  button.setAttribute('role', 'radio');
  button.addEventListener('click', () => setMode(mode.id));
  els.modes.append(button);
});

applySettings();
bootLink();
requestAnimationFrame(loop);

els.craft.addEventListener('change', () => {
  settings.craft = els.craft.value;
  scene.setCraft(settings.craft);
  paintCraft();
  saveSettings();
});

els.sensitivity.addEventListener('input', () => {
  settings.sensitivity = Number(els.sensitivity.value);
  scene.setSensitivity(settings.sensitivity);
  els.sensVal.textContent = `${settings.sensitivity.toFixed(2)}×`;
  saveSettings();
});

els.smoothing.addEventListener('input', () => {
  settings.smoothing = Number(els.smoothing.value);
  scene.setSmoothing(settings.smoothing);
  els.smoothVal.textContent = smoothLabel(settings.smoothing);
  saveSettings();
});

document.querySelectorAll('.chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    const axis = chip.dataset.axis;
    settings.invert[axis] = !settings.invert[axis];
    chip.setAttribute('aria-pressed', String(settings.invert[axis]));
    scene.setInvert(settings.invert);
    saveSettings();
  });
});

els.reset.addEventListener('click', () => resetCraft());
els.copy.addEventListener('click', async () => {
  if (!phoneUrl) return;
  try {
    await navigator.clipboard.writeText(phoneUrl);
    els.copy.textContent = 'Copied';
    setTimeout(() => { els.copy.textContent = 'Copy link'; }, 1200);
  } catch {
    els.copy.textContent = 'Copy failed';
  }
});

window.addEventListener('keydown', (event) => {
  if (event.repeat) return;
  keys.add(event.code);
  if (event.code === 'KeyR') resetCraft();
  if (event.code === 'Digit1') setMode('attitude');
  if (event.code === 'Digit2') setMode('pilot');
  if (event.code === 'Digit3') setMode('hover');
  if (event.code === 'Digit4') setMode('freefly');
});
window.addEventListener('keyup', (event) => keys.delete(event.code));

function bootLink() {
  if (isHosted()) {
    startHostedLink();
    return;
  }
  connect();
  loadSession();
}

async function startHostedLink() {
  const room = roomCode();
  phoneUrl = hostedPhoneUrl(room);
  els.phoneUrl.textContent = phoneUrl.replace(/^https?:\/\//, '');
  els.phoneUrl.href = phoneUrl;
  els.pairHint.textContent = `Room ${room}. Open this link on your phone, then tap Connect.`;
  els.linkState.textContent = 'Pairing';
  try {
    const QR = await import('https://cdn.jsdelivr.net/npm/qrcode@1.5.4/+esm');
    const toDataURL = QR.toDataURL || QR.default?.toDataURL;
    if (toDataURL) {
      els.qr.src = await toDataURL(phoneUrl, {
        margin: 1,
        width: 360,
        color: { dark: '#06241e', light: '#ffffff' },
      });
    }
  } catch {
    els.qr.alt = phoneUrl;
  }
  try {
    const link = await joinHostedRoom(room);
    hostedSend = (msg) => link.send(msg);
    link.onPeer(({ online }) => {
      phoneOnline = online;
      if (!online) phoneStreaming = false;
      if (online) publishMode();
      paintLink();
    });
    link.onMessage(handleDeskMessage);
  } catch {
    els.pairHint.textContent = 'The live link could not start. Refresh the page and try again.';
    els.linkState.textContent = 'Offline';
  }
}

function handleDeskMessage(msg) {
  if (msg.type === 'presence') {
    phoneOnline = Boolean(msg.online);
    if (!phoneOnline) phoneStreaming = false;
    else if (msg.streaming) phoneStreaming = true;
    if (phoneOnline) publishMode();
    paintLink();
  } else if (msg.type === 'sensors') {
    phoneStreaming = Boolean(msg.active);
    if (!msg.active) phoneStreaming = false;
    if (msg.active) publishMode();
    paintLink();
  } else if (msg.type === 'telemetry') {
    phoneOnline = true;
    phoneStreaming = true;
    lastPacket = performance.now();
    shown = {
      pitch: Number(msg.pitch) || 0,
      roll: Number(msg.roll) || 0,
      yaw: Number(msg.yaw) || 0,
      throttle: msg.throttle,
      alpha: msg.alpha,
      beta: msg.beta,
      gamma: msg.gamma,
    };
    scene.setInput(shown);
    notePacket();
    paintLink();
  } else if (msg.type === 'calibrated') {
    flash('Neutral set');
  }
}

function connect() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  socket = new WebSocket(`${proto}//${location.host}`);
  socket.addEventListener('open', () => {
    retry = 0;
    socket.send(JSON.stringify({ type: 'hello', role: 'desk' }));
  });
  socket.addEventListener('message', (event) => {
    let msg;
    try { msg = JSON.parse(event.data); } catch { return; }
    handleDeskMessage(msg);
  });
  socket.addEventListener('close', () => {
    phoneOnline = false;
    phoneStreaming = false;
    paintLink();
    const wait = Math.min(8000, 500 * 2 ** retry);
    retry += 1;
    setTimeout(connect, wait);
  });
}

function loop(now) {
  els.clock.textContent = new Date().toLocaleTimeString([], { hour12: false });
  const streaming = phoneStreaming && now - lastPacket < 1200;
  if (streaming) {
    paintReadouts(shown);
    pushHistory(shown);
  } else {
    const target = {
      pitch: (keys.has('ArrowUp') ? 32 : 0) - (keys.has('ArrowDown') ? 32 : 0),
      roll: (keys.has('ArrowRight') ? 36 : 0) - (keys.has('ArrowLeft') ? 36 : 0),
      yaw: (keys.has('KeyE') ? 48 : 0) - (keys.has('KeyQ') ? 48 : 0),
    };
    sim.pitch = glide(sim.pitch, target.pitch, 0.12);
    sim.roll = glide(sim.roll, target.roll, 0.12);
    sim.yaw = glide(sim.yaw, target.yaw, 0.08);
    if (settings.mode === 'freefly') {
      if (keys.has('KeyW')) sim.throttle = Math.min(1, sim.throttle + 0.012);
      if (keys.has('KeyS')) sim.throttle = Math.max(0, sim.throttle - 0.012);
      scene.setInput(sim);
      paintReadouts(sim);
      pushHistory(sim);
    } else if (Math.hypot(sim.pitch, sim.roll, sim.yaw) > 0.2 || keys.size) {
      scene.setInput(sim);
      paintReadouts(sim);
      pushHistory(sim);
    } else if (!phoneOnline) {
      paintReadouts(sim);
    }
    if (phoneStreaming && now - lastPacket >= 1200) paintLink();
  }
  const hud = scene.getHud();
  els.spd.textContent = hud.speed.toFixed(1);
  els.alt.textContent = hud.alt.toFixed(1);
  els.hdg.textContent = String(Math.round(hud.hdg)).padStart(3, '0');
  drawGraph();
  requestAnimationFrame(loop);
}

function paintLink() {
  const age = performance.now() - lastPacket;
  const live = phoneStreaming && age < 1200;
  els.dot.className = 'dot';
  if (!phoneOnline) {
    els.status.textContent = 'No phone';
    els.linkState.textContent = 'Waiting';
    els.hz.textContent = '— Hz';
  } else if (live) {
    els.dot.classList.add('live');
    els.status.textContent = 'Phone live';
    els.linkState.textContent = 'Streaming';
  } else if (phoneStreaming && age >= 1200) {
    els.dot.classList.add('stale');
    els.status.textContent = 'Signal lost';
    els.linkState.textContent = 'Stale';
  } else {
    els.dot.classList.add('ready');
    els.status.textContent = 'Phone ready';
    els.linkState.textContent = 'Ready';
    els.hz.textContent = '— Hz';
  }
}

function paintReadouts(sample) {
  els.pitch.textContent = fmt(sample.pitch);
  els.roll.textContent = fmt(sample.roll);
  els.yaw.textContent = fmt(sample.yaw);
  setMeter(els.pitchMeter, sample.pitch);
  setMeter(els.rollMeter, sample.roll);
  setMeter(els.yawMeter, sample.yaw);
  const a = num(sample.alpha);
  const b = num(sample.beta);
  const g = num(sample.gamma);
  els.raw.textContent = `α ${a}   β ${b}   γ ${g}`;
}

function paintCraft() {
  const craft = CRAFTS.find((item) => item.id === settings.craft) || CRAFTS[0];
  els.craftName.textContent = craft.name;
  els.craftClass.textContent = craft.klass;
}

function setMode(id) {
  settings.mode = id;
  scene.setMode(id);
  els.modes.querySelectorAll('button').forEach((button) => {
    button.setAttribute('aria-checked', String(button.dataset.mode === id));
  });
  const mode = MODES.find((item) => item.id === id);
  els.modeCopy.textContent = mode ? mode.copy : '';
  saveSettings();
  publishMode();
}

function publishMode() {
  const msg = { type: 'mode', mode: settings.mode };
  if (socket && socket.readyState === 1) socket.send(JSON.stringify(msg));
  if (hostedSend) hostedSend(msg);
}

function resetCraft() {
  sim.pitch = 0;
  sim.roll = 0;
  sim.yaw = 0;
  scene.reset();
  const rezero = { type: 'rezero' };
  if (socket && socket.readyState === 1) socket.send(JSON.stringify(rezero));
  if (hostedSend) hostedSend(rezero);
}

function notePacket() {
  const now = performance.now();
  stamps.push(now);
  while (stamps.length && now - stamps[0] > 1000) stamps.shift();
  els.hz.textContent = `${stamps.length} Hz`;
}

function pushHistory(sample) {
  const now = performance.now();
  if (history.length && now - history[history.length - 1].t < 50) return;
  history.push({ t: now, p: sample.pitch, r: sample.roll, y: sample.yaw });
  if (history.length > 160) history.shift();
}

function drawGraph() {
  const canvas = els.graph;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || 260;
  const h = canvas.clientHeight || 92;
  if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.beginPath();
  ctx.moveTo(0, h / 2);
  ctx.lineTo(w, h / 2);
  ctx.stroke();
  stroke(ctx, history.map((item) => item.p), '#3ee0c5', w, h);
  stroke(ctx, history.map((item) => item.r), '#8eb7ff', w, h);
  stroke(ctx, history.map((item) => item.y), '#e6b15a', w, h);
}

function stroke(ctx, values, color, w, h) {
  if (values.length < 2) return;
  ctx.beginPath();
  values.forEach((value, index) => {
    const x = (index / (values.length - 1)) * w;
    const y = h / 2 - (Math.max(-60, Math.min(60, value)) / 60) * (h * 0.42);
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.stroke();
}

async function loadSession() {
  try {
    const res = await fetch('/api/session');
    const data = await res.json();
    phoneUrl = data.phoneUrl;
    els.phoneUrl.textContent = data.phoneUrl.replace('https://', '');
    els.phoneUrl.href = data.phoneUrl;
    if (data.qr) els.qr.src = data.qr;
    if (!data.lan) {
      els.pairHint.textContent = 'This computer has no LAN address. Join Wi-Fi, then refresh, so the phone can reach it.';
    }
  } catch {
    els.phoneUrl.textContent = 'Link unavailable';
  }
}

function applySettings() {
  els.craft.value = settings.craft;
  els.sensitivity.value = String(settings.sensitivity);
  els.smoothing.value = String(settings.smoothing);
  els.sensVal.textContent = `${Number(settings.sensitivity).toFixed(2)}×`;
  els.smoothVal.textContent = smoothLabel(settings.smoothing);
  scene.setCraft(settings.craft);
  scene.setMode(settings.mode);
  scene.setSensitivity(settings.sensitivity);
  scene.setSmoothing(settings.smoothing);
  scene.setInvert(settings.invert);
  document.querySelectorAll('.chip').forEach((chip) => {
    chip.setAttribute('aria-pressed', String(Boolean(settings.invert[chip.dataset.axis])));
  });
  setMode(settings.mode);
  paintCraft();
  paintLink();
}

function flash(text) {
  els.toast.hidden = false;
  els.toast.textContent = text;
  setTimeout(() => { els.toast.hidden = true; }, 1600);
}

function fmt(n) {
  const value = Math.abs(n) < 0.05 ? 0 : n;
  const sign = value < 0 ? '−' : '+';
  return `${sign}${Math.abs(value).toFixed(1)}°`;
}

function num(value) {
  return Number.isFinite(value) ? Number(value).toFixed(1) : '—';
}

function setMeter(el, value) {
  const t = Math.max(-1, Math.min(1, value / 45));
  if (t >= 0) {
    el.style.left = '50%';
    el.style.width = `${t * 50}%`;
  } else {
    el.style.left = `${50 + t * 50}%`;
    el.style.width = `${-t * 50}%`;
  }
}

function glide(current, target, amount) {
  return current + (target - current) * amount;
}

function smoothLabel(value) {
  if (value < 0.25) return 'Quick';
  if (value > 0.7) return 'Smooth';
  return 'Balanced';
}

function loadSettings() {
  const base = {
    sensitivity: 1,
    smoothing: 0.35,
    mode: 'attitude',
    craft: 'vesper',
    invert: { pitch: false, roll: false, yaw: false },
  };
  try {
    const saved = JSON.parse(localStorage.getItem('lumen-settings') || '{}');
    return {
      ...base,
      ...saved,
      invert: { ...base.invert, ...(saved.invert || {}) },
    };
  } catch {
    return base;
  }
}

function saveSettings() {
  localStorage.setItem('lumen-settings', JSON.stringify(settings));
}
