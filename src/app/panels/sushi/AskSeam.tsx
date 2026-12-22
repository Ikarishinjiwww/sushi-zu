/**
 * 「ことばでたのむ」（src/app/ask）への継ぎ目。読めたら使い、読めない・まだ無いときは、キットの欄で静かに代わる。
 * どちらも data-ask-drop の箱で包む（レーンから絵を引っぱって落とせる）。
 *
 * 出てきた絵の案（カード）も、レーンの絵と同じく指・マウスで引っぱれるようにする（舞台・場所・欄へ）。
 */
import type { ComponentType } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { AiCard, AiTarget } from '../../../contracts/ai.ts';
import type { AppContext } from '../../../contracts/app.ts';
import { AskBox, type AskStatus } from '../../../ui/index.ts';
import { assetDrag, beginAssetDrag, shouldSwallowClick } from '../../lane/index.ts';
import { askOffReason } from '../../ask/offReason.ts';
import type { AppContextX } from '../../context.ts';
import s from './sushi.module.css';

type AskComp = ComponentType<{ ctx: AppContext; target: AiTarget; examples?: string[]; placeholder?: string; lead?: string; compact?: boolean }>;
type ResultsComp = ComponentType<{ ctx: AppContext; target: AiTarget; onUse?: (assetId: string, card: Extract<AiCard, { kind: 'image' }>, from: { reqId: string; index: number }) => void; limit?: number }>;

const mods = import.meta.glob(['../../ask/index.ts', '../../ask/index.tsx']);
let loading: Promise<{ Ask: AskComp | null; AskResults: ResultsComp | null }> | null = null;

function loadAsk() {
  loading ??= (async () => {
    const key = Object.keys(mods)[0];
    if (!key) return { Ask: null, AskResults: null };
    try {
      const m = (await mods[key]!()) as Record<string, unknown>;
      return {
        Ask: typeof m.Ask === 'function' ? (m.Ask as AskComp) : null,
        AskResults: typeof m.AskResults === 'function' ? (m.AskResults as ResultsComp) : null,
      };
    } catch (e) {
      console.warn('[sushi] ことばの欄を読めなかった。代わりで動く', e);
      return { Ask: null, AskResults: null };
    }
  })();
  return loading;
}

function useAskModule() {
  const [m, setM] = useState<{ Ask: AskComp | null; AskResults: ResultsComp | null } | 'loading'>('loading');
  useEffect(() => {
    let alive = true;
    void loadAsk().then((x) => alive && setM(x));
    return () => {
      alive = false;
    };
  }, []);
  return m;
}

export function AskSeam({ ctx, target, examples: all, placeholder }: { ctx: AppContext; target: AiTarget; examples?: string[]; placeholder?: string }) {
  const m = useAskModule();
  const over = assetDrag.value?.over === 'ask';
  // 例の札は、欄にカーソルがあるときだけ（ふだんはパネルの高さを使わない）。
  // 札を押す瞬間に欄からカーソルが外れても札が消えないよう、外れてから少し待って隠す
  const [focused, setFocused] = useState(false);
  const hideT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onIn = () => {
    if (hideT.current) clearTimeout(hideT.current);
    setFocused(true);
  };
  const onOut = (e: FocusEvent) => {
    const box = e.currentTarget as HTMLElement;
    const next = e.relatedTarget as Node | null;
    if (next && box.contains(next)) return;
    if (hideT.current) clearTimeout(hideT.current);
    hideT.current = setTimeout(() => {
      if (!box.contains(document.activeElement)) setFocused(false);
    }, 220);
  };
  useEffect(() => () => void (hideT.current && clearTimeout(hideT.current)), []);
  const examples = focused ? all : undefined;
  if (m === 'loading') return <div class={s.askDrop} data-ask-drop="" />;
  return (
    <div class={s.askDrop} data-ask-drop="" data-over={over ? 'true' : undefined} data-testid="ask-drop" onFocusIn={onIn} onFocusOut={onOut}>
      {m.Ask ? <m.Ask ctx={ctx} target={target} examples={examples} placeholder={placeholder} /> : <FallbackAsk ctx={ctx} target={target} examples={examples} placeholder={placeholder} />}
    </div>
  );
}

/** 代わりの欄（ask が無いとき）。送ると ctx.ask */
function FallbackAsk({ ctx, target, examples, placeholder }: { ctx: AppContext; target: AiTarget; examples?: string[]; placeholder?: string }) {
  const [text, setText] = useState('');
  const about = ctx.askAbout.value;
  const off = askOffReason(ctx as AppContextX);
  const status: AskStatus = off ? { kind: 'off', message: off.text } : { kind: 'idle' };
  return (
    <AskBox
      value={text}
      onInput={setText}
      onSubmit={(t) => {
        ctx.ask(t, target);
        setText('');
      }}
      status={status}
      examples={examples}
      placeholder={placeholder}
      attached={about ? { label: about.label, thumb: about.assetId ? ctx.store.assetSrc(about.assetId).value : null, onClear: () => (ctx.askAbout.value = null) } : null}
      dropActive={assetDrag.value?.over === 'ask'}
    />
  );
}

export function AskResultsSeam({ ctx, target, onUse }: { ctx: AppContext; target: AiTarget; onUse: (assetId: string) => void }) {
  const m = useAskModule();
  if (m === 'loading' || !m.AskResults) return null;
  const R = m.AskResults;
  // 絵の案を、指・マウスで引っぱれるようにする（どの絵かは、たのみごとの id と、何枚目の絵かで決まる）
  const findAsset = (el: HTMLElement): { assetId: string; label: string; thumb: string | null } | null => {
    const block = el.closest<HTMLElement>('[data-req]');
    const reqId = block?.getAttribute('data-req');
    if (!block || !reqId) return null;
    const cards = Array.from(block.querySelectorAll<HTMLElement>('[data-testid="ask-image-card"]'));
    const i = cards.indexOf(el);
    const imgs = (ctx.store.options.peek()[reqId]?.cards ?? []).filter((c): c is Extract<AiCard, { kind: 'image' }> => c?.kind === 'image');
    const c = imgs[i];
    if (!c) return null;
    const meta = ctx.store.assets.peek().find((a) => a.id === c.assetId);
    if (!meta) return null;
    return { assetId: c.assetId, label: c.label || meta.label, thumb: el.querySelector('img')?.getAttribute('src') ?? meta.thumb };
  };
  return (
    <div
      class={s.results}
      onPointerDown={(e) => {
        const el = (e.target as Element).closest<HTMLElement>('[data-testid="ask-image-card"]');
        if (!el || (e.target as Element).closest('[aria-pressed], [data-like]')) return;
        const a = findAsset(el);
        if (!a) return;
        el.style.touchAction = 'pan-y';
        beginAssetDrag(e, { ctx, assetId: a.assetId, thumb: a.thumb, label: a.label, el, scrollAxis: 'y' });
      }}
      onDragStartCapture={(e) => {
        // ポインターで引っぱるので、ブラウザの引っぱり（指では動かない）は使わない
        if ((e.target as Element).closest?.('[data-testid="ask-image-card"]')) e.preventDefault();
      }}
      onClickCapture={(e) => {
        if (shouldSwallowClick()) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <R ctx={ctx} target={target} onUse={(assetId) => onUse(assetId)} />
    </div>
  );
}
