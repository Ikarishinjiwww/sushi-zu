/**
 * 画風の棚（画面が使う口）。このポスターの画風を、見本を見て選ぶ（言葉で名指しされた 1 回は、そちらが先。prompts.ts）。
 *
 *   import { ART_STYLES, styleFromSample } from '../ai/styles.ts'
 *   ART_STYLES                         // 棚に出す 18 個（id・名前・分け方・見本の絵の URL）
 *   store.setArtStyle(styleFromSample(id))   // 選んだ。以後のイラストは、この見本にそろえて描く
 *   store.setArtStyle(null)                  // 外した
 *
 * 見本の絵は public/art-styles/<id>.webp（512px・透明つき。棚に出す）と
 * public/art-styles/ref/<id>.webp（1024px・白地。描き役に参照として渡す）。id は ART_REPERTOIRE と 1 対 1。
 * URL は import.meta.env.BASE_URL から組む（GitHub Pages の下の階層に置いても動くように。base は './'）。
 */
import { bytesToBase64 } from './png.ts';
import { ART_REPERTOIRE } from './prompts.ts';
import type { ArtGroup } from './prompts.ts';

/** 見本の id の形（ArtStyle.sampleId と同じ決まり: 英小文字と数字、24 字以内） */
export const SAMPLE_ID = /^[a-z0-9]{1,24}$/;

export interface ArtStyleSample {
  id: string;
  /** 棚に出す名前（「ねんど」「水彩」など） */
  label: string;
  group: ArtGroup;
  /** 棚に出す見本の絵（512px・透明つき） */
  thumb: string;
  /** 描き役に渡す参照（1024px・白地） */
  ref: string;
}

/** 棚の組の呼び名（ここが唯一の置き場。画面はこれをそのまま出す。並びはこの順） */
export const ART_GROUPS: { id: ArtGroup; label: string }[] = [
  { id: 'solid', label: '立体' },
  { id: 'paint', label: '手描き' },
  { id: 'print', label: '版画・紙' },
  { id: 'graphic', label: 'デジタル' },
];

function baseUrl(): string {
  let b = '/';
  try {
    const env = (import.meta as unknown as { env?: { BASE_URL?: string } }).env;
    if (env && typeof env.BASE_URL === 'string' && env.BASE_URL) b = env.BASE_URL;
  } catch {
    /* env の無い所（テスト以外の node）では / */
  }
  return b.endsWith('/') ? b : `${b}/`;
}

/** 見本の絵の URL（ページからの相対のままのこともある。<img src> にはそのまま使える） */
export function sampleThumbUrl(id: string): string {
  return `${baseUrl()}art-styles/${id}.webp`;
}
export function sampleRefUrl(id: string): string {
  return `${baseUrl()}art-styles/ref/${id}.webp`;
}

export const ART_STYLES: readonly ArtStyleSample[] = ART_REPERTOIRE.map((r) => ({
  id: r.id,
  label: r.label,
  group: r.group,
  thumb: sampleThumbUrl(r.id),
  ref: sampleRefUrl(r.id),
}));

/** id が棚にある見本か */
export function isSampleId(id: unknown): id is string {
  return typeof id === 'string' && SAMPLE_ID.test(id) && ART_REPERTOIRE.some((r) => r.id === id);
}

/**
 * 棚で選んだ見本を、store.setArtStyle にそのまま渡せる形にする。知らない id なら null（＝外す）。
 * anchorAssetId は付けない（見本にそろえる。あとで一覧のイラストを「そろえる元」にしたら、そちらが先）。
 */
export function styleFromSample(id: string): { label: string; promptEn: string; sampleId: string } | null {
  const r = ART_REPERTOIRE.find((x) => x.id === id);
  if (!r || !SAMPLE_ID.test(r.id)) return null;
  return { label: r.label, promptEn: r.style, sampleId: r.id };
}

/** ページの場所を基準に、絶対の URL にする（fetch 用。location の無い所ではそのまま） */
export function absoluteUrl(u: string): string {
  try {
    if (typeof location !== 'undefined' && location.href) return new URL(u, location.href).href;
  } catch {
    /* そのまま */
  }
  return u;
}

/**
 * 見本の参照（白地の webp）を読みこんで data URL にする。読めなければ null（例外は出さない）。
 * 描き役に渡す前に、ほかの参照と同じく flattenRef を通す。
 */
export async function loadSampleRef(id: string, fetchFn: typeof fetch = (i, init) => globalThis.fetch(i, init), signal?: AbortSignal): Promise<string | null> {
  if (!isSampleId(id)) return null;
  try {
    const res = await fetchFn(absoluteUrl(sampleRefUrl(id)), signal ? { signal } : undefined);
    if (!res.ok) return null;
    const blob = await res.blob();
    if (blob.size < 100 || blob.size > 8_000_000) return null;
    // 見本がまだ無いとき、ページの HTML が 200 で返る所がある（開発サーバーなど）。絵として扱わない
    if (/^text\//.test(blob.type)) return null;
    const type = /^image\/(webp|png|jpeg)$/.test(blob.type) ? blob.type : 'image/webp';
    return `data:${type};base64,${bytesToBase64(new Uint8Array(await blob.arrayBuffer()))}`;
  } catch {
    return null;
  }
}
