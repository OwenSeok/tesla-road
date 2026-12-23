import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CONFIG } from '../sim/config';
import { shoulderSegment } from '../sim/emergency';
import type { Car } from '../sim/types';
import type { World } from '../sim/world';
import { carAssets, loadCarAssets } from './carAssets';
import { createCarModel, type CarModel } from './carModel';
import { FROM, TO, bend, buildTerrain, curve, heading, random } from './terrain';

/**
 * 3D 주행 화면. 도로 위치 x(m)는 장면의 -z 방향에 그대로 놓는다.
 * 차선 laneY(0~4)는 가로 x축.
 */

const LANE_X = [-3.3, 0, 3.6, 7.2, 10.5];
const EDGES = [-4.8, -1.8, 1.8, 5.4, 9.0, 12.0];
const HAZE = 0xb9d3ea;

export function lateral(laneY: number): number {
  const v = Math.min(4, Math.max(0, laneY));
  const i = Math.min(3, Math.floor(v));
  return LANE_X[i] + (LANE_X[i + 1] - LANE_X[i]) * (v - i);
}

function std(color: number, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...extra });
}

/** 도로 위 평면 [d0,d1] × [x0,x1] */
function plane(d0: number, d1: number, x0: number, x1: number, y: number, m: THREE.Material): THREE.Mesh {
  const segments = Math.max(1, Math.ceil((d1 - d0) / 5));
  const g = new THREE.PlaneGeometry(x1 - x0, d1 - d0, 1, segments).rotateX(-Math.PI / 2);
  // 무늬가 늘어나지 않게 6m마다 한 번 반복
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * (x1 - x0)) / 6, (uv.getY(i) * (d1 - d0)) / 6);
  g.translate((x0 + x1) / 2, y, -(d0 + d1) / 2);
  const mesh = new THREE.Mesh(bend(g), m);
  mesh.receiveShadow = true;
  return mesh;
}

function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function skyTexture(stops: [number, string][]): THREE.CanvasTexture {
  return canvasTexture(4, 256, (c) => {
    const sky = c.createLinearGradient(0, 0, 0, 256);
    for (const [at, color] of stops) sky.addColorStop(at, color);
    c.fillStyle = sky;
    c.fillRect(0, 0, 4, 256);
  });
}

/** 출구 램프 중심선: 램프 시작(출구 20m 전)부터의 거리 → 가로 위치 */
export const rampX = (along: number): number => EDGES[5] - 2 + (along * along) / 620;

function exitSign(text: string): THREE.Mesh {
  const map = canvasTexture(256, 96, (c) => {
    c.fillStyle = '#11703f';
    c.fillRect(0, 0, 256, 96);
    c.strokeStyle = '#fff';
    c.lineWidth = 5;
    c.strokeRect(6, 6, 244, 84);
    c.fillStyle = '#fff';
    c.font = 'bold 44px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, 128, 50);
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(6.4, 2.4), new THREE.MeshBasicMaterial({ map }));
}

function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      (m as THREE.MeshStandardMaterial).map?.dispose();
      m.dispose();
    }
  });
}

export type Sky = 'day' | 'dusk' | 'night';

const SKIES = {
  day: { fog: HAZE, near: 170, far: 720, env: 0.45, fill: 1.1, sun: 0xfff3e0, sunPower: 2.2, beam: 0 },
  dusk: { fog: 0xd98a62, near: 150, far: 760, env: 0.3, fill: 0.7, sun: 0xff9a55, sunPower: 1.7, beam: 70 },
  night: { fog: 0x2a3048, near: 90, far: 620, env: 0.12, fill: 0.35, sun: 0x8fa8e0, sunPower: 0.35, beam: 150 },
};

