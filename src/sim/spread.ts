import { CONFIG, type LaneId } from './config';
import type { Car } from './types';
import type { World } from './world';

const S = CONFIG.spread;

/**
 * 붐빌 때만 차선 나눠 쓰기: 지금 차선이 붐비고 오른쪽이 비어 있으면 한 칸 오른쪽을 쓰고,
 * 왼쪽이 다시 비면 돌아온다. 한산하면 기본 규칙(멀리 가는 차는 1차선) 그대로다.
 * 차마다 판단 시각이 달라 한꺼번에 몰려가지 않는다.
 */
export function spreadLane(car: Car, base: LaneId, world: World): LaneId {
  if (!world.v2vEnabled || base === 0) {
    car.spread = 0;
    return base;
  }
  // 곧 공사로 막힐 차선으로는 옮기지 않는다
  const z = car.knownZone;
  const closed = z && car.x < z.end && z.start - car.x < S.keepClear ? z.lane : null;
  const wanted = Math.max(base, car.spread) as LaneId;
  const lane = wanted === closed ? base : wanted;
  if (world.time < car.spreadUntil) return lane;
  car.spreadUntil = world.time + S.hold + (car.id % 5);

  const count = (l: number) => world.net.countIn(l as LaneId, car.x - S.behind, car.x + S.ahead, car.id);
  const right = lane + 1 === closed ? lane + 2 : lane + 1;
  const left = lane - 1 === closed ? lane - 2 : lane - 1;
  const here = count(lane);
  // 곧 출구로 나갈 차는 왼쪽으로 되돌아가지 않는다
  const exitSoon = car.exitIndex >= 0 && car.destination - car.x < S.stayRight;
  if (right <= 3 && here >= S.crowded && count(right) <= here - S.difference) car.spread = right as LaneId;
  else if (!exitSoon && left >= base && count(left) <= S.clear) car.spread = left as LaneId;
  else car.spread = lane;
  return Math.max(base, car.spread) as LaneId;
}
