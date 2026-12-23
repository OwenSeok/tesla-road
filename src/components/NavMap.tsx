import { useEffect, useRef } from 'react';
import type { World } from '../sim/world';
import { carAtPoint, renderNav } from '../render/navRenderer';

interface Props {
  world: World;
  selectedId: number | null;
  showLinks: boolean;
  onSelect: (id: number) => void;
}

/** 그리기 전용 (시뮬레이션은 아래에 깔린 SimCanvas가 진행시킨다) */
export function NavMap({ world, selectedId, showLinks, onSelect }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef({ selectedId, showLinks });
  propsRef.current = { selectedId, showLinks };

  const ego = () => world.cars.find((c) => c.id === propsRef.current.selectedId) ?? null;

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    let raf = 0;
    const frame = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderNav(ctx, world, ego(), w, h, propsRef.current.showLinks);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [world]);

  return (
    <canvas
      ref={canvasRef}
      className="nav-canvas"
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const id = carAtPoint(world, ego(), r.width, r.height, e.clientX - r.left, e.clientY - r.top);
        if (id !== null) onSelect(id);
      }}
    />
  );
}
