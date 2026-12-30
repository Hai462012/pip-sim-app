// Client head: morphable scan mesh -> per-client identity -> Catmull-Clark -> skin, eyes, hair, cap, cape
import * as THREE from 'three';
import { makeSkinMaterial, makeSkinDepth, addWrap, FACE_GLSL } from './skin.js';

let EXPR = []; // blendshape names, read from head.glb
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// ---------- Catmull-Clark on shared positions, bilinear on corner UVs
class Subdiv {
  constructor(quads, cuv, nV) { this.levels = []; this.quads = quads; this.cuv = cuv; this.nV = nV; }
  refine() {
    const Q = this.quads, nF = Q.length / 4, nV = this.nV, U = this.cuv, map = new Map(), e0 = [], e1 = [], f0 = [], f1 = [], fe = new Int32Array(nF * 4).fill(-1), n = new Uint8Array(nF);
    for (let f = 0; f < nF; f++) {
      const c = Q[f * 4 + 3] < 0 ? 3 : 4; n[f] = c;
      for (let i = 0; i < c; i++) {
        const a = Q[f * 4 + i], b = Q[f * 4 + (i + 1) % c], k = a < b ? a * nV + b : b * nV + a; let e = map.get(k);
        if (e === undefined) { e = e0.length; map.set(k, e); e0.push(a); e1.push(b); f0.push(f); f1.push(-1); } else if (f1[e] < 0) f1[e] = f;
        fe[f * 4 + i] = e;
      }
    }
    const nE = e0.length, val = new Uint8Array(nV), bnd = new Uint8Array(nV);
    for (let e = 0; e < nE; e++) { val[e0[e]]++; val[e1[e]]++; if (f1[e] < 0) bnd[e0[e]] = bnd[e1[e]] = 1; }
    let tot = 0; for (let f = 0; f < nF; f++) tot += n[f];
    const nq = new Int32Array(tot * 4), nu = new Float32Array(tot * 8); let o = 0;
    for (let f = 0; f < nF; f++) {
      const c = n[f]; let cu = 0, cv = 0; for (let i = 0; i < c; i++) { cu += U[f * 8 + i * 2] / c; cv += U[f * 8 + i * 2 + 1] / c; }
      for (let i = 0; i < c; i++, o++) {
        const p = (i + c - 1) % c, x = (i + 1) % c, g = k => U[f * 8 + k];
        nq.set([Q[f * 4 + i], nV + fe[f * 4 + i], nV + nE + f, nV + fe[f * 4 + p]], o * 4);
        nu.set([g(i * 2), g(i * 2 + 1), (g(i * 2) + g(x * 2)) / 2, (g(i * 2 + 1) + g(x * 2 + 1)) / 2, cu, cv, (g(i * 2) + g(p * 2)) / 2, (g(i * 2 + 1) + g(p * 2 + 1)) / 2], o * 8);
      }
    }
    this.levels.push({ Q, n, nF, nV, nE, e0: Int32Array.from(e0), e1: Int32Array.from(e1), f0: Int32Array.from(f0), f1: Int32Array.from(f1), val, bnd });
    this.quads = nq; this.cuv = nu; this.nV = nV + nE + nF;
  }
  apply(P) {
    for (const L of this.levels) {
      const { Q, n, nF, nV, nE, e0, e1, f0, f1, val, bnd } = L, O = new Float32Array((nV + nE + nF) * 3), fo = nV + nE, S = new Float32Array(nV * 3), F = new Float32Array(nV * 3);
      for (let f = 0; f < nF; f++) { const c = n[f]; for (let k = 0; k < 3; k++) { let s = 0; for (let i = 0; i < c; i++) s += P[Q[f * 4 + i] * 3 + k]; s /= c; O[(fo + f) * 3 + k] = s; for (let i = 0; i < c; i++) F[Q[f * 4 + i] * 3 + k] += s; } }
      for (let e = 0; e < nE; e++) { const a = e0[e], b = e1[e], B = f1[e] < 0; for (let k = 0; k < 3; k++) {
        const m = (P[a * 3 + k] + P[b * 3 + k]) / 2; O[(nV + e) * 3 + k] = B ? m : m / 2 + (O[(fo + f0[e]) * 3 + k] + O[(fo + f1[e]) * 3 + k]) / 4;
        if (B) { S[a * 3 + k] += P[b * 3 + k]; S[b * 3 + k] += P[a * 3 + k]; } else { if (!bnd[a]) S[a * 3 + k] += m; if (!bnd[b]) S[b * 3 + k] += m; } } }
      for (let v = 0; v < nV; v++) { const N = val[v]; for (let k = 0; k < 3; k++) { const p = P[v * 3 + k]; O[v * 3 + k] = !N ? p : bnd[v] ? p * .75 + S[v * 3 + k] * .125 : (F[v * 3 + k] / N + 2 * S[v * 3 + k] / N + (N - 3) * p) / N; } }
      P = O;
    }
    return P;
  }
}
function normalsQ(P, Q) {
  const N = new Float32Array(P.length);
  for (let i = 0; i < Q.length; i += 4) {
    const a = Q[i] * 3, b = Q[i + 1] * 3, c = Q[i + 2] * 3, d = (Q[i + 3] < 0 ? Q[i + 2] : Q[i + 3]) * 3;
    const ux = P[c] - P[a], uy = P[c + 1] - P[a + 1], uz = P[c + 2] - P[a + 2], vx = P[d] - P[b], vy = P[d + 1] - P[b + 1], vz = P[d + 2] - P[b + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const v of d === c ? [a, b, c] : [a, b, c, d]) { N[v] += x; N[v + 1] += y; N[v + 2] += z; }
  }
  for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  return N;
}

