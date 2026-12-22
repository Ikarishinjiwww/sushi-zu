/**
 * ④「ここだけ変える」の窓（parts/PartPopover）に渡す ctx。
 * 窓は選ぶたびに ctx.tryOut（自分だけのプレビュー → 帯の「全員に反映」）を呼ぶ作りになっている。
 * 作り直し 2 では、選んだらすぐ全員のポスターが変わる。そこで tryOut だけを差しかえる:
 *   - その場は、のぞき見（peek。帯を出さない）として自分の画面に見せ
 *   - 少し（COMMIT_MS）手が止まったら、それを全員に当てる
 * 続けて選んだもの（色えらびを動かしている途中・続けて押したタイル）は、下書きに重なって 1 回で当たる。
 */
import type { TryState } from '../../../contracts/app.ts';
import type { AppContextX } from '../../context.ts';
import { toastMine } from '../../ask/look.ts';
import { partNameOf } from '../../../contracts/poster.ts';
import type { ThemeTokens } from '../../../contracts/design.ts';
import { lookHistoryLabel } from '../../../store/lookLabel.ts';
import { SHAPE_HISTORY, sceneNow, shapeOnly, shapeToast, tallNow } from '../../look/figureShape.tsx';
import { plusName, stable } from '../../parts/draft.ts';

export const COMMIT_MS = 450;

const cache = new WeakMap<AppContextX, AppContextX>();

export function liveCtx(ctx: AppContextX): AppContextX {
  const hit = cache.get(ctx);
  if (hit) return hit;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const live = Object.create(ctx) as AppContextX;
  live.tryOut = (st: TryState) => {
    if (!ctx.store.canEdit.peek()) {
      ctx.toast({ text: '今は変更できません（閲覧のみ）', tone: 'info', ttl: 3000 });
      return;
    }
    ctx.tryOut({ ...st, peek: true, step: undefined });
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      const t = ctx.trying.peek();
      // ほかのもの（スタイルのカードなど）に替わっていたら、当てない
      if (!t || t.apply !== st.apply) return;
      try {
        commitPart(ctx, st);
      } catch (e) {
        console.warn('[funiki] 当てられなかった', e);
        ctx.toast({ text: '変更できませんでした。もう一度お試しください', tone: 'warn' });
      }
      if (ctx.trying.peek()?.apply === st.apply) ctx.stopTrying();
    }, COMMIT_MS);
  };
  cache.set(ctx, live);
  return live;
}

const COLOR_WORD: Record<keyof ThemeTokens['palette'], string> = {
  paper: '紙',
  ground: 'ブロックの外側',
  accent: '強調',
  mark: 'マーカー',
  soft: '塗り',
  line: '線',
  ground2: 'グラデーション',
  ink: '文字',
};

/**
 * 何を変えたかの説明（「見出しの色を変更」「本文のフォントを変更」）。
 * 部分の名前 + 変わった中身（色・フォント・文字サイズ・かたち）。
 */
export function partChangeLabel(partName: string | null, before: ThemeTokens, after: ThemeTokens, sizeChanged: boolean): string {
  const what: string[] = [];
  const diff = (k: keyof ThemeTokens) => stable(before[k]) !== stable(after[k]);
  // 色はポスター全体で共通なので、部分の名前ではなく、どの色かで言う（「強調の色を変更」）
  const roles = (Object.keys(COLOR_WORD) as (keyof ThemeTokens['palette'])[]).filter((k) => before.palette[k].toLowerCase() !== after.palette[k].toLowerCase());
  if (roles.length > 0 && !sizeChanged && !diff('fonts') && !diff('background')) return `${COLOR_WORD[roles.find((r) => r !== 'ink') ?? 'ink']}の色を変更`;
  if (diff('palette') || diff('participants')) what.push('色');
  if (diff('fonts') || diff('titleWeight')) what.push('フォント');
  if (sizeChanged) what.push('文字サイズ');
  const rest = (Object.keys(after) as (keyof ThemeTokens)[]).some(
    (k) => !['id', 'name', 'palette', 'participants', 'fonts', 'titleWeight', 'density'].includes(k as string) && diff(k),
  );
  if (rest || what.length === 0) what.push('形');
  return `${partName ? `${partName}の` : ''}${what.join('と')}を変更`;
}

/**
 * ④の下書きを全員に当てる。履歴の名前は「見出しの色を変更」の形にしたい。
 * 店（store/lookLabel.ts）がその形をそのまま通すときだけ、自分で applyLook を呼ぶ。
 * 通さない（「スタイルを「見出しの色を変更」に変更」になってしまう）あいだは、もとの apply（「スタイルを「◯◯＋」に変更」）を使う。
 */
function commitPart(ctx: AppContextX, st: TryState): void {
  const { store } = ctx;
  const cur = store.design.peek();
  const theme = st.patch.theme;
  const partName = (() => {
    const p = ctx.pickedPart.peek()?.part;
    return p ? partNameOf(p, sceneNow(ctx)) : null;
  })();
  const scale = st.patch.type?.scale;
  const sizeChanged = typeof scale === 'number' && Math.abs(scale - cur.type.scale) > 1e-6;
  // 図の形だけを変えたときは、「図の形」の欄で選んだのと同じにする（スタイルの名前はそのまま・同じ知らせ）
  const skin = theme && !sizeChanged ? shapeOnly(cur.theme, theme) : null;
  if (skin) {
    store.applyLook({ theme: { ...cur.theme, figure: { skin } } }, SHAPE_HISTORY, 'style');
    toastMine(ctx, shapeToast(cur.theme, skin, tallNow(ctx)));
    return;
  }
  const label = theme ? partChangeLabel(partName, cur.theme, theme, sizeChanged) : null;
  if (theme && label && lookHistoryLabel('style', label) === label) {
    const fig = st.patch.figure?.maxScale;
    store.applyLook(
      {
        theme: { ...theme, id: 'custom', name: plusName(cur.theme.name) },
        ...(sizeChanged ? { typeScale: scale } : {}),
        ...(typeof fig === 'number' && Math.abs(fig - cur.figure.maxScale) > 1e-6 ? { figureMaxScale: fig } : {}),
      },
      label,
      'style',
    );
  } else st.apply();
  toastMine(ctx, label ? `${label}しました` : undefined);
}
