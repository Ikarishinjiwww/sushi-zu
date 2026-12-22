/**
 * 「イラスト」のタブ。ポスターにスタンプや絵を足す所（足さなくてもよい）。
 *
 *   このタブでできること（1 行）→ スタンプ（押したらすぐポスターに出る）→ 絵を足す（3 つの入口）
 *   → イラスト一覧（自分たちで足した絵）→ 絵を置ける場所 →（リクエストしたイラスト）→ 細かい設定（たたむ）
 *   いちばん下に「言葉でリクエスト」の欄（例の札は、欄にカーソルがあるときだけ）
 *
 * - 舞台の道具は 'free'（ブロックもイラストも、同時にさわれる）
 * - このタブを開いているあいだ ctx.slotHints = true（舞台の空いている「絵を置ける場所」に点線の枠と「＋」）。
 *   舞台でその場所が押されたら（ctx.slotPicked）、ここの〔選ぶ〕と同じ窓を開く
 * - 選んだイラストの操作は、舞台の上の帯（src/editor）。ここからは ctx.stickerTools で足す:
 *   スタンプなら色の 3 つ、自分たちの絵なら「前面へ」「清書する」「言葉で修正」
 */
import { useComputed } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { PanelComponent } from '../../../contracts/app.ts';
import type { AssetMeta } from '../../../contracts/assets.ts';
import type { SlotId } from '../../../contracts/design.ts';
import { SLOT_IDS } from '../../../contracts/design.ts';
import { ART_GROUPS, ART_STYLES, styleFromSample } from '../../../ai/styles.ts';
import { camLinkFor } from '../../phone/camLink.ts';
import { Button, Dialog, Icon, Popover, PanelSection, PanelShell, QRCard, Segmented, StyleShelf, TabAbilities, type Box, type IconName } from '../../../ui/index.ts';
import { requestsFor } from '../../ask/logic.ts';
import type { AppContextX } from '../../context.ts';
import { useCutoutSheet } from '../../shared/cutoutSheet.ts';
import { LaneStrip, beginAssetDrag, shouldSwallowClick, touchChangeAsk, askAboutAsset, assetDrag, assignSlot, finishAsset, focusAsk, ownArt, placeOnSheet, slotLabels } from '../../lane/index.ts';
import { AskResultsSeam, AskSeam } from './AskSeam.tsx';
import { askOffReason } from '../../ask/offReason.ts';
import { recommendedTouch } from './touch.ts';
import { STAMPS, STAMP_GROUPS, stampSvg, parseStampTag, type StampColor, type StampDef, type StampGroup } from './stamps.ts';
import { STAMP_DEFAULT_COLOR, placeStamp, recolorStamp, stampAsset, stampHex } from './stampPlace.ts';
import s from './sushi.module.css';

