/**
 * ミッションのお皿。回転ずしのお皿の色で、6 つのミッションを見分ける。
 */
import type { MissionId } from '../../contracts/room.ts';

export const MISSION_PLATE: Record<MissionId, { rim: string; dish: string; mark: string }> = {
  lobby: { rim: '#7d9be0', dish: '#ffffff', mark: '#2c3d63' },
  daimoku: { rim: '#e0565a', dish: '#ffffff', mark: '#b4303f' },
  narabe: { rim: '#e7b53e', dish: '#ffffff', mark: '#8a6200' },
  funiki: { rim: '#62b072', dish: '#ffffff', mark: '#3a7f47' },
  sushi: { rim: '#f08fb0', dish: '#ffffff', mark: '#b23a66' },
  shiage: { rim: '#d8b25a', dish: '#2a2420', mark: '#d8b25a' },
};

export type PlateState = 'done' | 'current' | 'upcoming' | 'plain';

/** 少し上から見たお皿。done = 食べおわり（印）、current = 乗っている */
export function Plate({ mission, state, size = 30, light }: { mission: MissionId; state: PlateState; size?: number; /** 明るい地の上 */ light?: boolean }) {
  const c = MISSION_PLATE[mission];
  const up = state === 'upcoming';
  const faint = light ? '#b3bbcd' : 'rgba(185,195,217,.55)';
  const faint2 = light ? '#d3d8e3' : 'rgba(185,195,217,.35)';
  const h = size * 0.62;
  return (
    <svg width={size} height={h} viewBox="0 0 40 25" aria-hidden="true" style={{ display: 'block', flex: 'none', overflow: 'visible' }}>
      {state === 'current' && <ellipse cx="20" cy="17" rx="19" ry="6.5" fill="rgba(0,0,0,.28)" />}
      <ellipse cx="20" cy="13" rx="18.5" ry="10" fill={up ? 'transparent' : c.dish} stroke={up ? faint : c.rim} stroke-width={up ? 1.6 : 3.2} />
      <ellipse cx="20" cy="12.4" rx="11.5" ry="5.6" fill="none" stroke={up ? faint2 : c.rim} stroke-width="1.4" opacity={up ? 1 : 0.55} />
      {state === 'done' && <path d="M14.5 12.6l3.6 3.2 7.6-6.6" fill="none" stroke={c.mark} stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />}
      {state === 'current' && (
        <g>
          {/* お皿の上の小さなにぎり */}
          <path d="M11.5 10.6c0-3.4 3.8-4.8 8.5-4.8s8.5 1.4 8.5 4.8c0 2.6-3.6 3.8-8.5 3.8s-8.5-1.2-8.5-3.8z" fill="#fffdf7" stroke="#2a2420" stroke-width="1.3" />
          <path d="M9.6 7.4c0-2.8 4.6-5 10.4-5s10.6 2 10.4 4.6c-.1 1.1-1.3 1.3-2.4.9-2.4-.9-5-1.3-8-1.3s-5.8.5-8 1.4c-1.2.4-2.4.2-2.4-.6z" fill={c.rim === '#d8b25a' ? '#c8344a' : c.rim} stroke="#2a2420" stroke-width="1.3" stroke-linejoin="round" />
        </g>
      )}
    </svg>
  );
}
