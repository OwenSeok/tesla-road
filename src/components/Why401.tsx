import { useEffect, useRef } from 'react';
import type { Fleet } from '../sim401/engine';
import { INTERCHANGES, ROAD } from '../sim401/road';
import { speedColor } from '../sim401/speedColor';
import why from '../sim401/why.json';

type Case = 'base' | 'noDixon' | 'no400' | 'quick';
const CASES: [Case, string][] = [
  ['base', '지금 그대로'],
  ['noDixon', 'Dixon Rd 나들목이 없다면'],
  ['no400', 'Hwy 400 나들목이 없다면'],
  ['quick', '운전자가 바로 반응한다면'],
];
const LANDMARKS = ['Hwy 409', 'Hwy 400', 'Allen Rd', 'Yonge St'];
const BIN = 400;

/** 가로는 도로 위치, 세로는 시간. 정체가 시간이 지나며 뒤로(왼쪽으로) 번지는 모습이 보인다 */
function SpreadMap({ fleet, label }: { fleet: Fleet; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = ref.current!;
    const rows = why.maps[fleet] as (number | null)[][];
    const paint = () => {
      const dpr = window.devicePixelRatio || 1;
      const W = el.clientWidth;
      const H = el.clientHeight;
      el.width = Math.round(W * dpr);
      el.height = Math.round(H * dpr);
      const ctx = el.getContext('2d')!;
      ctx.scale(dpr, dpr);
      const h = H / rows.length;
      const w = (BIN / ROAD.length) * W;
      rows.forEach((row, t) =>
        row.forEach((v, i) => {
          ctx.fillStyle = speedColor(v);
          ctx.fillRect(i * w, t * h, w + 0.6, h + 0.6);
        }),
      );
    };
    paint();
    const ro = new ResizeObserver(paint);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fleet]);
  return (
    <figure>
      <figcaption>{label}</figcaption>
      <div className="why-map">
        <span>10분</span>
        <canvas ref={ref} role="img" aria-label={`${label}: 위치와 시간에 따른 속도`} />
        <span>80분</span>
      </div>
      <div className="why-places" aria-hidden="true">
        {INTERCHANGES.filter((i) => LANDMARKS.includes(i.name)).map((i) => (
          <span key={i.name} style={{ left: `${(i.x / ROAD.length) * 100}%` }}>
            {i.name.replace(/ (Rd|St)$/, '')}
          </span>
        ))}
      </div>
    </figure>
  );
}

export function Why401() {
  const max = Math.max(...CASES.map(([k]) => why.cases[k].speed));
  return (
    <section className="why">
      <h2>왜 막힐까요?</h2>
      <p className="why-lead">
        서로 엇갈리는 곳에서 시작되고, <b>늦은 반응</b>이 키워요.
      </p>
      <p>
        사람이 운전하는 러시아워에서 조건을 하나씩만 바꿔 봤어요. 나들목 하나를 없애는 것보다 반응이 빨라지는 쪽이 훨씬 효과가 커요.
      </p>
      <div className="why-bars">
        {CASES.map(([k, label]) => (
          <div key={k} className={k}>
            <span>{label}</span>
            <i style={{ width: `${(why.cases[k].speed / max) * 100}%` }} />
            <b>
              {Math.round(why.cases[k].speed)}km/h
            </b>
          </div>
        ))}
      </div>
      <small>전체 평균 속도 (진입로와 그 앞에서 기다린 시간 포함), 시뮬레이션 {why.cases.base.runs}회 평균</small>

      <h3>정체는 뒤로 번져요</h3>
      <ol>
        <li>급행과 일반이 갈라지기 전, 차들이 서로 차로를 바꾸면 뒤차가 브레이크를 밟아요.</li>
        <li>사람은 반응이 늦어서, 그 뒤차는 더 세게 밟아요.</li>
        <li>뒤로 갈수록 커져서 결국 차가 멈춰요.</li>
      </ol>
      <div className="why-maps">
        <SpreadMap fleet="human" label="지금의 401" />
        <SpreadMap fleet="tesla" label="테슬라 로드 401" />
      </div>
      <p>
        아래로 갈수록 시간이 흐르고, 차는 왼쪽에서 오른쪽으로 달려요. 두 도로 모두 갈림길 앞(왼쪽 끝)이 먼저 막혀요.
        테슬라 로드는 가운데 구간이 더 오래 원활하지만, 갈림길 앞과 Yonge St 앞 정체는 아직 풀지 못했어요.
      </p>
      <small>사고, 공사, 날씨처럼 다른 원인으로 생기는 정체는 이 시뮬레이션에 없어요.</small>
    </section>
  );
}
