import { CONFIG } from '../sim/config';
import { shoulderSegment } from '../sim/emergency';
import type { Car } from '../sim/types';
import type { World } from '../sim/world';

export interface ViewOptions {
  showLinks: boolean;
  selectedId: number | null;
}

const MARGIN_LEFT = 40;
const MARGIN_RIGHT = 60;
const ROAD_TOP = 60; // 왼쪽 비상차선 윗단
const LANE_H = 44;
const SHOULDER_H = 26;

const LANES_TOP = ROAD_TOP + SHOULDER_H;
const LANES_BOTTOM = LANES_TOP + LANE_H * CONFIG.laneCount;
const ROAD_BOTTOM = LANES_BOTTOM + SHOULDER_H; // 오른쪽 비상차선 아랫단

/** laneY(0=왼쪽 비상차선 … 4=오른쪽 비상차선) → 차선 중앙 y */
const LANE_CENTERS = [
  ROAD_TOP + SHOULDER_H / 2,
  LANES_TOP + LANE_H * 0.5,
  LANES_TOP + LANE_H * 1.5,
  LANES_TOP + LANE_H * 2.5,
  LANES_BOTTOM + SHOULDER_H / 2,
];

export const CANVAS_HEIGHT = ROAD_BOTTOM + 110;

function laneCenterY(laneY: number): number {
  const v = Math.min(4, Math.max(0, laneY));
  const i = Math.min(3, Math.floor(v));
  return LANE_CENTERS[i] + (LANE_CENTERS[i + 1] - LANE_CENTERS[i]) * (v - i);
}