export class Head {
  constructor(gltf, lash, tex, uniforms) {
    this.tex = tex; this.U = uniforms; this.lash = lash; this.src = {}; this.group = new THREE.Group(); this.morphed = [];
    gltf.scene.traverse(o => { if (o.isMesh) this.src[o.name] = this.unpack(o); }); EXPR = this.EXPR = Object.keys(this.src.skin.morph).filter(k => !/^id\d/.test(k)); this.EI = Object.fromEntries(EXPR.map((n, i) => [n, i])); this.pupil = { value: .32 };
    const s = this.src.skin; // rebuild quads from consecutive triangle pairs
    const I = s.index, nq = I.length / 6, Q = new Int32Array(nq * 4), CU = new Float32Array(nq * 8);
    for (let i = 0; i < nq; i++) { const q = [I[i * 6], I[i * 6 + 1], I[i * 6 + 2], I[i * 6 + 5]], t = q[2] === q[3]; for (let k = 0; k < 4; k++) { Q[i * 4 + k] = k === 3 && t ? -1 : s.pid[q[k]]; CU[i * 8 + k * 2] = s.uv[q[k] * 2]; CU[i * 8 + k * 2 + 1] = s.uv[q[k] * 2 + 1]; } }
    this.nPos = Math.max(...s.pid) + 1; this.baseQ = Q; this.baseUV = CU; this.topo = {};
    this.matFace = makeSkinMaterial(uniforms, tex, true); this.matHead = makeSkinMaterial(uniforms, tex, false);
    this.w = {}; for (const n of EXPR) this.w[n] = 0; this.depthMat = makeSkinDepth(uniforms);
    this.bones = ['skull', 'neck', 'chest'].map(n => { const b = new THREE.Bone(); b.name = n; b.matrixAutoUpdate = false; b.userData.keep = 1; this.group.add(b); return b; }); this.skeleton = null;
  }
  unpack(o) {
    const g = o.geometry, S = o.scale.x || 20, n = g.attributes.position.count, rd = a => { const r = new Float32Array(n * 3); for (let i = 0; i < n; i++) { r[i * 3] = a.getX(i) * S; r[i * 3 + 1] = a.getY(i) * S; r[i * 3 + 2] = a.getZ(i) * S; } return r; };
    const names = Object.keys(o.morphTargetDictionary || {}).sort((a, b) => o.morphTargetDictionary[a] - o.morphTargetDictionary[b]), m = {};
    names.forEach((k, i) => m[k] = rd(g.morphAttributes.position[i]));
    const uv = new Float32Array(n * 2), pid = new Int32Array(n), pa = g.attributes._posid || g.attributes._POSID; for (let i = 0; i < n; i++) { uv[i * 2] = g.attributes.uv.getX(i); uv[i * 2 + 1] = g.attributes.uv.getY(i); pid[i] = pa.getX(i); }
    return { pos: rd(g.attributes.position), uv, pid, index: g.index.array, morph: m, n };
  }
  topology(level) {
    if (this.topo[level]) return this.topo[level];
    const sd = new Subdiv(this.baseQ, this.baseUV, this.nPos); for (let i = 0; i < level; i++) sd.refine();
    // split vertices along UV seams
    const Q = sd.quads, U = sd.cuv, nv = sd.nV, first = new Int32Array(nv).fill(-1), next = [], pos = [], uv = [], face = [], head = [];
    for (let i = 0; i < Q.length; i += 4) {
      const c = Q[i + 3] < 0 ? 3 : 4, id = [];
      for (let k = 0; k < c; k++) { const p = Q[i + k], u = U[i * 2 + k * 2], v = U[i * 2 + k * 2 + 1]; let j = first[p]; while (j >= 0 && (Math.abs(uv[j * 2] - u) > 1e-4 || Math.abs(uv[j * 2 + 1] - v) > 1e-4)) j = next[j]; if (j < 0) { j = pos.length; pos.push(p); uv.push(u, v); next.push(first[p]); first[p] = j; } id.push(j); }
      const d = U[i * 2] + U[i * 2 + 2] + U[i * 2 + 4] < 3 ? face : head; d.push(id[0], id[1], id[2]); if (c === 4) d.push(id[0], id[2], id[3]);
    }
    const par = new Float32Array(pos.length * 4), up = sd.levels[1]; for (let i = 0; i < pos.length; i++) { const p = pos[i]; let a, b, c, d; if (level < 2 || p < up.nV) a = b = c = d = p; else if (p < up.nV + up.nE) { a = c = up.e0[p - up.nV]; b = d = up.e1[p - up.nV]; } else { const f = (p - up.nV - up.nE) * 4; a = up.Q[f]; b = up.Q[f + 1]; c = up.Q[f + 2]; d = up.Q[f + 3] < 0 ? a : up.Q[f + 3]; } par.set([a, b, c, d], i * 4); }
    return this.topo[level] = { par, sd, Q, pos: Uint32Array.from(pos), uv: Float32Array.from(uv), face: Uint32Array.from(face), head: Uint32Array.from(head) };
  }
  mix(s, client, scale) { const P = s.pos.slice(); client.id.forEach((w, i) => { const m = s.morph['id' + String(i).padStart(2, '0')]; if (w && m) for (let k = 0; k < P.length; k++) P[k] += w * m[k]; }); for (let k = 0; k < P.length; k++) P[k] *= scale; return P; }
  toPos(s, A) { const R = new Float32Array(this.nPos * 3); for (let i = 0; i < s.n; i++) { const p = s.pid[i] * 3; R[p] = A[i * 3]; R[p + 1] = A[i * 3 + 1]; R[p + 2] = A[i * 3 + 2]; } return R; }

