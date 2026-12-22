/**
 * レーン（絵の置き場）。キットの Lane の上に、指・マウス・ペンで引っぱれる動きと、タップのメニューをのせる。
 *
 *   <LaneStrip ctx={ctx} onAdd={() => …} />
 *
 * - 新しい順。新しく来た絵は、すべって入ってくる。見本は、いまのポスターの紙の上にのせた形。
 * - 押して動かすと持ち上がる（マウスは 5px、指は少し押さえるか、縦に引き出す。横に動かすとレーンがスクロールする）。
 * - タップ（動かさずに離す）で、小さなメニュー: ポスターに置く・場所に使う・しあげる・ことばで直す・名前を変える・けす
 */
import { useComputed } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { AppContext } from '../../contracts/app.ts';
import type { AssetMeta } from '../../contracts/assets.ts';
import type { SlotId } from '../../contracts/design.ts';
import { Avatar, Button, Dialog, Icon, Lane, Popover, TextField, countChars, type Box, type IconName, type LaneItem } from '../../ui/index.ts';
import { askOffReason } from '../ask/offReason.ts';
import type { AppContextX } from '../context.ts';
import { askAboutAsset, assignSlot, finishAsset, placeOnSheet, removeAsset } from './actions.ts';
import { beginAssetDrag, shouldSwallowClick } from './drag.ts';
import { describeUses, inUse, ownArt, slotLabels, usesOf } from './model.ts';
import { usePaperThumbs } from './thumbs.ts';
import s from './lane.module.css';

export interface LaneStripProps {
  ctx: AppContext;
  /** レーンの先頭の「足す」お皿 */
  onAdd?: () => void;
  addLabel?: string;
}

const FRESH_MS = 2400;
/** 場所の並び: 目立つ場所から */
const SLOT_MENU: SlotId[] = ['hero', 'group', 'place:self', 'place:screen', 'place:beyond', 'participant:A', 'participant:B', 'participant:C'];

function useFresh(ids: string[]): string[] {
  const seen = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<string[]>([]);
  const key = ids.join(',');
  useEffect(() => {
    if (!seen.current) {
      seen.current = new Set(ids);
      return;
    }
    const arrived = ids.filter((id) => !seen.current!.has(id));
    for (const id of ids) seen.current.add(id);
    if (arrived.length === 0) return;
    setFresh((f) => [...f, ...arrived]);
    const t = setTimeout(() => setFresh((f) => f.filter((x) => !arrived.includes(x))), FRESH_MS);
    return () => clearTimeout(t);
  }, [key]);
  return fresh;
}