/** 内容包に例が無いときの、言葉でリクエストの例（どのポスターにも合うもの） */
const DEFAULT_EXAMPLES = ['スマホ', 'カメラ', 'ふきだし', 'ハート'];
const EMPTY_LANE = 'まだありません。上の3つから足せます';
export const ART_ASK_PLACEHOLDER = '例：スマホを持つ人';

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
    ctx.slotHints.value = true;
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
        { id: 'raise', label: '前面へ', onClick: () => ctx.store.raiseSticker(stickerId) },
        { id: 'finish', label: '清書する', icon: 'pencil' as const, onClick: () => void finishAsset(ctx, assetId) },
        { id: 'ask', label: '言葉で修正', icon: 'ask' as const, onClick: () => askAboutAsset(ctx, assetId) },
      ];
    };
    ctx.stickerTools.value = tools;
    return () => {
      ctx.slotHints.value = false;
      if (ctx.stickerTools.peek() === tools) ctx.stickerTools.value = null;
    };
  }, [ctx]);

  const count = ownArt(store.assets.value).length;

  // 自分のスマホ（カメラとしてつないだもの）からイラストが届いたら、気づけるように:
  // 「スマホで撮る」の窓を閉じ、お知らせを出し、イラスト一覧のその 1 枚が見える所までスクロールして、短く光らせる。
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
    ctx.toast({ text: `スマホからイラストが届きました（${last.label}）`, tone: 'good', ttl: 5000 });
    // 一覧に描かれてから、その 1 枚まで動かして光らせる
    setTimeout(() => {
      const el = document.querySelector<HTMLElement>(`[data-testid=panel-sushi] [data-asset-id="${CSS.escape(last.id)}"]`);
      if (!el) return;
      el.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
      el.setAttribute('data-arrived', 'true');
      setTimeout(() => el.removeAttribute('data-arrived'), 1800);
    }, 120);
  }, [store.assets.value]);
  const asked = useComputed(() => requestsFor(store.requests.value ?? [], 'sticker').length > 0).value;

  // 言葉でリクエストが使えないとき（ホストが設定していない・ホストがいない）は、入口も「使えない」見た目と、同じ理由の 1 行
  const askOff = askOffReason(ctx);
  const askArt = () => {
    if (askOff) return;
    // 欄はパネルの下に固定してある。カーソルを置く。欄が本当に無いときだけ、読みこみ直しを勧める
    if (!focusAsk()) ctx.toast({ text: 'リクエストの欄が見つかりません。ページを再読み込みしてください', tone: 'warn' });
  };

  // 例の札: 内容包の例（あれば）→ 無ければ、どのポスターにも合う 4 つ
  const examples = useComputed(() => {
    const ex = ctx.packs.pack.value?.art?.examples;
    return (ex && ex.length > 0 ? ex : DEFAULT_EXAMPLES).slice(0, 4);
  }).value;

  return (
    <PanelShell
      mission="sushi"
      title="イラスト"
      guide={<TabAbilities title="このタブでできること" lead={<>ポスターにスタンプや絵を足せます。<b>足さなくてもかまいません。</b></>} items={[]} />}
      ask={<AskSeam ctx={ctx} target="sticker" examples={examples} placeholder={ART_ASK_PLACEHOLDER} />}
      data-testid="panel-sushi"
    >
      <StampSection ctx={ctx} />
      <PanelSection title="絵を足す">
        <Ways askOff={askOff?.text ?? null} onPhone={() => setPhoneQr(true)} onAsk={askArt} onFile={() => setCutout(true)} />
      </PanelSection>
      <PanelSection title="イラスト一覧" note={count > 0 ? `${count}個` : undefined}>
        <div data-guide="lane" class={s.lane}>
          {count > 0 ? <LaneStrip ctx={ctx} /> : <p class={s.empty} data-testid="lane-empty">{EMPTY_LANE}</p>}
        </div>
      </PanelSection>
      <SlotsSection ctx={ctx} />
      {asked && (
        <PanelSection title="リクエストしたイラスト">
          <AskResultsSeam ctx={ctx} target="sticker" onUse={(assetId) => placeOnSheet(ctx, assetId)} />
        </PanelSection>
      )}
      <MoreSettings ctx={ctx} />
      {phoneQr && <PhoneDialog ctx={ctx} onClose={() => setPhoneQr(false)} />}
      {cutout && CutoutSheet && <CutoutSheet ctx={ctx} source="file" onClose={() => setCutout(false)} />}
    </PanelShell>
  );
};

// ───── スタンプ ─────

/** この画面で、はじめてスタンプを置いたことを知らせたか */
let firstStampTold = false;

