/** 모든 단위: 거리 m, 시간 s, 속도 m/s */
export const CONFIG = {
  /** 화면에 보이는 도로 길이 (1km 합류 버퍼가 들어가도록 2.4km) */
  roadLength: 2400,
  laneCount: 3,
  /** 출구(오프램프) 위치 — 모두 3차선(오른쪽) 쪽으로 빠진다 */
  exits: [
    { name: 'A', x: 800, color: '#4aa3ff' },
    { name: 'B', x: 1400, color: '#3ddc84' },
    { name: 'C', x: 2200, color: '#c084fc' },
  ],
  /** 통과 차량: 도로 끝을 지나 멀리 가는 차 */
  through: { name: '통과', distanceBeyond: 1500, color: '#ff5a5f' },

  /** 차선 배정 규칙: 남은 거리 기준 (멀수록 1차선) */
  lane1MinRemaining: 1500,
  lane2MinRemaining: 600,
  /** 실제 출구가 목적지인 차는 이 거리 안에서 반드시 3차선 */
  exitPrepDistance: 250,

  car: { length: 8, width: 2 },
  desiredSpeed: { min: 26, max: 33 }, // ≈ 94~119 km/h

  /** Intelligent Driver Model 파라미터 */
  idm: { a: 1.6, b: 3.0, T: 1.1, s0: 2.5, delta: 4, maxBrake: 9 },

  /** 차선 변경: 깜빡이를 켜고 signal초 뒤 움직이기 시작해 duration초에 걸쳐 옮겨 간다 */
  laneChange: {
    signal: 0.5,
    duration: 4.0,
    /** 이 속도(m/s)보다 느리면 옆으로도 그만큼 천천히 움직인다 */
    fullSpeed: 8,
    minRate: 0.5,
    /** 다 옮긴 뒤 다음 차선 변경까지 쉬는 시간 */
    rest: 1.0,
    /** 원래 차선에서 차체가 완전히 빠지는 지점 (차선 폭 대비) */
    clear: 0.7,
    /** 출구까지 차선 하나당 이 시간(s)보다 적게 남으면 서둘러 옮긴다 */
    hurryBelow: 9,
    hurryDuration: 3.0,
    /** 곧 되돌아와야 하는 왼쪽 이동은 하지 않는다: 새 차선에서 최소 이만큼(m) 달릴 수 있어야 옮긴다 */
    worthwhile: 350,
  },
  /** V2V 합류: 끼어들 차와 자리를 내줄 차를 한 대씩 짝지어 미리 속도를 맞춘다 */
  merge: {
    /** 공사 시작까지 이 거리(m) 안이면 짝을 짓는다 */
    urgent: 350,
    /** 출구로 갈 때는 건너야 할 차선 하나당 이 거리(m) 안에서 짝을 짓는다 */
    exitUrgent: 700,
    /** 옆 차선보다 이 비율 이상 느리면 더 늦추지 않는다 (느려질수록 끼어들기 어려워 차선 전체가 막힌다) */
    keepPace: 0.95,
    /** 자리를 내줄 차를 찾는 범위 (m)와, 나란한 차로 보는 거리 (m) */
    range: 60,
    beside: 3,
    /** 속도를 맞출 때의 최대 감속 (m/s²): 급제동하지 않는다 */
    brake: 1.5,
    /** 앞 흐름의 이 비율보다 느려지면서까지 기다리지는 않는다 */
    floor: 0.7,
    headway: 0.7,
    minGap: 2,
    /** 합류 직후 허용하는 가장 짧은 시간 간격 (s)과, 평소 간격으로 돌아가는 빠르기 (s/s) */
    minHeadway: 0.5,
    recover: 0.05,
  },
  /** 붐빌 때만 차선 나눠 쓰기 (V2V): 앞뒤 구간의 차 수를 차선끼리 비교한다 */
  spread: {
    behind: 60,
    ahead: 240,
    /** 이 구간에 이만큼 있으면 붐비는 차선, 이만큼 이하면 빈 차선 */
    crowded: 6,
    clear: 4,
    /** 옆 차선이 최소 이만큼 적어야 옮긴다 */
    difference: 2,
    /** 한 번 정하면 유지하는 시간 (s) */
    hold: 6,
    /** 공사 시작 전 이 거리(m)부터는 막힐 차선으로 옮기지 않는다 */
    keepClear: 1500,
    /** 출구까지 이 거리(m) 안이면 왼쪽으로 되돌아가지 않는다 */
    stayRight: 2500,
  },
  safety: { minGap: 1.5, frontHeadway: 0.4, backHeadway: 0.6 },

  v2v: {
    /** V2V로 서로 상태를 공유하는 반경 */
    range: 150,
    /** 차선 변경 신호를 보낸 차에게 양보하는 범위 */
    yieldRange: 50,
  },

  construction: {
    /** 공사 차선 기본값 (비상차선 우회는 1차선 공사일 때만 쓰인다) */
    defaultLane: 1 as 1 | 2 | 3,
    /** 공사 시작 위치 기본값 (컨트롤에서 선택 가능) */
    start: 400,
    /** 공사 구간 길이 */
    length: 120,
    /** 컨트롤에서 선택할 수 있는 공사 시작 위치 범위/간격 */
    minStart: 200,
    maxStart: 1600,
    startStep: 50,
    speedLimit: 16, // 공사 구간 옆 차선 제한 속도 (~58 km/h)
    /** V2V 브로드캐스트를 받은 차가 미리 합류를 시작하는 거리 */
    v2vLookahead: 380,
    /** V2V 없이 눈으로 보고 알게 되는 거리 */
    sightDistance: 70,
    /**
     * 2차선 공사 시, 공사 구간 끝에서 출구까지 이 거리 이내인 차는
     * 왼쪽(1차선/비상차선)으로 가지 않고 공사 구간 전에 미리 3차선으로 빠져 있어도 된다.
     */
    exitLane3Distance: 1000,
  },

  /**
   * 비상차선(갓길). 평상시 폐쇄. 1차선 공사 때만 왼쪽(1차선 옆) 비상차선이 우회로로 열린다.
   * 오른쪽(3차선 옆) 비상차선은 출구·긴급 전용이라 일반 우회로는 쓰지 않는다.
   */
  emergencyLane: {
    /** 우회 토글 초기값 */
    enabledByDefault: true,
    /** 공사 시작점 몇 m 앞부터 비상차선으로 진입할 수 있는지 */
    entryTaper: 250,
    /** 공사 끝 지점으로부터 이만큼 지난 뒤 1차선으로 재합류 (합류 버퍼, 기본 1km) */
    rejoinBuffer: 1000,
    /** 재합류 지점 이후 비상차선이 계속 이어지는 길이 (합류 가능 구간) */
    rejoinTaper: 150,
    /**
     * 비상차선으로 공사 구간 옆을 지날 때 제한 속도(m/s).
     * null이면 제한 없음 — 공사가 없을 때 1차선을 달리는 속도(희망 속도)를 그대로 유지한다.
     */
    speedLimit: null as number | null,
    /**
     * 2차선 공사 시 비상차선 개방: 1차선 차량은 비상차선으로, 2차선 차량은 1차선으로 한 차선씩 왼쪽 이동.
     * 개방 구간 = [공사 시작 - openBefore, 공사 끝 + openAfter] (+ 재합류용 rejoinTaper)
     */
    lane2Zone: {
      enabledByDefault: true,
      openBefore: 750,
      openAfter: 500,
    },
  },

  spawn: { clearance: 14 },
  urgencyDistance: 120,
};

/** 주행 차선 */
export type DriveLane = 1 | 2 | 3;
/** 0 = 왼쪽 비상차선, 1~3 = 주행 차선, 4 = 오른쪽 비상차선(출구·긴급 전용) */
export type LaneId = 0 | 1 | 2 | 3 | 4;
export const LANES: DriveLane[] = [1, 2, 3];
export const ALL_LANES: LaneId[] = [0, 1, 2, 3, 4];
export const LEFT_SHOULDER: LaneId = 0;
export const RIGHT_SHOULDER: LaneId = 4;
