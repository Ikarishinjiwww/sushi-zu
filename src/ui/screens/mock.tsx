/**
 * 見本帳と見本の画面のためだけのダミー（すしのことば）。本番では使わない。
 * ポスターは本物ではなく、雰囲気をつかむための見取り図。
 */
import type { Orientation, ThemeTokens } from '../../contracts/design.ts';
import type { SushiAvatar } from '../../contracts/room.ts';
import type { MemberView } from '../composites/bar.tsx';

export const MOCK_MEMBERS: MemberView[] = [
  { uid: 'u1', name: 'あお', avatar: 'maguro', device: 'pc', host: true, me: true, doing: 'ふんいきを見ている' },
  { uid: 'u2', name: 'みつ', avatar: 'tamago', device: 'pc', doing: '見出しをさわっている' },
  { uid: 'u3', name: 'こはる', avatar: 'ikura', device: 'phone', doing: '絵を撮っている' },
  { uid: 'u4', name: 'りく', avatar: 'kappa', device: 'pc', doing: 'のれん にいいね' },
  { uid: 'u5', name: 'そら', avatar: 'ebi', device: 'pc', fresh: true },
];

export const MOCK_TITLES = [
  { kind: '問いの形', text: 'なぜ、すしは回ると楽しいのか' },
  { kind: '結論の形', text: '回るすしは、選ぶ時間をおいしくする' },
  { kind: '語りの形', text: '「次はどれにしよう」と言いたくなる店' },
];

type Pal = { paper: string; ink: string; accent: string; mark: string; soft: string; line: string };

const DEFAULT_PAL: Pal = { paper: '#ffffff', ink: '#1b1b1b', accent: '#223a70', mark: '#e9dcb8', soft: '#eef0f5', line: '#1b1b1b' };

