/**
 * "왜 막힐까요?" 자료: 러시아워의 사람 운전 도로에서 조건을 하나씩만 바꿔 원인을 찾는다.
 * `npm run why401` → src/sim401/why.json. ONLY=base,no400 SEEDS=1,2 처럼 일부만 골라 동시에 돌릴 수 있다.
 */
import { Corridor, DRIVER, type Fleet } from '../src/sim401/engine';
import { INTERCHANGES } from '../src/sim401/road';

const only = process.env.ONLY?.split(',');
const seeds = (process.env.SEEDS ?? '1,2,3,4,5').split(',').map(Number);
const want = (k: string) => !only || only.includes(k);
const flows = INTERCHANGES.map((i) => ({ off: i.off, on: i.on }));
const delay = DRIVER.delaySteps;

const setup = (closed: string | null, delaySteps = delay) => {
  INTERCHANGES.forEach((it, i) => Object.assign(it, it.name === closed ? { off: 0, on: 0 } : flows[i]));
  DRIVER.delaySteps = delaySteps;
};
const cases: [string, Fleet, () => void][] = [
  ['base', 'human', () => setup(null)],
  ['noDixon', 'human', () => setup('Dixon Rd')],
  ['no400', 'human', () => setup('Hwy 400')],
  ['quick', 'human', () => setup(null, 0)],
  ['tesla', 'tesla', () => setup(null)],
];
for (const [k, fleet, apply] of cases) {
  if (!want(k)) continue;
  apply();
  for (const seed of seeds) {
    const c = new Corridor({ fleet, demand: 1, truckShare: 0.1, seed });
    while (c.time < 1200) c.step();
    c.resetMetrics();
    while (c.time < 4800) c.step();
    console.log(JSON.stringify({ case: k, seed, speed: c.m.vkt / 1000 / c.m.vht, trip: c.m.throughTime / c.m.throughCount / 60 }));
  }
}

// 정체가 번지는 그림: 2분마다 400m 구간별 평균 속도 (한 번의 실행)
setup(null);
for (const fleet of ['human', 'tesla'] as Fleet[]) {
  if (!want(`map-${fleet}`)) continue;
  const c = new Corridor({ fleet, demand: 1, truckShare: 0.1, seed: 1 });
  const rows: (number | null)[][] = [];
  while (c.time < 4800) {
    c.step();
    if (c.time >= 600 && c.time % 120 === 0) rows.push(c.profile(400).map((v) => (v === null ? null : Math.round(v))));
  }
  console.log(JSON.stringify({ map: fleet, rows }));
}
