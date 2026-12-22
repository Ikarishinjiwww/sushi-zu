/**
 * 場面の図の、どの構図でも使う部品（文字の行・協力者の言葉・番号・札・絵の置き場・四角）。
 * 構図（comps/）は、ここから import して、置く場所だけを自分で決める。
 *   import { ArtSpot, Box, Lines, Look, No, SayLine, T, Tag, Voice, at } from '../parts.tsx';
 */
import { createContext } from 'preact';
import type { ComponentChildren } from 'preact';
import { useContext } from 'preact/hooks';
import type { ParticipantKey, PlaceId, Rect, Rich, SceneFigureBlock, SceneVoice } from '../../contracts/content.ts';
import { Art } from '../Art.tsx';
import { Ctx } from '../ctx.ts';
import { FONTS } from '../fonts.ts';
import { FitLine, Marker, R } from '../Rich.tsx';
import { whoText } from '../rich.ts';
import { NoRing, Wave } from './shapes.tsx';
import { fitInside, splitCircled, tiltOf } from './skin.ts';
import type { SceneLook } from './skin.ts';

/** 構図の部品が受け取るもの。図の根（.p-fig。大きさ w × h・CSS 変数・data-skin・data-comp）は SceneFigure が描く。構図は、その中身だけを返す */
export interface CompProps {
  block: SceneFigureBlock;
  /** スキンの決めごと（部品の中では useContext(Look) でも読める） */
  look: SceneLook;
  /** カンバスの大きさ（図の内側の px。block.size と同じ） */
  w: number;
  h: number;
  /** 紙が縦向き（図は横に長い）か */
  portrait: boolean;
}

/** スキンの決めごと。SceneFigure が渡す */
export const Look = createContext<SceneLook>(null as unknown as SceneLook);

/** 図の内側の四角 → 置き場所の style */
export const at = (r: Rect) => ({ left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });

/**
 * 1 行ぶんの文字。行の頭の「 の左の空きと、行の終わりの 、。 の右の空き（どちらも半字）は、行の幅に数えない:
 * 下の行と字の頭がそろい、空きのために行ぜんたいが縮むこともない（つめるのは base.css の .p-sc-ob・.p-sc-oe）
 */
export function T({ text }: { text: Rich }) {
  const head = text.startsWith('「') ? 1 : 0;
  const tail = text.length - head > 1 && /[、。]$/.test(text) ? 1 : 0;
  if (!head && !tail) return <R text={text} />;
  return (
    <>
      {head ? <span class="p-sc-ob">「</span> : null}
      <R text={text.slice(head, text.length - tail)} />
      {tail ? <span class="p-sc-oe">{text.slice(-1)}</span> : null}
    </>
  );
}

/** 行のまとまり。1 要素 = 1 行。同じ役（cls）の行は、どこでも同じ大きさにそろう（fit.ts の data-fit-set）。read = 読む文字の下限（minTextMm）に数える */
export function Lines({ cls, lines, part, read }: { cls: string; lines: readonly Rich[] | undefined; part?: string; read?: boolean }) {
  if (!lines?.length) return null;
  return (
    <div class={cls} data-part={part} data-fg="" data-fit-set={cls} data-minbody={read ? 'small' : undefined}>
      {lines.map((l, i) => (
        <FitLine key={i}>
          <T text={l} />
        </FitLine>
      ))}
    </div>
  );
}

/**
 * 言葉の行を縮めてよい下限。いちばん小さい言葉（34px）でも 8mm、項目の言葉（46px）なら 9.9mm なので、
 * 折り返すより先に、ここまで縮める（ふつうの行の下限は FIT_MIN）
 */
const FIT_VOICE = 0.82;

/** 協力者の言葉。最後の行のあとに「（だれ）」 */
export function Voice({ v, cls }: { v: SceneVoice | undefined; cls: string }) {
  const ctx = useContext(Ctx)!;
  if (!v?.lines.length) return null;
  return (
    <div class={`p-sc-voice ${cls}`} data-part="voice" data-by={v.by} data-fg="" data-fit-set={cls} data-fit-min={FIT_VOICE} data-minbody="small">
      {v.lines.map((l, i) => (
        <FitLine key={i}>
          <span class="p-sc-v">
            <T text={l} />
          </span>
          {i === v.lines.length - 1 ? (
            <span class="p-attr p-sc-by" data-p={v.by}>
              （{ctx.names === 'sushi' ? <By k={v.by} /> : <span class="p-attr-name">{whoText(ctx.pack, v.by, false, 'letter')}</span>}）
            </span>
          ) : null}
        </FitLine>
      ))}
    </div>
  );
}

