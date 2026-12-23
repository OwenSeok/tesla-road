import { INTERCHANGES, ROAD, entryX, exitX } from './road';

/** human = 지금의 401 (사람 운전), tesla = 모든 차가 V2V로 연결된 테슬라 */
export type Fleet = 'human' | 'tesla';

export interface Vehicle {
  id: number;
  x: number;
  v: number;
  a: number;
  /** 0 = 1차선(왼쪽), 1, 2 = 3차선, 3 = 가속 차로 */
  lane: number;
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
}

export interface Params {
  fleet: Fleet;
  /** 본선 시작점 교통량 (대/시, 3개 차로 합) */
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
  finished: number;
  missed: number;
  crashes: number;
  /** 전체 차량이 달린 거리(km)와 걸린 시간(h, 입구 대기 포함) */
  vkt: number;
  vht: number;
  /** 427 → Yonge 전 구간을 달린 차의 통행시간 합(s)과 대수 */
  throughTime: number;
  throughCount: number;
}

/** V2V 합류: 자리를 내줄 차를 찾는 범위(m), 부드러운 감속 한도(m/s²), 진입 차가 지키는 옆 차선 대비 속도 */
const PAIR = { range: 90, brake: 1.5, keepPace: 0.8 };
const LANES = ROAD.lanes;
const ACC = LANES;
const N = INTERCHANGES.length;

export class Corridor {
  time = 0;
  lanes: Vehicle[][] = [[], [], [], []];
  m: Metrics;
  private step_ = 0;
  private nextId = 1;
  private seed: number;
  /** 0 = 본선, i+1 = 나들목 i의 진입로 */
  private queues: Spec[][] = Array.from({ length: N + 1 }, () => []);
  private due: number[] = [];
  private flows: number[];

  constructor(readonly p: Params) {
    this.seed = p.seed >>> 0;
    this.flows = [p.demand, ...INTERCHANGES.map((i) => p.demand * i.share)];
    this.due = this.flows.map((f) => this.interval(f));
    this.m = this.blank();
  }

