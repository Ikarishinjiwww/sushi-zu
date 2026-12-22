/**
 * 部品の書体（Google Fonts）。Windows と Mac で同じに見えるように、ウェブの書体を読む。
 * import しただけでは何もしない。UiRoot が描かれたとき（または ensureUiFonts を呼んだとき）に 1 回だけ <link> を足す。
 *   見出し・アプリの名前: Kiwi Maru 500
 *   画面の文字: Zen Maru Gothic 500 / 700
 *   ひとりで立っている数字（タイマー・14%・3/12・♡の数）: LINE Seed JP 700
 * 読めないとき（学内の回線）は tokens.css の控え（Yu Gothic UI・BIZ UDPゴシック・Meiryo）で出る。
 */
export const UI_FONTS_HREF =
  'https://fonts.googleapis.com/css2?family=Kiwi+Maru:wght@500&family=LINE+Seed+JP:wght@700&family=Zen+Maru+Gothic:wght@500;700&display=swap';

const MARK = 'data-ui-fonts';

export function ensureUiFonts(doc: Document | undefined = typeof document === 'undefined' ? undefined : document): void {
  if (!doc || !doc.head) return;
  try {
    if (doc.head.querySelector(`link[${MARK}]`)) return;
    for (const href of ['https://fonts.googleapis.com', 'https://fonts.gstatic.com']) {
      const pre = doc.createElement('link');
      pre.rel = 'preconnect';
      pre.href = href;
      if (href.includes('gstatic')) pre.crossOrigin = 'anonymous';
      doc.head.appendChild(pre);
    }
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = UI_FONTS_HREF;
    link.setAttribute(MARK, '');
    doc.head.appendChild(link);
  } catch {
    /* 書体が読めなくても、代わりの書体で動く */
  }
}
