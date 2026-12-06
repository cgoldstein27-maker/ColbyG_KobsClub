const DEG = Math.PI / 180;

export function quatFromEulerYXZ(x, y, z) {
  const c1 = Math.cos(x / 2);
  const c2 = Math.cos(y / 2);
  const c3 = Math.cos(z / 2);
  const s1 = Math.sin(x / 2);
  const s2 = Math.sin(y / 2);
  const s3 = Math.sin(z / 2);
  return normalize({
    x: s1 * c2 * c3 + c1 * s2 * s3,
    y: c1 * s2 * c3 - s1 * c2 * s3,
    z: c1 * c2 * s3 - s1 * s2 * c3,
    w: c1 * c2 * c3 + s1 * s2 * s3,
  });
}

export function quatFromAxisAngle(axis, angle) {
  const h = angle / 2;
  const s = Math.sin(h);
  return normalize({
    x: axis.x * s,
    y: axis.y * s,
    z: axis.z * s,
    w: Math.cos(h),
  });
}

export function quatMul(a, b) {
  return {
    x: a.x * b.w + a.w * b.x + a.y * b.z - a.z * b.y,
    y: a.y * b.w + a.w * b.y + a.z * b.x - a.x * b.z,
    z: a.z * b.w + a.w * b.z + a.x * b.y - a.y * b.x,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

export function quatConjugate(q) {
  return { x: -q.x, y: -q.y, z: -q.z, w: q.w };
}

export function normalize(q) {
  const n = Math.hypot(q.x, q.y, q.z, q.w) || 1;
  return { x: q.x / n, y: q.y / n, z: q.z / n, w: q.w / n };
}

function quatToEulerYXZ(q) {
  const { x, y, z, w } = normalize(q);
  const x2 = x + x;
  const y2 = y + y;
  const z2 = z + z;
  const xx = x * x2;
  const xy = x * y2;
  const xz = x * z2;
  const yy = y * y2;
  const yz = y * z2;
  const zz = z * z2;
  const wx = w * x2;
  const wy = w * y2;
  const wz = w * z2;

  const m11 = 1 - (yy + zz);
  const m13 = xz + wy;
  const m21 = xy + wz;
  const m22 = 1 - (xx + zz);
  const m23 = yz - wx;
  const m31 = xz - wy;
  const m33 = 1 - (xx + yy);

  const pitch = Math.asin(clamp(-m23, -1, 1));
  let yaw;
  let roll;
  if (Math.abs(m23) < 0.9999999) {
    yaw = Math.atan2(m13, m33);
    roll = Math.atan2(m21, m22);
  } else {
    yaw = Math.atan2(-m31, m11);
    roll = 0;
  }
  return { pitch, yaw, roll };
}

function clamp(v, a, b) {
  return Math.min(b, Math.max(a, v));
}

const Q_DEVICE = quatFromAxisAngle({ x: 1, y: 0, z: 0 }, -Math.PI / 2);

export function deviceQuaternion(alphaDeg, betaDeg, gammaDeg, screenDeg) {
  const alpha = (Number.isFinite(alphaDeg) ? alphaDeg : 0) * DEG;
  const beta = (Number.isFinite(betaDeg) ? betaDeg : 0) * DEG;
  const gamma = (Number.isFinite(gammaDeg) ? gammaDeg : 0) * DEG;
  const orient = (Number.isFinite(screenDeg) ? screenDeg : 0) * DEG;
  let q = quatFromEulerYXZ(beta, alpha, -gamma);
  q = quatMul(q, Q_DEVICE);
  q = quatMul(q, quatFromAxisAngle({ x: 0, y: 0, z: 1 }, -orient));
  return normalize(q);
}

export function relativeDegrees(current, reference) {
  const rel = quatMul(quatConjugate(reference), current);
  const e = quatToEulerYXZ(rel);
  return {
    pitch: e.pitch / DEG,
    yaw: e.yaw / DEG,
    roll: e.roll / DEG,
  };
}

export function screenAngle() {
  if (typeof screen !== 'undefined' && screen.orientation && Number.isFinite(screen.orientation.angle)) {
    return screen.orientation.angle;
  }
  if (typeof window !== 'undefined' && Number.isFinite(window.orientation)) return window.orientation;
  return 0;
}

export function compensateAxes(beta, gamma, angle) {
  const a = ((angle % 360) + 360) % 360;
  if (a === 90) return { pitch: gamma, roll: -beta };
  if (a === 270) return { pitch: -gamma, roll: beta };
  if (a === 180) return { pitch: -beta, roll: -gamma };
  return { pitch: beta, roll: gamma };
}

function smoothingAlpha(freq, cutoff) {
  const tau = 1 / (2 * Math.PI * cutoff);
  const te = 1 / freq;
  return 1 / (1 + tau / te);
}

class LowPass {
  constructor() {
    this.y = null;
  }
  next(x, alpha) {
    if (this.y == null || !Number.isFinite(this.y)) this.y = x;
    else this.y = alpha * x + (1 - alpha) * this.y;
    return this.y;
  }
  reset() {
    this.y = null;
  }
}

export class OneEuro {
  constructor(minCutoff = 1.5, beta = 0.03, dCutoff = 1) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.x = new LowPass();
    this.dx = new LowPass();
    this.last = null;
  }

  filter(value, nowMs) {
    if (!Number.isFinite(value)) return this.x.y ?? 0;
    if (this.last == null) {
      this.last = nowMs;
      return this.x.next(value, 1);
    }
    const dt = Math.max((nowMs - this.last) / 1000, 1 / 120);
    this.last = nowMs;
    const freq = 1 / dt;
    const prev = this.x.y == null ? value : this.x.y;
    const dx = (value - prev) / dt;
    const edx = this.dx.next(dx, smoothingAlpha(freq, this.dCutoff));
    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    return this.x.next(value, smoothingAlpha(freq, cutoff));
  }

  reset() {
    this.x.reset();
    this.dx.reset();
    this.last = null;
  }
}

export function unwrap(prev, next) {
  if (prev == null || !Number.isFinite(prev)) return next;
  let delta = next - prev;
  delta = ((delta + 180) % 360 + 360) % 360 - 180;
  return prev + delta;
}
