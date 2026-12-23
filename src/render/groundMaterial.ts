import * as THREE from 'three';
import { random } from './terrain';

/**
 * 바위와 풀이 섞인 땅 재질. 경사가 급하면 바위, 완만하면 마른 풀이 드러난다.
 * 사진은 public/textures의 Poly Haven 텍스처(CC0)이고,
 * 무늬는 세 방향에서 투영하므로(트라이플래너) 절벽에서도 늘어나지 않는다.
 */

const SIZE = 512;

/** 이음매 없이 반복되는 노이즈 (0~1) */
function tileNoise(seed: number, period: number, octaves: number): Float32Array {
  const out = new Float32Array(SIZE * SIZE);
  const rand = random(seed);
  let amplitude = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++, period *= 2, amplitude *= 0.55) {
    const lattice = Float32Array.from({ length: period * period }, rand);
    total += amplitude;
    for (let y = 0; y < SIZE; y++) {
      const v = (y / SIZE) * period;
      const j = Math.floor(v);
      const fy = v - j;
      const sy = fy * fy * (3 - 2 * fy);
      const row = j * period;
      const next = ((j + 1) % period) * period;
      for (let x = 0; x < SIZE; x++) {
        const u = (x / SIZE) * period;
        const i = Math.floor(u);
        const fx = u - i;
        const sx = fx * fx * (3 - 2 * fx);
        const k = (i + 1) % period;
        const a = lattice[row + i] + (lattice[row + k] - lattice[row + i]) * sx;
        const b = lattice[next + i] + (lattice[next + k] - lattice[next + i]) * sx;
        out[y * SIZE + x] += (a + (b - a) * sy) * amplitude;
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

/** 넓은 얼룩과 지층에 쓰는 회색 노이즈 */
function noiseTexture(): THREE.DataTexture {
  const n = tileNoise(3, 4, 7);
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let i = 0; i < n.length; i++) data.fill(Math.min(255, Math.max(0, ((n[i] - 0.5) * 2 + 0.5) * 255)), i * 4, i * 4 + 4);
  const t = new THREE.DataTexture(data, SIZE, SIZE);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

function photo(name: string, color: boolean): THREE.Texture {
  const t = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}textures/${name}_1k.jpg`);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function load() {
  const asphalt = photo('asphalt_02_diff', true);
  const asphaltNormal = photo('asphalt_02_nor_gl', false);
  // 도로 무늬 좌표는 6m 단위이고 사진은 3m 크기다
  asphalt.repeat.set(2, 2);
  asphaltNormal.repeat.set(2, 2);
  return {
    noise: noiseTexture(),
    rock: photo('cliff_side_diff', true),
    rockNormal: photo('cliff_side_nor_gl', false),
    grass: photo('aerial_grass_rock_diff', true),
    grassNormal: photo('aerial_grass_rock_nor_gl', false),
    asphalt,
    asphaltNormal,
  };
}
let cached: ReturnType<typeof load> | null = null;
const textures = () => (cached ??= load());

/** 아스팔트. 사진의 갈라진 금은 일부 구간에만 나오게 해서 반복을 숨긴다 */
export function asphaltMaterial(brightness = 1): THREE.MeshStandardMaterial {
  const { asphalt, asphaltNormal, noise } = textures();
  const m = new THREE.MeshStandardMaterial({ map: asphalt, normalMap: asphaltNormal, roughness: 0.92 });
  m.normalScale.setScalar(0.45);
  m.color.setScalar(brightness);
  m.customProgramCacheKey = () => 'asphalt';
  m.onBeforeCompile = (s) => {
    s.uniforms.tNoise = { value: noise };
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D tNoise;')
      .replace(
        '#include <map_fragment>',
        `vec3 one = texture2D(map, vMapUv).rgb;
        vec3 two = texture2D(map, vMapUv + vec2(0.43, 0.31)).rgb;
        float worn = texture2D(tNoise, vMapUv * vec2(0.05, 0.013)).r;
        // 어두운 금은 두 사진의 밝은 쪽을 고르면 사라진다
        diffuseColor.rgb *= mix(max(one, two), one, smoothstep(0.58, 0.72, worn)) * (0.84 + worn * 0.32);`,
      );
  };
  return m;
}

/** grass: 풀이 덮이는 정도 (바위 조각은 0에 가깝게) */
export function groundMaterial(grass = 1): THREE.MeshStandardMaterial {
  const t = textures();
  const m = new THREE.MeshStandardMaterial({ roughness: 1 });
  m.customProgramCacheKey = () => 'ground';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      tNoise: { value: t.noise },
      tRock: { value: t.rock },
      tRockN: { value: t.rockNormal },
      tGrass: { value: t.grass },
      tGrassN: { value: t.grassNormal },
      uGrass: { value: grass },
    });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;\nvarying vec3 vWorldN;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 wp = vec4(transformed, 1.0);
        vec3 wn = objectNormal;
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
          wn = mat3(instanceMatrix) * wn;
        #endif
        vWorld = (modelMatrix * wp).xyz;
        vWorldN = mat3(modelMatrix) * wn;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWorld;
        varying vec3 vWorldN;
        uniform sampler2D tNoise, tRock, tRockN, tGrass, tGrassN;
        uniform float uGrass;
        vec3 groundWeight;
        float groundCover;
        vec3 tri(sampler2D t, vec3 p, vec3 w) {
          return texture2D(t, p.zy).rgb * w.x + texture2D(t, p.xz).rgb * w.y + texture2D(t, p.xy).rgb * w.z;
        }
        /** 세 방향 노멀맵을 땅의 방향에 얹는다 */
        vec3 triNormal(sampler2D t, vec3 p, vec3 w, vec3 n, float k) {
          vec3 a = texture2D(t, p.zy).xyz * 2.0 - 1.0;
          vec3 b = texture2D(t, p.xz).xyz * 2.0 - 1.0;
          vec3 c = texture2D(t, p.xy).xyz * 2.0 - 1.0;
          a = vec3(a.xy * k + n.zy, a.z * n.x);
          b = vec3(b.xy * k + n.xz, b.z * n.y);
          c = vec3(c.xy * k + n.xy, c.z * n.z);
          return normalize(a.zyx * w.x + b.xzy * w.y + c.xyz * w.z);
        }
        vec3 fade(vec3 c, float k) { return mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, k); }`,
      )
      .replace(
        '#include <map_fragment>',
        `vec3 gn = normalize(vWorldN);
        vec3 w = pow(abs(gn), vec3(4.0));
        w /= w.x + w.y + w.z;
        // 크기가 다른 무늬를 겹쳐 반복이 눈에 띄지 않게 한다
        float macro = texture2D(tNoise, vWorld.xz * 0.0045).r;
        float macro2 = texture2D(tNoise, vWorld.xz * 0.013 + 0.37).r;
        vec3 rockFine = tri(tRock, vWorld * 0.115, w);
        vec3 rock = mix(rockFine, tri(tRock, vWorld * 0.027 + 0.4, w), 0.45);
        rock = fade(rock, 0.5) * vec3(1.5, 1.52, 1.6);
        // 절벽의 가로 지층
        float layer = texture2D(tNoise, vec2(vWorld.y * 0.045 + macro * 0.4, (vWorld.x + vWorld.z) * 0.0016)).r;
        rock *= 0.62 + smoothstep(0.2, 0.75, layer) * 0.7;
        vec3 turf = mix(tri(tGrass, vWorld * 0.15, w), tri(tGrass, vWorld * 0.037 + 0.3, w), 0.45);
        turf = fade(turf, 0.72) * 1.35 * mix(vec3(0.66, 0.92, 0.6), vec3(1.16, 1.08, 0.9), smoothstep(0.25, 0.75, macro));
        float cover = smoothstep(0.62, 0.84, gn.y + (macro2 - 0.5) * 0.4 + (rockFine.g - 0.12) * 0.7) * uGrass;
        diffuseColor.rgb *= mix(rock, turf, cover);
        groundWeight = w;
        groundCover = cover;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `vec3 rockN = triNormal(tRockN, vWorld * 0.115, groundWeight, gn, 1.3);
        vec3 turfN = triNormal(tGrassN, vWorld * 0.15, groundWeight, gn, 1.1);
        normal = normalize((viewMatrix * vec4(mix(rockN, turfN, groundCover), 0.0)).xyz);`,
      );
  };
  return m;
}
