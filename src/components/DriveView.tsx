import { useEffect, useRef, useState } from 'react';
import { CONFIG } from '../sim/config';
import type { Car } from '../sim/types';
import type { World } from '../sim/world';
import { DriveScene } from '../render/scene3d';

interface Props {
  world: World;
  /** 5Hz 스냅샷 (HUD 글자용). 원근 화면은 매 프레임 world에서 직접 읽는다 */
  car: Car | null;
  selectedId: number | null;
  v2v: boolean;
  onSelect: (id: number) => void;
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

export function DriveView({ world, car, selectedId, v2v, onSelect }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<DriveScene | null>(null);
  const dragRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const idRef = useRef(selectedId);
  idRef.current = selectedId;

  useEffect(() => {
    const scene = new DriveScene(stageRef.current!);
    sceneRef.current = scene;
    let raf = 0;
    const frame = () => {
      scene.render(world, idRef.current);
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

  const zone = world.zone;
  const limited =
    car && zone && car.lane !== 0 && car.x > zone.start - 60 && car.x < zone.end;
  const alert = car ? alertFor(car) : null;
  const remaining = car ? Math.max(0, car.destination - car.x) : 0;
  const eta = car ? Math.round(remaining / Math.max(car.v, 3)) : 0;
  const dest =
    car && (car.exitIndex >= 0 ? `출구 ${CONFIG.exits[car.exitIndex].name}` : CONFIG.through.name);

  const next = car ? CONFIG.exits.find((e) => e.x > car.x) : undefined;

  return (
    <section className="drive">
      <div className="drive-top">
        <div className="gear">
          {['P', 'R', 'N', 'D'].map((g) => (
            <span key={g} className={g === 'D' ? 'on' : ''}>
              {g}
            </span>
          ))}
        </div>
        <span className="battery">
          78% <i />
        </span>
      </div>

      <div className="speedo">
        <div className={v2v ? 'wheel on' : 'wheel'} title={v2v ? 'V2V 협력 주행' : 'V2V 끊김'}>
          <svg viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="9" />
            <path d="M3.5 10.5c5-2 12-2 17 0M12 14v7M9.5 12.5h5" />
          </svg>
        </div>
        <div className="speed">{car ? Math.round(car.v * 3.6) : '--'}</div>
        <div className="unit">km/h</div>
        {limited && (
          <div className="limit" title="공사 구간 제한 속도">
            {Math.round(CONFIG.construction.speedLimit * 3.6)}
          </div>
        )}
      </div>

      {car && (
        <div className="next-turn">
          <b>↱ {next ? `${Math.round(next.x - car.x)}m` : '직진'}</b>
          <span>{next ? `출구 ${next.name}` : '도로 끝까지'}</span>
        </div>
      )}

      <div className="alert-slot">
        {alert && <span className={`alert ${alert.tone}`}>{alert.text}</span>}
      </div>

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

      {car ? (
        <div className="trip">
          <div className="trip-head">
            <i style={{ background: car.color }} />
            <b>{dest}</b>
            <span>차량 #{car.id}</span>
          </div>
          <div className="trip-grid">
            <div>
              <span>남은 거리</span>
              <b>{remaining >= 1000 ? `${(remaining / 1000).toFixed(1)}km` : `${Math.round(remaining)}m`}</b>
            </div>
            <div>
              <span>도착까지</span>
              <b>{eta}초</b>
            </div>
            <div>
              <span>현재 차선</span>
              <b>{laneName(car.lane)}</b>
            </div>
            <div>
              <span>목표 차선</span>
              <b>{laneName(car.targetLane)}</b>
            </div>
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
        <div className="trip empty">주행 중인 차량을 기다리는 중</div>
      )}
    </section>
  );
}
