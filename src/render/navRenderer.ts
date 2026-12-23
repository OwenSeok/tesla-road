import { CONFIG } from '../sim/config';
import { shoulderSegment } from '../sim/emergency';
import type { Car } from '../sim/types';
import type { World } from '../sim/world';
import { CHUNK, RAMP_LENGTH, exitRoad, mapWorld, rampPoint, roadX } from './mapWorld';
import { lateral, rampX } from './scene3d';
import { slope } from './terrain';

/** 내비게이션 지도. 주행 중에는 진행 방향이 위쪽이고, 전체 경로에서는 도로 전체를 비스듬히 담는다. */

export interface NavOptions {
  night: boolean;
  /** 0 = 주행 중, 1 = 전체 경로 (사이 값은 전환 애니메이션) */
  route: number;
  zoom: number;
  traffic: boolean;
  links: boolean;
}

const THEMES = {
  day: {
    land: '#dfe2e0',
    water: '#a3a8b0',
    park: '#cdd4c9',
    minor: '#f8f9f8',
    major: '#ffffff',
    highway: '#b4b8be',
    casing: '#f8f9f8',
    route: '#1a75cf',
    ink: '#55595f',
    place: '#33373d',
    waterInk: '#f1f3f5',
    dot: '#4d525a',
    pin: '#171a20',
  },
  night: {
    land: '#2a2c30',
    water: '#141c27',
    park: '#2a352e',
    minor: '#43474d',
    major: '#656a72',
    highway: '#969ba3',
    casing: '#2a2c30',
    route: '#2f9df0',
    ink: '#b4b9c0',
    place: '#e2e5e9',
    waterInk: '#7f93ab',
    dot: '#e4e6ea',
    pin: '#f2f3f5',
  },
};
type Theme = (typeof THEMES)['day'];

/** 구간별 실제 주행 속도. 색이 깜빡이지 않게 천천히 따라가고, 차가 없어지면 잊는다 */
export class Traffic {
  static BIN = 40;
  private speed: number[] = [];
  private seen: number[] = [];
  private time = 0;

  update(world: World): void {
    const dt = world.time - this.time;
    this.time = world.time;
    if (dt < 0) {
      this.speed = [];
      this.seen = [];
    }
    const k = Math.min(1, Math.max(0, dt) * 0.8);
    for (const c of world.cars) {
      const at = Math.floor(c.x / Traffic.BIN);
      for (let i = Math.max(0, at - 1); i <= at; i++) {
        if (this.seen[i] === undefined || this.time - this.seen[i] > 4) this.speed[i] = c.v;
        else this.speed[i] += (c.v - this.speed[i]) * k;
        this.seen[i] = this.time;
      }
    }
  }

  color(d: number): string | null {
    const i = Math.floor(d / Traffic.BIN);
    if (this.seen[i] === undefined || this.time - this.seen[i] > 4) return null;
    return this.speed[i] < 9 ? '#e23b3b' : this.speed[i] < 19 ? '#f09a1a' : null;
  }
}

