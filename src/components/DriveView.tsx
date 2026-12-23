import { useEffect, useRef, useState } from 'react';
import { CONFIG } from '../sim/config';
import type { Car } from '../sim/types';
import type { World } from '../sim/world';
import { DriveScene, type Sky } from '../render/scene3d';

interface Props {
  world: World;
  /** 5Hz 스냅샷 (HUD 글자용). 원근 화면은 매 프레임 world에서 직접 읽는다 */
  car: Car | null;
  selectedId: number | null;
  v2v: boolean;
  sky: Sky;
  clock: string;
  onSelect: (id: number) => void;
  onSky: () => void;
  onMap: () => void;
  full: boolean;
  onFull: () => void;
  /** 다른 화면이 덮고 있으면 3D를 그리지 않는다 */
  active: boolean;
}

const PAINTS: [string, number][] = [
  ['블루', 0x2468b8],
  ['펄 화이트', 0xf1f2f4],
  ['블랙', 0x14161a],
  ['스텔스 그레이', 0x53575e],
  ['퀵실버', 0xaeb4bd],
  ['레드', 0xa80f1e],
];

const laneName = (lane: number) => (lane === 0 || lane === 4 ? '비상차선' : `${lane}차선`);

function alertFor(car: Car): { text: string; tone: 'info' | 'warn' } | null {
  const z = car.knownZone;
  if (Math.abs(car.lane - car.laneY) > 0.05) {
    return { text: `${laneName(car.lane)}으로 차선 변경 중`, tone: 'info' };
  }
  if (car.intentLane !== null) {
    return { text: `${laneName(car.intentLane)} 진입 틈을 찾는 중`, tone: 'warn' };
  }
  if (z && car.x < z.start && z.start - car.x < CONFIG.construction.v2vLookahead) {
    return { text: `${Math.round(z.start - car.x)}m 앞 ${z.lane}차선 공사`, tone: 'warn' };
  }
  if (car.yielding) return { text: '합류 차량에 양보 중', tone: 'info' };
  if (car.lane === 0) return { text: '비상차선 주행 중', tone: 'info' };
  return null;
}

