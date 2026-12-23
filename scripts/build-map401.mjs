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
