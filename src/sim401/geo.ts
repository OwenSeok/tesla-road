import raw from './map.json';
import { LINKS, RAMPS, ROAD, SEGS, isRamp, type RoadId } from './road';

export interface MapData {
  attribution: string;
  line: number[];
  crossings: Record<string, number>;
  /** 급행 본선에서 일반 차로 중심까지 오른쪽으로 떨어진 거리 (100m마다) */
  collector: (number | null)[];
  /** 진입로의 모양: road.ts의 RAMPS 순서, 초입에서 401까지 */
  ramps: number[][];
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

export const LANE = 3.7;

/** 일반 차로 중심의 옆 거리 (m). 자료가 빈 곳은 앞뒤를 잇는다 */
const offsets = MAP.collector.map((v, i, all) => {
  if (v !== null) return v;
  if (i * 100 <= ROAD.split) return 2 * LANE;
  let a = i;
  let b = i;
  while (a > 0 && all[a] === null) a--;
  while (b < all.length - 1 && all[b] === null) b++;
  return ((all[a] ?? all[b] ?? 25) + (all[b] ?? all[a] ?? 25)) / 2;
});
export function collectorSide(x: number): number {
  const k = Math.max(0, Math.min(offsets.length - 1.001, x / 100));
  const i = Math.floor(k);
  return offsets[i] + (offsets[i + 1] - offsets[i]) * (k - i);
}

/** 연결로가 시작하고 끝나는 차로 */
const ENDS = new Map<string, { from: number; to: number; a: [RoadId, number]; b: [RoadId, number] }>();
for (const o of LINKS)
  for (const k of [0, 1]) {
    const g = SEGS.find((s) => s.road === o.link && s.slot === k)!;
    const out = g.next ?? SEGS.find((s) => s.road === o.link && s.next)!.next!;
    ENDS.set(`${o.link}${k}`, { from: g.from, to: Math.max(...SEGS.filter((s) => s.road === o.link).map((s) => s.to)), a: [o.road, o.slots[k]], b: out });
  }

/** 도로 r의 차로 칸 y(소수 가능)가 급행 본선에서 오른쪽으로 떨어진 거리. place를 바꾸면 화면용 줄 번호도 구할 수 있다 */
export function across(road: RoadId, y: number, x: number, place: (road: 'M' | 'E' | 'C', y: number, x: number) => number): number {
  if (road === 'M' || road === 'E' || road === 'C') return place(road, y, x);
  // 진입로는 이어질 차로의 연장선
  if (isRamp(road)) {
    const p = RAMPS[Number(road.slice(1))];
    return place(p.road as 'M' | 'E' | 'C', p.slots[0] + y, x);
  }
  const at = (k: number) => {
    const e = ENDS.get(`${road}${k}`)!;
    const t = Math.max(0, Math.min(1, (x - e.from) / (e.to - e.from)));
    const s = t * t * (3 - 2 * t);
    return place(e.a[0] as 'E' | 'C', e.a[1], x) * (1 - s) + place(e.b[0] as 'E' | 'C', e.b[1], x) * s;
  };
  const t = Math.max(0, Math.min(1, y));
  return at(0) * (1 - t) + at(1) * t;
}
export const sideOf = (road: RoadId, y: number, x: number): number =>
  across(road, y, x, (r, k, at) => (r === 'C' ? collectorSide(at) + (k - 2) * LANE : r === 'E' ? (k - 1.2) * LANE : (k - 2) * LANE));

export interface Spot {
  x: number;
  y: number;
  /** 진행 방향 단위 벡터 */
  dx: number;
  dy: number;
}

/** Hwy 427에서 x만큼 달린 곳의 실제 도로 위의 좌표. side는 진행 방향 오른쪽으로의 거리(m) */
export function spot(x: number, side = 0): Spot {
  const d = MAP.crossings['Hwy 427'] + x;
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

const rampAt = MAP.ramps.map((p) => {
  const d = [0];
  for (let i = 2; i < p.length; i += 2) d.push(d[d.length - 1] + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]));
  return d;
});
/** 진입로가 401 차로에 나란히 붙는 구간 (m) */
const BLEND = 120;

/** 어느 도로든, 차로 칸 y의 x 지점이 지도에서 어디인지 */
export function where(road: RoadId, y: number, x: number): Spot {
  const main = spot(x, sideOf(road, y, x));
  if (!isRamp(road)) return main;
  const i = Number(road.slice(1));
  const ramp = RAMPS[i];
  const [P, D] = [MAP.ramps[i], rampAt[i]];
  const d = Math.max(0, Math.min(1, 1 - (ramp.x - x) / ramp.length)) * D[D.length - 1];
  let k = 1;
  while (k < D.length - 1 && D[k] < d) k++;
  const len = D[k] - D[k - 1] || 1;
  const [dx, dy] = [(P[2 * k] - P[2 * k - 2]) / len, (P[2 * k + 1] - P[2 * k - 1]) / len];
  const side = (y - (ramp.lanes - 1) / 2) * LANE;
  const t = Math.max(0, Math.min(1, 1 - (ramp.x - x) / BLEND));
  const s = t * t * (3 - 2 * t);
  const at = (a: number, b: number) => a * (1 - s) + b * s;
  return {
    x: at(P[2 * k - 2] + dx * (d - D[k - 1]) + dy * side, main.x),
    y: at(P[2 * k - 1] + dy * (d - D[k - 1]) - dx * side, main.y),
    dx: at(dx, main.dx),
    dy: at(dy, main.dy),
  };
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
