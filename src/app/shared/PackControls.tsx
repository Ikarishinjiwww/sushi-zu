/**
 * 「いま、どの文字が見えているか」と、本当の文字のファイルを読む・忘れる。
 * あつまる のパネルと、進行役の道具の両方で使う。ファイルはこの端末の中だけに入る。
 */
import { useRef, useState } from 'preact/hooks';
import type { PackSource } from '../../contracts/store.ts';
import { Button, Icon } from '../../ui/index.ts';
import type { AppContextX } from '../context.ts';
import s from '../app.module.css';

export function packLine(source: PackSource, kind: 'dummy' | 'real'): { main: string; sub: string; real: boolean } {
  if (source === 'shared') return { main: '本当の文字が見えている', sub: '進行役から届いたもの。この部屋のあいだだけ使う', real: true };
  if (source === 'file') {
    return kind === 'real'
      ? { main: '本当の文字が見えている', sub: 'このパソコンに読みこんだもの。ほかの人には送られない', real: true }
      : { main: 'ファイルの文字が見えている', sub: 'このパソコンに読みこんだもの（ためし用のファイル）', real: false };
  }
  return { main: 'いまは ためし用の文字', sub: '本当の文字のファイルを読みこむと、ポスターの文字が入れかわる', real: false };
}

export async function loadPackFile(ctx: AppContextX, file: File | Blob | null | undefined): Promise<boolean> {
  if (!file) return false;
  const r = await ctx.packs.loadFile(file);
  if (r.ok) {
    ctx.toast({ text: '本当の文字を読みこんだ。このパソコンの中だけで使う', tone: 'good' });
    return true;
  }
  ctx.toast({ text: r.reason, tone: 'warn', ttl: 8000 });
  return false;
}

/** ファイルを選ぶ小さな入口（見えない input を押す） */
export function useFilePicker(accept: string, onFile: (f: File) => void) {
  const input = useRef<HTMLInputElement>(null);
  const el = (
    <input
      ref={input}
      type="file"
      accept={accept}
      class="ui-visually-hidden"
      tabIndex={-1}
      aria-hidden="true"
      onChange={(e) => {
        const t = e.currentTarget as HTMLInputElement;
        const f = t.files?.[0];
        t.value = '';
        if (f) onFile(f);
      }}
    />
  );
  return { el, open: () => input.current?.click() };
}

export function PackControls({ ctx, showDrop = true, compact = false, hideLine = false }: { ctx: AppContextX; showDrop?: boolean; compact?: boolean; /** 上にもう出ているので、見えている文字の行を省く */ hideLine?: boolean }) {
  const source = ctx.packs.source.value;
  const pack = ctx.packs.pack.value;
  const shared = ctx.shared.value;
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const line = packLine(source, pack.kind);
  const picker = useFilePicker('.json,application/json', async (f) => {
    setBusy(true);
    setReason('');
    const r = await ctx.packs.loadFile(f);
    setBusy(false);
    if (r.ok) ctx.toast({ text: '本当の文字を読みこんだ。このパソコンの中だけで使う', tone: 'good' });
    else {
      setReason(r.reason);
      ctx.toast({ text: r.reason, tone: 'warn', ttl: 8000 });
    }
  });

  if (compact) {
    return (
      <div class={s.packCompact} data-testid="pack-peek" data-source={source} data-real={line.real ? 'true' : 'false'}>
        <span class={s.packDot} aria-hidden="true">
          <Icon name={line.real ? 'check' : 'sheet'} size={14} />
        </span>
        <span class={s.packCompactText}>{line.main}</span>
        {source === 'dummy' && (
          <Button size="sm" variant="quiet" busy={busy} onClick={picker.open} data-testid="pack-peek-pick">
            読みこむ
          </Button>
        )}
        {picker.el}
      </div>
    );
  }

  return (
    <div class={s.packBox} data-testid="pack-controls" data-source={source}>
      <div class={s.packLine} data-real={line.real ? 'true' : 'false'} hidden={hideLine}>
        <span class={s.packDot} aria-hidden="true">
          <Icon name={line.real ? 'check' : 'sheet'} size={16} />
        </span>
        <span class={s.packText}>
          <span class={s.packMain} data-testid="pack-main">
            {line.main}
          </span>
          <span class={s.packSub}>{line.sub}</span>
        </span>
      </div>
      {shared.state === 'cannot' && source !== 'shared' && (
        <p class={s.packWarn} role="status">
          進行役が本当の文字を配っているけれど、このリンクでは開けない。進行役からリンクをもらい直して
        </p>
      )}
      {source !== 'shared' && (
        <div class={s.packActions}>
          <Button size="sm" variant={line.real ? 'plain' : 'primary'} icon="sheet" busy={busy} onClick={picker.open} data-testid="pack-pick">
            {source === 'file' ? 'べつのファイルを読む' : '本当の文字を読みこむ'}
          </Button>
          {source === 'file' && (
            <Button
              size="sm"
              variant="quiet"
              icon="undo"
              onClick={() => {
                setReason('');
                void ctx.packs.forget().then(() => ctx.toast({ text: 'ためし用の文字にもどした', tone: 'info', ttl: 3500 }));
              }}
              data-testid="pack-forget"
            >
              ためし用にもどす
            </Button>
          )}
        </div>
      )}
      {reason && (
        <p class={s.packError} role="alert" data-testid="pack-error">
          {reason}
        </p>
      )}
      {showDrop && source === 'dummy' && <p class={s.packHint}>ファイルを、この画面のどこかに落としても読みこめる</p>}
      {picker.el}
    </div>
  );
}
