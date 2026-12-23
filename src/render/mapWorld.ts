import { CONFIG } from '../sim/config';
import { rampX } from './scene3d';
import { curve, random } from './terrain';

/**
 * 지도 배경 데이터 (가상의 동네). 좌표는 미터이고 y = -도로거리 라서 위쪽이 진행 방향이다.
 * 고속도로와 출구 램프는 3D 화면과 같은 곡선을 쓴다.
 */

export interface Area {
  kind: 'water' | 'park';
  name: string;
  x: number;
  y: number;
  path: Path2D;
  contains: (x: number, y: number) => boolean;
}
export interface Label {
  text: string;
  x: number;
  y: number;
  /** 길 이름은 길 방향으로 눕힌다. 지명은 null */
  angle: number | null;
}
interface Chunk {
  x: number;
  y: number;
  minor: Path2D;
  major: Path2D;
}
export interface MapWorld {
  chunks: Chunk[];
  areas: Area[];
  highway: Path2D;
  ramps: Path2D;
  labels: Label[];
}

export const CENTER = 3.6; // 가운데 차선의 가로 위치 (3D와 동일)
const FRONTAGE = 52; // 고속도로와 나란한 옆길까지의 거리
const FROM = -1400;
const TO = 4000;
const CHUNK = 650;

export const roadX = (d: number, lateral = CENTER): number => curve(d) + lateral;

/** 출구 램프: 옆길과 만나는 곳까지. along = 램프 시작(출구 20m 전)부터의 거리 */
export const RAMP_LENGTH = Math.sqrt((FRONTAGE + CENTER - 10) * 620);
export const rampPoint = (exitX: number, along: number): [number, number] => {
  const d = exitX - 20 + along;
  return [roadX(d, rampX(along)), -d];
};
/** 램프가 끝난 뒤 이어지는 출구 앞 도로 */
export const exitRoad = (exitX: number, t: number): [number, number] => {
  const [x, y] = rampPoint(exitX, RAMP_LENGTH);
  return [x + t, y - 55 * (1 - Math.exp(-t / 110)) + 18 * Math.sin(t / 260)];
};

function area(kind: Area['kind'], name: string, x: number, d: number, rx: number, ry: number, seed: number): Area {
  const r = (t: number) =>
    1 + 0.16 * Math.sin(2 * t + seed) + 0.1 * Math.sin(3 * t + seed * 2) + 0.05 * Math.sin(8 * t + seed * 3);
  const path = new Path2D();
  for (let i = 0; i < 96; i++) {
    const t = (i / 96) * Math.PI * 2;
    path.lineTo(x + Math.cos(t) * r(t) * rx, -d + Math.sin(t) * r(t) * ry);
  }
  path.closePath();
  return {
    kind,
    name,
    x,
    y: -d,
    path,
    contains: (px, py) => {
      const u = (px - x) / rx;
      const v = (py + d) / ry;
      return Math.hypot(u, v) < r(Math.atan2(v, u));
    },
  };
}

const STREETS = ['솔숲로', '계곡길', '전망로', '바람재길', '능선로', '호수로', '은행나무길', '새벽로', '느티나무길', '돌담길'];
const PLACES: [string, number, number][] = [
  ['산내마을', 330, 420],
  ['솔밭동', -330, 760],
  ['새벽마을', 340, 1120],
  ['별빛동', -340, 1980],
  ['고개마을', 360, 2280],
  ['윗마을', -420, 2760],
  ['달못마을', 900, 760],
];

