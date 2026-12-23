import { CONFIG } from '../sim/config';
import { shoulderSegment } from '../sim/emergency';
import type { Car } from '../sim/types';
import type { World } from '../sim/world';

/** 진행 방향이 위쪽인 내비게이션 지도 (선택한 차를 따라간다) */

const VIEW_METERS = 230; // 화면 세로에 담는 거리
const EGO_AT = 0.7; // 자차의 세로 위치 (위에서부터 비율)
const LANE_W = 46;
const SHOULDER_W = 30;

/** laneY(0~4) → 도로 중심 기준 가로 px */
const CENTERS = [-(1.5 * LANE_W + SHOULDER_W / 2), -LANE_W, 0, LANE_W, 1.5 * LANE_W + SHOULDER_W / 2];
const HALF = 1.5 * LANE_W;

export function laneX(laneY: number): number {
  const v = Math.min(4, Math.max(0, laneY));
  const i = Math.min(3, Math.floor(v));
  return CENTERS[i] + (CENTERS[i + 1] - CENTERS[i]) * (v - i);
}

function layout(width: number, height: number, ego: Car | null) {
  const scale = height / VIEW_METERS;
  const egoX = ego ? ego.x : 0;
  return {
    scale,
    cx: width / 2,
    toY: (x: number) => height * EGO_AT - (x - egoX) * scale,
  };
}

export function carAtPoint(
  world: World,
  ego: Car | null,
  width: number,
  height: number,
  px: number,
  py: number,
): number | null {
  const L = layout(width, height, ego);
  let best: number | null = null;
  let bestD = 30;
  for (const c of world.cars) {
    const d = Math.hypot(px - (L.cx + laneX(c.laneY)), py - L.toY(c.x - CONFIG.car.length / 2));
    if (d < bestD) {
      bestD = d;
      best = c.id;
    }
  }
  return best;
}

export function renderNav(
  ctx: CanvasRenderingContext2D,
  world: World,
  ego: Car | null,
  width: number,
  height: number,
  showLinks: boolean,
): void {
  const L = layout(width, height, ego);
  const { cx, toY, scale } = L;
  const egoX = ego ? ego.x : 0;

  ctx.fillStyle = '#e7e9e5';
  ctx.fillRect(0, 0, width, height);
  drawScenery(ctx, width, height, cx, egoX, scale);

  // 도로 본체
  ctx.fillStyle = '#c3c7cd';
  ctx.fillRect(cx - HALF, 0, HALF * 2, height);

  // 비상차선: 평소 폐쇄(빗금)
  for (const x of [cx - HALF - SHOULDER_W, cx + HALF]) hatch(ctx, x, 0, SHOULDER_W, height, egoX * scale);
  const seg = shoulderSegment(world.zone, world);
  if (seg) {
    const top = toY(seg.end);
    const h = toY(seg.start) - top;
    ctx.fillStyle = '#c3c7cd';
    ctx.fillRect(cx - HALF - SHOULDER_W, top, SHOULDER_W, h);
    ctx.fillStyle = '#f0a020';
    ctx.fillRect(cx - HALF - SHOULDER_W - 1, top, 3, h);
  }

  // 차선
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2;
  for (const x of [-HALF, HALF]) line(ctx, cx + x, 0, cx + x, height);
  ctx.setLineDash([3 * scale, 6 * scale]);
  ctx.lineDashOffset = -(egoX * scale);
  for (const x of [-LANE_W / 2, LANE_W / 2]) line(ctx, cx + x, 0, cx + x, height);
  ctx.setLineDash([]);

  drawExits(ctx, cx, toY, height);
  if (ego) drawRoute(ctx, ego, cx, toY);
  drawZone(ctx, world, cx, toY, scale);
  if (showLinks && world.v2vEnabled) drawLinks(ctx, world, cx, toY);
  for (const car of world.cars) {
    const y = toY(car.x);
    if (y < -40 || y > height + 40) continue;
    drawCar(ctx, car, cx + laneX(car.laneY), y, scale, car.id === ego?.id, world.time);
  }
}

function line(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): void {
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}

/** 도로 옆 지형 블록: 주행 감을 주기 위한 장식 */
function drawScenery(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  cx: number,
  egoX: number,
  scale: number,
): void {
  const period = 90 * scale;
  const offset = (egoX * scale) % period;
  for (let y = offset - period; y < height + period; y += period) {
    ctx.fillStyle = '#d5e3cf';
    ctx.fillRect(cx - HALF - SHOULDER_W - 190, y, 150, period * 0.55);
    ctx.fillRect(cx + HALF + SHOULDER_W + 90, y + period * 0.4, 170, period * 0.45);
    ctx.fillStyle = '#fafafa';
    ctx.fillRect(0, y + period * 0.75, Math.max(0, cx - HALF - SHOULDER_W - 24), 7);
    ctx.fillRect(cx + HALF + SHOULDER_W + 40, y + period * 0.2, width, 5);
  }
}

