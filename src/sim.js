// Blemish simulation: tissue pressure, rupture, viscoelastic sebum strands, fluid beads, healing
import * as THREE from 'three';
import { MAXP, addWrap } from './skin.js';
import { SoftSkin, tissue, GN, CELL, HALF } from './softbody.js';
import { Contact } from './contact.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), ln = (a, b, t) => a + (b - a) * t, cl = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

export const TYPES = {
  blackhead: { name: 'Mụn đầu đen', R: [.13, .2], mound: .014, dome: 0, core: .5, pus: 0, plug: 1, red: .16, open: .36, thr: .34, vol: [.5, .9], rad: .034, tip: 1, len: 1.1 },
  whitehead: { name: 'Mụn đầu trắng', R: [.18, .27], mound: .042, dome: .046, core: .56, pus: .8, plug: 0, red: .3, open: .15, thr: .72, lanced: .3, vol: [.5, .9], rad: .028, tip: 0, len: 1.7 },
  pustule: { name: 'Mụn mủ', R: [.27, .40], mound: .085, dome: .075, core: .58, pus: 1, plug: 0, red: .95, open: .17, thr: .52, lanced: .24, vol: [.7, 1], rad: .042, tip: 0, len: .8, fluid: .8 },
  cyst: { name: 'Mụn bọc', R: [.44, .62], mound: .19, dome: .045, core: .24, pus: .4, plug: 0, red: 1.05, open: .13, thr: .93, lanced: .4, vol: [1, 1.5], rad: .07, tip: 0, len: 1.5, fluid: .55, blood: 1 },
  milia: { name: 'Mụn thịt / milia', R: [.10, .14], mound: .02, dome: .034, core: .8, pus: .95, plug: 0, red: .05, open: .4, thr: .88, lanced: .26, vol: [.25, .4], rad: .04, tip: 0, len: .55 },
};
const ZONES = [ // uv centre, radii, weights per type
  { c: [.50, .150], r: [.17, .040], w: { whitehead: 3, milia: 2, pustule: 2 }, n: 1.1 }, { c: [.24, .43], r: [.085, .075], w: { pustule: 3, whitehead: 2, cyst: 2, milia: 1, blackhead: 1 }, n: 1.5 }, { c: [.76, .43], r: [.085, .075], w: { pustule: 3, whitehead: 2, cyst: 2, milia: 1, blackhead: 1 }, n: 1.5 },
  { c: [.50, .405], r: [.045, .045], w: { blackhead: 7, whitehead: 1 }, n: 1.6 }, { c: [.415, .405], r: [.02, .025], w: { blackhead: 5 }, n: .5 }, { c: [.585, .405], r: [.02, .025], w: { blackhead: 5 }, n: .5 }, { c: [.50, .70], r: [.085, .025], w: { cyst: 3, pustule: 3, whitehead: 2, blackhead: 1 }, n: 1 },
  { c: [.22, .60], r: [.06, .06], w: { cyst: 2, pustule: 2, whitehead: 1 }, n: .7 }, { c: [.78, .60], r: [.06, .06], w: { cyst: 2, pustule: 2, whitehead: 1 }, n: .7 }, { c: [.36, .345], r: [.045, .02], w: { milia: 4, blackhead: 2 }, n: .4 }, { c: [.64, .345], r: [.045, .02], w: { milia: 4, blackhead: 2 }, n: .4 } ];
const pick = (o, r) => { let s = 0; for (const k in o) s += o[k]; r *= s; for (const k in o) if ((r -= o[k]) <= 0) return k; };

