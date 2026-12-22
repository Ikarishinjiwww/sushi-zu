/**
 * src/editor の入口（編集の舞台）。
 *   import { PosterEditor } from '../editor/index.ts'
 *   <PosterEditor ref={(h) => (ctx.editor.value = h)} store={store} pack={packs.pack} tool={ctx.tool.value} … />
 */
export { PosterEditor } from './PosterEditor.tsx';
export type { PosterEditorAllProps, StickerToolItem } from './PosterEditor.tsx';
export type { PosterEditorHandleX } from './controller.ts';
export { moveBlock, moveDivider, setWeights, minWidth, validDrops, fitWeights, geometry, previewRects } from './tree.ts';
export type { Drop, DropTarget, Edge, TreeEnv } from './tree.ts';