export class DriveScene {
  private renderer = new THREE.WebGLRenderer({ antialias: true });
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(48, 1, 0.5, 1400);
  private sun = new THREE.DirectionalLight(0xfff3e0, 2.2);
  private sky = new THREE.HemisphereLight(0xcfe3ff, 0x8a6f55, 1.1);
  private headlight = new THREE.SpotLight(0xffdca0, 0, 130, 0.42, 1, 1.2);
  private duskTexture = skyTexture([[0, '#46598f'], [0.12, '#a97c93'], [0.21, '#f08a4a'], [0.28, '#ffb25a'], [0.4, '#d98a62']]);
  private dayTexture = skyTexture([[0, '#2f6fbe'], [0.38, '#8fbbe6'], [0.55, '#cfe0f0']]);
  private nightTexture = skyTexture([[0, '#050a18'], [0.35, '#12203c'], [0.5, '#3a4260'], [0.58, '#5b4a55']]);
  private night = false;
  private chevrons = new THREE.Group();
  private road = new THREE.Group();
  private dynamic = new THREE.Group();
  private cars = new Map<number, CarModel>();
  private zoneKey = '';
  private path: THREE.Mesh;
  private camX = 0;
  private egoId: number | null = null;
  /** 가상 카메라 회전 (드래그) */
  yaw = 0;
  pitch = 0.36;
  /** 따라가는 차의 도색 */
  egoPaint = 0x2468b8;

  constructor(private container: HTMLElement) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    container.appendChild(this.renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.add(this.sky, this.headlight, this.headlight.target);

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const s = this.sun.shadow.camera;
    s.left = s.bottom = -60;
    s.right = s.top = 60;
    s.far = 220;
    this.scene.add(this.sun, this.sun.target, this.road, this.dynamic);

    this.buildRoad();
    this.road.add(buildTerrain());

    this.path = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({ color: 0x1682f5, transparent: true, opacity: 0.88, depthWrite: false }),
    );
    this.path.frustumCulled = false;
    this.scene.add(this.path);

    // 내 출구 앞 공중에 뜨는 하늘색 화살표
    const arrow = new THREE.Shape();
    [[-0.9, -1.1], [-0.2, -1.1], [0.8, 0], [-0.2, 1.1], [-0.9, 1.1], [0.1, 0]].forEach(([x, y], i) =>
      i ? arrow.lineTo(x, y) : arrow.moveTo(x, y),
    );
    const arrowGeometry = new THREE.ShapeGeometry(arrow);
    const arrowMaterial = new THREE.MeshBasicMaterial({ color: 0x6cc4ff, side: THREE.DoubleSide, fog: false });
    for (let i = 0; i < 5; i++) this.chevrons.add(new THREE.Mesh(arrowGeometry, arrowMaterial));
    this.scene.add(this.chevrons);

    this.setSky('day');

