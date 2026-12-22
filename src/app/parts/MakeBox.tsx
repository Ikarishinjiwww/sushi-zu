/**
 * 「ここにない〜」の欄: 並んでいる見本の最後に置き、ほしいものを言葉で入力して、その場で作る。
 * 見た目はスタンプのタブの「ここにないスタンプ」と同じ。送ると、カウンターから送ったときと同じように、案の一覧（ボード）が開く。
 */
import { useState } from 'preact/hooks';
import { REQUEST_TEXT_MAX } from '../../contracts/ai.ts';
import { Button } from '../../ui/index.ts';
import { askOffReason } from '../ask/offReason.ts';
import { sentHere } from '../ask/sent.ts';
import type { AppContextX } from '../context.ts';
import s from './makebox.module.css';

export interface MakeBoxProps {
  ctx: AppContextX;
  /** 「ここにない配置」 */
  title: string;
  /** 「ほしい配置を入力すると、その場で作れます」 */
  lead: string;
  /** 「例：…」 */
  placeholder: string;
  /** 読み上げ用の、欄の名前 */
  label: string;
  /** data-testid の頭（<testid>・<testid>-input・<testid>-send・<testid>-line） */
  testid: string;
}

export function MakeBox({ ctx, title, lead, placeholder, label, testid }: MakeBoxProps) {
  const [text, setText] = useState('');
  const off = askOffReason(ctx);
  const canEdit = ctx.store.canEdit.value;
  const ready = !off && canEdit && text.trim().length > 0;
  const send = () => {
    if (!ready) return;
    const id = ctx.store.request(Array.from(text.trim()).slice(0, REQUEST_TEXT_MAX).join(''), 'auto');
    if (!id) return;
    sentHere.add(id);
    setText('');
    ctx.stopTrying();
    ctx.board.value = { reqId: id };
  };
  return (
    <div class={s.make} data-off={off ? 'true' : undefined} data-testid={testid}>
      <p class={s.head}>
        <b>{title}</b>
        <span>{lead}</span>
      </p>
      <div class={s.row}>
        <input
          type="text"
          class={s.input}
          value={text}
          maxLength={REQUEST_TEXT_MAX}
          placeholder={placeholder}
          aria-label={label}
          disabled={!!off || !canEdit}
          enterKeyHint="send"
          onInput={(e) => setText((e.currentTarget as HTMLInputElement).value)}
          onKeyDown={(e) => {
            // 変換を決める Enter では送らない
            if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) send();
          }}
          data-testid={`${testid}-input`}
        />
        <Button size="sm" variant="primary" disabled={!ready} onClick={send} data-testid={`${testid}-send`}>
          作る
        </Button>
      </div>
      {off && (
        <p class={s.line} role="status" data-testid={`${testid}-line`}>
          {off.text}
          {off.hostAction && (
            <button type="button" class={s.key} onClick={() => (ctx.hostDrawer.value = true)}>
              APIキーを入力
            </button>
          )}
        </p>
      )}
    </div>
  );
}
