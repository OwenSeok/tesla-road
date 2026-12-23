import raw from './map.json';
import { INTERCHANGES, ROAD } from './road';

export interface MapData {
  attribution: string;
  line: number[];
  crossings: Record<string, number>;
  /** 첫 값은 차로 수, 이어서 x, y */
  highway: number[][];
  motorway: number[][];
  ramp: number[][];
  major: number[][];
  minor: number[][];
  park: number[][];
  water: number[][];
  river: number[][];
  runway: number[][];
}
export const MAP = raw as unknown as MapData;

const N = MAP.line.length / 2;
const at: number[] = [0];
for (let i = 1; i < N; i++) {
  at.push(at[i - 1] + Math.hypot(MAP.line[2 * i] - MAP.line[2 * i - 2], MAP.line[2 * i + 1] - MAP.line[2 * i - 1]));
}

/** 시뮬레이션 거리 ↔ 실제 401 위의 거리: 실제 나들목 위치에 맞춰 사이를 고르게 늘이거나 줄인다 */
const knots: [number, number][] = [[0, MAP.crossings['Hwy 427']]];
for (const it of INTERCHANGES) if (MAP.crossings[it.name]) knots.push([it.x, MAP.crossings[it.name]]);
const tail = knots[knots.length - 1];
knots.push([ROAD.length + 2000, tail[1] + ROAD.length + 2000 - tail[0]]);

function toRoad(x: number): number {
  let k = 1;
  while (k < knots.length - 1 && x > knots[k][0]) k++;
  const [a, b] = [knots[k - 1], knots[k]];
  return a[1] + ((x - a[0]) * (b[1] - a[1])) / (b[0] - a[0]);
}

export interface Spot {
  x: number;
  y: number;
  /** 진행 방향 단위 벡터 */
  dx: number;
  dy: number;
}

/** 시뮬레이션 위치 x에서 실제 도로 위의 좌표. side는 진행 방향 오른쪽으로의 거리(m) */
export function spot(x: number, side = 0): Spot {
  const d = toRoad(x);
  let lo = 1;
  let hi = N - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (at[mid] < d) lo = mid + 1;
    else hi = mid;
  }
  const L = MAP.line;
  const i = lo;
  const len = at[i] - at[i - 1] || 1;
  const dx = (L[2 * i] - L[2 * i - 2]) / len;
  const dy = (L[2 * i + 1] - L[2 * i - 1]) / len;
  const t = d - at[i - 1];
  return { x: L[2 * i - 2] + dx * t + dy * side, y: L[2 * i - 1] + dy * t - dx * side, dx, dy };
}

/** 지도 좌표에서 가장 가까운 시뮬레이션 위치 */
export function nearest(px: number, py: number): { x: number; distance: number } {
  let best = { x: 0, distance: Infinity };
  for (let x = 0; x <= ROAD.length; x += 50) {
    const s = spot(x);
    const distance = Math.hypot(s.x - px, s.y - py);
    if (distance < best.distance) best = { x, distance };
  }
  return best;
}
