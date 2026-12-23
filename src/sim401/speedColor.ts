/** 속도(km/h)를 색으로: 초록은 원활, 빨강은 정체 */
export const speedColor = (kmh: number | null): string =>
  kmh === null ? '#3a3f47' : kmh >= 80 ? '#2fbf71' : kmh >= 60 ? '#b5c93a' : kmh >= 40 ? '#f0a020' : '#e5383b';
