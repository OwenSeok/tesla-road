import * as THREE from 'three';
import { CONFIG } from '../sim/config';
import { groundMaterial } from './groundMaterial';
import { grassTuft, plant, type Spot } from './plants';
import { BROADLEAVES, BUSHES, Grove, PINES, type GroveOptions } from './trees';

/**
 * 산길 지형. 시뮬레이션의 도로는 1차원(x)이므로, 화면에서만 도로를 구불구불하게 휘어 그린다.
 */

export const FROM = -300;
export const TO = CONFIG.roadLength + 700;

/** 도로 거리 d에서 도로가 옆으로 밀린 양 (m) */
export const curve = (d: number): number => 30 * Math.sin(d / 230) + 11 * Math.sin(d / 92 + 1.3);
export const slope = (d: number): number =>
  (30 / 230) * Math.cos(d / 230) + (11 / 92) * Math.cos(d / 92 + 1.3);
/** 진행 방향(-z)을 도로 접선에 맞추는 y축 회전각 */
export const heading = (d: number): number => -Math.atan(slope(d));

/** z = -d 로 놓인 직선 형상을 도로 곡선에 맞춰 휜다 (형상은 이미 월드 좌표여야 한다) */
export function bend<T extends THREE.BufferGeometry>(g: T): T {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + curve(-p.getZ(i)));
  p.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

/** 시드 고정 난수 (배경이 새로고침마다 같게) */
export function random(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** 부드러운 값 노이즈 (0~1) */
function noise(x: number, y: number): number {
  const hash = (i: number, j: number) => {
    const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return n - Math.floor(n);
  };
  const i = Math.floor(x);
  const j = Math.floor(y);
  const fx = x - i;
  const fy = y - j;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash(i, j) + (hash(i + 1, j) - hash(i, j)) * u;
  const b = hash(i, j + 1) + (hash(i + 1, j + 1) - hash(i, j + 1)) * u;
  return a + (b - a) * v;
}

/** 출구 주변은 램프가 지나가도록 절벽을 깎는다 (0=평지, 1=원래 높이) */
function exitCut(d: number): number {
  let k = 1;
  for (const e of CONFIG.exits) k = Math.min(k, Math.max(0, Math.abs(d - e.x - 30) - 60) / 90);
  return Math.min(1, k);
}

/** 도로 옆 단면: [도로 중심 기준 가로 위치, 높이] */
const CLIFF: [number, number][] = [
  [13.5, -0.1],
  [17, 0.2],
  [20, 6],
  [24, 8],
  [29, 17],
  [38, 22],
  [52, 36],
  [85, 44],
  [160, 58],
];
const VALLEY: [number, number][] = [
  [-6.3, -0.1],
  [-9, -0.6],
  [-15, -7],
  [-28, -17],
  [-48, -27],
  [-80, -30],
  [-125, -12],
  [-175, 24],
  [-290, 46],
];

interface Side {
  profile: [number, number][];
  seed: number;
  /** 출구 옆을 깎는지 */
  cut: boolean;
  /** 도로에서 멀어지는 방향 */
  out: 1 | -1;
}
const RIGHT: Side = { profile: CLIFF, seed: 3, cut: true, out: 1 };
const LEFT: Side = { profile: VALLEY, seed: 8, cut: false, out: -1 };

const smooth = (from: number, to: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** 단면 점들을 부드럽게 잇는 곡선 */
function section(p: [number, number][], u: number): [number, number] {
  const i = Math.min(p.length - 2, Math.floor(u));
  const f = u - i;
  const at = (k: number) => p[Math.min(p.length - 1, Math.max(0, k))];
  const spline = (c: 0 | 1) => {
    const [q0, q1, q2, q3] = [at(i - 1)[c], at(i)[c], at(i + 1)[c], at(i + 2)[c]];
    return q1 + 0.5 * f * (q2 - q0 + f * (2 * q0 - 5 * q1 + 4 * q2 - q3 + f * (3 * (q1 - q2) + q3 - q0)));
  };
  return [spline(0), spline(1)];
}

/**
 * 비탈 표면의 한 점. u는 단면 점 번호 사이의 연속값이라
 * 지형과 그 위의 식물, 바위가 같은 표면을 쓴다.
 */
function surface(side: Side, d: number, u: number): THREE.Vector3 {
  const { profile, seed, cut, out } = side;
  const [x, y] = section(profile, u);
  const s = Math.abs(x - profile[0][0]) + Math.abs(y) * 0.8; // 도로 가장자리부터 비탈을 따라 잰 거리
  const rough = smooth(2.5, 16, s);
  const big = noise(d * 0.017 + seed, s * 0.022) - 0.5;
  const mid = noise(d * 0.055 + seed * 2, s * 0.07) - 0.5;
  const small = noise(d * 0.17, s * 0.2 + seed) - 0.5;
  const tiny = noise(d * 0.5 + seed, s * 0.55) - 0.5;
  const ridge = 0.5 - Math.abs(noise(d * 0.035 + seed * 5, s * 0.03) - 0.5) * 2;
  const far = 1 + smooth(60, 200, s) * 1.6;
  const push = rough * (big * 11 + ridge * 5 + mid * 5 + small * 2 + tiny * 0.8);
  const lift = rough * far * (big * 12 + ridge * 7 + mid * 5 + small * 1.7 + tiny * 0.6);
  const k = cut ? exitCut(d) : 1;
  // 도로 쪽으로는 많이 튀어나오지 않게 한다
  const px = x + out * Math.max(-1.5, push * k);
  const py = -0.12 + (y + 0.12 + lift) * k;
  return new THREE.Vector3(px + curve(d), py, -d);
}

function slopeMesh(side: Side): THREE.Mesh {
  const step = 2.5;
  const split = 7;
  const rows = Math.ceil((TO - FROM) / step);
  const columns = (side.profile.length - 1) * split;
  const positions: number[] = [];
  const index: number[] = [];
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= columns; c++) positions.push(...surface(side, FROM + r * step, c / split).toArray());
  }
  const w = columns + 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const i = r * w + c;
      if (side.out > 0) index.push(i, i + 1, i + w, i + 1, i + w + 1, i + w);
      else index.push(i, i + w, i + 1, i + 1, i + w, i + w + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, groundMaterial());
  mesh.receiveShadow = true;
  return mesh;
}

