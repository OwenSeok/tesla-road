import { CONFIG } from '../sim/config';
import type { Car, ConstructionZone } from '../sim/types';

const TURNS = {
  exit: 'M9 21V11M9 14C9 9 12 8 17 5M12 4.500L17.500 4.500L16 10',
  straight: 'M12 21V4M7 9l5-5 5 5',
  work: 'M12 4l5 15H7zM9.500 12h5M4 20h16',
};

const distance = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)}km` : `${Math.max(0, Math.round(m))}m`);

/** 지도 왼쪽 위의 길 안내 목록: 맨 위가 바로 다음 안내 */
export function NavCard({ car, zone }: { car: Car; zone: ConstructionZone | null }) {
  const steps: { at: number; turn: keyof typeof TURNS; text: string }[] = CONFIG.exits
    .filter((e) => e.x >= car.x && e.x <= car.destination)
    .map((e) => {
      const mine = e.x === car.destination;
      return { at: e.x, turn: mine ? 'exit' : 'straight', text: mine ? `출구 ${e.name}로 나가기` : `출구 ${e.name} 지나기` };
    });
  if (car.exitIndex < 0) steps.push({ at: CONFIG.roadLength, turn: 'straight', text: '고속도로 계속 직진' });
  if (zone && zone.start > car.x && zone.start < car.destination) {
    steps.push({ at: zone.start, turn: 'work', text: `${zone.lane}차선 공사` });
  }
  steps.sort((a, b) => a.at - b.at);

  const remaining = Math.max(0, car.destination - car.x);
  const eta = Math.round(remaining / Math.max(car.v, 3));
  const arrival = new Date(Date.now() + eta * 1000).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });

  return (
    <div className="nav-card">
      {steps.map((s, i) => (
        <div key={s.text} className={i ? 'nav-step' : 'nav-step next'}>
          <svg className={s.turn} viewBox="0 0 24 24" aria-hidden="true">
            <path d={TURNS[s.turn]} />
          </svg>
          <div>
            <b>{distance(s.at - car.x)}</b>
            <span>{s.text}</span>
          </div>
        </div>
      ))}
      <div className="nav-total">
        <span>{distance(remaining)}</span>
        <span>{eta}초</span>
        <span>{arrival}</span>
      </div>
    </div>
  );
}