function hatch(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  offset: number,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = '#d6d8dc';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#aeb3bb';
  ctx.lineWidth = 3;
  for (let py = (offset % 16) - w - 16; py < h + w; py += 16) line(ctx, x, py + w, x + w, py);
  ctx.restore();
}

function drawExits(
  ctx: CanvasRenderingContext2D,
  cx: number,
  toY: (x: number) => number,
  height: number,
): void {
  const edge = cx + HALF + SHOULDER_W;
  for (const exit of CONFIG.exits) {
    const y = toY(exit.x);
    if (y < -160 || y > height + 80) continue;
    ctx.fillStyle = '#c3c7cd';
    ctx.beginPath();
    ctx.moveTo(edge, y + 40);
    ctx.lineTo(edge + 90, y - 80);
    ctx.lineTo(edge + 126, y - 80);
    ctx.lineTo(edge, y - 10);
    ctx.fill();
    ctx.fillStyle = '#12834a';
    ctx.beginPath();
    ctx.roundRect(edge + 16, y - 6, 74, 26, 6);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`출구 ${exit.name}`, edge + 53, y + 12);
  }
}

/** 자차 앞쪽의 파란 경로 */
function drawRoute(
  ctx: CanvasRenderingContext2D,
  ego: Car,
  cx: number,
  toY: (x: number) => number,
): void {
  const x0 = cx + laneX(ego.laneY);
  const x1 = cx + laneX(ego.targetLane);
  const y0 = toY(ego.x);
  const y1 = toY(ego.x + 40);
  ctx.strokeStyle = '#3e6ae1';
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.bezierCurveTo(x0, (y0 + y1) / 2, x1, (y0 + y1) / 2, x1, y1);
  ctx.lineTo(x1, -20);
  ctx.stroke();
  ctx.lineCap = 'butt';
}

function drawZone(
  ctx: CanvasRenderingContext2D,
  world: World,
  cx: number,
  toY: (x: number) => number,
  scale: number,
): void {
  const z = world.zone;
  if (!z) return;
  const x = cx + laneX(z.lane) - LANE_W / 2 + 3;
  const w = LANE_W - 6;
  const top = toY(z.end);
  const h = toY(z.start) - top;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, top, w, h);
  ctx.clip();
  ctx.fillStyle = '#ff8c1a';
  ctx.fillRect(x, top, w, h);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 7;
  for (let py = top - w; py < top + h + w; py += 22) line(ctx, x, py + w, x + w, py);
  ctx.restore();
  ctx.fillStyle = '#ff6a00';
  for (let i = 0; i < 6; i++) {
    const px = x + (i / 5) * w;
    const py = toY(z.start) + (6 - i) * 3 * scale;
    ctx.beginPath();
    ctx.arc(px, py, 4, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawLinks(
  ctx: CanvasRenderingContext2D,
  world: World,
  cx: number,
  toY: (x: number) => number,
): void {
  const cars = [...world.cars].sort((a, b) => a.x - b.x);
  const half = CONFIG.car.length / 2;
  ctx.strokeStyle = 'rgba(62,106,225,0.3)';
  ctx.lineWidth = 1;
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      if (b.x - a.x > CONFIG.v2v.range * 0.4) break;
      line(ctx, cx + laneX(a.laneY), toY(a.x - half), cx + laneX(b.laneY), toY(b.x - half));
    }
  }
}

function drawCar(
  ctx: CanvasRenderingContext2D,
  car: Car,
  x: number,
  yFront: number,
  scale: number,
  isEgo: boolean,
  time: number,
): void {
  const len = CONFIG.car.length * scale;
  const w = 22;

  if (isEgo) {
    // 자차: 내비게이션 화살표
    const cy = yFront + len / 2;
    ctx.fillStyle = 'rgba(62,106,225,0.18)';
    ctx.beginPath();
    ctx.arc(x, cy, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e31937';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, cy - 18);
    ctx.lineTo(x + 13, cy + 14);
    ctx.lineTo(x, cy + 7);
    ctx.lineTo(x - 13, cy + 14);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    return;
  }

  ctx.fillStyle = car.color;
  ctx.strokeStyle = car.merging ? '#ff8c00' : '#fff';
  ctx.lineWidth = car.merging ? 3 : 1.5;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, yFront, w, len, 7);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(x - w / 2 + 4, yFront + len * 0.25, w - 8, len * 0.18);

  const blinking = car.intentLane !== null || Math.abs(car.lane - car.laneY) > 0.05;
  if (blinking && Math.floor(time * 3) % 2 === 0) {
    const left = (car.intentLane ?? car.lane) < car.laneY;
    ctx.fillStyle = '#ffb400';
    const bx = left ? x - w / 2 - 3 : x + w / 2 - 2;
    ctx.fillRect(bx, yFront, 5, 6);
    ctx.fillRect(bx, yFront + len - 6, 5, 6);
  }
  if (car.yielding || car.a < -2) {
    ctx.fillStyle = '#ff2020';
    ctx.fillRect(x - w / 2 + 3, yFront + len - 3, 5, 3);
    ctx.fillRect(x + w / 2 - 8, yFront + len - 3, 5, 3);
  }
}
