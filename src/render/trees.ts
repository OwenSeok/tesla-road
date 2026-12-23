import * as THREE from 'three';
import { Tree, TreePreset } from '@dgreenheck/ez-tree';
import type { Spot } from './plants';
import { random } from './terrain';

/**
 * EZ-Tree(MIT)로 만든 나무와 덤불.
 * 한 종류마다 자세한 모양부터 단순한 모양까지 세 단계를 만들고, 카메라와의 거리에 따라 골라 그린다.
 */

type Preset = keyof typeof TreePreset;

interface Kind {
  preset: Preset;
  seed: number;
  /** 잎 색 */
  tint: number;
  /** 잎 크기 배율 */
  leaf?: number;
}

export const PINES: Kind[] = [
  { preset: 'Pine Medium', seed: 13977, tint: 0xb9c4a4 },
  { preset: 'Pine Medium', seed: 4021, tint: 0xa9b898 },
  { preset: 'Pine Large', seed: 771, tint: 0xb4c0a0 },
];
export const BROADLEAVES: Kind[] = [
  { preset: 'Oak Medium', seed: 35729, tint: 0xc8c49a },
  { preset: 'Ash Medium', seed: 36330, tint: 0xc2c494 },
  { preset: 'Oak Medium', seed: 812, tint: 0xbdbb8c },
  { preset: 'Aspen Medium', seed: 2204, tint: 0xb4c07c },
];
export const BUSHES: Kind[] = [
  { preset: 'Bush 1', seed: 45590, tint: 0xc0bd90 },
  { preset: 'Bush 2', seed: 118, tint: 0x7fa07a },
];

/** 단계마다 남기는 잎(판 두 장 한 묶음)과 가지(삼각형)의 최대 개수 */
interface Detail {
  leaves: number;
  wood: number;
}

interface Shape {
  wood: THREE.BufferGeometry;
  leaves: THREE.BufferGeometry;
}

function leafMaterial(map: THREE.Texture): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    map, vertexColors: true, roughness: 0.85, side: THREE.DoubleSide, alphaTest: 0.45,
  });
  m.customProgramCacheKey = () => 'tree-leaf';
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <map_fragment>',
        `vec4 leaf = texture2D(map, vMapUv);
        diffuseColor.rgb *= min(leaf.rgb / max(leaf.a, 0.05), vec3(1.0));
        // 멀어지면 무늬가 뭉개져 잎이 사라지므로 그만큼 진하게 한다
        vec2 texel = vMapUv * vec2(textureSize(map, 0));
        float mip = max(0.0, 0.5 * log2(max(dot(dFdx(texel), dFdx(texel)), dot(dFdy(texel), dFdy(texel)))));
        diffuseColor.a *= leaf.a * (1.0 + mip * 0.3);`,
      )
      // 판의 뒷면도 나무 전체의 둥근 형태를 따라 빛을 받게 한다
      .replace(
        '#include <normal_fragment_begin>',
        'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;',
      );
  };
  return m;
}

/** 잎 묶음을 고르게 솎아 내고, 남은 잎을 그만큼 키운다 */
function thinLeaves(source: THREE.BufferGeometry, keep: number, grow: number, center: THREE.Vector3, size: THREE.Vector3): THREE.BufferGeometry {
  const CLUSTER = 8; // 판 두 장 × 꼭짓점 4개
  const from = source.attributes.position;
  const fromUv = source.attributes.uv;
  const total = Math.floor(from.count / CLUSTER);
  const count = Math.min(total, keep);
  const scale = grow * Math.min(3.2, Math.sqrt(total / count));
  const position = new Float32Array(count * CLUSTER * 3);
  const normal = new Float32Array(count * CLUSTER * 3);
  const color = new Float32Array(count * CLUSTER * 3);
  const uv = new Float32Array(count * CLUSTER * 2);
  const index: number[] = [];
  const base = new THREE.Vector3();
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let c = 0; c < count; c++) {
    const first = Math.floor((c * total) / count) * CLUSTER;
    // 잎이 가지에 붙은 자리 (판 아래쪽 두 점의 가운데)
    base.fromBufferAttribute(from, first + 1).add(v.fromBufferAttribute(from, first + 2)).multiplyScalar(0.5);
    for (let k = 0; k < CLUSTER; k++) {
      const o = c * CLUSTER + k;
      v.fromBufferAttribute(from, first + k).sub(base).multiplyScalar(scale).add(base);
      v.toArray(position, o * 3);
      n.copy(v).sub(center).divide(size);
      const depth = Math.min(1, n.length()); // 0 = 수관 안쪽, 1 = 바깥
      const shade = (0.42 + 0.58 * depth) * (0.8 + 0.2 * Math.max(-1, Math.min(1, n.y)));
      color.fill(shade, o * 3, o * 3 + 3);
      n.y += 0.35;
      n.normalize().toArray(normal, o * 3);
      uv[o * 2] = fromUv.getX(first + k);
      uv[o * 2 + 1] = fromUv.getY(first + k);
    }
    for (const q of [0, 4]) {
      const o = c * CLUSTER + q;
      index.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

/** 굵은 가지가 앞쪽에 있으므로 앞에서부터 잘라 쓴다 */
function thinWood(source: THREE.BufferGeometry, triangles: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) g.setAttribute(name, source.attributes[name]);
  g.setIndex([...source.index!.array.slice(0, triangles * 3)]);
  return g;
}

function grow(kind: Kind, details: Detail[], height: number) {
  const tree = new Tree();
  tree.loadFromJson({ ...structuredClone(TreePreset[kind.preset]), seed: kind.seed } as unknown as Tree['options']);
  const wood = tree.branchesMesh.geometry as THREE.BufferGeometry;
  const leaves = tree.leavesMesh.geometry as THREE.BufferGeometry;
  const bark = tree.branchesMesh.material as THREE.MeshPhongMaterial;
  const leaf = tree.leavesMesh.material as THREE.MeshPhongMaterial;

  // 심을 때 배율이 곧 높이가 되도록 크기를 맞춘다
  leaves.computeBoundingBox();
  const k = height / leaves.boundingBox!.max.y;
  for (const g of [wood, leaves]) g.scale(k, k, k).translate(0, -0.012, 0);
  const box = leaves.boundingBox!;
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);

  const shapes: Shape[] = details.map((d) => ({
    wood: thinWood(wood, d.wood),
    leaves: thinLeaves(leaves, d.leaves, kind.leaf ?? 1, center, size),
  }));
  const map = leaf.map!;
  map.anisotropy = 4;
  const barkMaterial = new THREE.MeshStandardMaterial({ map: bark.map, normalMap: bark.normalMap, color: 0xb8aca0, roughness: 0.95 });
  const leavesMaterial = leafMaterial(map);
  leavesMaterial.color.setHex(kind.tint);
  leaves.dispose();
  bark.dispose();
  leaf.dispose();
  return { shapes, barkMaterial, leavesMaterial };
}

