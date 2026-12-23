import * as THREE from 'three';

/** 구름, 먼 산 능선, 해가 있는 하늘. 같은 하늘로 주변광과 차체 반사도 만든다 */

export type Sky = 'day' | 'dusk' | 'night';

interface SkyLook {
  top: number;
  horizon: number;
  ground: number;
  ridge: number;
  cloud: number;
  cloudShade: number;
  clouds: number;
  sunColor: number;
  glow: number;
  stars: number;
  gain: number;
  /** 장면의 햇빛 */
  sun: [number, number, number];
  light: number;
  power: number;
  env: number;
  fogDensity: number;
  beam: number;
}

export const SKIES: Record<Sky, SkyLook> = {
  day: {
    top: 0x2a62ad, horizon: 0xb9c9d6, ground: 0x857a62, ridge: 0x7c97b4, cloud: 0xffffff, cloudShade: 0xa9b9cc,
    clouds: 0.85, sunColor: 0xfff4dc, glow: 0.2, stars: 0, gain: 1.15,
    sun: [-0.55, 0.68, 0.48], light: 0xffecd0, power: 5.2, env: 0.8, fogDensity: 0.0016, beam: 0,
  },
  dusk: {
    top: 0x3c4f86, horizon: 0xf0a066, ground: 0x4c3a34, ridge: 0x7d5a6a, cloud: 0xff9a6a, cloudShade: 0x6d5677,
    clouds: 0.9, sunColor: 0xffb45e, glow: 1, stars: 0, gain: 1,
    sun: [-0.5, 0.2, -0.84], light: 0xffb27a, power: 3, env: 1, fogDensity: 0.0018, beam: 70,
  },
  night: {
    top: 0x060b1a, horizon: 0x2b3553, ground: 0x0c0e12, ridge: 0x141a2b, cloud: 0x2c3552, cloudShade: 0x10162a,
    clouds: 0.5, sunColor: 0xbfd0ff, glow: 0.12, stars: 1, gain: 0.8,
    sun: [-0.5, 0.6, 0.4], light: 0x93aee6, power: 0.9, env: 1.3, fogDensity: 0.0024, beam: 170,
  },
};

const fragmentShader = `
varying vec3 vDir;
uniform vec3 top, horizon, ground, ridge, cloud, cloudShade, sunColor, sunDir;
uniform float clouds, glow, stars, gain;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 6; i++) { v += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; }
  return v;
}
void main() {
  vec3 d = normalize(vDir);
  float y = max(d.y, 0.0);
  float toSun = max(dot(d, sunDir), 0.0);
  vec3 c = mix(horizon, top, 1.0 - exp(-y * 4.2));
  c += sunColor * glow * (pow(toSun, 6.0) * 0.4 + pow(toSun, 60.0) * 0.7);
  if (stars > 0.0) {
    vec2 g = vec2(atan(d.x, -d.z) * 130.0, d.y * 170.0);
    float s = hash(floor(g));
    c += stars * step(0.988, s) * smoothstep(0.45, 0.0, length(fract(g) - 0.5)) * s * smoothstep(0.1, 0.4, y) * 0.8;
  }
  vec2 p = d.xz / (y + 0.12) * 0.62;
  float n = fbm(p + 3.7);
  float cover = smoothstep(0.52, 0.74, n) * smoothstep(0.02, 0.22, y) * clouds;
  float lit = clamp(0.5 + (n - fbm(p + 3.7 + sunDir.xz * 0.35)) * 3.0, 0.0, 1.0);
  c = mix(c, mix(cloudShade, cloud, lit) + sunColor * glow * pow(toSun, 8.0) * 0.5, cover);
  c += sunColor * smoothstep(0.9994, 0.9998, toSun) * 4.0 * (1.0 - cover);
  vec2 az = normalize(d.xz + 1e-5);
  for (int i = 0; i < 3; i++) {
    float f = float(i);
    float h = 0.125 - f * 0.035 + (fbm(az * (3.0 + f * 2.5) + f * 9.0) - 0.5) * (0.17 - f * 0.03);
    vec3 far = mix(horizon, ridge, 0.38 + f * 0.24);
    c = mix(c, mix(horizon, far, smoothstep(-0.02, max(h, 0.01), d.y)), smoothstep(0.0012, -0.0012, d.y - h));
  }
  c = mix(c, ground, smoothstep(0.0, -0.12, d.y));
  gl_FragColor = vec4(c * gain, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class SkyDome {
  readonly mesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private cache = new Map<Sky, THREE.WebGLRenderTarget>();

  constructor(private renderer: THREE.WebGLRenderer) {
    const color = () => ({ value: new THREE.Color() });
    this.mesh = new THREE.Mesh(
      new THREE.SphereGeometry(1000, 48, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          top: color(), horizon: color(), ground: color(), ridge: color(), cloud: color(), cloudShade: color(),
          sunColor: color(), sunDir: { value: new THREE.Vector3() },
          clouds: { value: 0 }, glow: { value: 0 }, stars: { value: 0 }, gain: { value: 1 },
        },
        vertexShader: `varying vec3 vDir;
        void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
  }

  /** 하늘을 바꾸고, 그 하늘에서 뽑은 주변광 텍스처를 돌려준다 */
  set(sky: Sky): THREE.Texture {
    const look = SKIES[sky];
    const u = this.mesh.material.uniforms;
    for (const k of ['top', 'horizon', 'ground', 'ridge', 'cloud', 'cloudShade', 'sunColor'] as const) u[k].value.set(look[k]);
    for (const k of ['clouds', 'glow', 'stars', 'gain'] as const) u[k].value = look[k];
    u.sunDir.value.set(...look.sun).normalize();
    let target = this.cache.get(sky);
    if (!target) {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const room = new THREE.Scene();
      const parent = this.mesh.parent;
      const at = this.mesh.position.clone();
      this.mesh.position.set(0, 0, 0);
      room.add(this.mesh);
      target = pmrem.fromScene(room, 0, 1, 2000);
      this.mesh.position.copy(at);
      if (parent) parent.add(this.mesh);
      else room.remove(this.mesh);
      pmrem.dispose();
      this.cache.set(sky, target);
    }
    return target.texture;
  }

  dispose(): void {
    for (const t of this.cache.values()) t.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
