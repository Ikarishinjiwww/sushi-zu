/**
 * 「イラスト」のタブ。イラストやスタンプを足す所。
 *
 *   紙に描いた絵を清書する → スタンプ（ここにないスタンプを作る欄つき）→ イラスト一覧（1 枚でもあるときだけ）
 *
 * - 言葉でリクエストの入口と、イラストの画風は、ポスターの下のカウンター（ここには置かない）
 * - 舞台の道具は 'free'。絵を引いているあいだだけ、決まった場所（タイトルの横・図の行など）が光る
 * - 選んだイラストの操作は、舞台の上の帯（src/editor）。ここからは ctx.stickerTools で足す
 */
import { useComputed } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { PanelComponent } from '../../../contracts/app.ts';
import type { AssetMeta } from '../../../contracts/assets.ts';
import type { SlotId } from '../../../contracts/design.ts';
import { SLOT_IDS } from '../../../contracts/design.ts';
import { camLinkFor } from '../../phone/camLink.ts';
import { Button, Dialog, Icon, Popover, PanelSection, PanelShell, QRCard, type Box } from '../../../ui/index.ts';
import { askOffReason } from '../../ask/offReason.ts';
import type { AppContextX } from '../../context.ts';
import { useCutoutSheet } from '../../shared/cutoutSheet.ts';
import { LaneStrip, assetDrag, assignSlot, finishAsset, otherStyleArt, ownArt, slotLabels } from '../../lane/index.ts';
import { parseStampTag, type StampColor } from './stamps.ts';
import { recolorStamp } from './stampPlace.ts';
import { NamesSection } from './NamesSection.tsx';
import { StampSection } from './StampSection.tsx';
import s from './sushi.module.css';

type Ctx = AppContextX;

