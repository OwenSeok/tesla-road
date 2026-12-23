import { CONFIG } from '../sim/config';
import type { SimStats } from '../sim/types';

export function StatsPanel({ stats }: { stats: SimStats }) {
  const items: [string, string][] = [
    ['평균 속도', `${stats.avgSpeedKmh.toFixed(0)} km/h`],
    ['처리량', `${stats.throughputPerMin.toFixed(0)} 대/분`],
    ['주행 중', `${stats.active}대`],
    ['진입 대기', `${stats.queued}대`],
    ['도착', `${stats.exited}대`],
    ['출구 놓침', `${stats.missed}회`],
    ['합류/우회', `${stats.merging}대`],
    ['비상차선', `${stats.onShoulder}대`],
    ['양보 중', `${stats.yielding}대`],
    ['경과 시간', `${stats.time.toFixed(0)}s`],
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
