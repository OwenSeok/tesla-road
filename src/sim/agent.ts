import { CONFIG, type LaneId } from './config';
import type { Car } from './types';
import type { World } from './world';

const { idm, car: CAR, safety } = CONFIG;

const clampLane = (n: number): LaneId => Math.min(3, Math.max(1, n)) as LaneId;

/** 기본 차선 규칙: 목적지까지 남은 거리가 멀수록 1차선 */
export function laneForRemaining(remaining: number, isRealExit: boolean): LaneId {
  if (isRealExit && remaining < CONFIG.exitPrepDistance) return 3;
  if (remaining >= CONFIG.lane1MinRemaining) return 1;
  if (remaining >= CONFIG.lane2MinRemaining) return 2;
  return 3;
}

/** 거리 규칙 + 공사 구간 회피를 반영한 목표 차선 */
export function desiredLane(car: Car, world: World): LaneId {
  const remaining = car.destination - car.x;
  const isRealExit = car.exitIndex >= 0;
  let lane = laneForRemaining(remaining, isRealExit);
  car.merging = false;

  const z = car.knownZone;
  const lookahead = world.v2vEnabled
    ? CONFIG.construction.v2vLookahead
    : CONFIG.construction.sightDistance;

  if (z && car.x < z.end && z.start - car.x < lookahead) {
    if (lane === z.lane) {
      if (z.lane === 1 || z.lane === 3) lane = 2;
      else if (car.lane !== 2) lane = car.lane; // 이미 옆 차선이면 유지
      else lane = isRealExit && remaining < 600 ? 3 : 1; // 출구가 가까우면 오른쪽으로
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
  const target = desiredLane(car, world);
  car.targetLane = target;
  car.intentLane = null;

  if (car.lane === target) return;
  const next = clampLane(car.lane + Math.sign(target - car.lane));
  const settled = Math.abs(car.laneY - car.lane) < 0.05;

  if (settled && car.laneChangeCooldown <= 0 && isLaneChangeSafe(car, next, world)) {
    car.lane = next;
    car.laneChangeCooldown = CONFIG.laneChangeCooldown;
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

  const zone = world.zone;
  if (zone) {
    // 공사 구간 주변 감속
    if (car.x > zone.start - 60 && car.x < zone.end) {
      v0 = Math.min(v0, CONFIG.construction.speedLimit);
    }
    // 공사 차선에 있으면 구간 시작점이 정지 장애물 (차량 센서로 항상 감지)
    if (car.lane === zone.lane && car.x < zone.start) {
      const g = zone.start - car.x - 1;
      if (g < gap) {
        gap = g;
        leadV = 0;
      }
    }
  }

  // 차선 변경을 원하지만 막혀 있고 강제 지점이 가까우면 감속해서 뒤로 들어갈 틈을 만든다
  if (car.intentLane !== null) {
    const forcedAt =
      car.merging && zone ? zone.start : car.exitIndex >= 0 ? car.destination : Infinity;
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