export function DriveView({ world, car, selectedId, v2v, sky, clock, onSelect, onSky, onMap, full, onFull, active }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<DriveScene | null>(null);
  const dragRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const idRef = useRef(selectedId);
  idRef.current = selectedId;
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    const scene = new DriveScene(stageRef.current!);
    sceneRef.current = scene;
    let raf = 0;
    const frame = () => {
      if (activeRef.current) scene.render(world, idRef.current);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      scene.dispose();
      sceneRef.current = null;
    };
  }, [world]);

  const [paint, setPaint] = useState(() => Number(localStorage.getItem('paint')) || PAINTS[0][1]);
  useEffect(() => {
    if (sceneRef.current) sceneRef.current.egoPaint = paint;
    localStorage.setItem('paint', String(paint));
  }, [paint, world]);

  useEffect(() => {
    sceneRef.current?.setSky(sky);
  }, [sky, world]);

  const zone = world.zone;
  const limited =
    car && zone && car.lane !== 0 && car.x > zone.start - 60 && car.x < zone.end;
  const alert = car ? alertFor(car) : null;
  const remaining = car ? Math.max(0, car.destination - car.x) : 0;
  const eta = car ? Math.round(remaining / Math.max(car.v, 3)) : 0;
  const dest =
    car && (car.exitIndex >= 0 ? `출구 ${CONFIG.exits[car.exitIndex].name}` : CONFIG.through.name);

  const next = car ? CONFIG.exits.find((e) => e.x > car.x) : undefined;
  const leaving = !!car && !!next && car.exitIndex >= 0 && CONFIG.exits[car.exitIndex] === next;
  // 공사 구간 밖에서는 이 도로에서 차들이 내는 최고 속도를 표시한다
  const limit = Math.round(((limited ? CONFIG.construction.speedLimit : CONFIG.desiredSpeed.max) * 3.6) / 10) * 10;
  const night = sky === 'night';
  // 차선 변경 신호 또는 출구로 빠지기 직전의 방향지시등
  const heading = car ? (car.intentLane ?? car.lane) - car.laneY : 0;
  const signal = Math.abs(heading) > 0.05 ? Math.sign(heading) : leaving && next!.x - car!.x < 150 ? 1 : 0;
  const progress = car ? Math.min(1, Math.max(0, car.x / car.destination)) * 100 : 0;
  const power = car ? Math.max(-1, Math.min(1, car.a / 2.5)) : 0;
  const arrival = new Date(Date.now() + eta * 1000).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
  const km = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)}km` : `${Math.round(m)}m`);

  return (
    <section className="drive">
      {/* 드래그: 가상 카메라 회전 · 더블클릭: 원위치 · 차 클릭: 그 차 따라가기 */}
      <div
        ref={stageRef}
        className="stage"
        onPointerDown={(e) => {
          dragRef.current = { x: e.clientX, y: e.clientY, moved: false };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = dragRef.current;
          const scene = sceneRef.current;
          if (!d || !scene) return;
          const dx = e.clientX - d.x;
          const dy = e.clientY - d.y;
          if (!d.moved && Math.hypot(dx, dy) < 4) return;
          scene.yaw -= dx * 0.006;
          scene.pitch = Math.min(1.35, Math.max(0.1, scene.pitch + dy * 0.004));
          dragRef.current = { x: e.clientX, y: e.clientY, moved: true };
        }}
        onPointerUp={(e) => {
          const d = dragRef.current;
          dragRef.current = null;
          if (!d || d.moved) return;
          const r = e.currentTarget.getBoundingClientRect();
          const id = sceneRef.current?.pick(e.clientX - r.left, e.clientY - r.top) ?? null;
          if (id !== null) onSelect(id);
        }}
        onDoubleClick={() => {
          const scene = sceneRef.current;
          if (scene) {
            scene.yaw = 0;
            scene.pitch = 0.36;
          }
        }}
      />

      <div className="power" title="전력 게이지">
        <i
          className={power < 0 ? 'regen' : ''}
          style={power < 0 ? { top: '50%', height: `${-power * 50}%` } : { bottom: '50%', height: `${power * 50}%` }}
        />
      </div>

      <div className="hud">
        <div className="hud-top">
          <div className="gear">
            {['P', 'R', 'N', 'D'].map((g) => (
              <span key={g} className={g === 'D' ? 'on' : ''}>
                {g}
              </span>
            ))}
          </div>
          <span className="battery">
            <i /> 78%
          </span>
          {signal !== 0 && (
            <svg className={signal < 0 ? 'signal left' : 'signal'} viewBox="0 0 24 24" aria-label={signal < 0 ? '왼쪽 방향지시등' : '오른쪽 방향지시등'}>
              <path d="M3 9h9V4l9 8-9 8v-5H3z" />
            </svg>
          )}
        </div>
        <div className="hud-main">
          <div>
            <div className="speed">{car ? Math.round(car.v * 3.6) : '--'}</div>
            <div className="unit">km/h</div>
          </div>
          {car && (
            <div className="next-turn">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d={leaving ? 'M7 21V13l9-8M10 4.500h6.500V11' : 'M12 21V4M6 10l6-6 6 6'} />
              </svg>
              <div>
                <b>{next ? km(next.x - car.x) : '직진'}</b>
                <span>{next ? `출구 ${next.name}${leaving ? '로 나가기' : ' 지나기'}` : '도로 끝까지'}</span>
              </div>
            </div>
          )}
        </div>
        <div className={v2v ? 'self-driving on' : 'self-driving'}>
          <b>Self-Driving</b>
          <span>{v2v ? 'V2V 협력' : 'V2V 끊김'}</span>
        </div>
        {car && (
          <div className="driven">
            <b>{km(Math.max(0, car.x))}</b>
            <span>주행</span>
          </div>
        )}
        <div className={limited ? 'limit active' : 'limit'} title={limited ? '공사 구간 제한 속도' : '도로 최고 속도'}>
          {limit}
        </div>
        {sky !== 'day' && (
          <svg className="beam" viewBox="0 0 24 24" aria-label="전조등 켜짐">
            <path d="M13 6c5 0 8 2.500 8 6s-3 6-8 6c1.500-4 1.500-8 0-12zM9 7L3 8.500M9 12H3M9 17l-6-1.500" />
          </svg>
        )}
        {alert && <span className={`alert ${alert.tone}`}>{alert.text}</span>}
      </div>

      <div className="topbar">
        <span>{clock}</span>
        <span>{night ? '☾' : '☀'} 18°C</span>
      </div>

      <div className="hud-bottom">
        <div className="hud-buttons">
          <button className="map-button" onClick={onMap}>
            지도
          </button>
          <button onClick={onSky} title={{ day: '노을로', dusk: '밤으로', night: '낮으로' }[sky]}>
            {{ day: '◒', dusk: '☾', night: '☀' }[sky]}
          </button>
          <button onClick={onFull} title={full ? '전체화면 끝내기' : '전체화면'} aria-label={full ? '전체화면 끝내기' : '전체화면'}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d={full ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'} />
            </svg>
          </button>
        </div>
        {car ? (
          <div className="trip">
            <div className="trip-row">
              <b>{arrival}</b>
              <span>
                <b>{eta}초</b> <b>{km(remaining)}</b>
              </span>
            </div>
            <div className="trip-row dim">
              <span>
                <i style={{ background: car.color }} /> {dest} · 차량 #{car.id}
              </span>
              <span>
                {laneName(car.lane)}
                {car.targetLane !== car.lane && ` → ${laneName(car.targetLane)}`}
              </span>
            </div>
            <div className="progress" title={`경로의 ${Math.round(progress)}% 주행`}>
              <i style={{ left: `${progress}%` }} />
            </div>
            <div className="paints">
              {PAINTS.map(([name, color]) => (
                <button
                  key={name}
                  title={name}
                  aria-label={`차량 색상 ${name}`}
                  aria-pressed={paint === color}
                  style={{ background: `#${color.toString(16).padStart(6, '0')}` }}
                  onClick={() => setPaint(color)}
                />
              ))}
            </div>
          </div>
        ) : (
          <div className="trip">주행 중인 차량을 기다리는 중</div>
        )}
      </div>
    </section>
  );
}
