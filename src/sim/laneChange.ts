import { CONFIG, type LaneId } from './config';
import type { Car } from './types';

const C = CONFIG.laneChange;

/** 시작과 끝에서 부드럽게 움직이는 곡선 (속도와 가속도가 모두 0에서 시작해 0으로 끝난다) */
export const ease = (t: number): number => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * k * (k * (k * 6 - 15) + 10);
};

/** 차선 변경 중 차체가 아직 걸쳐 있는 원래 차선 */
export function leavingLane(car: Car): LaneId | null {
  return car.shift < 1 && ease(car.shift) < C.clear ? car.fromLane : null;
}

/** 출구까지 남은 거리에 비해 건너야 할 차선이 많은지 */
export function inHurry(car: Car): boolean {
  if (car.exitIndex < 0 || car.lane >= 3) return false;
  const time = (car.destination - car.x) / Math.max(car.v, 5);
  return time / (3 - car.lane) < C.hurryBelow;
}

export function startLaneChange(car: Car, to: LaneId): void {
  car.shiftTime = inHurry(car) ? C.hurryDuration : C.duration;
  car.fromLane = car.lane;
  car.lane = to;
  car.shift = 0;
  car.signalTime = 0;
}

export function stepLaneChange(car: Car, dt: number): void {
  car.signalTime = car.intentLane === null ? 0 : car.signalTime + dt;
  car.laneChangeCooldown = Math.max(0, car.laneChangeCooldown - dt);
  if (car.shift >= 1) {
    car.sideV = 0;
    return;
  }
  car.shift = Math.min(1, car.shift + (dt / car.shiftTime) * Math.min(1, Math.max(C.minRate, car.v / C.fullSpeed)));
  const y = car.fromLane + (car.lane - car.fromLane) * ease(car.shift);
  car.sideV = (y - car.laneY) / dt;
  car.laneY = y;
  if (car.shift >= 1) car.laneChangeCooldown = inHurry(car) ? 0 : C.rest;
}

/** 지금 속도로 앞으로 d미터 갔을 때의 차선 좌표 (예정 경로 표시용) */
export function plannedLaneY(car: Car, d: number): number {
  const progress = d / Math.max(25, car.v * car.shiftTime);
  if (car.shift < 1) return car.fromLane + (car.lane - car.fromLane) * ease(car.shift + progress);
  return car.lane + (car.targetLane - car.lane) * ease(progress);
}
