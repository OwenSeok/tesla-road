import * as THREE from 'three';
import { random } from './terrain';

/** 잎 무늬를 입힌 작은 판을 여러 장 겹쳐 만드는 나무, 덤불, 풀 */

export interface Plant {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
}
export interface Spot {
  d: number;
  position: THREE.Vector3;
  scale: number;
  tint: number;
}

function sprite(draw: (c: CanvasRenderingContext2D, rand: () => number) => void, seed: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  draw(canvas.getContext('2d')!, random(seed));
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** 가지 끝의 잎 뭉치 */
const leaves = () =>
  sprite((c, rand) => {
    for (let i = 0; i < 230; i++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * 108;
      const light = 26 + rand() * 24;
      c.fillStyle = `hsl(${66 + rand() * 24} ${24 + rand() * 16}% ${light}%)`;
      c.beginPath();
      c.ellipse(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 6 + rand() * 7, 3 + rand() * 3, rand() * Math.PI, 0, Math.PI * 2);
      c.fill();
    }
  }, 5);

/** 아래로 처진 침엽수 가지 */
const needles = () =>
  sprite((c, rand) => {
    c.lineCap = 'round';
    for (let i = 0; i < 620; i++) {
      const t = rand();
      const x = 128 + (rand() < 0.5 ? -1 : 1) * t * 112;
      const y = 70 + t * 70 + rand() * 30;
      c.strokeStyle = `hsl(${96 + rand() * 28} ${22 + rand() * 16}% ${17 + rand() * 20}%)`;
      c.lineWidth = 2.5;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + (rand() - 0.5) * 34, y + 14 + rand() * 40 * (1.1 - t));
      c.stroke();
    }
  }, 9);

const blades = () =>
  sprite((c, rand) => {
    c.lineCap = 'round';
    for (let i = 0; i < 120; i++) {
      const x = 40 + rand() * 176;
      const h = 90 + rand() * 150;
      c.strokeStyle = `hsl(${46 + rand() * 24} ${32 + rand() * 18}% ${34 + rand() * 28}%)`;
      c.lineWidth = 2.5 + rand() * 2;
      c.beginPath();
      c.moveTo(x, 256);
      c.quadraticCurveTo(x, 256 - h * 0.6, x + (rand() - 0.5) * 90, 256 - h);
      c.stroke();
    }
  }, 13);

function leafMaterial(map: THREE.Texture): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    map, vertexColors: true, roughness: 0.9, side: THREE.DoubleSide, alphaTest: 0.42,
  });
  m.customProgramCacheKey = () => 'leaf';
  // 판의 뒷면도 나무 전체의 둥근 형태를 따라 빛을 받게 한다
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;',
    );
  };
  return m;
}

class Cards {
  private p: number[] = [];
  private n: number[] = [];
  private uv: number[] = [];
  private c: number[] = [];
  private i: number[] = [];

  /** 중심, 가로/세로 반축, 빛을 받는 방향, 밝기 */
  add(at: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, normal: THREE.Vector3, shade: number): void {
    const k = this.p.length / 3;
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      this.p.push(at.x + right.x * x + up.x * y, at.y + right.y * x + up.y * y, at.z + right.z * x + up.z * y);
      this.n.push(normal.x, normal.y, normal.z);
      this.uv.push((x + 1) / 2, (y + 1) / 2);
      this.c.push(shade, shade, shade);
    }
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    return g;
  }
}

/** 둥근 수관. blobs = [x, y, z, 반지름] */
function crown(blobs: number[][], perBlob: number, size: number, seed: number): THREE.BufferGeometry {
  const rand = random(seed);
  const cards = new Cards();
  const v = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  for (const [x, y, z, r] of blobs) {
    for (let i = 0; i < perBlob; i++) {
      v.set(rand() - 0.5, rand() - 0.42, rand() - 0.5).normalize();
      const depth = 0.55 + rand() * 0.45;
      const normal = v.clone().setY(v.y + 0.35).normalize();
      right.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).cross(v).normalize();
      up.crossVectors(v, right).normalize();
      const s = size * r * (0.75 + rand() * 0.5);
      const shade = (0.4 + 0.6 * depth) * (0.62 + 0.38 * Math.max(0, v.y + 0.5));
      cards.add(new THREE.Vector3(x, y, z).addScaledVector(v, r * depth), right.multiplyScalar(s), up.multiplyScalar(s), normal, shade);
    }
  }
  return cards.build();
}

