import type { LaneId } from './config';
import { leavingLane } from './laneChange';
import type { BroadcastEvent, Car, V2VMessage } from './types';

type Listener = (ev: BroadcastEvent) => void;

/**
 * V2V 네트워크 시뮬레이션.
 * - 매 틱마다 모든 차가 자신의 상태(위치·속도·차선·깜빡이)를 publish
 * - 차들은 네트워크에서 주변 차 정보를 조회 (센서가 아니라 공유된 메시지 기반)
 * - 인프라 이벤트(공사 구간)는 broadcast로 모든 구독자에게 전달
 */
export class V2VNetwork {
  private board: V2VMessage[] = [];
  private byLane = new Map<LaneId, V2VMessage[]>();
  private listeners = new Set<Listener>();
  readonly log: BroadcastEvent[] = [];

  publish(cars: Car[]): void {
    this.board = cars.map((c) => ({
      id: c.id,
      x: c.x,
      lane: c.lane,
      leaving: leavingLane(c),
      v: c.v,
      intentLane: c.intentLane,
    }));
    this.byLane.clear();
    for (const m of this.board) {
      // 차선을 옮기는 중인 차는 두 차선 모두에서 보인다
      for (const lane of m.leaving === null ? [m.lane] : [m.lane, m.leaving]) {
        let arr = this.byLane.get(lane);
        if (!arr) this.byLane.set(lane, (arr = []));
        arr.push(m);
      }
    }
    for (const arr of this.byLane.values()) arr.sort((p, q) => p.x - q.x);
  }

  /** 해당 차선에서 x 이상(앞쪽)에 있는 가장 가까운 차 */
  leaderIn(lane: LaneId, x: number, excludeId: number): V2VMessage | null {
    const arr = this.byLane.get(lane);
    if (!arr) return null;
    for (const m of arr) if (m.id !== excludeId && m.x >= x) return m;
    return null;
  }

  /** 해당 차선에서 x 미만(뒤쪽)에 있는 가장 가까운 차 */
  followerIn(lane: LaneId, x: number, excludeId: number): V2VMessage | null {
    const arr = this.byLane.get(lane);
    if (!arr) return null;
    for (let i = arr.length - 1; i >= 0; i--) {
      const m = arr[i];
      if (m.id !== excludeId && m.x < x) return m;
    }
    return null;
  }

  /** 해당 차선의 from~to 구간에 있는 차 수 */
  countIn(lane: LaneId, from: number, to: number, excludeId: number): number {
    let n = 0;
    for (const m of this.byLane.get(lane) ?? []) if (m.id !== excludeId && m.x >= from && m.x <= to) n++;
    return n;
  }

  neighbors(x: number, range: number, excludeId: number): V2VMessage[] {
    return this.board.filter((m) => m.id !== excludeId && Math.abs(m.x - x) <= range);
  }

  /** 맨 뒤(스폰 지점에 가장 가까운) 차 */
  lastIn(lane: LaneId): V2VMessage | null {
    return this.byLane.get(lane)?.[0] ?? null;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  broadcast(ev: BroadcastEvent): void {
    this.log.push(ev);
    if (this.log.length > 50) this.log.shift();
    for (const fn of this.listeners) fn(ev);
  }
}
