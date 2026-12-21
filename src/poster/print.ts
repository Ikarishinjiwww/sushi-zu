/**
 * 印刷（A0 の PDF）。
 *
 * 使い方: mode="print" で描いた <Poster> の根の要素（.poster）を渡す。画面の外に置いてよい（拡大・縮小されていてよい）。
 *   await printPoster(el, design.orientation)
 * 根の要素を複製して <body> の直下に等倍で置き、ほかを印刷から外し、@page を A0 にして window.print() を呼ぶ。
 * 印刷のダイアログが閉じたら（afterprint）、足したものを全部片づける。
 *
 * preparePrint は window.print() を呼ばずに準備だけする（テストや、ブラウザの PDF 書き出しに使う）。返す関数で片づける。
 */
import type { Orientation } from '../contracts/design.ts';

const PAGE: Record<Orientation, string> = {
  landscape: '1189mm 841mm',
  portrait: '841mm 1189mm',
};

const HOST = 'p-print-host';

function css(orientation: Orientation): string {
  const [w, h] = PAGE[orientation].split(' ');
  return `
@page { size: ${PAGE[orientation]}; margin: 0; }
.${HOST} { display: none; }
@media print {
  html, body { margin: 0 !important; padding: 0 !important; background: none !important; width: ${w}; height: ${h}; overflow: hidden !important; }
  body > *:not(.${HOST}) { display: none !important; }
  .${HOST} { display: block !important; position: absolute !important; left: 0; top: 0; width: ${w}; height: ${h}; overflow: hidden; break-inside: avoid; page-break-inside: avoid; }
  .${HOST} > .poster { transform: none !important; margin: 0 !important; box-shadow: none !important; }
  .${HOST}, .${HOST} * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
}`;
}

async function settle(root: HTMLElement): Promise<void> {
  try {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
  } catch {
    /* 書体が読めなくても刷る */
  }
  const imgs = Array.from(root.querySelectorAll('img'));
  await Promise.all(
    imgs.map((img) =>
      img.decode
        ? img.decode().catch(() => undefined)
        : img.complete
          ? Promise.resolve()
          : new Promise<void>((r) => {
              img.addEventListener('load', () => r(), { once: true });
              img.addEventListener('error', () => r(), { once: true });
            }),
    ),
  );
}

/** 印刷の準備（複製を置き、@page を足す）。片づける関数を返す */
export async function preparePrint(el: HTMLElement, orientation: Orientation): Promise<() => void> {
  document.querySelectorAll(`.${HOST}, style[data-p-print]`).forEach((n) => n.remove());
  const style = document.createElement('style');
  style.setAttribute('data-p-print', '');
  style.textContent = css(orientation === 'portrait' ? 'portrait' : 'landscape');
  const host = document.createElement('div');
  host.className = HOST;
  host.setAttribute('aria-hidden', 'true');
  const clone = el.cloneNode(true) as HTMLElement;
  clone.setAttribute('data-mode', 'print');
  clone.removeAttribute('data-measuring');
  // 画面用の表示（はみ出し）は刷らない
  clone.querySelectorAll('.p-spill').forEach((n) => n.remove());
  // 複製の中の id を付けかえる（<use> がもとのポスターを指さないように）
  clone.querySelectorAll('[id]').forEach((n) => n.setAttribute('id', `${n.id}-print`));
  clone.querySelectorAll('use').forEach((u) => {
    const href = u.getAttribute('href');
    if (href && href.startsWith('#')) u.setAttribute('href', `${href}-print`);
  });
  host.appendChild(clone);
  document.head.appendChild(style);
  document.body.appendChild(host);
  await settle(host);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    host.remove();
    style.remove();
  };
}

/** 印刷する（ダイアログを開く）。閉じたら片づける */
export async function printPoster(el: HTMLElement, orientation: Orientation): Promise<void> {
  const cleanup = await preparePrint(el, orientation);
  await new Promise<void>((resolve) => {
    let finished = false;
    const end = () => {
      if (finished) return;
      finished = true;
      window.removeEventListener('afterprint', end);
      cleanup();
      resolve();
    };
    window.addEventListener('afterprint', end);
    try {
      window.print();
    } catch {
      /* 印刷できない環境 */
    }
    // afterprint が来ない環境（一部のモバイル）でも、いずれ片づける
    setTimeout(end, 60_000);
  });
}
