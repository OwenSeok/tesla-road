import { useEffect, useRef, useState } from 'react';
import type { World } from '../sim/world';
import { Traffic, carAtPoint, renderNav, type NavOptions } from '../render/navRenderer';

interface Props {
  world: World;
  selectedId: number | null;
  showLinks: boolean;
  night: boolean;
  /** 화면에 보일 때만 그린다 */
  visible: boolean;
  onSelect: (id: number) => void;
}

const clampZoom = (z: number) => Math.min(8, Math.max(0.5, z));

const ICONS = {
  route: 'M7 17.500a2 2 0 1 0 0 .01M7 15.500V8a3 3 0 0 1 6 0v8a3 3 0 0 0 6 0V6m-2.500 2.500L19 6l2.500 2.500',
  follow: 'M12 3l7 17-7-4-7 4z',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  traffic: 'M8 3h8v18H8zM12 7.500h.01M12 12h.01M12 16.500h.01',
};

/** 그리기 전용 (시뮬레이션은 아래에 깔린 SimCanvas가 진행시킨다) */
export function NavMap({ world, selectedId, showLinks, night, visible, onSelect }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [route, setRoute] = useState(false);
  const [traffic, setTraffic] = useState(false);
  const [zoom, setZoom] = useState(1);
  const target = { selectedId, showLinks, night, route, traffic, zoom };
  const propsRef = useRef(target);
  propsRef.current = target;
  const view = useRef<NavOptions>({ night, route: 0, zoom: 1, traffic: false, links: false });

  const ego = () => world.cars.find((c) => c.id === propsRef.current.selectedId) ?? null;

  useEffect(() => {
    if (!visible) return;
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    const flow = new Traffic();
    let raf = 0;
    let before = performance.now();
    const frame = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, now - before) / 1000);
      before = now;
      const p = propsRef.current;
      const o = view.current;
      const step = dt / 0.7;
      o.route = p.route ? Math.min(1, o.route + step) : Math.max(0, o.route - step);
      o.zoom += (p.zoom - o.zoom) * Math.min(1, dt * 10);
      o.night = p.night;
      o.traffic = p.traffic;
      o.links = p.showLinks;

      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      flow.update(world);
      renderNav(ctx, world, ego(), w, h, o, flow);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [world, visible]);

  const tool = (label: string, icon: string, onClick: () => void, on?: boolean) => (
    <button title={label} aria-label={label} aria-pressed={on} onClick={onClick}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={icon} />
      </svg>
    </button>
  );

  return (
    <>
      <canvas
        ref={canvasRef}
        className="nav-canvas"
        onWheel={(e) => {
          const factor = Math.exp(-e.deltaY * 0.0015);
          setZoom((z) => clampZoom(z * factor));
        }}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const id = carAtPoint(world, ego(), r.width, r.height, view.current, e.clientX - r.left, e.clientY - r.top);
          if (id !== null) onSelect(id);
        }}
      />
      <div className="map-tools">
        {tool(
          route ? '주행 중 지도' : '전체 경로',
          route ? ICONS.follow : ICONS.route,
          () => {
            setRoute(!route);
            setZoom(1);
          },
        )}
        {tool('확대', ICONS.plus, () => setZoom((z) => clampZoom(z * 1.5)))}
        {tool('축소', ICONS.minus, () => setZoom((z) => clampZoom(z / 1.5)))}
        {tool('교통과 다른 차', ICONS.traffic, () => setTraffic(!traffic), traffic)}
      </div>
      {traffic && (
        <div className="traffic-key">
          <i style={{ background: '#f09a1a' }} /> 서행 <i style={{ background: '#e23b3b' }} /> 정체 <i style={{ background: '#27a866' }} /> 비상차선 개방
        </div>
      )}
    </>
  );
}
