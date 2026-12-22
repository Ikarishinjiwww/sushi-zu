/**
 * 「いま、どの文字が見えているか」と、本当の文字のファイルを読む・忘れる。
 * あつまる のパネルと、進行役の道具の両方で使う。ファイルはこの端末の中だけに入る。
 */
import { sealPack } from '../../store/index.ts';
import { useRef, useState } from 'preact/hooks';
import type { PackSource } from '../../contracts/store.ts';
import { Button, Icon } from '../../ui/index.ts';
import type { AppContextX } from '../context.ts';
import s from '../app.module.css';

export function packLine(source: PackSource, kind: 'dummy' | 'real'): { main: string; sub: string; real: boolean } {
  if (source === 'shared') return { main: '本番の文章を表示中', sub: 'ホストから共有された文章です。このルームの中だけで使われます', real: true };
  if (source === 'file') {
    return kind === 'real'
      ? { main: '本番の文章を表示中', sub: 'このパソコンに読み込んだ文章です。ほかの人には送信されません', real: true }
      : { main: 'ファイルの文章を表示中', sub: 'このパソコンに読み込んだ文章です（サンプルのファイル）', real: false };
  }
  return { main: 'サンプルの文章を表示中', sub: '本番の文章ファイルを読み込むと、ポスターの文章が入れ替わります', real: false };
}

/**
 * 読みこめたあと。読み込みは、このパソコンだけ（メンバーの画面には配らない）。
 * メンバーにも表示するかは、ホストが自分で決める別の操作（sharePackToMembers・ホストメニューの共有のスイッチ）。
 */
export async function afterPackLoaded(ctx: AppContextX): Promise<void> {
  ctx.toast({ text: '本番の文章を読み込みました（このパソコンだけに表示）', tone: 'good' });
}

/** 確認の 1 文（「メンバーにも表示」を押したとき） */
export const SHARE_PACK_CONFIRM = '本番の文章を、暗号化してメンバーの画面にも表示します';

/**
 * 読み込んだ本番の文章を、メンバーの画面にも表示する（暗号化してルームに置く。鍵は招待リンクの中だけ）。
 * ホストメニューの共有のスイッチと同じ操作。できたら true。
 */
export async function sharePackToMembers(ctx: AppContextX): Promise<boolean> {
  const { store, link, packs } = ctx; // 配るのは、もとの文章（直しは別に同期する）
  if (!store.isHost.peek() || !link.key || packs.source.peek() !== 'file') return false;
  try {
    await ctx.followOnShare();
    store.setSealed(await sealPack(ctx.basePack.peek(), link.key));
    ctx.toast({ text: '本番の文章を、メンバーの画面にも表示しました', tone: 'good' });
    return true;
  } catch {
    ctx.toast({ text: '表示できませんでした。もう一度お試しください', tone: 'warn' });
    return false;
  }
}

export async function loadPackFile(ctx: AppContextX, file: File | Blob | null | undefined): Promise<boolean> {
  if (!file) return false;
  const r = await ctx.packs.loadFile(file);
  if (r.ok) {
    await afterPackLoaded(ctx);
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
    if (r.ok) await afterPackLoaded(ctx);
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
            読み込む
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
          ホストが本番の文章を共有していますが、このリンクでは開けません。ホストに、もう一度リンクを送ってもらってください
        </p>
      )}
      {source !== 'shared' && (
        <div class={s.packActions}>
          <Button size="sm" variant={line.real ? 'plain' : 'primary'} icon="sheet" busy={busy} onClick={picker.open} data-testid="pack-pick">
            {source === 'file' ? '別のファイルを読み込む' : '本番の文章を読み込む'}
          </Button>
          {source === 'file' && (
            <Button
              size="sm"
              variant="quiet"
              icon="undo"
              onClick={() => {
                setReason('');
                void ctx.packs.forget().then(() => ctx.toast({ text: 'サンプルの文章に戻しました', tone: 'info', ttl: 3500 }));
              }}
              data-testid="pack-forget"
            >
              サンプルに戻す
            </Button>
          )}
        </div>
      )}
      {reason && (
        <p class={s.packError} role="alert" data-testid="pack-error">
          {reason}
        </p>
      )}
      {showDrop && source === 'dummy' && <p class={s.packHint}>この画面にファイルをドロップしても読み込めます</p>}
      {picker.el}
    </div>
  );
}
