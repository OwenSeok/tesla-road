import * as THREE from 'three';

/**
 * Model 3 / Model Y 비율을 본떠 코드로 만든 차량 (+z가 뒤, -z가 앞, 원점은 차 중앙 바닥).
 * public/models에 glb 파일이 있으면 carAssets가 읽어 와 이 형태 대신 사용한다.
 */

export type Variant = 'model3' | 'modely';

interface Spec {
  length: number;
  width: number;
  wheel: number;
  /** [앞→뒤 위치(0~1), 바닥 높이, 어깨선 높이, 폭 비율] */
  body: [number, number, number, number][];
  /** [앞→뒤 위치(0~1), 유리 윗선 높이, 폭 비율] */
  cabin: [number, number, number][];
}

export const SPECS: Record<Variant, Spec> = {
  model3: {
    length: 4.72,
    width: 1.86,
    wheel: 0.34,
    body: [
      [0, 0.38, 0.56, 0.7],
      [0.03, 0.28, 0.66, 0.86],
      [0.1, 0.26, 0.75, 0.96],
      [0.25, 0.25, 0.89, 1],
      [0.5, 0.25, 0.94, 1],
      [0.75, 0.25, 0.99, 1],
      [0.9, 0.3, 1.05, 0.95],
      [0.97, 0.36, 1.08, 0.88],
      [1, 0.46, 0.98, 0.76],
    ],
    cabin: [
      [0.27, 0.9, 0.86],
      [0.36, 1.21, 0.8],
      [0.45, 1.41, 0.72],
      [0.56, 1.44, 0.7],
      [0.68, 1.37, 0.7],
      [0.8, 1.21, 0.74],
      [0.89, 1.05, 0.78],
    ],
  },
  modely: {
    length: 4.79,
    width: 1.92,
    wheel: 0.37,
    body: [
      [0, 0.42, 0.64, 0.72],
      [0.03, 0.32, 0.78, 0.87],
      [0.1, 0.3, 0.9, 0.96],
      [0.24, 0.29, 1.03, 1],
      [0.5, 0.29, 1.08, 1],
      [0.75, 0.29, 1.15, 1],
      [0.92, 0.33, 1.2, 0.95],
      [0.98, 0.4, 1.18, 0.88],
      [1, 0.5, 1.02, 0.78],
    ],
    cabin: [
      [0.25, 1.04, 0.86],
      [0.34, 1.37, 0.81],
      [0.44, 1.59, 0.74],
      [0.57, 1.63, 0.72],
      [0.72, 1.55, 0.72],
      [0.85, 1.4, 0.74],
      [0.95, 1.19, 0.78],
    ],
  },
};

