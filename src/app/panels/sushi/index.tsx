/**
 * ステップ 5「イラスト」。イラストを用意して（撮る・言葉でリクエスト・画像を追加）、一覧からポスターへ置く。
 *
 *   見出し → いまやること（GuideCard）→ 3 つの入口 → イラスト一覧 → アイコン（協力者・図の行・グループ）
 *   → 協力者の呼び方 → リクエストしたイラスト → タッチを選ぶ（見本の棚）
 *   （まだイラストが無いあいだは、タッチの棚を一覧のすぐ下に出す）
 *
 * - 舞台の道具は「イラストを置く・動かす」（stickers）
 * - 選んだイラストの操作は、パネルではなく、舞台の上の、そのイラストのそばの帯に出す（押す場所と、変わる物を近くに置くため）。
 *   帯は編集の舞台（src/editor）が描く（「文字の後ろへ」「外す」と、大きさ・回転のつまみ）。ここからは ctx.stickerTools で
 *   「前面へ」「清書する」「言葉で修正」を足す
 * - いちばん下に「言葉でリクエスト」（イラストを描く・清書・修正）
 */
import { useComputed } from '@preact/signals';
import { useEffect, useState } from 'preact/hooks';
import type { PanelComponent } from '../../../contracts/app.ts';
import type { AssetMeta } from '../../../contracts/assets.ts';
import type { SlotId } from '../../../contracts/design.ts';
import { ART_GROUPS, ART_STYLES, styleFromSample } from '../../../ai/styles.ts';
import { camLinkFor } from '../../phone/camLink.ts';
import { Button, Dialog, Icon, Popover, PanelSection, PanelShell, QRCard, Segmented, StyleShelf, type Box, type IconName } from '../../../ui/index.ts';
import { requestsFor } from '../../ask/logic.ts';
import type { AppContextX } from '../../context.ts';
import { GuideCard } from '../../guide/GuideCard.tsx';
import { stepInfo } from '../../guide/steps.ts';
import { useCutoutSheet } from '../../shared/cutoutSheet.ts';
import { LaneStrip, askAboutAsset, assetDrag, assignSlot, finishAsset, focusAsk, placeOnSheet, slotLabels } from '../../lane/index.ts';
import { AskResultsSeam, AskSeam } from './AskSeam.tsx';
import { askOffReason } from '../../ask/offReason.ts';
import { recommendedTouch } from './touch.ts';
import s from './sushi.module.css';

const STEP = stepInfo('sushi');
const EXAMPLES = ['まぐろのにぎり', 'えびとたまご', 'のれん', '湯のみ'];
const EMPTY_LANE = 'まだイラストがありません。スマホで撮るか、言葉でリクエストしてみましょう';
export const ART_ASK_PLACEHOLDER = '言葉でリクエスト（例：まぐろとえび）';

type Ctx = AppContextX;

