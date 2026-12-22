/**
 * PDF にする（A0 を 1 枚）。
 *
 *   <PdfButton ctx={ctx} problems={['3.2cm はみ出している']} />
 *
 * 押す → 確かめ（印刷の画面でまちがえやすい 3 つ・気になるところ・ためし用の文字なら続けるか）→
 * 使っている絵の印刷用の大きさを集める → 見えないところに印刷用のポスターを組み、落ちつくのを待つ →
 * printPoster（ブラウザの印刷の画面）→ 閉じたら片づける。
 */
import { render } from 'preact';
import { useRef, useState } from 'preact/hooks';
import type { AppContext } from '../../contracts/app.ts';
import type { PosterAssets, PosterMetrics } from '../../contracts/poster.ts';
import { Poster, printPoster } from '../../poster/index.ts';
import { Button, Dialog, Icon, ProgressDots, Spinner } from '../../ui/index.ts';
import { useFilePicker } from '../shared/PackControls.tsx';
import { NOT_CHROMIUM_NOTE, assetsInUse, createPrintRunner, isChromium, waitSettled, type Mounted, type PrintStage } from './flow.ts';
import s from './print.module.css';

export { assetsInUse, createPrintRunner, waitSettled } from './flow.ts';

const runner = createPrintRunner();

export const PRINT_TIPS = ['送信先で「PDF に保存」を選びます', '用紙サイズは変更しません', '「背景のグラフィック」にチェックを入れます'];

/** 見えないところに、印刷用のポスターを組む */
function mountHidden(ctx: AppContext, images: Record<string, string | null>, onMetrics: (m: PosterMetrics) => void): Mounted {
  const { store } = ctx;
  const design = store.design.peek();
  const pack = ctx.packs.pack.peek();
  const host = document.createElement('div');
  host.className = 'ui-poster-slot';
  host.setAttribute('aria-hidden', 'true');
  host.setAttribute('data-print-stage', '');
  host.style.cssText = 'position:fixed;left:-200000px;top:0;pointer-events:none;contain:layout style;';
  document.body.appendChild(host);
  const metas = store.assets.peek();
  const assets: PosterAssets = {
    src: (id) => images[id] ?? store.assetSrc(id).peek() ?? null,
    meta: (id) => metas.find((a) => a.id === id) ?? null,
  };
  render(<Poster pack={pack} design={design} assets={assets} mode="print" onMetrics={onMetrics} />, host);
  const el = host.querySelector<HTMLElement>('.poster');
  if (!el) {
    render(null, host);
    host.remove();
    throw new Error('poster');
  }
  return {
    el,
    unmount() {
      render(null, host);
      host.remove();
    },
  };
}

export interface PdfButtonProps {
  ctx: AppContext;
  /** 直したほうがよいこと（1 行ずつ）。あれば確かめに出す */
  problems: string[];
  variant?: 'primary' | 'plain';
  block?: boolean;
}

