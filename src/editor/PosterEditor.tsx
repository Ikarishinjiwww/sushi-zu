/**
 * 編集の舞台（PosterEditor）。親いっぱいに広がり、ポスターを拡大・移動して見せ、その上で手を動かす。
 *   <PosterEditor ref={handleRef} store={store} pack={packs.pack} tool="layout" … />
 * 頭脳は controller.ts。ここは描くだけ。
 */
import { useComputed } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import type { Ref } from 'preact';
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import type { AssetMeta } from '../contracts/assets.ts';
import type { BlockId, ContentPack, Rect } from '../contracts/content.ts';
import type { DesignState, SlotId } from '../contracts/design.ts';
import { PART_NAMES } from '../contracts/poster.ts';
import type { PosterAssets, PosterEditorHandle, PosterEditorProps } from '../contracts/poster.ts';

import type { RoomStore } from '../contracts/store.ts';
import type { Member } from '../contracts/room.ts';
import { Poster } from '../poster/index.ts';
import type { PosterInternalProps } from '../poster/index.ts';
import { Avatar, Icon, SUSHI_COLORS, SushiCursor, type IconName } from '../ui/index.ts';
import { createController, rotateHandle } from './controller.ts';
import { placeSpillTag } from './spill.ts';
import { shapeKey } from './tree.ts';
import type { Controller } from './controller.ts';
import type { View } from './view.ts';
import s from './editor.module.css';

/** 選んだイラストのそばの帯に、外から足すボタン（清書する・言葉で修正 など）。帯の左に、この順で並ぶ */
/**
 * 選んだイラストのそばの帯を、舞台の見えている範囲（右の縦の帯の左まで）からはみ出させない。
 * 用紙の右はし・左はしに置いたイラストでも「外す」まで見えるように、はみ出す分だけ横に寄せる。
 */
function keepToolsInside(el: HTMLDivElement | null): void {
  if (!el) return;
  requestAnimationFrame(() => {
    try {
      const host = el.offsetParent as HTMLElement | null;
      if (!host) return;
      el.style.marginLeft = '0px';
      const r = el.getBoundingClientRect();
      const hr = host.getBoundingClientRect();
      const rail = parseFloat(getComputedStyle(el).getPropertyValue('--ui-stage-rail')) || 0;
      const left = hr.left + 8;
      const right = hr.right - rail - 8;
      let shift = 0;
      if (r.right > right) shift = right - r.right;
      if (r.left + shift < left) shift = left - r.left;
      if (shift !== 0) el.style.marginLeft = `${Math.round(shift)}px`;
    } catch {
      /* 測れないときは、そのまま */
    }
  });
}

export interface StickerToolItem {
  id: string;
  label: string;
  icon?: IconName;
  onClick: () => void;
}

export type PosterEditorAllProps = PosterEditorProps & {
  ref?: Ref<PosterEditorHandle>;
  /** 選んでいるイラスト（ステッカーの id）に出す、足しのボタン。無ければ「文字の後ろへ」「外す」だけ */
  stickerTools?: (stickerId: string) => readonly StickerToolItem[];
};

export function PosterEditor(props: PosterEditorAllProps) {
  const propsRef = useRef(props);
  propsRef.current = props;
  const ctrl = useMemo(() => createController(() => propsRef.current), []);
  // props を signal に移す（描いたあと、画面に出る前）
  useLayoutEffect(() => ctrl.sync(props));
  const stage = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const slot = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!stage.current || !world.current || !slot.current) return;
    return ctrl.attach(stage.current, world.current, slot.current);
  }, [ctrl]);

  useImperativeHandle(props.ref, () => ctrl.handle, [ctrl]);

  return (
    <div ref={stage} class={s.stage} tabIndex={0} role="application" aria-label="ポスター" aria-roledescription="編集エリア" data-editor-stage="" data-tool={props.tool}>
      <div class={s.shadow} aria-hidden="true" />
      <div ref={world} class={s.world}>
        <div ref={slot} class={`ui-poster-slot ${s.slot}`} style={{ pointerEvents: 'none' }}>
          <PosterLayer ctrl={ctrl} store={props.store} pack={props.pack} />
        </div>
      </div>
      <div class={s.edge} aria-hidden="true" />
      <Overlay ctrl={ctrl} store={props.store} extraTools={props.stickerTools} onBlockStyle={props.onBlockStyle} onSlotPick={props.onSlotPick} onAsk={props.onAsk} />
      <Cursors ctrl={ctrl} store={props.store} />
    </div>
  );
}

// ───────────── ポスター ─────────────

function PosterLayer({ ctrl, store, pack }: { ctrl: Controller; store: RoomStore; pack: ReadonlySignal<ContentPack> }) {
  const design = ctrl.renderDesign.value;
  const p = pack.value;
  const assets = useAssets(store, ctrl);
  const key = `${design.orientation}|${design.flags.anata}|${JSON.stringify(design.layout)}`;
  // 形（ならびの順と入れ子）が変わったときだけすべらせる。幅の比だけの変化（境目）は、そのまま追う
  const shape = `${design.orientation}|${design.flags.anata}|${shapeKey(design.layout)}`;
  const prev = useRef<string | null>(null);
  useLayoutEffect(() => {
    const before = prev.current;
    prev.current = shape;
    const sameOrient = before !== null && before.split('|')[0] === design.orientation;
    ctrl.flip(before !== null && before !== shape && sameOrient);
  }, [key]);
  // 自分が境目を引いているあいだは、はばだけの変化で 1 行に収める処理をやり直さない（離したときに 1 回）
  const transientLayout = ctrl.divider.value !== null;
  const posterProps = { pack: p, design, assets, mode: 'screen' as const, onMetrics: ctrl.onMetrics, transientLayout } as PosterInternalProps;
  return <Poster {...posterProps} />;
}

/** ポスターに渡す絵の口。使っている絵の画像が変わったときだけ作りなおす（ドラッグのたびには作らない） */
function useAssets(store: RoomStore, ctrl: Controller): PosterAssets {
  const ids = useComputed(() => {
    const d: DesignState = store.design.value;
    const r: DesignState = ctrl.renderDesign.value;
    const set = new Set<string>();
    for (const st of Object.values(d.stickers)) set.add(st.assetId);
    for (const v of Object.values(r.slots)) if (v) set.add(v);
    return [...set].sort().join('\n');
  });
  const list = ids.value ? ids.value.split('\n') : [];
  const metas: AssetMeta[] = store.assets.value;
  const srcs = list.map((id) => store.assetSrc(id).value);
  const ref = useRef<{ list: string[]; srcs: (string | null)[]; metas: AssetMeta[]; assets: PosterAssets } | null>(null);
  const cur = ref.current;
  const same = cur && cur.metas === metas && cur.list.length === list.length && cur.list.every((x, i) => x === list[i] && cur.srcs[i] === srcs[i]);
  if (!same) {
    const src = new Map(list.map((id, i) => [id, srcs[i]]));
    const meta = new Map(metas.map((m) => [m.id, m]));
    ref.current = {
      list,
      srcs,
      metas,
      assets: {
        src: (id) => src.get(id) ?? null,
        meta: (id) => meta.get(id) ?? null,
      },
    };
  }
  return ref.current!.assets;
}

