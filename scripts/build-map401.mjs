/**
 * OpenStreetMap 원본(Overpass JSON)을 401 화면용으로 줄여 src/sim401/map.json 으로 저장한다.
 * node scripts/build-map401.mjs <q1.json(고속도로), q2.json(간선도로), q3.json(공원·물)이 있는 폴더>
 * 데이터: © OpenStreetMap contributors, ODbL 1.0
 */
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
const load = (f) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).elements;
  } catch {
    console.warn(`${f} 없음: 이 층은 비워 둔다`);
    return [];
  }
};
const [roads, streets, areas] = ['q1.json', 'q2.json', 'q3.json'].map(load);

// 기준점에서의 동쪽/북쪽 거리 (m)
const LAT = 43.715;
const LON = -79.5;
const KY = 111132;
const KX = 111320 * Math.cos((LAT * Math.PI) / 180);
const point = (g) => [(g.lon - LON) * KX, (g.lat - LAT) * KY];
const key = (g) => `${g.lat},${g.lon}`;

function simplify(p, tol) {
  if (p.length < 3) return p;
  const [a, b] = [p[0], p[p.length - 1]];
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let far = 0;
  let at = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const d = L ? Math.abs((b[0] - a[0]) * (a[1] - p[i][1]) - (a[0] - p[i][0]) * (b[1] - a[1])) / L : Math.hypot(p[i][0] - a[0], p[i][1] - a[1]);
    if (d > far) [far, at] = [d, i];
  }
  return far <= tol ? [a, b] : [...simplify(p.slice(0, at + 1), tol).slice(0, -1), ...simplify(p.slice(at), tol)];
}
const flat = (e, tol) => simplify(e.geometry.map(point), tol).flatMap((q) => [Math.round(q[0]), Math.round(q[1])]);

// 동쪽 방향 401 본선(급행)을 서쪽 끝에서부터 이어 붙인다
const is401 = (e) => e.tags.highway === 'motorway' && /(^|;)\s*401\b/.test(e.tags.ref ?? '');
const main = roads.filter(is401);
const next = new Map();
for (const e of main) next.set(key(e.geometry[0]), [...(next.get(key(e.geometry[0])) ?? []), e]);
let e = main
  .filter((w) => w.tags.name?.includes('Express') && point(w.geometry.at(-1))[0] > point(w.geometry[0])[0])
  .sort((a, b) => a.geometry[0].lon - b.geometry[0].lon)[0];
const line = [point(e.geometry[0])];
while (e) {
  line.push(...e.geometry.slice(1).map(point));
  const options = next.get(key(e.geometry.at(-1))) ?? [];
  e = options.find((w) => w.tags.name?.includes('Express')) ?? options[0];
}
const at = [0];
for (let i = 1; i < line.length; i++) at.push(at[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));

// 나들목 도로와 만나는 실제 위치
function crossing(match) {
  const hits = [];
  for (const w of [...roads, ...streets]) {
    if (is401(w) || !match(w.tags)) continue;
    const g = w.geometry.map(point);
    for (let j = 1; j < g.length; j++)
      for (let i = 1; i < line.length; i++) {
        const [a, b, c, d] = [line[i - 1], line[i], g[j - 1], g[j]];
        const [rx, ry, sx, sy] = [b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]];
        const q = rx * sy - ry * sx;
        if (!q) continue;
        const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / q;
        const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / q;
        if (t >= 0 && t <= 1 && u >= 0 && u <= 1) hits.push(at[i - 1] + t * (at[i] - at[i - 1]));
      }
  }
  return hits.length ? hits.reduce((s, h) => s + h, 0) / hits.length : null;
}
const motorway = (ref) => (t) => t.highway === 'motorway' && t.ref === ref;
const named = (n) => (t) => t.name?.startsWith(n);
const CROSS = {
  'Hwy 427': motorway('427'),
  'Dixon Rd': named('Dixon Road'),
  'Hwy 409': motorway('409'),
  'Islington Ave': named('Islington Avenue'),
  'Weston Rd': named('Weston Road'),
  'Hwy 400': motorway('400'),
  'Keele St': named('Keele Street'),
  'Dufferin St': named('Dufferin Street'),
  'Allen Rd': named('Allen Road'),
  'Bathurst St': named('Bathurst Street'),
  'Avenue Rd': named('Avenue Road'),
  'Yonge St': named('Yonge Street'),
};
const crossings = Object.fromEntries(Object.entries(CROSS).map(([n, m]) => [n, crossing(m)]).filter(([, v]) => v !== null).map(([n, v]) => [n, Math.round(v)]));

