// Client roster: identity weights (light-stage shape space) + skin, hair and age parameters (linear RGB)
import { rng } from './head.js';
const T = { porcelain: [.66, .43, .345], fair: [.60, .375, .285], warm: [.52, .315, .215], tan: [.40, .232, .148], brown: [.255, .135, .082], deep: [.125, .062, .040] };
const H = { black: [.012, .010, .009], brown: [.040, .022, .012], chestnut: [.17, .085, .042], grey: [.17, .16, .155] };
const base = { scale: 1, contrast: 1, stubble: 0, freckle: 0, blush: .35, oil: .8, age: 1, pore: 1, brow: 1, browW: 1, browArch: 0, lash: .8, lip: [.40, .15, .13], lipAmt: .7, hair: H.black, iris: [.10, .05, .022], cap: 0xbfdcec, cape: 0xe6e3ea };
const list = [
  { name: 'Minh Khang', m: [-0.6, 1.2, -0.1, 0.2], age_: 24, seed: 21, tone: T.warm, stubble: .55, oil: 1.05, pore: 1.2, brow: 1.25, browW: 1.15, lash: .62 },
  { name: 'Thảo Vy', m: [1.6, 1.3, -0.5, -0.6], age_: 21, seed: 34, tone: T.fair, blush: .6, brow: .9, browW: .78, browArch: 1, lash: 1, lip: [.47, .13, .13], lipAmt: .9, age: .55, pore: .7, scale: .965, cap: 0xf0c6d8, cape: 0xf0e4ea },
  { name: 'Oliver', m: [-1.0, -1.0, 0.9, -0.3], age_: 31, seed: 8, tone: T.porcelain, stubble: .8, freckle: .55, blush: .75, hair: H.chestnut, iris: [.09, .19, .27], brow: 1.05, browW: 1.1, lash: .6, age: 1.25, contrast: 1.12 },
  { name: 'Amara', m: [1.2, 0.5, -1.7, -0.4], age_: 27, seed: 55, tone: T.deep, blush: .1, lip: [.20, .065, .055], lipAmt: .7, age: .75, brow: .95, browW: .85, browArch: .8, lash: 1, oil: 1.1, scale: .975, cap: 0xd6c8f2, cape: 0xe6def2 },
  { name: 'Quốc Bảo', m: [-1.2, 1.0, 0.5, 0.8], age_: 46, seed: 13, tone: T.tan, stubble: .7, oil: 1, age: 1.7, pore: 1.45, brow: 1.1, browW: 1.1, lash: .55, contrast: 1.1 },
  { name: 'Hà My', m: [1.3, 1.0, 0.1, -1.0], age_: 29, seed: 77, tone: T.warm, blush: .5, lip: [.44, .12, .11], lipAmt: .9, age: .7, pore: .8, brow: .9, browW: .8, browArch: 1, lash: .95, freckle: .22, scale: .965, cap: 0xc7ead9, cape: 0xe2eee9 },
  { name: 'Rafael', m: [-1.0, -0.3, -0.6, 0.5], age_: 38, seed: 91, tone: T.brown, stubble: .85, age: 1.35, pore: 1.2, brow: 1.3, browW: 1.2, lash: .7, hair: H.black, lip: [.27, .10, .085] },
  { name: 'Emma', m: [1.6, -0.8, 0.1, -0.8], age_: 23, seed: 102, tone: T.porcelain, freckle: .9, blush: .8, hair: H.chestnut, iris: [.10, .16, .08], lip: [.48, .17, .15], age: .5, pore: .75, brow: .85, browW: .75, browArch: .7, lash: .85, scale: .965, cap: 0xf0c6d8, cape: 0xf0e4ea } ];
export const CLIENTS = list.map(c => { const r = rng(c.seed * 7919), g = () => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(6.2832 * r()); return { ...base, ...c, id: Array.from({ length: 40 }, (_, i) => c.m[i] ?? Math.max(-1.3, Math.min(1.3, g() * .7))) }; });
