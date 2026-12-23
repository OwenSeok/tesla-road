import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { World } from './sim/world';
import { type DriveLane } from './sim/config';
import type { Car, SimStats } from './sim/types';
import { SimCanvas } from './components/SimCanvas';
import { Controls } from './components/Controls';
import { Legend, StatsPanel } from './components/StatsPanel';
import { DriveView } from './components/DriveView';
import type { Sky } from './render/scene3d';
import { NavMap } from './components/NavMap';
import { NavCard } from './components/NavCard';
import { Dock, VIEWS, type Sheet, type ViewMode } from './components/Dock';

const Mode401 = lazy(() => import('./components/Mode401'));

const SPEEDS = [0.25, 0.5, 1, 2, 4];

export default function App() {
  const worldRef = useRef<World>();
  if (!worldRef.current) {
    const w = new World();
    w.spawn(12);
    worldRef.current = w;
  }
  const world = worldRef.current;

  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [autoRate, setAutoRate] = useState(world.autoSpawnRate);
  const [zoneActive, setZoneActive] = useState(false);
  const [zoneLane, setZoneLane] = useState<DriveLane>(world.zoneLane);
  const [zoneStart, setZoneStart] = useState(world.zoneStart);
  const [v2v, setV2V] = useState(true);
  const [emergency, setEmergency] = useState(world.emergencyDiversion);
  const [emergencyLane2, setEmergencyLane2] = useState(world.laneTwoShoulder);
  const [showLinks, setShowLinks] = useState(false);
  const [overview, setOverview] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [view, setView] = useState<ViewMode>('reality');
  const [sky, setSky] = useState<Sky>('day');
  const [full, setFull] = useState(false);
  const [mode401, setMode401] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [stats, setStats] = useState<SimStats>(() => world.stats());
  const [selected, setSelected] = useState<Car | null>(null);

  // UI 패널은 5Hz로 갱신 (시뮬레이션/렌더링은 rAF 루프에서 별도로 동작)
  useEffect(() => {
    const update = () => {
      setStats(world.stats());
      let car = selectedId !== null ? world.cars.find((c) => c.id === selectedId) : undefined;
      if (!car && world.cars.length) {
        // 따라가던 차가 도착했으면 가장 최근에 진입한 차를 이어서 따라간다
        car = world.cars.reduce((a, b) => (b.x < a.x ? b : a));
        setSelectedId(car.id);
      }
      setSelected(car ? { ...car } : null);
    };
    update(); // 선택이 바뀌면 카드도 바로 갱신
    const id = setInterval(update, 200);
    return () => clearInterval(id);
  }, [world, selectedId]);

  const toggleZone = useCallback(() => {
    const next = !world.zone;
    world.setConstruction(next);
    setZoneActive(next);
  }, [world]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        setPaused((p) => !p);
      } else if (e.key === 's' || e.key === 'S') world.spawn(1);
      else if (e.key === 'c' || e.key === 'C') toggleZone();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [world, toggleZone]);

  // 뒤로 가기나 Esc로 브라우저 전체화면이 풀리면 독도 다시 보여 준다
  useEffect(() => {
    const onChange = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  // 아이폰 브라우저는 페이지 전체화면을 지원하지 않으므로 독만 숨긴다
  const toggleFull = () => {
    setSheet(null);
    setFull(!full);
    if (full) {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    } else {
      document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
    }
  };

  const toggleV2V = () => {
    world.setV2V(!v2v);
    setV2V(!v2v);
  };

  // 차선별 전체 도로는 지도 자리에 나오므로, 지도가 안 보이는 화면이면 지도로 바꾼다
  const toggleOverview = () => {
    if (!overview && view !== 'split') setView('map');
    setOverview(!overview);
    setSheet(null);
  };
  const lane = selected ? Math.round(selected.laneY) : 0;
  const clock = new Date().toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });

  return (
    <div className={`screen view-${view}${sky === 'night' ? ' night' : ''}${full ? ' full' : ''}`}>
      <DriveView
        world={world}
        car={selected}
        selectedId={selectedId}
        v2v={v2v}
        sky={sky}
        clock={clock}
        onSelect={setSelectedId}
        onSky={() => setSky((s) => (s === 'day' ? 'dusk' : s === 'dusk' ? 'night' : 'day'))}
        onMap={() => setView('map')}
        full={full}
        onFull={toggleFull}
        active={!mode401}
      />

      <main className="map">
        {/* SimCanvas는 시뮬레이션 루프를 담당하므로 내비 모드에서도 계속 마운트해 둔다 */}
        <div className="overview">
          <SimCanvas
            world={world}
            paused={paused || mode401}
            speed={speed}
            showLinks={showLinks}
            selectedId={selectedId}
            onSelect={setSelectedId}
          />
          <Legend />
        </div>
        {!overview && (
          <NavMap
            world={world}
            selectedId={selectedId}
            showLinks={showLinks}
            night={sky === 'night'}
            visible={!mode401 && (view === 'split' || view === 'map')}
            onSelect={setSelectedId}
          />
        )}

        {selected && !overview && <NavCard car={selected} zone={world.zone} />}
        {selected && !overview && (
          <div className="road-tag">
            <b>산길 고속도로</b> {lane >= 1 && lane <= 3 ? `${lane}차선` : '비상차선'}
          </div>
        )}

        <div className="status">
          <span>{clock}</span>
          <span>18°C</span>
        </div>
        {overview && (
          <button className="close-overview" onClick={toggleOverview}>
            내비 지도로
          </button>
        )}
        <button className="back-to-drive" onClick={() => setView('reality')}>
          주행 화면
        </button>

      </main>

        {sheet === 'controls' && (
          <div className="sheet">
            <Controls
              paused={paused}
              speed={speed}
              autoRate={autoRate}
              zoneActive={zoneActive}
              zoneLane={zoneLane}
              zoneStart={zoneStart}
              v2v={v2v}
              emergency={emergency}
              emergencyLane2={emergencyLane2}
              showLinks={showLinks}
              overview={overview}
              onToggleOverview={toggleOverview}
              onSpawn={(n) => world.spawn(n)}
              onTogglePause={() => setPaused((p) => !p)}
              onSpeed={setSpeed}
              onAutoRate={(v) => {
                world.autoSpawnRate = v;
                setAutoRate(v);
              }}
              onToggleZone={toggleZone}
              onZoneLane={(l) => {
                world.setZoneLane(l);
                setZoneLane(l);
              }}
              onZoneStart={(s) => {
                world.setZoneStart(s);
                setZoneStart(s);
              }}
              onToggleV2V={toggleV2V}
              onToggleEmergency={() => {
                world.setEmergencyDiversion(!emergency);
                setEmergency(!emergency);
              }}
              onToggleEmergencyLane2={() => {
                world.setLaneTwoShoulder(!emergencyLane2);
                setEmergencyLane2(!emergencyLane2);
              }}
              onToggleLinks={() => setShowLinks((s) => !s)}
              onReset={() => {
                world.reset();
                setSelectedId(null);
              }}
            />
          </div>
        )}
        {sheet === 'stats' && (
          <div className="sheet">
            <StatsPanel stats={stats} />
          </div>
        )}

      <Dock
        paused={paused}
        speed={speed}
        zoneActive={zoneActive}
        v2v={v2v}
        view={view}
        onCycleView={() => {
          setSheet(null);
          setView((v) => VIEWS[(VIEWS.findIndex((x) => x.id === v) + 1) % VIEWS.length].id);
        }}
        sheet={sheet}
        onSheet={setSheet}
        onTogglePause={() => setPaused((p) => !p)}
        onCycleSpeed={() => setSpeed((s) => SPEEDS[(SPEEDS.indexOf(s) + 1) % SPEEDS.length])}
        onSpawn={() => world.spawn(1)}
        onToggleZone={toggleZone}
        onToggleV2V={toggleV2V}
        on401={() => {
          setSheet(null);
          setMode401(true);
        }}
      />
      {mode401 && (
        <Suspense fallback={<div className="m401" />}>
          <Mode401 onClose={() => setMode401(false)} />
        </Suspense>
      )}
    </div>
  );
}
