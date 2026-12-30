// Instrument driver: turns mouse / pen / touch input into force, lets the soft tissue push back,
// and returns collision-true poses. Depth and squeeze settle where hand force equals tissue reaction.
import * as THREE from 'three';
import { HALF, GN, CELL } from './softbody.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), cl = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

export const RIGS = {
  swab: { heads: 2, r: .19, seg: .9, out: .60, rise: .55, mu: 1.5, k: 13500, gap0: R => R * 1.15 + .40, gapMin: R => .20 + R * .30, shear: .95, tau: .75 },
  finger: { heads: 2, r: .70, seg: 1.5, out: .44, rise: .92, low: .92, mu: 1.8, k: 46000, gap0: R => R * .9 + 1.34, gapMin: R => .80 + R * .40, shear: .62, tau: .85 },
  loop: { heads: 1, ring: 1, r: .05, mu: .7, k: 9500, tau: .7 },
  spatula: { heads: 1, blade: .62, r: .055, mu: .32, k: 9000, tau: .35, slide: 1, max: .8 },
  pad: { heads: 1, disc: .92, r: .14, mu: .55, k: 150000, tau: .3, slide: 1, max: .55 },
  lance: { heads: 1, r: .06, seg: .5, out: 0, rise: 1, mu: .4, k: 900, tau: .05, max: .6 },
};
export class Contact {
  constructor(head, soft) { this.head = head; this.soft = soft; this.c = V(); this.n = V(0, 0, 1); this.axis = V(1, 0, 0); this.up = V(0, 1, 0); this.goal = V(); this.goalN = V(0, 0, 1); this.F = 0; this.s = -.6; this.gap = .6; this.hold = 0; this.down = false; this.R = .22; this.tool = 'swab'; this.push = 0; this.pen = 0; this.speed = 0; this.load = 0; this.poses = [{ p: V(), d: V(0, 0, 1) }, { p: V(), d: V(0, 0, 1) }]; this.active = false; this.ringR = .27; this.travel = V(1, 0, 0); this.cols = []; }
  get rig() { return RIGS[this.tool]; }
  hover(hit, R) { if (this.down || this.s > -.5) return; this.c.copy(hit.p); this.n.copy(hit.n); this.goal.copy(hit.p); this.goalN.copy(hit.n); this.R = R; }
  begin(tool, hit, pimple, pen) {
    this.tool = tool; const g = this.rig; if (!g) return; this.down = true; this.hold = 0; this.push = 0; this.pen = pen || 0; this.pimple = pimple; this.R = pimple ? pimple.R : .22; this.F = 0; this.s = Math.min(this.s, -.12); this.ringR = pimple ? pimple.R * .95 + .13 : .27; this.aim(hit); this.c.copy(this.goal); this.n.copy(this.goalN); this.gap = g.gap0 ? g.gap0(this.R) : 0;
    const l = this.soft.ready ? this.soft.local(this.c) : null; if (!l || Math.hypot(l.x, l.y) > HALF * .3 || Math.abs(l.z) > .6 || this.n.dot(this.soft.n) < .93 || this.stale) { this.soft.place(this.head, this.c, this.n, this.head.client.scale); this.stale = false; }
  }
  // where you press matters: a blemish only half-attracts the tool, so an off-centre squeeze stays off-centre
  aim(hit) { const p = this.pimple; if (p && !this.rig.slide) { const o = hit.p.clone().sub(p.c), m = p.R * .9; o.addScaledVector(p.n, -o.dot(p.n)); const l = o.length(); if (l > m) o.multiplyScalar(m / l); this.goal.copy(p.c).addScaledVector(o, .55); this.goalN.copy(p.n); } else { this.goal.copy(hit.p); this.goalN.copy(hit.n); } }
  move(hit) { if (this.down && this.rig) this.aim(hit); }
  end() { this.down = false; }
  update(dt, axis, up, wet) {
    const g = this.rig, S = this.soft; this.load = 0; this.speed = 0; this.active = false; if (!g || dt <= 0) { this.idle(dt); return; }
    this.axis.copy(axis).addScaledVector(this.n, -axis.dot(this.n)).normalize(); this.up.copy(up); const live = this.down || this.s > -.5; if (!live) { this.idle(dt); return; }
    // input force: rises with hold time, drag and pen pressure; releases fast
    this.hold = this.down ? this.hold + dt : 0; const want = this.down ? Math.min(g.max || 1.25, (1 - Math.exp(-this.hold / g.tau)) * (this.pen > 0 && this.pen !== .5 ? .5 + this.pen : 1) + this.push) : 0; this.F += (want - this.F) * Math.min(1, dt * (this.down ? 14 : 20));
    const old = this.c.clone(); if (this.down) { const k = 1 - Math.exp(-dt * (g.slide ? 16 : 9)); this.c.lerp(this.goal, k); this.n.lerp(this.goalN, k).normalize(); }
    let l = S.local(this.c, V()); if (Math.max(Math.abs(l.x), Math.abs(l.y)) > HALF * .5 || this.n.dot(S.n) < .72) { S.place(this.head, this.c, this.n, this.head.client.scale); l = S.local(this.c, V()); }
    const lo = S.local(old, V()), T = n => V(n.dot(S.t), n.dot(S.b), n.dot(S.n)), ax = T(this.axis); ax.z = 0; ax.normalize(); let cvx = cl((l.x - lo.x) / dt, -30, 30), cvy = cl((l.y - lo.y) / dt, -30, 30); this.speed = Math.hypot(cvx, cvy); if (this.speed > .5) this.travel.lerp(this.c.clone().sub(old).normalize(), Math.min(1, dt * 10));
    const wasGap = this.gap; if (g.heads === 2) { const lat = this.latR || 0, mn = g.gapMin(this.R), mx = g.gap0(this.R); if (this.down && this.s > .02) this.gap = Math.max(mn, this.gap - cl((this.F * g.k * g.shear - lat) / (g.k * g.shear), -.4, 1) * dt * 1.15); else if (!this.down) this.gap += (mx - this.gap) * Math.min(1, dt * 7); }
    const gv = (this.gap - wasGap) / dt, cols = this.cols; cols.length = 0; const mu = g.mu * (1 - .45 * cl(wet)); const err = (this.F * g.k * (g.ring ? this.ringR / .27 : 1) - (this.normR || 0)) / g.k, ds = !this.down ? -7 : (this.normR || 0) < g.k * .02 && this.s < .02 ? (this.s < 0 ? (g.disc && this.hold > .3 ? 2 : 9) : 2.5) : g.disc ? cl(err * 1.6, -1.6, 1.2) : cl(err * 5, -4, 3.2); this.vs = (this.vs || 0) + (ds - (this.vs || 0)) * Math.min(1, dt * 26); this.s = cl(this.s + this.vs * dt, -.6, 1.1);
    const seat = (x, y, r) => { let m = -9; const A = S.z0, M = S.mound, f = (px, py, drop) => { const i = cl(((px / HALF * .5 + .5) * GN) | 0, 0, GN - 1), j = cl(((py / HALF * .5 + .5) * GN) | 0, 0, GN - 1), k = j * GN + i; m = Math.max(m, A[k] + (M ? M[k] : 0) - drop); }; f(x, y, 0); for (const q of [.5, .9]) for (let a = 0; a < 8; a++) f(x + Math.cos(a * .785) * r * q, y + Math.sin(a * .785) * r * q, r * (1 - Math.sqrt(1 - q * q))); return m; };
    const dn = T(this.up).multiplyScalar(-1); dn.z = 0; if (dn.lengthSq() > .01) dn.normalize();
    for (let i = 0; i < g.heads; i++) { const s = i ? -1 : 1; let x = l.x, y = l.y, vx = cvx, vy = cvy; if (g.heads === 2) { x += ax.x * this.gap * s; y += ax.y * this.gap * s; vx += ax.x * gv * s; vy += ax.y * gv * s; }
      let c; const pose = this.poses[i]; if (g.ring) { let z = -9; for (let a = 0; a < 10; a++) z = Math.max(z, S.sample(S.z0, x + Math.cos(a * .628) * this.ringR, y + Math.sin(a * .628) * this.ringR)); const gx = (S.sample(S.z0, x + this.ringR, y) - S.sample(S.z0, x - this.ringR, y)) / (2 * this.ringR), gy = (S.sample(S.z0, x, y + this.ringR) - S.sample(S.z0, x, y - this.ringR)) / (2 * this.ringR); const zc = S.sample(S.z0, x, y) + g.r - this.s; c = { ring: this.ringR, c: [x, y, Math.max(zc, z + g.r - this.s - .10)], tx: cl(gx, -.8, .8), ty: cl(gy, -.8, .8) }; pose.p.set(...c.c); pose.d.set(-c.tx, -c.ty, 1).normalize(); }
      else if (g.disc) { const z = seat(x, y, g.disc * .9) - .02 - this.s; c = { disc: g.disc, c: [x, y, z] }; pose.p.set(x, y, z); pose.d.set(0, 0, 1); const e = .7; pose.d.set(-(S.sample(S.z0, x + e, y) - S.sample(S.z0, x - e, y)) / (2 * e), -(S.sample(S.z0, x, y + e) - S.sample(S.z0, x, y - e)) / (2 * e), 1).normalize(); c.tx = -pose.d.x / pose.d.z; c.ty = -pose.d.y / pose.d.z; }
      else if (g.blade) { const tr = T(this.travel); tr.z = 0; if (tr.lengthSq() < .01) tr.set(0, -1, 0); tr.normalize(); const px = -tr.y, py = tr.x, w = g.blade, za = seat(x + px * w * .6, y + py * w * .6, .1), zb = seat(x - px * w * .6, y - py * w * .6, .1), zc = seat(x, y, .1), z = Math.max(zc, (za + zb) / 2) + g.r - this.s, sl = cl((za - zb) / (1.2 * w), -.7, .7); c = { a: [x + px * w, y + py * w, z + sl * w], b: [x - px * w, y - py * w, z - sl * w] }; pose.p.set(x, y, z); pose.d.set(px, py, sl).normalize(); pose.tr = tr; }
      else { const dir = V(ax.x * s * g.out + dn.x * (g.low || .42) * (g.out ? 1 : 0), ax.y * s * g.out + dn.y * (g.low || .42) * (g.out ? 1 : 0), g.rise).normalize(), z = seat(x, y, g.r) + g.r - this.s; c = { a: [x, y, z], b: [x + dir.x * g.seg, y + dir.y * g.seg, z + dir.z * g.seg] }; pose.p.set(x, y, z); pose.d.copy(dir); }
      cols.push(Object.assign(c, { r: g.r, vx, vy, vz: this.s > 0 ? -this.vs : 0, mu })); }
    this.active = true; S.step(dt, this.s > -.02 ? cols : []); let fn = 0, la = 0, ar = 0; cols.forEach((c, i) => { fn += c.fn || 0; ar += c.area || 0; if (g.heads === 2) la += (c.fx * ax.x + c.fy * ax.y) * (i ? 1 : -1); }); const k = Math.min(1, dt * 30); this.normR = (this.normR || 0) + (fn / g.heads - (this.normR || 0)) * k; this.latR = (this.latR || 0) + (Math.max(0, -la) / g.heads - (this.latR || 0)) * k; this.area = ar * CELL * CELL; this.load = this.s > -.02 ? this.normR / (g.k * (g.ring ? this.ringR / .27 : 1)) : 0; this.sliding = this.load > .02 ? this.speed : 0;
    for (const p of this.poses) { S.world(p.p, p.p); S.dir(p.d, p.d).normalize(); } if (this.poses[0].tr) this.poses[0].trav = S.dir(this.poses[0].tr, V());
  }
  idle(dt) { this.F = 0; this.normR = this.latR = 0; this.area = 0; this.sliding = 0; const S = this.soft; if (S.ready && (S.energy > 2e-4 || S.warm > .015)) S.step(dt, []); }
}
