import type { DriveLane, LaneId } from './config';

export interface ConstructionZone {
  lane: DriveLane;
  start: number;
  end: number;
}

export interface Car {
  id: number;
  /** 앞범퍼 위치 (m) */
  x: number;
  /** 논리적으로 점유 중인 차선 */
  lane: LaneId;
  /** 렌더링용 연속 차선 좌표 (차선 변경 애니메이션) */
  laneY: number;
  /** 차선 변경을 시작한 차선과 진행도 (0~1, 1 = 변경 중 아님) */
  fromLane: LaneId;
  shift: number;
  /** 이번 차선 변경에 걸리는 시간 (s) */
  shiftTime: number;
  /** 옆으로 움직이는 속도 (차선/초, 오른쪽 +) */
  sideV: number;
  /** 깜빡이를 켜고 지난 시간 (s) */
  signalTime: number;
  v: number;
  a: number;
  /** 희망 속도 */
  v0: number;
  /** 목적지 위치 (m) */
  destination: number;
  /** CONFIG.exits 인덱스, -1 = 통과 차량 */
  exitIndex: number;
  color: string;

  targetLane: LaneId;
  /** 차선 변경 신호(깜빡이) — V2V로 공유됨 */
  intentLane: LaneId | null;
  laneChangeCooldown: number;
  /** 이 차가 알고 있는 공사 구간 (브로드캐스트 또는 육안) */
  knownZone: ConstructionZone | null;
  /** 2차선 공사 시 한 차선씩 왼쪽으로 이동하는 계획을 세운 공사 구간 (구간이 바뀌면 재계획) */
  shiftZone: ConstructionZone | null;
  /** 위 계획의 목표 차선: 1차선→0(비상차선), 2차선→1차선 */
  shiftPlan: LaneId;
  /** 공사 구간 회피 합류 중 */
  merging: boolean;
  /** 다른 차의 합류를 위해 양보 중 */
  yielding: boolean;
  /** 짝지은 합류를 위해 맞추는 가속도 상한 (없으면 Infinity) */
  coopAccel: number;
  /** 지금 앞차와 두는 시간 간격 (s) */
  headway: number;
  leaderId: number | null;
  /** 붐빌 때 나눠 타기로 한 차선 (0 = 기본 차선)과 다음 판단 시각 */
  spread: LaneId;
  spreadUntil: number;
  spawnTime: number;
}

/** V2V로 주기적으로 송신되는 상태 메시지 */
export interface V2VMessage {
  id: number;
  x: number;
  lane: LaneId;
  /** 차선 변경 중 아직 걸쳐 있는 원래 차선 */
  leaving: LaneId | null;
  v: number;
  intentLane: LaneId | null;
}

export type BroadcastEvent =
  | { type: 'construction-start'; zone: ConstructionZone; time: number }
  | { type: 'construction-end'; zone: ConstructionZone; time: number };

export interface SimStats {
  time: number;
  active: number;
  queued: number;
  exited: number;
  missed: number;
  avgSpeedKmh: number;
  throughputPerMin: number;
  merging: number;
  yielding: number;
  /** 비상차선 주행 중인 차 */
  onShoulder: number;
}