interface Camera {
  x: number;
  y: number;
  rot: number;
  scale: number;
  ax: number;
  ay: number;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function camera(ego: Car | null, w: number, h: number, o: NavOptions): Camera {
  const d = ego ? ego.x - CONFIG.car.length / 2 : 0;
  const t = o.route * o.route * (3 - 2 * o.route);
  // 빠를수록 멀리 본다
  const near = h / (560 + (ego?.v ?? 25) * 9);
  const L = CONFIG.roadLength + 150;
  const lean = Math.min(1, Math.max(0, Math.atan2(w - 260, h - 150)));
  const far = Math.min((w - 160) / (L * Math.sin(lean) + 1), (h - 150) / (L * Math.cos(lean)));
  // 카메라가 흔들리지 않게 앞뒤 도로의 평균 방향을 쓴다
  const turn = -Math.atan((slope(d) + slope(d + 40) + slope(d + 80)) / 3);
  return {
    x: mix(roadX(d), roadX(L / 2), t),
    y: mix(-d, -L / 2, t),
    rot: mix(turn, lean, t),
    scale: Math.exp(mix(Math.log(near), Math.log(far), t)) * o.zoom,
    ax: w / 2,
    ay: mix(h * 0.7, h / 2 + 10, t),
  };
}

function project(c: Camera, x: number, y: number): [number, number] {
  const dx = (x - c.x) * c.scale;
  const dy = (y - c.y) * c.scale;
  return [c.ax + dx * Math.cos(c.rot) - dy * Math.sin(c.rot), c.ay + dx * Math.sin(c.rot) + dy * Math.cos(c.rot)];
}

function carPoint(car: Car): [number, number] {
  const d = car.x - CONFIG.car.length / 2;
  return [roadX(d, lateral(car.laneY)), -d];
}

export function carAtPoint(world: World, ego: Car | null, w: number, h: number, o: NavOptions, px: number, py: number): number | null {
  if (!o.traffic && !o.links) return null; // 다른 차가 보이지 않을 때
  const cam = camera(ego, w, h, o);
  let best: number | null = null;
  let bestD = 18;
  for (const c of world.cars) {
    const [x, y] = project(cam, ...carPoint(c));
    const dist = Math.hypot(px - x, py - y);
    if (dist < bestD) {
      bestD = dist;
      best = c.id;
    }
  }
  return best;
}

export function renderNav(
  ctx: CanvasRenderingContext2D,
  world: World,
  ego: Car | null,
  w: number,
  h: number,
  o: NavOptions,
  traffic: Traffic,
): void {
  const theme = o.night ? THEMES.night : THEMES.day;
  const cam = camera(ego, w, h, o);
  const map = mapWorld();
  const s = cam.scale;
  const px = (n: number) => n / s; // 화면 픽셀 두께

  ctx.fillStyle = theme.land;
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.translate(cam.ax, cam.ay);
  ctx.rotate(cam.rot);
  ctx.scale(s, s);
  ctx.translate(-cam.x, -cam.y);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const a of map.areas) {
    ctx.fillStyle = theme[a.kind];
    ctx.fill(a.path);
  }
  const reach = Math.hypot(w, h) / s + CHUNK;
  const visible = map.chunks.filter((c) => Math.hypot(c.x - cam.x, c.y - cam.y) < reach);
  const stroke = (path: Path2D, color: string, width: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke(path);
  };
  const minor = Math.min(7, Math.max(0.8, 1.9 * Math.sqrt(s)));
  for (const c of visible) stroke(c.minor, theme.minor, px(minor));
  for (const c of visible) stroke(c.major, theme.major, px(minor * 1.9));

