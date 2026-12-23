import * as THREE from 'three';
import { random } from './terrain';

/** 잎 무늬를 입힌 작은 판을 겹쳐 만드는 풀과, 식물을 구간별로 심는 함수 (나무와 덤불은 trees.ts) */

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

/** 높이 1을 기준으로 만든 풀 (심을 때 배율로 키운다) */
export function grassTuft(): Plant[] {
  const tuft = new Cards();
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI;
    tuft.add(new THREE.Vector3(0, 0.42, 0), new THREE.Vector3(Math.cos(a) * 0.6, 0, Math.sin(a) * 0.6), new THREE.Vector3(0, 0.5, 0), new THREE.Vector3(0, 1, 0), 0.95);
  }
  return [{ geometry: tuft.build(), material: leafMaterial(blades()) }];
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