function build(): MapWorld {
  const areas = [
    area('water', '푸른 호수', -1150, 1380, 680, 600, 0.6),
    area('water', '달못', 1500, 250, 430, 270, 2.1),
    area('water', '', -1000, -650, 560, 320, 4),
    area('park', '솔숲', -400, 330, 210, 180, 1.2),
    area('park', '바람재 공원', 610, 1720, 330, 260, 3.3),
    area('park', '능선 공원', 520, -190, 270, 200, 5),
    area('park', '산내숲', -760, 2480, 400, 290, 0.2),
    area('park', '구름산', 1550, 2650, 620, 420, 2.6),
  ];
  const rnd = random(4242);
  const chunks = new Map<string, Chunk>();
  const chunkAt = (x: number, y: number): Chunk => {
    const i = Math.floor(x / CHUNK);
    const j = Math.floor(y / CHUNK);
    const key = `${i},${j}`;
    let c = chunks.get(key);
    if (!c) {
      c = { x: (i + 0.5) * CHUNK, y: (j + 0.5) * CHUNK, minor: new Path2D(), major: new Path2D() };
      chunks.set(key, c);
    }
    return c;
  };
  const labels: Label[] = PLACES.map(([text, x, d]) => ({ text, x, y: -d, angle: null }));
  for (const a of areas) if (a.name) labels.push({ text: a.name, x: a.x, y: a.y, angle: null });

  // 도로 왼쪽과 오른쪽 동네의 격자를 서로 다른 각도로 휘어 놓는다
  for (const side of [-1, 1]) {
    const tilt = side < 0 ? -0.24 : 0.16;
    const point = (i: number, j: number): [number, number] => {
      const u = i * 74;
      const v = j * 58;
      const x = u + 46 * Math.sin(v / 310 + side) + 18 * Math.sin(v / 120 + u / 400);
      const y = v + 40 * Math.sin(u / 280 + side * 2) + 14 * Math.sin(u / 110 + v / 500);
      return [x * Math.cos(tilt) - y * Math.sin(tilt), x * Math.sin(tilt) + y * Math.cos(tilt) - 1200];
    };
    /** 옆길 바깥으로 얼마나 떨어져 있는지 (음수면 고속도로 쪽) */
    const outside = ([x, y]: [number, number]) => side * (x - roadX(-y)) - FRONTAGE;
    const add = (i: number, j: number, di: number, dj: number, major: boolean) => {
      let a = point(i, j);
      let b = point(i + di, j + dj);
      const oa = outside(a);
      const ob = outside(b);
      const mx = (a[0] + b[0]) / 2;
      const my = (a[1] + b[1]) / 2;
      const within = areas.find((s) => s.contains(mx, my));
      const dense = Math.sin(mx / 310) + Math.sin(my / 270 + 1) + Math.sin((mx + my) / 420) > -1.7;
      const keep = major || (dense && rnd() > 0.13);
      if ((oa < 0 && ob < 0) || Math.max(oa, ob) > 2700 || -my < FROM || -my > TO) return;
      if (areas.some((s) => s.kind === 'water' && (s.contains(...a) || s.contains(...b)))) return;
      if ( (within && !major) || !keep) return;
      if (oa < 0 || ob < 0) {
        const t = oa / (oa - ob);
        const cut: [number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        if (oa < 0) a = cut;
        else b = cut;
      }
      const path = chunkAt(mx, my)[major ? 'major' : 'minor'];
      path.moveTo(...a);
      path.lineTo(...b);
      if (major && (di ? i : j) % 5 === 2 && !within) {
        const n = Math.abs((di ? (j / 6) * 2 + 1 : (i / 5) * 2) + side * 2 + 40);
        labels.push({ text: STREETS[n % STREETS.length], x: mx, y: my, angle: Math.atan2(b[1] - a[1], b[0] - a[0]) });
      }
    };
    for (let i = -54; i <= 54; i++) {
      for (let j = -66; j <= 66; j++) {
        add(i, j, 1, 0, j % 6 === 0);
        add(i, j, 0, 1, i % 5 === 0);
      }
    }
    for (let d = FROM; d < TO; d += 20) {
      const path = chunkAt(roadX(d), -d).minor;
      path.moveTo(roadX(d) + side * FRONTAGE, -d);
      path.lineTo(roadX(d + 20) + side * FRONTAGE, -d - 20);
    }
  }

  const highway = new Path2D();
  for (let d = FROM; d <= TO; d += 12) highway.lineTo(roadX(d), -d);
  const ramps = new Path2D();
  for (const e of CONFIG.exits) {
    ramps.moveTo(...rampPoint(e.x, 0));
    for (let s = 8; s <= RAMP_LENGTH; s += 8) ramps.lineTo(...rampPoint(e.x, s));
    for (let t = 0; t <= 2600; t += 20) ramps.lineTo(...exitRoad(e.x, t));
  }
  return { chunks: [...chunks.values()], areas, highway, ramps, labels };
}

let cached: MapWorld | null = null;
export const mapWorld = (): MapWorld => (cached ??= build());
export { CHUNK };