/**
 * だれの言葉か: しるしと、すしの名前。長い名前（4 字以上: かっぱ巻き・サーモン）は、しるしを省いて名前だけにする。
 * しるしのぶんまで入れると言葉の行があふれ、4 つの項目の言葉がそろって小さくなるため
 */
export function By({ k }: { k: ParticipantKey }) {
  const ctx = useContext(Ctx)!;
  const name = whoText(ctx.pack, k, false, 'sushi');
  return (
    <span class="p-who p-who-full">
      {[...name].length < 4 ? <Marker k={k} /> : null}
      {name}
    </span>
  );
}

/** 番号のしるし（項目の番号と、ひとことの中の ①②③ で、同じ形を使う） */
export function No({ n, inline }: { n: string; inline?: boolean }) {
  const look = useContext(Look);
  return (
    <span class={`p-sc-no${inline ? ' p-sc-no-in' : ''}`}>
      {look.skin === 'fusen' ? <NoRing n={n} /> : null}
      <span class="p-sc-no-n">{n}</span>
    </span>
  );
}

/** ひとことの行: 丸つき数字は、項目の番号と同じしるしに置きかえる */
export function SayLine({ text, last }: { text: Rich; last: boolean }) {
  const look = useContext(Look);
  const parts = splitCircled(text);
  return (
    <FitLine>
      {parts.map((p, i) => (p.no ? <No key={i} n={p.no} inline /> : <R key={i} text={p.text} />))}
      {last && look.skin === 'fukidashi' ? <Wave seed={text} /> : null}
    </FitLine>
  );
}

/**
 * 絵の置き場（スロット place:<id>）。r = 図の内側の四角。絵は縦横比のまま収まる（切らない）。
 * 空のときは何も描かず、場所だけを編集の舞台に知らせる（data-slot-empty）
 */
export function ArtSpot({ id, r }: { id: PlaceId; r: Rect }) {
  const ctx = useContext(Ctx)!;
  const look = useContext(Look);
  const slot = `place:${id}` as const;
  const asset = ctx.design.slots?.[slot];
  if (!asset) return <div class="p-sc-artspot" data-slot-empty={slot} aria-hidden="true" style={at(r)} />;
  return (
    <div class="p-sc-art" data-slot={slot} data-part="place" style={at(r)}>
      {ctx.assets.src(asset) ? (
        <div class="p-sc-pic" style={{ ...fitInside(r, ctx.assets.meta(asset), look.artRoom), ...(look.skin === 'fusen' ? { transform: `rotate(${tiltOf(id, 1, 2)}deg)` } : {}) }}>
          {look.skin === 'fusen' ? <i class="p-sc-tape" /> : null}
          <Art assetId={asset} />
        </div>
      ) : null}
    </div>
  );
}

/** 四角 1 つ。中身が高さに入らないときは、今の図のカードと同じく --cf で縮める（data-card と .p-card-in の約束） */
export function Box({ id, r, cls, part, tone, style, children, before }: { id: string; r: Rect; cls: string; part: string; tone?: string; style?: Record<string, string>; children: ComponentChildren; before?: ComponentChildren }) {
  return (
    <div class={`p-sc-box ${cls}`} data-card={id} data-fit-set={cls} data-first={r.x === 0 ? '' : undefined} data-part={part} data-tone={tone} style={{ ...at(r), ...style }}>
      {before}
      <div class="p-card-in">{children}</div>
    </div>
  );
}

/** 区画の名前は、いつも太く見せる。見出しの書体に太い字が無いときは、同じ色の細いふちを足す */
export function useZoneTagStyle(): Record<string, string> {
  const { theme } = useContext(Ctx)!;
  const heavy = Math.max(...(FONTS[theme.fonts.heading] ?? FONTS['noto-sans']).weights);
  return heavy < 700 ? { '-webkit-text-stroke': '0.03em currentColor' } : {};
}

export function Tag({ text, cls, style }: { text: Rich; cls: string; style?: Record<string, string> }) {
  return (
    <div class={`p-sc-tag ${cls}`} data-part="label" style={style}>
      <R text={text} />
    </div>
  );
}
