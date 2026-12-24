/**
 * 401 동쪽 방향, Hwy 427 → Yonge St.
 * 차로 수, 갈라지고 합쳐지는 위치, 급행·일반 연결로는 OpenStreetMap(2026-12)의 실제 구조를 따른다.
 * x는 Hwy 427 교차점으로부터 급행 본선을 따라 잰 거리(m).
 *
 * 도로(road)마다 차로 칸(slot)이 있고, 칸마다 열려 있는 구간(Seg)이 있다. 칸 번호는 왼쪽부터 센다.
 *   M = 갈라지기 전 본선, E = 급행, C = 일반, EC·CE = 급행 ↔ 일반 연결로, R0~ = 진입로 (RAMPS 순서)
 */
export type RoadId = 'M' | 'E' | 'C' | 'EC1' | 'CE1' | 'EC2' | 'CE2' | `R${number}`;
export const isRamp = (road: RoadId): road is `R${number}` => road[0] === 'R';

export const ROAD = { length: 18400, split: 3933, limit: 100 / 3.6 };

/** 차로가 끝나는 방식: merge = 옆으로 합류, exit = 나가는 전용 차로, jump = 다른 도로로 이어짐, end = 끝까지 */
type End = 'merge' | 'exit' | 'jump' | 'end';
export interface Seg {
  road: RoadId;
  slot: number;
  from: number;
  to: number;
  end: End;
  /** 이 차로를 벗어나야 할 때 옮길 방향 */
  dir: 1 | -1;
  /** jump일 때 이어지는 차로 */
  next?: [RoadId, number];
  /** 진입로의 제한 속도 (m/s) */
  limit?: number;
}
const s = (road: RoadId, slot: number, from: number, to: number, end: End, dir: 1 | -1 = -1, next?: [RoadId, number]): Seg => ({ road, slot, from, to, end, dir, next });
const SP = ROAD.split;
const END = ROAD.length;

export const SEGS: Seg[] = [
  // 본선: 4차로 → Hwy 427 합류 뒤 7 → 6 → 5차로
  ...[0, 1, 2].map((k) => s('M', k, 0, SP, 'jump', 1, ['E', k])),
  s('M', 3, 0, SP, 'jump', -1, ['C', 1]),
  s('M', 4, 775, 1025, 'merge'),
  s('M', 4, 1292, SP, 'jump', -1, ['C', 2]),
  s('M', 5, 1292, 2267, 'exit'),
  s('M', 6, 1292, 1542, 'merge'),
  s('M', 5, 2865, 3400, 'merge'),
  s('M', 5, 3415, 3660, 'merge'),
  // 급행
  ...[0, 1, 2].map((k) => s('E', k, SP, END, 'end')),
  s('E', 3, 4984, 7135, 'exit'),
  s('E', 4, 4984, 5334, 'merge'),
  s('E', 3, 8678, 8919, 'jump', -1, ['EC1', 1]),
  s('E', 3, 9568, 13757, 'jump', -1, ['EC2', 1]),
  s('E', 4, 9568, 9900, 'merge'),
  s('E', 3, 14338, 14617, 'merge'),
  // 지도에는 17938~18168m(다리)만 3차로로 적혀 있다. 앞뒤가 4차로이고 그 사이에 드나드는 길이 없어 표기 오류로 보고 4차로로 잇는다
  s('E', 3, 17253, END, 'end'),
  s('E', 4, 17253, 17553, 'merge'),
  // 일반 (왼쪽 칸 0, 1은 급행에서 오거나 급행으로 가는 차로)
  s('C', 1, SP, 8950, 'jump', 1, ['CE1', 0]),
  s('C', 2, SP, END, 'end'),
  s('C', 3, 4466, 4654, 'exit'),
  s('C', 3, 5007, 13112, 'exit'),
  s('C', 4, 5007, 5257, 'merge'),
  s('C', 4, 5431, 5981, 'exit'),
  s('C', 5, 5431, 5681, 'merge'),
  s('C', 4, 6457, 7090, 'exit'),
  s('C', 5, 6813, 7063, 'merge'),
  s('C', 4, 8549, 10553, 'exit'),
  s('C', 5, 8549, 8799, 'merge'),
  s('C', 0, 9627, 9953, 'merge', 1),
  s('C', 1, 9627, END, 'end'),
  s('C', 4, 11106, 11356, 'merge'),
  s('C', 4, 11447, 11705, 'merge'),
  s('C', 4, 12218, 12500, 'exit'),
  s('C', 0, 14397, 17018, 'jump', 1, ['CE2', 0]),
  s('C', 3, 14575, 14892, 'merge'),
  s('C', 3, 15519, END, 'end'),
  s('C', 4, 15519, 15927, 'exit'),
  s('C', 4, 16259, 16509, 'merge'),
  s('C', 4, 16532, 17537, 'exit'),
  s('C', 4, 18302, END, 'end'),
  // 연결로
  s('EC1', 0, 8919, 9627, 'jump', 1, ['C', 0]),
  s('EC1', 1, 8919, 9627, 'jump', -1, ['C', 1]),
  s('CE1', 0, 8950, 9568, 'jump', 1, ['E', 3]),
  s('CE1', 1, 8950, 9568, 'jump', -1, ['E', 4]),
  s('EC2', 0, 13757, 14397, 'jump', 1, ['C', 0]),
  s('EC2', 1, 13757, 14250, 'merge'),
  s('CE2', 0, 17018, 17253, 'jump', 1, ['E', 3]),
  s('CE2', 1, 17018, 17253, 'jump', -1, ['E', 4]),
];

