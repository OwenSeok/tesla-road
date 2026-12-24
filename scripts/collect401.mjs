// bench401의 결과 줄들을 평균 내어 src/sim401/results.json 으로 저장한다: node scripts/collect401.mjs 결과.txt
import fs from 'node:fs';
const rows = fs.readFileSync(process.argv[2], 'utf8').trim().split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));
const out = {};
for (const r of rows) ((out[r.demand] ??= {})[r.fleet] ??= []).push(r);
for (const d of Object.values(out))
  for (const [k, rs] of Object.entries(d)) {
    const avg = (f) => Math.round((rs.reduce((s, r) => s + r[f], 0) / rs.length) * 10) / 10;
    d[k] = { runs: rs.length, speed: avg('speed'), trip: avg('trip'), express: avg('express'), collector: avg('collector'), tripMin: Math.min(...rs.map((r) => Math.round(r.trip * 10) / 10)), tripMax: Math.max(...rs.map((r) => Math.round(r.trip * 10) / 10)), jam: avg('jam'), done: avg('done'), waiting: avg('waiting'), entry: avg('entry'), entered: avg('entered'), missed: avg('missed'), crashes: avg('crashes') };
  }
fs.writeFileSync('src/sim401/results.json', JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify(out, null, 1));
