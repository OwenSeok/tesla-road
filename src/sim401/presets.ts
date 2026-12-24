/** 교통량 단계: road.ts의 러시아워 교통량에 곱하는 배율 */
export const PRESETS = [
  { id: 'light', label: '한산', demand: 0.6 },
  { id: 'normal', label: '보통', demand: 0.8 },
  { id: 'rush', label: '러시아워', demand: 1 },
  { id: 'heavy', label: '극심', demand: 1.1 },
] as const;
