/**
 * できあがりの見本。地の色（白・いまの紙の色・こい色）を切りかえて、ふちの白い残り（かさ）や、消えた線が見えるようにする。
 * 線の絵は、ポスターの上と同じく、その地の上の文字の色で描く。
 */
import { useLayoutEffect, useRef } from 'preact/hooks';
import { Icon, Spinner } from '../../ui/index.ts';
import { lineInkFor } from './logic.ts';
import s from './cutout.module.css';

export type PreviewBg = 'white' | 'paper' | 'dark';

export const DARK_BG = '#1f2a40';

export function bgColor(bg: PreviewBg, paper: string): string {
  return bg === 'white' ? '#ffffff' : bg === 'paper' ? paper : DARK_BG;
}

export interface PreviewPaneProps {
  image: ImageData | null;
  lineArt: boolean;
  bg: PreviewBg;
  paper: string;
  ink: string;
  busy: boolean;
  empty: boolean;
  /** 大きめに出す（名前の画面） */
  large?: boolean;
  class?: string;
}

export function PreviewPane({ image, lineArt, bg, paper, ink, busy, empty, large, class: cls }: PreviewPaneProps) {
  const cv = useRef<HTMLCanvasElement>(null);
  const tmp = useRef<HTMLCanvasElement | null>(null);

  useLayoutEffect(() => {
    const c = cv.current;
    if (!c || !image) return;
    if (c.width !== image.width || c.height !== image.height) {
      c.width = image.width;
      c.height = image.height;
    }
    const g = c.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, c.width, c.height);
    if (!lineArt) {
      g.putImageData(image, 0, 0);
      return;
    }
    // 線の絵: 形（透明度）だけを使い、文字の色でぬる
    const t = (tmp.current ??= document.createElement('canvas'));
    t.width = image.width;
    t.height = image.height;
    const tg = t.getContext('2d');
    if (!tg) return;
    tg.putImageData(image, 0, 0);
    tg.globalCompositeOperation = 'source-in';
    tg.fillStyle = lineInkFor(bg, paper, ink);
    tg.fillRect(0, 0, t.width, t.height);
    tg.globalCompositeOperation = 'source-over';
    g.drawImage(t, 0, 0);
  }, [image, lineArt, bg, paper, ink]);

  return (
    <div class={`${s.preview} ${large ? s.previewLarge : ''} ${cls ?? ''}`} style={{ background: bgColor(bg, paper) }} data-bg={bg} data-testid="cutout-preview">
      {image ? <canvas ref={cv} class={s.previewCanvas} role="img" aria-label="完成イメージ" /> : <Spinner size={26} label="完成イメージを作成中" />}
      {busy && image && (
        <span class={s.previewBusy} aria-hidden="true">
          <Spinner size={16} />
        </span>
      )}
      {empty && !busy && (
        <p class={s.previewEmpty} role="status" data-testid="cutout-empty">
          <Icon name="alert" size={16} />
          このままだと何も写りません。「線の濃さ」を上げるか、別の種類を選んでください
        </p>
      )}
    </div>
  );
}
