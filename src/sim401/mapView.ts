import type { Corridor } from './engine';
import { MAP, spot } from './geo';
import { INTERCHANGES, ROAD } from './road';
import { speedColor } from './speedColor';

/** 지도 중심(m)과 확대 (1m당 픽셀) */
export interface Camera {
  x: number;
  y: number;
  z: number;
}

const C = {
  land: '#1b1e24', park: '#1f2d27', water: '#1b2f40', runway: '#30343c',
  minor: '#2f343d', major: '#424955', motorway: '#5a6375', ramp: '#4d5564', highway: '#687186',
};
const LANE = 3.7;
const BIN = 200;
/** 이보다 확대하면 차를 한 대씩 그린다 */
const CARS_AT = 0.28;

const path = (list: number[][], from = 0) => {
  const p = new Path2D();
  for (const l of list) {
    p.moveTo(l[from], l[from + 1]);
    for (let i = from + 2; i < l.length; i += 2) p.lineTo(l[i], l[i + 1]);
  }
  return p;
};
let layers: { fill: [Path2D, string][]; line: [Path2D, string, number, number][]; highway: Map<number, Path2D> } | null = null;
function getLayers() {
  if (layers) return layers;
  const byLanes = new Map<number, number[][]>();
  for (const h of MAP.highway) byLanes.set(h[0], [...(byLanes.get(h[0]) ?? []), h]);
  layers = {
    fill: [[path(MAP.park), C.park], [path(MAP.water), C.water]],
    // [모양, 색, 실제 폭(m), 최소 폭(px)]
    line: [
      [path(MAP.river), C.water, 14, 1.5],
      [path(MAP.runway), C.runway, 55, 2],
      [path(MAP.minor), C.minor, 9, 0.7],
      [path(MAP.major), C.major, 16, 1.1],
      [path(MAP.ramp), C.ramp, 7, 0.8],
      [path(MAP.motorway), C.motorway, 13, 1.6],
    ],
    highway: new Map([...byLanes].map(([n, l]) => [n, path(l, 1)])),
  };
  return layers;
}

/** 구간 전체가 들어오는 카메라 */
export function fit(W: number, H: number): Camera {
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let x = 0; x <= ROAD.length; x += 400) {
    const s = spot(x);
    [x0, x1, y0, y1] = [Math.min(x0, s.x), Math.max(x1, s.x), Math.min(y0, s.y), Math.max(y1, s.y)];
  }
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: Math.min((W - 56) / (x1 - x0), (H - 56) / (y1 - y0)) };
}

const cache = new WeakMap<HTMLCanvasElement, { key: string; bg: HTMLCanvasElement }>();

function background(el: HTMLCanvasElement, cam: Camera, dpr: number): HTMLCanvasElement {
  const key = [el.width, el.height, cam.x, cam.y, cam.z].join();
  const old = cache.get(el);
  if (old?.key === key) return old.bg;
  const bg = old?.bg ?? document.createElement('canvas');
  bg.width = el.width;
  bg.height = el.height;
  const ctx = bg.getContext('2d')!;
  ctx.fillStyle = C.land;
  ctx.fillRect(0, 0, bg.width, bg.height);
  const k = cam.z * dpr;
  ctx.setTransform(k, 0, 0, -k, bg.width / 2 - cam.x * k, bg.height / 2 + cam.y * k);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const L = getLayers();
  for (const [p, color] of L.fill) {
    ctx.fillStyle = color;
    ctx.fill(p);
  }
  for (const [p, color, width, min] of L.line) {
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(width, min / cam.z);
    ctx.stroke(p);
  }
  ctx.strokeStyle = C.highway;
  for (const [lanes, p] of L.highway) {
    ctx.lineWidth = Math.max(lanes * LANE, 1.6 / cam.z);
    ctx.stroke(p);
  }
  cache.set(el, { key, bg });
  return bg;
}

