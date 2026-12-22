/**
 * スタンプの段: 種類の並び → 升 → 「ここにないスタンプ」を作る小さな欄。
 *
 * - 升は、押すとポスターに置ける。押したままドラッグすると、好きな場所に置ける。
 * - 「ここにないスタンプ」: ほしいものを入力 → store.request(text, 'stamp') → できた順に「作ったスタンプ」の種類に入る。
 *   案の一覧（ボード）は開かない。スタンプは、ここだけで完結する。
 * - 「作ったスタンプ」は、1 つも無いあいだは出さない。ルームの全員に同じものが並ぶ。
 */
import { useComputed } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { AiRequest } from '../../../contracts/ai.ts';
import { Button, Dialog, Icon } from '../../../ui/index.ts';
import { viewOf } from '../../ask/logic.ts';
import { askOffReason } from '../../ask/offReason.ts';
import type { AppContextX } from '../../context.ts';
import { beginAssetDrag, inUse, removeAsset, shouldSwallowClick, undoPlaced } from '../../lane/index.ts';
import { STAMPS, STAMP_GROUPS, stampSvg, type StampGroup } from './stamps.ts';
import { STAMP_DEFAULT_COLOR, madeAsset, madeStamps, placeMade, placeStamp, stampAsset, stampHex, type MadeStamp } from './stampPlace.ts';
import s from './sushi.module.css';

/** この画面で、はじめてスタンプを置いたことを知らせたか */
let firstStampTold = false;
/** この画面から送った、いちばん新しいスタンプのリクエスト（できた・うまくいかなかったの 1 行を出す相手） */
let sentId: string | null = null;

export const STAMP_TEXT_MAX = 20;
/** 1 回のリクエストで届く数 */
const PER_REQUEST = 3;

type Group = StampGroup | 'made';

/** 自分が最後に送った、スタンプのリクエスト */
function myLatest(list: readonly AiRequest[], uid: string): AiRequest | null {
  let best: AiRequest | null = null;
  for (const r of list) if (r.target === 'stamp' && r.by === uid && (!best || r.at > best.at)) best = r;
  return best;
}

