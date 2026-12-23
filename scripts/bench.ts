/**
 * 헤드리스 시뮬레이션 벤치마크: `npm run bench` (분당 대수는 RATE, 공사 시작 위치는 ZONE_START 환경변수)
 * 공사 + 비상차선 on/off 비교, 그리고 안전/규칙 위반 검사.
 * 난수를 시드로 고정해서 같은 시드끼리 on/off를 공정하게 비교한다.
 * "비상차선 ON"은 해당 공사 차선의 비상차선 규칙(1차선 우회 / 2차선 개방)을 켠 것이다.
 */
import { runScenario, type Result, type Scenario } from './bench-lib';

const RATE = Number(process.env.RATE ?? 60);
const SEEDS = [1, 2, 3, 4, 5];

const all: Scenario[] = [
  { name: '공사 없음 (기준)', zoneLane: null, diversion: false, v2v: true },
  { name: '1차선 공사 / 비상차선 OFF', zoneLane: 1, diversion: false, v2v: true },
  { name: '1차선 공사 / 비상차선 ON', zoneLane: 1, diversion: true, v2v: true },
  { name: '2차선 공사 / 비상차선 OFF', zoneLane: 2, diversion: false, v2v: true },
  { name: '2차선 공사 / 비상차선 ON', zoneLane: 2, diversion: true, v2v: true },
  { name: '2차선 공사 / 비상차선 OFF / V2V OFF', zoneLane: 2, diversion: false, v2v: false },
  { name: '2차선 공사 / 비상차선 ON / V2V OFF', zoneLane: 2, diversion: true, v2v: false },
  { name: '3차선 공사 (2차선 합류)', zoneLane: 3, diversion: true, v2v: true },
];

/** ONLY=0,3 처럼 일부만 골라 여러 개를 동시에 돌릴 수 있다 */
const only = process.env.ONLY?.split(',').map(Number);
const scenarios = only ? all.filter((_, i) => only.includes(i)) : all;

console.log(
  `분당 ${RATE}대 · 시드 ${SEEDS.length}개 평균 · 공사 시작 60s, 측정 구간 120~300s` +
    (process.env.ZONE_START ? ` · 공사 위치 ${process.env.ZONE_START}m` : '') +
    '\n',
);

const mean = (rs: Result[], f: (r: Result) => number) => rs.reduce((s, r) => s + f(r), 0) / rs.length;
const sum = (rs: Result[], f: (r: Result) => number) => rs.reduce((s, r) => s + f(r), 0);

const results = scenarios.map((sc) => ({ sc, rs: SEEDS.map((seed) => runScenario(sc, RATE, seed)) }));

console.log('| 시나리오 | 평균 속도 | 처리량 | 진입 대기 | 출구 놓침 |');
console.log('|---|---|---|---|---|');
for (const { sc, rs } of results) {
  console.log(
    `| ${sc.name} | ${mean(rs, (r) => r.avgSpeedKmh).toFixed(1)} km/h | ${mean(rs, (r) => r.throughputPerMin).toFixed(1)} 대/분 | ${mean(rs, (r) => r.avgQueued).toFixed(1)} 대 | ${mean(rs, (r) => r.missed).toFixed(1)} |`,
  );
}

console.log('\n[안전·규칙 검사 — 모두 0이어야 정상]');
for (const { sc, rs } of results) {
  console.log(
    `${sc.name}: 겹침=${sum(rs, (r) => r.overlaps)} 차체접촉=${sum(rs, (r) => r.bodyHits)} 공사구간스침=${sum(rs, (r) => r.zoneScrapes)} 공사구간진입=${sum(rs, (r) => r.zoneIntrusions)} ` +
      `2차선이상한번에건넘=${sum(rs, (r) => r.laneJumps)} 우측비상차선사용=${sum(rs, (r) => r.lane4Uses)} ` +
      `비상차선규칙위반=${sum(rs, (r) => r.shoulderViolations)} 재합류지점전_1차선복귀=${sum(rs, (r) => r.earlyRejoin)}`,
  );
}

console.log('\n[비상차선 상세]');
for (const { sc, rs } of results.filter((x) => x.sc.diversion && (x.sc.zoneLane === 1 || x.sc.zoneLane === 2))) {
  console.log(
    `${sc.name}: 최대 동시 주행 ${Math.max(...rs.map((r) => r.maxOnShoulder))}대, ` +
      `비상차선→1차선 복귀 ${sum(rs, (r) => r.rejoins)}건 중 2·3차선 목적지로 재정렬 ${sum(rs, (r) => r.rejoinsAligned)}건`,
  );
}
