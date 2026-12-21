/**
 * まんなかの台。編集の舞台（なければ代わり）と、その上の道具（ためし中の帯・見え方・お知らせ）。
 *
 * 継ぎ目: src/editor/index.ts の PosterEditor を、読めたら使う（seams.ts の loadEditor）。
 * 読めるまで・読めなければ PosterFallback（同じ props と ref）。
 */
import { useComputed, useSignal } from '@preact/signals';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { POSTER_SIZE } from '../../contracts/design.ts';
import type { ViewDistance } from '../../contracts/poster.ts';
import { Icon, Stage, StageControls, ToastStack, TryBar, type Distance, type ToastItem } from '../../ui/index.ts';
import type { AppContextX, ToastX } from '../context.ts';
import { ErrorBoundary } from '../ErrorBoundary.tsx';
import { loadEditor, type EditorComponent } from '../seams.ts';
import { useConnection } from '../room/hooks.ts';
import { PosterFallback } from './Fallback.tsx';
import { makeHandleRefs } from './handle.ts';
import s from '../app.module.css';

const TO_KIT: Record<ViewDistance, Distance | null> = { fit: null, '3m': '3', '1.5m': '1.5', actual: 'real' };
const FROM_KIT: Record<Distance, ViewDistance> = { '3': '3m', '1.5': '1.5m', real: 'actual' };

/** 舞台に出ている紙の倍率を、画面から測る（操作口に倍率を聞く口がないため） */
function useMeasuredZoom(host: { current: HTMLElement | null }, orientation: 'landscape' | 'portrait'): number {
  const [zoom, setZoom] = useState(0);
  useEffect(() => {
    let raf = 0;
    const read = () => {
      const el = host.current?.querySelector<HTMLElement>('.poster');
      if (!el) return;
      const w = el.getBoundingClientRect().width;
      const z = w / (POSTER_SIZE[orientation]?.w ?? 4494);
      if (Number.isFinite(z) && z > 0) setZoom((p) => (Math.abs(p - z) < 0.002 ? p : z));
    };
    const iv = setInterval(read, 400);
    const kick = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(read);
    };
    const el = host.current;
    el?.addEventListener('wheel', kick, { passive: true });
    el?.addEventListener('pointerup', kick);
    kick();
    return () => {
      clearInterval(iv);
      cancelAnimationFrame(raf);
      el?.removeEventListener('wheel', kick);
      el?.removeEventListener('pointerup', kick);
    };
  }, [orientation]);
  return zoom;
}

/** 画面の知らせ → 部品の知らせ */
export function toKitToast(t: ToastX, opts: { noAction?: boolean } = {}): ToastItem {
  return {
    id: t.id,
    text: t.text,
    who: t.who,
    tone: t.tone === 'good' ? 'ok' : t.tone === 'warn' ? 'warn' : 'plain',
    duration: t.ttl ?? 5000,
    action: t.action && !opts.noAction ? { label: t.action.label, onClick: t.action.run, icon: /もどす/.test(t.action.label) ? 'undo' : undefined } : undefined,
  };
}

/** 文字を書く欄・目もり・ダイアログの中では、← → を横どりしない */
export function keyIsForField(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  if (!t || typeof t.closest !== 'function') return false;
  if (t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [role=slider], [role=spinbutton], [role=radiogroup], [role=tablist], [role=listbox], [role=menu]')) return true;
  return false;
}

/** ためし中の帯の〔‹〕〔›〕を、キーボードの ← → でも */
function useTryKeys(ctx: AppContextX) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing) return;
      const step = ctx.trying.peek()?.step;
      if (!step) return;
      if (keyIsForField(e)) return;
      if (document.querySelector('[role=dialog], [role=alertdialog]')) return;
      // 舞台で絵を選んでいるときは、← → は絵を動かす
      const t = e.target as HTMLElement | null;
      if (ctx.selectedSticker.peek() && t?.closest?.('[data-editor-stage]')) return;
      const fn = e.key === 'ArrowLeft' ? step.prev : step.next;
      if (!fn) return;
      e.preventDefault();
      try {
        fn();
      } catch (err) {
        console.warn('[app] ほかのものをためせなかった', err);
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [ctx]);
}

export function useEditorComponent(): EditorComponent | null {
  const [Editor, setEditor] = useState<EditorComponent | null>(null);
  useEffect(() => {
    let alive = true;
    void loadEditor().then((E) => alive && E && setEditor(() => E));
    return () => {
      alive = false;
    };
  }, []);
  return Editor;
}

