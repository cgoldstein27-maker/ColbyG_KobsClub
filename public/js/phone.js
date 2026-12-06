import { isHosted, joinHostedRoom } from './channel.js';
import {
  OneEuro,
  compensateAxes,
  deviceQuaternion,
  relativeDegrees,
  screenAngle,
  unwrap,
} from './orient.js';

const params = new URLSearchParams(location.search);
const els = {
  connectStage: document.getElementById('stage-connect'),
  liveStage: document.getElementById('stage-live'),
  connect: document.getElementById('connect'),
  note: document.getElementById('connect-note'),
  status: document.getElementById('status'),
  statusText: document.getElementById('status-text'),
  ball: document.getElementById('ball'),
  bezel: document.getElementById('bezel'),
  tape: document.getElementById('tape'),
  pitch: document.getElementById('pitch'),
  roll: document.getElementById('roll'),
  yaw: document.getElementById('yaw'),
  sim: document.getElementById('sim'),
  calibrate: document.getElementById('calibrate'),
  stop: document.getElementById('stop'),
  toast: document.getElementById('toast'),
};

const filters = {
  pitch: new OneEuro(1.6, 0.035, 1),
  roll: new OneEuro(1.6, 0.035, 1),
  yaw: new OneEuro(1.4, 0.03, 1),
};

const sim = { pitch: 0, roll: 0, yaw: 0 };
const keys = new Set();
let socket;
let retry = 0;
let outbound = (msg) => {
  if (socket && socket.readyState === 1) socket.send(JSON.stringify(msg));
};
let streaming = false;
let simMode = params.get('sim') === '1';
let sawSensor = false;
let latestEvent = null;
let latestRate = null;
let latestQ = null;
let refQ = null;
let refFallback = null;
let yawUnwrap = null;
let integratedYaw = 0;
let lastRateTime = null;
let sensorTimer = 0;
let lastSend = 0;
let drag = null;

buildTape();
bootLink();
setStatus('offline', 'Offline');

if (!window.isSecureContext) {
  els.note.textContent = 'Motion sensors need the secure phone link from the dashboard. Open the https address and accept the certificate.';
}

els.connect.addEventListener('click', () => begin());
els.calibrate.addEventListener('click', () => calibrate(true));
els.stop.addEventListener('click', () => stopSensors());

window.addEventListener('deviceorientation', (event) => {
  if (!streaming) return;
  if (!Number.isFinite(event.beta) && !Number.isFinite(event.gamma)) return;
  sawSensor = true;
  simMode = false;
  els.sim.hidden = true;
  latestEvent = event;
});

window.addEventListener('devicemotion', (event) => {
  if (!streaming || !event.rotationRate) return;
  latestRate = event.rotationRate;
});

window.addEventListener('keydown', (event) => keys.add(event.code));
window.addEventListener('keyup', (event) => keys.delete(event.code));

els.bezel.addEventListener('pointerdown', (event) => {
  if (!simMode || !streaming) return;
  els.bezel.setPointerCapture(event.pointerId);
  drag = { x: event.clientX, y: event.clientY, pitch: sim.pitch, roll: sim.roll };
});
els.bezel.addEventListener('pointermove', (event) => {
  if (!drag) return;
  sim.roll = clamp(drag.roll + (event.clientX - drag.x) * 0.28, -75, 75);
  sim.pitch = clamp(drag.pitch + (drag.y - event.clientY) * 0.28, -75, 75);
});
els.bezel.addEventListener('pointerup', () => { drag = null; });
els.bezel.addEventListener('pointercancel', () => { drag = null; });

requestAnimationFrame(frame);

