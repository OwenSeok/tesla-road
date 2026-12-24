// why401의 결과 줄들을 모아 src/sim401/why.json 으로 저장한다
import fs from 'node:fs';
const rows = fs.readFileSync(process.argv[2], 'utf8').trim().split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));
const cases = {};
for (const r of rows.filter((r) => r.case)) (cases[r.case] ??= []).push(r);
const avg = (a, f) => Math.round((a.reduce((s, r) => s + r[f], 0) / a.length) * 10) / 10;
const out = {
  cases: Object.fromEntries(['base', 'noDixon', 'no400', 'quick', 'tesla'].map((k) => [k, { runs: cases[k].length, speed: avg(cases[k], 'speed'), trip: avg(cases[k], 'trip') }])),
  maps: Object.fromEntries(['human', 'tesla'].map((k) => [k, rows.find((r) => r.map === k).rows])),
};
fs.writeFileSync('src/sim401/why.json', JSON.stringify(out) + '\n');
console.log(out.cases);