const Sushi: PanelComponent = ({ ctx: c }) => {
  const ctx = c as Ctx;
  const { store } = ctx;
  const [phoneQr, setPhoneQr] = useState(false);
  const [cutout, setCutout] = useState(false);
  // 写真の画面は、はじめて開くときに読む（読めるまでの一瞬は何も出さない）
  const CutoutSheet = useCutoutSheet(cutout);

  // このタブのあいだは、舞台で何でもさわれる（'free'）。選んだイラストのそばの帯に、このタブの操作を足す
  useEffect(() => {
    ctx.tool.value = 'free';
    const tools = (stickerId: string) => {
      const st = ctx.store.design.peek().stickers[stickerId];
      const assetId = st?.assetId;
      if (!assetId) return [];
      const meta = ctx.store.assets.peek().find((a) => a.id === assetId);
      const stamp = parseStampTag(meta?.reqId);
      if (stamp) {
        // スタンプは、色の 3 つ（いまの色は出さない）
        const colors: { id: StampColor; label: string }[] = [
          { id: 'accent', label: '強調の色' },
          { id: 'ink', label: '文字の色' },
          { id: 'white', label: '白' },
        ];
        return colors.filter((x) => x.id !== stamp.color).map((x) => ({ id: `color-${x.id}`, label: x.label, onClick: () => void recolorStamp(ctx, stickerId, x.id) }));
      }
      return [
        { id: 'raise', label: '前面へ', onClick: () => ctx.store.raiseSticker(stickerId, { record: true }) },
        { id: 'finish', label: '清書する', icon: 'pencil' as const, onClick: () => void finishAsset(ctx, assetId) },
        // 〔言葉で変える〕は、舞台の帯に役 E が出す（AI-FIRST 3 章 onAsk）。ここでは足さない（同じボタンが 2 つ並ばないように）
      ];
    };
    ctx.stickerTools.value = tools;
    return () => {
      ctx.slotHints.value = false;
      if (ctx.stickerTools.peek() === tools) ctx.stickerTools.value = null;
    };
  }, [ctx]);

  // 清書の窓・スマホで撮影の窓を開いているあいだに案が届くと、案の一覧がこのパネルと入れかわって、作業中の窓が消えてしまう。
  // 窓を閉じるまで待たせて、閉じたら開く
  const windowOpen = cutout || phoneQr;
  useEffect(() => {
    if (!windowOpen) return;
    let held = ctx.board.peek();
    const stop = ctx.board.subscribe((v) => {
      if (!v) return;
      held = v;
      ctx.board.value = null;
    });
    return () => {
      stop();
      if (held && !ctx.board.peek()) ctx.board.value = held;
    };
  }, [windowOpen, ctx]);

  const count = ownArt(store.assets.value).length;

  // 自分のスマホ（カメラとしてつないだもの）からイラストが届いたら、気づけるように:
  // 「スマホで撮影」の窓を閉じ、お知らせを出し、イラスト一覧のその 1 枚が見える所までスクロールして、短く光らせる。
  // ほかの人が足したイラストは、今までどおり（一覧に並ぶだけ）
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    const assets = store.assets.value;
    if (!known.current) {
      known.current = new Set(assets.map((a) => a.id));
      return;
    }
    const fresh = assets.filter((a) => !known.current!.has(a.id));
    for (const a of fresh) known.current.add(a.id);
    const mineCam = (store.companions?.peek() ?? []).some((c) => c.owner === store.uid);
    const fromPhone = fresh.filter((a) => a.by === store.uid && a.kind === 'drawing' && !cutout && mineCam);
    const last = fromPhone[fromPhone.length - 1];
    if (!last) return;
    setPhoneQr(false);
    // 入口は「紙に描いた絵を清書する」なので、届いたらそのまま清書へ進める（リクエストできないときは、届いたことだけ）
    ctx.toast({
      text: `スマホからイラストが届きました（${last.label}）`,
      tone: 'good',
      ttl: 8000,
      ...(askOffReason(ctx) ? {} : { action: { label: '清書する', run: () => void finishAsset(ctx, last.id) } }),
    });
    // 一覧に描かれてから、その 1 枚まで動かして光らせる
    setTimeout(() => {
      const el = document.querySelector<HTMLElement>(`[data-testid=panel-sushi] [data-asset-id="${CSS.escape(last.id)}"]`);
      if (!el) return;
      el.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
      el.setAttribute('data-arrived', 'true');
      setTimeout(() => el.removeAttribute('data-arrived'), 1800);
    }, 120);
  }, [store.assets.value]);
  // 絵を置ける場所（ポスターの決まった枠）は、絵を引いているあいだだけ、ポスターの上で光らせる
  // （一覧と「0/7」はやめた: 「これを埋めれば終わり」に見えるため）
  const dragging = !!assetDrag.value;
  useEffect(() => {
    ctx.slotHints.value = dragging;
  }, [dragging]);
  useEffect(() => () => void (ctx.slotHints.value = false), []);

  // 〔手描きを清書〕（カウンター・はじめの札など、どこから押されても）: 写真で入れる窓を開く
  // openSketch はタブを替えてから数を上げるので、このパネルが出る前に上がっていることがある。
  // 見た数はモジュールに覚えておき（パネルを開き直しても同じ）、まだ見ていない数なら開く
  const sketchN = ctx.sketchOpen.value;
  useEffect(() => {
    if (sketchN <= sketchSeen) return;
    sketchSeen = sketchN;
    setCutout(true);
  }, [sketchN]);

  return (
    <PanelShell
      mission="sushi"
      title="イラスト"
      data-testid="panel-sushi"
    >
      {store.me.value && store.meta.value?.locked && !store.canEdit.value && (
        <p class={s.locked} data-testid="art-locked">
          <Icon name="lock" size={14} />
          <span>写真の追加はできます。ポスターへの配置は、ロックが解除されてからできます</span>
        </p>
      )}
      <SketchHero onPhoto={() => setCutout(true)} onPhone={() => setPhoneQr(true)} />
      <StampSection ctx={ctx} />
      {count > 0 && (
        <PanelSection title="イラスト一覧">
          <div data-guide="lane" class={s.lane}>
            <LaneStrip ctx={ctx} />
          </div>
          <OtherStyles ctx={ctx} />
        </PanelSection>
      )}
      <NamesSection ctx={ctx} />
      <SlotPicked ctx={ctx} />
      {phoneQr && <PhoneDialog ctx={ctx} onClose={() => setPhoneQr(false)} />}
      {cutout && CutoutSheet && <CutoutSheet ctx={ctx} source="file" onClose={() => setCutout(false)} />}
    </PanelShell>
  );
};

/** 〔手描きを清書〕の数（ctx.sketchOpen）を、どこまで見たか */
let sketchSeen = 0;

