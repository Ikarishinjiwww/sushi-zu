/**
 * 同期の確認ページ（demo/sync.html）。見た目にはこだわらない。
 *   #r=… が無ければ単機モードの部屋を作り、# を書きかえる。
 *   ?as=<uid>   この uid で入る（同じブラウザで別の人のふりをする。e2e 用）
 *   ?create=1   # の部屋がまだ無ければ作る（Firebase の部屋を e2e で作るとき）
 * e2e のために window.__store と window.__state() を置く。
 */
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { MISSIONS, newRoomId } from '../contracts/room.ts';
import type { RoomLink } from '../contracts/store.ts';
import { LAYOUT_PRESETS } from '../presets/layouts.ts';
import { THEMES } from '../presets/themes.ts';
import { getUid } from './identity.ts';
import { formatLink, parseLink } from './link.ts';
import { createAdapter, defaultDesign, openRoom } from './room.ts';
import type { RoomStoreX } from './room.ts';
import { tinyImages } from './testkit.ts';

const q = new URLSearchParams(location.search);
let link: RoomLink | null = parseLink(location.hash);
let create = q.get('create') === '1';
if (!link) {
  link = { roomId: newRoomId(), firebase: null, key: null, mode: null };
  history.replaceState(null, '', `${location.pathname}${location.search}#${formatLink(link)}`);
  create = true;
}
const asUid = q.get('as');
const uid = asUid && /^[a-z][a-z0-9]{15}$/.test(asUid) ? asUid : getUid();

const store: RoomStoreX = openRoom({ adapter: createAdapter(link), roomId: link.roomId, uid, create: create ? { design: defaultDesign() } : undefined });

function state() {
  const d = store.design.value;
  return {
    uid,
    status: store.status.value,
    phase: store.phase.value,
    isHost: store.isHost.value,
    canEdit: store.canEdit.value,
    mission: store.meta.value?.mission ?? null,
    members: store.members.value.map((m) => ({ uid: m.uid, name: m.name, avatar: m.avatar })),
    cursors: Object.keys(store.cursors.value),
    locks: Object.fromEntries(Object.entries(store.locks.value).map(([k, v]) => [k, v.uid])),
    design: {
      orientation: d.orientation,
      titleVariant: d.titleVariant,
      theme: d.theme.id,
      radius: d.theme.shape.radius,
      type: d.type.scale,
      slots: d.slots,
      stickers: Object.values(d.stickers).map((s) => ({ id: s.id, x: s.x, y: s.y, assetId: s.assetId })),
    },
    votes: store.votes.value,
    likes: store.likes.value,
    assets: store.assets.value.map((a) => a.id),
    history: store.history.value.map((h) => h.label),
    snapshots: store.snapshots.value.map((s) => s.name),
    requests: store.requests.value.length,
    lastError: store.lastError.value,
  };
}

declare global {
  interface Window {
    __store: RoomStoreX;
    __state: typeof state;
  }
}
window.__store = store;
window.__state = state;

let themeIx = 0;
let presetIx = 0;

function App() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const s = state();
  const firstSticker = s.design.stickers[0]?.id;
  const act = (label: string, id: string, fn: () => unknown) => (
    <button data-act={id} onClick={() => void fn()}>
      {label}
    </button>
  );
  const nextMission = MISSIONS[(MISSIONS.findIndex((m) => m.id === s.mission) + 1) % MISSIONS.length].id;
  return (
    <div>
      <div class="row">
        <b>部屋</b> {link!.roomId} {link!.firebase ? '(Firebase)' : '(単機)'} / <b>状態</b> <span data-k="status">{s.status}</span> /{' '}
        <span data-k="phase">{s.phase}</span> / {s.isHost ? 'ホスト' : 'ゲスト'} / 編集{s.canEdit ? 'できる' : 'できない'}
      </div>
      <div class="row">
        <b>ミッション</b> {s.mission} / <b>人</b> {s.members.map((m) => `${m.name}(${m.avatar})`).join(', ') || '—'}
      </div>
      <div class="row">
        {act('入る', 'join', () => store.join({ name: `人${uid.slice(0, 3)}`, avatar: 'maguro', device: 'pc' }))}
        {act('抜ける', 'leave', () => store.leave())}
        {act('ふんいき次', 'theme', () => store.applyTheme(THEMES[(themeIx = (themeIx + 1) % THEMES.length)]))}
        {act('角を丸く(つまみ)', 'radius', () => store.patchTheme({ shape: { radius: (s.design.radius + 7) % 40 } }))}
        {act('ならべ方次', 'preset', () => store.applyPreset(LAYOUT_PRESETS[(presetIx = (presetIx + 1) % LAYOUT_PRESETS.length)]))}
        {act('題目: 語り', 'title', () => store.setTitleVariant('katari'))}
        {act('文字 大', 'type', () => store.setTypeScale(1.1))}
        {act('絵を入れる', 'asset', () => store.addAsset({ kind: 'drawing', label: 'てすと', mock: false }, tinyImages()))}
        {act('絵を置く', 'sticker', () => s.assets[0] && store.addSticker({ assetId: s.assets[0], anchor: 'page', x: 200, y: 200, w: 300 }))}
        {act('絵を動かす', 'move', () => firstSticker && store.updateSticker(firstSticker, { x: (s.design.stickers[0].x + 100) % 3000 }))}
        {act('ふんいきをつかむ', 'lock', () => store.lock('theme'))}
        {act('はなす', 'unlock', () => store.unlock('theme'))}
        {act('題目に投票', 'vote', () => store.vote('title', 'katari'))}
        {act('いいね', 'like', () => store.toggleLike('noren'))}
        {act('もどす', 'undo', () => store.undo())}
        {act('のこす', 'snap', () => store.saveSnapshot('てすと'))}
        {act('次のミッション', 'mission', () => store.setMission(nextMission))}
        {act('たのむ', 'request', () => store.request('あかるく', 'theme'))}
        {act('カーソル', 'cursor', () => store.moveCursor(Math.random() * 3000, Math.random() * 2000))}
      </div>
      <pre data-k="state">{JSON.stringify(s, null, 1)}</pre>
    </div>
  );
}

render(<App />, document.getElementById('app')!);
