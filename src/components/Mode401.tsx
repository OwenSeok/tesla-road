import { useEffect, useRef, useState } from 'react';
import { Corridor, type Fleet } from '../sim401/engine';
import { PRESETS } from '../sim401/presets';
import { INTERCHANGES, ROAD, entryX, exitX } from '../sim401/road';
import results from '../sim401/results.json';
import './Mode401.css';

interface Result {
  speed: number;
  trip: number;
  tripMin: number;
  tripMax: number;
  jam: number;
  done: number;
  runs: number;
}
const RESULTS = results as unknown as Record<string, Record<Fleet, Result>>;

const FLEETS: { id: Fleet; title: string; sub: string }[] = [
  { id: 'human', title: '지금의 401', sub: '사람이 운전하는 일반 차량' },
  { id: 'tesla', title: '테슬라 로드 401', sub: '모든 차량이 테슬라, V2V로 연결' },
];
const RATES = [1, 5, 20];
/** 정체가 자리 잡을 때까지 미리 돌리는 시간 (s) */
const WARM = 45 * 60;
/** 확대 화면에 담는 도로 길이 (m) */
const WINDOW = 900;
const BIN = 200;

const speedColor = (kmh: number | null) =>
  kmh === null ? '#3a3f47' : kmh >= 80 ? '#2fbf71' : kmh >= 60 ? '#b5c93a' : kmh >= 40 ? '#f0a020' : '#e5383b';

interface Live {
  speed: number;
  jam: number;
}

function liveOf(c: Corridor): Live {
  let sum = 0;
  let n = 0;
  for (const L of c.lanes) for (const v of L) {
    sum += v.v * 3.6;
    n++;
  }
  return { speed: n ? sum / n : 0, jam: c.jamKm() };
}

function draw(canvas: HTMLCanvasElement, c: Corridor, focus: number, ahead: number): void {
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth;
  const H = canvas.clientHeight;
  if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
  }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.font = '11px system-ui, "Malgun Gothic", sans-serif';

  // 전체 구간: 200m마다 평균 속도 색
  const px = (x: number) => (x / ROAD.length) * W;
  const top = 26;
  const p = c.profile(BIN);
  p.forEach((v, i) => {
    ctx.fillStyle = speedColor(v);
    ctx.fillRect(px(i * BIN), top, px(BIN) + 0.7, 12);
  });
  ctx.textBaseline = 'alphabetic';
  // 넓은 이름이 겹치면 큰 나들목을 남긴다
  const order = [...INTERCHANGES].sort((a, b) => b.share - a.share);
  const placed: [number, number][] = [];
  for (const it of order) {
    const label = it.name.replace(/ (Rd|Ave|St)$/, '');
    const w = ctx.measureText(label).width;
    const l = Math.max(0, Math.min(W - w, px(it.x) - w / 2));
    if (placed.some(([a, b]) => l < b + 8 && l + w > a - 8)) continue;
    placed.push([l, l + w]);
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.fillText(label, l, 16);
  }
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  for (const it of INTERCHANGES) ctx.fillRect(px(it.x) - 0.5, top - 5, 1, 5);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2;
  ctx.strokeRect(px(focus), top - 3, Math.max(8, px(WINDOW)), 18);

  // 확대: 차로와 차
  const y0 = top + 30;
  const laneH = Math.min(30, (H - y0 - 6) / 4);
  const zx = (x: number) => ((x - focus) / WINDOW) * W;
  ctx.fillStyle = '#2a2d33';
  ctx.fillRect(0, y0, W, laneH * 3);
  INTERCHANGES.forEach((it, i) => {
    const a = entryX(i);
    if (a + ROAD.accelLane > focus && a < focus + WINDOW) {
      ctx.fillStyle = '#2a2d33';
      ctx.beginPath();
      ctx.moveTo(zx(a - 60), y0 + laneH * 4);
      ctx.lineTo(zx(a), y0 + laneH * 3);
      ctx.lineTo(zx(a + ROAD.accelLane), y0 + laneH * 3);
      ctx.lineTo(zx(a + ROAD.accelLane - 40), y0 + laneH * 4);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.fillText(`${it.name} 진입`, Math.max(4, zx(a + 60)), y0 + laneH * 4 + 12 > H ? H - 2 : y0 + laneH * 4 + 12);
    }
    const e = exitX(i);
    if (e > focus && e < focus + WINDOW) {
      ctx.fillStyle = '#2a2d33';
      ctx.beginPath();
      ctx.moveTo(zx(e - 90), y0 + laneH * 3);
      ctx.lineTo(zx(e), y0 + laneH * 3);
      ctx.lineTo(zx(e + 40), y0 + laneH * 4);
      ctx.lineTo(zx(e - 20), y0 + laneH * 4);
      ctx.fill();
    }
  });
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1;
  ctx.setLineDash([10, 14]);
  for (const l of [1, 2, 3]) {
    ctx.beginPath();
    ctx.moveTo(0, y0 + laneH * l);
    ctx.lineTo(W, y0 + laneH * l);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  const carH = Math.max(4, laneH * 0.42);
  for (const L of c.lanes) {
    for (const v of L) {
      const x = v.x + v.v * ahead;
      if (x < focus || x - v.len > focus + WINDOW) continue;
      ctx.fillStyle = speedColor(v.v * 3.6);
      const w = Math.max(5, zx(focus + v.len));
      ctx.beginPath();
      ctx.roundRect(zx(x) - w, y0 + laneH * (v.y + 0.5) - carH / 2, w, carH, 2);
      ctx.fill();
    }
  }
}

