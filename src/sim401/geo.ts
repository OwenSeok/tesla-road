import raw from './map.json';
import { LINKS, ROAD, SEGS, type RoadId } from './road';

export interface MapData {
  attribution: string;
  line: number[];
  crossings: Record<string, number>;
  /** 급행 본선에서 일반 차로 중심까지 오른쪽으로 떨어진 거리 (100m마다) */
  collector: (number | null)[];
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