function laneYFromPy(py: number): number {
  if (py <= LANE_CENTERS[0]) return 0;
  for (let i = 0; i < 4; i++) {
    if (py <= LANE_CENTERS[i + 1]) {
      return i + (py - LANE_CENTERS[i]) / (LANE_CENTERS[i + 1] - LANE_CENTERS[i]);
    }
  }
  return 4;
}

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
    laneCenter: laneCenterY,
    fromPx: (px, py) => ({ x: (px - MARGIN_LEFT) / scale, laneY: laneYFromPy(py) }),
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

  // 배경
  ctx.fillStyle = '#16301f';
  ctx.fillRect(0, 0, width, height);

  // 출구 램프 (오른쪽 비상차선 너머로 빠짐)
  for (const exit of CONFIG.exits) {
    const x = L.toPx(exit.x);
    ctx.fillStyle = '#3a3d42';
    ctx.beginPath();
    ctx.moveTo(x - 70 * L.scale, ROAD_BOTTOM);
    ctx.lineTo(x, ROAD_BOTTOM);
    ctx.lineTo(x + 40, ROAD_BOTTOM + 60);
    ctx.lineTo(x + 18, ROAD_BOTTOM + 60);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = exit.color;
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`출구 ${exit.name}`, x + 30, ROAD_BOTTOM + 78);
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillStyle = '#9fb3a6';
    ctx.fillText(`${exit.x}m`, x + 30, ROAD_BOTTOM + 93);
  }

  // 주행 차선 아스팔트
  ctx.fillStyle = '#3a3d42';
  ctx.fillRect(0, LANES_TOP, width, LANE_H * CONFIG.laneCount);

  drawShoulders(ctx, world, L, width);

  // 차선 라벨
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  for (const lane of [1, 2, 3]) ctx.fillText(`${lane}차선`, 4, L.laneCenter(lane) + 4);

  // 도로 가장자리선 + 차선 구분선
  ctx.strokeStyle = '#f2f2f2';
  ctx.lineWidth = 2;
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(0, LANES_TOP);
  ctx.lineTo(width, LANES_TOP);
  ctx.moveTo(0, LANES_BOTTOM);
  ctx.lineTo(width, LANES_BOTTOM);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.setLineDash([14, 14]);
  for (let i = 1; i < CONFIG.laneCount; i++) {
    const y = LANES_TOP + i * LANE_H;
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

/** 비상차선: 평상시 회색 빗금(폐쇄). 1차선 공사 + 우회 on이면 해당 구간만 개방 표시 */
function drawShoulders(
  ctx: CanvasRenderingContext2D,
  world: World,
  L: Layout,
  width: number,
): void {
  const left = { y: ROAD_TOP, h: SHOULDER_H };
  const right = { y: LANES_BOTTOM, h: SHOULDER_H };

  for (const s of [left, right]) {
    hatch(ctx, 0, s.y, width, s.h, '#2a2d31', 'rgba(150,156,166,0.55)');
  }
  ctx.strokeStyle = 'rgba(200,205,214,0.5)';
  ctx.lineWidth = 1;
  ctx.strokeRect(0, left.y + 0.5, width, left.h - 1);
  ctx.strokeRect(0, right.y + 0.5, width, right.h - 1);

  ctx.font = '10px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(210,214,222,0.8)';
  ctx.fillText('비상차선 · 폐쇄', 4, left.y + left.h / 2 + 3);
  ctx.fillText('비상차선 · 출구/긴급 전용 (폐쇄)', 4, right.y + right.h / 2 + 3);

  // 개방된 우회 구간
  const z = world.zone;
  const seg = shoulderSegment(z, world);
  if (!z || !seg) return;
  const x0 = Math.max(L.toPx(seg.start), 0);
  const x1 = L.toPx(seg.end);
  const xr = L.toPx(seg.rejoin);

  ctx.fillStyle = '#3a3d42';
  ctx.fillRect(x0, left.y, x1 - x0, left.h);

  // 개방 구간 가장자리 (재합류 지점 이후 합류 테이퍼는 점선)
  ctx.strokeStyle = '#ffb020';
  ctx.lineWidth = 2;
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(x0, left.y);
  ctx.lineTo(x0, left.y + left.h);
  ctx.moveTo(x0, left.y + 1);
  ctx.lineTo(xr, left.y + 1);
  ctx.stroke();
  ctx.setLineDash([6, 5]);
  ctx.beginPath();
  ctx.moveTo(xr, left.y + 1);
  ctx.lineTo(x1, left.y + 1);
  ctx.stroke();
  ctx.setLineDash([]);
  // 재합류 지점 표시
  ctx.strokeStyle = '#7fe0a0';
  ctx.beginPath();
  ctx.moveTo(xr, left.y);
  ctx.lineTo(xr, left.y + left.h);
  ctx.stroke();

  ctx.font = 'bold 10px system-ui, sans-serif';
  ctx.fillStyle = '#ffb020';
  ctx.textAlign = 'left';
  ctx.fillText(
    z.lane === 2 ? '비상차선 개방 (1차선→비상차선 · 2차선→1차선)' : '비상차선 개방 (우회)',
    x0 + 6,
    left.y + left.h / 2 + 3,
  );
  ctx.fillStyle = '#7fe0a0';
  ctx.textAlign = 'right';
  ctx.fillText(`1차선 재합류 ▶ 공사 끝 +${Math.round(seg.rejoin - z.end)}m`, xr - 6, left.y + left.h / 2 + 3);
}

function hatch(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  bg: string,
  line: string,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = line;
  ctx.lineWidth = 3;
  for (let px = x - h; px < x + w + h; px += 14) {
    ctx.beginPath();
    ctx.moveTo(px, y + h);
    ctx.lineTo(px + h, y);
    ctx.stroke();
  }
  ctx.restore();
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
  // 도로가 길어 축척이 작으므로 최소 길이를 보장해 보이게 한다
  const len = Math.max(CONFIG.car.length * L.scale, 9);
  const w = 14;
  const xFront = L.toPx(car.x);
  const x = xFront - len;
  const y = L.laneCenter(car.laneY) - w / 2;

  // 공사 회피 합류/우회 중이면 주황 테두리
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
