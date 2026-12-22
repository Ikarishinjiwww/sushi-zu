/**
 * src/store の入口。画面（src/app など）はここから import する。
 *   import { openRoom, createAdapter, parseLink, inviteUrl, getUid } from '../store/index.ts'
 */
export { openRoom, createAdapter, defaultDesign, storedDesign } from './room.ts';
export type { RoomStoreX } from './room.ts';
export { parseLink, formatLink, inviteUrl, encodeFirebase } from './link.ts';
export { newKey, sealPack, openPack } from './seal.ts';
export { getUid, newUid, loadProfile, saveProfile } from './identity.ts';
export { LocalAdapter, MemoryHub } from './adapters/local.ts';
export { FirebaseAdapter } from './adapters/firebase.ts';
export type { SyncAdapterX } from './adapters/types.ts';
export { pushId } from './pushid.ts';
export { lookHistoryLabel, lookHistoryKind } from './lookLabel.ts';
export type { LookWhat } from './lookLabel.ts';
export { isQuietArt } from './artLabel.ts';