const Sushi: PanelComponent = ({ ctx: c }) => {
  const ctx = c as Ctx;
  const { store } = ctx;
  const [phoneQr, setPhoneQr] = useState(false);
  const [cutout, setCutout] = useState(false);
  // 写真の画面は、はじめて開くときに読む（読めるまでの一瞬は何も出さない）
  const CutoutSheet = useCutoutSheet(cutout);

  // このステップのあいだは、舞台でイラストを置く・動かす。選んだイラストのそばの帯に、このステップの操作を足す
  useEffect(() => {
    ctx.tool.value = 'stickers';
    const tools = (stickerId: string) => {
      const st = ctx.store.design.peek().stickers[stickerId];
      const assetId = st?.assetId;
      if (!assetId) return [];
      return [
        { id: 'raise', label: '前面へ', onClick: () => ctx.store.raiseSticker(stickerId) },
        { id: 'finish', label: '清書する', icon: 'pencil' as const, onClick: () => void finishAsset(ctx, assetId) },
        { id: 'ask', label: '言葉で修正', icon: 'ask' as const, onClick: () => askAboutAsset(ctx, assetId) },
      ];
    };
    ctx.stickerTools.value = tools;
    return () => {
      if (ctx.tool.peek() === 'stickers') ctx.tool.value = 'view';
      if (ctx.stickerTools.peek() === tools) ctx.stickerTools.value = null;
    };
  }, [ctx]);

  const count = store.assets.value.length;
  const asked = useComputed(() => requestsFor(store.requests.value ?? [], 'sticker').length > 0).value;

  // 言葉でリクエストが使えないとき（ホストが設定していない・ホストがいない）は、入口も「使えない」見た目と、同じ理由の 1 行
  const askOff = askOffReason(ctx);
  const askArt = () => {
    if (askOff) return;
    // 欄はパネルの下に固定してある。カーソルを置く。欄が本当に無いときだけ、読みこみ直しを勧める
    if (!focusAsk()) ctx.toast({ text: 'リクエストの欄が見つかりません。ページを再読み込みしてください', tone: 'warn' });
  };

  return (
    <PanelShell
      mission="sushi"
      title={STEP.heading}
      who={STEP.who ?? undefined}
      guide={<GuideCard ctx={ctx} />}
      ask={<AskSeam ctx={ctx} target="sticker" examples={EXAMPLES} placeholder={ART_ASK_PLACEHOLDER} />}
      data-testid="panel-sushi"
    >
      {/* 3 つの入口は、イラストが 0 個でも何個でも、いつもここに出す（「いまやること」の行は文だけで、ここが光る。
          行はできるとたたまれるので、2 枚目を足したい人・あとから来た人が入口を見失わないように） */}
      <Ways compact={count > 0} askOff={askOff?.text ?? null} onPhone={() => setPhoneQr(true)} onAsk={askArt} onFile={() => setCutout(true)} />
      <PanelSection title="イラスト一覧" note={count > 0 ? `${count}個` : undefined}>
        <div data-guide="lane" class={s.lane}>
          {count > 0 ? <LaneStrip ctx={ctx} /> : <p class={s.empty} data-testid="lane-empty">{EMPTY_LANE}</p>}
        </div>
      </PanelSection>
      {/* まだ 1 つも無いあいだは、タッチを先に（描く前に選ぶもの）。
          イラストがそろってきたら、一覧からドラッグして落とす先（アイコン）を一覧のすぐ下に置き、棚は下の「言葉でリクエスト」の欄のそばへ */}
      {count === 0 && <TouchSection ctx={ctx} />}
      {count > 0 && <SlotsSection ctx={ctx} />}
      <NamesSection ctx={ctx} />
      {asked && (
        <PanelSection title="リクエストしたイラスト">
          <AskResultsSeam ctx={ctx} target="sticker" onUse={(assetId) => placeOnSheet(ctx, assetId)} />
        </PanelSection>
      )}
      {count === 0 && <SlotsSection ctx={ctx} />}
      {count > 0 && <TouchSection ctx={ctx} />}
      {phoneQr && <PhoneDialog ctx={ctx} onClose={() => setPhoneQr(false)} />}
      {cutout && CutoutSheet && <CutoutSheet ctx={ctx} source="file" onClose={() => setCutout(false)} />}
    </PanelShell>
  );
};

// ───── 3 つの入口 ─────

