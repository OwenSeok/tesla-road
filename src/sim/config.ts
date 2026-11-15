/** 모든 단위: 거리 m, 시간 s, 속도 m/s */
export const CONFIG = {
  /** 화면에 보이는 도로 길이 */
  roadLength: 1000,
  laneCount: 3,
  /** 출구(오프램프) 위치 — 모두 3차선(오른쪽) 쪽으로 빠진다 */
  exits: [
    { name: 'A', x: 300, color: '#4aa3ff' },
    { name: 'B', x: 600, color: '#3ddc84' },
    { name: 'C', x: 900, color: '#c084fc' },
  ],
  /** 통과 차량: 도로 끝을 지나 멀리 가는 차 */
  through: { name: '통과', distanceBeyond: 1500, color: '#ff5a5f' },

  /** 차선 배정 규칙: 남은 거리 기준 (멀수록 1차선) */
  lane1MinRemaining: 1000,
  lane2MinRemaining: 350,
  /** 실제 출구가 목적지인 차는 이 거리 안에서 반드시 3차선 */
  exitPrepDistance: 250,

  car: { length: 8, width: 2 },
  desiredSpeed: { min: 26, max: 33 }, // ≈ 94~119 km/h

  /** Intelligent Driver Model 파라미터 */
  idm: { a: 1.6, b: 3.0, T: 1.1, s0: 2.5, delta: 4, maxBrake: 9 },

  laneChangeDuration: 1.0, // 시각적 차선 이동 시간
  laneChangeCooldown: 2.0,
  safety: { minGap: 1.5, frontHeadway: 0.4, backHeadway: 0.6 },

  v2v: {
    /** V2V로 서로 상태를 공유하는 반경 */
    range: 150,
    /** 차선 변경 신호를 보낸 차에게 양보하는 범위 */
    yieldRange: 50,
  },

  construction: {
    defaultLane: 2 as 1 | 2 | 3,
    start: 420,
    end: 540,
    speedLimit: 16, // 공사 구간 옆 차선 제한 속도 (~58 km/h)
    /** V2V 브로드캐스트를 받은 차가 미리 합류를 시작하는 거리 */
    v2vLookahead: 380,
    /** V2V 없이 눈으로 보고 알게 되는 거리 */
    sightDistance: 70,
  },

  spawn: { clearance: 14 },
  urgencyDistance: 120,
};

export type LaneId = 1 | 2 | 3;
export const LANES: LaneId[] = [1, 2, 3];
