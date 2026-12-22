/**
 * 「さわって変える」の下書きの純粋な処理。
 * 選んだ値を下書きのテーマに足して、sanitizeTheme で読める範囲に収める。
 * 選んだ色がそのままでは読めなかったら、直したことを知らせる（corrected）。
 * 紙の色を変えて文字が読めなくなるときは、文字の色のほうを読める色に替える（紙の色はそのまま）。
 */
import { contrast, sameHex, sanitizeTheme } from '../../contracts/design.ts';
import type { ThemeTokens } from '../../contracts/design.ts';
import type { DeepPartial } from '../../contracts/store.ts';
import { SWATCHES } from '../../presets/themes.ts';

export type ThemePatch = DeepPartial<ThemeTokens>;

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

export function deepMerge<T>(base: T, patch: unknown): T {
  if (!isObj(patch) || !isObj(base)) return (patch === undefined ? base : (patch as T)) ?? base;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    out[k] = isObj(v) && isObj(out[k]) ? deepMerge(out[k], v) : v;
  }
  return out as T;
}

/** patch の葉（'palette.accent' など）と値 */
export function leaves(patch: unknown, prefix = ''): [string, unknown][] {
  if (!isObj(patch)) return prefix ? [[prefix, patch]] : [];
  return Object.entries(patch).flatMap(([k, v]) => (isObj(v) ? leaves(v, prefix ? `${prefix}.${k}` : k) : [[prefix ? `${prefix}.${k}` : k, v] as [string, unknown]]));
}

export function getPath(o: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((v, k) => (isObj(v) ? v[k] : undefined), o);
}

const same = (a: unknown, b: unknown) => (typeof a === 'string' && typeof b === 'string' ? a.toLowerCase() === b.toLowerCase() : a === b);

export interface DraftResult {
  theme: ThemeTokens;
  /** 選んだ色を、読める色に直した */
  corrected: boolean;
  /** 紙に合わせて、文字の色も替えた */
  inkChanged: boolean;
}

/** 紙の上で読める文字の色（いまの文字の色にいちばん近いもの）。どれも読めなければ null */
export function readableInk(paper: string, prefer: string): string | null {
  const ok = SWATCHES.ink.filter((c) => contrast(paper, c) >= 7);
  if (ok.length === 0) return null;
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const p = rgb(prefer);
  let best = ok[0]!;
  let bd = Infinity;
  for (const c of ok) {
    const q = rgb(c);
    const d = (q[0]! - p[0]!) ** 2 + (q[1]! - p[1]!) ** 2 + (q[2]! - p[2]!) ** 2;
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return best;
}

/**
 * 下書き（いま見えているテーマ）に、選んだもの（patch）を足す。
 * 読めない組み合わせは、ひとつ前の見え方（shown）にもどる（sanitizeTheme の決まり）。
 */
export function applyChoice(shown: ThemeTokens, patch: ThemePatch): DraftResult {
  let p: ThemePatch = patch;
  let inkChanged = false;
  const paper = patch.palette?.paper;
  if (typeof paper === 'string' && patch.palette?.ink === undefined) {
    const ink = shown.palette.ink;
    if (contrast(paper, ink) < 7) {
      const better = readableInk(paper, ink);
      if (better && !same(better, ink)) {
        p = deepMerge(patch, { palette: { ink: better } }) as ThemePatch;
        inkChanged = true;
      }
    }
  }
  // 台紙なし（ground = paper）のまま紙の色を変えたら、台紙も紙について行く（もとの紙の色が「台紙」として残らないように）。
  // グラデーションの行き先が紙と同じ（＝使っていない）なら、それも同じ
  if (typeof paper === 'string' && p.palette?.ground === undefined && sameHex(shown.palette.ground, shown.palette.paper)) {
    const follow: Record<string, string> = { ground: paper };
    if (p.palette?.ground2 === undefined && sameHex(shown.palette.ground2, shown.palette.paper)) follow.ground2 = paper;
    p = deepMerge(p, { palette: follow }) as ThemePatch;
  }
  const merged = deepMerge(shown, p);
  const theme = sanitizeTheme(merged, shown);
  let corrected = false;
  for (const [path, want] of leaves(patch)) {
    if (!path.startsWith('palette.') && !path.startsWith('participants.')) continue;
    if (!same(getPath(theme, path), want)) corrected = true;
  }
  return { theme, corrected, inkChanged: inkChanged && !corrected };
}

/** 当てるときの名前: もとの名前に「＋」（12 字まで） */
export function plusName(name: string): string {
  const n = Array.from((name || 'スタイル').trim());
  if (n[n.length - 1] === '＋') return n.slice(0, 12).join('');
  return `${n.slice(0, 11).join('')}＋`;
}

/** ふたつのテーマが同じ見た目か（id と名前は見ない） */
export function sameTokens(a: ThemeTokens, b: ThemeTokens, ignore: string[] = []): boolean {
  const strip = (t: ThemeTokens) => {
    const o: Record<string, unknown> = { ...t, id: '', name: '' };
    for (const k of ignore) delete o[k];
    return o;
  };
  return stable(strip(a)) === stable(strip(b));
}

/** キーの順にかかわらない JSON（色は小文字にそろえる） */
export function stable(v: unknown): string {
  if (typeof v === 'string') return JSON.stringify(/^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : v);
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stable(o[k])}`)
    .join(',')}}`;
}
