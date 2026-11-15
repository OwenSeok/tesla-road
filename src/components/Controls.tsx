import type { LaneId } from '../sim/config';

interface Props {
  paused: boolean;
  speed: number;
  autoRate: number;
  zoneActive: boolean;
  zoneLane: LaneId;
  v2v: boolean;
  showLinks: boolean;
  onSpawn: (n: number) => void;
  onTogglePause: () => void;
  onSpeed: (v: number) => void;
  onAutoRate: (v: number) => void;
  onToggleZone: () => void;
  onZoneLane: (lane: LaneId) => void;
  onToggleV2V: () => void;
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
        <small className="hint">단축키: Space 일시정지 · S 스폰 · C 공사</small>
      </section>

      <section>
        <h3>도로 공사</h3>
        <div className="row segmented">
          {([1, 2, 3] as LaneId[]).map((l) => (
            <button
              key={l}
              className={p.zoneLane === l ? 'active' : ''}
              onClick={() => p.onZoneLane(l)}
            >
              {l}차선
            </button>
          ))}
        </div>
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
      </section>
    </div>
  );
}
