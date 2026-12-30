// Epidermal buckling: the thin outer layer folds into fine wrinkles where the tissue below is compressed.
// WebGPU compute at 256x256 when the browser offers it, the same equation on the CPU at 112x112 otherwise.
import * as THREE from 'three';
import { GN, CELL } from './softbody.js';
const B = .13, K = .06, DT = .2;
const WGSL = M => /* wgsl */`
@group(0) @binding(0) var<storage, read> src : array<f32>;
@group(0) @binding(1) var<storage, read_write> dst : array<f32>;
@group(0) @binding(2) var<storage, read> strain : array<vec4f>;
@group(0) @binding(3) var<storage, read_write> packed : array<u32>;
const M : i32 = ${M}; const G : i32 = ${GN};
fn w(x : i32, y : i32) -> f32 { return src[clamp(y, 0, M - 1) * M + clamp(x, 0, M - 1)]; }
fn s(p : vec2f) -> vec4f { let q = clamp(p * f32(G) / f32(M) - .5, vec2f(0.), vec2f(f32(G) - 1.001)); let i = vec2i(floor(q)); let f = fract(q); let k = i.y * G + i.x; return mix(mix(strain[k], strain[k + 1], f.x), mix(strain[k + G], strain[k + G + 1], f.x), f.y); }
@compute @workgroup_size(8, 8) fn step(@builtin(global_invocation_id) id : vec3u) {
  let x = i32(id.x); let y = i32(id.y); if (x >= M || y >= M) { return; } let c = w(x, y); let n1 = w(x - 1, y) + w(x + 1, y) + w(x, y - 1) + w(x, y + 1); let n2 = w(x - 1, y - 1) + w(x + 1, y - 1) + w(x - 1, y + 1) + w(x + 1, y + 1); let n3 = w(x - 2, y) + w(x + 2, y) + w(x, y - 2) + w(x, y + 2);
  let t = s(vec2f(f32(x) + .5, f32(y) + .5)); let bi = 20. * c - 8. * n1 + 2. * n2 + n3; let xx = w(x - 1, y) + w(x + 1, y) - 2. * c; let yy = w(x, y - 1) + w(x, y + 1) - 2. * c; let xy = (w(x + 1, y + 1) - w(x - 1, y + 1) - w(x + 1, y - 1) + w(x - 1, y - 1)) * .25;
  dst[y * M + x] = clamp(c + ${DT} * (-${B} * bi - ${K} * c - (t.x * xx + 2. * t.y * xy + t.z * yy) - c * c * c), -1.2, 1.2);
}
@compute @workgroup_size(64) fn pack(@builtin(global_invocation_id) id : vec3u) { let i = id.x * 2u; if (i + 1u >= u32(M * M)) { return; } packed[id.x] = pack2x16float(vec2f(src[i], src[i + 1u]) * AMP); }
`;
export class FineSkin {
  constructor(U) { this.U = U; this.str = new Float32Array(GN * GN * 4); this.kind = 'cpu'; this.on = true; this.level = 0; this.setup(112); }
  setup(M) { this.M = M; this.half = new Uint16Array(M * M); this.U.tFine.value?.dispose(); const t = new THREE.DataTexture(this.half, M, M, THREE.RedFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; this.U.tFine.value = t; this.amp = .42 * 5.6 / M; if (this.kind === 'cpu') { this.a = new Float32Array(M * M); this.b = new Float32Array(M * M); } }
  seed(A) { for (let i = 0; i < A.length; i++) A[i] = (Math.random() - .5) * .03; return A; }
  async gpu() {
    if (!navigator.gpu) return false; try { const ad = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }); if (!ad) return false; const d = await ad.requestDevice(); this.kind = 'webgpu'; this.setup(256); const M = this.M, S = GPUBufferUsage, bf = (n, u) => d.createBuffer({ size: n, usage: u }); d.lost.then(() => { this.kind = 'cpu'; this.G = null; this.setup(112); });
      const mod = d.createShaderModule({ code: WGSL(M).replace('AMP', this.amp.toFixed(6)) }), g = this.G = { d, A: bf(M * M * 4, S.STORAGE | S.COPY_DST), B: bf(M * M * 4, S.STORAGE | S.COPY_DST), T: bf(GN * GN * 16, S.STORAGE | S.COPY_DST), P: bf(M * M * 2, S.STORAGE | S.COPY_SRC), R: bf(M * M * 2, S.MAP_READ | S.COPY_DST), busy: false }; const lay = d.createBindGroupLayout({ entries: [0, 1, 2, 3].map(i => ({ binding: i, visibility: GPUShaderStage.COMPUTE, buffer: { type: i % 2 ? 'storage' : 'read-only-storage' } })) }), pl = d.createPipelineLayout({ bindGroupLayouts: [lay] });
      g.step = await d.createComputePipelineAsync({ layout: pl, compute: { module: mod, entryPoint: 'step' } }); g.pack = await d.createComputePipelineAsync({ layout: pl, compute: { module: mod, entryPoint: 'pack' } }); const bg = (a, b) => d.createBindGroup({ layout: lay, entries: [a, b, g.T, g.P].map((x, i) => ({ binding: i, resource: { buffer: x } })) }); g.ab = bg(g.A, g.B); g.ba = bg(g.B, g.A); this.placed = -1; return true;
    } catch (e) { console.info('WebGPU không dùng được, chuyển sang CPU:', e.message); this.kind = 'cpu'; this.G = null; this.setup(112); return false; }
  }
  update(soft) {
    if (!this.on || !soft.ready) { this.U.uFineOn.value = 0; return; } if (this.placed !== soft.placed) { this.placed = soft.placed; const z = this.seed(new Float32Array(this.M * this.M)); if (this.G) this.G.d.queue.writeBuffer(this.G.A, 0, z); else this.a.set(z); }
    const { dx, dy, m } = soft, T = this.str; let mx = 0; for (let j = 1; j < GN - 1; j++) for (let k = j * GN + 1, e = k + GN - 2; k < e; k++) { // principal compression of the coarse sheet
      const h = .5 / CELL, a = (dx[k + 1] - dx[k - 1]) * h, d = (dy[k + GN] - dy[k - GN]) * h, b = (dx[k + GN] - dx[k - GN] + dy[k + 1] - dy[k - 1]) * h * .5, tr = (a + d) * .5, r = Math.hypot((a - d) * .5, b), l = tr - r, s = Math.min(.36, Math.max(0, (-l - .07) * 1.25)) * m[k], o = k * 4; if (s <= 0) { T[o] = T[o + 1] = T[o + 2] = 0; continue; } mx = Math.max(mx, s); let cx = b, cy = l - a; if (Math.abs(cx) + Math.abs(cy) < 1e-7) { cx = a < d ? 1 : 0; cy = 1 - cx; } const n = 1 / Math.hypot(cx, cy); cx *= n; cy *= n; T[o] = s * cx * cx; T[o + 1] = s * cx * cy; T[o + 2] = s * cy * cy; }
    this.level = mx > .02 ? 1 : this.level * .93; if (this.level < .04) { this.U.uFineOn.value = 0; return; } this.U.uFineOn.value = 1; const N = this.G ? 24 : 6;
    if (this.G) { const g = this.G, d = g.d; if (g.busy) return; g.busy = true; const M = this.M; d.queue.writeBuffer(g.T, 0, T); const e = d.createCommandEncoder(), p = e.beginComputePass(); p.setPipeline(g.step); for (let i = 0; i < N; i++) { p.setBindGroup(0, i & 1 ? g.ba : g.ab); p.dispatchWorkgroups(M / 8, M / 8); } p.setPipeline(g.pack); p.setBindGroup(0, g.ab); p.dispatchWorkgroups(M * M / 128); p.end(); e.copyBufferToBuffer(g.P, 0, g.R, 0, M * M * 2); d.queue.submit([e.finish()]); g.R.mapAsync(GPUMapMode.READ).then(() => { this.half.set(new Uint16Array(g.R.getMappedRange())); g.R.unmap(); g.busy = false; this.U.tFine.value.needsUpdate = true; this.frames = (this.frames || 0) + 1; }).catch(() => { g.busy = false; }); return; }
    const M = this.M, H = THREE.DataUtils.toHalfFloat, q = GN / M; for (let it = 0; it < N; it++) { const w = this.a, o = this.b; for (let y = 2; y < M - 2; y++) { const sy = Math.min(GN - 1, (y + .5) * q | 0) * GN; for (let x = 2, k = y * M + 2; x < M - 2; x++, k++) { const c = w[k], n1 = w[k - 1] + w[k + 1] + w[k - M] + w[k + M], n2 = w[k - M - 1] + w[k - M + 1] + w[k + M - 1] + w[k + M + 1], t = (sy + ((x + .5) * q | 0)) * 4; let v = c + DT * (-B * (20 * c - 8 * n1 + 2 * n2 + w[k - 2] + w[k + 2] + w[k - 2 * M] + w[k + 2 * M]) - K * c - c * c * c - (T[t] * (w[k - 1] + w[k + 1] - 2 * c) + T[t + 1] * .5 * (w[k + M + 1] - w[k + M - 1] - w[k - M + 1] + w[k - M - 1]) + T[t + 2] * (w[k - M] + w[k + M] - 2 * c))); o[k] = v > 1.2 ? 1.2 : v < -1.2 ? -1.2 : v; } } this.a = o; this.b = w; }
    const A = this.a, O = this.half, am = this.amp; for (let i = 0; i < A.length; i++) O[i] = H(A[i] * am); this.U.tFine.value.needsUpdate = true;
  }
}