    // glb를 읽으면 이미 만든 차를 지워 다음 프레임에 새 모델로 만든다
    void loadCarAssets().then((loaded) => {
      if (loaded) this.clearCars();
    });
  }

  setSky(sky: Sky): void {
    const k = SKIES[sky];
    this.night = sky !== 'day'; // 노을부터 등화를 켠다
    this.scene.background = { day: this.dayTexture, dusk: this.duskTexture, night: this.nightTexture }[sky];
    this.scene.fog = new THREE.Fog(k.fog, k.near, k.far);
    this.scene.environmentIntensity = k.env;
    this.sky.intensity = k.fill;
    this.sun.color.set(k.sun);
    this.sun.intensity = k.sunPower;
    this.headlight.intensity = k.beam;
  }

  private updateChevrons(ego: Car | null): void {
    const exit = ego && ego.exitIndex >= 0 ? CONFIG.exits[ego.exitIndex] : null;
    const show = !!ego && !!exit && exit.x - ego.x < 300;
    this.chevrons.visible = show;
    if (!show || !exit) return;
    this.chevrons.children.forEach((c, i) => {
      const along = 22 + i * 11;
      const d = exit.x - 20 + along;
      c.position.set(rampX(along) + curve(d), 3, -d);
      c.rotation.y = heading(d);
    });
  }

  private clearCars(): void {
    for (const model of this.cars.values()) {
      this.scene.remove(model.group);
      model.dispose();
    }
    this.cars.clear();
  }

  private buildRoad(): void {
    const rand = random(5);
    const grain = canvasTexture(128, 128, (c) => {
      c.fillStyle = '#9a9a9a';
      c.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 2600; i++) {
        const v = 100 + Math.floor(rand() * 110);
        c.fillStyle = `rgb(${v},${v},${v})`;
        c.fillRect(rand() * 128, rand() * 128, 1.5, 1.5);
      }
    });
    grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
    grain.anisotropy = 8;
    const asphalt = std(0x8a9099, { map: grain });
    const shoulder = std(0x767a80);
    const paint = std(0xf2f3f5, { roughness: 0.6 });
    this.road.add(plane(FROM, TO, -6.4, 13.6, -0.05, std(0x8f7a5e)));
    this.road.add(plane(FROM, TO, EDGES[1], EDGES[4], 0, asphalt));
    this.road.add(plane(FROM, TO, EDGES[0], EDGES[1], 0, shoulder));
    this.road.add(plane(FROM, TO, EDGES[4], EDGES[5], 0, shoulder));
    this.road.add(plane(FROM, TO, EDGES[1] - 0.18, EDGES[1] + 0.02, 0.012, std(0xf2b51d, { roughness: 0.6 })));
    this.road.add(plane(FROM, TO, EDGES[4] - 0.1, EDGES[4] + 0.1, 0.012, paint));

    // 점선 차선과 폐쇄 비상차선 빗금
    const dashes = Math.floor((TO - FROM) / 12);
    const dash = new THREE.InstancedMesh(new THREE.BoxGeometry(0.15, 0.01, 5), paint, dashes * 2);
    const bars = Math.floor((TO - FROM) / 6);
    const bar = new THREE.InstancedMesh(new THREE.BoxGeometry(3.4, 0.01, 0.35), std(0xaeb2b9), bars * 2);
    const o = new THREE.Object3D();
    for (let i = 0; i < dashes; i++) {
      [EDGES[2], EDGES[3]].forEach((x, k) => {
        o.position.set(x + curve(FROM + i * 12), 0.012, -(FROM + i * 12));
        o.rotation.set(0, heading(FROM + i * 12), 0);
        o.updateMatrix();
        dash.setMatrixAt(i * 2 + k, o.matrix);
      });
    }
    for (let i = 0; i < bars; i++) {
      [LANE_X[0], LANE_X[4]].forEach((x, k) => {
        o.position.set(x + curve(FROM + i * 6), 0.01, -(FROM + i * 6));
        o.rotation.set(0, heading(FROM + i * 6) + Math.PI / 4, 0);
        o.updateMatrix();
        bar.setMatrixAt(i * 2 + k, o.matrix);
      });
    }
    this.road.add(dash, bar);

    // 가드레일
    const steel = std(0xc3c8cf, { metalness: 0.6, roughness: 0.4 });
    const rails = [EDGES[0] - 0.8, EDGES[5] + 0.8];
    const posts = Math.floor((TO - FROM) / 4);
    const post = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.8, 0.12), steel, posts * 2);
    const p = new THREE.Object3D();
    rails.forEach((x, k) => {
      const rail = new THREE.BoxGeometry(0.1, 0.3, TO - FROM, 1, 1, Math.ceil((TO - FROM) / 5));
      rail.translate(x, 0.72, -(FROM + TO) / 2);
      this.road.add(new THREE.Mesh(bend(rail), steel));
      for (let i = 0; i < posts; i++) {
        p.position.set(x + curve(FROM + i * 4), 0.4, -(FROM + i * 4));
        p.updateMatrix();
        post.setMatrixAt(i * 2 + k, p.matrix);
      }
    });
    this.road.add(post);

    // 출구 램프와 표지판
    for (const exit of CONFIG.exits) {
      const ramp = new THREE.PlaneGeometry(4.4, 90, 1, 18).rotateX(-Math.PI / 2);
      const pr = ramp.attributes.position;
      for (let i = 0; i < pr.count; i++) {
        const along = 45 - pr.getZ(i); // 0 → 90
        const d = exit.x - 20 + along;
        pr.setXYZ(i, pr.getX(i) + rampX(along), 0.03, -d);
      }
      this.road.add(new THREE.Mesh(bend(ramp), asphalt));
      for (const [ahead, label] of [
        [-150, `출구 ${exit.name} 150m`],
        [-6, `출구 ${exit.name} ↗`],
      ] as [number, string][]) {
        const sign = exitSign(label);
        sign.position.set(EDGES[5] + 4.6 + curve(exit.x + ahead), 5.2, -(exit.x + ahead));
        sign.rotation.y = heading(exit.x + ahead);
        this.road.add(sign);
        for (const dx of [-2.6, 2.6]) {
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 4.2, 8), steel);
          pole.position.set(sign.position.x + dx, 2.1, sign.position.z - 0.05);
          this.road.add(pole);
        }
      }
    }
  }

  /** 공사 구간과 개방된 비상차선은 설정이 바뀔 때만 다시 만든다 */
  private updateZone(world: World): void {
    const z = world.zone;
    const seg = shoulderSegment(z, world);
    const key = `${z?.lane}:${z?.start}:${z?.end}:${seg?.start}:${seg?.end}`;
    if (key === this.zoneKey) return;
    this.zoneKey = key;
    disposeTree(this.dynamic);
    this.dynamic.clear();
    if (!z) return;

    if (seg) {
      this.dynamic.add(plane(seg.start, seg.end, EDGES[0], EDGES[1], 0.02, std(0x50555d)));
      this.dynamic.add(plane(seg.start, seg.end, EDGES[0], EDGES[0] + 0.3, 0.03, std(0xf5a623)));
    }

    const x = LANE_X[z.lane];
    this.dynamic.add(
      plane(z.start, z.end, x - 1.75, x + 1.75, 0.025, std(0xd98324, { transparent: true, opacity: 0.55 })),
    );
    const cone = new THREE.ConeGeometry(0.34, 0.95, 16);
    const orange = std(0xff6a00, { roughness: 0.6 });
    const band = new THREE.CylinderGeometry(0.17, 0.23, 0.2, 16);
    const white = std(0xffffff);
    const addCone = (d: number, cx: number) => {
      const c = new THREE.Mesh(cone, orange);
      c.position.set(cx + curve(d), 0.48, -d);
      c.castShadow = true;
      const b = new THREE.Mesh(band, white);
      b.position.set(cx + curve(d), 0.52, -d);
      this.dynamic.add(c, b);
    };
    for (let i = 0; i <= 8; i++) addCone(z.start - 28 + i * 3.5, x - 1.6 + (i / 8) * 3.2);
    for (let d = z.start + 6; d <= z.end; d += 6) {
      addCone(d, x - 1.6);
      addCone(d, x + 1.6);
    }
    const stripes = canvasTexture(256, 64, (c) => {
      c.fillStyle = '#fff';
      c.fillRect(0, 0, 256, 64);
      c.fillStyle = '#ff6a00';
      for (let px = -64; px < 256; px += 64) {
        c.beginPath();
        c.moveTo(px, 64);
        c.lineTo(px + 32, 64);
        c.lineTo(px + 96, 0);
        c.lineTo(px + 64, 0);
        c.fill();
      }
    });
    const barrier = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.7, 0.2), std(0xffffff, { map: stripes }));
    barrier.position.set(x + curve(z.start + 2), 1, -(z.start + 2));
    barrier.rotation.y = heading(z.start + 2);
    barrier.castShadow = true;
    this.dynamic.add(barrier);
  }

  private updateCars(world: World, ego: Car | null): void {
    const alive = new Set<number>();
    const blinkOn = Math.floor(world.time * 3) % 2 === 0;
    for (const car of world.cars) {
      alive.add(car.id);
      const variant = car.id % 2 ? 'model3' : 'modely';
      // 한 차종 파일만 있으면 그 모델을 함께 쓴다. 거리와 상관없이 같은 모델로 그린다
      const asset = carAssets[variant] ?? carAssets.modely ?? carAssets.model3;
      let model = this.cars.get(car.id);
      if (model && model.group.userData.detailed !== !!asset) {
        this.scene.remove(model.group);
        model.dispose();
        model = undefined;
      }
      if (!model) {
        model = createCarModel(carAssets[variant] || !asset ? variant : asset === carAssets.modely ? 'modely' : 'model3', asset?.clone());
        model.group.userData.detailed = !!asset;
        model.group.userData.carId = car.id;
        this.cars.set(car.id, model);
        this.scene.add(model.group);
      }
      const drift = car.lane - car.laneY;
      const d = car.x - CONFIG.car.length / 2;
      model.group.position.set(lateral(car.laneY) + curve(d), 0, -d);
      model.group.rotation.y = heading(d) - Math.sign(drift) * Math.min(Math.abs(drift), 0.5) * 0.16;
      const signalling = car.intentLane !== null || Math.abs(drift) > 0.05;
      model.setState({
        ego: car.id === ego?.id,
        paint: car.id === ego?.id ? this.egoPaint : 0xc4c9d1,
        night: this.night,
        braking: car.yielding || car.a < -1,
        blink: signalling && blinkOn ? ((car.intentLane ?? car.lane) < car.laneY ? -1 : 1) : 0,
        tag: car.color,
      });
    }
    for (const [id, model] of this.cars) {
      if (alive.has(id)) continue;
      this.scene.remove(model.group);
      model.dispose();
      this.cars.delete(id);
    }
  }

  /** 자차가 가려는 경로를 파란 띠로 표시 */
  private updatePath(ego: Car): void {
    const x0 = lateral(ego.laneY);
    const x1 = LANE_X[ego.targetLane];
    const start = ego.x - 1;
    const exit = ego.exitIndex >= 0 ? CONFIG.exits[ego.exitIndex] : null;
    const positions: number[] = [];
    const index: number[] = [];
    const steps = 30;
    for (let i = 0; i <= steps; i++) {
      const d = (i / steps) * 80;
      const t = Math.min(1, d / 35);
      let x = x0 + (x1 - x0) * t * t * (3 - 2 * t);
      // 내 출구에서는 경로가 램프로 빠진다
      const along = exit && ego.targetLane === 3 ? start + d - (exit.x - 20) : 0;
      if (along > 0) {
        const k = Math.min(1, along / 40);
        x += (rampX(along) - x) * k * k * (3 - 2 * k);
      }
      const cx = x + curve(start + d);
      positions.push(cx - 0.9, 0.06, -(start + d), cx + 0.9, 0.06, -(start + d));
      if (i < steps) {
        const a = i * 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const g = this.path.geometry;
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setIndex(index);
  }

  /** 화면 좌표에 있는 차의 id */
  pick(px: number, py: number): number | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((px / r.width) * 2 - 1, 1 - (py / r.height) * 2), this.camera);
    const hit = ray.intersectObjects([...this.cars.values()].map((c) => c.group), true)[0];
    let o: THREE.Object3D | null = hit?.object ?? null;
    while (o && o.userData.carId === undefined) o = o.parent;
    return o ? o.userData.carId : null;
  }

  render(world: World, egoId: number | null): void {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (!width || !height) return;
    const size = this.renderer.getSize(new THREE.Vector2());
    if (size.x !== width || size.y !== height) {
      this.renderer.setSize(width, height);
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
    }

    const ego = world.cars.find((c) => c.id === egoId) ?? null;
    this.updateZone(world);
    this.updateCars(world, ego);
    this.path.visible = ego !== null;
    this.updateChevrons(ego);

    if (ego) {
      this.updatePath(ego);
      const x = lateral(ego.laneY);
      // 다른 차로 바꾸면 바로, 같은 차를 따라갈 때는 부드럽게
      this.camX = this.egoId === ego.id ? this.camX + (x - this.camX) * 0.12 : x;
      this.egoId = ego.id;
      const d = ego.x - CONFIG.car.length / 2;
      const distance = width < height ? 25 : 21;
      const back = Math.cos(this.yaw) * Math.cos(this.pitch) * distance;
      const side = Math.sin(this.yaw) * Math.cos(this.pitch) * distance;
      this.camera.position.set(
        curve(d - back) + this.camX + side,
        1 + Math.sin(this.pitch) * distance,
        -(d - back),
      );
      const ahead = d + 14 * Math.cos(this.yaw);
      this.camera.lookAt(curve(ahead) + this.camX, 1, -ahead);
      this.sun.position.set(curve(d) + this.camX - 35, 55, -d + 25);
      this.sun.target.position.set(curve(d) + this.camX, 0, -d - 20);
      this.headlight.position.set(curve(d + 2) + x, 1.6, -d - 2);
      this.headlight.target.position.set(curve(d + 45) + x, 0, -d - 45);
    }
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    for (const model of this.cars.values()) model.dispose();
    disposeTree(this.road);
    disposeTree(this.dynamic);
    this.dayTexture.dispose();
    this.duskTexture.dispose();
    this.nightTexture.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
