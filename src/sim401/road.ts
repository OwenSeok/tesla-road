/**
 * 401 동쪽 방향, Hwy 427 → Yonge St (약 18km).
 * 나들목 간격: thekingshighway.ca 거리표(2002~2011)의 "Windsor로부터의 거리" 차이.
 * 나들목별 드나드는 비율은 공개 자료를 찾지 못해 정한 가정값이다 (고속도로끼리 만나는 곳을 크게).
 */
export interface Interchange {
  name: string;
  /** Hwy 427로부터의 거리 (m) */
  x: number;
  /** 본선 교통량 중 이곳에서 나가는 비율. 같은 양이 새로 들어온다 */
  share: number;
}

export const INTERCHANGES: Interchange[] = [
  { name: 'Dixon Rd', x: 2500, share: 0.06 },
  { name: 'Hwy 409', x: 4300, share: 0.1 },
  { name: 'Islington Ave', x: 4900, share: 0.05 },
  { name: 'Weston Rd', x: 6300, share: 0.06 },
  { name: 'Hwy 400', x: 7700, share: 0.18 },
  { name: 'Keele St', x: 10900, share: 0.07 },
  { name: 'Dufferin St', x: 12800, share: 0.06 },
  { name: 'Allen Rd', x: 13600, share: 0.12 },
  { name: 'Bathurst St', x: 15000, share: 0.05 },
  { name: 'Avenue Rd', x: 16100, share: 0.05 },
  { name: 'Yonge St', x: 17900, share: 0.1 },
];

export const ROAD = {
  length: 18400,
  lanes: 3,
  /** 나가는 곳은 나들목 중심보다 앞, 들어오는 곳은 뒤 (m) */
  exitBefore: 250,
  entryAfter: 250,
  /** 가속 차로 길이 (m) */
  accelLane: 350,
  /** 제한 속도 100km/h (m/s) */
  limit: 100 / 3.6,
};

export const exitX = (i: number) => INTERCHANGES[i].x - ROAD.exitBefore;
export const entryX = (i: number) => INTERCHANGES[i].x + ROAD.entryAfter;