function StampSection({ ctx }: { ctx: Ctx }) {
  const [group, setGroup] = useState<StampGroup>('mark');
  const [busy, setBusy] = useState<string | null>(null);
  const theme = ctx.store.design.value.theme;
  const canEdit = ctx.store.canEdit.value;
  const list = STAMPS.filter((x) => x.group === group);
  const tint = stampHex(ctx, STAMP_DEFAULT_COLOR);
  // 引いて置く: 押したまま動かすと、イラスト一覧の絵と同じ引き方で舞台へ持っていける。
  // 素材がまだ無ければ作ってから持ち上げる（作っているあいだに離したら、ふつうのクリック＝押して置く）
  const startDrag = (e: PointerEvent, d: StampDef) => {
    if (!canEdit || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const el = e.currentTarget as HTMLElement;
    let released = false;
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      released = true;
      cleanup();
    };
    const cleanup = () => {
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
    };
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
    const thumb = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(stampSvg(d, tint, 96))}`;
    void stampAsset(ctx, d, STAMP_DEFAULT_COLOR)
      .then((assetId) => {
        cleanup();
        if (released) return;
        beginAssetDrag(e, { ctx, assetId, thumb, label: d.label, el, scrollAxis: 'y' });
      })
      .catch(() => cleanup());
  };
  const press = async (id: string) => {
    if (busy) return;
    setBusy(id);
    try {
      const sid = await placeStamp(ctx, id);
      // はじめの 1 回だけ、置いた所と、そのあとできることを知らせる（元に戻すつき）
      if (sid && !firstStampTold) {
        firstStampTold = true;
        ctx.toast({ text: 'スタンプを置きました。引くと動かせます', tone: 'good', ttl: 4000, action: { label: '元に戻す', run: () => ctx.store.removeSticker(sid) } });
      }
    } finally {
      setBusy(null);
    }
  };
  return (
    <section class={s.stamps} data-guide="stamps" data-testid="stamps">
      <div class={s.stampHead}>
        <h3 class={s.stampTitle}>スタンプ</h3>
        <div class={s.stampTabs} role="tablist" aria-label="スタンプの種類">
          {STAMP_GROUPS.map((g) => (
            <button type="button" role="tab" aria-selected={group === g.id ? 'true' : 'false'} class={s.stampTab} onClick={() => setGroup(g.id)} data-testid={`stamp-group-${g.id}`}>
              {g.label}
            </button>
          ))}
        </div>
      </div>
      <div class={s.stampGrid} role="tabpanel" data-group={group}>
        {list.map((d) => (
          <button
            type="button"
            class={s.stamp}
            data-wide={d.w > 40 ? 'true' : undefined}
            data-busy={busy === d.id ? 'true' : undefined}
            disabled={!canEdit}
            title={`${d.label}（押すか、引いてポスターに置けます）`}
            aria-label={`スタンプ「${d.label}」をポスターに置く`}
            onClick={(e) => {
              if (shouldSwallowClick()) {
                e.preventDefault();
                return;
              }
              void press(d.id);
            }}
            onPointerDown={(e) => startDrag(e, d)}
            onDragStart={(e) => e.preventDefault()}
            data-testid={`stamp-${d.id}`}
            style={{ background: theme.palette.paper, touchAction: 'pan-y' }}
            // 自分で描いた SVG（外から来た文字は入らない）
            dangerouslySetInnerHTML={{ __html: stampSvg(d, tint) }}
          />
        ))}
      </div>
      <p class={s.stampNote}>押すと、ポスターのいま見えている所に置かれます。ポスターへ引いて置くこともできます</p>
    </section>
  );
}

// ───── 3 つの入口 ─────

/** 3 つの入口。1 行ずつ、何ができるかの説明つき */
function Ways({ askOff, onPhone, onAsk, onFile }: { askOff?: string | null; onPhone: () => void; onAsk: () => void; onFile: () => void }) {
  const ways: { icon: IconName; label: string; note: string; run: () => void; testid: string }[] = [
    { icon: 'phone', label: 'スマホで撮る', note: '紙に描いた絵を撮ると、まわりを切り抜いて使えます', run: onPhone, testid: 'add-phone' },
    { icon: 'ask', label: '言葉でリクエスト', note: '描いてほしいものを言葉で伝えます', run: onAsk, testid: 'add-ask' },
    { icon: 'upload', label: '画像を追加', note: 'パソコンにある画像を使います', run: onFile, testid: 'add-file' },
  ];
  return (
    <div>
      <div class={s.ways} data-guide="add-art" data-testid="add-picture" role="group" aria-label="絵を足す">
        {ways.map((w) => {
          const off = w.testid === 'add-ask' && !!askOff;
          return (
            <button type="button" class={s.way} onClick={w.run} data-testid={w.testid} disabled={off} aria-describedby={off ? 'add-ask-off' : undefined}>
              <span class={s.wayIcon} aria-hidden="true">
                <Icon name={w.icon} size={18} />
              </span>
              <span class={s.wayText}>
                <b>{w.label}</b>
                <small>{off ? askOff : w.note}</small>
              </span>
              <Icon name="chevronRight" size={16} class={s.wayGo} />
            </button>
          );
        })}
      </div>
      {askOff && <span id="add-ask-off" hidden>{askOff}</span>}
    </div>
  );
}

/** 「スマホで撮る」: QR コードだけを大きく。読み取ると、スマホが撮影の画面で開く */
function PhoneDialog({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  // 自分のパソコンに出す QR には、自分を入れる（読んだスマホは、別のメンバーではなく自分のカメラになる。役 P2）
  const me = ctx.store.me.value;
  const camUrl = camLinkFor({ link: ctx.link, uid: ctx.store.uid, me: me ? { name: me.name, avatar: me.avatar } : null, fallback: ctx.inviteUrl });
  return (
    <Dialog
      open
      onClose={onClose}
      title="スマホで撮る"
      actions={
        <Button variant="primary" onClick={onClose} data-testid="cam-close">
          閉じる
        </Button>
      }
    >
      <div class={s.camQr} data-testid="cam-qr">
        <QRCard url={camUrl} size={typeof window !== 'undefined' && window.innerHeight < 600 ? 120 : 168} caption="スマホのカメラで読み取ると、撮影の画面が開きます" />
        <p class={s.camTip}>
          <PaperIcon />
          <span>紙に描いたイラストを撮ると、全員のイラスト一覧に届きます</span>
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

// ───── 細かい設定（たたむ）: 協力者の表し方・イラストのタッチ ─────

function MoreSettings({ ctx }: { ctx: Ctx }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // お知らせの〔変更〕（タッチ）が押されたら、開いて、タッチの棚まで動く
  const ask = touchChangeAsk.value;
  const first = useRef(ask);
  useEffect(() => {
    if (ask === first.current) return;
    setOpen(true);
    setTimeout(() => ref.current?.querySelector('[data-guide="touch"]')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 60);
  }, [ask]);
  return (
    <div class={s.more} data-open={open ? 'true' : undefined} ref={ref} data-testid="art-more">
      <button type="button" class={s.moreHead} aria-expanded={open ? 'true' : 'false'} onClick={() => setOpen(!open)} data-testid="art-more-toggle">
        <Icon name="chevronRight" size={16} class={s.moreChevron} />
        細かい設定
        <small>協力者の表し方・イラストのタッチ</small>
      </button>
      {open && (
        <div class={s.moreBody}>
          <NamesSection ctx={ctx} />
          <TouchSection ctx={ctx} openShelf={ask !== first.current} />
        </div>
      )}
    </div>
  );
}

// ───── タッチを選ぶ ─────

const SHELF_ITEMS = ART_STYLES.map((x) => ({ id: x.id, label: x.label, group: x.group, url: x.thumb }));

function TouchSection({ ctx, openShelf }: { ctx: Ctx; openShelf?: boolean }) {
  const { store } = ctx;
  const style = store.artStyle.value;
  const sampleId = style?.sampleId ?? null;
  const sample = sampleId ? ART_STYLES.find((x) => x.id === sampleId) ?? null : null;
  const rec = useComputed(() => recommendedTouch(store.design.value.theme)).value;
  const canEdit = store.canEdit.value;
  // 選んだあとは、1 行にたたむ（棚は大きいので、ほかのものを下に押しやらない）
  const [open, setOpen] = useState(!style || !!openShelf);
  // 外れたら棚を開く。ほかの人が選んだ・リクエストの案から決まったときは、たたんで名前を見せる
  useEffect(() => {
    setOpen(!style);
  }, [!!style]);
  useEffect(() => {
    if (openShelf) setOpen(true);
  }, [openShelf]);

  if (style && !open) {
    return (
      <PanelSection title="イラストのタッチ">
        <div class={s.touchNow} data-testid="art-style" data-guide="touch">
          <span class={s.touchThumb}>{sample ? <img src={sample.thumb} alt="" draggable={false} /> : <Icon name="sparkle" size={22} />}</span>
          <span class={s.touchText}>
            <b>{style.label}</b>
            <span>これから描くイラストは、このタッチでそろいます</span>
          </span>
          <Button size="sm" variant="plain" onClick={() => setOpen(true)} disabled={!canEdit} data-testid="art-style-change">
            変更
          </Button>
        </div>
      </PanelSection>
    );
  }
  return (
    <div class={s.shelfWrap} data-guide="touch">
      <p class={s.subTitle}>イラストのタッチ</p>
      <p class={s.hint}>言葉でリクエストしたイラストを、このタッチで描きます</p>
      <StyleShelf
        columns={3}
        items={SHELF_ITEMS}
        groups={ART_GROUPS}
        value={sampleId}
        recommended={rec ? [rec] : []}
        disabled={!canEdit}
        onPick={(id) => {
          if (id === sampleId) {
            store.setArtStyle(null);
            return;
          }
          store.setArtStyle(styleFromSample(id));
          setOpen(false);
        }}
      />
      {style && (
        <div class={s.shelfFoot}>
          <Button size="sm" variant="quiet" onClick={() => store.setArtStyle(null)} disabled={!canEdit} data-testid="art-style-reset">
            タッチを外す
          </Button>
          <Button size="sm" variant="plain" onClick={() => setOpen(false)} data-testid="art-style-close">
            閉じる
          </Button>
        </div>
      )}
    </div>
  );
}

// ───── 協力者の呼び方 ─────

function NamesSection({ ctx }: { ctx: Ctx }) {
  const { store } = ctx;
  const mode = store.design.value.flags.participantNames;
  const parts = ctx.packs.pack.value.participants;
  const keys = ['A', 'B', 'C'] as const;
  const letters = keys.map((k) => parts?.[k]?.letter || k).join('・');
  const sushi = keys.map((k) => parts?.[k]?.sushi || parts?.[k]?.letter || k).join('・');
  return (
    <PanelSection title="協力者の表し方">
      <div data-guide="names">
      <Segmented<'letter' | 'sushi'>
        block
        label="協力者の表し方"
        value={mode}
        onChange={(v) => store.setFlag('participantNames', v)}
        options={[
          { value: 'letter', label: letters, disabled: !store.canEdit.value },
          { value: 'sushi', label: 'すしの名前', disabled: !store.canEdit.value },
        ]}
      />
      </div>
      <p class={s.hint} data-testid="names-preview">
        ポスターでは「{mode === 'letter' ? letters : sushi}」と表示されます
      </p>
    </PanelSection>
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

/** 絵を置ける場所: ポスターに決まった枠がある 8 か所（いちばん目立つ「タイトルの横の大きい絵」を先頭に）。1 行ずつ（小さい絵・名前・〔選ぶ〕） */
const SLOT_ORDER: SlotId[] = ['hero', 'group', 'place:self', 'place:screen', 'place:beyond', 'participant:A', 'participant:B', 'participant:C'];

function SlotsSection({ ctx }: { ctx: Ctx }) {
  const { store } = ctx;
  const labels = useComputed(() => slotLabels(ctx.packs.pack.value)).value;
  const slots = store.design.value.slots;
  const assets = store.assets.value;
  const paper = store.design.value.theme.palette.paper;
  const [open, setOpen] = useState<{ id: SlotId; anchor: Box } | null>(null);
  const dragging = !!assetDrag.value;
  const root = useRef<HTMLDivElement>(null);
  const filled = SLOT_ORDER.filter((id) => !!slots[id]).length;

  const openFor = (id: SlotId) => {
    const el = root.current?.querySelector<HTMLElement>(`[data-drop-slot="${CSS.escape(id)}"]`);
    if (!el) return;
    const r = el.getBoundingClientRect();
    setOpen({ id, anchor: { x: r.left, y: r.top, w: r.width, h: r.height } });
  };

  // 舞台で「＋」（空いている場所）が押されたら、その行まで動いて、〔選ぶ〕と同じ窓を開く
  const picked = ctx.slotPicked.value;
  useEffect(() => {
    if (!picked || !SLOT_IDS.includes(picked)) return;
    ctx.slotPicked.value = null;
    const el = root.current?.querySelector<HTMLElement>(`[data-drop-slot="${CSS.escape(picked)}"]`);
    if (!el) return;
    el.scrollIntoView({ block: 'nearest', behavior: 'auto' });
    requestAnimationFrame(() => openFor(picked));
  }, [picked]);

  return (
    <PanelSection title="絵を置ける場所" note={dragging ? 'ここにドロップできます' : `${filled}/${SLOT_ORDER.length}`}>
      <p class={s.hint0}>ポスターに決まった枠がある場所です。空いている所は、ポスターに点線の枠で出ます</p>
      <div ref={root} class={s.slotList} data-dragging={dragging ? 'true' : undefined} data-guide="slots">
        {SLOT_ORDER.map((id) => {
          const a = slots[id] ? assets.find((x) => x.id === slots[id]) ?? null : null;
          const l = labels[id];
          return (
            <div class={s.slotRow} data-drop-slot={id} data-filled={a ? 'true' : undefined} data-testid={`slot-${id}`}>
              <span class={s.slotArt} style={a ? { background: paper } : undefined}>
                {a ? <ArtThumb ctx={ctx} asset={a} size={32} /> : <span class={s.slotEmpty} aria-hidden="true" />}
              </span>
              <span class={s.slotText}>
                <b>{l.label}</b>
                <small>{a ? a.label : l.sub}</small>
              </span>
              <Button size="sm" variant="plain" onClick={() => openFor(id)} data-testid={`slot-pick-open-${id}`} aria-label={`${l.label}に入れる絵を選ぶ`}>
                {a ? '変更' : '選ぶ'}
              </Button>
            </div>
          );
        })}
      </div>
      {open && <SlotPopover ctx={ctx} slot={open.id} anchor={open.anchor} label={labels[open.id].label} onClose={() => setOpen(null)} />}
    </PanelSection>
  );
}

function SlotPopover({ ctx, slot, anchor, label, onClose }: { ctx: Ctx; slot: SlotId; anchor: Box; label: string; onClose: () => void }) {
  const { store } = ctx;
  // スタンプの素材は出さない（自分たちで足した絵だけ）
  const assets = ownArt(store.assets.value);
  const cur = store.design.value.slots[slot] ?? null;
  const paper = store.design.value.theme.palette.paper;
  const canEdit = store.canEdit.value;
  return (
    <Popover open anchor={anchor} onClose={onClose} label={`${label}に入れる絵を選ぶ`} prefer={['left', 'bottom', 'top']} width={268} autoFocus data-testid="slot-popover">
      <p class={s.popTitle}>{label}に入れる絵</p>
      {assets.length === 0 ? (
        <p class={s.hint}>まだイラストがありません。「絵を足す」の3つから足せます</p>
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
            外す
          </Button>
        </div>
      )}
    </Popover>
  );
}

export default Sushi;