async function begin() {
  els.connect.disabled = true;
  els.note.textContent = '';
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      const orientation = await DeviceOrientationEvent.requestPermission();
      if (orientation !== 'granted') {
        els.note.textContent = 'Motion access was denied. On iPhone, allow Motion & Orientation Access for Safari, then try again.';
        els.connect.disabled = false;
        return;
      }
    }
    if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
      await DeviceMotionEvent.requestPermission().catch(() => {});
    }
  } catch (error) {
    els.note.textContent = window.isSecureContext
      ? 'This browser blocked motion sensors. Use Safari on iPhone and allow the request.'
      : 'Open the https phone link and accept the certificate before connecting.';
    els.connect.disabled = false;
    return;
  }

  try {
    await screen.orientation?.lock?.('portrait');
  } catch {
    /* optional */
  }

  streaming = true;
  sawSensor = false;
  refQ = null;
  refFallback = null;
  yawUnwrap = null;
  integratedYaw = 0;
  filters.pitch.reset();
  filters.roll.reset();
  filters.yaw.reset();
  els.connectStage.classList.add('hidden');
  els.liveStage.classList.remove('hidden');
  els.calibrate.disabled = false;
  els.stop.disabled = false;
  els.sim.hidden = !simMode;
  setStatus('ready', 'Arming');
  send({ type: 'sensors', active: true });
  clearTimeout(sensorTimer);
  sensorTimer = window.setTimeout(() => {
    if (!sawSensor) {
      simMode = true;
      els.sim.hidden = false;
      setStatus('live', simMode ? 'Manual' : 'Live');
    }
  }, 1500);
}

function stopSensors() {
  streaming = false;
  simMode = params.get('sim') === '1';
  els.liveStage.classList.add('hidden');
  els.connectStage.classList.remove('hidden');
  els.connect.disabled = false;
  els.calibrate.disabled = true;
  els.stop.disabled = true;
  setStatus(socket && socket.readyState === 1 ? 'ready' : 'offline', socket && socket.readyState === 1 ? 'Ready' : 'Offline');
  send({ type: 'sensors', active: false });
}

function calibrate(fromUser) {
  if (simMode) {
    sim.pitch = 0;
    sim.roll = 0;
    sim.yaw = 0;
  } else if (latestQ) {
    refQ = { ...latestQ };
  } else if (latestEvent && Number.isFinite(latestEvent.beta)) {
    refFallback = fallbackSample(performance.now());
  }
  yawUnwrap = null;
  filters.pitch.reset();
  filters.roll.reset();
  filters.yaw.reset();
  if (fromUser) {
    navigator.vibrate?.(12);
    flash('Neutral set');
    send({ type: 'calibrated' });
  }
}

function frame(now) {
  if (streaming && simMode) {
    const step = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 1.8 : 0.7;
    if (keys.has('ArrowUp')) sim.pitch = clamp(sim.pitch + step, -75, 75);
    if (keys.has('ArrowDown')) sim.pitch = clamp(sim.pitch - step, -75, 75);
    if (keys.has('ArrowRight')) sim.roll = clamp(sim.roll + step, -75, 75);
    if (keys.has('ArrowLeft')) sim.roll = clamp(sim.roll - step, -75, 75);
    if (keys.has('KeyE')) sim.yaw += step;
    if (keys.has('KeyQ')) sim.yaw -= step;
    if (keys.has('KeyC')) calibrate(true);
  }

  const sample = streaming ? readSample(now) : null;
  if (sample) {
    paint(sample);
    if (sawSensor || simMode) setStatus('live', simMode && !sawSensor ? 'Manual' : 'Live');
    if (now - lastSend > 33) {
      lastSend = now;
      send({
        type: 'telemetry',
        pitch: round(sample.pitch),
        roll: round(sample.roll),
        yaw: round(sample.yaw),
        alpha: sample.alpha,
        beta: sample.beta,
        gamma: sample.gamma,
      });
    }
  }
  requestAnimationFrame(frame);
}

function readSample(now) {
  if (simMode && !sawSensor) {
    return {
      pitch: sim.pitch,
      roll: sim.roll,
      yaw: sim.yaw,
      alpha: sim.yaw,
      beta: sim.pitch,
      gamma: sim.roll,
    };
  }
  if (!latestEvent) return null;

  let raw;
  if (Number.isFinite(latestEvent.alpha) && Number.isFinite(latestEvent.beta) && Number.isFinite(latestEvent.gamma)) {
    latestQ = deviceQuaternion(latestEvent.alpha, latestEvent.beta, latestEvent.gamma, screenAngle());
    if (!refQ) {
      refQ = { ...latestQ };
      return { pitch: 0, roll: 0, yaw: 0, alpha: latestEvent.alpha, beta: latestEvent.beta, gamma: latestEvent.gamma };
    }
    raw = relativeDegrees(latestQ, refQ);
  } else if (Number.isFinite(latestEvent.beta) || Number.isFinite(latestEvent.gamma)) {
    const fb = fallbackSample(now);
    if (!refFallback) {
      refFallback = fb;
      return { pitch: 0, roll: 0, yaw: 0, alpha: latestEvent.alpha, beta: latestEvent.beta, gamma: latestEvent.gamma };
    }
    raw = {
      pitch: fb.pitch - refFallback.pitch,
      roll: fb.roll - refFallback.roll,
      yaw: fb.yaw - refFallback.yaw,
    };
  } else {
    return null;
  }

  yawUnwrap = unwrap(yawUnwrap, raw.yaw);
  return {
    pitch: filters.pitch.filter(raw.pitch, now),
    roll: filters.roll.filter(raw.roll, now),
    yaw: filters.yaw.filter(yawUnwrap, now),
    alpha: latestEvent.alpha,
    beta: latestEvent.beta,
    gamma: latestEvent.gamma,
  };
}