export function PdfButton({ ctx, problems, variant = 'primary', block = true }: PdfButtonProps) {
  const [confirm, setConfirm] = useState(false);
  const [stage, setStage] = useState<{ s: PrintStage; done?: number; total?: number } | null>(null);
  const latest = useRef<{ fontsReady: boolean; at: number } | null>(null);
  const dummy = ctx.packs.source.value === 'dummy';
  const trying = !!ctx.trying.value;
  const busy = !!stage || runner.busy;
  // Chrome・Edge 以外では、紙の大きさが A0 にならないことがある（止めはしない。先にそう言う）
  const chromium = isChromium();
  // サンプルの文章のままなら、この確認の中から本番の文章を読み込める（集合のパネル・ホストメニューと同じ読み込み）
  const [loading, setLoading] = useState(false);
  const picker = useFilePicker('.json,application/json', async (f) => {
    setLoading(true);
    try {
      const r = await ctx.packs.loadFile(f);
      if (r.ok) ctx.toast({ text: '本番の文章を読み込みました（このパソコンだけに表示）', tone: 'good' });
      else ctx.toast({ text: r.reason, tone: 'warn', ttl: 8000 });
    } finally {
      setLoading(false);
    }
  });

  const start = () => {
    if (runner.busy || stage) return;
    setConfirm(true);
  };

  const go = () => {
    setConfirm(false);
    const { store } = ctx;
    const known = new Set(store.assets.peek().map((a) => a.id));
    const ids = assetsInUse(store.design.peek(), (id) => known.has(id));
    latest.current = null;
    const p = runner.run(
      ids,
      {
        async gather(list, progress) {
          const out: Record<string, string | null> = {};
          let done = 0;
          progress(0, list.length);
          for (const id of list) {
            try {
              out[id] = await store.loadOrig(id);
            } catch {
              out[id] = null;
            }
            done += 1;
            progress(done, list.length);
          }
          return out;
        },
        async mount(images) {
          return mountHidden(ctx, images, (m) => {
            latest.current = { fontsReady: !!m.fontsReady, at: Date.now() };
          });
        },
        async settle() {
          await waitSettled(() => latest.current);
        },
        async print(el) {
          await printPoster(el, store.design.peek().orientation);
        },
      },
      (st, done, total) => setStage(st === 'cleanup' ? null : { s: st, done, total }),
    );
    if (!p) return;
    void p.then((r) => {
      setStage(null);
      if (r === 'failed') ctx.toast({ text: 'PDFを準備できませんでした。もう一度お試しください', tone: 'warn', ttl: 7000 });
    });
  };

  const stageText =
    !stage
      ? ''
      : stage.s === 'gather'
        ? stage.total
          ? `印刷用のイラストを準備中（${stage.done ?? 0}/${stage.total}）`
          : '印刷用のポスターを準備中'
        : stage.s === 'mount' || stage.s === 'settle'
          ? '印刷用のポスターを準備中'
          : '印刷画面を開いています';

  return (
    <div class={s.wrap}>
      <Button variant={variant} size="lg" block={block} icon="sheet" busy={busy} onClick={start} data-testid="pdf">
        PDFを作成
      </Button>
      {stage && (
        <p class={s.stage} role="status" data-testid="pdf-stage">
          <Spinner size={15} />
          <span>{stageText}</span>
          {stage.s === 'gather' && stage.total ? <ProgressDots total={Math.min(stage.total, 8)} done={Math.min(stage.done ?? 0, 8)} /> : null}
        </p>
      )}
      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title="PDFを作成する前に"
        actions={
          <>
            <Button variant="quiet" onClick={() => setConfirm(false)}>
              キャンセル
            </Button>
            <Button variant="primary" icon="sheet" onClick={go} data-testid="pdf-go">
              {dummy ? 'このままPDFを作成' : 'PDFを作成'}
            </Button>
          </>
        }
      >
        <div class={s.confirm} data-testid="pdf-confirm">
          {!chromium && (
            <p class={s.ask} data-testid="pdf-browser">
              <Icon name="alert" size={18} />
              <span>{NOT_CHROMIUM_NOTE}</span>
            </p>
          )}
          {dummy && (
            <div class={s.ask} data-testid="pdf-dummy">
              <Icon name="alert" size={18} />
              <span class={s.askBody}>
                <span>
                  <b>サンプルの文章のままです。</b>PDFを作る前に、本番の文章を読み込んでください
                </span>
                <Button size="sm" variant="plain" icon="sheet" busy={loading} onClick={picker.open} data-testid="pdf-load-pack">
                  本番の文章を読み込む
                </Button>
              </span>
              {picker.el}
            </div>
          )}
          {problems.length > 0 && (
            <div class={s.problems} data-testid="pdf-problems">
              <span class={s.label}>確認したい点（このままでも作成できます）</span>
              <ul>
                {problems.map((p) => (
                  <li>{p}</li>
                ))}
              </ul>
            </div>
          )}
          <div class={s.tips}>
            <span class={s.label}>このあと開く印刷画面で</span>
            <ol class={s.tipList} data-testid="pdf-tips">
              {PRINT_TIPS.map((t, i) => (
                <li>
                  <span class={s.num}>{i + 1}</span>
                  {t}
                </li>
              ))}
            </ol>
          </div>
          {trying && <p class={s.note}>プレビュー中の変更は含まれません。全員に反映した内容だけがPDFになります</p>}
        </div>
      </Dialog>
    </div>
  );
}