export interface GroveOptions {
  kinds: Kind[];
  spots: Spot[];
  seed: number;
  /** 가까움, 중간, 멂 */
  details: [Detail, Detail, Detail];
  /** 가까움→중간, 중간→멂으로 바뀌는 거리 (m) */
  ranges: [number, number];
  /** 배율 1일 때의 높이 */
  height: number;
}

interface Stand {
  /** 단계별 [가지, 잎] */
  levels: THREE.InstancedMesh[][];
  spots: Spot[];
  matrices: Float32Array;
  colors: Float32Array;
}

/** 이 거리 안에서는 화면 밖 나무도 그림자를 드리울 수 있어 남겨 둔다 */
const SHADOW_RANGE = 95;

export class Grove {
  readonly group = new THREE.Group();
  private stands: Stand[] = [];
  private frustum = new THREE.Frustum();
  private view = new THREE.Matrix4();
  private last = new THREE.Matrix4();
  private ball = new THREE.Sphere();

  constructor(private o: GroveOptions) {
    const rand = random(o.seed);
    const pose = new THREE.Object3D();
    const color = new THREE.Color();
    o.kinds.forEach((kind, k) => {
      const spots = o.spots.filter((_, i) => i % o.kinds.length === k);
      const { shapes, barkMaterial, leavesMaterial } = grow(kind, o.details, o.height);
      const matrices = new Float32Array(spots.length * 16);
      const colors = new Float32Array(spots.length * 3);
      spots.forEach((s, i) => {
        pose.position.copy(s.position);
        pose.rotation.set((rand() - 0.5) * 0.1, rand() * Math.PI * 2, (rand() - 0.5) * 0.1);
        const wide = s.scale * (0.9 + rand() * 0.3);
        pose.scale.set(wide, s.scale, wide);
        pose.updateMatrix();
        pose.matrix.toArray(matrices, i * 16);
        color.setHSL(0.13 + s.tint * 0.1, 0.3, 0.72 + rand() * 0.2).toArray(colors, i * 3);
      });
      const levels = shapes.map((shape, level) =>
        [new THREE.InstancedMesh(shape.wood, barkMaterial, spots.length), new THREE.InstancedMesh(shape.leaves, leavesMaterial, spots.length)].map((m) => {
          m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(spots.length * 3), 3);
          m.instanceColor.setUsage(THREE.DynamicDrawUsage);
          m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          m.frustumCulled = false; // 아래에서 한 그루씩 직접 고른다
          m.castShadow = level < 2;
          m.receiveShadow = true;
          m.count = 0;
          this.group.add(m);
          return m;
        }),
      );
      this.stands.push({ levels, spots, matrices, colors });
    });
  }

  /** 카메라에 보이는 나무만, 거리에 맞는 단계로 그리게 한다 */
  update(camera: THREE.PerspectiveCamera): void {
    camera.updateMatrixWorld();
    this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (this.view.equals(this.last)) return;
    this.last.copy(this.view);
    this.frustum.setFromProjectionMatrix(this.view);
    const [near, middle] = this.o.ranges;
    const eye = camera.position;
    for (const { levels, spots, matrices, colors } of this.stands) {
      const counts = [0, 0, 0];
      for (let i = 0; i < spots.length; i++) {
        const { position: p, scale } = spots[i];
        const distance = Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z);
        this.ball.center.set(p.x, p.y + scale * 0.5, p.z);
        this.ball.radius = scale * 0.85;
        const seen = this.frustum.intersectsSphere(this.ball);
        if (!seen && (distance > SHADOW_RANGE || distance > middle)) continue;
        const level = distance < near && seen ? 0 : distance < middle ? 1 : 2;
        const at = counts[level]++;
        for (const m of levels[level]) {
          const to = m.instanceMatrix.array;
          for (let k = 0; k < 16; k++) to[at * 16 + k] = matrices[i * 16 + k];
          const tint = m.instanceColor!.array;
          for (let k = 0; k < 3; k++) tint[at * 3 + k] = colors[i * 3 + k];
        }
      }
      levels.forEach((meshes, level) => {
        for (const m of meshes) {
          const n = counts[level];
          m.count = n;
          m.visible = n > 0;
          if (!n) continue;
          for (const [attribute, size] of [[m.instanceMatrix, 16], [m.instanceColor!, 3]] as const) {
            attribute.clearUpdateRanges();
            attribute.addUpdateRange(0, n * size);
            attribute.needsUpdate = true;
          }
        }
      });
    }
  }
}
