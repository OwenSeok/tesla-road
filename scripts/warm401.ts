/**
 * 401 화면을 바로 열 수 있도록, 45분 동안 정체가 자리 잡은 상태를 public/sim401 에 저장한다: npm run warm401
 * engine.ts나 road.ts를 바꾸면 다시 만들어야 한다. DEMAND, FLEET 환경변수로 일부만 만들 수 있다.
 */
import fs from 'node:fs';
import { Corridor, type Fleet } from '../src/sim401/engine';
import { PRESETS } from '../src/sim401/presets';

fs.mkdirSync('public/sim401', { recursive: true });
for (const p of PRESETS) {
  if (process.env.DEMAND && process.env.DEMAND !== p.id) continue;
  for (const fleet of (process.env.FLEET?.split(',') ?? ['human', 'tesla']) as Fleet[]) {
    const c = new Corridor({ fleet, demand: p.demand, truckShare: 0.1, seed: 1 });
    while (c.time < 45 * 60) c.step();
    fs.writeFileSync(`public/sim401/${p.id}-${fleet}.json`, JSON.stringify(c.save()));
    console.log(p.id, fleet, c.m.active);
  }
}
