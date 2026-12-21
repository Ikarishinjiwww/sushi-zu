/**
 * Rich 文字列を描く。文字はすべてテキストノード（HTML として解釈しない）。
 *
 * 協力者の呼び名:
 *   letter モード … {A} も {Aさん} も、文字「A」だけ（素案どおり）
 *   sushi モード  … {A} は印（すしの形・割り当てた絵）だけ。{Aさん} は印 + 「まぐろさん」
 */
import type { ComponentChildren } from 'preact';
import { useContext } from 'preact/hooks';
import type { ContentPack, ParticipantKey } from '../contracts/content.ts';
import { Art } from './Art.tsx';
import { Ctx } from './ctx.ts';
import { parseRich, whoText } from './rich.ts';

const EMOJI = /(\p{Extended_Pictographic}\uFE0F?)/u;
const SUSHI_EMOJI = /^\u{1F363}\uFE0F?$/u;

/**
 * 絵文字: すし（🍣）は自分で描いた線の印に置きかえる（どのふんいきでも色がなじみ、印刷でも線のまま）。
 * ほかの絵文字は、そのまま文字として出す。
 */
function withEmoji(text: string): ComponentChildren {
  if (!EMOJI.test(text)) return text;
  return text.split(EMOJI).map((part, i) =>
    i % 2 === 1 ? (
      SUSHI_EMOJI.test(part) ? (
        <span class="p-mk p-mk-s p-mk-emoji" key={i} role="img" aria-label="すし">
          <SushiGlyph kind="maguro" />
        </span>
      ) : (
        <span class="p-emoji" key={i}>
          {part}
        </span>
      )
    ) : (
      part
    ),
  );
}

export function R({ text }: { text: unknown }) {
  const ctx = useContext(Ctx)!;
  const spans = parseRich(text);
  return (
    <>
      {spans.map((sp, i) => {
        let node: ComponentChildren;
        if (sp.kind === 'text') node = withEmoji(sp.text);
        else if (ctx.names === 'sushi')
          node = sp.honor ? (
            <span class="p-who p-who-full" data-p={sp.key}>
              {ctx.markersApart ? null : <Marker k={sp.key} />}
              {whoText(ctx.pack, sp.key, true, 'sushi')}
            </span>
          ) : (
            <Marker k={sp.key} inline />
          );
        else
          node = (
            <span class="p-who" data-p={sp.key}>
              {whoText(ctx.pack, sp.key, sp.honor, ctx.names)}
            </span>
          );
        if (sp.i) node = <i class="p-i">{node}</i>;
        if (sp.b) node = <b class="p-b">{node}</b>;
        return <span key={i}>{node}</span>;
      })}
    </>
  );
}

/** 1行に収める行 */
export function FitLine({ text, cls, hang, group, children }: { text?: unknown; cls?: string; hang?: boolean; group?: boolean; children?: ComponentChildren }) {
  return (
    <span class={`p-fl${cls ? ` ${cls}` : ''}`} data-fit="ok" data-fg={group ? '' : undefined} data-hang={hang ? '' : undefined}>
      <span class="p-fi">{children ?? <R text={text} />}</span>
    </span>
  );
}

export type SushiKind = 'maguro' | 'ebi' | 'tamago';

const BY_NAME: Record<string, SushiKind> = { まぐろ: 'maguro', マグロ: 'maguro', 鮪: 'maguro', えび: 'ebi', エビ: 'ebi', 海老: 'ebi', たまご: 'tamago', タマゴ: 'tamago', 玉子: 'tamago' };
const BY_KEY: Record<ParticipantKey, SushiKind> = { A: 'maguro', B: 'ebi', C: 'tamago' };

/** その協力者の、すしの形（すし名が知っている名前ならその形、そうでなければ A・B・C の順） */
export function sushiKindOf(pack: ContentPack, k: ParticipantKey): SushiKind {
  const name = pack.participants?.[k]?.sushi;
  return (typeof name === 'string' && BY_NAME[name]) || BY_KEY[k] || 'maguro';
}