// ───────────── 上に重ねる印 ─────────────

const scr = (v: View, r: Rect) => ({ left: v.tx + r.x * v.s, top: v.ty + r.y * v.s, width: r.w * v.s, height: r.h * v.s });
const px = (n: number) => `${Math.round(n * 10) / 10}px`;
const boxStyle = (b: { left: number; top: number; width: number; height: number }) => ({ left: px(b.left), top: px(b.top), width: px(b.width), height: px(b.height) });

function Overlay({
  ctrl,
  store,
  extraTools,
  onBlockStyle,
  onSlotPick,
  onAsk,
}: {
  ctrl: Controller;
  store: RoomStore;
  extraTools?: PosterEditorAllProps['stickerTools'];
  onBlockStyle?: (b: BlockId) => void;
  onSlotPick?: (slot: SlotId) => void;
  onAsk?: PosterEditorProps['onAsk'];
}) {
  const v = ctrl.view.value;
  const m = ctrl.metrics.value;
  const tool = ctrl.tool.value;
  const editable = ctrl.editable.value;
  const sheet = ctrl.sheet.value;
  const sheetS = { left: v.tx, top: v.ty, width: sheet.w * v.s, height: sheet.h * v.s };
  const cm = ctrl.overflowCm(m);
  return (
    <div class={s.overlay} data-ed-overlay="">
      {cm > 0 && m ? (
        <>
          <div class={s.spillLine} style={{ left: px(sheetS.left), top: px(sheetS.top + sheetS.height), width: px(sheetS.width) }} />
          <SpillTag cm={cm} left={sheetS.left + sheetS.width / 2} top={sheetS.top + sheetS.height + 10} />
        </>
      ) : null}
      {tool === 'layout' && editable ? <LayoutLayer ctrl={ctrl} store={store} v={v} /> : null}
      {tool === 'style' ? <StyleLayer ctrl={ctrl} v={v} /> : null}
      {ctrl.isFree(tool) && editable ? <BlockLayer ctrl={ctrl} v={v} onBlockStyle={onBlockStyle} onAsk={onAsk} /> : null}
      {(ctrl.slotHints.value || ctrl.affordances.value || ctrl.dragging.value) && editable && tool !== 'view' ? (
        <SlotHintLayer ctrl={ctrl} v={v} onSlotPick={onSlotPick} label={ctrl.affordances.value} />
      ) : null}
      <StickerLayer ctrl={ctrl} store={store} v={v} active={(tool === 'stickers' || ctrl.isFree(tool)) && editable} extraTools={extraTools} onAsk={onAsk} />
      {ctrl.affordances.value && tool !== 'view' ? <AffordLayer ctrl={ctrl} store={store} v={v} /> : null}
      <DemoLayer ctrl={ctrl} v={v} />
      <DropGhostView ctrl={ctrl} />
      <DistanceCaption ctrl={ctrl} />
      <NoticeView ctrl={ctrl} />
    </div>
  );
}

/**
 * はみ出しの札。紙の下のふちのまんなかに出す。ためしの帯・左下のお知らせ・右下の見え方の道具と重なるときは、
 * それより上へずらす（./spill.ts）。浮いている部品は出たり消えたりするので、変わるたびに測りなおす。
 */
function SpillTag({ cm, left, top }: { cm: number; left: number; top: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const shift = useRef({ dx: 0, dy: 0 });
  useLayoutEffect(() => {
    const tag = ref.current;
    const root = tag?.closest('[data-ui-stage]');
    if (!tag || !root) return;
    const dock = root.querySelector<HTMLElement>('[data-ui-dock]');
    let raf = 0;
    const place = () => {
      raf = 0;
      if (!tag.isConnected) return;
      // ずらす前の四角。offset* は transform（ずらし・動きの途中）に左右されない
      const parent = (tag.offsetParent as HTMLElement | null)?.getBoundingClientRect() ?? { left: 0, top: 0 };
      const w = tag.offsetWidth;
      const base = { left: parent.left + tag.offsetLeft - w / 2, top: parent.top + tag.offsetTop, width: w, height: tag.offsetHeight };
      const obstacles: HTMLElement[] = dock
        ? [
            ...([...dock.children] as HTMLElement[]).filter((c) => !c.hasAttribute('data-ui-notices')),
            ...dock.querySelectorAll<HTMLElement>('[data-ui-notices] [data-testid=toasts] > *'),
          ]
        : [];
      const b = root.getBoundingClientRect();
      const next = placeSpillTag(
        base,
        obstacles.map((o) => o.getBoundingClientRect()),
        { left: b.left, top: b.top, width: b.width, height: b.height },
      );
      if (next.dx === shift.current.dx && next.dy === shift.current.dy) return;
      shift.current = next;
      tag.style.setProperty('--ed-spill-dx', `${next.dx}px`);
      tag.style.setProperty('--ed-spill-dy', `${next.dy}px`);
      tag.dataset.lifted = next.dy < 0 ? '1' : '0';
    };
    const later = () => {
      if (!raf) raf = requestAnimationFrame(place);
    };
    place();
    const mo = typeof MutationObserver !== 'undefined' && dock ? new MutationObserver(later) : null;
    mo?.observe(dock!, { childList: true, subtree: true });
    const ro = typeof ResizeObserver !== 'undefined' && dock ? new ResizeObserver(later) : null;
    ro?.observe(dock!);
    // お知らせは出てくるときに動く。動き終わった位置で測りなおす
    dock?.addEventListener('animationend', later);
    dock?.addEventListener('transitionend', later);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      mo?.disconnect();
      ro?.disconnect();
      dock?.removeEventListener('animationend', later);
      dock?.removeEventListener('transitionend', later);
    };
  }, [left, top, cm]);
  return (
    <div ref={ref} class={s.spillTag} data-ed-spill={String(cm)} style={{ left: px(left), top: px(top) }}>
      <Icon name="alert" size={16} />
      用紙から{cm.toFixed(1)}cmはみ出しています
    </div>
  );
}

