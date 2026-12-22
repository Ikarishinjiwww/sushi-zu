import { createContext } from 'preact';
import type { BlockId, ContentPack } from '../contracts/content.ts';
import type { DesignState, ThemeTokens } from '../contracts/design.ts';
import type { PosterAssets, PosterMode } from '../contracts/poster.ts';
import type { NameMode } from './rich.ts';
import type { RSplit, Sides } from './layout.ts';

export interface RenderCtx {
  pack: ContentPack;
  design: DesignState;
  theme: ThemeTokens;
  names: NameMode;
  assets: PosterAssets;
  mode: PosterMode;
  scale: number;
  /** ブロックの幅（計算値） */
  widths: Partial<Record<BlockId, number>>;
  /** 手がきの枠の大きさ（測った値。まだなら空） */
  frames: Record<string, { w: number; h: number }>;
  /** 描く木 */
  tree: RSplit;
  /** ブロックの四辺の、となりとのすき間（台紙ありのカードの張り出しに使う） */
  sides?: Partial<Record<BlockId, Sides>>;
  /** sushi モードで {Aさん} の印を文字の前に出さない（印を別の場所に大きく出しているとき） */
  markersApart?: boolean;
}

export const Ctx = createContext<RenderCtx | null>(null);
