/**
 * "왜 막힐까요?" 자료: 러시아워의 사람 운전 도로에서 나들목 조건만 바꿔 원인을 찾는다.
 * `npm run why401` → src/sim401/why.json. ONLY=base,all 처럼 일부만 골라 동시에 돌릴 수 있다.
 */
import { Corridor, type Fleet } from '../src/sim401/engine';
import { PRESETS } from '../src/sim401/presets';
import { INTERCHANGES, ROAD } from '../src/sim401/road';

const demand = PRESETS.find((p) => p.id === 'rush')!.demand;
const shares = INTERCHANGES.map((i) => i.share);
const accel = ROAD.accelLane;
const hwy400 = INTERCHANGES.findIndex((i) => i.name === 'Hwy 400');
const only = process.env.ONLY?.split(',');
const want = (k: string) => !only || only.includes(k);

const setup = (closed: (i: number) => boolean, accelLane = accel) => {
  INTERCHANGES.forEach((it, i) => (it.share = closed(i) ? 0 : shares[i]));
  (ROAD as { accelLane: number }).accelLane = accelLane;
};
const cases: [string, () => void][] = [
  ['base', () => setup(() => false)],
  ['long', () => setup(() => false, 500)],
  ['no400', () => setup((i) => i === hwy400)],
  ['all', () => setup(() => true)],
];
for (const [k, apply] of cases) {
  if (!want(k)) continue;
  apply();
  for (const seed of [1, 2, 3, 4, 5]) {
    const c = new Corridor({ fleet: 'human', demand, truckShare: 0.1, seed });
    while (c.time < 1200) c.step();
    c.resetMetrics();
    while (c.time < 4800) c.step();
    console.log(JSON.stringify({ case: k, seed, speed: c.m.vkt / 1000 / c.m.vht, trip: c.m.throughTime / c.m.throughCount / 60 }));
  }
}

// 정체가 번지는 그림: 2분마다 400m 구간별 평균 속도 (한 번의 실행)
setup(() => false);
for (const fleet of ['human', 'tesla'] as Fleet[]) {
  if (!want(fleet)) continue;
  const c = new Corridor({ fleet, demand, truckShare: 0.1, seed: 1 });
  const rows: (number | null)[][] = [];
  while (c.time < 4800) {
    c.step();
    if (c.time >= 600 && c.time % 120 === 0) rows.push(c.profile(400).map((v) => (v === null ? null : Math.round(v))));
  }
  console.log(JSON.stringify({ map: fleet, rows }));
}