// ───── 紙に描いた絵を清書する（いちばん上） ─────

const SKETCH_BEFORE = `${import.meta.env.BASE_URL}art-examples/sketch-before.webp`;
const SKETCH_AFTER = `${import.meta.env.BASE_URL}art-examples/sketch-after.webp`;

function SketchHero({ onPhoto, onPhone }: { onPhoto: () => void; onPhone: () => void }) {
  // 見本の絵が読めなければ、絵の段を出さない（文とボタンだけ）
  const [pics, setPics] = useState(true);
  return (
    <section class={s.hero} data-guide="sketch" data-testid="sketch-hero">
      <h3 class={s.heroTitle}>紙に描いた絵を清書する</h3>
      {pics && (
        <div class={s.heroPics} aria-hidden="true">
          <figure class={s.heroPic}>
            <img src={SKETCH_BEFORE} alt="" draggable={false} onError={() => setPics(false)} />
            <figcaption>ボールペンの落書き</figcaption>
          </figure>
          <span class={s.heroArrow}>
            <Icon name="chevronRight" size={18} stroke={2.6} />
          </span>
          <figure class={s.heroPic} data-after="">
            <img src={SKETCH_AFTER} alt="" draggable={false} onError={() => setPics(false)} />
            <figcaption>清書</figcaption>
          </figure>
        </div>
      )}
      <p class={s.heroLead}>写真を追加すると、周りを切り抜いて、きれいに描き直した絵が届きます</p>
      <div class={s.heroBtns}>
        <Button variant="primary" icon="image" onClick={onPhoto} data-testid="sketch-photo">
          写真を追加
        </Button>
        <Button variant="plain" icon="phone" onClick={onPhone} data-testid="sketch-phone">
          スマホで撮影
        </Button>
      </div>
    </section>
  );
}

// ───── 舞台の「＋」（空いている場所）が押されたとき ─────

function SlotPicked({ ctx }: { ctx: Ctx }) {
  const labels = useComputed(() => slotLabels(ctx.packs.pack.value, ctx.store.design.value)).value;
  const [open, setOpen] = useState<{ id: SlotId; anchor: Box } | null>(null);
  const picked = ctx.slotPicked.value;
  useEffect(() => {
    if (!picked || !SLOT_IDS.includes(picked)) return;
    ctx.slotPicked.value = null;
    // 窓は、舞台の右上（パネルのすぐ左）に出す
    const stage = document.querySelector<HTMLElement>('[data-drop-stage], [data-testid="stage"]');
    const r = stage?.getBoundingClientRect();
    setOpen({ id: picked, anchor: r ? { x: r.right - 8, y: r.top + 150, w: 1, h: 1 } : { x: window.innerWidth / 2, y: 120, w: 1, h: 1 } });
  }, [picked]);
  if (!open) return null;
  return <SlotPopover ctx={ctx} slot={open.id} anchor={open.anchor} label={labels[open.id].label} onClose={() => setOpen(null)} />;
}

