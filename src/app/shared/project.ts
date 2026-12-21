/**
 * 作品をまるごとファイルにのこす・ひらく（進行役の道具と、しあげのパネルが使う共通の処理）。
 *
 * - のこす: store.exportProject()（絵ごと）→ sushi-poster-<日時>.json。数十 MB になりうるので、
 *   1 本の大きな文字列にせず、素材 1 つずつの切れはしを Blob にする（文字列を 2 回持たない）。
 * - ひらく: ファイルを読む → store.importProject()。古い「デザインだけ」のファイルも、そのまま渡せば読める。
 * 失敗は例外にせず、やさしい理由で返す。
 */
import type { ProjectFile, RoomStore } from '../../contracts/store.ts';

/** 読みこむファイルの大きさの上限（これより大きいものは、まちがいとして断る） */
export const PROJECT_MAX_BYTES = 300 * 1024 * 1024;

export function stamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

/** ProjectFile を、切れはしのまま Blob にする（素材ごとに JSON にする） */
export function projectBlob(file: ProjectFile): Blob {
  const { assets, ...head } = file;
  const parts: BlobPart[] = [];
  const headJson = JSON.stringify(head);
  // {"v":1,…} → {"v":1,…,"assets":[ … ]}
  parts.push(headJson.slice(0, -1), headJson.length > 2 ? ',"assets":[' : '"assets":[');
  const list = Array.isArray(assets) ? assets : [];
  list.forEach((a, i) => {
    if (i > 0) parts.push(',');
    parts.push(JSON.stringify(a));
  });
  parts.push(']}');
  return new Blob(parts, { type: 'application/json' });
}

export function downloadBlob(name: string, blob: Blob): boolean {
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    // 大きいファイルは、保存が始まるまで少しかかる
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return true;
  } catch {
    return false;
  }
}

export type Progress = (done: number, total: number) => void;

/** 作品をファイルにのこす。のこせたら絵の数 */
export async function saveProject(store: RoomStore, onProgress?: Progress): Promise<{ ok: true; assets: number; name: string } | { ok: false; reason: string }> {
  let file: ProjectFile;
  try {
    file = await store.exportProject(onProgress);
  } catch (e) {
    console.warn('[project] 書き出せなかった', e);
    return { ok: false, reason: '絵を集められなかった。もう一度ためして' };
  }
  const name = `sushi-poster-${stamp()}.json`;
  let blob: Blob;
  try {
    blob = projectBlob(file);
  } catch (e) {
    console.warn('[project] まとめられなかった', e);
    return { ok: false, reason: 'ファイルにまとめられなかった。もう一度ためして' };
  }
  if (!downloadBlob(name, blob)) return { ok: false, reason: 'ファイルを保存できなかった。もう一度ためして' };
  return { ok: true, assets: Array.isArray(file.assets) ? file.assets.length : 0, name };
}

/** ファイルを読んで、形だけ確かめる（中身の検査は importProject） */
export async function readProjectFile(f: Blob): Promise<{ ok: true; data: unknown } | { ok: false; reason: string }> {
  if (!f || typeof f.size !== 'number') return { ok: false, reason: 'ファイルを読めなかった' };
  if (f.size > PROJECT_MAX_BYTES) return { ok: false, reason: 'ファイルが大きすぎる。のこした作品のファイル（.json）を選んで' };
  try {
    const data = JSON.parse(await f.text()) as unknown;
    if (!data || typeof data !== 'object') return { ok: false, reason: '作品のファイルとして読めなかった。のこした .json を選んで' };
    return { ok: true, data };
  } catch {
    return { ok: false, reason: '作品のファイルとして読めなかった。のこした .json を選んで' };
  }
}

/** 結果のことば（「絵 12 枚といっしょに開いた」など） */
export function openedText(r: { assets: number; skipped: number }): string {
  const main = r.assets > 0 ? `絵 ${r.assets} 枚といっしょに開いた` : '開いた';
  return r.skipped > 0 ? `${main}。入らなかった絵が ${r.skipped} 枚ある` : main;
}