/**
 * すしの印（顔なし・線の絵）。線は文字の色、ねたは協力者の色（--mk）、しゃりは紙の色。
 * 30px でも見分けられ、120px でも粗くならないように、形は大きく、線は少なく。
 */
export function SushiGlyph({ kind }: { kind: SushiKind }) {
  return (
    <svg class="p-mk-sushi" viewBox="0 0 46 32" aria-hidden="true" data-kind={kind}>
      <path class="p-sushi-rice" d="M9 21.2c0-2.4 2.4-3.8 5.4-3.8h17.2c3 0 5.4 1.4 5.4 3.8v1.4c0 3.2-2.6 5.2-6 5.2H15c-3.4 0-6-2-6-5.2z" />
      <path class="p-sushi-grain" d="M14.6 23.4h2.4M20.8 24.9h2.4M27.4 23.2h2.4M32 25.1h1.6" />
      {kind === 'maguro' ? (
        <>
          <path class="p-sushi-neta" d="M4.4 16.3C6.1 11 12.7 8.2 23.2 8.2c10.2 0 16.4 2.5 18 6.7.6 1.6-.5 3-2.3 3H6.8c-1.7 0-2.8-.6-2.4-1.6z" />
          <path class="p-sushi-detail" d="M13.2 16.4c3-3.6 7.6-5.4 13.1-5.8M22.6 16.6c2.7-2.7 6.3-4 10.8-4.2" />
        </>
      ) : kind === 'ebi' ? (
        <>
          <path class="p-sushi-neta" d="M3.8 16.2c1.2-4.4 5.6-6.9 12.4-7.4l14.2-.9c3-.2 5 1.2 5.6 3.4l.3 1 5.2-4.1c.9-.7 2.1 0 1.9 1.1l-1.3 7.7c-.1.6-.6.9-1.2.9H6c-1.6 0-2.6-.7-2.2-1.7z" />
          <path class="p-sushi-line" d="M14.6 9.4c.9 2.3.9 5 0 8.2M20.6 8.9c.9 2.5.9 5.5 0 8.8M26.6 8.5c.9 2.6.9 5.8 0 9.2M32.2 8.6c.7 2.5.7 5.6 0 9" />
        </>
      ) : (
        <>
          <path class="p-sushi-neta" d="M8.2 8.6h29.6a3 3 0 0 1 3 3v6.3H5.2v-6.3a3 3 0 0 1 3-3z" />
          <path class="p-sushi-detail" d="M8.6 13.2h28.8" />
          <path class="p-sushi-nori" d="M20.6 7.6h4.8v20.6h-4.8z" />
        </>
      )}
    </svg>
  );
}

/**
 * 協力者の印。割り当てた絵があればその絵、なければ letter モードは丸に文字、sushi モードはすしの形。
 * 読み上げでは、すし名（letter モードでは文字）として読まれる。
 */
export function Marker({ k, inline }: { k: ParticipantKey; inline?: boolean }) {
  const ctx = useContext(Ctx)!;
  const slotId = `participant:${k}` as const;
  const asset = ctx.design.slots?.[slotId];
  const src = asset ? ctx.assets.src(asset) : null;
  const name = whoText(ctx.pack, k, false, ctx.names);
  const cls = inline ? ' p-mk-inline' : '';
  if (asset) {
    return (
      <span class={`p-mk p-mk-slot${cls}`} data-p={k} data-slot={slotId} role="img" aria-label={name}>
        {src ? <Art assetId={asset} /> : null}
      </span>
    );
  }
  if (ctx.names === 'sushi') {
    return (
      <span class={`p-mk p-mk-s${cls}`} data-p={k} role="img" aria-label={name}>
        <SushiGlyph kind={sushiKindOf(ctx.pack, k)} />
      </span>
    );
  }
  const p = ctx.pack.participants?.[k];
  return (
    <span class={`p-mk p-mk-l${cls}`} data-p={k} role="img" aria-label={name}>
      <span aria-hidden="true">{(p && p.letter) || k}</span>
    </span>
  );
}
