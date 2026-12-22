/**
 * フォントの組（どのスタイルにも当てられる「フォント」）。スタイルの色・構成・形はそのまま、書体（fonts）と題目の太さだけを替える。
 *
 * 組ごとに、タイトル・見出し・本文・語り（協力者のことば）の 4 つを、いっしょに使って声がそろうものにしてある。
 * 本文は、遠くから読む紙なので、読みやすさを先に（BODY_FONT_IDS の中から）。
 * 題目の太さは、その書体が持っている太さ（src/poster/fonts.ts の weights）にしてある。無い太さを書くと、描く側で近い太さに寄るが、
 * 「適用中」の印が合わなくなるので、ここでは、ある太さだけを書く（テストで確かめる）。
 */
import type { ThemeTokens } from '../contracts/design.ts';
import { THEMES } from './themes.ts';

export interface Typeset {
  id: string;
  /** 画面に出す名前 */
  name: string;
  fonts: ThemeTokens['fonts'];
  titleWeight: ThemeTokens['titleWeight'];
}

export const TYPESETS: readonly Typeset[] = [
  // 癖のない、いちばん読みやすい組。題目は極太にして、遠くからも形が立つように
  { id: 'standard', name: 'スタンダード', fonts: { title: 'noto-sans', heading: 'noto-sans', body: 'noto-sans', voice: 'klee' }, titleWeight: 900 },
  // 幾何学的なゴシック。本文は字面の小さい Zen Kaku で、題目との差をつける
  { id: 'modern', name: 'モダン', fonts: { title: 'line-seed', heading: 'line-seed', body: 'zen-kaku', voice: 'klee' }, titleWeight: 800 },
  { id: 'maru', name: '丸ゴシック', fonts: { title: 'zen-maru', heading: 'zen-maru', body: 'zen-maru', voice: 'klee' }, titleWeight: 900 },
  // 明朝の題目と見出し + ゴシックの本文（本文まで明朝にすると、A0 の細い横線が遠くで消える）
  { id: 'mincho', name: '明朝', fonts: { title: 'noto-serif', heading: 'noto-serif', body: 'noto-sans', voice: 'klee' }, titleWeight: 900 },
  // 筆の題目 + 明朝の見出し。本文はゴシック（同じ理由）
  { id: 'fude', name: '筆文字', fonts: { title: 'yuji-syuku', heading: 'shippori', body: 'zen-kaku', voice: 'klee' }, titleWeight: 400 },
  { id: 'pop', name: 'ポップ', fonts: { title: 'mochiy', heading: 'zen-maru', body: 'zen-maru', voice: 'yusei' }, titleWeight: 400 },
  // 手書き: 本文は Klee（教科書体のような手書き。太字 600 がある）
  { id: 'tegaki', name: '手書き', fonts: { title: 'yusei', heading: 'yusei', body: 'klee', voice: 'yusei' }, titleWeight: 400 },
  { id: 'retro', name: 'レトロ', fonts: { title: 'wdxl', heading: 'zen-antique', body: 'zen-kaku', voice: 'shippori-antique' }, titleWeight: 400 },
  { id: 'dot', name: 'ドット', fonts: { title: 'dotgothic', heading: 'dotgothic', body: 'biz-udp', voice: 'dotgothic' }, titleWeight: 400 },
  { id: 'gokubuto', name: '極太', fonts: { title: 'dela', heading: 'biz-udp', body: 'biz-udp', voice: 'klee' }, titleWeight: 400 },
];

export function typesetById(id: string): Typeset | null {
  return TYPESETS.find((t) => t.id === id) ?? null;
}

/** fonts と titleWeight だけを替える */
export function retype(theme: ThemeTokens, ts: Typeset): ThemeTokens {
  return { ...theme, fonts: { ...ts.fonts }, titleWeight: ts.titleWeight };
}

const sameFonts = (a: ThemeTokens['fonts'], b: ThemeTokens['fonts']) => a.title === b.title && a.heading === b.heading && a.body === b.body && a.voice === b.voice;

/** いまのテーマの書体が、どの組のものか（どれでもなければ null） */
export function typesetOf(theme: ThemeTokens): string | null {
  return TYPESETS.find((ts) => sameFonts(ts.fonts, theme.fonts) && ts.titleWeight === theme.titleWeight)?.id ?? null;
}

/** 一覧のスタイルの、もとの書体に戻したテーマ（一覧にないスタイルなら null） */
export function originalFonts(theme: ThemeTokens): ThemeTokens | null {
  const base = THEMES.find((t) => t.id === theme.id);
  if (!base) return null;
  return { ...theme, fonts: { ...base.fonts }, titleWeight: base.titleWeight };
}

export function isOriginalFonts(theme: ThemeTokens): boolean {
  const o = originalFonts(theme);
  return !!o && sameFonts(o.fonts, theme.fonts) && o.titleWeight === theme.titleWeight;
}