/** ポスターの見取り図（SVG）。紙いっぱいに広がる */
export function MockPoster({
  orientation = 'landscape',
  theme,
  title = MOCK_TITLES[0]!.text,
  detail = 'full',
}: {
  orientation?: Orientation;
  theme?: Pick<ThemeTokens, 'palette' | 'titleBand' | 'shape'> & { name?: string };
  title?: string;
  detail?: 'full' | 'thumb';
}) {
  const p: Pal = theme?.palette ?? DEFAULT_PAL;
  const band = theme?.titleBand ?? 'filled';
  const r = Math.min(30, (theme?.shape?.radius ?? 10) * 1.2);
  const land = orientation === 'landscape';
  const W = land ? 1414 : 1000;
  const H = land ? 1000 : 1414;
  const pad = 52;
  const titleH = land ? 150 : 190;
  const cols = land ? 3 : 2;
  const gap = 34;
  const colW = (W - pad * 2 - gap * (cols - 1)) / cols;
  const bodyTop = pad + titleH + 40;
  const figTop = land ? 610 : 880;
  const lines = (x: number, y: number, w: number, n: number) =>
    Array.from({ length: n }, (_, i) => <rect x={x} y={y + i * 26} width={i === n - 1 ? w * 0.6 : w} height="11" rx="5" fill={p.ink} opacity="0.2" />);
  const thumb = detail === 'thumb';
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height="100%" preserveAspectRatio="xMidYMid meet" style={{ display: 'block' }} aria-hidden="true">
      <rect width={W} height={H} fill={p.paper} />
      {/* 題目 */}
      {band === 'filled' ? <rect x={pad} y={pad} width={W - pad * 2} height={titleH} rx={r * 0.6} fill={p.accent} /> : null}
      {band === 'boxed' ? <rect x={pad} y={pad} width={W - pad * 2} height={titleH} rx={r * 0.6} fill="none" stroke={p.accent} stroke-width="8" /> : null}
      <text
        x={pad + 40}
        y={pad + titleH / 2 + (thumb ? 22 : 20)}
        font-family="'Kaisei Decol','Yu Mincho',serif"
        font-weight="700"
        font-size={thumb ? 70 : land ? 62 : 54}
        fill={band === 'filled' ? p.paper : p.ink}
      >
        {thumb ? 'すしのことば' : title}
      </text>
      {!thumb && <rect x={pad + 40} y={pad + titleH - 34} width="320" height="10" rx="5" fill={band === 'filled' ? p.paper : p.ink} opacity="0.5" />}
      {/* 文字のブロック */}
      {Array.from({ length: cols }, (_, c) => {
        const x = pad + c * (colW + gap);
        return (
          <g>
            <rect x={x} y={bodyTop} width="16" height="40" rx="3" fill={p.accent} />
            <rect x={x + 28} y={bodyTop + 8} width={colW * 0.45} height="24" rx="6" fill={p.ink} opacity="0.85" />
            {lines(x, bodyTop + 66, colW, thumb ? 4 : 6)}
            <rect x={x} y={bodyTop + (thumb ? 190 : 240)} width={colW} height={thumb ? 70 : 80} rx={r} fill={p.mark} />
            {lines(x + 22, bodyTop + (thumb ? 212 : 266), colW - 44, 2)}
          </g>
        );
      })}
      {/* 図 */}
      <rect x={pad} y={figTop} width={W - pad * 2} height={H - figTop - pad} rx={r} fill={p.soft} />
      {Array.from({ length: 3 }, (_, row) => {
        const rowH = (H - figTop - pad - 60) / 3;
        const y = figTop + 30 + row * rowH;
        return (
          <g>
            <rect x={pad + 24} y={y + 10} width="120" height={rowH - 20} rx={r * 0.5} fill={p.accent} opacity="0.9" />
            {Array.from({ length: land ? 4 : 3 }, (_, k) => {
              const n = land ? 4 : 3;
              const cw = (W - pad * 2 - 220 - (n - 1) * 60) / n;
              const cx = pad + 180 + k * (cw + 60);
              return (
                <g>
                  <rect x={cx} y={y + 10} width={cw} height={rowH - 20} rx={r * 0.6} fill={p.paper} stroke={p.line} stroke-width="4" />
                  {lines(cx + 18, y + 30, cw - 36, Math.max(1, Math.min(3, Math.floor((rowH - 50) / 26))))}
                  {k < n - 1 && <path d={`M${cx + cw + 10} ${y + rowH / 2}h38`} stroke={p.accent} stroke-width="8" stroke-linecap="round" marker-end="" />}
                </g>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}

/** 紙にペンで描いた絵（の見本）。data URL の SVG */
function sketch(paths: string, color = '#222'): string {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 120 120'><g fill='none' stroke='${color}' stroke-width='5' stroke-linecap='round' stroke-linejoin='round'>${paths}</g></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const MOCK_DRAWINGS = {
  fish: sketch("<path d='M18 60c18-26 58-30 80 0-22 30-62 26-80 0z'/><path d='M98 60l16-14v28z'/><circle cx='40' cy='55' r='3' fill='#222'/><path d='M58 46c4 8 4 20 0 28'/>"),
  cup: sketch("<path d='M28 44h64l-8 52c-1 6-6 10-12 10H48c-6 0-11-4-12-10z'/><path d='M92 56c12 0 16 16 2 22'/><path d='M50 30c-4-6 4-10 0-16M66 30c-4-6 4-10 0-16'/>"),
  lantern: sketch("<path d='M44 22h32M48 98h24'/><path d='M40 28c-14 18-14 46 0 64h40c14-18 14-46 0-64z'/><path d='M34 44h52M32 60h56M34 76h52'/><path d='M60 98v12'/>", '#b4303f'),
  wave: sketch("<path d='M10 78c14-28 34-34 48-16 6 8 18 8 22-4 4-14-8-24-18-18'/><path d='M10 96c20-10 40-10 54 0s34 10 48 0'/>", '#223a70'),
  chopsticks: sketch("<path d='M24 104 92 14M40 108l60-90'/><path d='M76 30l12 8'/>", '#7e5230'),
  flower: sketch("<circle cx='60' cy='56' r='10'/><path d='M60 46c-8-22 16-22 8 0M70 56c22-8 22 16 0 8M60 66c8 22-16 22-8 0M50 56c-22 8-22-16 0-8'/><path d='M60 66v42M60 92c10-8 20-8 26-4'/>", '#3a7f47'),
};

export const MOCK_LANE: { id: string; thumb: string; label: string; by: SushiAvatar; byName: string; placed?: boolean; lockedBy?: SushiAvatar }[] = [
  { id: 'a1', thumb: MOCK_DRAWINGS.fish, label: 'まぐろ', by: 'ikura', byName: 'こはる', placed: true },
  { id: 'a2', thumb: MOCK_DRAWINGS.cup, label: 'ゆのみ', by: 'tamago', byName: 'みつ' },
  { id: 'a3', thumb: MOCK_DRAWINGS.lantern, label: 'ちょうちん', by: 'maguro', byName: 'あお' },
  { id: 'a4', thumb: MOCK_DRAWINGS.wave, label: 'なみ', by: 'kappa', byName: 'りく', lockedBy: 'kappa' },
  { id: 'a5', thumb: MOCK_DRAWINGS.chopsticks, label: 'はし', by: 'ebi', byName: 'そら' },
];
