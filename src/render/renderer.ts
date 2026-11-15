import { CONFIG, LANES } from '../sim/config';
import type { Car } from '../sim/types';
import type { World } from '../sim/world';

export interface ViewOptions {
  showLinks: boolean;
  selectedId: number | null;
}

const MARGIN_LEFT = 40;
const MARGIN_RIGHT = 60;
const ROAD_TOP = 60;
const LANE_H = 44;

export const CANVAS_HEIGHT = ROAD_TOP + LANE_H * CONFIG.laneCount + 110;

export interface Layout {
  scale: number; // px per m
  toPx: (x: number) => number;
  laneCenter: (laneY: number) => number;
  fromPx: (px: number, py: number) => { x: number; laneY: number };
}

export function makeLayout(width: number): Layout {
  const scale = (width - MARGIN_LEFT - MARGIN_RIGHT) / CONFIG.roadLength;
  return {
    scale,
    toPx: (x) => MARGIN_LEFT + x * scale,
    laneCenter: (laneY) => ROAD_TOP + (laneY - 0.5) * LANE_H,
    fromPx: (px, py) => ({
      x: (px - MARGIN_LEFT) / scale,
      laneY: (py - ROAD_TOP) / LANE_H + 0.5,
    }),
  };
}

export function render(
  ctx: CanvasRenderingContext2D,
  world: World,
  width: number,
  height: number,
  view: ViewOptions,
): void {
  const L = makeLayout(width);
  const roadBottom = ROAD_TOP + LANE_H * CONFIG.laneCount;

  // 배경
  ctx.fillStyle = '#16301f';
  ctx.fillRect(0, 0, width, height);

  // 출구 램프 (도로 아래쪽 = 3차선 오른쪽으로 빠짐)
  for (const exit of CONFIG.exits) {
    const x = L.toPx(exit.x);
    ctx.fillStyle = '#3a3d42';
    ctx.beginPath();
    ctx.moveTo(x - 70 * L.scale, roadBottom);
    ctx.lineTo(x, roadBottom);
    ctx.lineTo(x + 40, roadBottom + 60);
    ctx.lineTo(x + 18, roadBottom + 60);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = exit.color;
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`출구 ${exit.name}`, x + 30, roadBottom + 78);
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillStyle = '#9fb3a6';
    ctx.fillText(`${exit.x}m`, x + 30, roadBottom + 93);
  }

  // 도로
  ctx.fillStyle = '#3a3d42';
  ctx.fillRect(L.toPx(0) - MARGIN_LEFT, ROAD_TOP, width, LANE_H * CONFIG.laneCount);

  // 차선 라벨
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  for (const lane of LANES) ctx.fillText(`${lane}차선`, 4, L.laneCenter(lane) + 4);

  // 차선 구분선
  ctx.strokeStyle = '#f2f2f2';
  ctx.lineWidth = 2;
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(0, ROAD_TOP);
  ctx.lineTo(width, ROAD_TOP);
  ctx.moveTo(0, roadBottom);
  ctx.lineTo(width, roadBottom);
  ctx.stroke();
  ctx.strokeStyle = '#f7c948'; // 중앙선 쪽(1차선 왼쪽)
  ctx.beginPath();
  ctx.moveTo(0, ROAD_TOP + 3);
  ctx.lineTo(width, ROAD_TOP + 3);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.setLineDash([14, 14]);
  for (let i = 1; i < CONFIG.laneCount; i++) {
    const y = ROAD_TOP + i * LANE_H;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // 진행 방향 / 통과 표시
  ctx.fillStyle = CONFIG.through.color;
  ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('통과 →', width - 6, ROAD_TOP - 10);
  ctx.fillStyle = '#9fb3a6';
  ctx.textAlign = 'left';
  ctx.fillText('진입 →', 4, ROAD_TOP - 10);

  drawConstruction(ctx, world, L);
  drawBroadcastRipple(ctx, world, L);
  if (view.showLinks) drawV2VLinks(ctx, world, L);

  for (const car of world.cars) drawCar(ctx, car, L, car.id === view.selectedId, world.time);
}

