import { CONFIG, type DriveLane, type LaneId } from './config';
import { shoulderSegment } from './emergency';
import { inHurry, leavingLane, startLaneChange } from './laneChange';
import type { Car } from './types';
import type { World } from './world';

const { idm, car: CAR, safety } = CONFIG;

const clampLane = (n: number): LaneId => Math.min(3, Math.max(0, n)) as LaneId;

/** 기본 차선 규칙: 목적지까지 남은 거리가 멀수록 1차선 */
export function laneForRemaining(remaining: number, isRealExit: boolean): DriveLane {
  if (isRealExit && remaining < CONFIG.exitPrepDistance) return 3;
  if (remaining >= CONFIG.lane1MinRemaining) return 1;
  if (remaining >= CONFIG.lane2MinRemaining) return 2;
  return 3;
}

/** 거리 규칙 + 공사 구간 회피(+ 비상차선 우회)를 반영한 목표 차선 */
export function desiredLane(car: Car, world: World): LaneId {
  const remaining = car.destination - car.x;
  const isRealExit = car.exitIndex >= 0;
  const base = laneForRemaining(remaining, isRealExit);
  let lane: LaneId = base;
  car.merging = false;

  const z = car.knownZone;

  const seg = z ? shoulderSegment(z, world) : null;

  // ---- 비상차선(0) 주행 중인 차 ----
  if (car.lane === 0) {
    // 비상차선이 닫혔거나 우회가 끝났으면 가능한 한 빨리 본선 복귀
    if (!z || !seg) return 1;
    car.merging = true;
    // 2차선 공사: 개방 구간 끝(공사 끝 + 500m)에서 1차선으로 재합류, 이후 목적지별 차선 배정
    if (z.lane === 2) return car.x >= seg.rejoin ? base : 0;
    // 1차선 공사: 공사 구간이 끝나기 전에는 본선으로 나갈 수 없다
    if (car.x <= z.end + CAR.length) return 0;
    // 합류 버퍼 구간: 목적지가 2·3차선을 요구하는 차는 1차선을 거쳐 목적지 차선으로 재정렬
    if (base >= 2) return base;
    // 1차선이 목적지 차선인 차는 공사 끝 + 합류 버퍼(1km) 지점에서 1차선으로 재합류
    return car.x >= seg.rejoin ? 1 : 0;
  }

  // ---- 2차선 공사 + 비상차선 개방: 한 차선씩 왼쪽으로 (1→비상차선, 2→1) ----
  if (z && seg && z.lane === 2 && car.x < z.end && car.x >= seg.start) {
    if (car.shiftZone !== z) {
      // 개방 구간에 들어선 시점의 차선으로 이동 계획을 한 번만 세운다 (이미 이동한 차가 또 이동하지 않도록).
      // 3차선 차는 그대로. 출구가 공사 구간 끝에서 1km 이내인 2차선 차는
      // 왼쪽으로 갔다가 되돌아오지 않도록 공사 구간 전에 미리 3차선으로 비켜난다.
      const nearExit =
        isRealExit && car.destination - z.end <= CONFIG.construction.exitLane3Distance;
      car.shiftZone = z;
      car.shiftPlan = car.lane === 1 ? 0 : car.lane === 2 ? (nearExit ? 3 : 1) : car.lane;
    }
    car.merging = car.lane !== car.shiftPlan;
    return car.shiftPlan;
  }

  const lookahead = world.v2vEnabled
    ? CONFIG.construction.v2vLookahead
    : CONFIG.construction.sightDistance;

  if (z && car.x < z.end && z.start - car.x < lookahead) {
    if (lane === z.lane) {
      if (z.lane === 1 && seg) {
        // 1차선 공사: 비상차선 진입 구간부터 왼쪽 비상차선으로 우회, 그 전에는 1차선 유지
        lane = car.x >= seg.start ? 0 : 1;
      } else if (z.lane === 1 || z.lane === 3) {
        // 3차선 공사는 항상 2차선으로 합류 (오른쪽 비상차선은 우회로가 아님)
        lane = 2;
      } else if (car.lane !== 2) lane = car.lane; // 이미 옆 차선이면 유지
      // 비상차선 없이 2차선 공사: 출구가 공사 끝에서 1km 이내면 미리 3차선, 아니면 1차선으로
      else
        lane =
          isRealExit && car.destination - z.end <= CONFIG.construction.exitLane3Distance ? 3 : 1;
    }
    // 공사 차선을 가로질러야 한다면 구간을 지날 때까지 현재 차선 유지
    const crosses =
      (car.lane < z.lane && lane > z.lane) || (car.lane > z.lane && lane < z.lane);
    if (crosses) lane = car.lane;
    car.merging = car.lane === z.lane;
  }
  return lane;
}

/** V2V로 받은 주변 차 정보로 목표 차선에 끼어들 틈이 있는지 판단 */
export function isLaneChangeSafe(car: Car, lane: LaneId, world: World): boolean {
  // 오른쪽 비상차선은 출구·긴급 전용: 일반 차량은 진입 불가
  if (lane === 4) return false;
  // 왼쪽 비상차선은 우회가 열려 있고 진입 구간 안일 때만 진입 가능
  if (lane === 0 && car.lane !== 0) {
    const seg = shoulderSegment(world.zone, world);
    if (!seg || car.x < seg.start || car.x > seg.rejoin) return false;
  }

  const net = world.net;
  const leader = net.leaderIn(lane, car.x, car.id);
  const follower = net.followerIn(lane, car.x, car.id);

  if (leader) {
    const gap = leader.x - car.x - CAR.length;
    const need =
      safety.minGap + car.v * safety.frontHeadway + Math.max(0, car.v - leader.v) * 0.8;
    if (gap < need) return false;
  }
  if (follower) {
    const gap = car.x - CAR.length - follower.x;
    const need =
      safety.minGap + follower.v * safety.backHeadway + Math.max(0, follower.v - car.v) * 1.2;
    if (gap < need) return false;
  }
  // 공사 구간 안으로 차선 변경 금지
  const zone = world.zone;
  if (
    zone &&
    zone.lane === lane &&
    car.x > zone.start - CAR.length &&
    car.x < zone.end + CAR.length
  ) {
    return false;
  }
  return true;
}

