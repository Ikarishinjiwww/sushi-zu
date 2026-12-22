/**
 * 見本帳と見本の画面のためだけのダミー（すしのことば）。本番では使わない。
 * ポスター: 本物のポスターの部品（src/poster）で、ダミーの内容包（public/packs/dummy.json）を描く（RealPoster・ThumbPoster）。
 * 読めないあいだ・読めなかったときは、見取り図（MockPoster）を出す。
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { ContentPack } from '../../contracts/content.ts';
import { POSTER_SIZE, makeDesign } from '../../contracts/design.ts';
import type { DesignState, Orientation, ThemeTokens } from '../../contracts/design.ts';
import type { PosterAssets } from '../../contracts/poster.ts';
import type { SushiAvatar } from '../../contracts/room.ts';
import { LAYOUT_PRESETS } from '../../presets/layouts.ts';
import { Poster, loadDummyPack, thumbUrl } from '../../poster/index.ts';
import type { MemberView } from '../composites/bar.tsx';
import type { GuideTaskView, ArtStyleView, HostCheckView } from '../guide/types.ts';

export const MOCK_MEMBERS: MemberView[] = [
  { uid: 'u5', name: 'りく', avatar: 'maguro', device: 'pc', doing: 'スタイルを見ています' },
  { uid: 'u2', name: 'きい', avatar: 'ebi', device: 'pc', doing: 'レイアウトを変更しました' },
  { uid: 'u1', name: 'みつ', avatar: 'tamago', device: 'pc', host: true, me: true, doing: 'スタイルを見ています' },
  { uid: 'u4', name: 'こはる', avatar: 'ikura', device: 'pc', doing: 'イラストを撮影しています' },
  { uid: 'u3', name: 'あお', avatar: 'kappa', device: 'pc', doing: 'ミントに♡をつけました', fresh: true },
];

export const MOCK_TITLES = [
  { kind: '問いの形', text: 'なぜ、すしは回ると楽しいのか' },
  { kind: '結論の形', text: '回るすしは、選ぶ時間をおいしくする' },
  { kind: '語りの形', text: '「次はどれにしよう」と言いたくなる店' },
];

type Pal = { paper: string; ink: string; accent: string; mark: string; soft: string; line: string };

const DEFAULT_PAL: Pal = { paper: '#ffffff', ink: '#1b1b1b', accent: '#19b394', mark: '#e2f5ee', soft: '#eef0f5', line: '#1b1b1b' };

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
        font-family="'Zen Maru Gothic','Yu Gothic UI',sans-serif"
        font-weight="800"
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
  lantern: sketch("<path d='M44 22h32M48 98h24'/><path d='M40 28c-14 18-14 46 0 64h40c14-18 14-46 0-64z'/><path d='M34 44h52M32 60h56M34 76h52'/><path d='M60 98v12'/>", '#e8557a'),
  wave: sketch("<path d='M10 78c14-28 34-34 48-16 6 8 18 8 22-4 4-14-8-24-18-18'/><path d='M10 96c20-10 40-10 54 0s34 10 48 0'/>", '#2f7fd0'),
  chopsticks: sketch("<path d='M24 104 92 14M40 108l60-90'/><path d='M76 30l12 8'/>", '#7e5230'),
  flower: sketch("<circle cx='60' cy='56' r='10'/><path d='M60 46c-8-22 16-22 8 0M70 56c22-8 22 16 0 8M60 66c8 22-16 22-8 0M50 56c-22 8-22-16 0-8'/><path d='M60 66v42M60 92c10-8 20-8 26-4'/>", '#11977c'),
};

export const MOCK_LANE: { id: string; thumb: string; label: string; by: SushiAvatar; byName: string; placed?: boolean; lockedBy?: SushiAvatar }[] = [
  { id: 'a1', thumb: MOCK_DRAWINGS.fish, label: 'まぐろ', by: 'ikura', byName: 'こはる', placed: true },
  { id: 'a2', thumb: MOCK_DRAWINGS.cup, label: 'ゆのみ', by: 'tamago', byName: 'みつ' },
  { id: 'a3', thumb: MOCK_DRAWINGS.lantern, label: 'ちょうちん', by: 'maguro', byName: 'りく' },
  { id: 'a4', thumb: MOCK_DRAWINGS.wave, label: 'なみ', by: 'kappa', byName: 'あお', lockedBy: 'kappa' },
  { id: 'a5', thumb: MOCK_DRAWINGS.chopsticks, label: 'はし', by: 'ebi', byName: 'きい' },
];

// ───────── 本物のポスター（ダミーの内容包で描く） ─────────

let packOnce: Promise<ContentPack | null> | null = null;
function usePack(): ContentPack | null {
  const [pack, setPack] = useState<ContentPack | null>(null);
  useEffect(() => {
    let alive = true;
    try {
      packOnce ??= loadDummyPack();
      void packOnce.then((p) => alive && setPack(p)).catch(() => undefined);
    } catch {
      /* 読めなければ見取り図のまま */
    }
    return () => {
      alive = false;
    };
  }, []);
  return pack;
}