export function StampSection({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  const [group, setGroup] = useState<Group>('mark');
  const [busy, setBusy] = useState<string | null>(null);
  const [removing, setRemoving] = useState<MadeStamp | null>(null);
  const theme = store.design.value.theme;
  const canEdit = store.canEdit.value;
  const tint = stampHex(ctx, STAMP_DEFAULT_COLOR);

  const made = useComputed(() => madeStamps(store.assets.value)).value;
  const req = useComputed(() => myLatest(store.requests.value ?? [], store.uid)).value;
  const view = req ? viewOf(req, store.options.value?.[req.id], store.helperAlive.value) : null;
  const working = view?.state === 'working' || view?.state === 'arriving';
  const arrived = req ? made.filter((m) => m.reqId === req.id).length : 0;
  const waiting = working ? Math.max(0, PER_REQUEST - arrived) : 0;

  // 「作ったスタンプ」が空になったら（全部削除した・うまくいかなかった）、はじめの種類に戻る
  const hasMade = made.length > 0 || waiting > 0;
  const shown: Group = group === 'made' && !hasMade ? 'mark' : group;
  const groups: { id: Group; label: string }[] = hasMade ? [...STAMP_GROUPS, { id: 'made', label: '作ったスタンプ' }] : STAMP_GROUPS;

  // 新しく入ったものは、少しのあいだ、やわらかく光る（開いたときからあったものは光らない）
  const seen = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const keys = made.map((m) => m.key).join(',');
  useEffect(() => {
    const now = made.map((m) => m.key);
    if (!seen.current) {
      seen.current = new Set(now);
      return;
    }
    const add = now.filter((k) => !seen.current!.has(k));
    if (add.length === 0) return;
    for (const k of add) seen.current.add(k);
    setFresh((f) => new Set([...f, ...add]));
    setTimeout(() => setFresh((f) => new Set([...f].filter((k) => !add.includes(k)))), 2600);
  }, [keys]);

  // 引いて置く: 押したまま動かすと、イラスト一覧の絵と同じ引き方で舞台へ持っていける。
  // 素材がまだ無ければ作ってから持ち上げる（作っているあいだに離したら、ふつうのクリック＝押して置く）
  const startDrag = (e: PointerEvent, label: string, asset: () => Promise<string>, picture: () => Promise<string>) => {
    if (!canEdit || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const el = e.currentTarget as HTMLElement;
    let released = false;
    const cleanup = () => {
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
    };
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      released = true;
      cleanup();
    };
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
    void Promise.all([asset(), picture()])
      .then(([assetId, thumb]) => {
        cleanup();
        if (!released) beginAssetDrag(e, { ctx, assetId, thumb, label, el, scrollAxis: 'y' });
      })
      .catch(() => cleanup());
  };

  const press = async (key: string, place: () => Promise<string | null>) => {
    if (busy) return;
    setBusy(key);
    try {
      const sid = await place();
      // はじめの 1 回だけ、置いた所と、そのあとできることを知らせる（元に戻すつき）
      if (sid && !firstStampTold) {
        firstStampTold = true;
        ctx.toast({ text: 'スタンプを置きました。ドラッグで動かせます', tone: 'good', ttl: 4000, action: { label: '元に戻す', run: () => undoPlaced(ctx, sid) } });
      }
    } finally {
      setBusy(null);
    }
  };
  const onClick = (e: MouseEvent, key: string, place: () => Promise<string | null>) => {
    if (shouldSwallowClick()) {
      e.preventDefault();
      return;
    }
    void press(key, place);
  };

  return (
    <section class={s.stamps} data-guide="stamps" data-testid="stamps">
      <h3 class={s.stampTitle}>スタンプ</h3>
      <div class={s.stampTabs} role="tablist" aria-label="スタンプの種類">
        {groups.map((g) => (
          <button key={g.id} type="button" role="tab" aria-selected={shown === g.id ? 'true' : 'false'} class={s.stampTab} onClick={() => setGroup(g.id)} data-testid={`stamp-group-${g.id}`}>
            {g.label}
          </button>
        ))}
      </div>
      <div class={s.stampGrid} role="tabpanel" data-group={shown}>
        {shown !== 'made' &&
          STAMPS.filter((x) => x.group === shown).map((d) => (
            <button
              key={d.id}
              type="button"
              class={s.stamp}
              data-wide={d.w > 40 ? 'true' : undefined}
              data-busy={busy === d.id ? 'true' : undefined}
              disabled={!canEdit}
              title={d.label}
              aria-label={`スタンプ「${d.label}」をポスターに置く`}
              onClick={(e) => onClick(e, d.id, () => placeStamp(ctx, d.id))}
              onPointerDown={(e) => startDrag(e, d.label, () => stampAsset(ctx, d, STAMP_DEFAULT_COLOR), async () => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(stampSvg(d, tint, 96))}`)}
              onDragStart={(e) => e.preventDefault()}
              data-testid={`stamp-${d.id}`}
              style={{ background: theme.palette.paper, touchAction: 'pan-y' }}
              // 自分で描いた SVG（外から来た文字は入らない）
              dangerouslySetInnerHTML={{ __html: stampSvg(d, tint) }}
            />
          ))}
        {shown === 'made' && (
          <>
            {Array.from({ length: waiting }, (_, i) => (
              <span key={`w${i}`} class={s.stampWait} aria-hidden="true" data-testid="stamp-wait" />
            ))}
            {made.map((m) => (
              <span key={m.key} class={s.madeCell} data-fresh={fresh.has(m.key) ? 'true' : undefined}>
                <button
                  type="button"
                  class={s.stamp}
                  data-busy={busy === m.key ? 'true' : undefined}
                  disabled={!canEdit}
                  title={m.asset.label}
                  aria-label={`スタンプ「${m.asset.label}」をポスターに置く`}
                  onClick={(e) => onClick(e, m.key, () => placeMade(ctx, m))}
                  onPointerDown={(e) => startDrag(e, m.asset.label, () => madeAsset(ctx, m.key, STAMP_DEFAULT_COLOR), () => tinted(m.asset.thumb, tint))}
                  onDragStart={(e) => e.preventDefault()}
                  data-testid="stamp-made"
                  data-made={m.key}
                  style={{ background: theme.palette.paper, touchAction: 'pan-y' }}
                >
                  <span class={s.madePic} style={{ background: tint, maskImage: cssUrl(m.asset.thumb), WebkitMaskImage: cssUrl(m.asset.thumb) }} />
                </button>
                {canEdit && (
                  <button type="button" class={s.madeX} onClick={() => setRemoving(m)} aria-label={`スタンプ「${m.asset.label}」を削除`} title="削除" data-testid="stamp-made-remove">
                    <Icon name="close" size={11} stroke={3} />
                  </button>
                )}
              </span>
            ))}
          </>
        )}
      </div>
      <MakeBox
        ctx={ctx}
        working={working}
        done={view?.state === 'done' && arrived > 0 && req?.id === sentId}
        say={view?.state === 'done' ? view.options.say : ''}
        step={Math.min(PER_REQUEST, arrived + 1)}
        failed={req && req.id === sentId ? failText(view, arrived) : null}
        onSent={() => setGroup('made')}
      />
      {removing && (
        <Dialog
          open
          onClose={() => setRemoving(null)}
          title={`スタンプ「${removing.asset.label}」を削除しますか？`}
          text={removing.ids.some((id) => inUse(store.design.value, id)) ? '全員の画面から削除されます。ポスターに置いたものも消えます' : '全員の画面から削除されます'}
          actions={
            <>
              <Button variant="quiet" onClick={() => setRemoving(null)}>
                キャンセル
              </Button>
              <Button
                variant="danger"
                icon="close"
                onClick={() => {
                  for (const id of removing.ids) removeAsset(ctx, id);
                  setRemoving(null);
                }}
                data-testid="stamp-made-remove-ok"
              >
                削除
              </Button>
            </>
          }
        />
      )}
    </section>
  );
}

const FAILED = '作れませんでした。もう一度お試しください';

/** うまくいかなかったときの 1 行（理由が分かっていれば、その理由）。うまくいった・途中なら null */
function failText(view: ReturnType<typeof viewOf> | null, arrived: number): string | null {
  if (!view) return null;
  if (view.state === 'error') return /もう一度リクエスト/.test(view.message) ? FAILED : view.message;
  if (view.state === 'refused' || (view.state === 'done' && arrived === 0)) return FAILED;
  return null;
}

/** いつもの返事は「できました」。別のものを描いたとき（「ロゴの代わりに、カメラの絵にしました」など）は、その一言をそのまま */
function doneSay(say: string): string {
  const t = (say ?? '').trim().replace(/。+$/, '');
  return !t || /^スタンプを\d+つ作りました$/.test(t) ? 'できました' : t;
}

/** 「ここにないスタンプ」: ほしいものを入力して、その場で作る小さな欄 */
function MakeBox({ ctx, working, done, say, step, failed, onSent }: { ctx: AppContextX; working: boolean; done: boolean; say: string; step: number; failed: string | null; onSent: () => void }) {
  const [text, setText] = useState('');
  const off = askOffReason(ctx);
  const canEdit = ctx.store.canEdit.value;
  const ready = !off && canEdit && !working && text.trim().length > 0;
  const send = () => {
    if (!ready) return;
    const id = ctx.store.request(Array.from(text.trim()).slice(0, STAMP_TEXT_MAX).join(''), 'stamp');
    if (!id) return;
    sentId = id;
    setText('');
    onSent();
  };
  const line = off ? off.text : working ? `作っています…（${step}/${PER_REQUEST}）` : failed ? failed : done ? `${doneSay(say)}。押すとポスターに置けます` : null;
  return (
    <div class={s.make} data-off={off ? 'true' : undefined} data-testid="stamp-make">
      <p class={s.makeHead}>
        <b>ここにないスタンプ</b>
        <span>ほしいものを入力すると、その場で作れます</span>
      </p>
      <div class={s.makeRow}>
        <input
          type="text"
          class={s.makeInput}
          value={text}
          maxLength={STAMP_TEXT_MAX}
          placeholder="例：電球、スマホ、虫めがね"
          aria-label="作りたいスタンプ"
          disabled={!!off || !canEdit}
          enterKeyHint="send"
          onInput={(e) => setText((e.currentTarget as HTMLInputElement).value)}
          onKeyDown={(e) => {
            // 変換を決める Enter では送らない
            if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) send();
          }}
          data-testid="stamp-make-input"
        />
        <Button size="sm" variant="primary" disabled={!ready} busy={working} onClick={send} data-testid="stamp-make-send">
          作る
        </Button>
      </div>
      {line && (
        <p class={s.makeLine} role="status" data-tone={!off && !working && failed ? 'warn' : undefined} data-testid="stamp-make-line">
          {line}
          {off?.hostAction && (
            <button type="button" class={s.makeKey} onClick={() => (ctx.hostDrawer.value = true)}>
              APIキーを入力
            </button>
          )}
        </p>
      )}
    </div>
  );
}

function cssUrl(u: string): string {
  return `url("${u.replace(/"/g, '%22')}")`;
}

const tints = new Map<string, Promise<string>>();
/** 黒い線の絵を、その色に塗ったもの（引っぱっているあいだに見せる絵） */
function tinted(src: string, hex: string): Promise<string> {
  const key = `${hex}|${src.length}|${src.slice(-48)}`;
  let p = tints.get(key);
  if (!p) {
    p = new Promise<string>((resolve) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const g = c.getContext('2d');
        if (!g) return resolve(src);
        g.drawImage(img, 0, 0);
        g.globalCompositeOperation = 'source-in';
        g.fillStyle = hex;
        g.fillRect(0, 0, c.width, c.height);
        resolve(c.toDataURL('image/png'));
      };
      img.onerror = () => resolve(src);
      img.src = src;
    });
    tints.set(key, p);
  }
  return p;
}
