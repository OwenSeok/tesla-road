import { useCallback, useEffect, useRef, useState } from 'react';
import { World } from './sim/world';
import type { DriveLane } from './sim/config';
import type { Car, SimStats } from './sim/types';
import { SimCanvas } from './components/SimCanvas';
import { Controls } from './components/Controls';
import { CarInspector, Legend, StatsPanel } from './components/StatsPanel';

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
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [stats, setStats] = useState<SimStats>(() => world.stats());
  const [selected, setSelected] = useState<Car | null>(null);

  // UI 패널은 5Hz로 갱신 (시뮬레이션/렌더링은 rAF 루프에서 별도로 동작)
  useEffect(() => {
    const id = setInterval(() => {
      setStats(world.stats());
      const car = selectedId !== null ? world.cars.find((c) => c.id === selectedId) : undefined;
      setSelected(car ? { ...car } : null);
    }, 200);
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

  return (
    <div className="app">
      <header>
        <h1>
          Tesla Road <span>v1</span>
        </h1>
        <p>
          3차선 고속도로 V2V 시뮬레이션 — 목적지가 먼 차는 1차선, 가까운 차는 3차선으로 자동
          배정되고, 공사 구간 정보는 모든 차에 브로드캐스트됩니다.
        </p>
      </header>

      <SimCanvas
        world={world}
        paused={paused}
        speed={speed}
        showLinks={showLinks}
        selectedId={selectedId}
        onSelect={setSelectedId}
      />
      <Legend />

      <div className="panels">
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
          onToggleV2V={() => {
            world.setV2V(!v2v);
            setV2V(!v2v);
          }}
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
        <StatsPanel stats={stats} />
        <CarInspector car={selected} />
      </div>
    </div>
  );
}