function LayoutLayer({ ctrl, store, v }: { ctrl: Controller; store: RoomStore; v: View }) {
  const m = ctrl.metrics.value;
  const hover = ctrl.hover.value;
  const drag = ctrl.blockDrag.value;
  const dv = ctrl.divider.value;
  const touchBlock = ctrl.touchBlock.value;
  const owner = ctrl.layoutOwner.value;
  if (!m) return null;
  const sheet = ctrl.sheet.value;
  const out: preact.ComponentChildren[] = [];

  if (owner) {
    const mem = ctrl.memberOf(owner);
    out.push(
      <div key="lock" class={s.lockPill} data-ed-lock="layout" data-owner={owner} style={{ left: px(v.tx + (sheet.w * v.s) / 2), top: px(v.ty >= 52 ? v.ty - 44 : Math.max(8, v.ty + 10)) }}>
        <Avatar kind={mem?.avatar ?? 'maguro'} name={mem?.name} size={28} />
        {mem?.name ? `${mem.name}さん` : 'ほかのメンバー'}が並べ替え中
      </div>,
    );
    return <>{out}</>;
  }

  // 境目（いつもうすく見せる。指でも見つけられるように）
  if (!drag) {
    for (const [id, sp] of Object.entries(m.splits)) {
      if (sp.dir !== 'row' || sp.children.length < 2) continue;
      for (let i = 0; i < sp.children.length - 1; i += 1) {
        const a = sp.children[i];
        const b = sp.children[i + 1];
        const cx = v.tx + ((a.x + a.w + b.x) / 2) * v.s;
        const top = v.ty + sp.rect.y * v.s;
        const h = sp.rect.h * v.s;
        const on = (hover?.kind === 'divider' && hover.split === id && hover.gap === i) || (dv?.split === id && dv.gap === i);
        const limit = dv?.split === id && dv.gap === i && dv.atLimit;
        const pillH = Math.max(18, Math.min(56, h * 0.3));
        if (on) out.push(<div key={`dl-${id}-${i}`} class={`${s.dividerLine} ${limit ? s.dividerLineLimit : ''}`} style={{ left: px(cx), top: px(top), height: px(h) }} />);
        out.push(
          <div
            key={`d-${id}-${i}`}
            class={`${s.divider} ${on ? s.dividerOn : ''} ${limit ? s.dividerLimit : ''}`}
            data-ed-divider={`${id}:${i}`}
            data-limit={limit ? '1' : undefined}
            style={{ left: px(cx), top: px(top + h / 2), height: px(pillH) }}
          />,
        );
      }
    }
  }

  // ふれているブロック
  const hb = drag ? null : hover?.kind === 'block' ? hover.block : touchBlock;
  if (hb && m.blocks[hb] && !dv) {
    const r = scr(v, m.blocks[hb]!);
    const g = ctrl.gripCenter(hb);
    out.push(<div key="hb" class={`${s.blockHover} ${touchBlock === hb ? s.blockTouch : ''}`} data-ed-hover={hb} style={boxStyle(r)} />);
    if (g) {
      out.push(
        <div key="grip" class={s.grip} data-ed-grip={hb} style={{ left: px(g.x), top: px(g.y) }}>
          <Icon name="grip" size={16} />
          {touchBlock === hb ? '長押しで移動' : null}
        </div>,
      );
    }
  }

  if (drag) out.push(...dragMarks(drag, v));
  void store;
  return <>{out}</>;
}

/** ブロックを動かしている途中の印（落としたらこうなる・置ける場所・ゴーストの輪） */
function dragMarks(drag: NonNullable<Controller['blockDrag']['value']>, v: View): preact.ComponentChildren[] {
  const out: preact.ComponentChildren[] = [];
  {
    if (drag.preview) {
      for (const [b, r] of Object.entries(drag.preview) as [BlockId, Rect][]) {
        out.push(<div key={`p-${b}`} class={`${s.preview} ${b === drag.block ? s.previewMe : ''}`} data-ed-preview={b} style={boxStyle(scr(v, r))} />);
      }
    }
    for (const n of drag.near) {
      const b = n.bar;
      const vert = Math.abs(b.x1 - b.x2) < 0.5;
      const t = 3;
      const st = vert
        ? { left: px(b.x1 - t / 2), top: px(Math.min(b.y1, b.y2)), width: px(t), height: px(Math.abs(b.y2 - b.y1)) }
        : { left: px(Math.min(b.x1, b.x2)), top: px(b.y1 - t / 2), width: px(Math.abs(b.x2 - b.x1)), height: px(t) };
      out.push(<div key={`n-${n.key}`} class={s.near} data-ed-near={n.key} style={st} />);
    }
    if (drag.zone) {
      const b = drag.zone.bar;
      const vert = Math.abs(b.x1 - b.x2) < 0.5;
      const t = 5;
      const st = vert
        ? { left: px(b.x1 - t / 2), top: px(Math.min(b.y1, b.y2)), width: px(t), height: px(Math.abs(b.y2 - b.y1)) }
        : { left: px(Math.min(b.x1, b.x2)), top: px(b.y1 - t / 2), width: px(Math.abs(b.x2 - b.x1)), height: px(t) };
      out.push(<div key="bar" class={`${s.bar} ${vert ? s.barV : s.barH}`} data-ed-drop={drag.zone.key} style={st} />);
    }
    if (drag.swap) {
      // まんなか = 相手のブロック全体をうすく塗って「入れ替え」
      const r = drag.swap.rect;
      out.push(<div key="swap" class={s.swapFill} data-ed-swap={drag.swap.block} style={boxStyle({ left: r.x, top: r.y, width: r.w, height: r.h })} />);
      out.push(
        <div key="swapt" class={`${s.tag} ${s.swapTag}`} style={{ left: px(r.x + r.w / 2), top: px(r.y + r.h / 2) }}>
          <Icon name="retry" size={15} />
          入れ替え
        </div>,
      );
    } else if (drag.zone) {
      const b = drag.zone.bar;
      const vert = Math.abs(b.x1 - b.x2) < 0.5;
      out.push(
        <div key="zonet" class={`${s.tag} ${s.zoneTag}`} style={{ left: px((b.x1 + b.x2) / 2), top: px((b.y1 + b.y2) / 2), transform: vert ? 'translate(8px, -50%)' : 'translate(-50%, 8px)' }}>
          ここに入る
        </div>,
      );
    }
    const g = drag.ghost;
    out.push(<div key="ring" class={`${s.ghostRing} ${drag.refused ? s.ghostNo : ''}`} style={boxStyle({ left: g.x, top: g.y, width: g.w, height: g.h })} />);
    if (drag.refused) {
      out.push(
        <div key="no" class={`${s.tag} ${s.tagDim}`} data-ed-refused="" style={{ left: px(g.x), top: px(g.y + g.h + 8) }}>
          ここには置けません
        </div>,
      );
    }
  }
  return out;
}

/**
 * 'free' / 'style' のブロックの印。のせたブロックに、うすい枠・左上の札「⠿ 方法」・左右のふちのつまみ（となりがある側だけ）・
 * 右下の角のつまみ。クリックで選んだブロックは枠が濃くなり、上に道具の帯（− 文字 10.6mm ＋・スタイル）。
 */
