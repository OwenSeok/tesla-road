import { ALL_LANES, CONFIG, type DriveLane } from './config';
import { computeAccel, decideLane, laneForRemaining } from './agent';
import type { BroadcastEvent, Car, ConstructionZone, SimStats } from './types';
import { leavingLane, stepLaneChange } from './laneChange';
import { planMerges } from './merge';
import { V2VNetwork } from './v2v';

interface SpawnSpec {
  exitIndex: number;
  destination: number;
  color: string;
  v0: number;
  lane: DriveLane;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class World {
  cars: Car[] = [];
  time = 0;
  net = new V2VNetwork();
  zone: ConstructionZone | null = null;
  zoneLane: DriveLane = CONFIG.construction.defaultLane;
  /** 공사 시작 위치 (m) */
  zoneStart = CONFIG.construction.start;
  v2vEnabled = true;
  /** 1차선 공사 시 왼쪽 비상차선 우회 허용 */
  emergencyDiversion = CONFIG.emergencyLane.enabledByDefault;
  /** 2차선 공사 시 왼쪽 비상차선 개방 */
  laneTwoShoulder = CONFIG.emergencyLane.lane2Zone.enabledByDefault;
  /** 분당 자동 스폰 대수 */
  autoSpawnRate = 30;
  exited = 0;
  missed = 0;

  private nextId = 1;
  private queue: SpawnSpec[] = [];
  private spawnAccumulator = 0;
  private exitTimes: number[] = [];

  constructor() {
    // 차량들은 네트워크 브로드캐스트를 구독한다 (월드가 차량 대신 수신 처리)
    this.net.subscribe((ev) => this.onBroadcast(ev));
  }

  // ---------- 컨트롤 ----------

  spawn(n = 1): void {
    for (let i = 0; i < n; i++) this.queue.push(this.makeSpec());
  }

  setConstruction(active: boolean): void {
    if (active && !this.zone) {
      const zone: ConstructionZone = {
        lane: this.zoneLane,
        start: this.zoneStart,
        end: this.zoneStart + CONFIG.construction.length,
      };
      this.zone = zone;
      this.net.broadcast({ type: 'construction-start', zone, time: this.time });
    } else if (!active && this.zone) {
      const zone = this.zone;
      this.zone = null;
      this.net.broadcast({ type: 'construction-end', zone, time: this.time });
    }
  }

  setEmergencyDiversion(enabled: boolean): void {
    this.emergencyDiversion = enabled;
  }

  setLaneTwoShoulder(enabled: boolean): void {
    this.laneTwoShoulder = enabled;
  }

  setZoneLane(lane: DriveLane): void {
    this.zoneLane = lane;
    this.reissueZone();
  }

  setZoneStart(start: number): void {
    this.zoneStart = start;
    this.reissueZone();
  }

  /** 공사가 진행 중이면 변경된 설정으로 다시 브로드캐스트 */
  private reissueZone(): void {
    if (this.zone) {
      this.setConstruction(false);
      this.setConstruction(true);
    }
  }

  setV2V(enabled: boolean): void {
    this.v2vEnabled = enabled;
    // 네트워크가 다시 켜지면 진행 중인 공사 정보를 즉시 동기화
    if (enabled && this.zone) for (const c of this.cars) c.knownZone = this.zone;
  }

  reset(): void {
    this.cars = [];
    this.queue = [];
    this.exited = 0;
    this.missed = 0;
    this.exitTimes = [];
    this.spawnAccumulator = 0;
  }

  // ---------- 시뮬레이션 ----------

  step(dt: number): void {
    this.time += dt;

    // 자동 스폰
    this.spawnAccumulator += (this.autoSpawnRate / 60) * dt;
    while (this.spawnAccumulator >= 1) {
      this.spawnAccumulator -= 1;
      if (this.queue.length < 20) this.spawn(1);
    }
    this.trySpawn();

    // 1) V2V: 모든 차가 자기 상태를 송신
    this.net.publish(this.cars);

    // 2) 인지: V2V가 꺼져 있으면 눈으로 보이는 거리에서만 공사 구간을 알게 된다
    const zone = this.zone;
    if (zone && !this.v2vEnabled) {
      for (const c of this.cars) {
        if (!c.knownZone && c.x < zone.end && zone.start - c.x < CONFIG.construction.sightDistance) {
          c.knownZone = zone;
        }
      }
    }

    // 3) 판단: 차선 결정 → 깜빡이(의도)를 다시 송신
    for (const c of this.cars) decideLane(c, this);
    this.net.publish(this.cars);

    // 4) 종방향 제어
    planMerges(this);
    for (const c of this.cars) c.a = computeAccel(c, this, dt);

    // 5) 적분
    for (const c of this.cars) {
      c.v = Math.max(0, c.v + c.a * dt);
      c.x += c.v * dt;
      stepLaneChange(c, dt);
    }
    this.enforceNoOverlap();

    // 6) 출구 처리
    this.handleExits();
  }

  /** 수치 오차로 인한 겹침 방지용 안전망 */
  private enforceNoOverlap(): void {
    for (const lane of ALL_LANES) {
      const inLane = this.cars.filter((c) => c.lane === lane || leavingLane(c) === lane).sort((p, q) => q.x - p.x);
      for (let i = 1; i < inLane.length; i++) {
        const lead = inLane[i - 1];
        const f = inLane[i];
        const maxX = lead.x - CONFIG.car.length - 0.3;
        if (f.x > maxX) {
          f.x = maxX;
          f.v = Math.min(f.v, lead.v);
        }
      }
      const zone = this.zone;
      if (zone && zone.lane === lane) {
        for (const c of inLane) {
          if (c.x < zone.start && c.x > zone.start - 0.5) {
            c.x = zone.start - 0.5;
            c.v = 0;
          }
        }
      }
    }
  }

  private handleExits(): void {
    const kept: Car[] = [];
    for (const c of this.cars) {
      if (c.exitIndex < 0) {
        if (c.x >= CONFIG.roadLength + CONFIG.car.length) {
          this.recordExit();
          continue;
        }
      } else if (c.x >= c.destination) {
        if (c.lane === 3) {
          this.recordExit();
          continue;
        }
        // 출구를 놓침 → 다음 출구(또는 통과)로 재경로
        this.missed++;
        const next = c.exitIndex + 1;
        if (next < CONFIG.exits.length) {
          c.exitIndex = next;
          c.destination = CONFIG.exits[next].x;
        } else {
          c.exitIndex = -1;
          c.destination = CONFIG.roadLength + CONFIG.through.distanceBeyond;
        }
      }
      kept.push(c);
    }
    this.cars = kept;
  }

  private recordExit(): void {
    this.exited++;
    this.exitTimes.push(this.time);
  }

  private makeSpec(): SpawnSpec {
    // 목적지 분포: A·B·C·통과 각 25% (진입구에서 1·2차선으로 고르게 나뉘도록)
    const r = Math.random();
    const exitIndex = r < 0.25 ? 0 : r < 0.5 ? 1 : r < 0.75 ? 2 : -1;
    const destination =
      exitIndex >= 0
        ? CONFIG.exits[exitIndex].x
        : CONFIG.roadLength + CONFIG.through.distanceBeyond;
    const color = exitIndex >= 0 ? CONFIG.exits[exitIndex].color : CONFIG.through.color;
    return {
      exitIndex,
      destination,
      color,
      v0: rand(CONFIG.desiredSpeed.min, CONFIG.desiredSpeed.max),
      lane: laneForRemaining(destination, exitIndex >= 0),
    };
  }

  private trySpawn(): void {
    if (this.queue.length === 0) return;
    this.net.publish(this.cars);
    const left: SpawnSpec[] = [];
    const used = new Set<DriveLane>();
    for (const spec of this.queue) {
      // 목표 차선 입구가 막혀 있으면 인접 차선으로 진입 (진입 후 목표 차선으로 이동)
      // 가까운 출구로 나갈 차는 1차선으로 들어가면 제때 못 나오므로 2·3차선 자리가 날 때까지 기다린다
      const nearExit = spec.exitIndex >= 0 && spec.destination <= CONFIG.construction.exitLane3Distance;
      const candidates = [spec.lane, spec.lane - 1, spec.lane + 1].filter(
        (l): l is DriveLane => l >= (nearExit ? 2 : 1) && l <= 3,
      );
      let lane: DriveLane | null = null;
      let last: ReturnType<typeof this.net.lastIn> = null;
      for (const l of candidates) {
        if (used.has(l)) continue;
        const lastInLane = this.net.lastIn(l);
        if (lastInLane && lastInLane.x < CONFIG.car.length + CONFIG.spawn.clearance) continue;
        lane = l;
        last = lastInLane;
        break;
      }
      if (lane === null) {
        left.push(spec);
        continue;
      }
      used.add(lane);
      const v = last ? Math.min(spec.v0, last.v + 2) : spec.v0 * 0.9;
      this.cars.push({
        id: this.nextId++,
        x: 0,
        lane,
        laneY: lane,
        fromLane: lane,
        shift: 1,
        shiftTime: CONFIG.laneChange.duration,
        sideV: 0,
        signalTime: 0,
        v,
        a: 0,
        v0: spec.v0,
        destination: spec.destination,
        exitIndex: spec.exitIndex,
        color: spec.color,
        targetLane: lane,
        intentLane: null,
        laneChangeCooldown: 0,
        // 네트워크 접속 시 현재 진행 중인 인프라 이벤트를 수신
        knownZone: this.v2vEnabled ? this.zone : null,
        shiftZone: null,
        shiftPlan: lane,
        merging: false,
        yielding: false,
        coopAccel: Infinity,
        headway: CONFIG.idm.T,
        leaderId: null,
        spread: 0,
        spreadUntil: this.time + CONFIG.spread.hold,
        spawnTime: this.time,
      });
    }
    this.queue = left;
  }

  private onBroadcast(ev: BroadcastEvent): void {
    if (ev.type === 'construction-start') {
      if (!this.v2vEnabled) return; // 네트워크가 꺼져 있으면 아무도 못 받음
      for (const c of this.cars) c.knownZone = ev.zone;
    } else {
      for (const c of this.cars) c.knownZone = null;
    }
  }

  // ---------- 조회 ----------

  stats(): SimStats {
    const windowStart = this.time - 60;
    while (this.exitTimes.length && this.exitTimes[0] < windowStart) this.exitTimes.shift();
    const elapsed = Math.min(60, this.time);
    const avg = this.cars.length
      ? this.cars.reduce((s, c) => s + c.v, 0) / this.cars.length
      : 0;
    return {
      time: this.time,
      active: this.cars.length,
      queued: this.queue.length,
      exited: this.exited,
      missed: this.missed,
      avgSpeedKmh: avg * 3.6,
      throughputPerMin: elapsed > 0 ? (this.exitTimes.length * 60) / elapsed : 0,
      merging: this.cars.filter((c) => c.merging).length,
      yielding: this.cars.filter((c) => c.yielding).length,
      onShoulder: this.cars.filter((c) => c.lane === 0).length,
    };
  }

  /** 월드 좌표(x m, 연속 차선 좌표)에서 가장 가까운 차 */
  carAt(x: number, laneY: number): Car | null {
    let best: Car | null = null;
    let bestD = Infinity;
    for (const c of this.cars) {
      const dx = x - (c.x - CONFIG.car.length / 2);
      const dy = (laneY - c.laneY) * 12;
      const d = Math.hypot(dx, dy);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return bestD < 25 ? best : null;
  }
}