/** 갈라지는 곳: only = 그쪽으로만 가는 차로, opt = 곧장 갈 수도 있는 차로 */
export interface Off {
  road: RoadId;
  x: number;
  slots: number[];
  /** 나가는 나들목 번호 또는 연결로 */
  exit?: number;
  link?: RoadId;
}

export interface Portal {
  road: RoadId;
  x: number;
  slots: number[];
  /** 진입로를 달리는 속도와 초입에 들어서는 속도 (m/s) */
  v: number;
  start: number;
  /** 진입로의 실제 길이(m)와 차로 수. 끝(x)에서 slots로 이어진다 */
  length: number;
  lanes: number;
  /** 두 진입로 중 이쪽으로 들어오는 비율 */
  share: number;
}
export interface Interchange {
  name: string;
  x: number;
  /** 러시아워 교통량 (대/시, 가정값): 나가는 차와 들어오는 차 */
  off: number;
  on: number;
  offs: { road: RoadId; x: number; slots: number[] }[];
  ons: Portal[];
}
/** 일반 도로에서는 50km/h로 꺾어 들어와 72km/h까지, 다른 고속도로에서는 90km/h로 온다 (가정값) */
const on = (road: RoadId, x: number, slots: number[], length: number, share = 1, v = 20): Portal => ({ road, x, slots, share, v, start: v > 20 ? v : 14, length, lanes: slots.length });

/**
 * 나들목별 교통량은 공개 자료를 찾지 못해 정한 가정값이다. 다만 합계는 공개된 값에 맞춘다:
 * Weston~Hwy 400 하루 424,600대(2021), Yonge 부근 360,300대(2019)의 절반 × 첨두시간 약 7%, Dixon Rd는 Keele St의 약 70%(1997).
 */
export const START_FLOW = 5600;
export const INTERCHANGES: Interchange[] = [
  { name: 'Hwy 427', x: 0, off: 0, on: 3200, offs: [], ons: [on('M', 775, [4], 1288, 0.12), on('M', 1292, [4, 5, 6], 1266, 0.88, 25)] },
  { name: 'Dixon Rd', x: 2700, off: 500, on: 900, offs: [{ road: 'M', x: 2267, slots: [5] }], ons: [on('M', 2865, [5], 496, 0.7), on('M', 3415, [5], 717, 0.3)] },
  { name: 'Hwy 409', x: 4463, off: 0, on: 3800, offs: [], ons: [on('E', 4984, [3, 4], 386, 0.5, 25), on('C', 5007, [3, 4], 400, 0.5, 25)] },
  { name: 'Islington Ave', x: 5066, off: 300, on: 900, offs: [{ road: 'C', x: 4654, slots: [3] }], ons: [on('C', 5431, [4, 5], 414)] },
  { name: 'Weston Rd', x: 6446, off: 500, on: 1000, offs: [{ road: 'C', x: 5981, slots: [4] }], ons: [on('C', 6457, [4], 378, 0.6), on('C', 6813, [5], 422, 0.4)] },
  { name: 'Hwy 400', x: 7841, off: 3200, on: 2900, offs: [{ road: 'E', x: 7135, slots: [3] }, { road: 'C', x: 7090, slots: [4] }], ons: [on('C', 8549, [4, 5], 1155, 1, 25)] },
  { name: 'Keele St', x: 10986, off: 900, on: 900, offs: [{ road: 'C', x: 10553, slots: [3, 4] }], ons: [on('C', 11106, [4], 458, 0.5), on('C', 11447, [4], 494, 0.5)] },
  { name: 'Dufferin St', x: 12960, off: 1200, on: 0, offs: [{ road: 'C', x: 12500, slots: [3, 4] }], ons: [] },
  { name: 'Allen Rd', x: 13720, off: 1900, on: 2000, offs: [{ road: 'C', x: 13112, slots: [2, 3] }], ons: [on('E', 14338, [3], 772, 0.45), on('C', 14575, [3], 947, 0.55)] },
  { name: 'Bathurst St', x: 15135, off: 0, on: 700, offs: [], ons: [{ ...on('C', 15519, [3, 4], 437), lanes: 1 }] },
  { name: 'Avenue Rd', x: 16258, off: 700, on: 900, offs: [{ road: 'C', x: 15927, slots: [3, 4] }], ons: [on('C', 16259, [4], 276, 0.5), on('C', 16532, [4], 671, 0.5)] },
  { name: 'Yonge St', x: 17960, off: 1400, on: 500, offs: [{ road: 'C', x: 17537, slots: [3, 4] }], ons: [on('C', 18302, [4], 355)] },
];

/** 진입로. 401과 같은 x를 거꾸로 이어서 쓴다: 초입이 x - length, 끝이 x */
export const RAMPS: Portal[] = INTERCHANGES.flatMap((it) => it.ons);
RAMPS.forEach((p, i) => {
  for (let k = 0; k < p.lanes; k++) SEGS.push({ ...s(`R${i}`, k, p.x - p.length, p.x, 'jump', -1, [p.road, p.slots[k]]), limit: p.v });
});

export const LINKS: Off[] = [
  { road: 'E', x: 8919, slots: [2, 3], link: 'EC1' },
  { road: 'C', x: 8950, slots: [1, 2], link: 'CE1' },
  { road: 'E', x: 13757, slots: [2, 3], link: 'EC2' },
  { road: 'C', x: 17018, slots: [0, 1], link: 'CE2' },
];
export const OFFS: Off[] = [...INTERCHANGES.flatMap((it, exit) => it.offs.map((o) => ({ ...o, exit }))), ...LINKS];