const SEG = 12, CAP = 120;
class Strand { // verlet chain rendered as a soft tube
  constructor(p, frame, rad, mat, tip) {
    this.p = p; this.f = frame; this.rad = rad; this.tip = tip; this.n = []; this.live = true; this.k = 1; this.seed = Math.random() * 99; const g = this.g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CAP * SEG * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(CAP * SEG * 3), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(CAP * SEG * 3), 3)); const I = []; for (let i = 0; i < CAP - 1; i++) for (let j = 0; j < SEG; j++) { const a = i * SEG + j, b = i * SEG + (j + 1) % SEG; I.push(a, b, a + SEG, b, b + SEG, a + SEG); } g.setIndex(I); g.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.castShadow = this.mesh.receiveShadow = true; this.seg = rad * .55; this.acc = 0; this.curl = Math.random() * 6.28;
  }
  feed(l) { this.acc += l; while (this.acc >= this.seg && this.n.length < CAP) { this.acc -= this.seg; const i = this.n.length, r = this.rad * (.82 + .3 * Math.sin(i * .7 + this.seed) * Math.sin(i * .31 + this.seed * 2) + .12 * Math.random()); this.n.push({ x: 0, y: 0, z: -this.seg, px: 0, py: 0, pz: -this.seg, r, t: i }); } }
  step(dt, ground, grav) {
    const n = this.n, N = n.length; if (!N) return; const sub = 4, h = Math.min(dt, .033) / sub; this.curl += dt * 1.7;
    for (let s = 0; s < sub; s++) {
      for (let i = 0; i < N; i++) { const a = n[i]; if (this.live && i === N - 1) { a.x = a.y = 0; a.z = a.px = a.py = 0; a.z = a.pz = this.f.top() - this.seg * .3 + this.acc; continue; } if (i === N - 1) { a.px = a.x; a.py = a.y; a.z = a.pz = Math.max(a.pz, this.f.top()); continue; } const damp = a.stuck ? .35 : .92, G = a.stuck ? .25 : 4.2; const vx = (a.x - a.px) * damp, vy = (a.y - a.py) * damp, vz = (a.z - a.pz) * damp; a.px = a.x; a.py = a.y; a.pz = a.z; a.x += vx + grav.x * h * h * G; a.y += vy + grav.y * h * h * G; a.z += vz + grav.z * h * h * G; }
      if (this.live && N > 3) { const a = n[N - 4]; a.x += Math.cos(this.curl + this.seed) * this.rad * .06; a.y += Math.sin(this.curl + this.seed) * this.rad * .06; }
      for (let it = 0; it < 5; it++) {
        for (let i = 0; i < N - 1; i++) { const a = n[i], b = n[i + 1]; let dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.hypot(dx, dy, dz) || 1e-6, k = (d - this.seg) / d * .5; const lb = this.live && i === N - 2; if (lb) { a.x += dx * k * 2; a.y += dy * k * 2; a.z += dz * k * 2; } else { a.x += dx * k; a.y += dy * k; a.z += dz * k; b.x -= dx * k; b.y -= dy * k; b.z -= dz * k; } }
        for (let i = 0; i < N - 2; i++) { const a = n[i], b = n[i + 2]; const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.hypot(dx, dy, dz) || 1e-6, m = this.seg * 1.86; if (d < m) { const k = (d - m) / d * .22; a.x += dx * k; a.y += dy * k; a.z += dz * k; if (!(this.live && i === N - 3)) { b.x -= dx * k; b.y -= dy * k; b.z -= dz * k; } } }
        for (let i = 0; i < N; i += 1) for (let j = i + 5; j < N; j += 2) { const a = n[i], b = n[j], dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, m = (a.r + b.r) * .8, q = dx * dx + dy * dy + dz * dz; if (q < m * m && q > 1e-9) { const d = Math.sqrt(q), k = (d - m) / d * .3; a.x += dx * k; a.y += dy * k; a.z += dz * k; b.x -= dx * k; b.y -= dy * k; b.z -= dz * k; } }
        for (let i = 0; i < N - (this.live ? 2 : 0); i++) { const a = n[i], z = ground(a.x, a.y) + a.r * .72; if (a.z < z) { a.z = z; a.stuck = true; a.x += (a.px - a.x) * .5; a.y += (a.py - a.y) * .5; } }
      }
    }
  }
  draw() {
    const n = this.n, N = n.length, P = this.g.attributes.position, Q = this.g.attributes.normal, C = this.g.attributes.color, f = this.f; if (N < 3) { this.g.setDrawRange(0, 0); return; } let u = V(1, 0, 0), t = V(), w = V(), o = V(), a = V(); const K = this.k;
    for (let i = 0; i < N; i++) { const p = n[i], A = n[Math.max(0, i - 1)], B = n[Math.min(N - 1, i + 1)]; t.set(B.x - A.x, B.y - A.y, B.z - A.z).normalize(); u.addScaledVector(t, -u.dot(t)); if (u.lengthSq() < 1e-6) u.set(t.y, t.z, t.x).cross(t); u.normalize(); w.crossVectors(t, u); let r = p.r * K * (i < 3 ? [.25, .72, .94][i] : 1); if (!this.live && i > N - 3) r *= i === N - 1 ? .3 : .75;
      const dk = this.tip ? cl(1 - p.t / 7) : 0, v = .92 + .12 * Math.sin(p.t * 1.9 + this.seed), cr = ln(v, .09, dk), cg = ln(v * (.93 + .05 * Math.sin(p.t * .5)), .055, dk), cb = ln(v * .84, .03, dk);
      for (let j = 0; j < SEG; j++) { const q = j / SEG * 6.2832, bump = 1 + .13 * Math.sin(q * 3 + i * 1.7 + this.seed) * Math.sin(i * .9), x = Math.cos(q), y = Math.sin(q), k = i * SEG + j; o.set(u.x * x + w.x * y, u.y * x + w.y * y, u.z * x + w.z * y); a.set(p.x + o.x * r * bump, p.y + o.y * r * bump, p.z + o.z * r * bump); f.toHead(a); P.setXYZ(k, a.x, a.y, a.z); f.dir(o); Q.setXYZ(k, o.x, o.y, o.z); C.setXYZ(k, cr, cg, cb); } }
    P.needsUpdate = Q.needsUpdate = C.needsUpdate = true; this.g.setDrawRange(0, (N - 1) * SEG * 6);
  }
}

