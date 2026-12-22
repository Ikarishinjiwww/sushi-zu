import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { REQUEST_TEXT_MAX } from '../../contracts/ai.ts';
import { Icon } from '../art/icons.tsx';
import { Button, IconButton } from '../primitives/Button.tsx';
import { Chip } from '../primitives/choices.tsx';
import { ProgressDots, Spinner } from '../primitives/feedback.tsx';
import { cx } from '../util.ts';
import { DRAG_ASSET, DRAG_OPTION } from './lane.tsx';
import { MiniSheet } from './cards.tsx';
import s from './ask.module.css';

// ───────── AskBox ─────────

export type AskStatus =
  | { kind: 'idle' }
  /** 受け付けて、順番を待っている */
  | { kind: 'waiting' }
  /** リクエストを確認している */
  | { kind: 'reading' }
  /** 描いている（step 枚目 / total 枚） */
  | { kind: 'drawing'; step: number; total: number }
  | { kind: 'done'; count: number }
  /** うまくいかなかった（message はやさしい 1 文） */
  | { kind: 'error'; message?: string }
  /** いまは受け付けていない（ホストの画面が閉じている など） */
  | { kind: 'off'; message?: string };

export interface AskAttachment {
  label: string;
  thumb?: string | null;
  onClear: () => void;
}

export interface AskBoxProps {
  value: string;
  onInput: (v: string) => void;
  /** 送る。空のときは「おまかせ」として送る */
  onSubmit: (text: string) => void;
  status?: AskStatus;
  onRetry?: () => void;
  /** 例の言葉（押すと欄に入る。sendExamples なら、押すとそのまま送る） */
  examples?: string[];
  sendExamples?: boolean;
  placeholder?: string;
  /** ドラッグで戻した絵・案 */
  attached?: AskAttachment | null;
  /** ドロップを受けたとき（type は DRAG_ASSET か DRAG_OPTION、value はその id） */
  onDropItem?: (type: string, value: string) => void;
  /** 外から「いまドラッグしている」と知らせる（ポインターでドラッグするとき） */
  dropActive?: boolean;
  /** 1 行だけの小さな形（ポップオーバーの中） */
  compact?: boolean;
  /** 送るボタンに文字を出す */
  sendLabel?: string;
  class?: string;
}

const DROP_TYPES = [DRAG_ASSET, DRAG_OPTION];