function BlockLayer({ ctrl, v, onBlockStyle, onAsk }: { ctrl: Controller; v: View; onBlockStyle?: (b: BlockId) => void; onAsk?: PosterEditorProps['onAsk'] }) {
  const m = ctrl.metrics.value;
  const hover = ctrl.hover.value;
  const hb = ctrl.hoverBlock.value;
  const sb = ctrl.touchBlock.value;
  const drag = ctrl.blockDrag.value;
  const dv = ctrl.divider.value;
  const sz = ctrl.sizing.value;
  const owner = ctrl.layoutOwner.value;
  void ctrl.renderDesign.value;
  if (!m) return null;
  const out: preact.ComponentChildren[] = [];
  if (drag) return <>{dragMarks(drag, v)}</>;

  // 引いている境目（幅を変えている途中）
  if (dv) {
    const sp = m.splits[dv.split];
    if (sp && sp.children[dv.gap + 1]) {
      const a = sp.children[dv.gap];
      const b = sp.children[dv.gap + 1];
      const cx = v.tx + ((a.x + a.w + b.x) / 2) * v.s;
      const top = v.ty + sp.rect.y * v.s;
      const h = sp.rect.h * v.s;
      out.push(<div key="dl" class={`${s.dividerLine} ${dv.atLimit ? s.dividerLineLimit : ''}`} style={{ left: px(cx), top: px(top), height: px(h) }} />);
      out.push(<div key="dp" class={`${s.divider} ${s.dividerOn} ${s.edgeGrip} ${dv.atLimit ? s.dividerLimit : ''}`} data-ed-divider={`${dv.split}:${dv.gap}`} style={{ left: px(cx), top: px(top + h / 2), height: px(Math.max(24, Math.min(48, h * 0.3))) }} />);
    }
    return <>{out}</>;
  }
  if (owner) {
    // ほかの人が動かしている・幅や大きさを変えている: その人の色の枠 +「みつ が大きさを変えています」
    const act = ctrl.others.value;
    const mem = ctrl.memberOf(owner);
    const verb = act?.kind === 'size' ? '大きさを変えています' : act?.kind === 'width' ? '幅を変えています' : '動かしています';
    const who = mem?.name || 'ほかのメンバー';
    if (act && m.blocks[act.block]) {
      const r = scr(v, m.blocks[act.block]!);
      const color = SUSHI_COLORS[mem?.avatar ?? 'maguro']?.bg ?? '#ff8fa3';
      out.push(<div key="of" class={s.otherFrame} data-ed-other={act.block} data-owner={owner} data-kind={act.kind} style={{ ...boxStyle(r), '--who': color }} />);
      out.push(
        <div key="ot" class={s.otherTag} data-ed-other-tag="" style={{ left: px(r.left + 6), top: px(Math.max(4, r.top - 14)), '--who': color }}>
          <Avatar kind={mem?.avatar ?? 'maguro'} name={mem?.name} size={22} />
          {who} が{verb}
        </div>,
      );
    } else {
      out.push(
        <div key="lock" class={s.lockPill} data-ed-lock="layout" data-owner={owner} style={{ left: px(v.tx + (ctrl.sheet.value.w * v.s) / 2), top: px(v.ty >= 52 ? v.ty - 44 : Math.max(8, v.ty + 10)) }}>
          <Avatar kind={mem?.avatar ?? 'maguro'} name={mem?.name} size={28} />
          {who} が{verb}
        </div>,
      );
    }
    return <>{out}</>;
  }

  const show: BlockId[] = [];
  if (sb && m.blocks[sb]) show.push(sb);
  if (hb && hb !== sb && m.blocks[hb]) show.push(hb);
  for (const b of show) {
    const r = scr(v, m.blocks[b]!);
    const selected = b === sb;
    const sizingMe = sz?.block === b;
    out.push(<div key={`f-${b}`} class={`${s.blockHover} ${selected ? s.blockTouch : ''}`} data-ed-hover={b} data-ed-selected={selected ? '1' : undefined} style={boxStyle(r)} />);
    if (sizingMe) continue;
    // 左上の札（つかむ所）
    const t = ctrl.tagRect(b);
    if (t) {
      const on = hover?.kind === 'tag' && hover.block === b;
      out.push(
        <div key={`t-${b}`} class={`${s.blockTag} ${on ? s.blockTagOn : ''} ${selected ? s.blockTagSel : ''}`} data-ed-tag={b} style={{ left: px(t.x), top: px(t.y), width: px(t.w), height: px(t.h) }}>
          <Icon name="grip" size={14} />
          {ctrl.blockName(b)}
        </div>,
      );
    }
    // 左右のふち（となりがある側だけ）
    const e = ctrl.edgesOf(b);
    for (const [side, g] of [['l', e.left], ['r', e.right]] as const) {
      if (!g) continue;
      const sp = m.splits[g.split];
      if (!sp || !sp.children[g.gap + 1]) continue;
      const a = sp.children[g.gap];
      const c = sp.children[g.gap + 1];
      const cx = v.tx + ((a.x + a.w + c.x) / 2) * v.s;
      const on = hover?.kind === 'divider' && hover.split === g.split && hover.gap === g.gap;
      const hh = Math.max(24, Math.min(48, r.height * 0.3));
      out.push(<div key={`e-${b}-${side}`} class={`${s.divider} ${s.edgeGrip} ${on ? s.dividerOn : ''}`} data-ed-edge={`${b}:${side}`} style={{ left: px(cx), top: px(r.top + r.height / 2), height: px(hh) }} />);
    }
    // 右下の角
    const cp = ctrl.cornerPt(b);
    if (cp) {
      const on = hover?.kind === 'corner' && hover.block === b;
      out.push(<div key={`c-${b}`} class={`${s.corner} ${on ? s.cornerOn : ''}`} data-ed-corner={b} style={{ left: px(cp.x), top: px(cp.y) }} />);
    }
  }

  // 大きさを変えている途中の札
  if (sz && m.blocks[sz.block]) {
    const cp = ctrl.cornerPt(sz.block);
    const r = scr(v, m.blocks[sz.block]!);
    out.push(<div key="szc" class={`${s.corner} ${s.cornerOn}`} style={{ left: px(r.left + r.width), top: px(r.top + r.height) }} />);
    if (cp) {
      out.push(
        <div
          key="szt"
          class={`${s.tag} ${s.sizeTag} ${sz.atLimit ? s.sizeTagLimit : ''}`}
          data-ed-sizing={sz.block}
          // 角の左上（ブロックの中）に出す。下や右は画面の外になりやすい
          style={{ left: px(Math.max(8, Math.min(ctrl.vp.value.w - 8, cp.x - 14))), top: px(Math.max(40, Math.min(ctrl.vp.value.h - 8, cp.y - 14))), transform: 'translate(-100%, -100%)' }}
        >
          {sz.text}
          {sz.atLimit === 'min' ? <span class={s.sizeTagNote}>{sz.block === 'kekka' ? 'これ以上小さくできません' : '読める大きさの下限です'}</span> : null}
          {sz.atLimit === 'max' ? <span class={s.sizeTagNote}>これ以上大きくできません</span> : null}
        </div>,
      );
    }
  }

  // 選んだブロックの道具の帯
  if (sb && m.blocks[sb] && !sz) {
    const r = scr(v, m.blocks[sb]!);
    const vp = ctrl.vp.value;
    const top = r.top - 46 >= 6 ? r.top - 46 : Math.min(vp.h - 48, r.top + 22);
    out.push(
      <div key="bt" class={`${s.tools} ${s.blockTools}`} data-ed-ui="" data-ed-blocktools={sb} style={{ left: px(r.left + r.width / 2), top: px(top) }} ref={(el) => keepToolsInside(el)}>
        <button type="button" class={s.toolBtn} data-ed-size="-" onClick={() => ctrl.stepBlockScale(sb, -1)} title={sb === 'kekka' ? '図を小さく' : '文字を小さく'} aria-label={sb === 'kekka' ? '図を小さく' : '文字を小さく'}>
          <Icon name="minus" size={16} />
        </button>
        <span class={s.toolLabel} data-ed-sizelabel="">{ctrl.sizeText(sb)}</span>
        <button type="button" class={s.toolBtn} data-ed-size="+" onClick={() => ctrl.stepBlockScale(sb, 1)} title={sb === 'kekka' ? '図を大きく' : '文字を大きく'} aria-label={sb === 'kekka' ? '図を大きく' : '文字を大きく'}>
          <Icon name="plus" size={16} />
        </button>
        {onBlockStyle ? (
          <>
            <span class={s.toolSep} aria-hidden="true" />
            <button type="button" class={s.toolBtn} data-ed-blockstyle={sb} onClick={() => onBlockStyle(sb)}>
              <Icon name="sparkle" size={16} />
              スタイル
            </button>
          </>
        ) : null}
        {onAsk ? (
          <>
            <span class={s.toolSep} aria-hidden="true" />
            <button type="button" class={s.toolBtn} data-ed-ask={sb} onClick={() => onAsk({ block: sb, label: `「${ctrl.blockName(sb)}」について` })}>
              <Icon name="ask" size={16} />
              言葉で変える
            </button>
          </>
        ) : null}
      </div>,
    );
  }
  return <>{out}</>;
}