const NO_ASSETS: PosterAssets = { src: () => null, meta: () => null };

/** 見本のデザイン（いちばん目のレイアウトに、スタイルを当てる） */
export function mockDesign(theme: ThemeTokens, orientation?: Orientation): DesignState {
  const preset = LAYOUT_PRESETS.find((p) => !orientation || p.orientation === orientation) ?? LAYOUT_PRESETS[0]!;
  return makeDesign(preset, theme);
}

/** 本物のポスターを、親の大きさに収めて描く（親いっぱい。縦横の比は紙のまま） */
export function RealPoster({ theme, orientation = 'landscape' }: { theme: ThemeTokens; orientation?: Orientation }) {
  const pack = usePack();
  const box = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(0);
  const size = POSTER_SIZE[orientation];
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setK(Math.min(el.clientWidth / size.w, el.clientHeight / size.h));
    fit();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [orientation]);
  const design = mockDesign(theme, orientation);
  return (
    <div ref={box} style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
      {pack && k > 0 ? (
        <div style={{ position: 'absolute', left: 0, top: 0, width: `${size.w}px`, height: `${size.h}px`, transform: `scale(${k})`, transformOrigin: '0 0' }}>
          <Poster pack={pack} design={design} assets={NO_ASSETS} mode="screen" />
        </div>
      ) : (
        <MockPoster orientation={orientation} theme={theme} />
      )}
    </div>
  );
}

/** 本物のポスターの小さな絵（PNG）。作っているあいだは見取り図 */
export function ThumbPoster({ theme }: { theme: ThemeTokens }) {
  const pack = usePack();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!pack) return;
    let alive = true;
    try {
      void thumbUrl(mockDesign(theme), pack, 360)
        .then((u) => alive && setUrl(u))
        .catch(() => undefined);
    } catch {
      /* 見取り図のまま */
    }
    return () => {
      alive = false;
    };
  }, [pack, theme.id]);
  return url ? <img src={url} alt="" style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover' }} draggable={false} /> : <MockPoster theme={theme} detail="thumb" />;
}

// ───────── 案内（いまやること）の見本 ─────────


type T = GuideTaskView;
const t = (id: string, state: T['state'], text: string, extra: Partial<T> = {}): T => ({ id, state, optional: false, text, ...extra });

