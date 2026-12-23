import * as THREE from 'three';
import { CONFIG } from '../sim/config';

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

const ROCK = [0x8a6a4e, 0xa8825c, 0xbf9c74, 0x9a7654];
const SCRUB = [0x8a8a52, 0x6f7d45, 0x9a915f];

/**
 * 비탈 표면의 한 점. u는 단면 점 번호 사이의 연속값이라
 * 지형 삼각형과 그 위의 덤불·바위가 같은 표면을 쓴다.
 */
function surface(
  profile: [number, number][],
  seed: number,
  cut: boolean,
  d: number,
  u: number,
): [number, number, number] {
  const i = Math.min(profile.length - 2, Math.floor(u));
  const f = u - i;
  const x = profile[i][0] + (profile[i + 1][0] - profile[i][0]) * f;
  const y = profile[i][1] + (profile[i + 1][1] - profile[i][1]) * f;
  const rough = Math.min(1, Math.max(0, u - 1)); // 도로 바로 옆은 평평하게
  const k = cut && u >= 1 ? exitCut(d) : 1;
  const big = noise(d * 0.03 + seed, u * 1.4) - 0.5;
  const mid = noise(d * 0.11, u * 4 + seed) - 0.5;
  const px = x + rough * (big * 8 + mid * 3);
  const py = y * k + rough * k * (big * 9 + mid * 3.5) * (u > 6 ? 1.8 : 1);
  return [px + curve(d), py, -d];
}

/** 단면을 도로를 따라 이어 붙여 만든 각진 바위 지형 */
function slopeMesh(profile: [number, number][], seed: number, cut: boolean): THREE.Mesh {
  const step = 4;
  const split = 3;
  const rows = Math.ceil((TO - FROM) / step);
  const columns = (profile.length - 1) * split;
  // 오른쪽 비탈과 왼쪽 계곡은 가로 방향이 반대라 면 방향도 뒤집는다
  const rightSide = profile[1][0] > profile[0][0];

  const positions: number[] = [];
  const colors: number[] = [];
  const color = new THREE.Color();
  const rock = ROCK.map((c) => new THREE.Color(c));
  const scrub = SCRUB.map((c) => new THREE.Color(c));
  const rand = random(seed + 11);
  for (let r = 0; r < rows; r++) {
    const d0 = FROM + r * step;
    for (let c = 0; c < columns; c++) {
      const a = surface(profile, seed, cut, d0, c / split);
      const b = surface(profile, seed, cut, d0, (c + 1) / split);
      const e = surface(profile, seed, cut, d0 + step, c / split);
      const f = surface(profile, seed, cut, d0 + step, (c + 1) / split);
      const tris = rightSide ? [a, b, e, b, f, e] : [a, e, b, b, e, f];
      // 색은 넓은 노이즈로 섞어 띠 무늬가 생기지 않게 한다
      const tone = noise(d0 * 0.05 + seed, c * 0.35);
      const green = noise(d0 * 0.018 + seed * 3, c * 0.22);
      const from = Math.floor(tone * 3);
      color.copy(rock[from]).lerp(rock[from + 1], tone * 3 - from);
      const cover = c < split ? 1 : Math.min(1, Math.max(0, (green - 0.45) * 4));
      color.lerp(scrub[Math.floor(rand() * scrub.length)], cover);
      for (let t = 0; t < 6; t += 3) {
        const shade = 0.93 + rand() * 0.14;
        for (let v = 0; v < 3; v++) {
          positions.push(...tris[t + v]);
          colors.push(color.r * shade, color.g * shade, color.b * shade);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(
    g,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }),
  );
  mesh.receiveShadow = true;
  return mesh;
}

/** 비탈에 흩어진 덤불과 바위 */
function scatter(
  profile: [number, number][],
  surfaceSeed: number,
  cut: boolean,
  count: number,
  geometry: THREE.BufferGeometry,
  palette: number[],
  size: [number, number],
  squash: number,
  seed: number,
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(
    geometry,
    new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }),
    count,
  );
  const rand = random(seed);
  const o = new THREE.Object3D();
  const color = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const d = FROM + rand() * (TO - FROM);
    const u = 1.1 + rand() ** 1.6 * (profile.length - 3);
    const [x, y, z] = surface(profile, surfaceSeed, cut, d, u);
    const s = size[0] + rand() ** 3 * (size[1] - size[0]);
    o.position.set(x, y + s * squash * 0.2, z);
    o.rotation.set(rand(), rand() * 6, rand());
    o.scale.set(s, s * squash, s);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
    mesh.setColorAt(i, color.set(palette[Math.floor(rand() * palette.length)]));
  }
  mesh.castShadow = true;
  return mesh;
}

export function buildTerrain(): THREE.Group {
  const group = new THREE.Group();
  const bush = new THREE.IcosahedronGeometry(1, 1);
  group.add(
    slopeMesh(CLIFF, 3, true),
    slopeMesh(VALLEY, 8, false),
    scatter(CLIFF, 3, true, 2600, bush, SCRUB, [0.35, 1.5], 0.7, 21),
    scatter(VALLEY, 8, false, 2000, bush.clone(), [0x6d7a42, 0x87864e, 0x5c6b3a], [0.45, 2], 0.75, 33),
    scatter(CLIFF, 3, true, 700, new THREE.DodecahedronGeometry(1, 0), ROCK, [0.4, 2], 0.7, 57),
  );
  return group;
}