export class Sim {
  constructor(head, uniforms, sound) {
    this.head = head; this.U = uniforms; this.snd = sound; this.list = []; this.strands = []; this.count = 0; this.density = 14; this.timer = 6; this.events = []; this.soft = new SoftSkin(); this.touch = new Contact(head, this.soft); this.press = { p: 0, pt: V(), n: V(0, 0, 1), axis: V(1, 0, 0), pimple: null }; uniforms.tSoft.value = this.soft.tex; this.force = 0; this.scrape = 0; this.pain = 0; this.flow = 0; this.on = {};
    this.sebum = addWrap(new THREE.MeshPhysicalMaterial({ vertexColors: true, color: 0xf2dfb0, roughness: .42, clearcoat: .55, clearcoatRoughness: .25, ior: 1.45 }), [.5, .4, .25], 'sebum');
    this.drops = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 10), new THREE.MeshPhysicalMaterial({ color: 0xe9cf8c, roughness: .15, clearcoat: 1 }), 60); this.drops.frustumCulled = false; this.drops.userData.keep = 1; this.drops.count = 0; this.dl = []; head.group.add(this.drops);
  }
  reset() { for (const s of this.strands) this.kill(s); this.strands = []; this.list = []; this.dl = []; this.pain = 0; this.press.pimple = null; this.press.p = 0; this.touch.down = false; this.touch.s = -.6; this.touch.stale = true; this.soft.ready = false; this.soft.energy = this.soft.warm = 0; this.scrape = 0; for (let i = 0; i < this.density; i++) this.spawn(1); }
  kill(s) { this.head.group.remove(s.mesh); s.g.dispose(); }
  spawn(grow = 0, force) {
    if (this.list.length >= MAXP) return; const H = this.head, S = H.client.scale;
    for (let tr = 0; tr < 40; tr++) {
      let u, v, type; if (force) { [type, u, v] = force; } else { const z = ZONES[+pick(Object.fromEntries(ZONES.map((z, i) => [i, z.n])), Math.random())], a = Math.random() * 6.283, r = Math.sqrt(Math.random()); u = z.c[0] + Math.cos(a) * r * z.r[0]; v = z.c[1] + Math.sin(a) * r * z.r[1]; type = pick(z.w, Math.random()); }
      const s = H.surface(u, v); if (!s || s.p.y > 8.7 * S) continue; const T = TYPES[type], R = ln(...T.R, Math.random()); if (!force && this.list.some(q => q.c.distanceTo(s.p) < (q.R + R) * 1.9 + .35)) continue;
      const vol = ln(...T.vol, Math.random()), n = s.n, t = V(0, 1, 0).cross(n).normalize(), b = V().crossVectors(n, t), p = { type, T, R, c: s.p, n, h: s.h, u, v, vol, V: vol, grow, open: 0, soft: 0, red: T.red * ln(.8, 1.1, Math.random()), pool: 0, blood: 0, seed: Math.random() * 40, hard: ln(.88, 1.16, Math.random()), wall: ln(.9, 1.12, Math.random()), nodule: { cyst: 1.6, milia: 2.2, whitehead: 1.1, pustule: .7, blackhead: .5 }[type], P: 0, b: 0, bv: 0, g: grow * grow * (3 - 2 * grow), stage: 'nguyên vẹn', age: 0, hole: 0, lanced: false, gel: 0, off: V(), rough: Math.random() };
      p.off = H.offset(s.h); // local tangent frame + quadratic fit of the face under the strand
      const cur = (d) => { let k = 0, c = 0; for (const e of [-1, 1]) { const q = H.surface(u + d[0] * e, v + d[1] * e); if (!q) continue; const w = q.p.sub(p.c), z = w.dot(n), l2 = Math.max(1e-4, w.lengthSq() - z * z); k += z / l2; c++; } return c ? cl(k / c, -.6, .3) : 0; }; const kx = cur([.02, 0]), ky = cur([0, .02]);
      p.frame = { t, b, n, toHead: a => { const x = a.x, y = a.y, z = a.z; a.copy(p.c).add(p.off).addScaledVector(t, x).addScaledVector(b, y).addScaledVector(n, z); }, dir: a => { const x = a.x, y = a.y, z = a.z; a.set(0, 0, 0).addScaledVector(t, x).addScaledVector(b, y).addScaledVector(n, z); }, top: () => this.mound(p) - .01 };
      p.ground = (x, y) => { const q = x * x + y * y; return kx * x * x + ky * y * y + this.mound(p) * Math.exp(-q / (p.R * p.R) * 1.7) + (p.pool > .01 && q < p.pool * p.pool ? p.pool * .13 * Math.sqrt(1 - q / p.pool / p.pool) : 0); }; this.list.push(p); return p;
    }
  }
  fill(p) { return p.V / p.vol; }
  mound(p) { return p.T.mound * p.g * ln(.22, 1, this.fill(p)) * Math.max(.4, 1 + p.b * .6); }
  dome(p) { const f = this.fill(p); return p.T.dome * p.g * f * f * Math.max(.3, 1 + p.b * .75) * (p.popped ? .75 : 1); }
  nearest(pt, extra = .28) { let b = null, bd = 1e9; for (const p of this.list) { if (p.stage === 'done') continue; const d = p.c.distanceTo(pt) - p.R; if (d < extra && d < bd) { bd = d; b = p; } } return b; }
  lance(p) { p.lanced = true; p.hole = Math.max(p.hole, .45); this.snd.prick(); this.pain = cl(this.pain + .30); this.kick(p, -14); this.on.lance?.(p); if (p.T.blood || Math.random() < .3) { p.pool = Math.max(p.pool, .05); p.blood = .8; } }
  // impulse into the tissue around a blemish: ruptures and needle pricks ring through the skin
  kick(p, v) { const S = this.soft; if (!p.pl) return; for (let k = 0; k < GN * GN; k++) { const x = (k % GN + .5) * CELL - HALF - p.pl.x, y = ((k / GN | 0) + .5) * CELL - HALF - p.pl.y, d = (x * x + y * y) / (p.R * p.R * 1.4); if (d < 4) S.vz[k] += v * Math.exp(-d); } S.energy = 1; }
  pop(p) {
    p.popped = true; p.P *= .45; p.bv = -26; this.kick(p, 9); p.hole = 1; const s = (p.T.fluid || 0) * this.fill(p); this.snd.pop(p.R * 1.5); this.pain = cl(this.pain + .25); this.on.pop?.(p); const k = Math.round(s * 16);
    for (let i = 0; i < k; i++) { const a = Math.random() * 6.28, sp = 2 + Math.random() * 9; const d = p.n.clone().multiplyScalar(5 + Math.random() * 13).addScaledVector(p.frame.t, Math.cos(a) * sp).addScaledVector(p.frame.b, Math.sin(a) * sp); this.dl.push({ p: p.c.clone().add(p.off).addScaledVector(p.n, .06), v: d, r: .006 + Math.random() * .018, l: 1 }); }
  }
  wipe(pt, rad, dt) { let n = 0; for (const s of [...this.strands]) { if (s.live && this.touch.down && s.p.P > .3) continue; const m = s.n[s.n.length >> 1]; if (!m) continue; const a = V(m.x, m.y, m.z); s.f.toHead(a); if (a.distanceTo(pt) < rad + .35 || s.p.c.distanceTo(pt) < rad) { s.live = false; s.k -= dt * 3.2; for (const q of s.n) { q.x *= 1 - dt * 2; q.y *= 1 - dt * 2; } n = 1; if (s.k <= .08) { this.kill(s); this.strands.splice(this.strands.indexOf(s), 1); } } }
    for (const p of this.list) if (p.c.distanceTo(pt) < rad + .2) { if (p.pool > 0) { p.pool = Math.max(0, p.pool - dt * .5); n = 1; } if (p.V <= 0) p.clean = Math.min(1, (p.clean || 0) + dt * 1.2); p.red = Math.max(p.T.red * .25, p.red - dt * .03); } return n; }
  steam(pt, dt) { for (const p of this.list) if (p.c.distanceTo(pt) < 4.5) p.soft = cl(p.soft + dt * .38); this.U.uWet.value = Math.min(.55, this.U.uWet.value + dt * .22); }
  soothe(pt) { for (const p of this.list) if (p.c.distanceTo(pt) < 1.6) p.gel = 1; this.pain *= .4; this.U.uWet.value = Math.min(.5, this.U.uWet.value + .1); }

  // internal pressure from what the tissue is really doing around each nodule
  squeeze(p, T) { if (!p.pl) return 0; const S = this.soft, C = Math.max(0, S.compress(p.pl.x, p.pl.y, p.R * .8 + .12)), g = T.rig; let near = 0; if (g && (g.ring || g.blade)) { const d = Math.hypot(T.lx - p.pl.x, T.ly - p.pl.y); near = g.ring ? Math.exp(-((d / (p.R * .9 + .12)) ** 2)) * T.load * 1.08 : 0; } else if (g && g.heads === 2 && p.T.plug) near = .52 * T.F * Math.exp(-((Math.hypot(T.lx - p.pl.x, T.ly - p.pl.y) / (p.R + .12)) ** 2)); // open plugs need little: straight pressure works even in the nose crease
    return p.hard * Math.pow(ln(.12, 1, this.fill(p)), .55) * (1.28 * (1 - Math.exp(-C / .15)) + near) * ln(.4, 1, p.g); }
  update(dt, gravW, axis, up) {
    const P = this.press, U = this.U, T = this.touch, S = this.soft; for (const p of this.list) p.hgt = this.mound(p) + this.dome(p) * .8; if (S.ready) S.stiffen(this.list); T.update(dt, axis, up, U.uWet.value); this.force = Math.min(1.3, T.load); P.p = this.force; if (S.ready) { const l = S.local(T.c, this._l ||= V()); T.lx = l.x; T.ly = l.y; }
    this.flow = Math.max(0, this.flow - dt * 5); let hurt = 0; const sens = 1.25 - .45 * tissue(T.c, this.head.client.scale);
    for (const p of this.list) {
      const q = T.active || S.energy > 1e-3 ? this.squeeze(p, T) : 0; p.P += (q - p.P) * Math.min(1, dt * (q > p.P ? 11 : 16)); let thr = ((p.lanced && p.T.lanced) || p.T.thr) * p.wall; thr *= 1 - .42 * p.soft; p.need = thr;
      const bt = p.popped ? p.P * .35 : p.P * .95 - Math.max(0, T.load - p.P) * .15; for (let i = 0, h = dt / 4; i < 4; i++) { p.bv += ((bt - p.b) * 1500 - p.bv * 16) * h; p.b = cl(p.b + p.bv * h, -.8, 1.5); } // capsule wall rings when it lets go
      if (p.V > 0 && !p.popped && p.P > thr && p.grow > .5) this.pop(p); if (!p.popped && p.P > .45) { hurt = Math.max(hurt, (p.P - .3) * .95 * (p.T.blood ? 1.2 : 1)); p.red = Math.min(1.25, p.red + dt * .06 * p.P); p.wall = Math.max(.55, p.wall - dt * .045 * p.P); } // a held squeeze slowly tires the capsule wall
      if (p.popped && p.V > 0) { const e = cl((p.P / Math.pow(ln(.12, 1, this.fill(p)), .55) - thr * .32) / .5, 0, 1.2), fl = e * (.9 + .5 * Math.sin(performance.now() * .009) * Math.sin(performance.now() * .0037)); if (fl > .02) this.drain(p, fl, dt); }
      if (p.popped && p.V <= 0 && T.load > .5 && p.pl && Math.hypot(T.lx - p.pl.x, T.ly - p.pl.y) < p.R + .3 && T.down && !T.rig.slide) { p.red = Math.min(1.2, p.red + dt * .1); p.pool = Math.min(.12 + p.R * .3, p.pool + dt * .02); p.blood = Math.min(1, p.blood + dt * .6); hurt = Math.max(hurt, .4 + .5 * T.load); }
      p.stage = p.V <= 0 ? (p.pool > .05 ? 'xẹp, cần lau' : 'đang lành') : p.popped ? (p.P > .3 ? 'đang ra nhân' : 'đã vỡ') : p.P > thr * .8 ? 'sắp vỡ' : p.P > .15 ? 'đang căng' : p.lanced ? 'đã chích' : 'nguyên vẹn';
    }
    if (T.down && T.rig?.blade) this.scrub(dt); const base = T.active ? sens * Math.max(0, T.load - .42) * (T.rig?.slide ? .18 : .85) : 0, want = cl(Math.max(hurt * sens, base)); this.pain += (want - this.pain) * Math.min(1, dt * (want > this.pain ? 4.5 : 1.1));
    for (const s of [...this.strands]) { if (s.live && s.p.P < .08 && s.n.length > 3) { s.calm = (s.calm || 0) + dt; if (s.calm > .5) s.live = false; } else s.calm = 0; if (s.k <= .08) continue; const g = V(gravW.dot(s.f.t), gravW.dot(s.f.b), gravW.dot(s.f.n)); s.idle = (s.live || s.moving) ? 0 : (s.idle || 0) + dt; const o = s.p.off, mv = !s.lo || s.lo.distanceToSquared(o) > 1e-6; if (s.idle < 4 || s.k < 1 || mv) { if (s.idle < 4) s.step(dt, s.p.ground, g); (s.lo ||= V()).copy(o); s.draw(); } }
    for (const p of [...this.list]) {
      p.age += dt; p.grow = Math.min(1, p.grow + dt / 9); p.g = p.grow * p.grow * (3 - 2 * p.grow); p.off = this.head.offset(p.h, p.off); if (S.ready) p.off.add(S.dispAt(p.c, p.n, this._d ||= V())); if (!p.lanced) p.soft = Math.max(0, p.soft - dt * .012);
      if (p.popped && p.P < .25) { p.red = Math.max(0, p.red - dt * (p.V <= 0 ? .010 + (p.gel ? .055 : 0) + (p.clean || 0) * .008 : .002)); if (p.V <= 0) { p.hole = Math.max(p.red > .1 ? .55 : 0, p.hole - dt * .03); if (p.pool > .05) p.pool -= dt * .001; if (p.red < .05 && p.pool < .04) { p.fade = (p.fade ?? 1) - dt * .25; if (p.fade <= 0) { const i = this.list.indexOf(p); this.list.splice(i, 1); for (const s of this.strands.filter(s => s.p === p)) { this.kill(s); this.strands.splice(this.strands.indexOf(s), 1); } } } } }
    }
    this.timer -= dt; const act = this.list.filter(p => p.V > 0).length; if (this.timer <= 0) { this.timer = act < this.density * .6 ? 5 : 14 + Math.random() * 8; if (act < this.density) this.spawn(0); }
    U.uWet.value = Math.max(0, U.uWet.value - dt * .008); this.sync(); this.updateDrops(dt, gravW);
  }
  drain(tgt, fl, dt) {
    this.flow = Math.max(this.flow, fl); const f = tgt.T.fluid || 0, dv = Math.min(tgt.V, dt * fl * .34 / (tgt.vol > 1 ? 1.25 : 1)); tgt.V -= dv; let s = this.strands.find(x => x.p === tgt && x.live);
    if (!s) { s = new Strand(tgt, tgt.frame, tgt.T.rad * ln(.85, 1.15, tgt.rough) * (tgt.R / ln(...tgt.T.R, .5)), this.sebum, tgt.T.tip && this.fill(tgt) > .8); this.head.group.add(s.mesh); this.strands.push(s); while (this.strands.length > 9) this.kill(this.strands.shift()); }
    s.feed(dv * tgt.T.len * 1.9 * (1 - f * .35)); if (f) tgt.pool = Math.min(tgt.R * .78, tgt.pool + dv * f * .32); if (tgt.T.blood && this.fill(tgt) < .4) tgt.blood = Math.min(.9, tgt.blood + dt * .5);
    if (tgt.V <= 0) { tgt.V = 0; this.count++; s.live = false; this.on.done?.(tgt); if (!f || tgt.T.blood) { tgt.pool = Math.max(tgt.pool, .035); tgt.blood = Math.max(tgt.blood, .85); } }
  }
  // spatula edge: shears plugs out of open pores and collects sebum on the blade
  scrub(dt) {
    const T = this.touch, v = T.sliding; if (v < .6 || T.load < .04) return; const w = T.rig.blade + .1, tr = T.travel; this.scrape = Math.min(1, this.scrape + dt * v * .010); this.wipe(T.c, .42, dt * .8);
    for (const p of this.list) { const o = p.c.clone().sub(T.c), al = o.dot(tr); o.addScaledVector(tr, -al); if (Math.abs(al) > p.R + .16 || o.length() > w) continue; const open = p.type === 'blackhead' ? 1 : p.popped ? .9 : p.soft > .55 && p.type !== 'cyst' ? .5 : 0; if (!open || p.V <= 0) { if (p.V > 0) p.red = Math.min(1.2, p.red + dt * .12); continue; } p.popped = true; p.hole = Math.max(p.hole, .7); const dv = Math.min(p.V, dt * v * .16 * open * cl(T.load * 2.4) * (1 + p.soft)); p.V -= dv; this.scrape = Math.min(1, this.scrape + dv * .5); this.flow = Math.max(this.flow, .35); if (p.V <= 0) { p.V = 0; this.count++; this.on.done?.(p); } }
  }
  sync() {
    const U = this.U, S = this.soft; U.uPN.value = this.list.length; U.uSoftOn.value = S.ready ? 1 : 0; U.uSC.value.copy(S.c); U.uST.value.copy(S.t); U.uSB.value.copy(S.b); U.uSN.value.copy(S.n);
    this.list.forEach((p, i) => { const T = p.T, f = this.fill(p), k = p.fade ?? 1, g = p.g * k; U.uPA.value[i].set(p.c.x, p.c.y, p.c.z, p.R); U.uPB.value[i].set(this.mound(p) * k, this.dome(p), Math.max(T.plug * .022 * p.g * ln(.5, 1, f), p.hole * (.018 + p.R * .05)) * k, T.core * (1 + cl(p.b, -.3, 1) * .10)); U.uPC.value[i].set(Math.min(1.2, p.red * g * (1 + p.P * .3)), T.pus * p.g * f * (p.popped ? .85 : 1), T.plug * (f > .8 ? 1 : f > 0 ? .25 : 0) * p.g, ln(T.open, T.open * (T.plug ? 1.05 : .85), p.hole) * (p.grow < .3 ? .3 : 1)); U.uPD.value[i].set(p.pool, p.pool * .17, Math.min(1, p.blood), p.seed); });
  }
  updateDrops(dt, g) { const o = new THREE.Object3D(); this.dl = this.dl.filter(d => (d.l -= dt * 1.7) > 0).slice(-60); this.dl.forEach((d, i) => { d.v.addScaledVector(g, dt * 60); d.p.addScaledVector(d.v, dt); o.position.copy(d.p); o.scale.setScalar(d.r * Math.min(1, d.l * 3)); o.updateMatrix(); this.drops.setMatrixAt(i, o.matrix); }); this.drops.count = this.dl.length; this.drops.instanceMatrix.needsUpdate = true; }
}
