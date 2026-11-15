import { CONFIG } from './config';
import type { ConstructionZone } from './types';

export interface EmergencySegment {
  /** 비상차선 진입 가능 시작점 */
  start: number;
  /** 1차선으로 재합류가 시작되는 지점 */
  rejoin: number;
  /** 비상차선이 끝나는 지점 */
  end: number;
}

/** 비상차선 개방 토글 (World가 그대로 만족하는 구조) */
export interface ShoulderFlags {
  /** 1차선 공사 시 비상차선 우회 */
  emergencyDiversion: boolean;
  /** 2차선 공사 시 비상차선 개방 */
  laneTwoShoulder: boolean;
}

/**
 * 왼쪽 비상차선이 열리는 구간. 열리지 않으면 null.
 * - 1차선 공사 + 우회 on: [공사 시작 - entryTaper, 공사 끝 + rejoinBuffer(1km)]
 * - 2차선 공사 + 개방 on: [공사 시작 - openBefore(750m), 공사 끝 + openAfter(500m)]
 * - 3차선 공사: 열리지 않음 (3차선 차량은 2차선으로 합류)
 */
export function shoulderSegment(
  zone: ConstructionZone | null,
  flags: ShoulderFlags,
): EmergencySegment | null {
  if (!zone) return null;
  const e = CONFIG.emergencyLane;
  if (zone.lane === 1 && flags.emergencyDiversion) {
    const rejoin = zone.end + e.rejoinBuffer;
    return { start: zone.start - e.entryTaper, rejoin, end: rejoin + e.rejoinTaper };
  }
  if (zone.lane === 2 && flags.laneTwoShoulder) {
    const rejoin = zone.end + e.lane2Zone.openAfter;
    return { start: zone.start - e.lane2Zone.openBefore, rejoin, end: rejoin + e.rejoinTaper };
  }
  return null;
}