/** 言葉でリクエストの欄（1 行）。何も入力せずに送ると「おまかせ」 */
export function AskBox({
  value,
  onInput,
  onSubmit,
  status = { kind: 'idle' },
  onRetry,
  examples,
  sendExamples,
  placeholder = '言葉でリクエスト（例：落ち着いた感じ）',
  attached,
  onDropItem,
  dropActive,
  compact,
  sendLabel,
  class: cls,
}: AskBoxProps) {
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  const composing = useRef(false);
  const busy = status.kind === 'waiting' || status.kind === 'reading' || status.kind === 'drawing';
  const off = status.kind === 'off';
  const tooLong = Array.from(value).length > REQUEST_TEXT_MAX;
  const canSend = !busy && !off && !tooLong;
  const send = () => canSend && onSubmit(value.trim());
  const accepts = (e: DragEvent) => !!onDropItem && !!e.dataTransfer && DROP_TYPES.some((t) => e.dataTransfer!.types.includes(t));

  return (
    <div
      class={cx(s.ask, compact && s.compact, cls)}
      data-testid="ask-box"
      onDragEnter={(e) => {
        if (!accepts(e as unknown as DragEvent)) return;
        e.preventDefault();
        depth.current += 1;
        setOver(true);
      }}
      onDragOver={(e) => {
        if (!accepts(e as unknown as DragEvent)) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setOver(false);
      }}
      onDrop={(e) => {
        depth.current = 0;
        setOver(false);
        const dt = e.dataTransfer;
        if (!dt || !onDropItem) return;
        for (const t of DROP_TYPES) {
          const v = dt.getData(t);
          if (v) {
            e.preventDefault();
            onDropItem(t, v);
            return;
          }
        }
      }}
    >
      <div class={s.field}>
        {attached && (
          <span class={s.attached}>
            {attached.thumb && <img class={s.attachedThumb} src={attached.thumb} alt="" />}
            <span class={s.attachedText}>{attached.label}</span>
            <button type="button" class={s.attachedX} aria-label="外す" onClick={attached.onClear}>
              <Icon name="close" size={14} stroke={2.4} />
            </button>
          </span>
        )}
        <input
          class={s.input}
          value={value}
          placeholder={off ? 'いまはリクエストできません' : attached ? 'どう変えたいですか？' : placeholder}
          disabled={off}
          aria-label="言葉でリクエスト"
          enterKeyHint="send"
          autoComplete="off"
          onCompositionStart={() => (composing.current = true)}
          onCompositionEnd={() => (composing.current = false)}
          onInput={(e) => onInput((e.currentTarget as HTMLInputElement).value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !composing.current && !e.isComposing) {
              e.preventDefault();
              send();
            }
          }}
        />
        <button
          type="button"
          class={cx(s.send, (sendLabel || !value.trim()) && !attached && s.sendLabel)}
          disabled={!canSend}
          aria-label={value.trim() || attached ? '送信' : 'おまかせでリクエスト'}
          title={value.trim() || attached ? '送信' : '何も入力せずに送ると、今のポスターをよくする案が表示されます'}
          onClick={send}
        >
          {busy ? <Spinner size={18} /> : value.trim() || attached ? <Icon name="send" size={20} stroke={2.4} /> : sendLabel ?? 'おまかせ'}
        </button>
      </div>

      {!compact && examples && examples.length > 0 && status.kind === 'idle' && (
        <div class={s.examples}>
          {examples.map((t) => (
            <Chip size="sm" label={t} onClick={() => (sendExamples ? onSubmit(t) : onInput(t))} />
          ))}
        </div>
      )}

      {tooLong && (
        <div class={cx(s.status, s.statusError)}>
          <Icon name="alert" size={18} />
          <span class={s.statusText}>{REQUEST_TEXT_MAX}文字以内にすると送信できます</span>
        </div>
      )}
      {status.kind === 'waiting' && (
        <div class={s.status} role="status">
          <Spinner size={18} />
          <span class={s.statusText}>受け付けました。準備しています…</span>
        </div>
      )}
      {status.kind === 'reading' && (
        <div class={s.status} role="status">
          <Spinner size={18} />
          <span class={s.statusText}>リクエストを確認しています…</span>
        </div>
      )}
      {status.kind === 'drawing' && (
        <div class={s.status} role="status">
          <ProgressDots total={status.total} done={Math.max(0, status.step - 1)} label="イラストを描いています" />
          <span class={s.statusText}>
            描いています（{status.step}/{status.total}）
          </span>
        </div>
      )}
      {status.kind === 'done' && (
        <div class={cx(s.status, s.statusDone)} role="status">
          <Icon name="check" size={18} stroke={2.6} />
          <span class={s.statusText}>{status.count}つの案が表示されました。下から選べます</span>
        </div>
      )}
      {status.kind === 'error' && (
        <div class={cx(s.status, s.statusError)} role="status">
          <Icon name="alert" size={18} />
          <span class={s.statusText}>{status.message ?? 'うまく受け取れませんでした。もう一度リクエストできます'}</span>
          {onRetry && (
            <Button size="sm" variant="plain" icon="retry" onClick={onRetry}>
              もう一度
            </Button>
          )}
        </div>
      )}
      {off && (
        <div class={cx(s.status, s.statusOff)} role="status">
          <Icon name="clock" size={18} />
          <span class={s.statusText}>{status.message ?? 'いまはリクエストできません。ほかの機能はそのまま使えます'}</span>
        </div>
      )}

      {(over || dropActive) && (
        <div class={s.drop} aria-hidden="true">
          <span class={s.dropText}>
            <Icon name="ask" size={20} />
            ここにドロップすると、続きをリクエストできます
          </span>
        </div>
      )}
    </div>
  );
}

// ───────── OptionCards ─────────

export type OptionView =
  | { kind: 'theme'; label: string; reason?: string; preview?: ComponentChildren }
  | { kind: 'image'; label: string; reason?: string; thumb: string | null }
  | { kind: 'choice'; label: string; reason?: string };