function drawConstruction(ctx: CanvasRenderingContext2D, world: World, L: Layout): void {
  const z = world.zone;
  if (!z) return;
  const x0 = L.toPx(z.start);
  const x1 = L.toPx(z.end);
  const yTop = L.laneCenter(z.lane) - LANE_H / 2 + 3;
  const h = LANE_H - 6;

  // 사전 합류 권고 구간 (V2V 브로드캐스트 범위)
  const look = world.v2vEnabled
    ? CONFIG.construction.v2vLookahead
    : CONFIG.construction.sightDistance;
  const grad = ctx.createLinearGradient(L.toPx(z.start - look), 0, x0, 0);
  grad.addColorStop(0, 'rgba(255,140,0,0)');
  grad.addColorStop(1, 'rgba(255,140,0,0.22)');
  ctx.fillStyle = grad;
  ctx.fillRect(L.toPx(z.start - look), yTop, x0 - L.toPx(z.start - look), h);

  // 빗금
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, yTop, x1 - x0, h);
  ctx.clip();
  ctx.fillStyle = '#ff8c00';
  ctx.fillRect(x0, yTop, x1 - x0, h);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 6;
  for (let x = x0 - h; x < x1 + h; x += 18) {
    ctx.beginPath();
    ctx.moveTo(x, yTop + h);
    ctx.lineTo(x + h, yTop);
    ctx.stroke();
  }
  ctx.restore();

  // 라바콘 (테이퍼)
  ctx.fillStyle = '#ff6a00';
  for (let i = 0; i < 6; i++) {
    const cx = x0 - (6 - i) * 7;
    const cy = yTop + h - (i / 5) * (h - 6) - 3;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 5);
    ctx.lineTo(cx + 4, cy + 4);
    ctx.lineTo(cx - 4, cy + 4);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = '#111';
  ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('🚧 공사', (x0 + x1) / 2, yTop + h / 2 + 4);
}

function drawBroadcastRipple(ctx: CanvasRenderingContext2D, world: World, L: Layout): void {
  const ev = world.net.log[world.net.log.length - 1];
  if (!ev) return;
  const age = world.time - ev.time;
  if (age < 0 || age > 2.5) return;
  const cx = L.toPx((ev.zone.start + ev.zone.end) / 2);
  const cy = L.laneCenter(ev.zone.lane);
  const color = ev.type === 'construction-start' ? '255,170,40' : '120,220,255';
  for (let k = 0; k < 3; k++) {
    const t = age - k * 0.35;
    if (t < 0) continue;
    const r = t * 450;
    const alpha = Math.max(0, 1 - t / 2.2);
    ctx.strokeStyle = `rgba(${color},${alpha})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = `rgba(${color},${Math.max(0, 1 - age / 2.5)})`;
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  const label =
    ev.type === 'construction-start'
      ? world.v2vEnabled
        ? '📡 공사 구간 브로드캐스트'
        : '⚠ V2V 꺼짐 — 브로드캐스트 미수신'
      : '📡 공사 종료 브로드캐스트';
  ctx.fillText(label, cx, ROAD_TOP - 26);
}

function drawV2VLinks(ctx: CanvasRenderingContext2D, world: World, L: Layout): void {
  if (!world.v2vEnabled) return;
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(120,220,255,0.18)';
  const cars = [...world.cars].sort((a, b) => a.x - b.x);
  for (let i = 0; i < cars.length; i++) {
    const a = cars[i];
    for (let j = i + 1; j < cars.length; j++) {
      const b = cars[j];
      if (b.x - a.x > CONFIG.v2v.range * 0.4) break;
      ctx.beginPath();
      ctx.moveTo(L.toPx(a.x - CONFIG.car.length / 2), L.laneCenter(a.laneY));
      ctx.lineTo(L.toPx(b.x - CONFIG.car.length / 2), L.laneCenter(b.laneY));
      ctx.stroke();
    }
  }
}

function drawCar(
  ctx: CanvasRenderingContext2D,
  car: Car,
  L: Layout,
  selected: boolean,
  time: number,
): void {
  const len = Math.max(CONFIG.car.length * L.scale, 12);
  const w = 16;
  const xFront = L.toPx(car.x);
  const x = xFront - len;
  const y = L.laneCenter(car.laneY) - w / 2;

  // 공사 회피 합류 중이면 주황 테두리
  if (car.merging) {
    ctx.fillStyle = 'rgba(255,140,0,0.55)';
    roundRect(ctx, x - 3, y - 3, len + 6, w + 6, 5);
    ctx.fill();
  }

  ctx.fillStyle = car.color;
  roundRect(ctx, x, y, len, w, 4);
  ctx.fill();

  // 앞유리
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(xFront - len * 0.38, y + 3, len * 0.16, w - 6);

  // 깜빡이: 차선 변경 신호 (V2V로 공유됨)
  const blinking = car.intentLane !== null || Math.abs(car.lane - car.laneY) > 0.05;
  if (blinking && Math.floor(time * 3) % 2 === 0) {
    const dir = car.intentLane ?? car.lane;
    const up = dir < car.laneY;
    ctx.fillStyle = '#ffd400';
    const by = up ? y - 1 : y + w - 3;
    ctx.fillRect(x, by, 4, 4);
    ctx.fillRect(xFront - 4, by, 4, 4);
  }

  // 양보 중이면 브레이크등
  if (car.yielding || car.a < -2) {
    ctx.fillStyle = '#ff2020';
    ctx.fillRect(x, y + 1, 2, 4);
    ctx.fillRect(x, y + w - 5, 2, 4);
  }

  if (selected) {
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    roundRect(ctx, x - 4, y - 4, len + 8, w + 8, 6);
    ctx.stroke();
    // 목적지 표시선
    const destX = L.toPx(Math.min(car.destination, CONFIG.roadLength + 20));
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(xFront, L.laneCenter(car.laneY));
    ctx.lineTo(destX, L.laneCenter(car.targetLane));
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