/** 「スマホで撮影」: QR コードだけを大きく。読み取ると、スマホが撮影の画面で開く */
function PhoneDialog({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  // 自分のパソコンに出す QR には、自分を入れる（読んだスマホは、別のメンバーではなく自分のカメラになる。役 P2）
  const me = ctx.store.me.value;
  const camUrl = camLinkFor({ link: ctx.link, uid: ctx.store.uid, me: me ? { name: me.name, avatar: me.avatar } : null, fallback: ctx.inviteUrl });
  return (
    <Dialog
      open
      onClose={onClose}
      title="スマホで撮影"
      actions={
        <Button variant="primary" onClick={onClose} data-testid="cam-close">
          閉じる
        </Button>
      }
    >
      <div class={s.camQr} data-testid="cam-qr">
        <QRCard url={camUrl} size={typeof window !== 'undefined' && window.innerHeight < 600 ? 120 : 168} caption="スマホのカメラで読み取ると、撮影画面が開きます" />
        <p class={s.camTip}>
          <PaperIcon />
          <span>紙に描いた絵を撮影すると、全員のイラスト一覧に追加されます</span>
        </p>
      </div>
    </Dialog>
  );
}

/** 紙とペンの小さな絵（説明の文の代わりに、何を撮るのかを見せる） */
function PaperIcon() {
  return (
    <svg class={s.paperIcon} width="40" height="32" viewBox="0 0 40 32" aria-hidden="true">
      <rect x="3" y="4" width="26" height="24" rx="2" fill="#fff" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.5" transform="rotate(-6 16 16)" />
      <path d="M9 19c3-5 8-6 12-3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
      <path d="M27 6l8 8-12 12-4 1 1-4z" fill="var(--ui-mint-soft)" stroke="var(--ui-primary-ink)" stroke-width="1.4" stroke-linejoin="round" />
    </svg>
  );
}

// ───── 前の画風の絵を、いまの画風で描き直す ─────

/** 画風を変えたあと、前の画風の絵がポスターに残っているときだけ出る。届いた案を押すと、その場で入れ替わる（src/app/ask） */
function OtherStyles({ ctx }: { ctx: Ctx }) {
  const { store } = ctx;
  const now = store.artStyle.value;
  const list = useComputed(() => otherStyleArt(store.design.value, ownArt(store.assets.value), store.options.value, store.artStyle.value?.label)).value;
  if (!now || list.length === 0) return null;
  return (
    <div class={s.redraw} data-testid="other-styles">
      {list.map(({ asset, style }) => (
        <div class={s.redrawRow} key={asset.id} data-other-style={asset.id}>
          <span class={s.redrawPic}>
            <ArtThumb ctx={ctx} asset={asset} size={32} />
          </span>
          <span class={s.touchText}>
            <b>{asset.label}</b>
            <span>{style}</span>
          </span>
          <Button size="sm" variant="plain" disabled={!store.canEdit.value || !store.helperAlive.value} onClick={() => finishAsset(ctx, asset.id)} data-testid="redraw">
            いまの画風で描き直す
          </Button>
        </div>
      ))}
    </div>
  );
}

// ───── アイコン ─────

function ArtThumb({ ctx, asset, size = 56 }: { ctx: Ctx; asset: AssetMeta; size?: number }) {
  const src = ctx.store.assetSrc(asset.id).value ?? asset.thumb;
  const ink = ctx.store.design.value.theme.palette.ink;
  if (asset.lineArt && src) {
    const url = `url("${src.replace(/"/g, '%22')}")`;
    return <span class={s.lineThumb} style={{ width: `${size}px`, height: `${size}px`, background: ink, maskImage: url, WebkitMaskImage: url }} role="img" aria-label={asset.label} />;
  }
  return <img class={s.thumbImg} src={src} alt={asset.label} style={{ maxWidth: `${size}px`, maxHeight: `${size}px` }} draggable={false} />;
}

function SlotPopover({ ctx, slot, anchor, label, onClose }: { ctx: Ctx; slot: SlotId; anchor: Box; label: string; onClose: () => void }) {
  const { store } = ctx;
  // スタンプの素材は出さない（自分たちで足した絵だけ）
  const assets = ownArt(store.assets.value);
  const cur = store.design.value.slots[slot] ?? null;
  const paper = store.design.value.theme.palette.paper;
  const canEdit = store.canEdit.value;
  return (
    <Popover open anchor={anchor} onClose={onClose} label={`${label}に置くイラストを選ぶ`} prefer={['left', 'bottom', 'top']} width={268} autoFocus data-testid="slot-popover">
      <div class={s.popBox}>
      <p class={s.popTitle}>{label}に置くイラスト</p>
      {assets.length === 0 ? (
        <p class={s.hint}>まだイラストがありません。{askOffReason(ctx) ? '紙に描いた絵の写真を追加してください' : '言葉でリクエストするか、紙に描いた絵の写真を追加してください'}</p>
      ) : (
        <div class={s.pickGrid} role="listbox" aria-label="イラスト一覧">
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
      <div class={s.popActions}>
        {!askOffReason(ctx) && (
          <Button
            size="sm"
            variant="plain"
            icon="ask"
            onClick={() => {
              ctx.askWith({ slot, label });
              onClose();
            }}
            data-testid="slot-ask"
          >
            言葉でリクエスト
          </Button>
        )}
        {cur && (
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
            外す
          </Button>
        )}
      </div>
      </div>
    </Popover>
  );
}

export default Sushi;
