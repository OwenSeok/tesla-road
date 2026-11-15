import { useEffect, useRef } from 'react';
import type { World } from '../sim/world';
import { CANVAS_HEIGHT, makeLayout, render } from '../render/renderer';

interface Props {
  world: World;
  paused: boolean;
  speed: number;
  showLinks: boolean;
  selectedId: number | null;
  onSelect: (id: number | null) => void;
}

/** 고정 시간 간격으로 시뮬레이션을 진행하고 Canvas에 렌더링 */
export function SimCanvas({ world, paused, speed, showLinks, selectedId, onSelect }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef({ paused, speed, showLinks, selectedId });
  propsRef.current = { paused, speed, showLinks, selectedId };

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const FIXED_DT = 1 / 60;

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(CANVAS_HEIGHT * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const frame = (now: number) => {
      const p = propsRef.current;
      const elapsed = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!p.paused) {
        acc += elapsed * p.speed;
        let steps = 0;
        while (acc >= FIXED_DT && steps < 600) {
          world.step(FIXED_DT);
          acc -= FIXED_DT;
          steps++;
        }
      }
      render(ctx, world, canvas.clientWidth, CANVAS_HEIGHT, {
        showLinks: p.showLinks,
        selectedId: p.selectedId,
      });
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [world]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const { x, laneY } = makeLayout(rect.width).fromPx(e.clientX - rect.left, e.clientY - rect.top);
    onSelect(world.carAt(x, laneY)?.id ?? null);
  };

  return (
    <canvas
      ref={canvasRef}
      className="sim-canvas"
      style={{ height: CANVAS_HEIGHT }}
      onClick={handleClick}
    />
  );
}
