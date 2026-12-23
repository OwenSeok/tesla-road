/** 화면 하단의 아이콘 독 */

export type Sheet = 'controls' | 'stats' | null;

export const VIEWS = [
  { id: 'split', label: '분할' },
  { id: 'reality', label: '리얼리티' },
  { id: 'map', label: '지도' },
  { id: 'calm', label: '캄 모드' },
] as const;
export type ViewMode = (typeof VIEWS)[number]['id'];

interface Props {
  paused: boolean;
  speed: number;
  zoneActive: boolean;
  v2v: boolean;
  overview: boolean;
  view: ViewMode;
  onCycleView: () => void;
  sheet: Sheet;
  onSheet: (s: Sheet) => void;
  onTogglePause: () => void;
  onCycleSpeed: () => void;
  onSpawn: () => void;
  onToggleZone: () => void;
  onToggleV2V: () => void;
  onToggleOverview: () => void;
}

const ICONS = {
  car: 'M5 11l1.6-4.2A2 2 0 0 1 8.5 5.5h7a2 2 0 0 1 1.9 1.3L19 11m-14 0h14a1.5 1.5 0 0 1 1.5 1.5V17h-17v-4.500A1.500 1.500 0 0 1 5 11zm1 6v2m12-2v2M7 14h.01M17 14h.01',
  play: 'M8 5l11 7-11 7z',
  pause: 'M9 5v14M15 5v14',
  plus: 'M12 5v14M5 12h14',
  cone: 'M12 3l5 16H7L12 3zM9.500 11h5M8.500 15h7M4 20h16',
  signal: 'M5 9a10 10 0 0 1 14 0M8 12.500a6 6 0 0 1 8 0M12 17h.01',
  view: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  map: 'M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zm0 0v14m6-12v14',
  chart: 'M5 20V11m7 9V4m7 16v-6',
};

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export function Dock(p: Props) {
  const toggle = (s: Exclude<Sheet, null>) => p.onSheet(p.sheet === s ? null : s);
  const item = (label: string, icon: React.ReactNode, onClick: () => void, on = false) => (
    <button className={on ? 'dock-item on' : 'dock-item'} onClick={onClick} title={label}>
      {icon}
      <span>{label}</span>
    </button>
  );

  return (
    <nav className="dock">
      {item('제어', <Icon d={ICONS.car} />, () => toggle('controls'), p.sheet === 'controls')}
      <div className="dock-group">
        {item(p.paused ? '재생' : '일시정지', <Icon d={p.paused ? ICONS.play : ICONS.pause} />, p.onTogglePause, p.paused)}
        {item('배속', <b>{p.speed}×</b>, p.onCycleSpeed)}
        {item('차량 추가', <Icon d={ICONS.plus} />, p.onSpawn)}
        {item(p.zoneActive ? '공사 해제' : '공사', <Icon d={ICONS.cone} />, p.onToggleZone, p.zoneActive)}
        {item(VIEWS.find((v) => v.id === p.view)!.label, <Icon d={ICONS.view} />, p.onCycleView)}
        {item('V2V', <Icon d={ICONS.signal} />, p.onToggleV2V, p.v2v)}
        {item(p.overview ? '내비' : '전체 도로', <Icon d={ICONS.map} />, p.onToggleOverview, p.overview)}
      </div>
      {item('통계', <Icon d={ICONS.chart} />, () => toggle('stats'), p.sheet === 'stats')}
    </nav>
  );
}