export function StageArea({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  const Editor = useEditorComponent();
  const host = useRef<HTMLDivElement>(null);
  const orientation = useComputed(() => ctx.preview.value?.orientation ?? store.design.value.orientation).value;
  const zoom = useMeasuredZoom(host, orientation);
  const trying = ctx.trying.value;
  const canEdit = store.canEdit.value;
  const editorFailed = useSignal(0);

  // 舞台ごとに別の受け口を渡す。操作口を消せるのは、それを入れた舞台だけ
  // （代わりの舞台が外れるときの null が、あとから入った本物の操作口を消さないように）
  const handleRefs = useMemo(() => makeHandleRefs(ctx.editor), [ctx]);

  const common = {
    store,
    pack: ctx.packs.pack,
    tool: ctx.tool.value,
    distance: ctx.distance.value,
    preview: ctx.preview,
    dragAsset: ctx.dragAsset,
    onMetrics: (m: Parameters<AppContextX['setMetrics']>[0]) => ctx.setMetrics(m),
    selected: ctx.selectedSticker.value,
    onSelect: (id: string | null) => (ctx.selectedSticker.value = id),
    onPickPart: (p: Parameters<NonNullable<import('../../contracts/poster.ts').PosterEditorProps['onPickPart']>>[0]) => (ctx.pickedPart.value = p),
    pickedPart: ctx.pickedPart.value?.part ?? null,
  };

  const toasts: ToastItem[] = ctx.toastsX.value.map((t) => toKitToast(t));
  useTryKeys(ctx);

  const conn = useConnection(ctx);

  // 下のふちの列: 右に見え方の道具、左にためし中の帯（重ならない。せまければ帯が上の段へ）
  const dock = [
    <StageControls
      key="controls"
      zoom={zoom || 0.1}
      onZoomIn={() => ctx.editor.peek()?.zoomBy(1.25)}
      onZoomOut={() => ctx.editor.peek()?.zoomBy(0.8)}
      onFit={() => {
        ctx.distance.value = 'fit';
        ctx.editor.peek()?.fit();
      }}
      distance={TO_KIT[ctx.distance.value]}
      onDistance={(dd) => {
        ctx.distance.value = dd ? FROM_KIT[dd] : 'fit';
        if (!dd) ctx.editor.peek()?.fit();
      }}
    />,
    trying ? (
      <TryBar
        key="try"
        what={trying.label}
        onApply={() => ctx.applyTrying()}
        onCancel={() => ctx.stopTrying()}
        applyDisabled={!canEdit}
        step={trying.step}
      />
    ) : null,
  ];

  // 上のふち: ひとことの札（お知らせは左下の notices）
  const note =
    trying && !canEdit ? (
      <p key="locked" class={s.stageNoteInline} role="status">
        <Icon name="lock" size={16} />
        {store.meta.value?.locked ? '鍵がかかっているので、見るだけ' : 'まだ部屋に入っていないので、見るだけ'}
      </p>
    ) : conn === 'offline' ? (
      <p key="off" class={s.stageNoteInline} role="status" data-testid="offline-note">
        <Icon name="retry" size={16} />
        いまつながっていない。変えたものは手元に残り、つながると送られる
      </p>
    ) : null;
  const top = note ? [note] : undefined;
  // お知らせ: 左下の 2 つの席。ためし中の帯の上に出るときは 1 つだけ（紙の上にかかるのは 1 行まで）
  const notices = toasts.length > 0 ? <ToastStack toasts={toasts} onDismiss={(id) => ctx.dismissToast(id)} placement="dock" max={trying ? 1 : 2} /> : undefined;

  return (
    <Stage top={top} dock={dock} notices={notices} data-testid="stage">
      <div ref={host} class={s.stageHost} data-editor={Editor && !editorFailed.value ? 'editor' : 'fallback'}>
        {Editor && editorFailed.value < 3 ? (
          <ErrorBoundary
            where="editor"
            onReset={() => (editorFailed.value += 1)}
            renderError={(reset) => (
              <>
                <PosterFallback {...common} ref={handleRefs.rescue} />
                <p class={s.stageNoteTop} role="alert" data-testid="oops">
                  <Icon name="alert" size={16} />
                  動かす道具がうまく出なかった。見ることはできる
                  <button type="button" class={s.inlineBtn} onClick={reset}>
                    もう一度
                  </button>
                </p>
              </>
            )}
          >
            <Editor {...common} ref={handleRefs.editor} />
          </ErrorBoundary>
        ) : (
          <PosterFallback {...common} ref={handleRefs.fallback} />
        )}
      </div>
    </Stage>
  );
}
