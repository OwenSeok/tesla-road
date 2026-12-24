import { INTERCHANGES, LINKS, OFFS, RAMPS, ROAD, SEGS, START_FLOW, isRamp, type Off, type Portal, type RoadId, type Seg } from './road';

/** human = 지금의 401 (사람 운전), tesla = 모든 차가 V2V로 연결된 테슬라 */
export type Fleet = 'human' | 'tesla';

export interface Vehicle {
  id: number;
  x: number;
  v: number;
  a: number;
  /** 도로와 차로 칸, 그 칸의 열린 구간. lane은 전체 차로 목록에서의 번호 */
  road: RoadId;
  slot: number;
  lane: number;
  seg: Seg;
  /** 갈라지기 전 본선에서 갈 곳, 그리고 앞으로 나갈 갈림길들 */
  side: 'E' | 'C';
  plan: Off[];
  /** 화면용 연속 차선 좌표 */
  y: number;
  len: number;
  truck: boolean;
  v0: number;
  T: number;
  aMax: number;
  /** 내릴 나들목, -1 = 끝까지 */
  exit: number;
  /** 들어온 나들목, -1 = Hwy 427 쪽 본선 */
  entry: number;
  /** 출발하려던 시각 (입구에서 기다린 시간도 통행시간에 넣는다) */
  born: number;
  cooldown: number;
  /** 지금 두는 시간 간격: 끼어든 직후 짧아졌다가 서서히 돌아온다 */
  gapT: number;
  coop: number;
  /** 사람의 반응 지연: 조금 전에 정한 가속도를 지금 실행한다 */
  pending: number[];
  mood: number;
  /** 급행 ↔ 일반을 옮긴 적이 있다 */
  switched: boolean;
}

export interface Params {
  fleet: Fleet;
  /** 교통량 배율: 1 = road.ts에 적은 러시아워 */
  demand: number;
  truckShare: number;
  seed: number;
  /** 앞차와 두는 평균 시간 간격 (s). 기본은 두 쪽이 같다: 차이는 반응 지연과 V2V 협력에서만 나온다 */
  teslaT?: number;
  humanT?: number;
}

export const DRIVER = {
  dt: 0.25,
  humanT: 1.1,
  teslaT: 1.1,
  /** 사람 반응 지연 (dt 단위: 3 = 0.75초) */
  delaySteps: 3,
  s0: 2,
  b: 2.5,
  recover: 0.06,
  minT: 0.6,
};

interface Spec {
  exit: number;
  truck: boolean;
  born: number;
}

export interface Metrics {
  time: number;
  active: number;
  waiting: number;
  /** 진입로를 지나 401에 들어선 차의 수와, 출발하려던 때부터 걸린 시간 합(s) */
  entered: number;
  entryTime: number;
  finished: number;
  missed: number;
  crashes: number;
  /** 전체 차량이 달린 거리(km)와 걸린 시간(h, 입구 대기 포함) */
  vkt: number;
  vht: number;
  /** 427 → Yonge 전 구간을 달린 차의 통행시간 합(s)과 대수 */
  throughTime: number;
  throughCount: number;
  /** 전 구간을 급행으로만, 일반으로만 달린 차 */
  expressTime: number;
  expressCount: number;
  collectorTime: number;
  collectorCount: number;
}

/** V2V 합류: 자리를 내줄 차를 찾는 범위(m), 부드러운 감속 한도(m/s²), 진입 차가 지키는 옆 차선 대비 속도 */
export const PAIR = { range: 90, brake: 1.5, keepPace: 0.8, floor: 5, within: 700, weave: 200, prepare: 3000, humanPrepare: 1500 };
/** 갈라지는 곳에서 급행을 고르는 비율 (목적지별 가정값). near = Keele~Allen, far = Avenue~Yonge */
export const SPLIT = { through: 0.7, hwy400: 0.45, near: 0.45, far: 0.7, toExpress: 0.7, fromLeft: 0.15, fromRight: -0.35 };
const N = INTERCHANGES.length;