function fallbackSample(now) {
  const dt = lastRateTime == null ? 0 : Math.min(0.1, (now - lastRateTime) / 1000);
  lastRateTime = now;
  if (latestRate && Number.isFinite(latestRate.alpha)) integratedYaw += latestRate.alpha * dt;
  const axes = compensateAxes(latestEvent.beta || 0, latestEvent.gamma || 0, screenAngle());
  return { pitch: axes.pitch, roll: axes.roll, yaw: integratedYaw };
}

function paint(sample) {
  const pitchPx = clamp(sample.pitch, -50, 50) * 1.7;
  els.ball.style.transform = `rotate(${(-sample.roll).toFixed(2)}deg) translateY(${pitchPx.toFixed(1)}px)`;
  els.tape.style.transform = `translateX(${(-360 - sample.yaw * 2).toFixed(1)}px)`;
  els.pitch.textContent = fmt(sample.pitch);
  els.roll.textContent = fmt(sample.roll);
  els.yaw.textContent = fmt(sample.yaw);
}

function bootLink() {
  const room = params.get('room');
  if (isHosted() || room) {
    if (!room) {
      els.note.textContent = 'Open the phone link from the computer dashboard so this phone joins the same room.';
      return;
    }
    connectHosted(room);
    return;
  }
  connectSocket();
}

async function connectHosted(room) {
  setStatus('ready', 'Pairing');
  try {
    const link = await joinHostedRoom(room);
    outbound = (msg) => link.send(msg);
    link.onMessage((msg) => {
      if (msg.type === 'rezero' && streaming) calibrate(true);
    });
    setStatus('ready', 'Ready');
  } catch {
    els.note.textContent = 'Could not reach the computer page. Refresh both devices and use the link from the dashboard.';
    setStatus('offline', 'Offline');
  }
}

function connectSocket() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  socket = new WebSocket(`${proto}//${location.host}`);
  socket.addEventListener('open', () => {
    retry = 0;
    socket.send(JSON.stringify({ type: 'hello', role: 'phone' }));
    if (!streaming) setStatus('ready', 'Ready');
    if (streaming) send({ type: 'sensors', active: true });
  });
  socket.addEventListener('message', (event) => {
    let msg;
    try { msg = JSON.parse(event.data); } catch { return; }
    if (msg.type === 'rezero' && streaming) calibrate(true);
  });
  socket.addEventListener('close', () => {
    if (!streaming) setStatus('offline', 'Offline');
    const wait = Math.min(8000, 500 * 2 ** retry);
    retry += 1;
    setTimeout(connectSocket, wait);
  });
}

function send(msg) {
  outbound(msg);
}

function setStatus(kind, text) {
  els.status.className = `pill ${kind === 'offline' ? '' : kind}`;
  els.statusText.textContent = text;
}

function flash(text) {
  els.toast.hidden = false;
  els.toast.textContent = text;
  setTimeout(() => { els.toast.hidden = true; }, 1400);
}

function buildTape() {
  for (let deg = -180; deg <= 180; deg += 15) {
    const mark = document.createElement('span');
    mark.style.left = `${(deg + 180) * 2}px`;
    mark.textContent = Math.abs(deg) % 30 === 0 ? String(deg) : '';
    els.tape.append(mark);
  }
}

function fmt(n) {
  const value = Math.abs(n) < 0.05 ? 0 : n;
  return `${value < 0 ? '−' : '+'}${Math.abs(value).toFixed(1)}°`;
}

function round(n) {
  return Math.round(n * 10) / 10;
}

function clamp(n, a, b) {
  return Math.min(b, Math.max(a, n));
}