/** 차선 결정 단계: 목표 차선 계산 → 안전하면 한 칸 이동, 아니면 깜빡이(의도) 송신 */
export function decideLane(car: Car, world: World): void {
  let target = desiredLane(car, world);
  // 왼쪽으로 갔다가 곧바로 되돌아올 거리라면 지금 차선에 머문다
  if (!car.knownZone && target >= 1 && target < car.lane) {
    const limit = target === 1 ? CONFIG.lane1MinRemaining : CONFIG.lane2MinRemaining;
    if (car.destination - car.x < limit + CONFIG.laneChange.worthwhile) target = car.lane;
  }
  car.targetLane = target;
  car.intentLane = null;

  if (car.lane === target) return;
  const next = clampLane(car.lane + Math.sign(target - car.lane));
  if (car.shift < 1 || car.laneChangeCooldown > 0) return; // 앞선 차선 변경부터 마친다

  if ((car.signalTime >= CONFIG.laneChange.signal || inHurry(car)) && isLaneChangeSafe(car, next, world)) {
    startLaneChange(car, next);
  } else {
    car.intentLane = next;
  }
}

function idmAccel(v: number, v0: number, gap: number, leadV: number): number {
  const sStar =
    idm.s0 + Math.max(0, v * idm.T + (v * (v - leadV)) / (2 * Math.sqrt(idm.a * idm.b)));
  const freeTerm = Math.pow(v / Math.max(v0, 0.1), idm.delta);
  const interaction = gap === Infinity ? 0 : Math.pow(sStar / Math.max(gap, 0.1), 2);
  return idm.a * (1 - freeTerm - interaction);
}

/** 종방향 가속도: IDM + 공사 구간 장애물 + V2V 협력 양보 */
export function computeAccel(car: Car, world: World): number {
  const net = world.net;
  let v0 = car.v0;
  let gap = Infinity;
  let leadV = car.v0;
  car.yielding = false;

  const leader = net.leaderIn(car.lane, car.x + 0.001, car.id);
  if (leader) {
    gap = leader.x - car.x - CAR.length;
    leadV = leader.v;
  }
  // 차선을 옮기는 중에는 원래 차선의 앞차도 함께 본다
  const leaving = leavingLane(car);
  const oldLeader = leaving === null ? null : net.leaderIn(leaving, car.x + 0.001, car.id);
  if (oldLeader && oldLeader.x - car.x - CAR.length < gap) {
    gap = oldLeader.x - car.x - CAR.length;
    leadV = oldLeader.v;
  }

  const zone = world.zone;
  const seg = zone ? shoulderSegment(zone, world) : null;
  if (zone) {
    // 공사 구간 주변 감속 (비상차선은 별도 제한 속도, 기본은 제한 없음)
    if (car.x > zone.start - 60 && car.x < zone.end) {
      const limit =
        car.lane === 0 ? CONFIG.emergencyLane.speedLimit : CONFIG.construction.speedLimit;
      if (limit !== null) v0 = Math.min(v0, limit);
    }
    // 공사 차선에 있으면 구간 시작점이 정지 장애물 (차량 센서로 항상 감지)
    if ((car.lane === zone.lane || leaving === zone.lane) && car.x < zone.start) {
      const g = zone.start - car.x - 1;
      if (g < gap) {
        gap = g;
        leadV = 0;
      }
    }
  }

  // 비상차선은 합류 구간 끝에서 끝난다 (끝 지점이 정지 장애물)
  if ((car.lane === 0 || leaving === 0) && seg) {
    const g = Math.max(seg.end - car.x - 1, 0.1);
    if (g < gap) {
      gap = g;
      leadV = 0;
    }
  }

  // 차선 변경을 원하지만 막혀 있고 강제 지점이 가까우면 감속해서 뒤로 들어갈 틈을 만든다
  if (car.intentLane !== null) {
    let forcedAt = Infinity;
    if (car.lane === 0) forcedAt = seg ? seg.end : car.x;
    else if (car.merging && zone) forcedAt = zone.start;
    else if (car.exitIndex >= 0) forcedAt = car.destination;
    if (forcedAt - car.x < CONFIG.urgencyDistance) v0 *= 0.6;
  }

  // V2V 협력: 내 차선으로 들어오려는 앞쪽 옆 차를 리더로 간주해 공간을 열어준다
  if (world.v2vEnabled) {
    for (const m of net.intentsInto(car.lane)) {
      if (m.id === car.id) continue;
      const ahead = m.x - car.x;
      if (ahead > CAR.length * 0.5 && ahead < CONFIG.v2v.yieldRange) {
        const g = Math.max(ahead - CAR.length, 0.5);
        if (g < gap) {
          gap = g;
          leadV = m.v;
          car.yielding = true;
        }
      }
    }
  }

  const acc = idmAccel(car.v, v0, gap, leadV);
  return Math.max(-idm.maxBrake, Math.min(idm.a, acc));
}
