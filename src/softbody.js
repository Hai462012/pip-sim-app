// Soft-tissue patch: a 3D-displaced particle sheet anchored to layered tissue.
// Strain-stiffening foundation, membrane tension, area pressure (squeezed skin bulges),
// volume return (pushed-in skin rises around the dent), viscoelastic creep, Coulomb friction,
// and hard contact against tool colliders. Runs on the CPU around the working point only.
import * as THREE from 'three';

export const GN = 80, HALF = 2.8, CELL = 2 * HALF / GN;
const SLIP = .0012;
const NN = GN * GN, cl = (x, a, b) => x < a ? a : x > b ? b : x, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// tissue depth over bone / cartilage (cm) by place on the face, in unscaled head space
export function tissue(p, S) {
  const x = Math.abs(p.x) / S, y = p.y / S, z = p.z / S;
  if (z > 10.6 && x < 2.2 && y > -1.6 && y < 4.4) return .30; if (y > 5.9) return .42; if (x > 1.4 && x < 5.4 && y > 2.2 && y < 5.4 && z > 7) return .34;
  if (y < -5.6) return .62; if (Math.hypot(x, (y + 3.2) * 1.2) < 3 && z > 9) return .75; return 1.05 - .3 * cl((x - 6) / 2, 0, 1);
}

export class SoftSkin {
  constructor() {
    const f = () => new Float32Array(NN); this.z0 = f(); this.m = f(); // rest height, facing mask
    for (const k of ['dx', 'dy', 'dz', 'vx', 'vy', 'vz', 'ex', 'ey', 'ez', 'w', 'kz', 'th', 'div', 'bl', 'tmp', 'ax', 'ay', 'az']) this[k] = f(); this.hit = new Uint8Array(NN); this.near = f();
    this.c = V(); this.t = V(1, 0, 0); this.b = V(0, 1, 0); this.n = V(0, 0, 1); this.ready = false; this.energy = 0; this.data = new Float32Array(NN * 4); this.wet = 0;
    this.tex = new THREE.DataTexture(this.data, GN, GN, THREE.RGBAFormat, THREE.FloatType); this.tex.needsUpdate = true;
  }
  local(p, o = V()) { const x = p.x - this.c.x, y = p.y - this.c.y, z = p.z - this.c.z, { t, b, n } = this; return o.set(x * t.x + y * t.y + z * t.z, x * b.x + y * b.y + z * b.z, x * n.x + y * n.y + z * n.z); }
  world(l, o = V()) { const { x, y, z } = l; return o.copy(this.c).addScaledVector(this.t, x).addScaledVector(this.b, y).addScaledVector(this.n, z); }
  dir(l, o = V()) { const { x, y, z } = l; return o.set(0, 0, 0).addScaledVector(this.t, x).addScaledVector(this.b, y).addScaledVector(this.n, z); }
  sample(A, x, y) { const gx = cl((x / HALF * .5 + .5) * GN - .5, 0, GN - 1.001), gy = cl((y / HALF * .5 + .5) * GN - .5, 0, GN - 1.001), i = gx | 0, j = gy | 0, u = gx - i, v = gy - j, k = j * GN + i; return (A[k] * (1 - u) + A[k + 1] * u) * (1 - v) + (A[k + GN] * (1 - u) + A[k + GN + 1] * u) * v; }
  dispAt(p, n, o = V()) { o.set(0, 0, 0); if (!this.ready) return o; const l = this.local(p, this._l ||= V()); if (Math.abs(l.x) > HALF - .1 || Math.abs(l.y) > HALF - .1 || Math.abs(l.z) > 2.2) return o; const f = n ? cl((n.dot(this.n) - .15) / .35, 0, 1) : 1, x = this.sample(this.dx, l.x, l.y) * f, y = this.sample(this.dy, l.x, l.y) * f, z = this.sample(this.dz, l.x, l.y) * f; return o.addScaledVector(this.t, x).addScaledVector(this.b, y).addScaledVector(this.n, z); }