export default function Mode401({ onClose }: { onClose: () => void }) {
  const [preset, setPreset] = useState<(typeof PRESETS)[number]>(PRESETS[2]);
  const [rate, setRate] = useState(5);
  const [warm, setWarm] = useState(0);
  const [live, setLive] = useState<Record<Fleet, Live> | null>(null);
  const canvases = useRef<Partial<Record<Fleet, HTMLCanvasElement | null>>>({});
  const rateRef = useRef(rate);
  rateRef.current = rate;
  const focusRef = useRef(INTERCHANGES[4].x - 150);

  useEffect(() => {
    const seed = 1;
    const sims = FLEETS.map((f) => new Corridor({ fleet: f.id, demand: preset.demand, truckShare: 0.1, seed }));
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let shown = 0;
    setWarm(0);
    setLive(null);
    let timer = 0;
    // 화면 갱신과 따로, 짧게 나눠서 정체가 자리 잡을 때까지 미리 계산한다
    const prepare = () => {
      const until = performance.now() + 25;
      while (sims[1].time < WARM && performance.now() < until) for (const s of sims) s.step();
      setWarm(Math.min(1, sims[1].time / WARM));
      if (sims[1].time < WARM) timer = window.setTimeout(prepare, 0);
    };
    timer = window.setTimeout(prepare, 0);
    const frame = (now: number) => {
      const elapsed = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (sims[1].time >= WARM) {
        acc += elapsed * rateRef.current;
        while (acc >= 0.25) {
          for (const s of sims) s.step();
          acc -= 0.25;
        }
        if (now - shown > 500) {
          shown = now;
          setLive({ human: liveOf(sims[0]), tesla: liveOf(sims[1]) });
        }
      }
      FLEETS.forEach((f, i) => {
        const el = canvases.current[f.id];
        if (el && el.clientWidth) draw(el, sims[i], focusRef.current, sims[1].time < WARM ? 0 : acc);
      });
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, [preset]);

  const r = RESULTS[preset.demand];
  const saved = r.human.trip - r.tesla.trip;
  const pct = Math.round((saved / r.human.trip) * 100);
  const moveTo = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    if (e.clientY - box.top > 48 || (e.type === 'pointermove' && !e.buttons)) return;
    const x = ((e.clientX - box.left) / box.width) * ROAD.length - WINDOW / 2;
    focusRef.current = Math.max(0, Math.min(ROAD.length - WINDOW, x));
  };

  return (
    <div className="m401" role="dialog" aria-label="401 비교">
      <header>
        <div>
          <h1>Highway 401, 테슬라 로드라면</h1>
          <p>Hwy 427 → Yonge St 동쪽 방향 18km. 캐나다에서 가장 심한 병목 구간이에요.</p>
        </div>
        <button onClick={onClose}>주행 화면</button>
      </header>

      <div className="m401-bar">
        <div className="m401-seg" role="group" aria-label="교통량">
          {PRESETS.map((p) => (
            <button key={p.id} aria-pressed={p.id === preset.id} onClick={() => setPreset(p)}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="m401-seg" role="group" aria-label="배속">
          {RATES.map((s) => (
            <button key={s} aria-pressed={s === rate} onClick={() => setRate(s)}>
              {s}×
            </button>
          ))}
        </div>
      </div>

      <section className="m401-result">
        <div className="m401-big">
          <span>18km 통과 시간</span>
          <b>
            {r.human.trip.toFixed(1)}분 → <em>{r.tesla.trip.toFixed(1)}분</em>
          </b>
          <span>{saved >= 0.3 ? `한 번 지날 때 ${saved.toFixed(1)}분, ${pct}% 단축` : '한산할 때는 차이가 거의 없어요'}</span>
        </div>
        <dl>
          <div>
            <dt>평균 속도</dt>
            <dd>
              {Math.round(r.human.speed)} → <em>{Math.round(r.tesla.speed)}</em> km/h
            </dd>
          </div>
          <div>
            <dt>막힌 구간 (40km/h 미만)</dt>
            <dd>
              {r.human.jam.toFixed(1)} → <em>{r.tesla.jam.toFixed(1)}</em> km
            </dd>
          </div>
          <div>
            <dt>한 시간에 빠져나간 차</dt>
            <dd>
              {Math.round(r.human.done).toLocaleString()} → <em>{Math.round(r.tesla.done).toLocaleString()}</em>대
            </dd>
          </div>
        </dl>
        <small>시뮬레이션 {r.human.runs}회 평균. 아래는 그중 한 번을 실시간으로 보여줘요.</small>
      </section>

      {FLEETS.map((f) => (
        <section key={f.id} className={`m401-road ${f.id}`}>
          <div className="m401-title">
            <h2>{f.title}</h2>
            <span>{f.sub}</span>
            {live && (
              <b>
                지금 {Math.round(live[f.id].speed)}km/h{live[f.id].jam > 0 && ` · 정체 ${live[f.id].jam.toFixed(1)}km`}
              </b>
            )}
          </div>
          <canvas ref={(el) => (canvases.current[f.id] = el)} onPointerDown={moveTo} onPointerMove={moveTo} />
          {warm < 1 && <div className="m401-warm">교통 상황을 만드는 중 {Math.round(warm * 100)}%</div>}
        </section>
      ))}
      <p className="m401-hint">위쪽 색 띠를 누르거나 끌면 그 구간을 확대해서 볼 수 있어요. 초록은 원활, 빨강은 정체예요.</p>

      <section className="m401-why">
        <h2>왜 필요할까요?</h2>
        <p>
          이 구간의 정체로 해마다 약 <b>322만 시간</b>, <b>8,200만 달러</b>어치의 시간이 사라져요 (CAA, 2015년 자료).
          차들이 서로 신호를 주고받으면 도로를 넓히지 않고도 정체를 줄일 수 있어요.
        </p>
        <h2>어떻게 계산했나요?</h2>
        <ul>
          <li>테슬라 로드 쪽은 모든 차량이 테슬라이고 V2V로 연결됐다고 가정했어요. 지금 판매되는 기능이 아닌 콘셉트예요.</li>
          <li>두 도로의 교통량, 앞차와의 간격, 희망 속도, 트럭 비율(10%)은 같아요. 차이는 반응 지연과 V2V 협력뿐이에요.</li>
          <li>실제 401은 급행과 일반 차로가 나뉜 12~16차로예요. 여기서는 한 방향 3차로로 단순하게 만들었어요.</li>
          <li>교통량은 러시아워의 평균 속도가 약 50km/h가 되도록 맞췄고, 나들목별 드나드는 차의 비율은 가정값이에요.</li>
        </ul>
      </section>
    </div>
  );
}