function StickerLayer({
  ctrl,
  store,
  v,
  active,
  extraTools,
  onAsk,
}: {
  ctrl: Controller;
  store: RoomStore;
  v: View;
  active: boolean;
  extraTools?: PosterEditorAllProps['stickerTools'];
  onAsk?: PosterEditorProps['onAsk'];
}) {
  const d = store.design.value;
  const locks = store.locks.value;
  const lifted = ctrl.lifted.value;
  const sel = active ? ctrl.selected.value : null;
  const hover = active ? ctrl.hover.value : null;
  const out: preact.ComponentChildren[] = [];
  // ほかの人がつかんでいる絵（どの道具でも見せる）
  for (const [id, l] of Object.entries(locks)) {
    if (id === 'layout' || id === 'theme') continue;
    const st = d.stickers[id];
    if (!st) continue;
    if (l.uid === store.uid) {
      // 自分の uid のロック: このタブのものなら何も出さない。同じ人の別の窓（タブ）が持っていれば、そう言う（ほかの人のすしは出さない）
      if (store.lockOwner(id) !== store.uid) continue;
      const b = ctrl.boxOf(st);
      out.push(
        <div key={`lk-${id}`} class={s.lockWindow} data-ed-lock={id} data-owner={l.uid} data-other-window="" style={{ left: px(v.tx + b.cx * v.s), top: px(v.ty + (b.cy - b.h / 2) * v.s - 6) }}>
          <Icon name="lock" size={14} />
          別のウィンドウで操作中
        </div>,
      );
      continue;
    }
    const b = ctrl.boxOf(st);
    const mem = ctrl.memberOf(l.uid);
    const c = { x: v.tx + b.cx * v.s, y: v.ty + b.cy * v.s };
    const r = Math.max(b.w, b.h) * v.s * 0.5;
    out.push(
      <div key={`lk-${id}`} class={s.lockAvatar} data-ed-lock={id} data-owner={l.uid} style={{ left: px(c.x + r * 0.62), top: px(c.y - r * 0.62) }}>
        <Avatar kind={mem?.avatar ?? 'maguro'} name={mem?.name} size={30} />
      </div>,
    );
  }
  // 自分が持ち上げている絵（ポスターからは外して、ここに描く）
  if (lifted) {
    const st = d.stickers[lifted.sid];
    const src = st ? (store.assetSrc(st.assetId).value ?? null) : null;
    if (st && src && lifted.mode !== 'nudge') {
      const b = lifted.box;
      out.push(
        <div
          key="lifted"
          class={s.lifted}
          data-ed-lifted={lifted.sid}
          style={{ ...boxStyle({ left: v.tx + (b.cx - b.w / 2) * v.s, top: v.ty + (b.cy - b.h / 2) * v.s, width: b.w * v.s, height: b.h * v.s }), transform: `rotate(${b.rot}deg)` }}
        >
          <img src={src} alt="" draggable={false} />
        </div>,
      );
    }
  }
  if (hover && (hover.kind === 'sticker' || hover.kind === 'handle') && hover.sid !== sel && d.stickers[hover.sid]) {
    const b = ctrl.boxOf(d.stickers[hover.sid]);
    out.push(
      <div
        key="hv"
        class={`${s.frame} ${s.frameHover}`}
        style={{ ...boxStyle({ left: v.tx + (b.cx - b.w / 2) * v.s, top: v.ty + (b.cy - b.h / 2) * v.s, width: b.w * v.s, height: b.h * v.s }), transform: `rotate(${b.rot}deg)` }}
      />,
    );
  }
  if (sel && d.stickers[sel]) {
    const st = d.stickers[sel];
    const b = lifted && lifted.sid === sel ? lifted.box : ctrl.boxOf(st);
    const on = (h: string) => (hover?.kind === 'handle' && hover.handle === h) || (lifted?.sid === sel && lifted.mode === (h === 'rotate' ? 'rotate' : 'resize') && h !== 'body');
    const frame = { left: v.tx + (b.cx - b.w / 2) * v.s, top: v.ty + (b.cy - b.h / 2) * v.s, width: b.w * v.s, height: b.h * v.s };
    out.push(
      <div key="sel" class={s.frame} data-ed-frame={sel} style={{ ...boxStyle(frame), transform: `rotate(${b.rot}deg)` }}>
        <span class={s.stem} />
        <span class={`${s.rotate} ${on('rotate') ? s.rotateOn : ''}`} data-ed-handle="rotate">
          <Icon name="retry" size={14} stroke={2.4} />
        </span>
        <span class={`${s.handle} ${s.handleNw} ${on('nw') ? s.handleOn : ''}`} data-ed-handle="nw" />
        <span class={`${s.handle} ${s.handleNe} ${on('ne') ? s.handleOn : ''}`} data-ed-handle="ne" />
        <span class={`${s.handle} ${s.handleSe} ${on('se') ? s.handleOn : ''}`} data-ed-handle="se" />
        <span class={`${s.handle} ${s.handleSw} ${on('sw') ? s.handleOn : ''}`} data-ed-handle="sw" />
      </div>,
    );
    if (lifted && lifted.sid === sel && lifted.mode === 'rotate') {
      const rh = rotateHandle(b, v);
      out.push(
        <div key="ang" class={s.angle} style={{ left: px(rh.x), top: px(rh.y - 18) }}>
          {Math.round(b.rot)}°
        </div>,
      );
    }
    if (!lifted) {
      // 回した絵でも、下に横向きで出す
      const half = (Math.abs(Math.cos((b.rot * Math.PI) / 180)) * b.h + Math.abs(Math.sin((b.rot * Math.PI) / 180)) * b.w) / 2;
      const cx = v.tx + b.cx * v.s;
      const vp = ctrl.vp.value;
      // すぐ下に。下が舞台の外（または下の道具の帯）にかかるなら、すぐ上に。どちらも無理なら、見えている範囲の中
      const below = v.ty + (b.cy + half) * v.s + 10;
      const above = v.ty + (b.cy - half) * v.s - 10 - 40 - (lifted ? 0 : 30);
      const by = below + 44 <= vp.h - 8 ? below : above >= 8 ? above : Math.max(8, Math.min(vp.h - 52, below));
      out.push(
        <div key="tools" class={s.tools} data-ed-ui="" style={{ left: px(cx), top: px(by) }} ref={(el) => keepToolsInside(el)}>
          {safeTools(extraTools, sel).map((t) => (
            <button type="button" key={t.id} class={s.toolBtn} data-ed-tool={t.id} onClick={() => t.onClick()}>
              {t.icon ? <Icon name={t.icon} size={16} /> : null}
              {t.label}
            </button>
          ))}
          {safeTools(extraTools, sel).length > 0 ? <span class={s.toolSep} aria-hidden="true" /> : null}
          {onAsk ? (
            <>
              <button type="button" class={s.toolBtn} data-ed-ask-art={st.assetId} onClick={() => onAsk({ assetId: st.assetId, label: 'このイラストについて' })}>
                <Icon name="ask" size={16} />
                言葉で変える
              </button>
              <span class={s.toolSep} aria-hidden="true" />
            </>
          ) : null}
          <button type="button" class={s.toolBtn} data-ed-layer={st.layer} onClick={() => ctrl.toggleLayer()} title={st.layer === 'front' ? '文字の後ろに移動' : '文字の前に移動'}>
            <Icon name="layout" size={16} />
            {st.layer === 'front' ? '文字の後ろへ' : '文字の前へ'}
          </button>
          <button type="button" class={`${s.toolBtn} ${s.toolDanger}`} data-ed-remove="" onClick={() => ctrl.removeSelected()} title="このイラストを外す">
            <Icon name="close" size={16} />
            外す
          </button>
        </div>,
      );
    }
  }
  return <>{out}</>;
}