/** 도로·칸 → 전체 차로 번호 */
const IDS = new Map<string, number>();
export const LANE_SEGS: Seg[][] = [];
for (const g of SEGS) {
  const k = `${g.road}${g.slot}`;
  if (!IDS.has(k)) {
    IDS.set(k, LANE_SEGS.length);
    LANE_SEGS.push([]);
  }
  LANE_SEGS[IDS.get(k)!].push(g);
}
const TABLE = {} as Record<RoadId, number[]>;
for (const g of SEGS) (TABLE[g.road] ??= [])[g.slot] = IDS.get(`${g.road}${g.slot}`)!;
const laneId = (road: RoadId, slot: number): number => TABLE[road][slot] ?? -1;
const segAt = (lane: number, x: number): Seg | undefined => LANE_SEGS[lane].find((g) => x >= g.from && x < g.to);
/** 가속 차로 옆 차로: 테슬라가 미리 비워 줄 구간 */
const BESIDE: { from: number; to: number }[][] = LANE_SEGS.map(() => []);
for (const g of SEGS) if (g.end === 'merge') BESIDE[laneId(g.road, g.slot + g.dir)]?.push({ from: g.from - 700, to: g.to });

/** 이 구간으로 이어져 들어오는 차로 */
const FEEDER = new Map<Seg, number>();
for (const g of SEGS) {
  if (!g.next) continue;
  const to = LANE_SEGS[laneId(...g.next)].find((t) => t.from === g.to);
  if (to) FEEDER.set(to, laneId(g.road, g.slot));
}

for (const o of LINKS)
  o.slots.forEach((slot, k) => {
    const seg = LANE_SEGS[laneId(o.link!, k)][0];
    if (!FEEDER.has(seg)) FEEDER.set(seg, laneId(o.road, slot));
  });

export interface Snapshot {
  time: number;
  cars: number[][];
}

interface Queue {
  flow: number;
  portal: Portal;
  /** 들어온 나들목, -1 = 본선 시작 */
  from: number;
  specs: Spec[];
}

export class Corridor {
  time = 0;
  lanes: Vehicle[][] = LANE_SEGS.map(() => []);
  m: Metrics;
  private step_ = 0;
  private nextId = 1;
  private seed: number;
  private queues: Queue[];
  private due: number[];
  /** 나들목마다 지나가는 차가 나갈 확률 */
  private leave: number[] = [];

  constructor(readonly p: Params) {
    this.seed = p.seed >>> 0;
    let flow = START_FLOW;
    for (const it of INTERCHANGES) {
      // Islington 출구는 Hwy 409 합류보다 앞이라 409에서 온 차는 나갈 수 없다
      this.leave.push(it.off / flow);
      flow += it.on - it.off;
    }
    const start: Portal = { road: 'M', x: 0, slots: [0, 1, 2, 3], v: 27, start: 27, share: 1, length: 0, lanes: 4 };
    this.queues = [{ flow: START_FLOW * p.demand, portal: start, from: -1, specs: [] }];
    INTERCHANGES.forEach((it, from) => it.ons.forEach((portal) => this.queues.push({ flow: it.on * portal.share * p.demand, portal, from, specs: [] })));
    this.due = this.queues.map((q) => this.interval(q.flow));
    this.m = this.blank();
  }

  private blank(): Metrics {
    return { time: 0, active: 0, waiting: 0, entered: 0, entryTime: 0, finished: 0, missed: 0, crashes: 0, vkt: 0, vht: 0, throughTime: 0, throughCount: 0, expressTime: 0, expressCount: 0, collectorTime: 0, collectorCount: 0 };
  }

  /** 지금 도로 위의 차들을 저장한다 (화면을 바로 열기 위한 것) */
  save(): Snapshot {
    const r = (n: number) => Math.round(n * 100) / 100;
    const cars = this.lanes.flatMap((L) =>
      L.map((c) => [c.lane, r(c.x), r(c.v), c.truck ? 1 : 0, r(c.v0), r(c.T), r(c.gapT), c.exit, c.entry, r(c.born), c.side === 'E' ? 1 : 0, c.switched ? 1 : 0, ...c.plan.map((o) => OFFS.indexOf(o))]),
    );
    return { time: this.time, cars };
  }
  load(s: Snapshot): void {
    this.time = s.time;
    for (const L of this.lanes) L.length = 0;
    for (const [lane, x, v, truck, v0, T, gapT, exit, entry, born, side, switched, ...plan] of s.cars) {
      const seg = segAt(lane, x) ?? LANE_SEGS[lane].find((g) => g.to > x)!;
      this.lanes[lane].push({
        id: this.nextId++, x, v, a: 0, road: seg.road, slot: seg.slot, lane, seg, side: side ? 'E' : 'C', plan: plan.map((i) => OFFS[i]), y: seg.slot,
        len: truck ? 18 : 4.7, truck: !!truck, v0, T, gapT, aMax: truck ? 0.7 : 1.5, exit, entry, born, cooldown: 0, coop: Infinity, pending: [], mood: 0, switched: !!switched,
      });
    }
  }

