/**
 * ステップの印（古い名前は「お皿」）。B では、上のバーと同じ「ビーズ」で描く:
 *   done = ミントのチェック / current = ミントの輪にミントの粒 / upcoming = へこんだ薄い丸 / plain = きりの丸
 * MISSION_PLATE の色は、古い画面のために残している（新しい画面では使わない）。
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

/** ステップのビーズ 1 つ（size は幅。高さも同じ） */
export function Plate({ mission: _mission, state, size = 30 }: { mission: MissionId; state: PlateState; size?: number; /** 明るい地の上（いまは、どの地でも同じ） */ light?: boolean }) {
  const d = Math.round(size * 0.74);
  return (
    <svg width={d} height={d} viewBox="0 0 24 24" aria-hidden="true" style={{ display: 'block', flex: 'none', overflow: 'visible' }}>
      {state === 'done' && (
        <>
          <circle cx="12" cy="12" r="11" fill="#19b394" />
          <path d="M3 15a11 11 0 0 0 18 0" fill="none" stroke="#11977c" stroke-width="2" opacity=".6" />
          <path d="M6.6 12.4l3.6 3.4 7.2-7.4" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
        </>
      )}
      {state === 'current' && (
        <>
          <circle cx="12" cy="12" r="10.5" fill="#e2f5ee" stroke="#19b394" stroke-width="2.4" />
          <circle cx="12" cy="12" r="4.6" fill="#19b394" />
        </>
      )}
      {state === 'upcoming' && <circle cx="12" cy="12" r="10" fill="#edf2f6" stroke="rgba(42,47,69,.16)" stroke-width="2" />}
      {state === 'plain' && (
        <>
          <circle cx="12" cy="12" r="11" fill="#edf2f6" />
          <path d="M3 15a11 11 0 0 0 18 0" fill="none" stroke="#dce4eb" stroke-width="2" />
        </>
      )}
    </svg>
  );
}