const SLOT_NAMES: Record<SlotId, string> = {
  group: 'グループのマーク',
  hero: 'タイトルの横の絵',
  'place:self': '図の場所の絵',
  'place:screen': '図の場所の絵',
  'place:beyond': '図の場所の絵',
  'participant:A': '協力者Aのマーク',
  'participant:B': '協力者Bのマーク',
  'participant:C': '協力者Cのマーク',
};

/** 空いている「絵を置ける場所」: 点線の枠と「＋」。押すと onSlotPick（その場所の〔選ぶ〕と同じ窓） */
function SlotHintLayer({ ctrl, v, onSlotPick, label }: { ctrl: Controller; v: View; onSlotPick?: (slot: SlotId) => void; label: boolean }) {
  const list = ctrl.slotTargets.value;
  const over = ctrl.dragSlot.value;
  if (!list.length) return null;
  // 札（「＋ 絵を置けます」）は 1 つだけ（いちばん大きい枠）
  let big = 0;
  list.forEach((t, i) => {
    if (t.rect.w * t.rect.h > list[big].rect.w * list[big].rect.h) big = i;
  });
  return (
    <>
      {list.map((t, i) => {
        const r = scr(v, t.rect);
        const small = Math.min(r.width, r.height) < 26;
        const b = small ? { left: r.left + r.width / 2 - 13, top: r.top + r.height / 2 - 13, width: 26, height: 26 } : r;
        return (
          <button
            type="button"
            key={t.slot}
            class={`${s.slotHint} ${s.ui} ${over === t.slot ? s.slotHintOver : ''}`}
            data-ed-ui=""
            data-ed-slot={t.slot}
            data-drop-slot={t.slot}
            title={`${SLOT_NAMES[t.slot]}を選ぶ`}
            aria-label={`${SLOT_NAMES[t.slot]}を選ぶ`}
            style={boxStyle(b)}
            onClick={() => onSlotPick?.(t.slot)}
          >
            <Icon name="plus" size={Math.max(12, Math.min(22, Math.round(Math.min(b.width, b.height) * 0.45)))} stroke={2.6} />
            {over === t.slot ? (
              <span class={s.callout} style={{ left: '50%', top: '100%', transform: 'translate(-50%, 8px)' }}>
                ここに入れる
              </span>
            ) : t.slot === 'hero' && b.width >= 64 ? (
              <span class={s.slotHintText}>ここに大きい絵を置けます</span>
            ) : label && i === big ? (
              <span class={s.callout} style={{ left: '50%', top: '100%', transform: 'translate(-50%, 8px)' }}>
                ＋ 絵を置けます
              </span>
            ) : null}
          </button>
        );
      })}
    </>
  );
}

/**
 * 「できること」の札。さわれる所に、いっぺんに重ねる（代表のブロック 1 つにだけ。全部に付けて見えなくしない）
 */
function AffordLayer({ ctrl, store, v }: { ctrl: Controller; store: RoomStore; v: View }) {
  const m = ctrl.metrics.value;
  void ctrl.renderDesign.value;
  if (!m) return null;
  const out: preact.ComponentChildren[] = [];
  const b = ctrl.repBlock('width') ?? ctrl.repBlock('move');
  const call = (key: string, text: string, x: number, y: number, dir: 'up' | 'down' | 'left' | 'right') => {
    const tr = { up: 'translate(-50%, -100%) translateY(-12px)', down: 'translate(-50%, 12px)', left: 'translate(-100%, -50%) translateX(-14px)', right: 'translate(14px, -50%)' }[dir];
    out.push(<span key={`d-${key}`} class={s.calloutDot} style={{ left: px(x), top: px(y) }} />);
    out.push(
      <span key={key} class={`${s.callout} ${s.calloutAbs}`} data-ed-afford={key} style={{ left: px(x), top: px(y), transform: tr }}>
        {text}
      </span>,
    );
  };
  if (b && m.blocks[b]) {
    const r = scr(v, m.blocks[b]!);
    out.push(<div key="f" class={s.blockHover} style={boxStyle(r)} />);
    const t = ctrl.tagRect(b);
    if (t) {
      out.push(
        <div key="tag" class={`${s.blockTag} ${s.blockTagSel}`} style={{ left: px(t.x), top: px(t.y), width: px(t.w), height: px(t.h) }}>
          <Icon name="grip" size={14} />
          {ctrl.blockName(b)}
        </div>,
      );
      call('move', 'つかんで動かす', t.x + t.w / 2, t.y, 'up');
    }
    const e = ctrl.edgesOf(b).right ?? ctrl.edgesOf(b).left;
    if (e) {
      const sp = m.splits[e.split];
      if (sp && sp.children[e.gap + 1]) {
        const a = sp.children[e.gap];
        const c = sp.children[e.gap + 1];
        const cx = v.tx + ((a.x + a.w + c.x) / 2) * v.s;
        const cy = r.top + r.height / 2;
        out.push(<div key="edge" class={`${s.divider} ${s.edgeGrip} ${s.dividerOn}`} style={{ left: px(cx), top: px(cy), height: px(Math.max(24, Math.min(48, r.height * 0.3))) }} />);
        call('width', '左右に引くと幅が変わる', cx, cy, cx > v.tx + (ctrl.sheet.value.w * v.s) / 2 ? 'left' : 'right');
      }
    }
    const cp = ctrl.cornerPt(b);
    if (cp) {
      out.push(<div key="corner" class={`${s.corner} ${s.cornerOn}`} style={{ left: px(cp.x), top: px(cp.y) }} />);
      call('size', '角を引くと大きさが変わる', cp.x, cp.y, 'down');
    }
  }
  const hd = ctrl.headingTarget.value;
  if (hd) {
    const r = scr(v, hd);
    out.push(<div key="hd" class={s.part} style={boxStyle(r)} />);
    call('style', 'スタイルのタブでクリックすると、ここだけ変えられます', r.left + Math.min(r.width / 2, 120), r.top + r.height, 'down');
  }
  // 置いてあるイラスト（いちばん手前の 1 つ）
  const d = store.design.value;
  const st = Object.values(d.stickers).sort((x, y) => y.z - x.z)[0];
  if (st) {
    const bx = ctrl.boxOf(st);
    call('art', 'イラストは、動かす・大きさ・回すができます', v.tx + bx.cx * v.s, v.ty + (bx.cy - bx.h / 2) * v.s, 'up');
  }
  return <>{out}</>;
}