  /** 준비 운전이 끝난 뒤 측정을 새로 시작한다 */
  resetMetrics(): void {
    this.m = this.blank();
  }

  private rnd(): number {
    this.seed = (this.seed + 0x6d2b79f5) >>> 0;
    let t = this.seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  private normal(): number {
    return Math.sqrt(-2 * Math.log(1 - this.rnd())) * Math.cos(2 * Math.PI * this.rnd());
  }
  private interval(perHour: number): number {
    return perHour > 0 ? (-Math.log(1 - this.rnd()) * 3600) / perHour : Infinity;
  }

  private spec(q: Queue): Spec {
    let exit = -1;
    // 들어온 곳 다음 나들목부터 차례로, 그곳의 비율만큼 나간다
    for (let i = q.from + 1; i < N; i++) {
      if (this.rnd() < this.leave[i] && this.route(q.portal.road, q.portal.x, i)) {
        exit = i;
        break;
      }
    }
    return { exit, truck: this.rnd() < this.p.truckShare, born: this.time };
  }

  /** 지금 도로에서 목적지까지 거쳐야 할 갈림길. 갈 수 없으면 null */
  private route(road: RoadId, x: number, exit: number): Off[] | null {
    if (exit < 0) return [];
    const direct = OFFS.find((o) => o.exit === exit && (o.road === road || road === 'M') && o.x > x);
    if (direct) return [direct];
    const goal = OFFS.find((o) => o.exit === exit && o.road === 'C');
    if (road !== 'E' || !goal) return null;
    // 급행에서는 목적지 바로 앞 연결로로 일반 차로에 들어간다
    const link = OFFS.filter((o) => o.road === 'E' && o.link && o.x > x && o.x + 700 < goal.x).pop();
    return link ? [link, goal] : null;
  }

  /** 출발할 때의 길: 급행과 일반 중 어디로 갈지 */
  private plan(road: RoadId, x: number, exit: number): { side: 'E' | 'C'; plan: Off[] } {
    let side: 'E' | 'C' = road === 'E' ? 'E' : 'C';
    let at = road;
    if (road === 'M') {
      const name = exit < 0 ? 'through' : INTERCHANGES[exit].name;
      const p = exit < 0 ? SPLIT.through : name === 'Hwy 400' ? SPLIT.hwy400 : name === 'Islington Ave' || name === 'Weston Rd' ? 0 : exit < 9 ? SPLIT.near : SPLIT.far;
      // 오른쪽에서 들어온 차는 가까운 일반 차로를, 처음부터 본선에 있던 차는 급행을 더 고른다
      side = p > 0 && this.rnd() < p + (x > 0 ? SPLIT.fromRight : SPLIT.fromLeft) ? 'E' : 'C';
      if (name === 'Dixon Rd') return { side, plan: this.route('M', x, exit)! };
      at = side;
    }
    const plan = this.route(at, x, exit) ?? [];
    // 일반 차로로 들어온 장거리 차는 연결로에서 급행으로 옮긴다
    if (at === 'C' && exit < 0) {
      const link = OFFS.find((o) => o.road === 'C' && o.link && o.x > x + 1200);
      if (link && this.rnd() < SPLIT.toExpress) return { side, plan: [link] };
    }
    return { side, plan };
  }

  /** 갈림길을 놓쳤거나 잘못 들어섰을 때 다시 정한다 */
  private replan(c: Vehicle): void {
    if (c.exit >= 0) this.m.missed++;
    while (c.exit >= 0) {
      const p = this.route(c.road, c.x, c.exit);
      if (p) {
        c.plan = p;
        return;
      }
      c.exit = c.exit + 1 < N ? c.exit + 1 : -1;
    }
    c.plan = [];
  }

  private make(s: Spec, x: number, v: number, road: RoadId, slot: number, q: Queue): Vehicle {
    const lane = laneId(road, slot);
    const human = this.p.fleet === 'human';
    const n = Math.max(-2, Math.min(2, this.normal()));
    const mean = human ? (this.p.humanT ?? DRIVER.humanT) : (this.p.teslaT ?? DRIVER.teslaT);
    const T = Math.max(0.7, (s.truck ? mean + 0.4 : mean) + (human ? 0.25 * n : 0));
    return {
      id: this.nextId++, x, v, a: 0, road, slot, lane, seg: segAt(lane, x)!, ...this.plan(q.portal.road, q.portal.x, s.exit), y: slot, len: s.truck ? 18 : 4.7, truck: s.truck,
      // 희망 속도는 두 쪽 모두 같은 분포를 쓴다 (승용차 평균 108, 트럭 98 km/h)
      v0: ((s.truck ? 98 : 108) + (s.truck ? 4 : 7) * Math.max(-2, Math.min(2, this.normal()))) / 3.6,
      T, gapT: T, aMax: s.truck ? 0.7 : 1.5, exit: s.exit, entry: q.from, born: s.born, cooldown: 2, coop: Infinity, pending: [], mood: 0, switched: false,
    };
  }

  /** 차선 목록(앞→뒤)에서 x보다 뒤에 있는 첫 차의 위치 */
  private indexBehind(lane: number, x: number): number {
    const L = this.lanes[lane];
    let lo = 0;
    let hi = L.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (L[mid].x > x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  private idm(c: Vehicle, gap: number, dv: number, T = c.gapT): number {
    const v0 = c.seg.limit ? Math.min(c.v0, c.seg.limit) : c.v0;
    const r = (c.v / v0) * (c.v / v0);
    const free = 1 - r * r;
    if (gap === Infinity) return c.aMax * free;
    const s = DRIVER.s0 + Math.max(0, c.v * T + (c.v * dv) / (2 * Math.sqrt(c.aMax * DRIVER.b)));
    const q = s / Math.max(gap, 0.2);
    return Math.max(-8, c.aMax * (free - q * q));
  }
  private follow(c: Vehicle, lead: Vehicle | undefined, T = c.gapT): number {
    return lead ? this.idm(c, lead.x - lead.len - c.x, c.v - lead.v, T) : this.idm(c, Infinity, 0);
  }

  /** 같은 차로의 앞차. 차로가 다른 도로로 이어지면 그쪽의 맨 뒤 차까지 본다 */
  private leader(c: Vehicle, i: number): Vehicle | undefined {
    const L = this.lanes[c.lane];
    const lead = L[i - 1];
    const same = lead && lead.seg === c.seg ? lead : undefined;
    const off = c.plan[0];
    // 곧 갈라져 나갈 차는 연결로의 맨 뒤 차도 본다. 지금 차로의 앞차와 견주어 더 줄여야 하는 쪽을 따른다
    if (off?.link && off.road === c.road && off.x - c.x < 150 && off.slots.includes(c.slot)) {
      const o = this.last(laneId(off.link, off.slots.indexOf(c.slot)), off.x);
      if (o && (!same || this.follow(c, o) < this.follow(c, same))) return o;
    }
    if (same || c.seg.end !== 'jump' || c.seg.to - c.x > 300) return same;
    return this.last(laneId(...c.seg.next!), c.seg.to);
  }
  private last(lane: number, from: number): Vehicle | undefined {
    const L = this.lanes[lane];
    let k = this.indexBehind(lane, from - 60) - 1;
    while (k >= 0 && L[k].seg.from < from - 1) k--;
    return k >= 0 && L[k].x < from + 400 ? L[k] : undefined;
  }

  /** 옆 차로에서 바로 앞과 바로 뒤에 올 차. 도로가 이어지는 경계 너머까지 본다 */
  private neighbours(lane: number, seg: Seg, x: number): [Vehicle | undefined, Vehicle | undefined] {
    const L = this.lanes[lane];
    const k = this.indexBehind(lane, x);
    let nl: Vehicle | undefined = L[k - 1]?.seg === seg ? L[k - 1] : undefined;
    let nf: Vehicle | undefined = L[k]?.seg === seg ? L[k] : undefined;
    if (!nl && seg.next && seg.to - x < 300) nl = this.last(laneId(...seg.next), seg.to);
    // 막 연결로로 갈라져 나간 앞차의 꼬리가 아직 이 차로에 걸쳐 있을 수 있다
    for (const o of LINKS) {
      if (o.road !== seg.road || o.x < x || o.x - x > 100 || !o.slots.includes(seg.slot)) continue;
      const gone = this.last(laneId(o.link!, o.slots.indexOf(seg.slot)), o.x);
      if (gone && (!nl || gone.x - gone.len < nl.x - nl.len)) nl = gone;
    }
    if (!nf && x - seg.from < 150) {
      const feeder = FEEDER.get(seg);
      if (feeder !== undefined) nf = this.lanes[feeder][this.indexBehind(feeder, seg.from + 1)];
    }
    return [nl, nf];
  }

  private spawn(): void {
    const dt = DRIVER.dt;
    this.queues.forEach((q, i) => {
      this.due[i] -= dt;
      while (this.due[i] <= 0) {
        q.specs.push(this.spec(q));
        this.due[i] += this.interval(q.flow);
      }
      // 본선은 시작점에서, 나머지는 진입로 초입에서 출발한다
      const p = q.portal;
      const ramp = RAMPS.indexOf(p);
      const road: RoadId = ramp < 0 ? p.road : `R${ramp}`;
      const x = p.x - p.length;
      const slots = ramp < 0 ? p.slots : p.slots.slice(0, p.lanes).map((_, k) => k);
      // 가장 여유 있는 차로부터 넣는다 (트럭은 맨 왼쪽 차로 금지)
      for (let tries = 0; tries < slots.length && q.specs.length; tries++) {
        const s = q.specs[0];
        let best = -1;
        let room = 0;
        let lead: Vehicle | undefined;
        for (const slot of slots) {
          if (s.truck && slot === 0 && ramp < 0) continue;
          const o = this.last(laneId(road, slot), x);
          const r = o ? o.x - o.len - x : 400;
          if (r > room) [room, best, lead] = [r, slot, o];
        }
        const v = lead ? Math.min(p.start, lead.v + (ramp < 0 ? 1 : 2)) : p.start;
        if (best < 0 || room < DRIVER.s0 + v * 1.1) break;
        q.specs.shift();
        const lane = laneId(road, best);
        this.lanes[lane].splice(this.indexBehind(lane, x), 0, this.make(s, x, v, road, best, q));
      }
    });
  }

  /** 이 차로 끝까지 가도 되는가 */
  private wants(c: Vehicle, g: Seg): boolean {
    if (g.end === 'end') return true;
    if (g.road === 'M' && g.end === 'jump') return g.next![0] === c.side || c.plan[0]?.road === 'M';
    if (g.end === 'jump' && g.road !== 'E' && g.road !== 'C') return true;
    const off = c.plan[0];
    return !!off && off.road === g.road && off.x <= g.to + 1 && off.slots.includes(g.slot);
  }

  /** 꼭 옮겨야 하는 방향(+1 오른쪽, -1 왼쪽)과 남은 거리 */
  private must(c: Vehicle): { dir: number; left: number } | null {
    const g = c.seg;
    const end = g.to - c.x;
    if (g.end === 'merge') return end < 1000 || g.to - g.from < 1000 ? { dir: g.dir, left: end } : null;
    let dir = 0;
    let need = 0;
    let left = Infinity;
    const off = c.plan[0];
    if (off && off.road === c.road) {
      const lo = Math.min(...off.slots);
      const hi = Math.max(...off.slots);
      [dir, need, left] = c.slot < lo ? [1, lo - c.slot, off.x - c.x] : c.slot > hi ? [-1, c.slot - hi, off.x - c.x] : [0, 0, Infinity];
    } else if (c.road === 'M') {
      [dir, need, left] = c.side === 'E' && c.slot > 2 ? [-1, c.slot - 2, end] : c.side === 'C' && c.slot < 3 ? [1, 3 - c.slot, end] : [0, 0, Infinity];
    }
    let toward = dir !== 0;
    // 이 차로가 먼저 다른 곳으로 빠지면 그것부터 피한다
    if (end < left / Math.max(1, need) && !this.wants(c, g)) [dir, need, left, toward] = [g.dir, 1, end, false];
    if (!dir || left > (this.p.fleet === 'tesla' ? PAIR.prepare : PAIR.humanPrepare) * need) return null;
    // 옆 차로가 아직 열리지 않았거나 곧 끝나는 진입 차로면 기다린다
    const to = laneId(c.road, c.slot + dir);
    const seg = to < 0 ? undefined : segAt(to, c.x);
    if (!seg || seg.end === 'merge') return null;
    // 나갈 곳보다 먼저 다른 곳으로 빠지는 차로에도 들어가지 않는다
    if (toward && off?.road === c.road && seg.to < off.x - 1) return null;
    return { dir, left: left / need };
  }

  private tryChange(c: Vehicle, i: number): boolean {
    const tesla = this.p.fleet === 'tesla';
    const must = this.must(c);
    const here = this.lanes[c.lane];
    const lead = this.leader(c, i);
    const back = here[i + 1]?.seg === c.seg ? here[i + 1] : undefined;
    const now = this.follow(c, lead);
    const beside = tesla && !must ? this.beside(c.lane, c.x) : false;
    let best = -1;
    let gain = 0;
    for (const dir of must ? [must.dir] : [-1, 1]) {
      const slot = c.slot + dir;
      const to = laneId(c.road, slot);
      const seg = to < 0 ? undefined : segAt(to, c.x);
      if (!seg || (c.truck && slot === 0 && c.road !== 'C' && !isRamp(c.road) && !must)) continue;
      // 곧 끝나거나 다른 곳으로 빠지는 차로에는 들어가지 않는다
      if (!must && ((seg.end === 'merge' && seg.to - c.x < 1200) || (seg.to - c.x < 1800 && !this.wants(c, seg)))) continue;
      // 곧 나갈 차는 나가는 차로에서 멀어지지 않는다
      const off = c.plan[0];
      if (!must && off && off.road === c.road && off.x - c.x < 2500 && !off.slots.includes(slot)) continue;
      const [nl, nf] = this.neighbours(to, seg, c.x);
      const gapF = nl ? nl.x - nl.len - c.x : Infinity;
      const gapB = nf ? c.x - c.len - nf.x : Infinity;
      if (gapF < 1.5 || gapB < 1.5) continue;
      const urgency = must ? Math.max(0, Math.min(1, 1 - must.left / 400)) : 0;
      const safe = must ? 2.5 + 2 * urgency : 2;
      const accT = must ? DRIVER.minT + 0.2 : c.T;
      const mine = this.follow(c, nl, accT);
      const theirs = nf ? this.follow(nf, c, must ? DRIVER.minT + 0.2 : nf.gapT) : 0;
      if (mine < -safe || theirs < -safe) continue;
      if (must) {
        best = slot;
        break;
      }
      const theirsNow = nf ? this.follow(nf, nl) : 0;
      const backNow = back ? this.follow(back, c) : 0;
      const backThen = back ? this.follow(back, lead) : 0;
      const polite = tesla ? 0.5 : 0.15;
      let g = mine - now + polite * (theirs - theirsNow + backThen - backNow);
      // 테슬라: 진입로 앞에서는 계속 갈 차가 V2V로 미리 옆 차로를 비워 준다
      if (tesla) g += this.beside(to, c.x) ? -0.4 : beside ? 0.3 : 0;
      if (g > 0.2 && g > gain) [best, gain] = [slot, g];
    }
    if (best < 0) return false;
    here.splice(i, 1);
    c.slot = best;
    c.lane = laneId(c.road, best);
    c.seg = segAt(c.lane, c.x)!;
    const [nl, nf] = this.neighbours(c.lane, c.seg, c.x);
    this.lanes[c.lane].splice(this.indexBehind(c.lane, c.x), 0, c);
    c.cooldown = must ? 1.5 : 5;
    const relax = (f: Vehicle, l: Vehicle | undefined) => {
      if (l) f.gapT = Math.min(f.gapT, Math.max(DRIVER.minT, (l.x - l.len - f.x - DRIVER.s0) / Math.max(f.v, 1)));
    };
    relax(c, nl);
    if (nf) relax(nf, c);
    return true;
  }

  private beside(lane: number, x: number): boolean {
    for (const b of BESIDE[lane]) if (x > b.from && x < b.to) return true;
    return false;
  }

  /** V2V 지퍼 합류: 끼어들 차와 양보할 차를 한 대씩 짝지어 부드럽게 속도를 맞춘다 */
  private pair(): void {
    const taken = new Set<number>();
    for (const lane of this.lanes) {
      for (const c of lane) {
        const must = this.must(c);
        if (!must || must.left > (c.seg.end === 'merge' ? PAIR.within : PAIR.weave)) continue;
        const id = laneId(c.road, c.slot + must.dir);
        const seg = segAt(id, c.x);
        if (!seg) continue;
        const to = this.lanes[id];
        let k = this.indexBehind(id, c.x);
        const passes = (g: Vehicle) => {
          const d = c.x - g.x;
          if (d < 3 || taken.has(g.id)) return true;
          // 멈춘 차 옆에 나란히 멈춘 차는 먼저 보낸다: 옆에서 양보하면 서로 영원히 기다린다 (긴 트럭)
          return c.v < 5 && g.v < 3 && d < c.len + 2;
        };
        while (k < to.length && c.x - to[k].x < PAIR.range && passes(to[k])) k++;
        const ahead = to[k - 1]?.seg === seg ? to[k - 1] : undefined;
        const giver = to[k]?.seg === seg ? to[k] : undefined;
        // 옆 차선보다 느려지면서까지 맞추지는 않는다 (느려질수록 끼어들기 어렵다)
        // 자리를 찾겠다고 멈춰 서면 뒤가 모두 막히므로 floor 아래로는 늦추지 않는다
        if (ahead && c.v > Math.max(PAIR.floor, ahead.v * (c.seg.end === 'merge' ? PAIR.keepPace : 0.95))) c.coop = Math.min(c.coop, Math.max(-PAIR.brake, this.follow(c, ahead, DRIVER.minT)));
        if (giver && c.x - giver.x < PAIR.range) {
          taken.add(giver.id);
          giver.coop = Math.min(giver.coop, Math.max(-PAIR.brake, this.follow(giver, c, DRIVER.minT)));
        }
      }
    }
  }

  step(): void {
    const dt = DRIVER.dt;
    const human = this.p.fleet === 'human';
    this.time += dt;
    this.step_++;
    this.spawn();

    // 차선 변경은 차마다 1초에 한 번씩 엇갈려 판단한다
    for (let l = 0; l < this.lanes.length; l++) {
      for (let i = 0; i < this.lanes[l].length; i++) {
        const c = this.lanes[l][i];
        if ((c.id + this.step_) % 4 || c.cooldown > 0) continue;
        if (this.tryChange(c, i)) i--;
      }
    }

    if (!human) {
      for (const L of this.lanes) for (const c of L) c.coop = Infinity;
      this.pair();
    }

    for (const L of this.lanes) {
      for (let i = 0; i < L.length; i++) {
        const c = L[i];
        let a = this.follow(c, this.leader(c, i));
        const must = this.must(c);
        if (c.seg.end === 'merge') {
          if (c.seg.to - c.x < 350) a = Math.min(a, this.idm(c, c.seg.to - c.x, c.v, 0.3));
        }
        // 출구가 코앞인데 못 옮겼으면 속도를 늦춰 자리를 찾는다
        else if (must && must.left < 250 && c.v > 14) a = Math.min(a, -1);
        a = Math.min(a, c.coop);
        if (human) {
          // 주의가 흐트러졌다 돌아오는 정도 (천천히 변하는 잡음)
          c.mood += (-c.mood * dt) / 20 + 0.12 * Math.sqrt(dt / 10) * this.normal();
          c.pending.push(a + c.mood);
          const late = c.pending.length > DRIVER.delaySteps ? c.pending.shift()! : c.pending[0];
          // 위험이 뚜렷하면 바로 밟는다
          a = a < -3 ? Math.min(a, late) : late;
        }
        c.a = Math.max(-8, Math.min(c.aMax, a));
      }
    }

    const moved: { c: Vehicle; road: RoadId; slot: number }[] = [];
    for (const L of this.lanes) {
      let w = 0;
      for (let i = 0; i < L.length; i++) {
        const c = L[i];
        const v = Math.max(0, c.v + c.a * dt);
        const from = c.x;
        c.x += ((c.v + v) / 2) * dt;
        this.m.vkt += ((c.v + v) / 2) * dt;
        c.v = v;
        c.gapT = Math.min(c.T, c.gapT + DRIVER.recover * dt);
        c.cooldown = Math.max(0, c.cooldown - dt);
        c.y += Math.max(-dt / 3, Math.min(dt / 3, c.slot - c.y));
        const lead = w > 0 && L[w - 1].seg === c.seg ? L[w - 1] : undefined;
        if (lead && c.x > lead.x - lead.len) this.touch(c, lead);
        const off = c.plan[0];
        if (off && off.road === c.road && c.x >= off.x) {
          const k = off.slots.indexOf(c.slot);
          if (k >= 0) {
            c.plan.shift();
            if (off.link) moved.push({ c, road: off.link, slot: k });
            else this.m.finished++;
            continue;
          }
          this.replan(c);
        }
        if (c.x >= c.seg.to) {
          if (c.seg.end === 'jump') {
            const [road, slot] = c.seg.next!;
            moved.push({ c, road, slot });
            continue;
          }
          if (c.seg.end === 'exit') {
            // 못 빠져나와 다른 출구로 밀려 나갔다
            this.forced(c);
            continue;
          }
          if (c.seg.end === 'end') {
            this.m.finished++;
            if (c.entry < 0) {
              const t = this.time - c.born;
              this.m.throughTime += t;
              this.m.throughCount++;
              if (c.switched) {
                // 중간에 옮긴 차는 급행·일반 비교에서 뺀다
              } else if (c.road === 'E') {
                this.m.expressTime += t;
                this.m.expressCount++;
              } else {
                this.m.collectorTime += t;
                this.m.collectorCount++;
              }
            }
            continue;
          }
          // 합류 차로의 끝: 더 갈 수 없다
          c.x = Math.min(from, c.seg.to - 0.1);
          c.v = 0;
        }
        L[w++] = c;
      }
      L.length = w;
    }
    for (const { c, road, slot } of moved) {
      if (isRamp(c.road)) {
        this.m.entered++;
        this.m.entryTime += this.time - c.born;
      }
      const wrong = road !== 'E' && road !== 'C' ? c.seg.end === 'jump' && c.x >= c.seg.to && !!c.plan[0] && c.plan[0].x > c.x && c.plan[0].road === c.road : c.road === 'M' && road !== c.side;
      if (road !== 'E' && road !== 'C') c.switched = true;
      c.y += slot - c.slot;
      c.road = road;
      c.slot = slot;
      c.lane = laneId(road, slot);
      c.seg = segAt(c.lane, c.x) ?? LANE_SEGS[c.lane].find((g) => g.to > c.x)!;
      const L = this.lanes[c.lane];
      const k = this.indexBehind(c.lane, c.x);
      const lead = L[k - 1];
      if (lead && lead.seg === c.seg && c.x > lead.x - lead.len) this.touch(c, lead);
      L.splice(this.indexBehind(c.lane, c.x), 0, c);
      // 연결로를 빠져나오거나 잘못 들어섰으면 남은 길을 확인한다
      if (wrong || ((road === 'E' || road === 'C') && c.exit >= 0 && c.plan[0]?.road !== road)) this.replan(c);
    }
    const active = this.lanes.reduce((s, L) => s + L.length, 0);
    const waiting = this.queues.reduce((s, q) => s + q.specs.length, 0);
    this.m.vht += ((active + waiting) * dt) / 3600;
    this.m.time += dt;
    this.m.active = active;
    this.m.waiting = waiting;
  }

  private forced(_c: Vehicle): void {
    this.m.missed++;
  }

  private touch(c: Vehicle, lead: Vehicle): void {
    this.m.crashes++;
    c.x = lead.x - lead.len - 0.5;
    c.v = Math.min(c.v, lead.v);
  }

  /** 평균 40km/h 아래로 막힌 구간의 길이 (km) */
  jamKm(): number {
    return this.profile(500).filter((v) => v !== null && v < 40).length * 0.5;
  }

  /** 진입로 하나의 평균 속도 (km/h), 차가 없으면 null */
  rampSpeed(i: number): number | null {
    let sum = 0;
    let n = 0;
    for (let k = 0; k < RAMPS[i].lanes; k++)
      for (const c of this.lanes[laneId(`R${i}`, k)]) {
        sum += c.v * 3.6;
        n++;
      }
    return n ? sum / n : null;
  }

  /** 구간별 평균 속도 (km/h), 차가 없으면 null. side를 주면 급행 또는 일반만 (갈라지기 전 본선은 함께) */
  profile(bin = 500, side?: 'E' | 'C'): (number | null)[] {
    const n = Math.ceil(ROAD.length / bin);
    const sum = new Array(n).fill(0);
    const cnt = new Array(n).fill(0);
    for (const L of this.lanes) for (const c of L) {
      if (isRamp(c.road)) continue;
      if (side && c.road !== 'M' && c.road !== side) continue;
      const k = Math.min(n - 1, Math.floor(c.x / bin));
      sum[k] += c.v * 3.6;
      cnt[k]++;
    }
    return sum.map((s, i) => (cnt[i] ? s / cnt[i] : null));
  }
}
