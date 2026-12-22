/**
 * レーン（絵の置き場）と、絵を引っぱる動き。ほかの画面（ことばでたのむ の案など）も、同じ引っぱり方を使える:
 *
 *   import { beginAssetDrag } from '../lane/index.ts'
 *   <button onPointerDown={(e) => beginAssetDrag(e, { ctx, assetId, thumb, label, el: e.currentTarget })} style="touch-action: pan-x" />
 *
 * 落とす先の印: 場所のタイル data-drop-slot="<SlotId>"、ことばでたのむ欄 data-ask-drop、舞台 data-drop-stage（または data-testid="stage"）。
 * 上にあるあいだ、その要素に data-drop-over が付く。
 */
export { LaneStrip, AssetMenu, RemoveConfirm, type LaneStripProps } from './LaneStrip.tsx';
export { beginAssetDrag, assetDrag, isAssetDragging, shouldSwallowClick, cancelAssetDrag, type DragSource } from './drag.ts';
export { DROP_ATTR, DROP_SELECTOR, GESTURE, decide, resolveDrop } from './gesture.ts';
export { afterUse, dropShape, dropWidth, visibleCentre, freeSpot, placeOnSheet, placeDropped, swapAsset, assignSlot, askAboutAsset, finishAsset, focusAsk, removeAsset, undoPlaced, ABOUT_LABEL } from './actions.ts';
export { slotLabels, participantNames, type ParticipantName, isStampAsset, ownArt, usesOf, inUse, describeUses, scaleAboutCentre, rotateBy, centreSticker, findStyleCard, otherStyleArt, swapShape, aspectOf, type SlotLabel } from './model.ts';
export { usePaperThumbs, paperThumb } from './thumbs.ts';
