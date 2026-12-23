import { useEffect, useRef } from 'react';
import type { Fleet } from '../sim401/engine';
import { INTERCHANGES, ROAD } from '../sim401/road';
import { speedColor } from '../sim401/speedColor';
import why from '../sim401/why.json';

type Case = 'base' | 'long' | 'no400' | 'all';
const CASES: [Case, string][] = [
  ['base', '지금 그대로'],
  ['long', '가속 차로를 500m로 늘리면'],
  ['no400', 'Hwy 400 나들목만 없다면'],
  ['all', '나들목이 하나도 없다면'],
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
  const max = why.cases.base.trip;
  return (
    <section className="why">
      <h2>왜 막힐까요?</h2>
      <p className="why-lead">
        차가 많은 도로에 <b>끼어드는 순간</b>, 정체가 시작돼요.
      </p>
      <p>
        본선에 들어오는 차는 그대로 두고 나들목만 바꿔 봤어요. 드나드는 차가 없으면 같은 수의 차가 달려도 막히지 않아요.
      </p>
      <div className="why-bars">
        {CASES.map(([k, label]) => (
          <div key={k} className={k}>
            <span>{label}</span>
            <i style={{ width: `${(why.cases[k].trip / max) * 100}%` }} />
            <b>
              {why.cases[k].trip.toFixed(1)}분 <small>{Math.round(why.cases[k].speed)}km/h</small>
            </b>
          </div>
        ))}
      </div>
      <small>사람이 운전하는 러시아워의 18km 통과 시간, 시뮬레이션 {why.cases.base.runs}회 평균</small>

      <h3>정체는 뒤로 번져요</h3>
      <ol>
        <li>진입한 차가 끼어들면 바로 뒤차가 브레이크를 밟아요.</li>
        <li>사람은 반응이 늦어서, 그 뒤차는 더 세게 밟아요.</li>
        <li>뒤로 갈수록 커져서 결국 차가 멈춰요.</li>
      </ol>
      <div className="why-maps">
        <SpreadMap fleet="human" label="지금의 401" />
        <SpreadMap fleet="tesla" label="테슬라 로드 401" />
      </div>
      <p>
        아래로 갈수록 시간이 흐르고, 차는 왼쪽에서 오른쪽으로 달려요. 지금의 401은 Hwy 400에서 생긴 빨간 정체가 왼쪽으로 번져요.
        테슬라 로드는 진입하기 전에 자리를 미리 만들어서 이 연쇄가 시작되지 않아요.
      </p>
      <small>사고, 공사, 날씨처럼 다른 원인으로 생기는 정체는 이 시뮬레이션에 없어요.</small>
    </section>
  );
}
