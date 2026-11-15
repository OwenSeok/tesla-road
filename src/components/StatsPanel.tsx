import { CONFIG } from '../sim/config';
import type { Car, SimStats } from '../sim/types';

export function StatsPanel({ stats }: { stats: SimStats }) {
  const items: [string, string][] = [
    ['시뮬레이션 시간', `${stats.time.toFixed(1)}s`],
    ['주행 중', `${stats.active}대`],
    ['진입 대기', `${stats.queued}대`],
    ['평균 속도', `${stats.avgSpeedKmh.toFixed(0)} km/h`],
    ['처리량', `${stats.throughputPerMin.toFixed(0)} 대/분`],
    ['도착', `${stats.exited}대`],
    ['출구 놓침', `${stats.missed}회`],
    ['공사 회피 합류/우회 중', `${stats.merging}대`],
    ['비상차선 주행', `${stats.onShoulder}대`],
    ['양보 중', `${stats.yielding}대`],
  ];
  return (
    <div className="stats">
      {items.map(([k, v]) => (
        <div key={k} className="stat">
          <span>{k}</span>
          <b>{v}</b>
        </div>
      ))}
    </div>
  );
}

export function Legend() {
  return (
    <div className="legend">
      {CONFIG.exits.map((e) => (
        <span key={e.name}>
          <i style={{ background: e.color }} /> 출구 {e.name}
        </span>
      ))}
      <span>
        <i style={{ background: CONFIG.through.color }} /> 통과
      </span>
      <span>
        <i className="outline" /> 공사 회피 합류/우회
      </span>
      <span>
        <i className="closed" /> 비상차선 폐쇄
      </span>
      <span>
        <i style={{ background: '#ffd400' }} /> 깜빡이(V2V 공유)
      </span>
      <span>
        <i style={{ background: '#ff2020' }} /> 양보/제동
      </span>
    </div>
  );
}

export function CarInspector({ car }: { car: Car | null }) {
  if (!car) {
    return <div className="inspector empty">차를 클릭하면 에이전트 상태를 볼 수 있어요.</div>;
  }
  const dest =
    car.exitIndex >= 0 ? `출구 ${CONFIG.exits[car.exitIndex].name}` : CONFIG.through.name;
  const rows: [string, string][] = [
    ['ID', `#${car.id}`],
    ['목적지', dest],
    ['남은 거리', `${Math.max(0, car.destination - car.x).toFixed(0)} m`],
    ['속도', `${(car.v * 3.6).toFixed(0)} / ${(car.v0 * 3.6).toFixed(0)} km/h`],
    ['현재 차선', `${car.lane}차선`],
    ['목표 차선', `${car.targetLane}차선`],
    ['신호', car.intentLane ? `${car.intentLane}차선으로 변경 대기` : '-'],
    ['공사 정보', car.knownZone ? `${car.knownZone.lane}차선 공사 인지` : '없음'],
    ['상태', car.merging ? '공사 회피 합류' : car.yielding ? '양보 중' : '정상 주행'],
  ];
  return (
    <div className="inspector">
      <h3>
        <i style={{ background: car.color }} /> 에이전트 #{car.id}
      </h3>
      {rows.map(([k, v]) => (
        <div key={k} className="stat">
          <span>{k}</span>
          <b>{v}</b>
        </div>
      ))}
    </div>
  );
}