  // re-centre on a new working point; tissue state is carried across so dents never pop
  place(head, c, n, S) {
    const old = this.ready && this.energy > 1e-7 ? { c: this.c.clone(), t: this.t.clone(), b: this.b.clone(), n: this.n.clone(), A: ['dx', 'dy', 'dz', 'vx', 'vy', 'vz', 'ex', 'ey', 'ez', 'w'].map(k => this[k].slice()) } : null;
    this.c.copy(c); this.n.copy(n).normalize(); this.t.set(0, 1, 0).cross(this.n); if (this.t.lengthSq() < .01) this.t.set(1, 0, 0); this.t.addScaledVector(this.n, -this.t.dot(this.n)).normalize(); this.b.crossVectors(this.n, this.t);
    const { t, b } = this, N = this.n, P = head.L1pos, F = head.L1face, z0 = this.z0.fill(-9), m = this.m.fill(0), cx = this.c.x, cy = this.c.y, cz = this.c.z, G = .5 * GN / HALF, rr = HALF * 1.5; // rasterise the resting face into the patch plane
    const nv = P.length / 3, L = this.loc && this.loc.length === nv * 3 ? this.loc : (this.loc = new Float32Array(nv * 3)); for (let i = 0; i < nv; i++) { const x = P[i * 3] - cx, y = P[i * 3 + 1] - cy, z = P[i * 3 + 2] - cz; L[i * 3] = (x * t.x + y * t.y + z * t.z) * G + GN / 2 - .5; L[i * 3 + 1] = (x * b.x + y * b.y + z * b.z) * G + GN / 2 - .5; L[i * 3 + 2] = x * N.x + y * N.y + z * N.z; }
    for (let i = 0; i < F.length; i += 3) { const A = F[i] * 3, B = F[i + 1] * 3, C = F[i + 2] * 3, z = L[A + 2]; if (z < -rr || z > rr) continue; const x0 = L[A], y0 = L[A + 1], x1 = L[B], y1 = L[B + 1], x2 = L[C], y2 = L[C + 1], d = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0); if (d < 1e-5) continue; const X0 = Math.max(0, Math.ceil(Math.min(x0, x1, x2) - .01)), X1 = Math.min(GN - 1, Math.floor(Math.max(x0, x1, x2) + .01)), Y0 = Math.max(0, Math.ceil(Math.min(y0, y1, y2) - .01)), Y1 = Math.min(GN - 1, Math.floor(Math.max(y0, y1, y2) + .01));
      for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) { const w1 = ((x - x0) * (y2 - y0) - (x2 - x0) * (y - y0)) / d, w2 = ((x1 - x0) * (y - y0) - (x - x0) * (y1 - y0)) / d; if (w1 < -.01 || w2 < -.01 || w1 + w2 > 1.01) continue; const zz = L[A + 2] * (1 - w1 - w2) + L[B + 2] * w1 + L[C + 2] * w2, k = y * GN + x; if (zz > z0[k]) { z0[k] = zz; m[k] = 1; } } }
    const q = V(), l = V(); for (let j = 0, k = 0; j < GN; j++) for (let i = 0; i < GN; i++, k++) { const x = (i + .5) * CELL - HALF, y = (j + .5) * CELL - HALF, e = Math.max(Math.abs(x), Math.abs(y)); if (!m[k]) z0[k] = -3; this.world(l.set(x, y, z0[k]), q); this.th[k] = tissue(q, S); m[k] *= cl((HALF - e) / .35, 0, 1);
      if (old) { q.sub(old.c); const ox = q.dot(old.t), oy = q.dot(old.b), oz = q.dot(old.n), ins = Math.abs(ox) < HALF - .1 && Math.abs(oy) < HALF - .1 && Math.abs(oz) < 2, s = old.A.map(A => ins ? this.sample(A, ox, oy) : 0); for (let g = 0; g < 3; g++) { q.copy(old.t).multiplyScalar(s[g * 3]).addScaledVector(old.b, s[g * 3 + 1]).addScaledVector(old.n, s[g * 3 + 2]); const a = [['dx', 'dy', 'dz'], ['vx', 'vy', 'vz'], ['ex', 'ey', 'ez']][g]; this[a[0]][k] = q.dot(this.t); this[a[1]][k] = q.dot(this.b); this[a[2]][k] = q.dot(this.n); } this.w[k] = s[9]; } }
    if (!old) for (const k of ['dx', 'dy', 'dz', 'vx', 'vy', 'vz', 'ex', 'ey', 'ez', 'w']) this[k].fill(0); this.kz.fill(1); this.ready = true; this.placed = (this.placed || 0) + 1;
  }
  // nodules are stiffer than the tissue around them
  stiffen(list) { this.kz.fill(1); const mo = (this.mound ||= new Float32Array(NN)).fill(0); for (const p of list) { const l = this.local(p.c, this._l ||= V()); p.pl = Math.abs(l.x) < HALF - .4 && Math.abs(l.y) < HALF - .4 && Math.abs(l.z) < 1.6 ? { x: l.x, y: l.y } : null; if (!p.pl) continue; const r = p.R * 1.15, k = p.nodule ?? 0, i0 = Math.max(0, ((l.x - r) / CELL + GN / 2) | 0), i1 = Math.min(GN - 1, ((l.x + r) / CELL + GN / 2) | 0), j0 = Math.max(0, ((l.y - r) / CELL + GN / 2) | 0), j1 = Math.min(GN - 1, ((l.y + r) / CELL + GN / 2) | 0); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = (i + .5) * CELL - HALF - l.x, y = (j + .5) * CELL - HALF - l.y, q = 1 - (x * x + y * y) / (r * r); if (q > 0) { this.kz[j * GN + i] += k * q; mo[j * GN + i] = Math.max(mo[j * GN + i], (p.hgt || 0) * q * q); } } } }

  // colliders: {a:[x,y,z], b:[x,y,z], r} capsule or {ring:R, c:[x,y,z], r}; vx,vy tangential tool velocity; mu friction; id
  step(dt, cols) {
    const { dx, dy, dz, vx, vy, vz, ex, ey, ez, z0, m, kz, th, div, bl, tmp, w, hit, near, ax, ay, az } = this, sub = Math.max(1, Math.ceil(dt * 240)), h = dt / sub, KX = 420, KZ = 900, KT = 5600, KA = 4600, KB = 620, KV = 1500, C = 25, CV = .16;
    { // displaced volume: wide blur of the indentation pushes the surrounding ring outwards
      const R = 7; for (let j = 0; j < GN; j++) { let s = 0, o = j * GN; for (let i = -R; i < GN; i++) { if (i + R < GN) s += Math.max(0, -dz[o + i + R]); if (i - R - 1 >= 0) s -= Math.max(0, -dz[o + i - R - 1]); if (i >= 0) tmp[o + i] = s / (2 * R + 1); } } for (let i = 0; i < GN; i++) { let s = 0; for (let j = -R; j < GN; j++) { if (j + R < GN) s += tmp[(j + R) * GN + i]; if (j - R - 1 >= 0) s -= tmp[(j - R - 1) * GN + i]; if (j >= 0) bl[j * GN + i] = s / (2 * R + 1); } } }
    for (const c of cols) { c.fn = 0; c.fx = 0; c.fy = 0; c.area = 0; }
    near.fill(0); let en = 0;
    for (let s = 0; s < sub; s++) {
      for (let j = 1; j < GN - 1; j++) for (let k = j * GN + 1, e = k + GN - 2; k < e; k++) div[k] = (dx[k + 1] - dx[k - 1] + dy[k + GN] - dy[k - GN]) * .5;
      for (let j = 1; j < GN - 1; j++) for (let k = j * GN + 1, e = k + GN - 2; k < e; k++) {
        const g = m[k]; if (g <= 0) continue; const q = kz[k], T = th[k], st = 1 + 5 * (dz[k] * dz[k] + .3 * (dx[k] * dx[k] + dy[k] * dy[k])) / (T * T), hard = .55 + .45 / T, comp = -div[k];
        ax[k] = -KX * q * hard * st * (dx[k] - ex[k]) + KT * (dx[k - 1] + dx[k + 1] + dx[k - GN] + dx[k + GN] - 4 * dx[k]) + KA * (div[k + 1] - div[k - 1]) * .5;
        ay[k] = -KX * q * hard * st * (dy[k] - ey[k]) + KT * (dy[k - 1] + dy[k + 1] + dy[k - GN] + dy[k + GN] - 4 * dy[k]) + KA * (div[k + GN] - div[k - GN]) * .5;
        az[k] = -KZ * q * hard * st * (dz[k] - ez[k]) + KT * (dz[k - 1] + dz[k + 1] + dz[k - GN] + dz[k + GN] - 4 * dz[k]) + (comp > 0 ? KB * comp / CELL : 0) + KV * (bl[k] - Math.max(0, -dz[k]) * .35);
      }
      const dmp = Math.exp(-C * h); hit.fill(0);
      for (let j = 1; j < GN - 1; j++) for (let k = j * GN + 1, e = k + GN - 2; k < e; k++) { const g = m[k]; if (g <= 0) { dx[k] = dy[k] = dz[k] = 0; continue; } vx[k] = (vx[k] + ax[k] * h) * dmp; vy[k] = (vy[k] + ay[k] * h) * dmp; vz[k] = (vz[k] + az[k] * h) * dmp; }
      for (let j = 1; j < GN - 1; j++) for (let k = j * GN + 1, e = k + GN - 2; k < e; k++) { if (m[k] <= 0) continue; vx[k] += CV * .25 * (vx[k - 1] + vx[k + 1] + vx[k - GN] + vx[k + GN] - 4 * vx[k]); vy[k] += CV * .25 * (vy[k - 1] + vy[k + 1] + vy[k - GN] + vy[k + GN] - 4 * vy[k]); vz[k] += CV * .25 * (vz[k - 1] + vz[k + 1] + vz[k - GN] + vz[k + GN] - 4 * vz[k]); const lim = .55 * th[k] + .1; dx[k] = cl(dx[k] + vx[k] * h, -lim, lim); dy[k] = cl(dy[k] + vy[k] * h, -lim, lim); dz[k] = cl(dz[k] + vz[k] * h, -.82 * th[k], .3); }
      for (const c of cols) this.contact(c, h, s === sub - 1, 1 / sub);
    }
    // slow creep, reactive blood flow, texture upload
    const kc = 1 - Math.exp(-dt / .55), kr = 1 - Math.exp(-dt / 2.6), D = this.data; let wr = 0; const hw = Math.exp(-dt / 7);
    for (let k = 0, o = 0; k < NN; k++, o += 4) { const g = m[k], lx = dx[k] * .28, ly = dy[k] * .28, lz = dz[k] * .28; ex[k] += (lx - ex[k]) * (Math.abs(lx) > Math.abs(ex[k]) ? kc : kr); ey[k] += (ly - ey[k]) * (Math.abs(ly) > Math.abs(ey[k]) ? kc : kr); ez[k] += (lz - ez[k]) * (Math.abs(lz) > Math.abs(ez[k]) ? kc : kr);
      const p = near[k]; if (p > 0) w[k] += (-Math.min(1, p) - w[k]) * Math.min(1, dt * 9); else { const sq = Math.min(1, (Math.abs(dz[k]) + Math.hypot(dx[k], dy[k])) * 2.2); if (w[k] < 0) w[k] = Math.min(.62 * -w[k] + .04, w[k] + dt * 5) ; else w[k] = Math.max(w[k] * hw, Math.min(.5, w[k] + sq * dt * .5)); } wr = Math.max(wr, Math.abs(w[k]));
      D[o] = dx[k] * g; D[o + 1] = dy[k] * g; D[o + 2] = dz[k] * g; D[o + 3] = w[k] * g; en += dx[k] * dx[k] + dy[k] * dy[k] + dz[k] * dz[k]; }
    this.energy = en; this.warm = wr; this.tex.needsUpdate = true;
  }
  contact(c, h, last, frac) {
    const { dx, dy, dz, vx, vy, vz, z0, m, hit, near, ax, ay, az } = this, r = c.r; let x0, x1, y0, y1; if (c.ring || c.disc) { const R = (c.ring || c.disc) + r; x0 = c.c[0] - R; x1 = c.c[0] + R; y0 = c.c[1] - R; y1 = c.c[1] + R; } else { x0 = Math.min(c.a[0], c.b[0]) - r; x1 = Math.max(c.a[0], c.b[0]) + r; y0 = Math.min(c.a[1], c.b[1]) - r; y1 = Math.max(c.a[1], c.b[1]) + r; }
    const pad = .5, i0 = Math.max(1, ((x0 - pad) / CELL + GN / 2) | 0), i1 = Math.min(GN - 2, ((x1 + pad) / CELL + GN / 2) | 0), j0 = Math.max(1, ((y0 - pad) / CELL + GN / 2) | 0), j1 = Math.min(GN - 2, ((y1 + pad) / CELL + GN / 2) | 0), A = c.a, B = c.b, bx = A ? B[0] - A[0] : 0, by = A ? B[1] - A[1] : 0, bz = A ? B[2] - A[2] : 0, L2 = bx * bx + by * by || 1e-9;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * GN + i; if (m[k] <= .02) continue; const x = (i + .5) * CELL - HALF + dx[k], y = (j + .5) * CELL - HALF + dy[k]; let zt;
      if (c.ring) { const ex = x - c.c[0], ey = y - c.c[1], q = Math.hypot(ex, ey), g = q - c.ring, u = r * r - g * g; if (u <= 0) continue; zt = c.c[2] - Math.sqrt(u) + (c.tx || 0) * ex + (c.ty || 0) * ey; }
      else if (c.disc) { const ex = x - c.c[0], ey = y - c.c[1], q = Math.hypot(ex, ey) / c.disc; if (q >= 1) continue; zt = c.c[2] + (c.tx || 0) * ex + (c.ty || 0) * ey + .16 * q * q * q * q; }
      else { const f = cl(((x - A[0]) * bx + (y - A[1]) * by) / L2, 0, 1), ex = x - A[0] - bx * f, ey = y - A[1] - by * f, u = r * r - ex * ex - ey * ey; if (u <= 0) continue; zt = A[2] + bz * f - Math.sqrt(u); }
      const z = z0[k] + (this.mound ? this.mound[k] : 0) + dz[k]; if (z <= zt) continue; // skin above the underside of the tool: push it out, never through
      const nf = Math.max(0, az[k]), lx = ax[k], ly = ay[k], lf = Math.hypot(lx, ly), mu = c.mu * nf; dz[k] = Math.max(dz[k] + zt - z, -.82 * this.th[k]); vz[k] = Math.min(0, c.vz || 0); hit[k] = 1;
      let ux = c.vx, uy = c.vy; if (lf > mu && lf > 1) { const q = (1 - mu / lf) * SLIP; ux += lx * q; uy += ly * q; } dx[k] += (ux - vx[k]) * h; dy[k] += (uy - vy[k]) * h; vx[k] = ux; vy[k] = uy; // stick, or creep once friction is exceeded
      c.fn += nf * frac; c.fx -= lx * frac * Math.min(1, mu / (lf + 1)); c.fy -= ly * frac * Math.min(1, mu / (lf + 1)); if (last) { c.area++; near[k] = Math.max(near[k], Math.min(1, nf / 420)); }
    }
  }
  compress(x, y, r) { const { div } = this; let s = 0, n = 0; const i0 = Math.max(1, ((x - r) / CELL + GN / 2) | 0), i1 = Math.min(GN - 2, ((x + r) / CELL + GN / 2) | 0), j0 = Math.max(1, ((y - r) / CELL + GN / 2) | 0), j1 = Math.min(GN - 2, ((y + r) / CELL + GN / 2) | 0); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { s -= div[j * GN + i]; n++; } return n ? s / n / CELL : 0; }
}