/** 手の形（見本の動き） */
function Hand() {
  return (
    <svg width="34" height="38" viewBox="0 0 34 38" aria-hidden="true">
      <path
        d="M12 3.5c1.7 0 3 1.3 3 3V17l1.2-.3c1.3-.3 2.6.4 3 1.6l.2.5 1.3-.2c1.3-.2 2.6.6 2.9 1.9l1.4-.1c1.5 0 2.8 1.1 2.9 2.6l.6 6.3c.3 3.6-2.2 6.8-5.8 7.3l-4.7.6c-2.3.3-4.6-.6-6.1-2.4l-6.3-7.6c-1-1.2-.9-3 .3-4 1.1-.9 2.7-.9 3.8 0l.3.3V6.5c0-1.7 1.3-3 3-3z"
        fill="#fff"
        stroke="#2a2f45"
        stroke-width="2.2"
        stroke-linejoin="round"
      />
    </svg>
  );
}

/** 見本の動き（handle.demo）。データは変えない。うごかない設定のときは矢印だけ */
function DemoLayer({ ctrl, v }: { ctrl: Controller; v: View }) {
  const d = ctrl.demo.value;
  const m = ctrl.metrics.value;
  if (!d || !m || !m.blocks[d.block]) return null;
  const r = scr(v, m.blocks[d.block]!);
  const still = d.still;
  let hand = { x: r.left + 20, y: r.top };
  let vars: Record<string, string> = {};
  let arrow = '';
  if (d.kind === 'move') {
    const t = ctrl.tagRect(d.block);
    if (t) hand = { x: t.x + t.w / 2, y: t.y + t.h / 2 };
    vars = { '--dx': '70px', '--dy': '36px' };
    arrow = '→';
  } else if (d.kind === 'width') {
    const e = ctrl.edgesOf(d.block).right;
    const sp = e ? m.splits[e.split] : null;
    const x = sp && e && sp.children[e.gap + 1] ? v.tx + ((sp.children[e.gap].x + sp.children[e.gap].w + sp.children[e.gap + 1].x) / 2) * v.s : r.left + r.width;
    hand = { x, y: r.top + r.height / 2 };
    vars = { '--dx': `${Math.round(Math.min(80, r.width * 0.25))}px`, '--dy': '0px', '--w0': `${r.width}px`, '--w1': `${r.width + Math.min(80, r.width * 0.25)}px` };
    arrow = '↔';
  } else {
    hand = { x: r.left + r.width, y: r.top + r.height };
    const k = 0.14;
    vars = { '--dx': `${Math.round(r.width * k * 0.5)}px`, '--dy': `${Math.round(r.height * k)}px`, '--w0': `${r.width}px`, '--w1': `${r.width}px`, '--h0': `${r.height}px`, '--h1': `${r.height * (1 + k)}px` };
    arrow = '↘';
  }
  const kindCls = d.kind === 'move' ? s.demoMove : d.kind === 'width' ? s.demoWidth : s.demoSize;
  return (
    <div key={d.t0} class={`${s.demo} ${still ? s.demoStill : ''}`} data-ed-demo={d.kind} style={vars}>
      <div class={`${s.demoGhost} ${kindCls}`} style={boxStyle(r)} />
      <div class={`${s.demoHand} ${d.kind === 'move' ? s.demoHandMove : s.demoHandDrag}`} style={{ left: px(hand.x), top: px(hand.y) }}>
        <Hand />
      </div>
      {still ? (
        <div class={s.demoArrow} style={{ left: px(hand.x + 26), top: px(hand.y - 10) }}>
          {arrow}
        </div>
      ) : null}
    </div>
  );
}

/** 足しのボタンを読む（外の関数がこけても、帯は出す） */
function safeTools(fn: PosterEditorAllProps['stickerTools'], id: string): readonly StickerToolItem[] {
  if (!fn) return [];
  try {
    const r = fn(id);
    return Array.isArray(r) ? r : [];
  } catch {
    return [];
  }
}

function StyleLayer({ ctrl, v }: { ctrl: Controller; v: View }) {
  const hov = ctrl.partHover.value;
  const same = ctrl.partTypeRects.value;
  const key = ctrl.keyPart.value;
  const out: preact.ComponentChildren[] = [];
  if (same) {
    same.rects.forEach((r, i) => {
      out.push(<div key={`s-${i}`} class={`${s.partSame} ${key ? s.partKey : ''}`} data-ed-same={same.part} style={boxStyle(scr(v, r))} />);
    });
    if (key && same.rects[0]) {
      const r = scr(v, same.rects[0]);
      out.push(
        <div key="kt" class={s.partTag} data-ed-keypart={key} style={{ left: px(Math.max(4, r.left)), top: px(Math.max(28, r.top - 4)) }}>
          {PART_NAMES[key]}　Enter で選択
        </div>,
      );
    }
  }
  if (hov && !key) {
    const r = scr(v, hov.rect);
    out.push(<div key="h" class={s.part} data-ed-part={hov.part} style={boxStyle(r)} />);
    out.push(
      <div key="t" class={s.partTag} style={{ left: px(Math.max(4, r.left)), top: px(Math.max(28, r.top - 4)) }}>
        {PART_NAMES[hov.part]}
      </div>,
    );
  }
  return <>{out}</>;
}

function DropGhostView({ ctrl }: { ctrl: Controller }) {
  const g = ctrl.dropGhost.value;
  if (!g) return null;
  return (
    <div class={s.dropGhost} data-ed-dropghost="" style={{ left: px(g.x), top: px(g.y), width: px(g.w), height: px(g.h) }}>
      {g.src ? <img src={g.src} alt="" draggable={false} /> : null}
    </div>
  );
}

