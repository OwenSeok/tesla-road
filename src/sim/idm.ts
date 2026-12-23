import { CONFIG } from './config';
const { idm } = CONFIG;
/** Intelligent Driver Model: 앞차와의 간격·속도로 가속도를 정한다 */
export function idmAccel(v: number, v0: number, gap: number, leadV: number, T = idm.T, s0 = idm.s0): number {
  const sStar = s0 + Math.max(0, v * T + (v * (v - leadV)) / (2 * Math.sqrt(idm.a * idm.b)));
  const freeTerm = Math.pow(v / Math.max(v0, 0.1), idm.delta);
  const interaction = gap === Infinity ? 0 : Math.pow(sStar / Math.max(gap, 0.1), 2);
  return idm.a * (1 - freeTerm - interaction);
}
