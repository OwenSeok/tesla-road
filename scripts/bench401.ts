/**
 * 401 비교 측정: 같은 교통량에서 사람 운전과 100% 테슬라(V2V)를 비교한다.
 * `npm run bench401` → src/sim401/results.json 을 다시 만든다. DEMAND, FLEET, SEEDS 환경변수로 일부만 돌릴 수 있다.
 */
import { Corridor, type Fleet } from '../src/sim401/engine';
import { PRESETS } from '../src/sim401/presets';

const list = (s: string | undefined, d: number[]) => (s ? s.split(',').map(Number) : d);
const demands = list(process.env.DEMAND, PRESETS.map((p) => p.demand));
const seeds = list(process.env.SEEDS, [1, 2, 3, 4, 5]);
const WARM = 20 * 60;
const RUN = 60 * 60;

for (const demand of demands)
  for (const fleet of (process.env.FLEET?.split(',') ?? ['human', 'tesla']) as Fleet[])
    for (const seed of seeds) {
      const c = new Corridor({ fleet, demand, truckShare: 0.1, seed });
      while (c.time < WARM) c.step();
      c.resetMetrics();
      let jam = 0;
      let n = 0;
      while (c.time < WARM + RUN) {
        c.step();
        if (Math.round(c.time * 4) % 240 === 0) {
          jam += c.jamKm();
          n++;
        }
      }
      const m = c.m;
      console.log(
        JSON.stringify({ demand, fleet, seed, speed: m.vkt / 1000 / m.vht, express: m.expressTime / Math.max(1, m.expressCount) / 60, collector: m.collectorTime / Math.max(1, m.collectorCount) / 60, trip: m.throughTime / Math.max(1, m.throughCount) / 60, jam: jam / n, done: m.finished, waiting: m.waiting, entry: m.entryTime / m.entered / 60, entered: m.entered, missed: m.missed, crashes: m.crashes }),
      );
    }
