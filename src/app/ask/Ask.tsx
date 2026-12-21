/**
 * ことばでたのむ欄（キットの AskBox をつないだもの）。
 * - 80 字まで（日本語の変換中は送らない）。何も書かずに送ると「おまかせ」
 * - 例のことばは、押すとそのまま送る
 * - ctx.askAbout（指さした部分・引きもどした案や絵）を、はずせる札として欄の中に出す
 * - 案のカードや絵を引きもどすと、その札が付く
 * - 進行役の画面が受けつけていない・部屋に入っていないときは、理由を 1 文で出して送れない
 * ぜんぶ store の signal から決まる（読みこみ直しても、ほかの端末でも同じ）。
 */
import { useComputed } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { AiTarget } from '../../contracts/ai.ts';
import { REQUEST_TEXT_MAX } from '../../contracts/ai.ts';
import { AskBox, Chip, DRAG_ASSET, DRAG_OPTION, Icon, cx, type AskStatus } from '../../ui/index.ts';
import type { AppContextX } from '../context.ts';
import { aboutFits, aboutFromDrop, kindOf, requestsFor } from './logic.ts';
import { sentHere } from './sent.ts';
import s from './ask.module.css';

export interface AskProps {
  ctx: AppContextX;
  target: AiTarget;
  placeholder?: string;
  /** 例のことば（押すと送る）。compact では出さない */
  examples?: string[];
  /** 1 行だけの小さな形（ポップオーバーの中） */
  compact?: boolean;
  /** 例のことばの上のひとこと（compact でないとき） */
  lead?: string;
  /** 例のことばを 1 段だけ出す（入りきらないものは出さない） */
  exampleRow?: boolean;
  /** 送ったあと（たのみごとの id） */
  onSent?: (reqId: string) => void;
  class?: string;
}

/** 自分のたのみごとが動いているあいだは、もう 1 つ送らない（ただし長く止まっていたら送れる） */
const BUSY_MAX_MS = 120_000;

export const OFF_HELPER = 'いまは たのめない。進行役の画面が開いていると使える';
export const OFF_NOT_JOINED = '部屋に入ると、たのめる';

export function Ask({ ctx, target, placeholder, examples, compact, lead, exampleRow, onSent, class: cls }: AskProps) {
  const { store } = ctx;
  const [text, setText] = useState('');
  const sending = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  const [pointerOver, setPointerOver] = useState(false);

  const me = store.me.value;
  const alive = store.helperAlive.value;
  const requests = store.requests.value;
  const about = ctx.askAbout.value;
  const fits = aboutFits(about, target, requests);

  // 自分のいちばん新しいたのみごと（この種類）
  const mine = useComputed(() => requestsFor(store.requests.value, target).find((r) => r.by === store.uid) ?? null).value;
  const busy = !!mine && (mine.status === 'queued' || mine.status === 'working') && Math.abs(store.now() - mine.at) < BUSY_MAX_MS && alive;

  let status: AskStatus = { kind: 'idle' };
  if (!me) status = { kind: 'off', message: OFF_NOT_JOINED };
  else if (!alive) status = { kind: 'off', message: OFF_HELPER };
  else if (busy) {
    const n = mine?.note ?? '';
    const m = /(\d+)\s*\/\s*(\d+)/.exec(n);
    status = m && kindOf(target) === 'picture' ? { kind: 'drawing', step: Math.max(1, Number(m[1]) || 1), total: Math.max(1, Number(m[2]) || 1) } : mine?.status === 'queued' ? { kind: 'waiting' } : { kind: 'reading' };
  }

  const send = (raw: string) => {
    if (status.kind !== 'idle') return;
    const t = Array.from(raw.trim()).slice(0, REQUEST_TEXT_MAX).join('');
    // 二度押し: 0.8 秒のあいだは 1 回だけ
    const now = Date.now();
    if (now - sending.current < 800) return;
    sending.current = now;
    let id: string;
    if (about && !fits) {
      // ほかの欄で付けた札は、ここでは添えない（札はそのまま残す）
      id = store.request(t, target);
    } else {
      id = ctx.ask(t, target);
    }
    sentHere.add(id);
    setText('');
    onSent?.(id);
  };

  // レーンなどから、ポインターで引っぱってきた絵
  useEffect(() => {
    let last: { assetId: string; clientX: number; clientY: number } | null = null;
    const inside = (x: number, y: number) => {
      const r = box.current?.getBoundingClientRect();
      return !!r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    };
    const off = ctx.dragAsset.subscribe((d) => {
      if (d) {
        last = d;
        setPointerOver(inside(d.clientX, d.clientY) && kindOf(target) === 'picture');
        return;
      }
      if (last && inside(last.clientX, last.clientY) && kindOf(target) === 'picture') {
        const a = aboutFromDrop('asset', last.assetId, store.options.peek());
        if (a) ctx.askAbout.value = a;
      }
      last = null;
      setPointerOver(false);
    });
    return off;
  }, [ctx, target]);

  const attached = about && fits ? { label: about.label, thumb: about.assetId ? store.assetSrc(about.assetId).value : null, onClear: () => (ctx.askAbout.value = null) } : null;
  const showExamples = !compact && examples && examples.length > 0 && status.kind === 'idle';

  // たのめないときは、理由の 1 行だけ（場所を取らない）
  if (status.kind === 'off') {
    return (
      <div ref={box} class={cx(s.ask, s.off, compact && s.askCompact, cls)} data-testid={compact ? 'ask-compact' : 'ask'} data-target={target} data-off="true">
        <p class={s.offLine} role="status" data-testid="ask-off">
          <span class={s.offIcon} aria-hidden="true">
            <Icon name="ask" size={18} />
          </span>
          <span>
            <span class={s.offHead}>ことばでたのむ</span>
            <span class={s.offText}>{status.message}</span>
          </span>
        </p>
      </div>
    );
  }

  return (
    <div ref={box} class={cx(s.ask, compact && s.askCompact, cls)} data-testid={compact ? 'ask-compact' : 'ask'} data-target={target}>
      {!compact && lead && status.kind === 'idle' && <p class={s.lead}>{lead}</p>}
      <AskBox
        value={text}
        onInput={setText}
        onSubmit={send}
        status={status}
        placeholder={placeholder}
        attached={attached}
        compact={compact}
        dropActive={pointerOver}
        onDropItem={(type, value) => {
          const kind = type === DRAG_ASSET ? 'asset' : type === DRAG_OPTION ? 'option' : null;
          if (!kind) return;
          const a = aboutFromDrop(kind, value, store.options.peek());
          if (!a) return;
          if (!aboutFits(a, target, store.requests.peek())) {
            ctx.toast({ text: kindOf(target) === 'theme' ? 'ここには、ふんいきの案を引きもどせる' : 'ここには、絵を引きもどせる', tone: 'info', ttl: 3500 });
            return;
          }
          ctx.askAbout.value = a;
        }}
      />
      {showExamples && (
        <div class={cx(s.examples, exampleRow && s.examplesRow)} data-testid="ask-examples">
          {examples!.map((t) => (
            <Chip size="sm" label={t} onClick={() => send(t)} />
          ))}
        </div>
      )}
    </div>
  );
}