// 급행 본선에서 오른쪽으로 일반 차로(Collector) 중심까지의 거리: 427 교차점부터 100m마다
const collectors = main.filter((w) => w.tags.name?.includes('Collector') && point(w.geometry.at(-1))[0] > point(w.geometry[0])[0]).map((w) => w.geometry.map(point));
const collector = [];
for (let d = 0; d <= 18500; d += 100) {
  const D = crossings['Hwy 427'] + d;
  let i = 1;
  while (i < at.length - 1 && at[i] < D) i++;
  const len = at[i] - at[i - 1];
  const [ux, uy] = [(line[i][0] - line[i - 1][0]) / len, (line[i][1] - line[i - 1][1]) / len];
  const [px, py] = [line[i - 1][0] + ux * (D - at[i - 1]), line[i - 1][1] + uy * (D - at[i - 1])];
  let best = Infinity;
  for (const g of collectors)
    for (let j = 1; j < g.length; j++) {
      const f = (q) => (q[0] - px) * ux + (q[1] - py) * uy;
      const r = (q) => (q[0] - px) * uy - (q[1] - py) * ux;
      const [a, b] = [f(g[j - 1]), f(g[j])];
      if (a > 0 === b > 0) continue;
      const side = r(g[j - 1]) + ((r(g[j]) - r(g[j - 1])) * -a) / (b - a);
      if (side > 3 && side < best && side < 150) best = side;
    }
  collector.push(best === Infinity ? null : Math.round(best * 10) / 10);
}

// 진입로의 실제 모양: road.ts의 RAMPS와 같은 순서로, 초입에서 401까지 이어지는 길(way) 번호
const RAMPS = [
  [8071669, 8071821, 8071820],
  [8071801, 8071802, 8071826, 8071827, 8071672, 8071840, 8071839],
  [23400096, 23400138, 23400136],
  [23400101],
  [5004660, 42739278, 42739271],
  [124012276, 42739279, 42739280],
  [1284592653, 22999770, 444665413, 444665412, 124012126],
  [24564043, 1174769406],
  [24564009],
  [128010754, 150104880, 26740940, 30840407, 30840409, 30840216, 30840215],
  [24256281],
  [24256277],
  [4663267, 13858838, 1273853700, 13858839, 88600683, 13858783, 13858782],
  [13858838, 1273853700, 13858839, 4663272, 88600686, 124003918, 74653709],
  [13858891, 31108237, 31108238],
  [131926632],
  [8812138, 131928377, 252993730, 131926635, 131928381, 131928383],
  [43124296, 342231293, 87661779],
];
const byId = new Map(roads.map((w) => [w.id, w]));
const ramps = RAMPS.map((ids) => {
  const ways = ids.map((id) => byId.get(id));
  ways.forEach((w, i) => i && key(w.geometry[0]) !== key(ways[i - 1].geometry.at(-1)) && console.warn(`진입로가 끊김: ${ids[i - 1]} → ${ids[i]}`));
  const p = ways.flatMap((w, i) => w.geometry.slice(i ? 1 : 0).map(point));
  return { length: Math.round(p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0)), p: simplify(p, 1).flatMap((q) => q.map((n) => Math.round(n * 10) / 10)) };
});
console.log('진입로 길이(m)', ramps.map((r) => r.length).join(' '));

const links = (test, tol) => roads.filter(test).map((w) => flat(w, tol));
const closed = (w) => key(w.geometry[0]) === key(w.geometry.at(-1));
const size = (w) => {
  const g = w.geometry.map(point);
  const [xs, ys] = [g.map((q) => q[0]), g.map((q) => q[1])];
  return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
};
const out = {
  attribution: '© OpenStreetMap contributors',
  line: simplify(line, 1.5).flatMap((q) => q.map((n) => Math.round(n * 10) / 10)),
  crossings,
  collector,
  ramps: ramps.map((r) => r.p),
  highway: main.map((w) => [Number(w.tags.lanes ?? 3), ...flat(w, 3)]),
  motorway: links((w) => w.tags.highway === 'motorway' && !is401(w), 5),
  ramp: links((w) => /_link$/.test(w.tags.highway) || w.tags.highway === 'trunk', 5),
  major: streets.filter((w) => w.tags.highway !== 'tertiary').map((w) => flat(w, 8)),
  minor: streets.filter((w) => w.tags.highway === 'tertiary').map((w) => flat(w, 10)),
  park: areas.filter((w) => closed(w) && (w.tags.leisure || w.tags.landuse) && size(w) > 180).map((w) => flat(w, 12)),
  water: areas.filter((w) => closed(w) && w.tags.natural === 'water' && size(w) > 80).map((w) => flat(w, 8)),
  river: areas.filter((w) => w.tags.waterway === 'river').map((w) => flat(w, 10)),
  runway: areas.filter((w) => w.tags.aeroway === 'runway').map((w) => flat(w, 5)),
};
fs.writeFileSync('src/sim401/map.json', JSON.stringify(out) + '\n');
console.log('나들목 위치(m)', crossings);
console.log(Object.entries(out).filter(([, v]) => Array.isArray(v)).map(([k, v]) => `${k} ${v.length}`).join(', '), `${Math.round(fs.statSync('src/sim401/map.json').size / 1024)}KB`);