  private blank(): Metrics {
    return { time: 0, active: 0, waiting: 0, finished: 0, missed: 0, crashes: 0, vkt: 0, vht: 0, throughTime: 0, throughCount: 0 };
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

  private spec(from: number): Spec {
    let exit = -1;
    // 들어온 곳 다음 나들목부터 차례로, 그곳의 비율만큼 나간다
    for (let i = from; i < N; i++) {
      if (this.rnd() < INTERCHANGES[i].share) {
        exit = i;
        break;
      }
    }
    return { exit, truck: this.rnd() < this.p.truckShare, born: this.time };
  }

  private make(s: Spec, x: number, v: number, lane: number, entry: number): Vehicle {
    const human = this.p.fleet === 'human';
    const n = Math.max(-2, Math.min(2, this.normal()));
    const mean = human ? (this.p.humanT ?? DRIVER.humanT) : (this.p.teslaT ?? DRIVER.teslaT);
    const T = Math.max(0.7, (s.truck ? mean + 0.4 : mean) + (human ? 0.25 * n : 0));
    return {
      id: this.nextId++, x, v, a: 0, lane, y: lane, len: s.truck ? 18 : 4.7, truck: s.truck,
      // 희망 속도는 두 쪽 모두 같은 분포를 쓴다 (승용차 평균 108, 트럭 98 km/h)
      v0: ((s.truck ? 98 : 108) + (s.truck ? 4 : 7) * Math.max(-2, Math.min(2, this.normal()))) / 3.6,
      T, gapT: T, aMax: s.truck ? 0.7 : 1.5, exit: s.exit, entry, born: s.born, cooldown: 2, coop: Infinity, pending: [], mood: 0,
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
    const free = 1 - Math.pow(c.v / c.v0, 4);
    if (gap === Infinity) return c.aMax * free;
    const s = DRIVER.s0 + Math.max(0, c.v * T + (c.v * dv) / (2 * Math.sqrt(c.aMax * DRIVER.b)));
    const q = s / Math.max(gap, 0.2);
    return Math.max(-8, c.aMax * (free - q * q));
  }
  private follow(c: Vehicle, lead: Vehicle | undefined, T = c.gapT): number {
    return lead ? this.idm(c, lead.x - lead.len - c.x, c.v - lead.v, T) : this.idm(c, Infinity, 0);
  }

  private spawn(): void {
    const dt = DRIVER.dt;
    for (let q = 0; q <= N; q++) {
      this.due[q] -= dt;
      while (this.due[q] <= 0) {
        this.queues[q].push(this.spec(q));
        this.due[q] += this.interval(this.flows[q]);
      }
    }
    // 본선: 가장 여유 있는 차선부터 넣는다 (트럭은 1차선 금지)
    for (let tries = 0; tries < LANES && this.queues[0].length; tries++) {
      const s = this.queues[0][0];
      let best = -1;
      let room = 0;
      for (let l = s.truck ? 1 : 0; l < LANES; l++) {
        const last = this.lanes[l][this.lanes[l].length - 1];
        const r = last ? last.x - last.len : 1e9;
        if (r > room) [room, best] = [r, l];
      }
      const last = best >= 0 ? this.lanes[best][this.lanes[best].length - 1] : undefined;
      const v = last ? Math.min(27, last.v + 1) : 27;
      if (best < 0 || room < DRIVER.s0 + v * 1.1) break;
      this.queues[0].shift();
      this.lanes[best].push(this.make(s, 0, v, best, -1));
    }
    for (let i = 0; i < N; i++) {
      const s = this.queues[i + 1][0];
      if (!s) continue;
      const x = entryX(i);
      const k = this.indexBehind(ACC, x);
      const ahead = this.lanes[ACC][k - 1];
      const inZone = ahead && ahead.x < x + ROAD.accelLane + 1 ? ahead : undefined;
      if (inZone && inZone.x - inZone.len - x < 8) continue;
      this.queues[i + 1].shift();
      const v = inZone ? Math.min(20, inZone.v + 2) : 20;
      this.lanes[ACC].splice(k, 0, this.make(s, x, v, ACC, i));
    }
  }

  private accelEnd(c: Vehicle): number {
    return entryX(c.entry) + ROAD.accelLane;
  }

  /** 꼭 옮겨야 하는 방향(+1 오른쪽, -1 왼쪽)과 남은 거리 */
  private must(c: Vehicle): { dir: number; left: number } | null {
    if (c.lane === ACC) return { dir: -1, left: this.accelEnd(c) - c.x };
    if (c.exit >= 0 && c.lane < LANES - 1) {
      const left = exitX(c.exit) - c.x;
      const need = LANES - 1 - c.lane;
      const range = 1500;
      if (left < range * need) return { dir: 1, left: left / need };
    }
    return null;
  }

  private tryChange(c: Vehicle, i: number): boolean {
    const tesla = this.p.fleet === 'tesla';
    const must = this.must(c);
    const here = this.lanes[c.lane];
    const lead = here[i - 1];
    const back = here[i + 1];
    const now = this.follow(c, c.lane === ACC && lead && lead.entry !== c.entry ? undefined : lead);
    let best = -1;
    let gain = 0;
    for (const dir of must ? [must.dir] : [-1, 1]) {
      const to = c.lane + dir;
      if (to < 0 || to >= LANES || (c.truck && to === 0)) continue;
      // 곧 나갈 차는 왼쪽으로 가지 않는다
      if (!must && dir < 0 && c.exit >= 0 && exitX(c.exit) - c.x < 2500) continue;
      const k = this.indexBehind(to, c.x);
      const nl = this.lanes[to][k - 1];
      const nf = this.lanes[to][k];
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
        best = to;
        break;
      }
      const theirsNow = nf ? this.follow(nf, nl) : 0;
      const backNow = back ? this.follow(back, c) : 0;
      const backThen = back ? this.follow(back, lead) : 0;
      const polite = tesla ? 0.5 : 0.15;
      let g = mine - now + polite * (theirs - theirsNow + backThen - backNow);
      // 테슬라: 진입로 앞에서는 계속 갈 차가 V2V로 미리 3차선을 비워 준다
      if (tesla && this.nearEntry(c.x)) g += to === LANES - 1 ? -0.4 : c.lane === LANES - 1 ? 0.3 : 0;
      if (g > 0.2 && g > gain) [best, gain] = [to, g];
    }
    if (best < 0) return false;
    here.splice(i, 1);
    const k = this.indexBehind(best, c.x);
    const nl = this.lanes[best][k - 1];
    const nf = this.lanes[best][k];
    this.lanes[best].splice(k, 0, c);
    c.lane = best;
    c.cooldown = must ? 1.5 : 5;
    const relax = (f: Vehicle, l: Vehicle | undefined) => {
      if (l) f.gapT = Math.min(f.gapT, Math.max(DRIVER.minT, (l.x - l.len - f.x - DRIVER.s0) / Math.max(f.v, 1)));
    };
    relax(c, nl);
    if (nf) relax(nf, c);
    return true;
  }

  private nearEntry(x: number): boolean {
    for (let i = 0; i < N; i++) {
      const d = entryX(i) - x;
      if (d > -ROAD.accelLane && d < 700) return true;
    }
    return false;
  }

  /** V2V 지퍼 합류: 끼어들 차와 양보할 차를 한 대씩 짝지어 부드럽게 속도를 맞춘다 */
  private pair(): void {
    const taken = new Set<number>();
    for (let l = 0; l <= ACC; l++) {
      for (const c of this.lanes[l]) {
        const must = this.must(c);
        if (!must || must.left > 700) continue;
        const to = this.lanes[c.lane + must.dir];
        let k = this.indexBehind(c.lane + must.dir, c.x);
        const passes = (g: Vehicle) => {
          const d = c.x - g.x;
          if (d < 3 || taken.has(g.id)) return true;
          // 멈춘 차 옆에 나란히 멈춘 차는 먼저 보낸다: 옆에서 양보하면 서로 영원히 기다린다 (긴 트럭)
          return c.v < 5 && g.v < 3 && d < c.len + 2;
        };
        while (k < to.length && c.x - to[k].x < PAIR.range && passes(to[k])) k++;
        const ahead = to[k - 1];
        const giver = to[k];
        // 옆 차선보다 느려지면서까지 맞추지는 않는다 (느려질수록 끼어들기 어렵다)
        if (ahead && c.v > ahead.v * (c.lane === ACC ? PAIR.keepPace : 0.95)) c.coop = Math.min(c.coop, Math.max(-PAIR.brake, this.follow(c, ahead, DRIVER.minT)));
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
    for (let l = 0; l <= ACC; l++) {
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

    for (let l = 0; l <= ACC; l++) {
      const L = this.lanes[l];
      for (let i = 0; i < L.length; i++) {
        const c = L[i];
        const lead = l === ACC && L[i - 1]?.entry !== c.entry ? undefined : L[i - 1];
        let a = this.follow(c, lead);
        const must = this.must(c);
        if (l === ACC) a = Math.min(a, this.idm(c, this.accelEnd(c) - c.x, c.v, 0.3));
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

    for (let l = 0; l <= ACC; l++) {
      const L = this.lanes[l];
      let w = 0;
      for (let i = 0; i < L.length; i++) {
        const c = L[i];
        const v = Math.max(0, c.v + c.a * dt);
        c.x += ((c.v + v) / 2) * dt;
        this.m.vkt += ((c.v + v) / 2) * dt;
        c.v = v;
        c.gapT = Math.min(c.T, c.gapT + DRIVER.recover * dt);
        c.cooldown = Math.max(0, c.cooldown - dt);
        c.y += Math.max(-dt / 3, Math.min(dt / 3, c.lane - c.y));
        const lead = w > 0 ? L[w - 1] : undefined;
        if (lead && c.x > lead.x - lead.len) {
          this.m.crashes++;
          c.x = lead.x - lead.len - 0.5;
          c.v = Math.min(c.v, lead.v);
        }
        if (c.exit >= 0 && l < ACC && c.x >= exitX(c.exit)) {
          if (l === LANES - 1) {
            this.m.finished++;
            continue;
          }
          this.m.missed++;
          c.exit = c.exit + 1 < N ? c.exit + 1 : -1;
        }
        if (c.x >= ROAD.length) {
          this.m.finished++;
          if (c.entry < 0) {
            this.m.throughTime += this.time - c.born;
            this.m.throughCount++;
          }
          continue;
        }
        L[w++] = c;
      }
      L.length = w;
    }
    const active = this.lanes.reduce((s, L) => s + L.length, 0);
    const waiting = this.queues.reduce((s, q) => s + q.length, 0);
    this.m.vht += ((active + waiting) * dt) / 3600;
    this.m.time += dt;
    this.m.active = active;
    this.m.waiting = waiting;
  }

  /** 평균 40km/h 아래로 막힌 구간의 길이 (km) */
  jamKm(): number {
    return this.profile(500).filter((v) => v !== null && v < 40).length * 0.5;
  }

  /** 구간별 평균 속도 (km/h), 차가 없으면 null */
  profile(bin = 500): (number | null)[] {
    const n = Math.ceil(ROAD.length / bin);
    const sum = new Array(n).fill(0);
    const cnt = new Array(n).fill(0);
    for (let l = 0; l < LANES; l++) for (const c of this.lanes[l]) {
      const k = Math.min(n - 1, Math.floor(c.x / bin));
      sum[k] += c.v * 3.6;
      cnt[k]++;
    }
    return sum.map((s, i) => (cnt[i] ? s / cnt[i] : null));
  }
}