export interface OptionCardsProps {
  /** 上のひとこと（「3つ描きました」） */
  say: string;
  options: OptionView[];
  /** 選んだもの */
  picked?: number | null;
  onPick: (index: number) => void;
  /** ドラッグで戻すための id（"reqId:番号" の reqId） */
  reqId?: string;
  onAgain?: () => void;
  onClose?: () => void;
  class?: string;
}

/** リクエストして出てきた 3 つの案。どれも、言葉でリクエストの欄へドラッグで戻せる */
export function OptionCards({ say, options, picked, onPick, reqId, onAgain, onClose, class: cls }: OptionCardsProps) {
  const allImages = options.length > 0 && options.every((o) => o.kind === 'image');
  return (
    <div class={cx(s.options, cls)} data-testid="option-cards">
      <div class={s.optHead}>
        <p class={s.say}>{say}</p>
        {onClose && <IconButton icon="close" label="閉じる" onClick={onClose} />}
      </div>
      <div class={cx(s.optList, allImages && s.optGrid3)}>
        {options.map((o, i) => (
          <button
            type="button"
            class={cx(s.opt, o.kind === 'theme' && s.optRow, o.kind === 'choice' && s.choice)}
            aria-pressed={picked === i ? 'true' : 'false'}
            draggable={!!reqId}
            onDragStart={(e) => {
              if (!reqId || !e.dataTransfer) return;
              e.dataTransfer.setData(DRAG_OPTION, `${reqId}:${i}`);
              e.dataTransfer.setData('text/plain', o.label);
              e.dataTransfer.effectAllowed = 'copy';
            }}
            onClick={() => onPick(i)}
          >
            {o.kind === 'theme' && (
              <span class={s.optMedia}>
                <MiniSheet>{o.preview}</MiniSheet>
              </span>
            )}
            {o.kind === 'image' && (
              <span class={s.optMedia}>
                <span class={s.optImg}>{o.thumb ? <img src={o.thumb} alt="" draggable={false} /> : null}</span>
              </span>
            )}
            <span class={s.optText}>
              <span class={s.optLabel}>{o.label}</span>
              {o.reason && <span class={s.optReason}>{o.reason}</span>}
            </span>
            {reqId && (
              <span class={s.grip} aria-hidden="true">
                <Icon name="grip" size={16} />
              </span>
            )}
          </button>
        ))}
      </div>
      {onAgain && (
        <div class={s.optFoot}>
          <span class={s.optFootNote}>リクエストの欄にドラッグすると、続きをリクエストできます</span>
          <Button size="sm" variant="quiet" icon="retry" onClick={onAgain}>
            ほかの案
          </Button>
        </div>
      )}
    </div>
  );
}

// ───────── PartChoices（部分ごとに調整 の中身） ─────────

export interface PartChoiceGroup {
  label: string;
  /** tiles（絵で選ぶ）か swatches（色を選ぶ）を入れる。1 グループ 1 段 */
  children: ComponentChildren;
  /** 色の列なら true（余白を変える） */
  swatches?: boolean;
}

export interface PartChoicesProps {
  /** 部分の名前（「見出し」） */
  title: string;
  /** 2 段まで。3 つ目からは出さない */
  groups: PartChoiceGroup[];
  /** いちばん下の、言葉でリクエストの 1 行 */
  ask?: ComponentChildren;
  onClose?: () => void;
  class?: string;
}

export function PartChoices({ title, groups, ask, onClose, class: cls }: PartChoicesProps) {
  return (
    <div class={cx(s.part, cls)} data-testid="part-choices">
      <div class={s.partHead}>
        <h3 class={s.partTitle}>{title}</h3>
        <span class={s.partNote}>この部分だけ変わります</span>
        {onClose && <IconButton icon="close" label="閉じる" onClick={onClose} />}
      </div>
      {groups.slice(0, 2).map((g) => (
        <div class={s.group} role="group" aria-label={g.label}>
          <span class={s.groupLabel}>{g.label}</span>
          <div class={cx(s.tiles, g.swatches && s.swatches)}>{g.children}</div>
        </div>
      ))}
      {ask && <div class={s.partAsk}>{ask}</div>}
    </div>
  );
}
