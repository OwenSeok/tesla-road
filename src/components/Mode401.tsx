import { useEffect, useRef, useState } from 'react';
import { Corridor, type Fleet, type Snapshot } from '../sim401/engine';
import { PRESETS } from '../sim401/presets';
import { INTERCHANGES, LINKS, RAMPS, ROAD, SEGS, isRamp, type RoadId } from '../sim401/road';
import results from '../sim401/results.json';
import { across, nearest, spot } from '../sim401/geo';
import { drawMap, fit, type Camera } from '../sim401/mapView';
import { speedColor } from '../sim401/speedColor';
import { Why401 } from './Why401';
import './Mode401.css';

interface Result {
  speed: number;
  trip: number;
  express: number;
  collector: number;
  tripMin: number;
  tripMax: number;
  jam: number;
  done: number;
  waiting: number;
  entry: number;
  runs: number;
}
const RESULTS = results as unknown as Record<string, Record<Fleet, Result>>;

const FLEETS: { id: Fleet; title: string; sub: string }[] = [
  { id: 'human', title: '지금의 401', sub: '사람이 운전하는 일반 차량' },
  { id: 'tesla', title: '테슬라 로드 401', sub: '모든 차량이 테슬라, V2V로 연결' },
];
const RATES = [1, 5, 20];
/** 차로 화면의 줄 수: 급행 5줄, 틈, 일반 6줄, 아래에서 올라오는 진입로 */
const ROWS = 12.6;
/** 차로 화면에서는 진입로의 마지막 부분만 보인다 (m) */
const RAMP_VIEW = 160;
const rowOf = (road: 'M' | 'E' | 'C', y: number, x: number): number => {
  if (road === 'E') return y;
  if (road === 'C') return y + 5.6;
  // 갈라지기 전에는 한 덩어리였다가 갈림길 앞에서 벌어진다
  const t = Math.max(0, Math.min(1, (x - ROAD.split + 250) / 250));
  return y + Math.max(0, Math.min(1, y - 2)) * 3.6 * t * t * (3 - 2 * t);
};
/** 진입로는 이어질 차로보다 한 줄 남짓 아래에서 올라온다 */
const rampDrop = (road: RoadId, x: number): number => {
  if (!isRamp(road)) return 0;
  const t = Math.max(0, Math.min(1, (RAMPS[Number(road.slice(1))].x - x) / (RAMP_VIEW * 0.75)));
  return 1.3 * t * t * (3 - 2 * t);
};
/** 차로 화면에 담는 도로 길이 (m): 좁은 화면에서는 짧게 */
const windowFor = (width: number) => Math.max(400, Math.min(900, width * 1.1));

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

