/** 교통량 단계 (본선 3개 차로 합, 대/시). 러시아워는 사람 운전 평균이 약 50km/h가 되도록 맞췄다 */
export const PRESETS = [
  { id: 'light', label: '한산', demand: 3000 },
  { id: 'normal', label: '보통', demand: 4000 },
  { id: 'rush', label: '러시아워', demand: 4800 },
  { id: 'heavy', label: '극심', demand: 5400 },
] as const;