/** compact: イラストが 1 個でも入ったあと。同じ場所のまま低い形（アイコンと文字を横に並べる）にして、一覧とアイコンの欄を上げる */
function Ways({ compact, askOff, onPhone, onAsk, onFile }: { compact?: boolean; askOff?: string | null; onPhone: () => void; onAsk: () => void; onFile: () => void }) {
  // label は折ってよい所で区切る（せまいパネルでは「言葉で／リクエスト」の 2 行に。文の途中では折らない）
  const ways: { icon: IconName; label: string[]; run: () => void; testid: string }[] = [
    { icon: 'phone', label: ['スマホで', '撮る'], run: onPhone, testid: 'add-phone' },
    { icon: 'ask', label: ['言葉で', 'リクエスト'], run: onAsk, testid: 'add-ask' },
    { icon: 'upload', label: ['画像を', '追加'], run: onFile, testid: 'add-file' },
  ];
  return (
    <div class={s.waysWrap}>
    <div class={s.ways} data-compact={compact ? 'true' : undefined} data-guide="add-art" data-testid="add-picture" role="group" aria-label="イラストを用意する">
      {ways.map((w) => (
        <button
          type="button"
          class={s.way}
          onClick={w.run}
          data-testid={w.testid}
          disabled={w.testid === 'add-ask' && !!askOff}
          aria-describedby={w.testid === 'add-ask' && askOff ? 'add-ask-off' : undefined}
        >
          <span class={s.wayIcon} aria-hidden="true">
            <Icon name={w.icon} size={compact ? 18 : 22} />
          </span>
          <span class={s.wayLabel}>
            {w.label.map((part) => (
              <span class={s.wayPart}>{part}</span>
            ))}
          </span>
        </button>
      ))}
    </div>
    {askOff && (
      <p class={s.waysOff} id="add-ask-off" data-testid="add-ask-off">
        言葉でリクエスト：{askOff}
      </p>
    )}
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
        <QRCard url={camUrl} size={168} caption="スマホのカメラで読み取ると、撮影の画面が開きます" />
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

// ───── タッチを選ぶ ─────

const SHELF_ITEMS = ART_STYLES.map((x) => ({ id: x.id, label: x.label, group: x.group, url: x.thumb }));

function TouchSection({ ctx }: { ctx: Ctx }) {
  const { store } = ctx;
  const style = store.artStyle.value;
  const sampleId = style?.sampleId ?? null;
  const sample = sampleId ? ART_STYLES.find((x) => x.id === sampleId) ?? null : null;
  const rec = useComputed(() => recommendedTouch(store.design.value.theme)).value;
  const canEdit = store.canEdit.value;
  // 選んだあとは、1 行にたたむ（棚は大きいので、ほかのものを下に押しやらない）
  const [open, setOpen] = useState(!style);
  // 外れたら棚を開く。ほかの人が選んだ・リクエストの案から決まったときは、たたんで名前を見せる
  useEffect(() => {
    setOpen(!style);
  }, [!!style]);

  if (style && !open) {
    return (
      <PanelSection title="イラストのタッチ">
        <div class={s.touchNow} data-testid="art-style">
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
    <div class={s.shelfWrap}>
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
    <PanelSection title="協力者の呼び方">
      <div data-guide="names">
      <Segmented<'letter' | 'sushi'>
        block
        label="協力者の呼び方"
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

function SlotsSection({ ctx }: { ctx: Ctx }) {
  const { store } = ctx;
  const labels = useComputed(() => slotLabels(ctx.packs.pack.value)).value;
  const slots = store.design.value.slots;
  const assets = store.assets.value;
  const paper = store.design.value.theme.palette.paper;
  const [open, setOpen] = useState<{ id: SlotId; anchor: Box } | null>(null);
  const dragging = !!assetDrag.value;
  const groups: { key: string; title: string; ids: SlotId[] }[] = [
    { key: 'people', title: '協力者', ids: ['participant:A', 'participant:B', 'participant:C'] },
    { key: 'rows', title: '図の行', ids: ['place:self', 'place:screen', 'place:beyond'] },
    { key: 'group', title: 'グループ', ids: ['group'] },
  ];
  return (
    <PanelSection title="アイコン" note={dragging ? 'ここにドロップできます' : undefined}>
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
                    aria-label={`${labels[id].label}（${labels[id].sub}）${a ? `：${a.label}` : '：未設定'}`}
                    onClick={(e) => {
                      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                      setOpen({ id, anchor: { x: r.left, y: r.top, w: r.width, h: r.height } });
                    }}
                  >
                    <span class={s.tileArt} style={a ? { background: paper } : undefined}>
                      {a ? <ArtThumb ctx={ctx} asset={a} size={40} /> : <span class={s.tileEmpty}><Icon name="plus" size={16} /></span>}
                    </span>
                    {/* 「グループのアイコン」は、組の見出し（グループ）と重なるので、タイルでは「のアイコン」を落とす */}
                    <span class={s.tileLabel}>{labels[id].label.replace(/のアイコン$/, '')}</span>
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

function SlotPopover({ ctx, slot, anchor, label, onClose }: { ctx: Ctx; slot: SlotId; anchor: Box; label: string; onClose: () => void }) {
  const { store } = ctx;
  const assets = store.assets.value;
  const cur = store.design.value.slots[slot] ?? null;
  const paper = store.design.value.theme.palette.paper;
  const canEdit = store.canEdit.value;
  return (
    <Popover open anchor={anchor} onClose={onClose} label={`「${label}」のイラストを選ぶ`} prefer={['left', 'bottom', 'top']} width={268} autoFocus data-testid="slot-popover">
      <p class={s.popTitle}>「{label}」に使うイラスト</p>
      {assets.length === 0 ? (
        <p class={s.hint}>まだイラストがありません。スマホで撮るか、言葉でリクエストしてみましょう</p>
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