function drawLanes(canvas: HTMLCanvasElement, c: Corridor, focus: number, WINDOW: number, ahead: number): void {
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

  // 급행은 위쪽, 일반은 아래쪽 줄. 연결로는 그 사이를 건너간다
  const laneH = (H - 18) / ROWS;
  const zx = (x: number) => ((x - focus) / WINDOW) * W;
  const zy = (road: RoadId, y: number, x: number) => (across(road, y, x, rowOf) + 0.5 + rampDrop(road, x)) * laneH;
  ctx.strokeStyle = '#2a2d33';
  ctx.lineWidth = laneH - 1;
  const to = focus + WINDOW;
  for (const g of SEGS) {
    if (g.to < focus || g.from > to) continue;
    const start = isRamp(g.road) ? g.to - RAMP_VIEW : g.from;
    if (start > to) continue;
    const [a, b] = [Math.max(start, focus - 20), Math.min(g.to, to + 20)];
    ctx.beginPath();
    for (let x = a; ; x = Math.min(b, x + 20)) {
      if (x === a) ctx.moveTo(zx(x), zy(g.road, g.slot, x));
      else ctx.lineTo(zx(x), zy(g.road, g.slot, x));
      if (x >= b) break;
    }
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  let free = 0;
  const marks = INTERCHANGES.flatMap((it) => [...it.offs.map((o) => ({ x: o.x, text: `${it.name} 출구` })), ...it.ons.map((o) => ({ x: o.x, text: `${it.name} 진입` }))]);
  for (const o of LINKS) marks.push({ x: o.x, text: o.road === 'E' ? '급행 → 일반' : '일반 → 급행' });
  for (const m of marks.sort((a, b) => a.x - b.x)) {
    if (m.x < focus || m.x > to) continue;
    const w = ctx.measureText(m.text).width;
    const x = Math.min(W - w, zx(m.x));
    if (x < free) continue;
    free = x + w + 10;
    ctx.fillText(m.text, x, H - 4);
  }
  const carH = Math.max(3.5, laneH * 0.5);
  for (const L of c.lanes) {
    for (const v of L) {
      const x = v.x + v.v * ahead;
      if (x < focus || x - v.len > to || (isRamp(v.road) && v.x - v.len < v.seg.to - RAMP_VIEW)) continue;
      ctx.fillStyle = speedColor(v.v * 3.6);
      const w = Math.max(4, zx(focus + v.len));
      ctx.beginPath();
      ctx.roundRect(zx(x) - w, zy(v.road, v.y, x) - carH / 2, w, carH, 2);
      ctx.fill();
    }
  }
}

export default function Mode401({ onClose }: { onClose: () => void }) {
  const [preset, setPreset] = useState<(typeof PRESETS)[number]>(PRESETS[2]);
  const [rate, setRate] = useState(5);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [live, setLive] = useState<Record<Fleet, Live> | null>(null);
  const canvases = useRef<Partial<Record<Fleet, HTMLCanvasElement | null>>>({});
  const maps = useRef<Partial<Record<Fleet, HTMLCanvasElement | null>>>({});
  /** 두 지도가 함께 움직인다. null = 전체 보기 */
  const cam = useRef<Camera | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const rateRef = useRef(rate);
  rateRef.current = rate;
  const focusRef = useRef(ROAD.split - 450);

  useEffect(() => {
    const seed = 1;
    const sims = FLEETS.map((f) => new Corridor({ fleet: f.id, demand: preset.demand, truckShare: 0.1, seed }));
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let shown = 0;
    setReady(false);
    setFailed(false);
    setLive(null);
    let ok = false;
    let gone = false;
    // 정체가 자리 잡은 상태를 저장해 둔 파일에서 바로 시작한다
    Promise.all(
      FLEETS.map((f) =>
        fetch(`${import.meta.env.BASE_URL}sim401/${preset.id}-${f.id}.json`).then((r) => {
          if (!r.ok) throw new Error(String(r.status));
          return r.json() as Promise<Snapshot>;
        }),
      ),
    ).then(
      (saved) => {
        if (gone) return;
        saved.forEach((s, i) => sims[i].load(s));
        ok = true;
        setReady(true);
      },
      () => !gone && setFailed(true),
    );
    const frame = (now: number) => {
      const elapsed = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (ok) {
        acc += elapsed * rateRef.current;
        // 느린 기기에서는 화면이 끊기지 않게 배속을 다 따라가지 않는다
        const until = performance.now() + 14;
        while (acc >= 0.25 && performance.now() < until) {
          for (const s of sims) s.step();
          acc -= 0.25;
        }
        acc = Math.min(acc, 0.5);
        if (now - shown > 500) {
          shown = now;
          setLive({ human: liveOf(sims[0]), tesla: liveOf(sims[1]) });
        }
      }
      FLEETS.forEach((f, i) => {
        const el = canvases.current[f.id];
        const map = maps.current[f.id];
        const ahead = Math.min(acc, 0.25);
        if (el && el.clientWidth) drawLanes(el, sims[i], focusRef.current, windowFor(el.clientWidth), ahead);
        if (map && map.clientWidth) drawMap(map, sims[i], cam.current ?? fit(map.clientWidth, map.clientHeight), focusRef.current, windowFor(map.clientWidth), ahead);
      });
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      gone = true;
    };
  }, [preset]);

  const r = RESULTS[preset.demand];
  const gain = r.tesla.speed - r.human.speed;
  const camera = () => {
    const el = maps.current.human!;
    return { el, base: fit(el.clientWidth, el.clientHeight), now: cam.current ?? fit(el.clientWidth, el.clientHeight) };
  };
  /** 화면의 한 점을 붙잡고 확대·축소한다 */
  const zoomBy = (k: number, px?: number, py?: number) => {
    const { el, base, now } = camera();
    const z = Math.min(3, now.z * k);
    if (z <= base.z * 1.02) {
      cam.current = null;
      setZoomed(false);
      return;
    }
    // 버튼으로 확대하면 보고 있는 구간으로 들어간다
    const at = spot(focusRef.current + windowFor(el.clientWidth) / 2);
    const dx = px === undefined ? 0 : px - el.clientWidth / 2;
    const dy = py === undefined ? 0 : el.clientHeight / 2 - py;
    const hold = px === undefined && !cam.current ? { x: at.x, y: at.y } : { x: now.x + dx / now.z, y: now.y + dy / now.z };
    cam.current = { x: hold.x - dx / z, y: hold.y - dy / z, z };
    setZoomed(true);
  };
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(0);
  const mapDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    if (!fingers.current.size) moved.current = 0;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const mapMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const old = fingers.current.get(e.pointerId);
    if (!old) return;
    const [dx, dy] = [e.clientX - old.x, e.clientY - old.y];
    moved.current += Math.hypot(dx, dy);
    const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1];
    if (other) {
      const box = e.currentTarget.getBoundingClientRect();
      const before = Math.hypot(old.x - other.x, old.y - other.y);
      const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (before > 10) zoomBy(after / before, (e.clientX + other.x) / 2 - box.left, (e.clientY + other.y) / 2 - box.top);
    } else if (cam.current) {
      cam.current = { ...cam.current, x: cam.current.x - dx / cam.current.z, y: cam.current.y + dy / cam.current.z };
    }
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const mapUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const tap = fingers.current.size === 1 && moved.current < 8 && e.type === 'pointerup';
    fingers.current.delete(e.pointerId);
    if (!tap) return;
    // 도로를 누르면 그 구간의 차로를 아래에 보여 준다
    const { el, now } = camera();
    const box = e.currentTarget.getBoundingClientRect();
    const hit = nearest(now.x + (e.clientX - box.left - el.clientWidth / 2) / now.z, now.y - (e.clientY - box.top - el.clientHeight / 2) / now.z);
    if (hit.distance * now.z > 60) return;
    const w = windowFor(el.clientWidth);
    focusRef.current = Math.max(0, Math.min(ROAD.length - w, hit.x - w / 2));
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
          <span>전체 평균 속도 (진입로와 그 앞에서 기다린 시간 포함)</span>
          <b>
            {Math.round(r.human.speed)} → <em>{Math.round(r.tesla.speed)}</em> km/h
          </b>
          <span>{gain >= 3 ? `${Math.round((gain / r.human.speed) * 100)}% 빨라져요` : gain <= -3 ? '아직 테슬라 로드가 더 느려요' : '전체로 보면 아직 거의 같아요'}</span>
        </div>
        <dl>
          <div>
            <dt>본선을 끝까지 달린 차의 18km 통과 시간</dt>
            <dd>
              {r.human.trip.toFixed(1)} → <em>{r.tesla.trip.toFixed(1)}</em>분
            </dd>
          </div>
          <div>
            <dt>진입로에 도착해 401에 들어서기까지 (들어선 차 평균)</dt>
            <dd>
              {r.human.entry.toFixed(1)} → <em>{r.tesla.entry.toFixed(1)}</em>분
            </dd>
          </div>
          <div>
            <dt>한 시간 뒤 진입로 밖까지 밀린 차</dt>
            <dd>
              {Math.round(r.human.waiting).toLocaleString()} → <em>{Math.round(r.tesla.waiting).toLocaleString()}</em>대
            </dd>
          </div>
          <div>
            <dt>급행으로만 갈 때</dt>
            <dd>
              {r.human.express.toFixed(1)} → <em>{r.tesla.express.toFixed(1)}</em>분
            </dd>
          </div>
          <div>
            <dt>일반으로만 갈 때</dt>
            <dd>
              {r.human.collector.toFixed(1)} → <em>{r.tesla.collector.toFixed(1)}</em>분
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

      <div className="m401-roads">
        {FLEETS.map((f) => (
          <section key={f.id} className={`m401-road ${f.id}`}>
            <div className="m401-title">
              <h2>{f.title}</h2>
              <span>{f.sub}</span>
              <b>{live ? `도로 위 ${Math.round(live[f.id].speed)}km/h${live[f.id].jam > 0 ? ` · 정체 ${live[f.id].jam.toFixed(1)}km` : ''}` : '\u00a0'}</b>
            </div>
            <div className="m401-map">
              <canvas
                ref={(el) => (maps.current[f.id] = el)}
                role="img"
                aria-label={`${f.title} 지도`}
                style={{ touchAction: zoomed ? 'none' : 'pan-y' }}
                onPointerDown={mapDown}
                onPointerMove={mapMove}
                onPointerUp={mapUp}
                onPointerCancel={mapUp}
                onDoubleClick={(e) => {
                  const box = e.currentTarget.getBoundingClientRect();
                  zoomBy(2.5, e.clientX - box.left, e.clientY - box.top);
                }}
              />
              <div className="m401-zoom">
                <button onClick={() => zoomBy(2.5)} aria-label="확대">＋</button>
                <button onClick={() => zoomBy(0.4)} aria-label="축소" disabled={!zoomed}>－</button>
              </div>
              <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
                © OpenStreetMap contributors
              </a>
              {!ready && <div className="m401-warm">{failed ? '교통 상황을 불러오지 못했어요. 새로고침해 주세요.' : '교통 상황을 불러오는 중'}</div>}
            </div>
            <canvas className="m401-lanes" ref={(el) => (canvases.current[f.id] = el)} role="img" aria-label={`${f.title} 차로 확대`} />
          </section>
        ))}
      </div>
      <p className="m401-hint">지도에서 401을 누르면 흰 테두리 구간의 차로가 아래에 보여요. 위쪽 줄이 급행, 아래쪽 줄이 일반이에요. 확대하면 진입로와 차가 한 대씩 보여요. 초록은 원활, 빨강은 정체예요.</p>

      <Why401 />

      <section className="m401-why">
        <h2>왜 필요할까요?</h2>
        <p>
          이 구간의 정체로 해마다 약 <b>322만 시간</b>, <b>8,200만 달러</b>어치의 시간이 사라져요 (CAA, 2015년 자료).
          도로를 넓히지 않고, 차들이 서로 신호를 주고받아 이 시간을 줄이는 게 목표예요.
        </p>
        <h2>어떻게 계산했나요?</h2>
        <ul>
          <li>테슬라 로드 쪽은 모든 차량이 테슬라이고 V2V로 연결됐다고 가정했어요. 지금 판매되는 기능이 아닌 콘셉트예요.</li>
          <li>두 도로의 교통량, 앞차와의 간격, 희망 속도, 트럭 비율(10%)은 같아요. 차이는 반응 지연과 V2V 협력뿐이에요.</li>
          <li>차로 수, 급행과 일반이 갈라지는 곳, 둘을 잇는 연결로, 진입로와 출구 위치는 실제 지도(OpenStreetMap)를 따랐어요. 동쪽 방향만 계산해요.</li>
          <li>진입로 길이는 276m~1.3km로 실제 지도와 같고, 두 도로가 똑같아요. 진입로에서 보낸 시간도 모두 넣었어요. 진입로 속도(시속 72~90km)는 가정값이에요.</li>
          <li>전체 교통량은 공개된 하루 교통량(Weston Rd~Hwy 400 약 42만 대, Yonge St 부근 약 36만 대)에 맞췄어요. 나들목별로 드나드는 차와 급행을 고르는 비율은 가정값이에요.</li>
          <li>테슬라는 갈 길을 미리 알고 최대 3km 전부터 자연스러운 틈에 차로를 옮긴다고 봤어요. 사람은 1.5km 전부터예요.</li>
        </ul>
      </section>
    </div>
  );
}