function pineCrown(): THREE.BufferGeometry {
  const rand = random(77);
  const cards = new Cards();
  for (let layer = 0; layer < 9; layer++) {
    const t = layer / 8;
    const reach = 0.26 * (1 - t) + 0.035;
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + layer * 0.7 + rand() * 0.4;
      const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      const side = new THREE.Vector3(-out.z, 0, out.x);
      const at = out.clone().multiplyScalar(reach * 0.55).setY(0.2 + t * 0.74);
      const up = out.clone().multiplyScalar(-reach * 0.6).setY(reach * 0.42 + 0.02);
      cards.add(at, side.multiplyScalar(reach * 0.85), up, out.clone().setY(0.5).normalize(), 0.7 + t * 0.3);
    }
  }
  return cards.build();
}

function trunk(height: number, radius: number): Plant {
  const geometry = new THREE.CylinderGeometry(radius * 0.45, radius, height, 7, 3);
  geometry.translate(0, height / 2 - 0.03, 0);
  return { geometry, material: new THREE.MeshStandardMaterial({ color: 0x5b4a3b, roughness: 1 }) };
}

/** 높이 1을 기준으로 만든 식물들 (심을 때 배율로 키운다) */
export function plantKinds(): Record<'oak' | 'pine' | 'bush' | 'grass', Plant[]> {
  const leaf = leafMaterial(leaves());
  const tuft = new Cards();
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI;
    tuft.add(new THREE.Vector3(0, 0.42, 0), new THREE.Vector3(Math.cos(a) * 0.6, 0, Math.sin(a) * 0.6), new THREE.Vector3(0, 0.5, 0), new THREE.Vector3(0, 1, 0), 0.95);
  }
  return {
    oak: [
      trunk(0.6, 0.045),
      {
        geometry: crown(
          [[0, 0.68, 0, 0.3], [0.24, 0.56, 0.06, 0.2], [-0.23, 0.58, -0.08, 0.21], [0.03, 0.55, 0.25, 0.19], [-0.05, 0.57, -0.25, 0.19]],
          64, 0.27, 3,
        ),
        material: leaf,
      },
    ],
    pine: [trunk(0.8, 0.028), { geometry: pineCrown(), material: leafMaterial(needles()) }],
    bush: [{ geometry: crown([[0, 0.3, 0, 0.42], [0.35, 0.2, 0.15, 0.3], [-0.3, 0.2, -0.2, 0.32]], 30, 0.34, 8), material: leaf }],
    grass: [{ geometry: tuft.build(), material: leafMaterial(blades()) }],
  };
}

const CHUNK = 170;

/** 구간별로 나눠 심어 화면 밖 식물은 그리지 않게 한다 */
export function plant(parts: Plant[], spots: Spot[], seed: number, shadow: boolean): THREE.Group {
  const group = new THREE.Group();
  const chunks = new Map<number, Spot[]>();
  for (const s of spots) {
    const k = Math.floor(s.d / CHUNK);
    chunks.set(k, [...(chunks.get(k) ?? []), s]);
  }
  const rand = random(seed);
  const o = new THREE.Object3D();
  const color = new THREE.Color();
  for (const list of chunks.values()) {
    const meshes = parts.map((p) => new THREE.InstancedMesh(p.geometry, p.material, list.length));
    list.forEach((s, i) => {
      o.position.copy(s.position);
      o.rotation.set((rand() - 0.5) * 0.14, rand() * Math.PI * 2, (rand() - 0.5) * 0.14);
      const wide = s.scale * (0.85 + rand() * 0.35);
      o.scale.set(wide, s.scale, wide);
      o.updateMatrix();
      color.setHSL(0.13 + s.tint * 0.1, 0.32, 0.74 + rand() * 0.16);
      for (const m of meshes) {
        m.setMatrixAt(i, o.matrix);
        m.setColorAt(i, color);
      }
    });
    for (const m of meshes) {
      m.castShadow = shadow;
      m.receiveShadow = true;
      group.add(m);
    }
  }
  return group;
}
