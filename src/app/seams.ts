/**
 * ほかの担当が作っている部品への継ぎ目。どれも「あれば使う、なければ代わりで動く」。
 *
 * import.meta.glob を使うのは、ファイルがまだ無くてもビルドが通るようにするため
 * （ふつうの import() は、ファイルが無いとビルドで落ちる）。
 *
 *   編集の舞台   src/editor/index.ts     export PosterEditor（props: PosterEditorProps, ref: PosterEditorHandle）
 *   処理役       src/ai/index.ts         export createHelperHost(deps: HelperDeps): HelperHost
 *   切り抜き画面 src/app/cutout/index.tsx export CutoutSheet（props: CutoutSheetProps）
 *   測る係       src/poster/index.ts     export createPosterProbe(): PosterProbe（まだ無ければ null）
 */
import type { ComponentType } from 'preact';
import type { AppContext } from '../contracts/app.ts';
import type { HelperHost } from '../contracts/ai.ts';
import type { CutoutApi } from '../contracts/assets.ts';
import type { ContentPack } from '../contracts/content.ts';
import type { PosterEditorProps, PosterProbe } from '../contracts/poster.ts';
import type { RoomStore } from '../contracts/store.ts';
// 名前を指して import しない（まだ無い名前でも読みこみで落ちないように）
import * as posterModule from '../poster/index.ts';

type Loader = () => Promise<unknown>;

function first(mods: Record<string, Loader>): Loader | null {
  const k = Object.keys(mods)[0];
  return k ? mods[k]! : null;
}

const editorMods = import.meta.glob('../editor/index.ts');
const aiMods = import.meta.glob('../ai/index.ts');
const cutoutSheetMods = import.meta.glob(['./cutout/index.tsx', './cutout/index.ts']);

function once<T>(fn: () => Promise<T>): () => Promise<T> {
  let p: Promise<T> | null = null;
  return () => (p ??= fn());
}

function pick<T>(mod: unknown, name: string, kind: 'function'): T | null {
  if (!mod || typeof mod !== 'object') return null;
  const v = (mod as Record<string, unknown>)[name];
  return typeof v === kind ? (v as T) : null;
}

/** 選んだイラストのそばの帯に足すボタン（src/editor の StickerToolItem と同じ形。editor を読みこまずに使えるよう、ここにも置く） */
export interface StickerTool {
  id: string;
  label: string;
  icon?: import('../ui/index.ts').IconName;
  onClick: () => void;
}
export type EditorComponent = ComponentType<PosterEditorProps & { ref?: (h: unknown) => void; stickerTools?: (stickerId: string) => readonly StickerTool[] }>;

/** 編集の舞台（無い・読めないときは null） */
export const loadEditor = once(async (): Promise<EditorComponent | null> => {
  const load = first(editorMods);
  if (!load) return null;
  try {
    return pick<EditorComponent>(await load(), 'PosterEditor', 'function');
  } catch (e) {
    logOnce('editor', e);
    return null;
  }
});

export interface HelperDeps {
  store: RoomStore;
  cutout: CutoutApi;
  probe: PosterProbe | null;
  /** いま部屋で見せている内容包（サンプルか本番か。処理役がポスターを読みとるときに使う） */
  pack?: () => ContentPack | null;
}
type CreateHelper = (deps: HelperDeps) => HelperHost;

export const loadHelperFactory = once(async (): Promise<CreateHelper | null> => {
  const load = first(aiMods);
  if (!load) return null;
  try {
    return pick<CreateHelper>(await load(), 'createHelperHost', 'function');
  } catch (e) {
    logOnce('helper', e);
    return null;
  }
});

export interface CutoutSheetProps {
  ctx: AppContext;
  source?: 'camera' | 'file';
  file?: Blob | null;
  onClose(): void;
}

export const loadCutoutSheet = once(async (): Promise<ComponentType<CutoutSheetProps> | null> => {
  const load = first(cutoutSheetMods);
  if (!load) return null;
  try {
    return pick<ComponentType<CutoutSheetProps>>(await load(), 'CutoutSheet', 'function');
  } catch (e) {
    logOnce('cutout-sheet', e);
    return null;
  }
});

/** 測る係。ページに 1 つ（小さな絵を作る thumbUrl と同じもの。描くのが 1 つずつ順になる） */
export const loadProbe = once(async (): Promise<PosterProbe | null> => {
  try {
    const make = pick<() => PosterProbe>(posterModule, 'sharedProbe', 'function') ?? pick<() => PosterProbe>(posterModule, 'createPosterProbe', 'function');
    if (!make) return null;
    return make();
  } catch (e) {
    logOnce('probe', e);
    return null;
  }
});

const logged = new Set<string>();
function logOnce(what: string, e: unknown): void {
  if (logged.has(what)) return;
  logged.add(what);
  console.warn(`[app] ${what} を読めなかった。代わりで動く`, e);
}