/** ステップごとの「いまやること」（guide.md 3 章の文。見本の数字） */
export const MOCK_TASKS: Record<'member' | 'host', Record<string, GuideTaskView[]>> = {
  member: {
    lobby: [
      t('profile', 'done', '名前とアイコンを決める', { sub: 'みつさん・たまご', action: [{ id: 'edit-profile', label: '変更' }] }),
      t('wait', 'now', 'メンバーがそろうのを待つ', { sub: 'いま3人が参加中', wait: true }),
      t('phone', 'todo', 'スマホでも参加する', { optional: true, sub: 'あとで、手描きのイラストを撮影できます', action: [{ id: 'show-qr', label: 'QRコードを表示' }] }),
    ],
    daimoku: [
      t('compare', 'done', '3つのタイトル案を見比べる', { guide: 'title-cards' }),
      t('vote', 'now', 'いちばん良いと思う案に投票する', { sub: '3/5人が投票済み', guide: 'vote' }),
      t('decide', 'todo', 'ホストがタイトルを決定します', { wait: true }),
    ],
    narabe: [
      t('orientation', 'done', '横向き・縦向きを見比べて投票する', { sub: '4/5人が投票済み', guide: 'orientation' }),
      t('decide', 'done', 'ホストが向きを決定します', { wait: true }),
      t('fit', 'now', '用紙に収まっているか確認する', { sub: 'はみ出しています', guide: 'autofit' }),
      t('drag', 'todo', 'ブロックをドラッグして入れ替える', { optional: true }),
    ],
    funiki: [
      t('preview', 'done', 'スタイルを選んで、ポスターで確認する', { guide: 'theme-cards' }),
      t('like', 'now', '気に入ったものに♡をつける', { sub: '3/5人が♡をつけました', guide: 'like' }),
      t('apply', 'todo', '決まったら「全員に反映」', { sub: 'みんなの♡：ミント3・コバルト2', guide: 'apply-all' }),
      t('parts', 'todo', '部分ごとに調整する', { optional: true }),
    ],
    sushi: [
      t('add', 'now', 'イラストを用意する', { guide: 'add-art' }),
      t('place', 'todo', 'イラスト一覧からドラッグして、ポスターに置く', { guide: 'lane' }),
      t('names', 'todo', '協力者の呼び方を選ぶ', { optional: true, guide: 'names' }),
    ],
    shiage: [
      t('distance', 'done', '離れて見て、読めるか確認する', { guide: 'distance' }),
      t('checks', 'now', 'チェック項目を確認する', { sub: 'あと1件', guide: 'checks' }),
      t('finish', 'todo', 'ホストが保存すると完成です', { wait: true }),
    ],
  },
  host: {
    lobby: [
      t('pack', 'done', '本番の文章を読み込む', { optional: true }),
      t('host-link', 'done', 'ホスト用リンクを保存する', { sub: 'ブラウザを閉じても、このリンクで戻れます' }),
      t('invite', 'now', '招待リンクをメンバーに送る', { guide: 'invite' }),
      t('start', 'todo', 'そろったら「始める」', { sub: 'いま3人が参加中', guide: 'start' }),
    ],
    daimoku: [
      t('compare', 'done', '3つのタイトル案を見比べる', { guide: 'title-cards' }),
      t('vote', 'done', 'いちばん良いと思う案に投票する', { sub: '5/5人が投票済み', guide: 'vote' }),
      t('decide', 'now', '投票がそろったら、タイトルを決定する', { sub: '同数のときは、ホストが選びます', guide: 'decide-title' }),
    ],
    narabe: [
      t('orientation', 'now', '横向き・縦向きを見比べて投票する', { sub: '2/5人が投票済み', guide: 'orientation' }),
      t('decide', 'todo', '向きを決定する', { guide: 'decide-orientation' }),
      t('fit', 'todo', '用紙に収まっているか確認する', { sub: '確認中です' }),
      t('drag', 'todo', 'ブロックをドラッグして入れ替える', { optional: true }),
    ],
    funiki: [
      t('preview', 'done', 'スタイルを選んで、ポスターで確認する', { guide: 'theme-cards' }),
      t('like', 'now', '気に入ったものに♡をつける', { sub: '3/5人が♡をつけました', guide: 'like' }),
      t('apply', 'todo', '決まったら「全員に反映」', { sub: 'みんなの♡：ミント3・コバルト2', guide: 'apply-all' }),
      t('parts', 'todo', '部分ごとに調整する', { optional: true }),
    ],
    sushi: [
      t('add', 'done', 'イラストを用意する', { sub: 'いま4個', guide: 'add-art' }),
      t('place', 'done', 'イラスト一覧からドラッグして、ポスターに置く', { guide: 'lane' }),
      t('names', 'todo', '協力者の呼び方を選ぶ', { optional: true, guide: 'names' }),
    ],
    shiage: [
      t('distance', 'done', '離れて見て、読めるか確認する', { guide: 'distance' }),
      t('checks', 'done', 'チェック項目を確認する', { guide: 'checks' }),
      t('finish', 'now', '保存して完成にする', { guide: 'finish' }),
    ],
  },
};

/** タッチの見本（18 個）。絵は public/art-styles/<id>.webp */
const ART: [string, string, string][] = [
  ['clay', 'ねんど', 'solid'],
  ['gloss3d', 'つやつや3D', 'solid'],
  ['real', 'リアル', 'solid'],
  ['felt', 'フェルト', 'solid'],
  ['watercolor', '水彩', 'paint'],
  ['gouache', '厚塗り', 'paint'],
  ['pencil', '色えんぴつ', 'paint'],
  ['crayon', 'クレヨン', 'paint'],
  ['sumi', '墨絵', 'paint'],
  ['pen', 'ペン画', 'paint'],
  ['ukiyoe', '浮世絵風', 'print'],
  ['retro', 'レトロ印刷', 'print'],
  ['hanko', '消しゴムはんこ', 'print'],
  ['kirie', '切り絵', 'print'],
  ['anime', 'アニメ風', 'graphic'],
  ['vector', 'アイコン風', 'graphic'],
  ['pixel', 'ドット絵', 'graphic'],
  ['sticker', 'ステッカー', 'graphic'],
];
const BASE = (() => {
  try {
    const b = import.meta.env?.BASE_URL ?? '/';
    return b.endsWith('/') ? b : `${b}/`;
  } catch {
    return '/';
  }
})();
export const MOCK_ART_STYLES: ArtStyleView[] = ART.map(([id, label, group]) => ({ id, label, group, url: `${BASE}art-styles/${id}.webp` }));

export const MOCK_HOST_CHECKS: HostCheckView[] = [
  { id: 'pack', label: '本番の文章', done: true, sub: '読み込み済み' },
  { id: 'ai', label: '言葉でリクエストの設定', done: false, sub: 'まだ設定していません', action: { id: 'ai', label: '設定' } },
  { id: 'invite', label: '招待リンク', done: true, sub: '3人が参加中' },
  { id: 'host-link', label: 'ホスト用リンク', done: false, sub: 'ブラウザを閉じても、このリンクから戻れます', action: { id: 'copy-host-link', label: 'コピー' } },
];
