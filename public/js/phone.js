import { isHosted, joinHostedRoom } from './channel.js?v=3';
import { OneEuro, compensateAxes, screenAngle } from './orient.js?v=3';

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
  flight: document.getElementById('flight'),
  throttle: document.getElementById('throttle'),
  throttleVal: document.getElementById('throttle-val'),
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
let gravity = null;
let refAxes = null;
let yawHold = 0;
let lastYawTime = null;
let computerOn = false;
let sensorsAttached = false;
let sensorTimer = 0;
let lastSend = 0;
let drag = null;
let throttle = 0.42;

els.throttle.addEventListener('input', () => {
  throttle = Number(els.throttle.value) / 100;
  els.throttleVal.textContent = `${Math.round(throttle * 100)}%`;
});

buildTape();
bootLink();
setStatus('offline', 'Offline');

if (!window.isSecureContext) {
  els.note.textContent = 'Motion sensors need the secure phone link from the dashboard. Open the https address and accept the certificate.';
}

els.connect.addEventListener('click', () => begin());
els.calibrate.addEventListener('click', () => calibrate(true));
els.stop.addEventListener('click', () => stopSensors());

function onOrientation(event) {
  if (!streaming) return;
  if (!Number.isFinite(event.beta) && !Number.isFinite(event.gamma)) return;
  latestEvent = event;
  sawSensor = true;
  simMode = false;
  els.sim.hidden = true;
}

function onMotion(event) {
  if (!streaming) return;
  const acc = event.accelerationIncludingGravity;
  if (acc && Number.isFinite(acc.x) && Number.isFinite(acc.y) && Number.isFinite(acc.z)) {
    gravity = { x: acc.x, y: acc.y, z: acc.z };
    sawSensor = true;
    simMode = false;
    els.sim.hidden = true;
  }
  const rate = event.rotationRate;
  if (rate && Number.isFinite(rate.alpha)) {
    const now = performance.now();
    const dt = lastYawTime == null ? 0 : Math.min(0.08, (now - lastYawTime) / 1000);
    lastYawTime = now;
    yawHold += rate.alpha * dt;
  }
}

function attachSensors() {
  if (sensorsAttached) return;
  sensorsAttached = true;
  window.addEventListener('deviceorientation', onOrientation, true);
  window.addEventListener('deviceorientationabsolute', onOrientation, true);
  window.addEventListener('devicemotion', onMotion, true);
}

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

function requestMotionPermission() {
  const jobs = [];
  if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
    jobs.push(DeviceOrientationEvent.requestPermission());
  }
  if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
    jobs.push(DeviceMotionEvent.requestPermission());
  }
  if (!jobs.length) return Promise.resolve(true);
  return Promise.allSettled(jobs).then((results) => (
    results.some((result) => result.status === 'fulfilled' && result.value === 'granted')
  ));
}