/** 심을 자리를 고른다. flat = 허용하는 최소 평평함 (1 = 완전한 평지) */
function spots(
  side: Side,
  count: number,
  range: [number, number],
  size: [number, number],
  flat: number,
  seed: number,
): Spot[] {
  const rand = random(seed);
  const list: Spot[] = [];
  for (let tries = 0; list.length < count && tries < count * 6; tries++) {
    const d = FROM + rand() * (TO - FROM);
    const u = range[0] + rand() * (range[1] - range[0]);
    // 식물은 고르게 퍼지지 않고 무리를 짓는다
    if (noise(d * 0.028 + seed, u * 1.3) < 0.28 + rand() * 0.45) continue;
    const position = surface(side, d, u);
    if (side.cut && exitCut(d) < 1 && position.x - curve(d) < 34) continue; // 출구 램프 자리
    const along = surface(side, d + 1.5, u).sub(position);
    const across = surface(side, d, u + 0.08).sub(position);
    if (Math.abs(across.cross(along).normalize().y) < flat) continue;
    list.push({ d, position, scale: size[0] + rand() ** 2 * (size[1] - size[0]), tint: rand() });
  }
  return list;
}

function boulders(side: Side, count: number, seed: number): THREE.Group {
  const rock = new THREE.IcosahedronGeometry(0.5, 3);
  const p = rock.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const k = 0.62 + noise(x * 3 + 9, y * 3 + z * 2.3 + 4) * 0.6 + noise(x * 8 + 3, z * 8 + y * 5) * 0.16;
    p.setXYZ(i, x * k, y * k * 0.72 + 0.08, z * k);
  }
  rock.computeVertexNormals();
  return plant(
    [{ geometry: rock, material: groundMaterial(0.25) }],
    spots(side, count, [1, side.profile.length - 2.5], [0.5, 3.6], 0.3, seed),
    seed,
    true,
  );
}

export interface Terrain {
  group: THREE.Group;
  /** 카메라가 움직일 때마다 불러 나무의 자세한 정도를 맞춘다 */
  update(camera: THREE.PerspectiveCamera): void;
}

export function buildTerrain(): Terrain {
  const group = new THREE.Group();
  const trees = {
    details: [{ leaves: 2600, wood: 6000 }, { leaves: 420, wood: 420 }, { leaves: 60, wood: 90 }],
    ranges: [48, 135],
    height: 1,
  } satisfies Partial<GroveOptions>;
  const groves = [
    new Grove({
      ...trees, kinds: BROADLEAVES, seed: 1,
      spots: [...spots(RIGHT, 420, [3.4, 8], [4, 10], 0.5, 21), ...spots(LEFT, 1000, [1.8, 8], [5, 12], 0.6, 33)],
    }),
    new Grove({
      ...trees, kinds: PINES, seed: 2,
      spots: [...spots(RIGHT, 420, [3.6, 8], [7, 17], 0.45, 44), ...spots(LEFT, 800, [2.2, 8], [7, 17], 0.55, 45)],
    }),
    new Grove({
      kinds: BUSHES, seed: 3, height: 0.8,
      details: [{ leaves: 700, wood: 900 }, { leaves: 150, wood: 120 }, { leaves: 26, wood: 0 }],
      ranges: [32, 90],
      spots: [...spots(RIGHT, 2600, [1, 7], [0.6, 2.6], 0.22, 51), ...spots(LEFT, 2400, [0.9, 7], [0.8, 3], 0.4, 52)],
    }),
  ];
  group.add(
    slopeMesh(RIGHT),
    slopeMesh(LEFT),
    ...groves.map((g) => g.group),
    plant(grassTuft(), [...spots(RIGHT, 4200, [0.25, 3], [0.4, 1.1], 0.4, 61), ...spots(LEFT, 5200, [0.15, 3], [0.4, 1.2], 0.45, 62)], 4, false),
    boulders(RIGHT, 520, 71),
    boulders(LEFT, 300, 72),
  );
  return { group, update: (camera) => groves.forEach((g) => g.update(camera)) };
}
