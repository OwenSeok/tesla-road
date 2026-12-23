import { CONFIG } from './config';
import { idmAccel } from './idm';
import { leavingLane } from './laneChange';
import type { Car } from './types';
import type { World } from './world';

const LEN = CONFIG.car.length;
const M = CONFIG.merge;

/** 앞차 뒤에 끼어들 만큼의 간격으로 부드럽게 따라가는 가속도 */
function follow(car: Car, lead: Car): number {
  const gap = Math.max(lead.x - car.x - LEN, 0.5);
  return Math.max(-M.brake, idmAccel(car.v, car.v0, gap, lead.v, M.headway, M.minGap));
}

/** 차선 변경을 마쳐야 하는 지점까지 남은 거리 (급하지 않으면 Infinity) */
function distanceToForced(car: Car, world: World): number {
  if (car.intentLane === null) return Infinity;
  if (car.lane === 0) return 0;
  if (car.merging && world.zone) return world.zone.start - car.x;
  if (car.exitIndex >= 0 && car.intentLane > car.lane) return (car.destination - car.x) / (3 - car.lane);
  return Infinity;
}

/**
 * V2V 지퍼 합류: 앞에서부터 차례로, 끼어들 차 한 대에 자리를 내줄 뒤차 한 대를 짝짓는다.
 * 끼어들 차는 들어갈 자리의 앞차에, 뒤차는 끼어들 차에 속도를 맞춘다.
 * 한 대가 두 번 양보하거나, 서로 기다리다 멈추는 일은 없게 한다.
 */
export function planMerges(world: World): void {
  for (const c of world.cars) {
    c.coopAccel = Infinity;
    c.yielding = false;
  }
  if (!world.v2vEnabled) return;

  /** 주변 흐름보다 이미 많이 느리면 더 늦추지 않는다 */
  const capped = (car: Car, accel: number) => {
    const lead = world.net.leaderIn(car.lane, car.x + 0.001, car.id);
    const flow = lead && lead.x - car.x < 80 ? Math.min(car.v0, lead.v) : car.v0;
    return car.v < M.floor * flow ? Math.max(accel, 0) : accel;
  };

  const taken = new Set<number>();
  const byFront = [...world.cars].sort((a, b) => b.x - a.x);
  for (const merger of byFront) {
    if (distanceToForced(merger, world) >= (merger.merging ? M.urgent : M.exitUrgent)) continue;
    let ahead: Car | null = null;
    let giver: Car | null = null;
    for (const c of byFront) {
      if (c === merger || (c.lane !== merger.intentLane && leavingLane(c) !== merger.intentLane)) continue;
      const behind = merger.x - c.x;
      if (behind > M.range) break;
      const closing = Math.max(0, c.v - merger.v);
      const tooHard = (closing * closing) / (2 * Math.max(behind - LEN, 1)) > M.brake;
      // 나란하거나, 이미 양보 중이거나, 자기도 옮기려는 차는 먼저 보내고 그 뒤로 들어간다
      if (behind < M.beside || taken.has(c.id) || c.intentLane !== null || tooHard) {
        ahead = c;
        continue;
      }
      giver = c;
      break;
    }
    const tooSlow = ahead !== null && merger.lane !== 0 && merger.v < ahead.v * M.keepPace;
    if (ahead && !tooSlow) merger.coopAccel = Math.min(merger.coopAccel, capped(merger, follow(merger, ahead)));
    if (giver) {
      taken.add(giver.id);
      giver.coopAccel = Math.min(giver.coopAccel, capped(giver, follow(giver, merger)));
      giver.yielding = true;
    }
  }
}

/**
 * V2V가 켜져 있으면 앞에 차가 새로 들어왔을 때 짧아진 간격을 잠시 받아들이고 천천히 벌린다.
 * (급제동이 뒤로 번져 정체가 생기는 것을 막는다. 앞차가 감속하면 여전히 바로 제동한다)
 */
export function updateHeadway(car: Car, leaderId: number | null, gap: number, v2v: boolean, dt: number): void {
  const { T, s0 } = CONFIG.idm;
  if (v2v && leaderId !== null && leaderId !== car.leaderId) {
    car.headway = Math.min(car.headway, Math.max(M.minHeadway, (gap - s0) / Math.max(car.v, 1)));
  }
  car.leaderId = leaderId;
  car.headway = v2v ? Math.min(T, car.headway + M.recover * dt) : T;
}