/** 단면(고리)들을 차례로 이어 매끈한 표면을 만든다 */
function loft(rings: [number, number, number][][]): THREE.BufferGeometry {
  const n = rings[0].length;
  const positions = rings.flat(2);
  const index: number[] = [];
  for (let r = 0; r < rings.length - 1; r++) {
    for (let i = 0; i < n; i++) {
      const a = r * n + i;
      const b = r * n + ((i + 1) % n);
      index.push(a, b, a + n, b, b + n, a + n);
    }
  }
  for (let i = 1; i < n - 1; i++) {
    const last = (rings.length - 1) * n;
    index.push(0, i + 1, i, last, last + i, last + i + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** 오른쪽 절반 윤곽을 좌우 대칭으로 닫는다 */
function ring(z: number, half: [number, number][]): [number, number, number][] {
  const right = half.map(([x, y]) => [x, y, z] as [number, number, number]);
  const left = [...half].reverse().map(([x, y]) => [-x, y, z] as [number, number, number]);
  return [...right, ...left];
}

/** 스테이션 사이를 곡선으로 보간해 각진 면을 줄인다 */
function smooth(rows: number[][], samples = 4): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < rows.length - 1; i++) {
    const p = [rows[Math.max(0, i - 1)], rows[i], rows[i + 1], rows[Math.min(rows.length - 1, i + 2)]];
    for (let s = 0; s < samples; s++) {
      const t = s / samples;
      out.push(
        p[1].map((_, k) => {
          const [a, b, c, d] = p.map((r) => r[k]);
          return (
            0.5 *
            (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)
          );
        }),
      );
    }
  }
  out.push(rows[rows.length - 1]);
  return out;
}

interface Shell {
  body: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  roof: THREE.BufferGeometry;
}

function buildShell(spec: Spec): Shell {
  const w = spec.width / 2;
  const z = (u: number) => (u - 0.5) * spec.length;
  const body = smooth(spec.body).map(([u, low, belt, scale]) => {
    const s = w * scale;
    const h = belt - low;
    return ring(z(u), [
      [s * 0.8, low],
      [s * 0.97, low + h * 0.18],
      [s, low + h * 0.55],
      [s * 0.97, low + h * 0.82],
      [s * 0.86, belt],
      [s * 0.45, belt + 0.035],
    ]);
  });
  const cabinRows = smooth(spec.cabin);
  const beltAt = (u: number) => {
    const rows = spec.body;
    const i = Math.max(1, rows.findIndex((r) => r[0] >= u));
    const [u0, , b0] = rows[i - 1];
    const [u1, , b1] = rows[i];
    return b0 + ((b1 - b0) * (u - u0)) / (u1 - u0);
  };
  const cabin = cabinRows.map(([u, top, scale]) => {
    const base = beltAt(u) - 0.03;
    const s = w * scale;
    const h = Math.max(0.01, top - base);
    return ring(z(u), [
      [Math.min(w * 0.85, s * 1.08), base],
      [s * 0.96, base + h * 0.55],
      [s * 0.82, base + h * 0.88],
      [s * 0.45, top],
    ]);
  });
  // 지붕의 도색 테두리(B필러 주변)
  const roof = cabinRows
    .filter(([u]) => u > 0.55 && u < 0.6)
    .map(([u, top, scale]) => {
      const base = beltAt(u) - 0.02;
      const s = w * scale;
      return ring(z(u), [
        [Math.min(w * 0.86, s * 1.095), base],
        [s * 0.975, base + (top - base) * 0.55],
        [s * 0.835, base + (top - base) * 0.89],
        [s * 0.45, top + 0.008],
      ]);
    });
  return { body: loft(body), glass: loft(cabin), roof: loft(roof) };
}

const shells: Record<Variant, Shell> = {
  model3: buildShell(SPECS.model3),
  modely: buildShell(SPECS.modely),
};

const tyreGeometry = new THREE.CylinderGeometry(1, 1, 0.25, 28).rotateZ(Math.PI / 2);
const capGeometry = new THREE.CylinderGeometry(0.7, 0.7, 0.262, 28).rotateZ(Math.PI / 2);
const spokeGeometry = new THREE.BoxGeometry(0.268, 1.1, 0.14);
const archGeometry = new THREE.CylinderGeometry(1.17, 1.17, 0.06, 28).rotateZ(Math.PI / 2);
const boxGeometry = new THREE.BoxGeometry(1, 1, 1);
const dotGeometry = new THREE.SphereGeometry(0.14, 12, 8);

const glassMaterial = new THREE.MeshPhysicalMaterial({ color: 0x0e131b, metalness: 0.5, roughness: 0.06, clearcoat: 1 });
const tyreMaterial = new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.92 });
const capMaterial = new THREE.MeshStandardMaterial({ color: 0x5b6069, metalness: 0.85, roughness: 0.35 });
const trimMaterial = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.6 });
const headMaterial = new THREE.MeshBasicMaterial({ color: 0xf4f8ff });
const tailMaterial = new THREE.MeshBasicMaterial({ color: 0x8c1020 });
const nightTailMaterial = new THREE.MeshBasicMaterial({ color: 0xc8142a });
const brakeMaterial = new THREE.MeshBasicMaterial({ color: 0xff2030 });
const blinkMaterial = new THREE.MeshBasicMaterial({ color: 0xffb300 });

/** 밤에 차 앞뒤 노면에 번지는 불빛 */
function glow(color: string, width: number, length: number): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const c = canvas.getContext('2d')!;
  const g = c.createRadialGradient(32, 32, 2, 32, 32, 32);
  g.addColorStop(0, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width, length).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(canvas),
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    }),
  );
  return mesh;
}
const headGlow = glow('rgba(255,214,140,0.42)', 6.5, 19);
const tailGlow = glow('rgba(255,20,32,0.75)', 3.4, 4.5);

export interface CarModel {
  group: THREE.Group;
  setState(state: { ego: boolean; paint: number; braking: boolean; night: boolean; blink: -1 | 0 | 1; tag: string }): void;
  dispose(): void;
}

