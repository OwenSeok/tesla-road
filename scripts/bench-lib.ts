import { ALL_LANES, CONFIG, type DriveLane } from '../src/sim/config';
import { laneForRemaining } from '../src/sim/agent';
import { shoulderSegment } from '../src/sim/emergency';
import { World } from '../src/sim/world';

export interface Scenario {
  name: string;
  zoneLane: DriveLane | null;
  diversion: boolean;
  v2v: boolean;
}

export interface Result {
  avgSpeedKmh: number;
  throughputPerMin: number;
  avgQueued: number;
  missed: number;
  maxOnShoulder: number;
  overlaps: number;
  /** 화면에 보이는 차체가 서로 닿은 횟수 (차선 변경 중 포함) */
  bodyHits: number;
  /** 차선 변경 중 차체가 공사 구간을 스친 차 */
  zoneScrapes: number;
  zoneIntrusions: number;
  lane4Uses: number;
  shoulderViolations: number;
  /** 두 차선 이상을 한 번에 건넌 횟수 */
  laneJumps: number;
  /** 재합류 지점 전에 비상차선→1차선으로 나온 횟수 (1차선 공사는 1차선이 목적지 차선인 차만 집계) */
  earlyRejoin: number;
  rejoins: number;
  /** 2·3차선이 목적지 차선이라 합류 버퍼 안에서 일찍 재정렬된 횟수 */
  rejoinsAligned: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DT = 1 / 60;
const LANE_M = 3.6;
const TOTAL = 300;
const ZONE_AT = 60;
const WINDOW_START = 120;

export function runScenario(sc: Scenario, rate: number, seed: number): Result {
  const origRandom = Math.random;
  Math.random = mulberry32(seed);
  try {
    const w = new World();
    w.autoSpawnRate = rate;
    w.setV2V(sc.v2v);
    w.setEmergencyDiversion(sc.diversion);
    w.setLaneTwoShoulder(sc.diversion);
    if (sc.zoneLane) w.setZoneLane(sc.zoneLane);
    if (process.env.ZONE_START) w.setZoneStart(Number(process.env.ZONE_START));

    const pre = new Set<number>();
    const intruders = new Set<number>();
    const lane4 = new Set<number>();
    const shoulderBad = new Set<number>();
    const prevLane = new Map<number, number>();
    let overlaps = 0;
    let bodyHits = 0;
    const scrapes = new Set<number>();
    let maxOnShoulder = 0;
    let laneJumps = 0;
    let earlyRejoin = 0;
    let rejoins = 0;
    let rejoinsAligned = 0;
    let speedSum = 0;
    let speedN = 0;
    let queuedSum = 0;
    let exitedAtWindow = 0;

    for (let i = 0; i < TOTAL / DT; i++) {
      const t = i * DT;
      if (sc.zoneLane && Math.abs(t - ZONE_AT) < DT / 2) {
        w.setConstruction(true);
        for (const c of w.cars) if (c.lane === w.zone!.lane && c.x >= w.zone!.start) pre.add(c.id);
      }
      if (Math.abs(t - WINDOW_START) < DT / 2) exitedAtWindow = w.exited;

      w.step(DT);
      const z = w.zone;

      for (const lane of ALL_LANES) {
        const inLane = w.cars.filter((c) => c.lane === lane).sort((a, b) => a.x - b.x);
        for (let k = 1; k < inLane.length; k++) {
          if (inLane[k].x - inLane[k - 1].x < CONFIG.car.length - 0.01) overlaps++;
        }
      }

      const byX = [...w.cars].sort((a, b) => a.x - b.x);
      for (let k = 0; k < byX.length; k++) {
        for (let n = k + 1; n < byX.length && byX[n].x - byX[k].x < CONFIG.car.length - 0.01; n++) {
          if (Math.abs(byX[n].laneY - byX[k].laneY) * LANE_M < CONFIG.car.width) bodyHits++;
        }
      }

      let onShoulder = 0;
      for (const c of w.cars) {
        if (z && !pre.has(c.id) && c.x > z.start && c.x - CONFIG.car.length < z.end && Math.abs(c.laneY - z.lane) < 0.6) scrapes.add(c.id);
        if (z && c.lane === z.lane && c.x > z.start && c.x < z.end && !pre.has(c.id)) {
          intruders.add(c.id);
        }
        if (c.lane === 4) lane4.add(c.id);
        if (c.lane === 0) {
          onShoulder++;
          const seg = shoulderSegment(z, w);
          if (!seg || c.x < seg.start - 1 || c.x > seg.end + 1) shoulderBad.add(c.id);
        }
        const prev = prevLane.get(c.id);
        if (prev !== undefined && Math.abs(c.lane - prev) > 1) laneJumps++;
        const segNow = shoulderSegment(z, w);
        if (prev === 0 && c.lane === 1 && z && segNow) {
          rejoins++;
          const base = laneForRemaining(c.destination - c.x, c.exitIndex >= 0);
          if ((z.lane === 2 || base === 1) && c.x < segNow.rejoin - 1) earlyRejoin++;
          if (base >= 2) rejoinsAligned++;
        }
        prevLane.set(c.id, c.lane);
      }
      maxOnShoulder = Math.max(maxOnShoulder, onShoulder);

      if (t >= WINDOW_START && i % 60 === 0) {
        if (w.cars.length) {
          speedSum += (w.cars.reduce((s, c) => s + c.v, 0) / w.cars.length) * 3.6;
          speedN++;
        }
        queuedSum += w.stats().queued;
      }
    }

    const windowMin = (TOTAL - WINDOW_START) / 60;
    return {
      avgSpeedKmh: speedN ? speedSum / speedN : 0,
      throughputPerMin: (w.exited - exitedAtWindow) / windowMin,
      avgQueued: queuedSum / Math.max(1, (TOTAL - WINDOW_START)),
      missed: w.missed,
      maxOnShoulder,
      overlaps,
      bodyHits,
      zoneScrapes: scrapes.size,
      zoneIntrusions: intruders.size,
      lane4Uses: lane4.size,
      shoulderViolations: shoulderBad.size,
      laneJumps,
      earlyRejoin,
      rejoins,
      rejoinsAligned,
    };
  } finally {
    Math.random = origRandom;
  }
}