const DIST_TEXT: Record<string, string> = {
  '3m': '3m離れて見たときの大きさ（画面から50cmで見た場合の目安）',
  '1.5m': '1.5m離れて見たときの大きさ（画面から50cmで見た場合の目安）',
  actual: '印刷したときと同じ大きさ（画面によって少し異なります。目安）',
};

function DistanceCaption({ ctrl }: { ctrl: Controller }) {
  const d = ctrl.distance.value;
  if (!d || d === 'fit') return null;
  return (
    <div class={s.caption} data-ed-caption={d}>
      {DIST_TEXT[d]}
    </div>
  );
}

function NoticeView({ ctrl }: { ctrl: Controller }) {
  const n = ctrl.notice.value;
  const vp = ctrl.vp.value;
  if (!n) return null;
  const mem = n.avatarUid ? ctrl.memberOf(n.avatarUid) : null;
  const x = n.x !== undefined ? Math.min(vp.w - 120, Math.max(120, n.x)) : vp.w / 2;
  const y = n.y !== undefined ? Math.min(vp.h - 50, n.y + 24) : vp.h - 64;
  return (
    <div
      key={n.key}
      class={`${s.notice} ${mem ? s.noticeAvatar : ''} ${!n.action && !mem ? s.noticePlain : ''} ${n.action ? s.ui : ''}`}
      data-ed-notice=""
      data-ed-ui={n.action ? '' : undefined}
      role="status"
      style={{ left: px(x), top: px(y) }}
    >
      {mem ? <Avatar kind={mem.avatar} name={mem.name} size={28} /> : null}
      <span style={{ paddingRight: mem && !n.action ? '10px' : undefined }}>{n.text}</span>
      {n.action ? (
        <button type="button" class={s.noticeBtn} onClick={n.action.run}>
          {n.action.label}
        </button>
      ) : null}
    </div>
  );
}

// ───────────── みんなのカーソル ─────────────

interface Track {
  x: number;
  y: number;
  tx: number;
  ty: number;
  el: HTMLDivElement | null;
}

/**
 * ほかの人のカーソル。届いた位置へなめらかに追いつく（画面の大きさは一定）。
 *
 * 重さの直し（レビューの指摘 5）: カーソルは 1 人が動くたびに新しい値になる。それを描画で読むと、動くたびに
 * この層がまるごと描き直されていた。ここでは、描画で読むのは「だれが・何をしているか」（人の出入りと札）だけにし、
 * 位置は subscribe で受けて、要素の transform を直に書きかえる（requestAnimationFrame で 1 コマに 1 回まで）。
 */
function Cursors({ ctrl, store }: { ctrl: Controller; store: RoomStore }) {
  // 人の出入り・すし・名前・札が変わったときだけ描き直す（位置では描き直さない）
  const roster = useComputed(() => {
    const cursors = store.cursors.value;
    const members = store.members.value;
    const locks = store.locks.value;
    const out: { id: string; avatar: Member['avatar']; name: string; note?: string }[] = [];
    for (const id of Object.keys(cursors)) {
      if (id === store.uid) continue;
      const m = members.find((x) => x.uid === id);
      if (!m) continue;
      const note = locks.layout?.uid === id ? '並べ替え中' : Object.entries(locks).some(([k, l]) => k !== 'layout' && k !== 'theme' && l.uid === id) ? '移動中' : undefined;
      out.push({ id, avatar: m.avatar, name: m.name, note });
    }
    return JSON.stringify(out);
  }).value;
  const people = JSON.parse(roster) as { id: string; avatar: Member['avatar']; name: string; note?: string }[];
  const tracks = useRef(new Map<string, Track>());
  const raf = useRef(0);
  const last = useRef(0);

  const toScreen = (t: Track, v: View) => `translate3d(${Math.round((v.tx + t.x * v.s) * 2) / 2}px, ${Math.round((v.ty + t.y * v.s) * 2) / 2}px, 0)`;

  useEffect(() => {
    const place = () => {
      const v = ctrl.view.peek();
      for (const t of tracks.current.values()) if (t.el) t.el.style.transform = toScreen(t, v);
    };
    const loop = (now: number) => {
      raf.current = 0;
      const dt = last.current ? Math.min(64, now - last.current) : 16;
      last.current = now;
      // 指数で追いつく（およそ 70ms で 63%）
      const a = 1 - Math.exp(-dt / 70);
      let moving = false;
      for (const t of tracks.current.values()) {
        const dx = t.tx - t.x;
        const dy = t.ty - t.y;
        if (Math.abs(dx) < 0.3 && Math.abs(dy) < 0.3) {
          t.x = t.tx;
          t.y = t.ty;
        } else {
          t.x += dx * a;
          t.y += dy * a;
          moving = true;
        }
      }
      place();
      if (moving) raf.current = requestAnimationFrame(loop);
      else last.current = 0;
    };
    const kick = () => {
      if (!raf.current) raf.current = requestAnimationFrame(loop);
    };
    // 届いた位置を目標にする（描き直さない）
    const stopCursors = store.cursors.subscribe((cursors) => {
      let changed = false;
      for (const [id, c] of Object.entries(cursors)) {
        if (id === store.uid || !c || !Number.isFinite(c.x) || !Number.isFinite(c.y)) continue;
        let t = tracks.current.get(id);
        if (!t) {
          t = { x: c.x, y: c.y, tx: c.x, ty: c.y, el: null };
          tracks.current.set(id, t);
        }
        if (t.tx !== c.x || t.ty !== c.y) {
          t.tx = c.x;
          t.ty = c.y;
          changed = true;
        }
      }
      for (const id of [...tracks.current.keys()]) if (!(id in cursors)) tracks.current.delete(id);
      if (changed) kick();
    });
    // 見え方が変わったら、すぐ置きなおす
    let first = true;
    const stopView = ctrl.view.subscribe(() => {
      if (first) {
        first = false;
        return;
      }
      place();
    });
    return () => {
      stopCursors();
      stopView();
      if (raf.current) cancelAnimationFrame(raf.current);
      raf.current = 0;
    };
  }, [ctrl, store]);

  return (
    <div class={s.cursors} aria-hidden="true">
      {people.map((p) => (
        <div
          key={p.id}
          class={s.cursorWrap}
          data-ed-cursor={p.id}
          ref={(e) => {
            const t = tracks.current.get(p.id) ?? (() => {
              const c = store.cursors.peek()[p.id];
              const nt: Track = { x: c?.x ?? 0, y: c?.y ?? 0, tx: c?.x ?? 0, ty: c?.y ?? 0, el: null };
              tracks.current.set(p.id, nt);
              return nt;
            })();
            t.el = e;
            // 出てきたその時から、いまの位置に置く（描き直しのたびには書かない: 動いている途中の位置を巻きもどさない）
            if (e && !e.style.transform) e.style.transform = toScreen(t, ctrl.view.peek());
          }}
        >
          <SushiCursor kind={p.avatar} name={p.name} note={p.note} />
        </div>
      ))}
    </div>
  );
}
