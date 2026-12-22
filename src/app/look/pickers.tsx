/**
 * 「色」「フォント」を選ぶ部品。スタイルのパネル（役 B2）が、「一覧／色／フォント／部分ごと」の切りかえの中に置く。
 * 見た目も動きもスタイルの一覧と同じ: 小さいポスターの絵のカードが 2 列にならび、押すとプレビュー、プレビューの帯から「全員に反映」。
 * 言葉で選ばせない。見て、指して選ぶ。
 *
 * 色のカードは、名前の左に 2 色の丸。フォントのカードは、ポスターの左上（タイトルと見出しのあたり）を大きくして見せる
 * （ポスター全体の小さな絵では、書体のちがいが見えない）。
 */
import type { ComponentChildren, JSX } from 'preact';
import { useMemo } from 'preact/hooks';
import type { ThemeTokens } from '../../contracts/design.ts';
import { ThemeCard } from '../../ui/index.ts';
import type { AppContextX } from '../context.ts';
import { lookItems, lookLead } from './logic.ts';
import type { LookItem, LookWhat } from './logic.ts';
import s from './look.module.css';

export interface LookPickerProps {
  ctx: AppContextX;
  /** 小さいポスターの絵（スタイルの一覧と同じ描き方を、役 B2 が渡す。ThemeCard の中の台紙に入る中身だけ） */
  thumb: (theme: ThemeTokens) => ComponentChildren;
  /** カードを押したとき（役 B2 が、スタイルと同じプレビューの始め方につなぐ） */
  onTry: (opts: { key: string; name: string; theme: ThemeTokens; what: 'color' | 'font' }) => void;
  /** いまプレビュー中のカードの key（選んだ印を出す） */
  tryingKey?: string | null;
}

/** もとにするテーマ: プレビュー中ならプレビュー中のテーマ、そうでなければ、いま反映されているテーマ */
export function lookBase(ctx: AppContextX): ThemeTokens {
  return ctx.trying.value?.patch.theme ?? ctx.store.design.value.theme;
}

/** 名前の左の 2 色の丸（白に近い色も見えるように、うすい輪） */
function Dots({ dots }: { dots: [string, string] }) {
  return (
    <>
      <span class={s.dot} style={{ background: dots[0] }} data-testid="look-dot" />
      <span class={s.dot} style={{ background: dots[1] }} data-testid="look-dot" />
    </>
  );
}

function Picker({ ctx, thumb, onTry, tryingKey, what }: LookPickerProps & { what: LookWhat }) {
  const base = lookBase(ctx);
  const applied = ctx.store.design.value.theme;
  const orientation = ctx.store.design.value.orientation;
  const items = useMemo(() => {
    try {
      return lookItems(base, applied, what);
    } catch {
      // 組を作れないテーマ（こわれたデータ）でも、パネルを落とさない
      return [] as LookItem[];
    }
  }, [base, applied, what]);
  return (
    <div class={s.wrap} data-testid={what === 'color' ? 'colorway-picker' : 'typeset-picker'}>
      <p class={s.lead}>{lookLead(base, what)}</p>
      <div class={s.grid}>
        {items.map((it) => (
          <div
            key={it.key}
            data-key={it.key}
            data-applied={it.applied ? '1' : '0'}
          >
            <ThemeCard
              name={it.name}
              lead={it.dots ? <Dots dots={it.dots} /> : undefined}
              orientation={orientation}
              preview={what === 'font' ? <span class={s.zoom}>{thumb(it.theme)}</span> : thumb(it.theme)}
              trying={tryingKey === it.key}
              applied={it.applied && tryingKey !== it.key}
              onTry={() => onTry({ key: it.key, name: it.name, theme: it.theme, what })}
              tryGuide={what === 'color' ? 'color-cards' : 'font-cards'}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ColorwayPicker(p: LookPickerProps): JSX.Element {
  return <Picker {...p} what="color" />;
}

export function TypesetPicker(p: LookPickerProps): JSX.Element {
  return <Picker {...p} what="font" />;
}
