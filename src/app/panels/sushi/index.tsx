/**
 * ミッション 4「すしと絵」。紙に描いた絵を撮って、レーンからポスターへ置く。協力者の呼び名を決める。
 *
 * - 舞台の道具は「絵を置く・動かす」（stickers）
 * - 選んだ絵: 大きく・小さく・回す・手前へ・文字のうしろへ／前へ・しあげる・ことばで直す・けす
 * - レーン: 引っぱって置く（舞台・場所・ことばの欄へ）。押すとメニュー
 * - 場所: 協力者 3 人の印・図の行 3 つの札・グループの印
 * - 呼び名: A・B・C か、すしの名前か
 * - いちばん下に「ことばでたのむ」（絵をたのむ・しあげる・直す）
 */
import { useComputed } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { PanelComponent } from '../../../contracts/app.ts';
import type { AssetMeta } from '../../../contracts/assets.ts';
import type { SlotId } from '../../../contracts/design.ts';
import { inviteUrl } from '../../../store/index.ts';
import { Button, Chip, Dialog, Icon, Popover, PanelSection, PanelShell, QRCard, Segmented, type Box, type IconName } from '../../../ui/index.ts';
import { useCutoutSheet } from '../../shared/cutoutSheet.ts';
import {
  LaneStrip,
  aspectOf,
  askAboutAsset,
  assetDrag,
  assignSlot,
  finishAsset,
  focusAsk,
  placeOnSheet,
  removeStickerUndoable,
  rotateBy,
  scaleAboutCentre,
  slotLabels,
} from '../../lane/index.ts';
import { AskResultsSeam, AskSeam } from './AskSeam.tsx';
import s from './sushi.module.css';

const EXAMPLES = ['まぐろのにぎり', 'えびとたまごも', 'のれん', '湯のみ', 'はしとしょうゆ'];

const Sushi: PanelComponent = ({ ctx }) => {
  const { store } = ctx;
  const [adding, setAdding] = useState(false);
  const [cutout, setCutout] = useState(false);
  // 写真の画面は、はじめて開くときに読む（読めるまでの一瞬は何も出さない）
  const CutoutSheet = useCutoutSheet(adding || cutout);

  // この道具のあいだは、舞台で絵を置く・動かす
  useEffect(() => {
    ctx.tool.value = 'stickers';
    return () => {
      if (ctx.tool.peek() === 'stickers') ctx.tool.value = 'view';
    };
  }, [ctx]);

  const selId = ctx.selectedSticker.value;
  const sticker = selId ? store.design.value.stickers[selId] ?? null : null;
  const count = store.assets.value.length;

  return (
    <PanelShell
      mission="sushi"
      title="絵をのせる"
      goal="撮った絵がレーンに来る。引っぱってポスターへ置く"
      primary={
        <div class={s.foot}>
          <AskSeam ctx={ctx} target="sticker" examples={EXAMPLES} placeholder="たとえば「のれん」" />
        </div>
      }
      data-testid="panel-sushi"
    >
      <PanelSection title="レーン" note={count > 0 ? '引っぱって置く・押すとメニュー' : undefined}>
        <LaneStrip ctx={ctx} onAdd={() => setAdding(true)} addLabel="絵をいれる" />
        {count > 0 && !sticker && <p class={s.hint}>ポスターの上へ引っぱると置ける。指なら、少し押さえてから</p>}
      </PanelSection>
      {sticker && <SelectedSection ctx={ctx} stickerId={sticker.id} />}
      <SlotsSection ctx={ctx} />
      <NamesSection ctx={ctx} />
      <StyleSection ctx={ctx} />
      <PanelSection title="たのんだ絵">
        <AskResultsSeam ctx={ctx} target="sticker" onUse={(assetId) => placeOnSheet(ctx, assetId)} />
        <p class={s.hint}>下の欄にことばで書くと、絵の案が出る。出た絵は、レーンの絵と同じように置ける</p>
      </PanelSection>
      {adding && (
        <AddPicture
          ctx={ctx}
          onClose={() => setAdding(false)}
          onFile={() => {
            setAdding(false);
            setCutout(true);
          }}
        />
      )}
      {cutout && CutoutSheet && <CutoutSheet ctx={ctx} source="file" onClose={() => setCutout(false)} />}
    </PanelShell>
  );
};

// ───── 選んだ絵 ─────