  // 고속도로: 확대하면 실제 폭으로 넓어지고 차선이 보인다
  const road = Math.max(px(6), 17);
  stroke(map.ramps, theme.casing, Math.max(px(6), 8));
  stroke(map.ramps, theme.highway, Math.max(px(4), 6));
  stroke(map.highway, theme.casing, road + px(3));
  stroke(map.highway, theme.highway, road);
  if (s > 2) {
    ctx.lineCap = 'butt';
    for (const [x, dash] of [[-1.8, 0], [1.8, 1], [5.4, 1], [9, 0]]) {
      ctx.beginPath();
      const at = ego?.x ?? 0;
      for (let d = Math.floor((at - reach) / 10) * 10; d < at + reach; d += 10) ctx.lineTo(roadX(d, x), -d);
      ctx.setLineDash(dash ? [4, 6] : []);
      ctx.strokeStyle = o.night ? '#3a3d42' : '#ffffff';
      ctx.lineWidth = px(1.5);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.lineCap = 'round';
  }

  const along = (from: number, to: number, x: number, color: string, width: number) => {
    ctx.beginPath();
    for (let d = from; d < to; d += 10) ctx.lineTo(roadX(d, x), -d);
    ctx.lineTo(roadX(to, x), -to);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  };
  const shoulder = shoulderSegment(world.zone, world);
  if (shoulder) along(Math.max(0, shoulder.start), shoulder.end, -3.3 - px(3), '#27a866', px(2.5));

  if (o.traffic) {
    ctx.lineCap = 'butt';
    for (let d = 0; d < CONFIG.roadLength; d += Traffic.BIN) {
      const color = traffic.color(d);
      if (color) along(d, d + Traffic.BIN + 1, lateral(2), color, road * 0.6);
    }
    ctx.lineCap = 'round';
  }
  const width = Math.max(px(o.route > 0.5 ? 6 : 8), 3);
  if (ego) drawRoute(ctx, ego, theme.route, width, o.traffic ? traffic : null);
  if (world.zone) {
    ctx.lineCap = 'butt';
    along(world.zone.start, world.zone.end, lateral(world.zone.lane), '#ff7a1a', Math.max(px(4), 3));
    ctx.lineCap = 'round';
  }
  ctx.restore();

  drawLabels(ctx, cam, w, h, theme, o);
  if (o.links && world.v2vEnabled) drawLinks(ctx, world, cam);
  if (o.traffic || o.links) {
    ctx.fillStyle = theme.dot;
    ctx.strokeStyle = theme.land;
    ctx.lineWidth = 1.5;
    const r = Math.max(o.route > 0.5 ? 2.6 : 4.2, s * 1.4);
    for (const c of world.cars) {
      if (c.id === ego?.id) continue;
      ctx.beginPath();
      ctx.arc(...project(cam, ...carPoint(c)), r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  drawPins(ctx, world, ego, cam, theme, o);
  if (ego) drawEgo(ctx, ego, cam);
}

/** 자차부터 목적지까지의 파란 경로. 교통 표시를 켜면 막히는 곳의 색이 바뀐다 */
function drawRoute(ctx: CanvasRenderingContext2D, ego: Car, color: string, width: number, traffic: Traffic | null): void {
  const exit = ego.exitIndex >= 0 ? CONFIG.exits[ego.exitIndex] : null;
  const start = ego.x - CONFIG.car.length / 2;
  const from = lateral(ego.laneY);
  const last = exit ? exit.x - 20 : CONFIG.roadLength + 900;
  const approach = exit ? lateral(3) : lateral(ego.targetLane);
  const points: { p: [number, number]; color: string }[] = [];
  for (let d = start; d < last; d += 10) {
    const t = Math.min(1, (d - start) / 50);
    let x = mix(from, lateral(ego.targetLane), t * t * (3 - 2 * t));
    const k = Math.min(1, Math.max(0, 1 - (last - d) / 200)); // 출구 전에는 3차선으로 모인다
    x = mix(x, approach, k);
    if (exit) x = mix(x, rampX(0), Math.min(1, Math.max(0, 1 - (last - d) / 60)));
    points.push({ p: [roadX(d, x), -d], color: traffic?.color(d) ?? color });
  }
  if (exit) {
    for (let a = Math.max(0, start - last); a < RAMP_LENGTH; a += 8) points.push({ p: rampPoint(exit.x, a), color });
    for (let t = 0; t <= 60; t += 10) points.push({ p: exitRoad(exit.x, t), color });
  }
  ctx.lineWidth = width;
  for (let i = 0; i < points.length - 1; ) {
    const c = points[i].color;
    ctx.beginPath();
    ctx.moveTo(...points[i].p);
    while (i < points.length - 1 && points[i].color === c) ctx.lineTo(...points[++i].p);
    ctx.strokeStyle = c;
    ctx.stroke();
  }
}

const FONT = "'Inter', system-ui, 'Segoe UI', 'Malgun Gothic', sans-serif";

function halo(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, ink: string, back: string): void {
  ctx.lineJoin = 'round';
  ctx.strokeStyle = back;
  ctx.lineWidth = 3.5;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = ink;
  ctx.fillText(text, x, y);
}

function drawLabels(ctx: CanvasRenderingContext2D, cam: Camera, w: number, h: number, theme: Theme, o: NavOptions): void {
  const taken: [number, number][] = [];
  const map = mapWorld();
  const water = new Set(map.areas.filter((a) => a.kind === 'water').map((a) => a.name));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const l of map.labels) {
    if (l.angle !== null && (o.route > 0.3 || cam.scale < 0.6)) continue;
    const [x, y] = project(cam, l.x, l.y);
    if (x < 20 || y < 20 || x > w - 20 || y > h - 20) continue;
    if (taken.some(([a, b]) => Math.abs(a - x) < 90 && Math.abs(b - y) < 34)) continue;
    taken.push([x, y]);
    ctx.save();
    ctx.translate(x, y);
    if (l.angle === null) {
      ctx.font = `600 15px ${FONT}`;
      if (water.has(l.text)) halo(ctx, l.text, 0, 0, theme.waterInk, theme.water);
      else halo(ctx, l.text, 0, 0, theme.place, theme.land);
    } else {
      let a = l.angle + cam.rot;
      if (Math.cos(a) < 0) a += Math.PI; // 글자가 뒤집히지 않게
      ctx.rotate(a);
      ctx.font = `500 11px ${FONT}`;
      halo(ctx, l.text, 0, 0, theme.ink, theme.land);
    }
    ctx.restore();
  }
}

function drawPins(ctx: CanvasRenderingContext2D, world: World, ego: Car | null, cam: Camera, theme: Theme, o: NavOptions): void {
  ctx.font = `600 12px ${FONT}`;
  ctx.textBaseline = 'middle';
  CONFIG.exits.forEach((e, i) => {
    const mine = ego?.exitIndex === i;
    const [x, y] = project(cam, ...rampPoint(e.x, RAMP_LENGTH * 0.55));
    ctx.fillStyle = '#1b7a4b';
    ctx.beginPath();
    ctx.roundRect(x + 12, y + 4, 50, 22, 4);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.fillText(`출구 ${e.name}`, x + 37, y + 15.5);
    if (mine) pin(ctx, project(cam, ...exitRoad(e.x, 60)), theme.pin, theme.land, false);
  });
  const z = world.zone;
  if (z) {
    const p = project(cam, roadX(z.start, lateral(z.lane)), -z.start);
    pin(ctx, p, '#e2503b', '#fff', true);
    if (o.route < 0.5) {
      ctx.textAlign = 'right';
      halo(ctx, `${z.lane}차선 공사`, p[0] - 18, p[1] - 22, theme.place, theme.land);
    }
  }
}

function pin(ctx: CanvasRenderingContext2D, [x, y]: [number, number], color: string, mark: string, cone: boolean): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.strokeStyle = mark;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, -23, 12, Math.PI * 0.84, Math.PI * 0.16);
  ctx.quadraticCurveTo(4, -8, 0, 0);
  ctx.quadraticCurveTo(-4, -8, -11, -17);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  if (cone) {
    ctx.moveTo(-6, -17.5);
    ctx.lineTo(6, -17.5);
    ctx.moveTo(-4, -18);
    ctx.lineTo(0, -29);
    ctx.lineTo(4, -18);
    ctx.stroke();
  } else {
    ctx.arc(0, -23, 4, 0, Math.PI * 2);
    ctx.fillStyle = mark;
    ctx.fill();
  }
  ctx.restore();
}

function drawEgo(ctx: CanvasRenderingContext2D, ego: Car, cam: Camera): void {
  const [x, y] = project(cam, ...carPoint(ego));
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.atan(slope(ego.x)) + cam.rot);
  ctx.beginPath();
  ctx.moveTo(0, -19);
  ctx.lineTo(13, 14);
  ctx.lineTo(0, 7);
  ctx.lineTo(-13, 14);
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = '#ee3a2c';
  ctx.fill();
  ctx.restore();
}

function drawLinks(ctx: CanvasRenderingContext2D, world: World, cam: Camera): void {
  const cars = [...world.cars].sort((a, b) => a.x - b.x);
  ctx.strokeStyle = 'rgba(62,130,240,0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length && cars[j].x - cars[i].x <= CONFIG.v2v.range * 0.4; j++) {
      ctx.moveTo(...project(cam, ...carPoint(cars[i])));
      ctx.lineTo(...project(cam, ...carPoint(cars[j])));
    }
  }
  ctx.stroke();
}