  // per-client eyelid travel so the lids always meet, whatever the eye shape
  lids(client) {
    const s = this.src.lash, gap = A => { let m = 0; for (const o of [0, 6]) { const u = this.lash[o][0], l = this.lash[o + 3][0], my = g => { let y = 0; for (let i = 6; i < 13; i++) y += A[g[i] * 3 + 1] / 7; return y; }; m += (my(u) - my(l)) / 2; } return m; }, add = (A, k) => A.map((x, i) => x + k * (s.morph.eyeBlink_L[i] + s.morph.eyeBlink_R[i]));
    const P = this.mix(s, client, 1), g0 = gap(P), g1 = gap(add(P, 1)), ref = gap(add(s.pos, 1)); return Math.min(1.7, Math.max(1, (g0 - ref + .02) / (g0 - g1)));
  }
  dm(s, e, k = 1) { const m = s.morph[e], g = (/^eyeBlink/.test(e) ? this.lid : 1) * k; return g === 1 ? m : m.map(x => x * g); }
  build(client, level) {
    this.dispose(); this.client = client; this.lid = this.lids(client); const S = client.scale, s = this.src.skin, T = this.topology(level), G = this.group;
    const base = this.toPos(s, this.mix(s, client, S)), P = T.sd.apply(base), N = normalsQ(P, T.Q), n = T.pos.length, ex = A => { const r = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const p = T.pos[i] * 3; r[i * 3] = A[p]; r[i * 3 + 1] = A[p + 1]; r[i * 3 + 2] = A[p + 2]; } return r; };
    this.pos = ex(P); this.nrm = ex(N); this.uv = T.uv; this.par = T.par; this.muscles(this.topology(1), base, S);
    const sw = new Float32Array(n * 4), si = new Uint8Array(n * 4); for (let i = 0; i < n; i++) { const w = this.neckW(this.pos[i * 3 + 1] / S, this.pos[i * 3 + 2] / S), lo = w < .5; si.set(lo ? [0, 1, 0, 0] : [1, 2, 0, 0], i * 4); const f = lo ? w * 2 : w * 2 - 1; sw[i * 4] = 1 - f; sw[i * 4 + 1] = f; }
    const at = { position: new THREE.BufferAttribute(this.pos, 3), normal: new THREE.BufferAttribute(this.nrm, 3), uv: new THREE.BufferAttribute(this.uv, 2), aPar: new THREE.BufferAttribute(this.par, 4), skinIndex: new THREE.BufferAttribute(si, 4), skinWeight: new THREE.BufferAttribute(sw, 4) };
    for (const b of this.bones) { b.matrix.identity(); } G.updateMatrixWorld(true); this.skeleton?.dispose(); this.skeleton = new THREE.Skeleton(this.bones);
    const hid = i => { const y = this.pos[i * 3 + 1] / S, z = this.pos[i * 3 + 2] / S, r = Math.hypot(this.pos[i * 3] / S, z > 0 ? z * .7 : z + 1); return y < -15 || (y < -8.5 && r > 7.3); }; // body under the cape
    const mk = (idx, mat, name) => { idx = idx.filter((_, k) => { const b = k - k % 3; return !(hid(idx[b]) && hid(idx[b + 1]) && hid(idx[b + 2])); }); const g = new THREE.BufferGeometry(); for (const k in at) g.setAttribute(k, at[k]); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.boundingSphere = new THREE.Sphere(V(0, -2, 1), 26); const m = new THREE.SkinnedMesh(g, mat); m.boundingSphere = g.boundingSphere; m.customDepthMaterial = this.depthMat; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.name = name; G.add(m); m.updateMatrixWorld(true); m.bind(this.skeleton, m.matrixWorld); return m; };
    this.skin = mk(T.face, this.matFace, 'face'); mk(T.head, this.matHead, 'head');
    this.raster(T.face, 512);
    { // light-weight picking mesh
      const L = this.topology(Math.min(1, level)), pp = L.sd.apply(base), g = new THREE.BufferGeometry(), a = new Float32Array(L.pos.length * 3); for (let i = 0; i < L.pos.length; i++) for (let k = 0; k < 3; k++) a[i * 3 + k] = pp[L.pos[i] * 3 + k];
      g.setAttribute('position', new THREE.BufferAttribute(a, 3)); g.setAttribute('uv', new THREE.BufferAttribute(L.uv, 2)); g.setIndex(new THREE.BufferAttribute(L.face, 1)); this.pick = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.FrontSide })); this.pick.visible = false; G.add(this.pick); this.own.push(g); this.L1pos = a; this.L1face = L.face;
      this.buildCap(L, a, client);
    }
    this.buildSimple('mouth', new THREE.MeshPhysicalMaterial({ color: 0x3a0f0e, roughness: .35, side: THREE.DoubleSide }), client);
    this.buildSimple('tear', new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: .1, roughness: .06, clearcoat: 1, clearcoatRoughness: .03, depthWrite: false }), client);
    this.buildSimple('gums', addWrap(new THREE.MeshPhysicalMaterial({ color: 0x8a3a38, roughness: .28, clearcoat: .8, clearcoatRoughness: .15 }), [.4, .1, .08], 'gum'), client); this.teeth = this.buildSimple('teeth', addWrap(new THREE.MeshPhysicalMaterial({ color: 0xd9cbb2, roughness: .22, clearcoat: .9, clearcoatRoughness: .08 }), [.3, .26, .2], 'teeth'), client); this.teeth.position.z = -.16;
    this.buildEyes(client); this.buildHair(client);
    const u = this.U; u.uTone.value.setRGB(...client.tone); u.uLip.value.setRGB(...client.lip); u.uHair.value.setRGB(...client.hair); u.uContrast.value = client.contrast ?? 1; u.uStubble.value = client.stubble; u.uFreckle.value = client.freckle; u.uBlush.value = client.blush; u.uOil.value = client.oil; u.uAge.value = client.age; u.uPore.value = client.pore; u.uLipAmt.value = client.lipAmt; u.uWet.value = 0;
    this.setExpr();
  }
  dispose() { for (const g of this.own || []) g.dispose(); this.own = []; for (const c of [...this.group.children]) if (!c.userData.keep) { this.group.remove(c); c.geometry?.dispose(); if (c.userData.mat) c.material.dispose(); } this.morphed = []; }
  buildSimple(name, mat, client) {
    const s = this.src[name], g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.mix(s, client, client.scale), 3)); g.setAttribute('uv', new THREE.BufferAttribute(s.uv, 2)); g.setIndex(new THREE.BufferAttribute(s.index, 1)); g.computeVertexNormals();
    const use = EXPR.filter(e => s.morph[e] && s.morph[e].some(x => Math.abs(x) > .004)); if (use.length) { g.morphAttributes.position = use.map(e => new THREE.BufferAttribute(this.dm(s, e, client.scale), 3)); g.morphTargetsRelative = true; }
    const m = new THREE.Mesh(g, mat); m.userData.use = use; m.userData.mat = 1; m.frustumCulled = false; this.group.add(m); this.morphed.push(m); return m;
  }
  // ---------- uv -> surface lookup
  raster(F, S) {
    const M = this.map = new Int32Array(S * S).fill(-1), uv = this.uv; this.mapS = S; this.F = F;
    for (let i = 0; i < F.length; i += 3) {
      const a = F[i] * 2, b = F[i + 1] * 2, c = F[i + 2] * 2, x0 = uv[a] * S, y0 = uv[a + 1] * S, x1 = uv[b] * S, y1 = uv[b + 1] * S, x2 = uv[c] * S, y2 = uv[c + 1] * S, d = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0); if (Math.abs(d) < 1e-9) continue;
      for (let y = Math.max(0, Math.floor(Math.min(y0, y1, y2) - .5)); y <= Math.min(S - 1, Math.max(y0, y1, y2) + .5); y++) for (let x = Math.max(0, Math.floor(Math.min(x0, x1, x2) - .5)); x <= Math.min(S - 1, Math.max(x0, x1, x2) + .5); x++) {
        const px = x + .5, py = y + .5, w1 = ((px - x0) * (y2 - y0) - (x2 - x0) * (py - y0)) / d, w2 = ((x1 - x0) * (py - y0) - (px - x0) * (y1 - y0)) / d; if (w1 > -.05 && w2 > -.05 && w1 + w2 < 1.05) M[y * S + x] = i;
      }
    }
  }
  at(u, v) {
    const S = this.mapS, x = Math.min(S - 1, Math.max(0, u * S | 0)), y = Math.min(S - 1, Math.max(0, v * S | 0)), i = this.map[y * S + x]; if (i < 0) return null;
    const F = this.F, U = this.uv, a = F[i], b = F[i + 1], c = F[i + 2], x0 = U[a * 2], y0 = U[a * 2 + 1], x1 = U[b * 2], y1 = U[b * 2 + 1], x2 = U[c * 2], y2 = U[c * 2 + 1], d = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0), w1 = ((u - x0) * (y2 - y0) - (x2 - x0) * (v - y0)) / d, w2 = ((x1 - x0) * (v - y0) - (u - x0) * (y1 - y0)) / d;
    return { a, b, c, w0: 1 - w1 - w2, w1, w2 };
  }
  attr(h, A, o = V()) { return o.set(...[0, 1, 2].map(k => A[h.a * 3 + k] * h.w0 + A[h.b * 3 + k] * h.w1 + A[h.c * 3 + k] * h.w2)); }
  surface(u, v) { const h = this.at(u, v); return h && { h, p: this.attr(h, this.pos), n: this.attr(h, this.nrm).normalize() }; }
  offset(h, o = V()) { o.set(0, 0, 0); const F = this.faceP, P = this.par; if (!F) return o; for (const [v, w] of [[h.a, h.w0], [h.b, h.w1], [h.c, h.w2]]) for (let k = 0; k < 4; k++) { const i = P[v * 4 + k] * 4; o.x += F[i] * w * .25; o.y += F[i + 1] * w * .25; o.z += F[i + 2] * w * .25; } return o; }
  neckW(y, z) { const s = y + .35 * (z - 5), t = Math.min(1, Math.max(0, (-6.4 - s) / 5.6)); return t * t * (3 - 2 * t); }
  // sparse per-muscle displacement fields (position + normal) on the level-1 cage
  muscles(L, base, S) {
    const s = this.src.skin, P0 = L.sd.apply(base), N0 = normalsQ(P0, L.Q), n = P0.length / 3, W = 256, H = Math.ceil(n / W); this.fields = EXPR.map(e => { const D = L.sd.apply(this.toPos(s, this.dm(s, e, S))), Q = new Float32Array(D.length); for (let i = 0; i < D.length; i++) Q[i] = P0[i] + D[i]; const N = normalsQ(Q, L.Q), id = []; for (let i = 0; i < n; i++) { const k = i * 3; if (Math.abs(D[k]) + Math.abs(D[k + 1]) + Math.abs(D[k + 2]) > 2.5e-3 || Math.abs(N[k] - N0[k]) + Math.abs(N[k + 1] - N0[k + 1]) + Math.abs(N[k + 2] - N0[k + 2]) > .014) id.push(i); } const d = new Float32Array(id.length * 6); id.forEach((i, j) => { for (let k = 0; k < 3; k++) { d[j * 6 + k] = D[i * 3 + k]; d[j * 6 + 3 + k] = N[i * 3 + k] - N0[i * 3 + k]; } }); return { id: Uint32Array.from(id), d }; });
    this.L1pos0 = P0; this.guard = new Map(); const u = this.U; if (!this.faceTex || this.faceP.length !== W * H * 4) { u.tFaceP.value?.dispose(); u.tFaceN.value?.dispose(); this.faceP = new Float32Array(W * H * 4); this.faceN = new Float32Array(W * H * 4); u.tFaceP.value = new THREE.DataTexture(this.faceP, W, H, THREE.RGBAFormat, THREE.FloatType); u.tFaceN.value = new THREE.DataTexture(this.faceN, W, H, THREE.RGBAFormat, THREE.FloatType); this.faceTex = 1; } this.last = null;
  }
  setExpr(w) { // push muscle weights to the skin fields and to every morphing part
    if (w) this.w = w; w = this.w; const v = EXPR.map(e => w[e]); if (this.last && v.every((x, i) => Math.abs(x - this.last[i]) < 1.5e-3)) return; this.last = v; const A = this.faceP.fill(0), B = this.faceN.fill(0);
    for (let e = 0; e < v.length; e++) { const a = v[e]; if (a < .012) continue; const { id, d } = this.fields[e]; for (let j = 0, k = 0; j < id.length; j++, k += 6) { const i = id[j] * 4; A[i] += a * d[k]; A[i + 1] += a * d[k + 1]; A[i + 2] += a * d[k + 2]; B[i] += a * d[k + 3]; B[i + 1] += a * d[k + 4]; B[i + 2] += a * d[k + 5]; } }
    const G = this.L1pos0; for (const [i, [c, R]] of this.guard) { const o = i * 4, g = i * 3, x = G[g] + A[o] - c.x, y = G[g + 1] + A[o + 1] - c.y, z = G[g + 2] + A[o + 2] - c.z, d = Math.hypot(x, y, z); if (d < R && z > 0) { const k = R / d - 1; A[o] += x * k; A[o + 1] += y * k; A[o + 2] += z * k; } }
    if (this.teeth) { const g = Math.min(1, (w.mouthLowerDown_L + w.mouthLowerDown_R + w.mouthUpperUp_L + w.mouthUpperUp_R) * .9 + w.jawOpen * 5 + (w.mouthStretch_L + w.mouthStretch_R) * .2); this.teeth.material.color.setRGB(.60, .50, .38).multiplyScalar(.10 + .72 * g); this.teeth.material.envMapIntensity = .15 + .7 * g; this.teeth.material.clearcoat = .9 * g; }
    this.U.tFaceP.value.needsUpdate = this.U.tFaceN.value.needsUpdate = true; for (const m of this.morphed) if (m.morphTargetInfluences) m.userData.use.forEach((e, i) => m.morphTargetInfluences[i] = w[e]);
  }

  // ---------- eyes
  // lids slide over the eyeball instead of cutting through it half-way through a blink
  lidGuard(c, R) { const P = this.L1pos0; for (const e of ['eyeBlink_L', 'eyeBlink_R', 'eyeSquint_L', 'eyeSquint_R']) for (const i of this.fields[this.EI[e]].id) { if (this.guard.has(i)) continue; const d = Math.hypot(P[i * 3] - c.x, P[i * 3 + 1] - c.y, P[i * 3 + 2] - c.z); if (d < R + .45 && P[i * 3 + 2] > c.z) this.guard.set(i, [c, Math.max(Math.min(d, R + .05), R)]); } }
  buildEyes(client) {
    this.eyes = [];
    for (const n of ['eyeL', 'eyeR']) {
      const s = this.src[n], P = this.mix(s, client, client.scale), g = new THREE.BufferGeometry(); let c = V(), x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9;
      for (let i = 0; i < P.length; i += 3) { x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); y0 = Math.min(y0, P[i + 1]); y1 = Math.max(y1, P[i + 1]); z0 = Math.min(z0, P[i + 2]); }
      const r = (x1 - x0) / 2; c.set((x0 + x1) / 2, (y0 + y1) / 2, z0 + r); for (let i = 0; i < P.length; i += 3) { P[i] -= c.x; P[i + 1] -= c.y; P[i + 2] -= c.z; const l = Math.hypot(P[i], P[i + 1], P[i + 2]), k = l > r ? (r + (l - r) * .45) / l : 1; P[i] *= k; P[i + 1] *= k; P[i + 2] *= k; } this.lidGuard(c, r + .035);
      g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setIndex(new THREE.BufferAttribute(s.index, 1)); g.computeVertexNormals();
      const m = new THREE.MeshPhysicalMaterial({ roughness: .32, clearcoat: 1, clearcoatRoughness: .02, ior: 1.38 }), iris = new THREE.Color().setRGB(...client.iris);
      m.onBeforeCompile = sh => { sh.uniforms.uIris = { value: iris }; sh.uniforms.uR = { value: r }; sh.uniforms.uPup = this.pupil;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vE; varying vec3 vEV;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvE = position; vEV = ( inverse( modelMatrix ) * vec4( cameraPosition, 1. ) ).xyz - position;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
          varying vec3 vE; varying vec3 vEV; uniform vec3 uIris; uniform float uR, uPup;
          float eh( vec2 p ) { return fract( sin( dot( p, vec2( 12.99, 78.23 ) ) ) * 43758.5 ); }
          float en( vec2 p ) { vec2 i = floor( p ), f = p - i; f = f * f * ( 3. - 2. * f ); return mix( mix( eh( i ), eh( i + vec2( 1, 0 ) ), f.x ), mix( eh( i + vec2( 0, 1 ) ), eh( i + 1. ), f.x ), f.y ); }`)
          .replace('#include <color_fragment>', `
          float ir = uR * .395; vec3 vd = normalize( vEV ); vec2 e2 = vE.xy; float rad = length( e2 ); float front = step( 0., vE.z );
          vec3 rf = refract( - vd, normalize( vE + vec3( 0., 0., .2 ) ), 1. / 1.336 ); vec2 ip = e2 + rf.xy / max( - rf.z, .3 ) * .22 * smoothstep( ir * 1.05, ir * .6, rad );
          float rr = length( ip ) / ir, an = atan( ip.y, ip.x ); float limb = smoothstep( 1.06, .92, rad / ir ) * front;
          float fib = en( vec2( an * 26., rr * 3. ) ) * .55 + en( vec2( an * 60., rr * 7. ) ) * .35 + en( vec2( an * 9., rr * 6. ) ) * .3;
          vec3 ic = uIris * ( .35 + 1.25 * fib ); ic = mix( ic, uIris * vec3( 1.7, 1.25, .8 ), smoothstep( uPup + .28, uPup, rr ) * .5 ); ic *= mix( 1., .22, smoothstep( .78, 1.02, rr ) ); ic *= smoothstep( uPup - .02, uPup + .025, rr + ( en( vec2( an * 12., 1. ) ) - .5 ) * .02 );
          float ve = 0.; vec2 vq = vec2( atan( e2.y, e2.x ) * 5., rad * 2.2 ); for ( int i = 0; i < 3; i ++ ) { ve += smoothstep( .06, .0, abs( en( vq * vec2( 1. + float( i ), 1.6 ) + float( i ) * 7. ) - .5 ) ) * .34; vq *= 1.7; }
          vec3 scl = mix( vec3( .74, .69, .64 ), vec3( .62, .20, .16 ), ve * smoothstep( ir * 1.15, uR * .95, rad ) * .55 ); scl = mix( scl, vec3( .66, .33, .28 ), smoothstep( uR * .62, uR, rad ) * .55 );
          diffuseColor.rgb = mix( scl, ic, limb ); float shade = smoothstep( uR * .62, uR * .1, e2.y - .12 ); diffuseColor.rgb *= mix( .42, 1., shade ) * mix( .6, 1., smoothstep( uR * .98, uR * .55, abs( e2.x ) ) );`)
          .replace('#include <aomap_fragment>', 'float oc = mix( .25, 1., shade ); reflectedLight.indirectDiffuse *= oc; reflectedLight.indirectSpecular *= oc; clearcoatSpecularIndirect *= oc;');
      };
      const mesh = new THREE.Mesh(g, m); mesh.userData.mat = 1; mesh.position.copy(c); mesh.receiveShadow = true; this.group.add(mesh); this.eyes.push(mesh);
    }
  }
  // ---------- hair strands: camera-facing ribbons that follow every expression
  strands(list, mat, seg, use) {
    const nv = list.length * (seg + 1) * 2, P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), T = new Float32Array(nv * 3), S = new Float32Array(nv * 2), C = new Float32Array(nv), PR = use ? null : new Float32Array(nv * 4), D = use ? use.map(() => new Float32Array(nv * 3)) : null, I = new Uint32Array(list.length * seg * 6); let o = 0, q = 0;
    for (const s of list) { const n = s.p.length; for (let i = 0; i < n; i++) { const a = s.p[Math.max(0, i - 1)], b = s.p[Math.min(n - 1, i + 1)], t = b.clone().sub(a).normalize(), w = s.w * (i === 0 ? .8 : 1 - Math.pow(i / (n - 1), 2.2) * .93);
      for (let k = 0; k < 2; k++, o++) { s.p[i].toArray(P, o * 3); s.n.toArray(N, o * 3); t.toArray(T, o * 3); S[o * 2] = k * 2 - 1; S[o * 2 + 1] = w; C[o] = s.c; const dl = s.d[Math.min(i, s.d.length - 1)]; if (use) dl.forEach((x, j) => x.toArray(D[j], o * 3)); else PR.set(dl, o * 4); }
      if (i < n - 1) { const v = o - 2; I.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], q); q += 6; } } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('aT', new THREE.BufferAttribute(T, 3)); g.setAttribute('aS', new THREE.BufferAttribute(S, 2)); g.setAttribute('aC', new THREE.BufferAttribute(C, 1)); g.setIndex(new THREE.BufferAttribute(I, 1)); if (use) { g.morphAttributes.position = D.map(d => new THREE.BufferAttribute(d, 3)); g.morphTargetsRelative = true; } else g.setAttribute('aPar', new THREE.BufferAttribute(PR, 4));
    const m = new THREE.Mesh(g, mat); m.userData.use = use; m.userData.mat = 1; m.frustumCulled = false; m.renderOrder = 2; this.group.add(m); this.morphed.push(m); return m;
  }
  hairMat(color, alpha, rough, rooted = true) {
    const m = new THREE.MeshPhysicalMaterial({ color: new THREE.Color().setRGB(...color), roughness: rough, transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: alpha, specularIntensity: .22, envMapIntensity: .55 });
    m.onBeforeCompile = s => { s.uniforms.uPix = this.pix ||= { value: 1000 }; if (rooted) { Object.assign(s.uniforms, this.U); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aPar;\n' + FACE_GLSL).replace('#include <morphtarget_vertex>', '#include <morphtarget_vertex>\n transformed += faceD( aPar ); transformed += softV( position, normal );'); }
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aT; attribute vec2 aS; attribute float aC; varying float vA; varying float vC; uniform float uPix;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          { vec3 tv = normalize( normalMatrix * aT ), sd = normalize( cross( tv, normalize( mvPosition.xyz ) ) ); float px = - mvPosition.z / uPix; float w = max( aS.y, px * .75 ); vA = aS.y / w; vC = aC; mvPosition.xyz += sd * aS.x * w * .5; gl_Position = projectionMatrix * mvPosition; }`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vA; varying float vC;').replace('#include <color_fragment>', 'diffuseColor.rgb *= vC; diffuseColor.a *= clamp( vA, 0., 1. );').replace('#include <normal_fragment_begin>', 'float faceDirection = 1.; vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;'); };
    m.customProgramCacheKey = () => 'hair3' + rooted; return m;
  }
  deltasAt(h) { const v = h.w0 > h.w1 && h.w0 > h.w2 ? h.a : h.w1 > h.w2 ? h.b : h.c; return this.par.subarray(v * 4, v * 4 + 4); }
  buildHair(client) {
    const R = rng(client.seed + 5), L = [], cv = [[.447, .222], [.408, .212], [.361, .202], [.311, .198], [.268, .205], [.236, .219]], ln = (a, b, t) => a + (b - a) * t;
    const nB = Math.round(760 * client.brow);
    for (const side of [0, 1]) for (let i = 0; i < nB; i++) { // eyebrows
      const t = Math.pow(R(), 1.12), x = t * (cv.length - 1), j = Math.min(cv.length - 2, x | 0), f = x - j, wd = (t < .12 ? ln(.55, 1, t / .12) : ln(1, .3, Math.pow((t - .12) / .88, 1.3))) * .0135 * client.browW, s = (R() + R() - 1);
      let u = ln(cv[j][0], cv[j + 1][0], f), v = ln(cv[j][1], cv[j + 1][1], f) + s * wd - client.browArch * Math.sin(t * 2.4) * .006, du = cv[j + 1][0] - cv[j][0], dv = cv[j + 1][1] - cv[j][1]; const l = Math.hypot(du, dv); du /= l; dv /= l;
      const up = ln(1.15, .1, Math.min(1, t * 2.6)) - s * .55 * Math.min(1, t * 2), jt = (R() - .5) * .35; let dx = du + jt * .3, dy = dv - up * .75 + jt * .4; const ll = Math.hypot(dx, dy); dx /= ll; dy /= ll; dv = dy;
      const len = ln(.021, .013, t) * (.65 + .6 * R()), pts = [], d = []; let nn = null;
      for (let k = 0; k <= 5; k++) { const q = k / 5, uu = u + dx * len * q + du * len * q * q * .35, vv = v + dy * len * q * (1 - .3 * q), su = this.surface(side ? 1 - uu : uu, vv); if (!su) break; nn ||= su.n; pts.push(su.p.addScaledVector(su.n, -.01 + .055 * Math.sin(Math.min(1, q * 1.15) * 2.4) + .012 * R())); d.push(this.deltasAt(su.h)); }
      if (pts.length === 6) L.push({ p: pts, n: nn, w: ln(.0095, .0062, t) * (.75 + .5 * R()), c: .7 + .7 * R(), d });
    }
    this.strands(L, this.hairMat(client.hair, .95, .6), 5);
    { // eyelashes grown on the scan's lash strips
      const s = this.src.lash, P = this.mix(s, client, client.scale), use = EXPR.filter(e => s.morph[e] && s.morph[e].some(x => Math.abs(x) > .004)), DM = use.map(e => this.dm(s, e)), E = [], ps = i => V(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
      this.lash.forEach((g, gi) => { const upper = (gi % 6) < 3, cnt = upper ? 42 : 20; for (let i = 0; i < cnt; i++) { const x = (i + R() * .9) / cnt * (g[0].length - 1.01), a = x | 0, f = x - a, pts = [], d = [], ls = (upper ? client.lash : client.lash * .7) * (.72 + .4 * R()), jx = (R() - .5) * .8; let root = null;
        for (let k = 0; k < g.length; k++) { const y = k * ls, y0 = Math.min(g.length - 2, y | 0), fy = y - y0, xx = Math.min(g[0].length - 1.01, Math.max(0, x + jx * k / 5)), a2 = xx | 0, f2 = xx - a2; const S = A => { const p = i => V(A[i * 3], A[i * 3 + 1], A[i * 3 + 2]); return p(g[y0][a2]).lerp(p(g[y0][a2 + 1]), f2).lerp(p(g[y0 + 1][a2]).lerp(p(g[y0 + 1][a2 + 1]), f2), fy); }; pts.push(S(P)); d.push(DM.map(m => S(m).multiplyScalar(client.scale))); }
        E.push({ p: pts, n: V(0, .3, 1).normalize(), w: .009 + .004 * R(), c: .5, d }); } });
      this.strands(E, this.hairMat(client.hair.map(x => x * .5), 1, .4, false), this.lash[0].length - 1, use);
    }
    if (client.stubble && this.density) { // cut beard hairs as geometry, density read from the scan's beard mask
      const E = [], D = this.density, n = Math.round((this.fuzz ? 42000 : 9000) * client.stubble); for (let i = 0; i < n; i++) { const u = .04 + .92 * R(), v = .33 + .62 * R(), d = D[(v * 128 | 0) * 128 + (u * 128 | 0)]; if (R() * .03 > d) continue; const h = this.surface(u, v); if (!h || this.neckW(h.p.y / client.scale, h.p.z / client.scale) > .03) continue; const dir = V((u - .5) * .9 + (R() - .5) * .5, -1, .15); dir.addScaledVector(h.n, -dir.dot(h.n)).normalize(); const l = .035 + .05 * R(); E.push({ p: [h.p.clone().addScaledVector(h.n, -.01), h.p.clone().addScaledVector(h.n, l * .45).addScaledVector(dir, l * .4), h.p.clone().addScaledVector(h.n, l * .72).addScaledVector(dir, l)], n: h.n, w: .0042 + .003 * R(), c: .7 + R(), d: [this.deltasAt(h.h)] }); }
      this.strands(E, this.hairMat(client.hair, .9, .6), 2);
    }
    { // vellus hair (peach fuzz)
      const E = [], cnt = this.fuzz ?? 5200; for (let i = 0; i < cnt; i++) { const u = .06 + .88 * R(), v = .06 + .78 * R(), h = this.surface(u, v); if (!h) continue; const inLip = Math.hypot((u - .5) / .13, (v - .56) / .09) < 1, eye = Math.hypot((Math.abs(u - .5) - .16) / .1, (v - .278) / .045) < 1; if (inLip || eye || this.neckW(h.p.y / client.scale, h.p.z / client.scale) > .03 || h.p.y > 9.6 * client.scale) continue;
        const dir = V((u - .5) * 1.2 + (R() - .5) * .5, -1, .1).addScaledVector(h.n, 0); dir.addScaledVector(h.n, -dir.dot(h.n)).normalize(); const len = .10 + .16 * R(), pts = []; for (let k = 0; k <= 3; k++) { const q = k / 3; pts.push(h.p.clone().addScaledVector(h.n, len * .62 * q * (1 - .35 * q)).addScaledVector(dir, len * q * q * .8)); } E.push({ p: pts, n: h.n, w: .0016 + .001 * R(), c: 1, d: [this.deltasAt(h.h)] }); }
      if (E.length) this.strands(E, this.hairMat([.75, .6, .45], .55, .5), 3);
    }
  }
  // ---------- surgical cap grown from the scalp
  buildCap(L, a, client) {
    const S = client.scale, nv = L.pos.length, plane = (y, z) => { const t = z / S; return y / S - (t > 0 ? 5.4 + t * .36 : 5.4 + t * .62); };
    const F = [...L.face, ...L.head], id = new Int32Array(nv).fill(-1), pos = [], w = [], idx = [], nr = []; const P = i => V(a[i * 3], a[i * 3 + 1], a[i * 3 + 2]);
    const nrmT = new Float32Array(nv * 3); for (let i = 0; i < F.length; i += 3) { const A = P(F[i]), B = P(F[i + 1]), C = P(F[i + 2]), n = B.clone().sub(A).cross(C.clone().sub(A)); for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) nrmT[F[i + k] * 3 + j] += n.getComponent(j); }
    // weld seam vertices by shared position id
    const byPos = new Map(), rep = i => { const p = L.pos[i]; if (!byPos.has(p)) byPos.set(p, i); const r = byPos.get(p); return r; };
    for (let i = 0; i < nv; i++) { const r = rep(i); if (r !== i) for (let j = 0; j < 3; j++) nrmT[r * 3 + j] += nrmT[i * 3 + j]; }
    for (let i = 0; i < F.length; i += 3) { const v = [rep(F[i]), rep(F[i + 1]), rep(F[i + 2])], ws = v.map(k => plane(a[k * 3 + 1], a[k * 3 + 2])); if (Math.max(...ws) <= 0) continue; for (const k of v) { if (id[k] < 0) { id[k] = pos.length; const q = P(k); let wk = plane(q.y, q.z); if (wk < 0) { q.y -= wk * S; wk = 0; } pos.push(q); w.push(wk); nr.push(V(nrmT[k * 3], nrmT[k * 3 + 1], nrmT[k * 3 + 2]).normalize()); } idx.push(id[k]); } }
    const n3 = (x, y, z) => { const s = (p, q, r) => Math.sin(p * 1.7 + Math.sin(q * 2.3) * 1.3) * Math.sin(r * 1.9 + Math.sin(p * 1.1) * 1.7); return s(x, y, z) * .6 + s(y * 2.1, z * 2.1, x * 2.1) * .4; }, out = new Float32Array(pos.length * 3), uv = new Float32Array(pos.length * 2);
    pos.forEach((p, i) => { const t = w[i], ang = Math.atan2(p.x, p.z), pl = Math.sin(ang * 46 + Math.sin(ang * 7) * 2.4) * .5 + Math.sin(ang * 73 + 1) * .3, band = Math.exp(-Math.pow((t - .32) / .26, 2)), puff = 1 - Math.exp(-Math.max(0, t - .45) * .62);
      const o = .07 + .16 * band + puff * (1.35 + .55 * n3(p.x * .55, p.y * .55, p.z * .55) + .16 * n3(p.x * 1.4, p.y * 1.4, p.z * 1.4)) + pl * .10 * Math.exp(-Math.pow((t - .95) / .75, 2)) + pl * .035 * band; const q = p.clone().addScaledVector(nr[i], (t < .02 ? .035 : o)); q.y += puff * .35; q.z -= puff * .5; q.toArray(out, i * 3); uv[i * 2] = ang * 3; uv[i * 2 + 1] = p.y * .33 + p.z * .1; });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(out, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = addWrap(new THREE.MeshPhysicalMaterial({ color: client.cap, roughness: .78, normalMap: this.tex.nonwoven, normalScale: new THREE.Vector2(.16, .16), side: THREE.DoubleSide, sheen: .5, sheenRoughness: .6, sheenColor: new THREE.Color(.5, .55, .6) }), [.45, .45, .45], 'cap'), mesh = new THREE.Mesh(g, m); mesh.castShadow = mesh.receiveShadow = true; mesh.userData.mat = 1; this.group.add(mesh);
  }
}

// ---------- treatment cape (static cloth draped over the seated client)
export function makeCape(tex, color) {
  const A = 220, Bn = 90, P = [], UV = [], I = [], sm = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
  const prof = (t, keys) => { for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) { const [a, x, y] = keys[i - 1], [b, u, v] = keys[i], f = (t - a) / (b - a), g = f * f * (3 - 2 * f); return [x + (u - x) * (f * .6 + g * .4), y + (v - y) * (f * .6 + g * .4)]; } return keys.at(-1).slice(1); };
  const F = [[0, 6.1, -10.6], [.02, 6.6, -10.2], [.06, 7.6, -12.6], [.2, 13.5, -19], [.45, 16.5, -44], [.52, 20, -51], [.72, 52, -54], [.77, 56, -58], [1, 58, -100]];
  const K = [[0, 6.6, -8.4], [.02, 7.2, -8.0], [.06, 8.4, -9.8], [.2, 13, -17], [.5, 14, -45], [1, 14.5, -62]];
  const SD = [[0, 6.6, -9.6], [.02, 7.1, -9.2], [.06, 8.7, -11.4], [.17, 16.5, -15.6], [.27, 22.5, -19.6], [.36, 25.5, -26], [.6, 29, -45], [1, 31, -84]];
  for (let j = 0; j <= Bn; j++) for (let i = 0; i <= A; i++) {
    const t = Math.pow(j / Bn, 1.35), th = i / A * Math.PI * 2, s = Math.sin(th), c = Math.cos(th), fz = prof(t, c > 0 ? F : K), sd = prof(t, SD), wF = c * c, wS = s * s, sg = Math.abs(s);
    let x = s * sd[0] * (1 + .10 * Math.pow(Math.abs(c * s) * 2, 2) * sm(.1, .5, t)), z = c * fz[0], y = fz[1] * wF + sd[1] * wS;
    const am = sm(.05, .7, t) * 1.5 + .1 * sm(.02, .06, t), fold = Math.sin(th * 17 + Math.sin(th * 3) * 2.2 + t * 2) * .55 + Math.sin(th * 29 + 1.3 + t * 3) * .25 + Math.sin(th * 7 + t * 5) * .4;
    x += s * fold * am; z += c * fold * am * (c > 0 ? 1 : .4); y += fold * am * .55 * sm(.1, .5, t) + Math.sin(x * .35 + z * .2) * .25 * am; if (t > .02 && t < .06) y += Math.sin(th * 60) * .05;
    P.push(x, y, z - .6); UV.push(th * 9, t * 34);
  }
  for (let j = 0; j < Bn; j++) for (let i = 0; i < A; i++) { const a = j * (A + 1) + i, b = a + A + 1; I.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); g.setIndex(I); g.computeVertexNormals();
  const N = g.attributes.normal; for (let j = 0; j <= Bn; j++) { const a = j * (A + 1), b = a + A; for (const k of ['X', 'Y', 'Z']) { const m = N['get' + k](a) + N['get' + k](b); N['set' + k](a, m); N['set' + k](b, m); } }
  { const p = g.attributes.position, d = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), ch = Math.exp(-(((y + 27) / 13) ** 2)) * sm(-4, 10, z), sh = Math.exp(-(((y + 16) / 7) ** 2)) * sm(4, 14, Math.abs(x)), nk = Math.exp(-(((y + 11) / 3) ** 2)); d.set([N.getX(i) * ch * .35 + Math.sign(x) * sh * .10, ch * .34 + sh * .55 + nk * .10, ch * .85], i * 3); } g.morphAttributes.position = [new THREE.BufferAttribute(d, 3)]; g.morphTargetsRelative = true; } // ribcage and shoulders
  const m = addWrap(new THREE.MeshPhysicalMaterial({ color, roughness: .82, normalMap: tex.fabric, normalScale: new THREE.Vector2(.5, .5), side: THREE.DoubleSide, sheen: .6, sheenRoughness: .5, sheenColor: new THREE.Color(.35, .35, .42) }), [.2, .2, .2], 'cape');
  const mesh = new THREE.Mesh(g, m); mesh.castShadow = mesh.receiveShadow = true; return mesh;
}