export function LaneStrip({ ctx, onAdd, addLabel = 'イラストを追加' }: LaneStripProps) {
  const { store } = ctx;
  // スタンプの素材は出さない（一覧は、自分たちで足した絵だけ）
  const assets = ownArt(store.assets.value);
  const design = store.design.value;
  const members = store.members.value;
  const paper = design.theme.palette.paper;
  const ink = design.theme.palette.ink;
  const thumbs = usePaperThumbs(assets, paper, ink);
  const fresh = useFresh(assets.map((a) => a.id));
  const root = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ id: string; anchor: Box } | null>(null);

  const items: LaneItem[] = assets.map((a) => {
    const m = members.find((x) => x.uid === a.by);
    return { id: a.id, thumb: thumbs[a.id] ?? a.thumb, label: a.label, by: m?.avatar, byName: m?.name, placed: inUse(design, a.id) };
  });

  // キットのレーンのボタンに、どの絵かの印と、指の動きの決まりを付ける
  useLayoutEffect(() => {
    const lane = root.current?.querySelector('[data-testid="lane"]');
    if (!lane) return;
    const btns = Array.from(lane.querySelectorAll<HTMLButtonElement>('button'));
    const offset = onAdd ? 1 : 0;
    items.forEach((it, i) => {
      const b = btns[i + offset];
      if (!b) return;
      if (b.getAttribute('data-asset-id') !== it.id) b.setAttribute('data-asset-id', it.id);
      // 横はレーンのスクロール、縦は引き出し（ページの縦スクロールにしない）
      b.style.touchAction = 'pan-x';
      b.style.setProperty('-webkit-touch-callout', 'none');
      b.style.userSelect = 'none';
      b.style.setProperty('-webkit-user-select', 'none');
    });
  });

  // 消えた絵のメニューは閉じる
  useEffect(() => {
    if (menu && !assets.some((a) => a.id === menu.id)) setMenu(null);
  }, [assets, menu]);

  const onPointerDown = (e: PointerEvent) => {
    const el = (e.target as Element | null)?.closest<HTMLElement>('[data-asset-id]');
    if (!el) return;
    const id = el.getAttribute('data-asset-id')!;
    const a = assets.find((x) => x.id === id);
    if (!a) return;
    beginAssetDrag(e, { ctx, assetId: id, thumb: thumbs[id] ?? a.thumb, label: a.label, el });
  };

  const openMenu = (id: string) => {
    const el = root.current?.querySelector<HTMLElement>(`[data-asset-id="${CSS.escape(id)}"]`);
    const r = el?.getBoundingClientRect();
    if (!r) return;
    setMenu({ id, anchor: { x: r.left, y: r.top, w: r.width, h: r.height } });
  };

  return (
    <div
      ref={root}
      class={s.strip}
      data-testid="lane-strip"
      onPointerDown={onPointerDown}
      onDragStartCapture={(e) => e.preventDefault()}
      onClickCapture={(e) => {
        if (shouldSwallowClick()) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <Lane items={items} onPick={openMenu} onAdd={onAdd} addLabel={addLabel} freshIds={fresh} />
      {menu && <AssetMenu ctx={ctx} assetId={menu.id} anchor={menu.anchor} onClose={() => setMenu(null)} />}
    </div>
  );
}

// ───── タップのメニュー ─────

interface Row {
  icon: IconName;
  label: string;
  run: () => void;
  testid: string;
  danger?: boolean;
  more?: boolean;
  disabled?: boolean;
}

export function AssetMenu({ ctx, assetId, anchor, onClose }: { ctx: AppContext; assetId: string; anchor: Box; onClose: () => void }) {
  const { store } = ctx;
  const a = store.assets.value.find((x) => x.id === assetId) ?? null;
  const [view, setView] = useState<'main' | 'slots' | 'rename'>('main');
  const [confirm, setConfirm] = useState(false);
  const canEdit = store.canEdit.value;
  const member = a ? store.members.value.find((m) => m.uid === a.by) : null;
  if (!a) return null;

  // 清書とリクエストは、ホストが受け付けているときだけ（理由は、一覧の下に 1 行）
  const off = askOffReason(ctx as AppContextX);
  const rows: Row[] = [
    { icon: 'image', label: 'ポスターに置く', testid: 'menu-place', disabled: !canEdit, run: () => (placeOnSheet(ctx, a.id), onClose()) },
    { icon: 'people', label: '決まった場所に入れる', testid: 'menu-slots', more: true, disabled: !canEdit, run: () => setView('slots') },
    { icon: 'pencil', label: '清書する', testid: 'menu-finish', disabled: !!off, run: () => (finishAsset(ctx, a.id), onClose()) },
    { icon: 'ask', label: '言葉でリクエスト', testid: 'menu-ask', disabled: !!off, run: () => (askAboutAsset(ctx, a.id, a.label), onClose()) },
    { icon: 'sheet', label: '名前を変更', testid: 'menu-rename', run: () => setView('rename') },
    { icon: 'close', label: '削除', testid: 'menu-remove', danger: true, disabled: !canEdit, run: () => setConfirm(true) },
  ];

  return (
    <>
      <Popover open={!confirm} anchor={anchor} onClose={onClose} label={`「${a.label}」のメニュー`} prefer={['left', 'bottom', 'top', 'right']} width={252} autoFocus data-testid="asset-menu">
        <div class={s.menu}>
        <div class={s.menuHead}>
          <span class={s.menuThumb} style={{ background: store.design.value.theme.palette.paper }}>
            <img src={a.thumb} alt="" />
          </span>
          <span class={s.menuTitle}>
            <b>{a.label}</b>
            {member && (
              <span class={s.menuWho}>
                <Avatar kind={member.avatar} name={member.name} size={18} />
                {member.name}
              </span>
            )}
          </span>
        </div>
        {view === 'main' && (
          <ul class={s.menuList} role="menu">
            {rows.map((r) => (
              <li role="none">
                <button type="button" role="menuitem" class={s.menuRow} data-danger={r.danger ? 'true' : undefined} disabled={r.disabled} onClick={r.run} data-testid={r.testid} data-autofocus={r.testid === 'menu-place' ? '' : undefined}>
                  <Icon name={r.icon} size={18} />
                  <span class={s.rowText}>{r.label}</span>
                  {r.more && <Icon name="chevronRight" size={16} />}
                </button>
              </li>
            ))}
          </ul>
        )}
        {view === 'main' && off && <p class={s.menuNote}>清書・リクエスト：{off.text}</p>}
        {view === 'slots' && <SlotPicker ctx={ctx} asset={a} onBack={() => setView('main')} onDone={onClose} />}
        {view === 'rename' && <Rename ctx={ctx} asset={a} onBack={() => setView('main')} onDone={onClose} />}
        </div>
      </Popover>
      {confirm && <RemoveConfirm ctx={ctx} asset={a} onClose={() => (setConfirm(false), onClose())} />}
    </>
  );
}

function SlotPicker({ ctx, asset, onBack, onDone }: { ctx: AppContext; asset: AssetMeta; onBack: () => void; onDone: () => void }) {
  const labels = useComputed(() => slotLabels(ctx.packs.pack.value, ctx.store.design.value)).value;
  const slots = ctx.store.design.value.slots;
  return (
    <div class={s.sub}>
      <button type="button" class={s.back} onClick={onBack} data-autofocus="">
        <Icon name="chevronLeft" size={16} />
        どの場所に置きますか？
      </button>
      <ul class={s.menuList} role="menu">
        {SLOT_MENU.filter((id) => !labels[id].none).map((id) => {
          const here = slots[id] === asset.id;
          const taken = !!slots[id] && !here;
          return (
            <li role="none">
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={here ? 'true' : 'false'}
                class={s.menuRow}
                data-testid={`menu-slot-${id}`}
                onClick={() => {
                  if (assignSlot(ctx, id, here ? null : asset.id)) onDone();
                }}
              >
                <span class={s.slotDot} data-on={here ? 'true' : undefined}>
                  {here && <Icon name="check" size={12} stroke={3} />}
                </span>
                <span class={s.slotText}>
                  {labels[id].label}
                  <small>{here ? '使用中。もう一度クリックすると外れます' : taken ? `${labels[id].sub}（今のイラストと入れ替わります）` : labels[id].sub}</small>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Rename({ ctx, asset, onBack, onDone }: { ctx: AppContext; asset: AssetMeta; onBack: () => void; onDone: () => void }) {
  const [v, setV] = useState(asset.label);
  const n = countChars(v.trim());
  const ok = n > 0 && n <= 12;
  const save = () => {
    if (!ok) return;
    ctx.store.renameAsset(asset.id, v.trim());
    onDone();
  };
  return (
    <div class={s.sub}>
      <button type="button" class={s.back} onClick={onBack}>
        <Icon name="chevronLeft" size={16} />
        名前を変更
      </button>
      <TextField label="イラストの名前" hideLabel value={v} onInput={setV} max={12} onEnter={save} enterKeyHint="done" autoFocus data-testid="rename-input" />
      <div class={s.subActions}>
        <Button size="sm" variant="primary" disabled={!ok} onClick={save} data-testid="rename-save">
          変更する
        </Button>
      </div>
    </div>
  );
}

export function RemoveConfirm({ ctx, asset, onClose }: { ctx: AppContext; asset: AssetMeta; onClose: () => void }) {
  const uses = usesOf(ctx.store.design.peek(), asset.id);
  const text = describeUses(uses, slotLabels(ctx.packs.pack.peek(), ctx.store.design.peek()));
  return (
    <Dialog
      open
      onClose={onClose}
      title={`「${asset.label}」を削除しますか？`}
      text={text ?? 'イラスト一覧から削除されます。全員の画面からも削除されます'}
      actions={
        <>
          <Button variant="quiet" onClick={onClose}>
            キャンセル
          </Button>
          <Button
            variant="danger"
            icon="close"
            onClick={() => {
              removeAsset(ctx, asset.id);
              onClose();
            }}
            data-testid="remove-confirm"
          >
            削除
          </Button>
        </>
      }
    />
  );
}