async function begin() {
  els.connect.disabled = true;
  els.note.textContent = '';
  try {
    const granted = await requestMotionPermission();
    if (!granted) {
      els.note.textContent = 'Motion access was denied. On iPhone, allow Motion & Orientation Access for Safari, then try again.';
      els.connect.disabled = false;
      return;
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

  attachSensors();
  streaming = true;
  sawSensor = false;
  refAxes = null;
  yawHold = 0;
  lastYawTime = null;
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
  const mobile = /iPhone|iPad|Android|Mobile/i.test(navigator.userAgent) || navigator.maxTouchPoints > 1;
  sensorTimer = window.setTimeout(() => {
    if (sawSensor) return;
    if (mobile) {
      els.sim.hidden = false;
      els.sim.textContent = 'This phone is not sending motion yet. Allow motion access, then tap Stop and Connect again.';
      setStatus('ready', 'No sensor');
      return;
    }
    simMode = true;
    els.sim.hidden = false;
    setStatus('live', 'Manual');
  }, 2000);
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
  if (simMode && !sawSensor) {
    sim.pitch = 0;
    sim.roll = 0;
    sim.yaw = 0;
  }
  refAxes = null;
  yawHold = 0;
  lastYawTime = null;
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
    if (isHosted() && !computerOn) setStatus('ready', 'No computer');
    else if (sawSensor || simMode) setStatus('live', simMode && !sawSensor ? 'Manual' : 'Live');
    if (now - lastSend > 33) {
      lastSend = now;
      send({
        type: 'telemetry',
        pitch: round(sample.pitch),
        roll: round(sample.roll),
        yaw: round(sample.yaw),
        throttle: Math.round(throttle * 100) / 100,
        alpha: sample.alpha,
        beta: sample.beta,
        gamma: sample.gamma,
      });
    }
  }
  requestAnimationFrame(frame);
}

function gravityAxes(acc) {
  let x = acc.x;
  let y = acc.y;
  let z = acc.z;
  const angle = ((screenAngle() % 360) + 360) % 360;
  if (angle === 90) {
    const swap = x;
    x = y;
    y = -swap;
  } else if (angle === 270) {
    const swap = x;
    x = -y;
    y = swap;
  } else if (angle === 180) {
    x = -x;
    y = -y;
  }
  return {
    pitch: Math.atan2(-z, -y) * (180 / Math.PI),
    roll: Math.atan2(x, Math.hypot(y, z)) * (180 / Math.PI),
  };
}

function readAxes() {
  if (gravity) {
    const axes = gravityAxes(gravity);
    return {
      pitch: axes.pitch,
      roll: axes.roll,
      yaw: yawHold,
      alpha: latestEvent ? latestEvent.alpha : null,
      beta: latestEvent ? latestEvent.beta : null,
      gamma: latestEvent ? latestEvent.gamma : null,
    };
  }
  if (latestEvent && (Number.isFinite(latestEvent.beta) || Number.isFinite(latestEvent.gamma))) {
    const axes = compensateAxes(latestEvent.beta || 0, latestEvent.gamma || 0, screenAngle());
    return {
      pitch: axes.pitch,
      roll: axes.roll,
      yaw: yawHold,
      alpha: latestEvent.alpha,
      beta: latestEvent.beta,
      gamma: latestEvent.gamma,
    };
  }
  return null;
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
  const axes = readAxes();
  if (!axes) return null;
  if (!refAxes) {
    refAxes = { pitch: axes.pitch, roll: axes.roll, yaw: axes.yaw };
    return { pitch: 0, roll: 0, yaw: 0, alpha: axes.alpha, beta: axes.beta, gamma: axes.gamma };
  }
  return {
    pitch: filters.pitch.filter(refAxes.pitch - axes.pitch, now),
    roll: filters.roll.filter(axes.roll - refAxes.roll, now),
    yaw: filters.yaw.filter(axes.yaw - refAxes.yaw, now),
    alpha: axes.alpha,
    beta: axes.beta,
    gamma: axes.gamma,
  };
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
    link.onPeer(({ online }) => {
      computerOn = online;
      if (!streaming) setStatus(online ? 'live' : 'ready', online ? 'Computer on' : 'Waiting');
    });
    link.onMessage((msg) => {
      if (msg.type === 'rezero' && streaming) calibrate(true);
      if (msg.type === 'mode') applyFlightMode(msg.mode);
    });
    setStatus(computerOn ? 'live' : 'ready', computerOn ? 'Computer on' : 'Waiting');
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
    if (msg.type === 'mode') applyFlightMode(msg.mode);
  });
  socket.addEventListener('close', () => {
    if (!streaming) setStatus('offline', 'Offline');
    const wait = Math.min(8000, 500 * 2 ** retry);
    retry += 1;
    setTimeout(connectSocket, wait);
  });
}

function applyFlightMode(mode) {
  els.flight.hidden = mode !== 'freefly';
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
