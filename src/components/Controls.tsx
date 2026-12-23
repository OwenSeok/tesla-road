import { CONFIG, type DriveLane } from '../sim/config';

interface Props {
  paused: boolean;
  speed: number;
  autoRate: number;
  zoneActive: boolean;
  zoneLane: DriveLane;
  zoneStart: number;
  v2v: boolean;
  emergency: boolean;
  emergencyLane2: boolean;
  showLinks: boolean;
  overview: boolean;
  onToggleOverview: () => void;
  onSpawn: (n: number) => void;
  onTogglePause: () => void;
  onSpeed: (v: number) => void;
  onAutoRate: (v: number) => void;
  onToggleZone: () => void;
  onZoneLane: (lane: DriveLane) => void;
  onZoneStart: (start: number) => void;
  onToggleV2V: () => void;
  onToggleEmergency: () => void;
  onToggleEmergencyLane2: () => void;
  onToggleLinks: () => void;
  onReset: () => void;
}

const SPEEDS = [0.25, 0.5, 1, 2, 4];

export function Controls(p: Props) {
  return (
    <div className="controls">
      <section>
        <h3>차량</h3>
        <div className="row">
          <button onClick={() => p.onSpawn(1)}>+1 스폰</button>
          <button onClick={() => p.onSpawn(10)}>+10 스폰</button>
          <button className="ghost" onClick={p.onReset}>
            초기화
          </button>
        </div>
        <label className="slider">
          자동 스폰 <b>{p.autoRate}</b> 대/분
          <input
            type="range"
            min={0}
            max={120}
            step={5}
            value={p.autoRate}
            onChange={(e) => p.onAutoRate(Number(e.target.value))}
          />
        </label>
      </section>

      <section>
        <h3>시뮬레이션</h3>
        <div className="row">
          <button className={p.paused ? 'primary' : ''} onClick={p.onTogglePause}>
            {p.paused ? '▶ 재생' : '⏸ 일시정지'}
          </button>
        </div>
        <div className="row segmented">
          {SPEEDS.map((s) => (
            <button key={s} className={p.speed === s ? 'active' : ''} onClick={() => p.onSpeed(s)}>
              {s}×
            </button>
          ))}
        </div>
        <div className="row">
          <button className={p.overview ? 'primary' : ''} onClick={p.onToggleOverview}>
            {p.overview ? '내비 지도 보기' : '차선별 전체 도로 보기'}
          </button>
        </div>
        <small className="hint">단축키: Space 일시정지 · S 스폰 · C 공사</small>
      </section>

      <section>
        <h3>도로 공사</h3>
        <div className="row segmented">
          {([1, 2, 3] as DriveLane[]).map((l) => (
            <button
              key={l}
              className={p.zoneLane === l ? 'active' : ''}
              onClick={() => p.onZoneLane(l)}
            >
              {l}차선
            </button>
          ))}
        </div>
        <label className="slider">
          공사 위치 <b>{p.zoneStart}m</b> ~ {p.zoneStart + CONFIG.construction.length}m
          <input
            type="range"
            min={CONFIG.construction.minStart}
            max={CONFIG.construction.maxStart}
            step={CONFIG.construction.startStep}
            value={p.zoneStart}
            onChange={(e) => p.onZoneStart(Number(e.target.value))}
          />
        </label>
        <div className="row">
          <button className={p.zoneActive ? 'danger' : 'warn'} onClick={p.onToggleZone}>
            {p.zoneActive ? '🚧 공사 해제' : '🚧 공사 시작'}
          </button>
        </div>
      </section>

      <section>
        <h3>V2V</h3>
        <label className="check">
          <input type="checkbox" checked={p.v2v} onChange={p.onToggleV2V} />
          차량 간 통신 (끄면 육안 {`·`} 70m에서만 공사 인지, 양보 없음)
        </label>
        <label className="check">
          <input type="checkbox" checked={p.showLinks} onChange={p.onToggleLinks} />
          V2V 링크 표시
        </label>
        <h3>비상차선</h3>
        <label className="check">
          <input type="checkbox" checked={p.emergency} onChange={p.onToggleEmergency} />
          1차선 공사 시 비상차선 우회 (끄면 2차선으로 합류)
        </label>
        <label className="check">
          <input type="checkbox" checked={p.emergencyLane2} onChange={p.onToggleEmergencyLane2} />
          2차선 공사 시 비상차선 개방 (1차선→비상차선, 2차선→1차선)
        </label>
      </section>
    </div>
  );
}