/** asset이 있으면(읽어 온 glb) 코드로 만든 차체 대신 쓴다 */
export function createCarModel(variant: Variant, asset?: THREE.Object3D): CarModel {
  const spec = SPECS[variant];
  const half = spec.length / 2;
  const w = spec.width / 2;
  const group = new THREE.Group();
  const paint = new THREE.MeshPhysicalMaterial({
    color: 0xc4c9d1,
    metalness: 0.55,
    roughness: 0.3,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
  });
  const tagMaterial = new THREE.MeshBasicMaterial();

  const add = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    group.add(mesh);
    return mesh;
  };
  const box = (m: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number) => {
    const mesh = add(boxGeometry, m, x, y, z);
    mesh.scale.set(sx, sy, sz);
    return mesh;
  };

  const tailY = spec.body[spec.body.length - 2][2] - 0.13;
  const noseY = spec.body[1][2] - 0.06;

  const lamps: Partial<Record<'brake' | 'left' | 'right', THREE.Object3D>> = {};
  if (asset) {
    group.add(asset);
    for (const name of ['brake', 'left', 'right'] as const) lamps[name] = asset.getObjectByName(name);
    // 차체 도색만 차량별 색으로 바꾼다
    asset.traverse((o) => {
      if (o instanceof THREE.Mesh && /^(quicksilver|stealth grey)/i.test((o.material as THREE.Material).name)) o.material = paint;
    });
  } else {
    const shell = shells[variant];
    add(shell.body, paint);
    add(shell.glass, glassMaterial);
    add(shell.roof, paint);
    for (const side of [-1, 1]) {
      for (const u of [0.19, 0.8]) {
        const z = (u - 0.5) * spec.length;
        const x = side * (w - 0.11);
        add(archGeometry, trimMaterial, side * (w - 0.035), spec.wheel, z).scale.set(1, spec.wheel, spec.wheel);
        add(tyreGeometry, tyreMaterial, x + side * 0.02, spec.wheel, z).scale.set(1, spec.wheel, spec.wheel);
        add(capGeometry, capMaterial, x + side * 0.022, spec.wheel, z).scale.set(1, spec.wheel, spec.wheel);
        for (const angle of [0, Math.PI / 3, -Math.PI / 3]) {
          const spoke = add(spokeGeometry, trimMaterial, x + side * 0.023, spec.wheel, z);
          spoke.scale.set(1, spec.wheel, spec.wheel);
          spoke.rotation.x = angle;
        }
      }
      // 헤드램프, 사이드미러, 하단 몰딩
      box(headMaterial, 0.34, 0.06, 0.1, side * w * 0.55, noseY, -half + 0.1);
      box(paint, 0.22, 0.12, 0.14, side * (w + 0.06), spec.body[3][2] + 0.06, -half + spec.length * 0.31);
      box(trimMaterial, 0.04, 0.14, spec.length * 0.42, side * (w - 0.02), spec.body[3][1] + 0.06, 0);
    }
    box(trimMaterial, spec.width * 0.6, 0.16, 0.08, 0, spec.body[1][1] + 0.1, -half + 0.07); // 하단 흡입구
    box(trimMaterial, spec.width * 0.62, 0.2, 0.08, 0, 0.45, half - 0.04); // 리어 디퓨저
  }

  // 상태 표시등은 glb를 써도 덧붙인다
  const tails = [-1, 1].map((side) =>
    box(tailMaterial, 0.4, 0.09, 0.06, side * w * 0.52, tailY, half - 0.005),
  );
  const blinkers = [-1, 1].map((side) =>
    [-1, 1].map((end) => box(blinkMaterial, 0.14, 0.14, 0.14, side * w * 0.8, noseY + 0.14, end * (half - 0.12))),
  );
  const pools = [headGlow, tailGlow].map((source, i) => {
    const pool = source.clone(); // 형상과 재질은 모든 차가 함께 쓴다
    pool.position.set(0, 0.07, i ? half + 1.6 : -half - 7);
    pool.raycast = () => {};
    group.add(pool);
    return pool;
  });
  const tag = add(dotGeometry, tagMaterial, 0, 2.2, 0);
  tag.castShadow = false;

  return {
    group,
    setState({ ego, paint: body, braking, night, blink, tag: color }) {
      paint.color.set(body);
      tagMaterial.color.set(color);
      tag.visible = !ego;
      for (const t of tails) {
        t.material = braking ? brakeMaterial : tailMaterial;
        t.visible = !asset || (braking && !lamps.brake);
      }
      pools[0].visible = night;
      // 감속하면 뒤쪽 노면의 붉은 빛이 넓게 번진다
      pools[1].visible = night || braking;
      const spread = braking ? 2.1 : 1;
      pools[1].scale.set(spread, 1, spread);
      pools[1].position.z = half + 1 + spread * 1.2;
      if (lamps.brake) {
        // 밤에는 미등으로 은은하게, 제동하면 밝게
        lamps.brake.visible = braking || night;
        lamps.brake.traverse((o) => {
          if (o instanceof THREE.Mesh) o.material = braking ? brakeMaterial : nightTailMaterial;
        });
      }
      if (lamps.left) lamps.left.visible = blink === -1;
      if (lamps.right) lamps.right.visible = blink === 1;
      blinkers[0].forEach((b) => (b.visible = blink === -1 && !lamps.left));
      blinkers[1].forEach((b) => (b.visible = blink === 1 && !lamps.right));
    },
    dispose() {
      paint.dispose();
      tagMaterial.dispose();
    },
  };
}
