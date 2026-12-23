import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SPECS, type Variant } from './carModel';

/**
 * public/models/model3.glb, modely.glb가 있으면 읽어서 차량에 사용한다.
 * 파일이 없으면 코드로 만든 차량을 그대로 쓴다. (사용법: public/models/README.md)
 */

/** 앞뒤를 자동으로 못 맞추는 모델이 거꾸로 달리면 해당 차종의 값을 Math.PI로 바꾼다 */
const FLIP: Record<Variant, number> = { model3: 0, modely: 0 };

/** 도로에서 보이지 않거나 켜진 상태로 겹쳐 있는 부품 */
const HIDDEN =
  /projection|groundplane|beam|glow|fog|reverse|parking|^fade$|interior|seats|^[lr]hd$|doorcard|strut|underhood|plate_eu|^seat_|dashboard|screen|console|steering|stalk|frunk|floor|_rhd|defrost|airflow/i;

/** 상황에 따라 켜는 부품 */
const LAMPS: [string, RegExp][] = [
  ['brake', /brake_lights_(on|left|right|center)/i],
  ['left', /left_turn_signal/i],
  ['right', /right_turn_signal/i],
];

export const carAssets: Partial<Record<Variant, THREE.Object3D>> = {};

/** 부품 수가 많아 그리기 호출이 커지므로 (켜짐 그룹, 재질)별로 하나로 합친다 */
function flatten(scene: THREE.Object3D): { model: THREE.Group; head: THREE.Box3; tail: THREE.Box3 } {
  scene.updateMatrixWorld(true);
  const buckets = new Map<string, { lamp: string; material: THREE.Material; parts: THREE.BufferGeometry[] }>();
  const head = new THREE.Box3();
  const tail = new THREE.Box3();

  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    let lamp = '';
    for (let n: THREE.Object3D | null = o; n; n = n.parent) {
      const name = n.name;
      // Model Y의 지붕 유리는 Fade 묶음에 들어 있어 유리만은 살린다
      const roofGlass = /^fade$/i.test(name) && /^glass/i.test((o.material as THREE.Material).name);
      if (HIDDEN.test(name) && !roofGlass) return;
      if (/^headlights(_on|_trunk)?$/i.test(name)) head.expandByObject(o);
      if (/brake_lights_/i.test(name)) tail.expandByObject(o);
      lamp ||= LAMPS.find(([, pattern]) => pattern.test(name))?.[0] ?? '';
    }
    const material = o.material as THREE.Material;
    const source = o.geometry as THREE.BufferGeometry;
    const g = new THREE.BufferGeometry();
    const count = source.attributes.position.count;
    g.setAttribute('position', source.attributes.position.clone());
    g.setAttribute('normal', source.attributes.normal.clone());
    const uv = source.attributes.uv ?? new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2);
    g.setAttribute('uv', uv.clone());
    g.setAttribute('uv1', (source.attributes.uv1 ?? uv).clone());
    const index = source.index ? Array.from(source.index.array) : [...Array(count).keys()];
    // 좌우 반전된 부품은 면 방향을 되돌린다
    if (o.matrixWorld.determinant() < 0) {
      for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
    }
    g.setIndex(index);
    g.applyMatrix4(o.matrixWorld);

    const key = `${lamp}:${material.uuid}`;
    const bucket = buckets.get(key) ?? { lamp, material, parts: [] };
    bucket.parts.push(g);
    buckets.set(key, bucket);
  });

  const model = new THREE.Group();
  const groups = new Map<string, THREE.Group>();
  for (const { lamp, material, parts } of buckets.values()) {
    const merged = mergeGeometries(parts);
    if (!merged) continue;
    // 실내를 덜어냈으므로 창유리는 어둡게
    if (/^glass(?!_lights)/i.test(material.name) && material instanceof THREE.MeshStandardMaterial) {
      material.color.set(0x10151d);
      material.transparent = true;
      material.opacity = 0.96;
      material.side = THREE.DoubleSide;
    }
    let group = groups.get(lamp);
    if (!group) {
      group = new THREE.Group();
      group.name = lamp;
      groups.set(lamp, group);
      model.add(group);
    }
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = lamp === '';
    group.add(mesh);
  }
  return { model, head, tail };
}

/** 크기·방향·바닥 높이를 차종 규격에 맞춘다 */
function normalize(scene: THREE.Object3D, variant: Variant): THREE.Object3D {
  const { model, head, tail } = flatten(scene);
  const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
  // 긴 쪽을 진행 방향(z)으로 돌리고, 전조등이 앞(-z)에 오게 한다
  let yaw = size.x > size.z ? Math.PI / 2 : 0;
  if (!head.isEmpty() && !tail.isEmpty()) {
    const forward = head.getCenter(new THREE.Vector3()).sub(tail.getCenter(new THREE.Vector3()));
    yaw = Math.PI - Math.atan2(forward.x, forward.z);
  }
  model.rotation.y = yaw + FLIP[variant];

  const wrapper = new THREE.Group();
  wrapper.add(model);
  const root = new THREE.Group();
  root.add(wrapper);
  let box = new THREE.Box3().setFromObject(root);
  wrapper.scale.setScalar(SPECS[variant].length / box.getSize(new THREE.Vector3()).z);
  box = new THREE.Box3().setFromObject(root);
  const center = box.getCenter(new THREE.Vector3());
  wrapper.position.set(-center.x, -box.min.y, -center.z);
  return root;
}

let loading: Promise<boolean> | null = null;

/** 하나라도 읽었으면 true */
export function loadCarAssets(): Promise<boolean> {
  loading ??= Promise.all(
    (Object.keys(SPECS) as Variant[]).map(async (variant) => {
      const url = `${import.meta.env.BASE_URL}models/${variant}.glb`;
      try {
        const res = await fetch(url);
        // 파일이 없으면 개발 서버가 index.html을 돌려준다
        if (!res.ok || res.headers.get('content-type')?.includes('text/html')) return false;
        const gltf = await new GLTFLoader().parseAsync(await res.arrayBuffer(), '');
        carAssets[variant] = normalize(gltf.scene, variant);
        return true;
      } catch (error) {
        console.warn(`차량 모델을 읽지 못했어요: ${url}`, error);
        return false;
      }
    }),
  ).then((loaded) => loaded.some(Boolean));
  return loading;
}