/** 실제 지도 위에 정체 색(멀리서)이나 차 한 대 한 대(가까이서)를 그린다 */
export function drawMap(el: HTMLCanvasElement, c: Corridor, cam: Camera, focus: number, window_: number, ahead: number): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = el.clientWidth;
  const H = el.clientHeight;
  if (el.width !== Math.round(W * dpr) || el.height !== Math.round(H * dpr)) {
    el.width = Math.round(W * dpr);
    el.height = Math.round(H * dpr);
  }
  const ctx = el.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(background(el, cam, dpr), 0, 0);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const sx = (x: number) => W / 2 + (x - cam.x) * cam.z;
  const sy = (y: number) => H / 2 - (y - cam.y) * cam.z;
  const trace = (from: number, to: number, side: number) => {
    ctx.beginPath();
    const step = Math.min(50, Math.max(10, 12 / cam.z));
    for (let x = from; ; x = Math.min(to, x + step)) {
      const s = spot(x, side);
      if (x === from) ctx.moveTo(sx(s.x), sy(s.y));
      else ctx.lineTo(sx(s.x), sy(s.y));
      if (x >= to) break;
    }
  };

  const cars = cam.z >= CARS_AT;
  // 지금 보고 있는 구간
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = cars ? Math.max(4 * LANE * cam.z + 6, 12) : 13;
  trace(focus, focus + window_, 0);
  ctx.stroke();

  ctx.lineCap = 'butt';
  if (cars) {
    ctx.strokeStyle = '#2a2d33';
    ctx.lineWidth = Math.max(4 * LANE * cam.z, 8);
    trace(0, ROAD.length, 0);
    ctx.stroke();
    for (const L of c.lanes) {
      for (const v of L) {
        const s = spot(v.x + v.v * ahead - v.len / 2, (v.y - 1) * LANE);
        const [x, y] = [sx(s.x), sy(s.y)];
        if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
        const len = Math.max(v.len * cam.z, v.truck ? 7 : 3.5);
        const wide = Math.max(2 * cam.z, 2.4);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.atan2(-s.dy, s.dx));
        ctx.fillStyle = speedColor(v.v * 3.6);
        ctx.fillRect(-len / 2, -wide / 2, len, wide);
        ctx.restore();
      }
    }
  } else {
    ctx.lineWidth = 7;
    c.profile(BIN).forEach((v, i) => {
      ctx.strokeStyle = speedColor(v);
      trace(i * BIN, Math.min(ROAD.length, (i + 1) * BIN + 25), 0);
      ctx.stroke();
    });
  }

  // 이름: 큰 나들목부터, 겹치면 뺀다
  ctx.font = '600 11px system-ui, "Malgun Gothic", sans-serif';
  ctx.textBaseline = 'middle';
  const boxes: number[][] = [];
  const names = [{ name: 'Hwy 427', x: 0, share: 1 }, ...INTERCHANGES.map((i) => (i.name === 'Yonge St' ? { ...i, share: 1 } : i))];
  for (const it of names.sort((a, b) => b.share - a.share)) {
    const s = spot(it.x);
    const [x, y] = [sx(s.x), sy(s.y)];
    if (x < 0 || y < 0 || x > W || y > H) continue;
    const w = ctx.measureText(it.name).width + 10;
    const off = 16 + (cars ? 2 * LANE * cam.z : 0);
    // 도로 위쪽 왼편에 두고, 자리가 없으면 아래쪽 오른편
    const spots = [[x - w - 4, y - off - 8], [x + 6, y + off - 8], [x - w / 2, y - off - 14], [x - w / 2, y + off]];
    const box = spots.map(([l, t]) => [l, t, l + w, t + 17]).find((b) => b[0] >= 2 && b[1] >= 2 && b[2] <= W - 2 && b[3] <= H - 18 && !boxes.some((o) => b[0] < o[2] + 3 && b[2] > o[0] - 3 && b[1] < o[3] + 2 && b[3] > o[1] - 2));
    if (!box) continue;
    boxes.push(box);
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(x, y, 2.6, 0, 7);
    ctx.fill();
    ctx.fillStyle = 'rgba(15,17,21,0.82)';
    ctx.beginPath();
    ctx.roundRect(box[0], box[1], w, 17, 4);
    ctx.fill();
    ctx.fillStyle = '#eef0f3';
    ctx.fillText(it.name, box[0] + 5, box[1] + 9);
  }
}