function SelectedSection({ ctx, stickerId }: { ctx: Parameters<PanelComponent>[0]['ctx']; stickerId: string }) {
  const { store } = ctx;
  const box = useRef<HTMLDivElement>(null);
  // 絵を選んだら、操作の 1 段目が見えるところまで、パネルを少しだけ動かす（レーンはなるべく見えたまま）
  useEffect(() => {
    const t = setTimeout(() => {
      const el = box.current;
      if (!el) return;
      let sc: HTMLElement | null = el.parentElement;
      while (sc && !(getComputedStyle(sc).overflowY === 'auto' || getComputedStyle(sc).overflowY === 'scroll')) sc = sc.parentElement;
      if (!sc) return;
      const r = el.getBoundingClientRect();
      const c = sc.getBoundingClientRect();
      const want = c.bottom - 96;
      if (r.top > want) sc.scrollBy({ top: r.top - want, behavior: 'smooth' });
      else if (r.top < c.top) sc.scrollBy({ top: r.top - c.top - 8, behavior: 'smooth' });
    }, 60);
    return () => clearTimeout(t);
  }, [stickerId]);
  const st = store.design.value.stickers[stickerId];
  const meta = st ? store.assets.value.find((a) => a.id === st.assetId) ?? null : null;
  const canEdit = store.canEdit.value;
  const owner = (() => {
    void store.locks.value;
    return store.lockOwner(stickerId);
  })();
  // 自分の uid なら、同じ人の別の窓（タブ）が持っている
  const ownerName = owner && owner !== store.uid ? store.members.value.find((m) => m.uid === owner)?.name ?? 'だれか' : null;
  if (!st) return null;
  const aspect = aspectOf(meta);
  const disabled = !canEdit || !!owner;
  const size = (f: number) => {
    const cur = store.design.peek().stickers[stickerId];
    if (!cur) return;
    const next = scaleAboutCentre(cur, aspect, f);
    if (next) store.updateSticker(stickerId, next);
  };
  const turn = (d: number) => {
    const cur = store.design.peek().stickers[stickerId];
    if (cur) store.updateSticker(stickerId, { rot: rotateBy(cur.rot, d) });
  };
  const back = st.layer === 'back';
  const btn = (icon: IconName, label: string, run: () => void, testid: string, opts: { off?: boolean; flip?: boolean } = {}) => (
    <button type="button" class={s.tool} onClick={run} disabled={opts.off ?? disabled} data-testid={testid}>
      <Icon name={icon} size={18} class={opts.flip ? s.flip : undefined} />
      <span>{label}</span>
    </button>
  );
  return (
    <PanelSection title="選んだ絵" note={meta?.label}>
      <div ref={box} class={s.selected} data-testid="selected-sticker" data-sticker-id={stickerId}>
        {owner && (
          <p class={s.lockNote}>
            <Icon name="lock" size={14} />
            {ownerName ? `${ownerName}が動かしている` : 'ほかの窓で使っている'}
          </p>
        )}
        <div class={s.tools}>
          {btn('plus', '大きく', () => size(1.1), 'sel-bigger', { off: disabled || st.w >= 2400 })}
          {btn('minus', '小さく', () => size(1 / 1.1), 'sel-smaller', { off: disabled || st.w <= 60 })}
          {btn('rotate', '左へ回す', () => turn(-15), 'sel-rot-left')}
          {btn('rotate', '右へ回す', () => turn(15), 'sel-rot-right', { flip: true })}
          {btn('layout', '手前へ', () => store.raiseSticker(stickerId), 'sel-raise')}
          {btn(back ? 'eye' : 'sheet', back ? '文字の前へ' : '文字のうしろへ', () => store.updateSticker(stickerId, { layer: back ? 'front' : 'back' }), 'sel-layer')}
        </div>
        <div class={s.toolRow}>
          <Button size="sm" variant="plain" icon="fan" onClick={() => meta && finishAsset(ctx, meta.id)} disabled={!meta} data-testid="sel-finish">
            しあげる
          </Button>
          <Button size="sm" variant="plain" icon="ask" onClick={() => meta && askAboutAsset(ctx, meta.id, meta.label)} disabled={!meta} data-testid="sel-ask">
            ことばで直す
          </Button>
          <Button size="sm" variant="quiet" icon="close" onClick={() => removeStickerUndoable(ctx, stickerId)} disabled={disabled} data-testid="sel-remove">
            はずす
          </Button>
        </div>
      </div>
    </PanelSection>
  );
}

// ───── 場所 ─────

function ArtThumb({ ctx, asset, size = 56 }: { ctx: Parameters<PanelComponent>[0]['ctx']; asset: AssetMeta; size?: number }) {
  const src = ctx.store.assetSrc(asset.id).value ?? asset.thumb;
  const ink = ctx.store.design.value.theme.palette.ink;
  if (asset.lineArt && src) {
    const url = `url("${src.replace(/"/g, '%22')}")`;
    return <span class={s.lineThumb} style={{ width: `${size}px`, height: `${size}px`, background: ink, maskImage: url, WebkitMaskImage: url }} role="img" aria-label={asset.label} />;
  }
  return <img class={s.thumbImg} src={src} alt={asset.label} style={{ maxWidth: `${size}px`, maxHeight: `${size}px` }} draggable={false} />;
}

function SlotsSection({ ctx }: { ctx: Parameters<PanelComponent>[0]['ctx'] }) {
  const { store } = ctx;
  const labels = useComputed(() => slotLabels(ctx.packs.pack.value)).value;
  const slots = store.design.value.slots;
  const assets = store.assets.value;
  const paper = store.design.value.theme.palette.paper;
  const [open, setOpen] = useState<{ id: SlotId; anchor: Box } | null>(null);
  const dragging = !!assetDrag.value;
  const groups: { key: string; title: string; ids: SlotId[] }[] = [
    { key: 'people', title: '協力者の印', ids: ['participant:A', 'participant:B', 'participant:C'] },
    { key: 'rows', title: '図の行の札', ids: ['place:self', 'place:screen', 'place:beyond'] },
    { key: 'group', title: 'グループの印', ids: ['group'] },
  ];
  return (
    <PanelSection title="場所" note={dragging ? 'ここに落とすと、その場所の絵になる' : '押すか、絵を引っぱってくる'}>
      <div class={s.slotGroups} data-dragging={dragging ? 'true' : undefined}>
        {groups.map((g) => (
          <div class={s.slotGroup} data-group={g.key}>
            <span class={s.slotGroupTitle}>{g.title}</span>
            <div class={s.slotRow}>
              {g.ids.map((id) => {
                const a = slots[id] ? assets.find((x) => x.id === slots[id]) ?? null : null;
                return (
                  <button
                    type="button"
                    class={s.tile}
                    data-drop-slot={id}
                    data-filled={a ? 'true' : undefined}
                    data-testid={`slot-${id}`}
                    aria-label={`${labels[id].label}（${labels[id].sub}）${a ? `: ${a.label}` : ': まだない'}`}
                    onClick={(e) => {
                      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                      setOpen({ id, anchor: { x: r.left, y: r.top, w: r.width, h: r.height } });
                    }}
                  >
                    <span class={s.tileArt} style={a ? { background: paper } : undefined}>
                      {a ? <ArtThumb ctx={ctx} asset={a} size={52} /> : <span class={s.tileEmpty}><Icon name="plus" size={18} /></span>}
                    </span>
                    <span class={s.tileLabel}>{labels[id].label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {open && <SlotPopover ctx={ctx} slot={open.id} anchor={open.anchor} label={labels[open.id].label} onClose={() => setOpen(null)} />}
    </PanelSection>
  );
}

function SlotPopover({ ctx, slot, anchor, label, onClose }: { ctx: Parameters<PanelComponent>[0]['ctx']; slot: SlotId; anchor: Box; label: string; onClose: () => void }) {
  const { store } = ctx;
  const assets = store.assets.value;
  const cur = store.design.value.slots[slot] ?? null;
  const paper = store.design.value.theme.palette.paper;
  const canEdit = store.canEdit.value;
  return (
    <Popover open anchor={anchor} onClose={onClose} label={`「${label}」の絵をえらぶ`} prefer={['left', 'bottom', 'top']} width={268} autoFocus data-testid="slot-popover">
      <p class={s.popTitle}>「{label}」に使う絵</p>
      {assets.length === 0 ? (
        <p class={s.hint}>レーンに絵がまだない。紙に描いて撮ると、ここからえらべる</p>
      ) : (
        <div class={s.pickGrid} role="listbox" aria-label="レーンの絵">
          {assets.map((a, i) => (
            <button
              type="button"
              role="option"
              aria-selected={cur === a.id ? 'true' : 'false'}
              class={s.pick}
              style={{ background: paper }}
              disabled={!canEdit}
              data-autofocus={i === 0 ? '' : undefined}
              data-testid={`slot-pick-${a.id}`}
              onClick={() => {
                if (assignSlot(ctx, slot, a.id)) onClose();
              }}
            >
              <ArtThumb ctx={ctx} asset={a} size={48} />
              <span class={s.pickLabel}>{a.label}</span>
            </button>
          ))}
        </div>
      )}
      {cur && (
        <div class={s.popActions}>
          <Button
            size="sm"
            variant="quiet"
            icon="close"
            disabled={!canEdit}
            onClick={() => {
              assignSlot(ctx, slot, null);
              onClose();
            }}
            data-testid="slot-clear"
          >
            はずす
          </Button>
        </div>
      )}
    </Popover>
  );
}

// ───── 呼び名 ─────

function NamesSection({ ctx }: { ctx: Parameters<PanelComponent>[0]['ctx'] }) {
  const { store } = ctx;
  const mode = store.design.value.flags.participantNames;
  const parts = ctx.packs.pack.value.participants;
  const keys = ['A', 'B', 'C'] as const;
  const letters = keys.map((k) => parts?.[k]?.letter || k).join('・');
  const sushi = keys.map((k) => parts?.[k]?.sushi || parts?.[k]?.letter || k).join('・');
  return (
    <PanelSection title="協力者の呼び名">
      <Segmented<'letter' | 'sushi'>
        block
        label="協力者の呼び名"
        value={mode}
        onChange={(v) => store.setFlag('participantNames', v)}
        options={[
          { value: 'letter', label: letters, disabled: !store.canEdit.value },
          { value: 'sushi', label: 'すしの名前', disabled: !store.canEdit.value },
        ]}
      />
      <p class={s.hint} data-testid="names-preview">
        {mode === 'letter' ? `ポスターの中では「${letters}」と書く。印は丸に文字` : `ポスターの中では「${sushi}」と書く。印はすしの形`}
      </p>
    </PanelSection>
  );
}

// ───── 絵のふんいき ─────

function StyleSection({ ctx }: { ctx: Parameters<PanelComponent>[0]['ctx'] }) {
  const style = ctx.store.artStyle.value;
  if (!style) return null;
  return (
    <PanelSection title="絵のふんいき">
      <div class={s.styleRow} data-testid="art-style">
        <Chip label={style.label} selected lead={<Icon name="fan" size={16} />} />
        <Button size="sm" variant="quiet" onClick={() => ctx.store.setArtStyle(null)} data-testid="art-style-reset">
          えらび直す
        </Button>
      </div>
      <p class={s.hint}>あとの絵は、これにそろう</p>
    </PanelSection>
  );
}

// ───── 絵をいれる ─────

function AddPicture({ ctx, onClose, onFile }: { ctx: Parameters<PanelComponent>[0]['ctx']; onClose: () => void; onFile: () => void }) {
  const [view, setView] = useState<'menu' | 'phone'>('menu');
  const camUrl = (() => {
    try {
      const base = `${location.origin}${location.pathname}`;
      return inviteUrl({ ...ctx.link, mode: 'cam' }, base);
    } catch {
      return ctx.inviteUrl.includes('#') ? `${ctx.inviteUrl}&m=cam` : ctx.inviteUrl;
    }
  })();
  const ways: { icon: IconName; title: string; text: string; run: () => void; testid: string }[] = [
    { icon: 'phone', title: 'スマホで撮る', text: 'QR をスマホでうつすと、すぐ撮れる', run: () => setView('phone'), testid: 'add-phone' },
    { icon: 'image', title: 'このパソコンの画像', text: '写真や画像のファイルからとりこむ', run: onFile, testid: 'add-file' },
    {
      icon: 'ask',
      title: 'ことばでたのむ',
      text: '「のれん」のように書くと、絵の案が出る',
      run: () => {
        onClose();
        setTimeout(() => focusAsk(), 60);
      },
      testid: 'add-ask',
    },
  ];
  return (
    <Dialog
      open
      onClose={onClose}
      title={view === 'menu' ? '絵をいれる' : 'スマホで撮る'}
      actions={
        view === 'phone' ? (
          <>
            <Button variant="quiet" icon="chevronLeft" onClick={() => setView('menu')}>
              もどる
            </Button>
            <Button variant="primary" onClick={onClose}>
              とじる
            </Button>
          </>
        ) : (
          <Button variant="quiet" onClick={onClose}>
            やめる
          </Button>
        )
      }
    >
      {view === 'menu' ? (
        <div class={s.ways} data-testid="add-picture">
          {ways.map((w) => (
            <button type="button" class={s.way} onClick={w.run} data-testid={w.testid}>
              <span class={s.wayIcon}>
                <Icon name={w.icon} size={24} />
              </span>
              <span class={s.wayText}>
                <b>{w.title}</b>
                <span>{w.text}</span>
              </span>
              <Icon name="chevronRight" size={18} />
            </button>
          ))}
        </div>
      ) : (
        <div class={s.camQr} data-testid="cam-qr">
          <QRCard url={camUrl} size={128} caption="スマホのカメラでうつすと、絵を撮る画面がひらく" />
          <p class={s.hint}>撮った絵は、みんなのレーンに流れてくる。紙は白、ペンはこいめがきれいに抜ける</p>
        </div>
      )}
    </Dialog>
  );
}

export default Sushi;
