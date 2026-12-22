/**
 * 見た目をためすときの「おさまる文字の大きさ」さがしと、ためし中の始め方（ふんいき・ことばの案・ならべ方が使う）。
 *
 * 決まり:
 * - 測る係（probe）があれば、ためす前に、紙におさまるいちばん大きい文字の倍率をさがす（この端末の内容包で。どこにも送らない）
 * - テーマだけの案は max(いまの倍率, 1) から探す（lookStartScale。小さいまま残さない）
 * - 900ms で終わらなければ、先に今の大きさでためしを見せ、わかったら差しかえる（そのあいだ、ためし中が自分のままなら）
 * - 測る係が無ければ、今の大きさのまま（おさまりの目もりが、はみ出しを正しく出す）
 * - 何度も押されたら、最後に押したものだけを使う
 */
import { signal } from '@preact/signals';
import type { ReadonlySignal, Signal } from '@preact/signals';
import type { ContentPack } from '../../contracts/content.ts';
import type { DesignState, LayoutPreset } from '../../contracts/design.ts';
import { normalizeLayout } from '../../contracts/design.ts';
import type { PreviewPatch, TryState } from '../../contracts/app.ts';
import type { AppContextX } from '../context.ts';
import { isOverflowTrial, markOverflowTrial, markVoteTrial, type VoteTrial } from '../guide/voteTrial.ts';
import { undoMine } from '../room/undoMark.ts';
import type { PosterProbeEx } from '../../poster/index.ts';
import { lookTrialLabel, presetTrialLabel, sizeChangeText, type Look, type LookWhat } from './logic.ts';
import { lookComboLabel, lookHistoryLabel } from '../../store/lookLabel.ts';

export interface FitAnswer {
  typeScale: number;
  fits: boolean;
  overflowY: number;
}

const cache = new WeakMap<ContentPack, Map<string, FitAnswer>>();
const FIT_TIMEOUT_MS = 12000;

function fitKey(d: DesignState): string {
  // 絵は高さに効かない
  const { stickers: _s, slots: _sl, ...rest } = d;
  return JSON.stringify(rest);
}

/** おさまる文字の倍率。測る係が無い・時間切れなら null、新しい呼び出しに打ち切られたら 'cancelled' */
export async function fitFor(ctx: AppContextX, design: DesignState, purpose = 'trial'): Promise<FitAnswer | null | 'cancelled'> {
  const probe = ctx.probe.peek();
  if (!probe) return null;
  const pack = ctx.packs.pack.peek();
  let memo = cache.get(pack);
  if (!memo) cache.set(pack, (memo = new Map()));
  const key = fitKey(design);
  const hit = memo.get(key);
  if (hit) return hit;
  try {
    const r = (await Promise.race([
      (probe as PosterProbeEx).fitTypeScale(design, pack, { purpose }),
      new Promise<null>((res) => setTimeout(() => res(null), FIT_TIMEOUT_MS)),
    ])) as (FitAnswer & { cancelled?: boolean }) | null;
    if (!r) return null;
    if (r.cancelled) return 'cancelled';
    if (!Number.isFinite(r.typeScale) || !Number.isFinite(r.overflowY)) return null;
    const ans = { typeScale: r.typeScale, fits: !!r.fits, overflowY: r.overflowY };
    memo.set(key, ans);
    if (memo.size > 60) memo.delete(memo.keys().next().value as string);
    return ans;
  } catch {
    return null;
  }
}

/** 測る係で、そのデザインのはみ出し（px）を測る。測れなければ null */
export async function overflowOf(ctx: AppContextX, design: DesignState, purpose: string): Promise<number | null> {
  const probe = ctx.probe.peek();
  if (!probe) return null;
  try {
    const r = (await probe.render(design, { pack: ctx.packs.pack.peek(), purpose } as Parameters<typeof probe.render>[1])) as { metrics: { overflowY: number } | null; cancelled?: boolean };
    if (r.cancelled || !r.metrics || !Number.isFinite(r.metrics.overflowY)) return null;
    return r.metrics.overflowY;
  } catch {
    return null;
  }
}

// ───── いま「あわせている」もの（カードにくるくるを出す） ─────

const pendingMap = new WeakMap<AppContextX, Signal<string | null>>();
function pendingOf(ctx: AppContextX): Signal<string | null> {
  let s = pendingMap.get(ctx);
  if (!s) pendingMap.set(ctx, (s = signal<string | null>(null)));
  return s;
}
export function fittingKey(ctx: AppContextX): ReadonlySignal<string | null> {
  return pendingOf(ctx);
}

let seq = 0;
/** クリックで当てる順番（あとからのクリックだけが、前のクリックを打ち切る） */
let applySeq = 0;

interface TrialPlan {
  /** 押したもの（くるくるを出す場所の印） */
  key: string;
  /** 文字の大きさのほかの変更 */
  patch: PreviewPatch;
  /** 文字の倍率をここから下げてさがす */
  startScale: number;
  /** 帯の言葉。from = いま反映されている倍率、to = プレビューする倍率 */
  label: (from: number, to: number, fits: boolean | null, checking: boolean) => string;
  apply: (scale: number, fits: boolean | null) => void;
  /** ならびの前・次（ためしの帯の〔‹〕〔›〕と ← →） */
  step?: TryState['step'];
  /** 投票で決まるもののプレビュー（向き）。帯の主ボタンが「この案に投票」「この案に決定」になる（./guide/voteTrial.ts） */
  vote?: VoteTrial;
  /** false なら測らずに startScale のまま見せる（色だけを替えるとき。文字の幅は変わらない） */
  measure?: boolean;
  /** のぞき見（カードにのせているあいだだけ。帯を出さず、舞台の左上の札だけ）。label は名前だけにする */
  peek?: boolean;
}

/**
 * ならびの i 番目をためすための「前・次」。端ではその側を省く。
 * go(j) は j 番目をためす（呼ばれた側が tryOut で差しかえる）。
 */
export function stepAt(i: number, n: number, go: (j: number) => void): TryState['step'] | undefined {
  if (!(n > 1) || i < 0 || i >= n) return undefined;
  return {
    prev: i > 0 ? () => go(i - 1) : undefined,
    next: i < n - 1 ? () => go(i + 1) : undefined,
    at: `${i + 1}/${n}`,
  };
}

/** 文字の大きさをあわせてから、ためし中にする */
async function startFittedTrial(ctx: AppContextX, plan: TrialPlan): Promise<void> {
  const my = (seq += 1);
  const pending = pendingOf(ctx);
  const before = ctx.trying.peek();
  const d = ctx.store.design.peek();
  const design: DesignState = {
    ...d,
    ...(plan.patch as Partial<DesignState>),
    layout: plan.patch.layout ? normalizeLayout(plan.patch.layout, d.layout) : d.layout,
    type: { scale: plan.startScale },
  };

  let shown: (() => void) | null = null;
  const show = (scale: number, fits: boolean | null, checking: boolean) => {
    const raw = () => plan.apply(scale, fits);
    const apply = plan.vote ? markVoteTrial(raw, plan.vote) : fits === false ? markOverflowTrial(raw) : raw;
    if (plan.peek) peekApplies.add(apply);
    if (plan.peek && checking) peekChecking.add(apply);
    shown = apply;
    // 帯は「いま反映されている大きさ」とくらべて言う（探しはじめた値とはくらべない）
    const from = ctx.store.design.peek().type.scale;
    ctx.tryOut({
      label: plan.label(from, scale, fits, checking),
      patch: { ...plan.patch, type: { scale } },
      apply,
      ...(plan.step ? { step: plan.step } : {}),
      ...(plan.peek ? { peek: true } : {}),
    });
  };
  // パネルを替えたら（ミッションが進んだら）、あとから届いた答えでためしを始めない
  const panelAtStart = ctx.panel.peek();
  const stillMine = () => my === seq && ctx.panel.peek() === panelAtStart;

  if (!ctx.probe.peek() || plan.measure === false) {
    show(plan.startScale, null, false);
    return;
  }
  pending.value = plan.key;
  let early = false;
  const timer = setTimeout(() => {
    // 待たせすぎない: 先に見せて、あとで差しかえる
    if (!stillMine()) return;
    const now = ctx.trying.peek();
    if (now !== before && now !== null && !isOurs(now)) return;
    early = true;
    show(plan.startScale, null, true);
  }, 900);
  const isOurs = (t: { apply: () => void } | null) => !!t && t.apply === shown;
  try {
    const ans = await fitFor(ctx, design);
    clearTimeout(timer);
    if (!stillMine() || ans === 'cancelled') return;
    // ほかのものをためしはじめていたら、じゃましない
    const now = ctx.trying.peek();
    if (early ? !isOurs(now) : now !== before) return;
    if (!ans) show(plan.startScale, null, false);
    else show(ans.typeScale, ans.fits, false);
  } finally {
    if (my === seq) pending.value = null;
  }
}

/**
 * 文字の大きさを探しはじめる倍率。
 * - 案が大きさも決めている（リクエストの案）→ その大きさ
 * - テーマだけ → max(いまの倍率, 1)。測る係は下にしか探さないので、いまの倍率から始めると、
 *   前のスタイルで小さくした文字が、標準で収まるスタイルに替えても小さいまま残る（用紙の下が空いたまま印刷される）。
 *   標準（1）より大きくしていたら、それは引きつぐ。
 * - 測る係が無いと確かめられないので、いまの倍率のまま（大きくして、はみ出させない）
 */
export function lookStartScale(current: number, look: Look, canMeasure: boolean, what: LookWhat = 'style'): number {
  if (typeof look.typeScale === 'number') return look.typeScale;
  // 色だけなら、文字の幅は変わらない。大きさはそのまま
  if (what === 'color') return current;
  return canMeasure ? Math.max(current, 1) : current;
}

/** プレビュー中の見た目が、何を重ねたものか（そのテーマを見せているあいだだけ使う） */
const lookStack = new WeakMap<object, { theme: unknown; parts: { what: LookWhat; name: string }[] }>();

/** 見た目（テーマと大きさ）をためす。当てるときは applyLook（履歴 1 件） */
export function tryLook(ctx: AppContextX, opts: { key: string; name: string; look: Look; step?: TryState['step']; what?: LookWhat }): Promise<void> {
  const { store } = ctx;
  const d = store.design.peek();
  const what: LookWhat = opts.what ?? 'style';
  // 色・フォントは、プレビュー中のテーマに重ねて選べる。重ねたものは、反映の履歴（お知らせ・元に戻すの確認）に全部の名前を出す
  const prev = lookStack.get(ctx);
  const stacked = what !== 'style' && !!prev && ctx.trying.peek()?.patch.theme === prev.theme;
  const parts = [...(stacked ? prev!.parts.filter((p) => p.what !== what) : []), { what, name: opts.name }];
  lookStack.set(ctx, { theme: opts.look.theme, parts });
  const historyName = parts.length > 1 ? lookComboLabel(parts) : opts.name;
  const start = lookStartScale(d.type.scale, opts.look, !!ctx.probe.peek(), what);
  const fig = opts.look.figureMaxScale ?? d.figure.maxScale;
  return startFittedTrial(ctx, {
    key: opts.key,
    startScale: start,
    patch: { theme: opts.look.theme, figure: { maxScale: fig } },
    step: opts.step,
    measure: !(what === 'color' && typeof opts.look.typeScale !== 'number'),
    label: (from, to, fits, checking) => lookTrialLabel(opts.name, from, to, fits, checking, what),
    apply: (scale, fits) => {
      commitLook(ctx, opts.look.theme, fig, historyName, what, scale, fits);
      lookStack.delete(ctx);
    },
  });
}

/**
 * 見た目をみんなのポスターに当てる（履歴 1 件）。本人には「スタイルを「ゆうやけ」に変更しました〔元に戻す〕」。
 * 文字の大きさも変えたら、同じお知らせに 1 文足す（お知らせの席は 1 つなので、別に出すと〔元に戻す〕を押しのける）。
 */
function commitLook(ctx: AppContextX, theme: Look['theme'], fig: number, historyName: string, what: LookWhat, scale: number, fits: boolean | null, toastText?: string): void {
  const { store } = ctx;
  const cur = store.design.peek();
  const look: { theme: Look['theme']; typeScale?: number; figureMaxScale?: number } = { theme };
  if (Math.abs(scale - cur.type.scale) > 1e-6) look.typeScale = scale;
  if (Math.abs(fig - cur.figure.maxScale) > 1e-6) look.figureMaxScale = fig;
  store.applyLook(look, historyName, what);
  const said = sizeChangeText(cur.type.scale, scale);
  let h: { id: string; by: string } | undefined;
  try {
    h = store.history?.peek()[0];
  } catch {
    h = undefined; // 履歴を読めない（試験用の店など）ときは、文字サイズの知らせだけ
  }
  // 部屋の見はり（room/events.ts）も同じ key でお知らせを出す。こちらが後から同じ席に上書きする
  if (h && h.by === store.uid) {
    ctx.toast({
      text: `${toastText ?? `${lookHistoryLabel(what, historyName)}しました`}${said ? `。${said}` : ''}`,
      tone: 'info',
      ttl: 8000,
      key: `mine:${h.id}`,
      undoOf: h.id,
      action: {
        label: '元に戻す',
        run: () => {
          if (!undoMine(store)) ctx.toast({ text: '元に戻せる操作がありません', tone: 'info', ttl: 3000 });
        },
      },
    } as Parameters<typeof ctx.toast>[0]);
  } else if (said) ctx.toast({ text: said, tone: 'info', ttl: 6000 });
  if (fits === false) ctx.toast({ text: 'まだ用紙からはみ出しています。「レイアウト」で調整できます', tone: 'warn', ttl: 7000 });
}

/** いちばん新しい履歴が自分のものなら、その説明で「〜しました〔元に戻す〕」を出す（部屋の見はりと同じ席に上書き） */
export function toastMine(ctx: AppContextX, text?: string): void {
  const { store } = ctx;
  let h: { id: string; by: string; label: string } | undefined;
  try {
    h = store.history?.peek()[0];
  } catch {
    h = undefined;
  }
  if (!h || h.by !== store.uid) return;
  ctx.toast({
    text: text ?? `${h.label}しました`,
    tone: 'info',
    ttl: 8000,
    key: `mine:${h.id}`,
    undoOf: h.id,
    action: {
      label: '元に戻す',
      run: () => {
        if (!undoMine(store)) ctx.toast({ text: '元に戻せる操作がありません', tone: 'info', ttl: 3000 });
      },
    },
  } as Parameters<typeof ctx.toast>[0]);
}

// ───── のぞき見（のせる）とクリック（みんなのポスターが変わる）─────

export interface LookPick {
  /** 押したもの（くるくるを出す場所の印） */
  key: string;
  name: string;
  look: Look;
  what?: LookWhat;
  /** 本人へのお知らせ（無ければ「スタイルを「◯◯」に変更しました」） */
  toast?: string;
  /** 履歴の文（無ければ name から作る）。店が通すのは、部分の調整の形（「図の形を変更」）だけ */
  history?: string;
  /** 文字の大きさは今のまま（測り直さない）。高さの変わらないもの（図の形）用 */
  keepSize?: boolean;
}

/**
 * のぞき見: 自分の画面のポスターだけ、その見た目にする（帯は出さない。舞台の左上の札だけ）。
 * 文字の大きさは、クリックしたときと同じ答えを先に探して見せる（のぞいたものと、押したあとが同じになるように）。
 */
export function peekLook(ctx: AppContextX, pick: LookPick): Promise<void> {
  const d = ctx.store.design.peek();
  const what: LookWhat = pick.what ?? 'style';
  const start = pick.keepSize ? d.type.scale : lookStartScale(d.type.scale, pick.look, !!ctx.probe.peek(), what);
  const fig = pick.look.figureMaxScale ?? d.figure.maxScale;
  return startFittedTrial(ctx, {
    key: pick.key,
    startScale: start,
    patch: { theme: pick.look.theme, figure: { maxScale: fig } },
    measure: !pick.keepSize && !(what === 'color' && typeof pick.look.typeScale !== 'number'),
    peek: true,
    label: () => pick.name,
    apply: (scale, fits) => commitLook(ctx, pick.look.theme, fig, pick.history ?? pick.name, what, scale, fits, pick.toast),
  });
}

/** のぞき見で出したもの（ctx.tryOut が peek の印を写さなくても、のぞき見と分かるように apply で覚える） */
const peekApplies = new WeakSet<object>();
/** のぞき見のうち、文字の大きさをまだ探している途中のもの（クリックしたら測り直す） */
const peekChecking = new WeakSet<object>();
export function isPeekTrial(t: TryState | null | undefined): boolean {
  return !!t && (!!t.peek || peekApplies.has(t.apply));
}

/** のぞき見をやめる（探している途中の答えも捨てる）。のぞき見でないプレビュー（タイトルの帯など）は消さない */
export function endPeek(ctx: AppContextX): void {
  seq += 1;
  pendingOf(ctx).value = null;
  if (isPeekTrial(ctx.trying.peek())) ctx.stopTrying();
}

/**
 * クリック: みんなのポスターを、その見た目に変える。用紙に収まる文字の大きさを探してから当てる。
 * どうしても入りきらないときは confirm で聞く（false ならやめる）。当てたら true。
 */
export async function applyLookNow(ctx: AppContextX, pick: LookPick, confirm?: (name: string) => Promise<boolean>): Promise<boolean> {
  const { store } = ctx;
  if (!store.canEdit.peek()) return false;
  // のせ直し（のぞき見）では打ち切らない。打ち切るのは、あとから別のものをクリックしたときだけ
  const my = (applySeq += 1);
  seq += 1; // 探している途中ののぞき見の答えは捨てる
  const pending = pendingOf(ctx);
  const d = store.design.peek();
  const what: LookWhat = pick.what ?? 'style';
  const start = pick.keepSize ? d.type.scale : lookStartScale(d.type.scale, pick.look, !!ctx.probe.peek(), what);
  const fig = pick.look.figureMaxScale ?? d.figure.maxScale;
  // のぞき見で、もう同じものの答えが出ていれば、それを使う（待たせない）
  const t = ctx.trying.peek();
  let scale = start;
  let fits: boolean | null = null;
  const measure = !!ctx.probe.peek() && !pick.keepSize && !(what === 'color' && typeof pick.look.typeScale !== 'number');
  if (t && isPeekTrial(t) && t.patch.theme === pick.look.theme && t.patch.type && !peekChecking.has(t.apply)) {
    scale = t.patch.type.scale;
    fits = isOverflowTrial(t) ? false : null;
  } else if (measure) {
    pending.value = pick.key;
    try {
      const design: DesignState = { ...d, theme: pick.look.theme, figure: { maxScale: fig }, type: { scale: start } };
      // のせ直しで測る係が別の測りを始めると、こちらは打ち切られる。そのときは測り直す（3 回まで）
      let ans: Awaited<ReturnType<typeof fitFor>> = 'cancelled';
      for (let i = 0; i < 3 && ans === 'cancelled'; i += 1) {
        ans = await fitFor(ctx, design, 'apply');
        if (my !== applySeq) return false;
      }
      if (ans && ans !== 'cancelled') {
        scale = ans.typeScale;
        fits = ans.fits;
      }
    } finally {
      if (pending.peek() === pick.key) pending.value = null;
    }
  }
  if (my !== applySeq) return false;
  if (fits === false && confirm && !(await confirm(pick.name))) return false;
  try {
    commitLook(ctx, pick.look.theme, fig, pick.history ?? pick.name, what, scale, fits, pick.toast);
  } catch (e) {
    console.warn('[look] 反映できなかった', e);
    ctx.toast({ text: '変更できませんでした。もう一度お試しください', tone: 'warn' });
    return false;
  }
  // のぞき見は、当てたものと同じなので、もう要らない
  if (isPeekTrial(ctx.trying.peek())) ctx.stopTrying();
  return true;
}

/**
 * ならべ方をためす。当てるときは applyPreset（文字の大きさはおさまるものに）。
 * opts.density: 余白も替えて見せる・当てる（向きの見こみが「はみ出しを自動調整」と同じ答えで、余白も動かしたとき）。
 * opts.vote: 向きのカードのプレビュー（投票とホストの決定で決まる。帯に「全員に反映」を出さない）。
 * opts.decide: ホストの「この案に決定」のときに呼ぶ（ふつうの当て方の代わり）。
 */
export function tryPreset(
  ctx: AppContextX,
  preset: LayoutPreset,
  step?: TryState['step'],
  opts: { density?: number; vote?: VoteTrial; decide?: () => void } = {},
): Promise<void> {
  const { store } = ctx;
  const d = store.design.peek();
  const start = preset.type?.scale ?? d.type.scale;
  const figure = preset.figure ?? d.figure;
  const layout = normalizeLayout(preset.layout, d.layout);
  const density = typeof opts.density === 'number' && Number.isFinite(opts.density) && Math.abs(opts.density - d.theme.density) > 1e-6 ? opts.density : undefined;
  return startFittedTrial(ctx, {
    key: `preset:${preset.id}`,
    startScale: start,
    patch: { orientation: preset.orientation, layout, figure: { maxScale: figure.maxScale }, ...(density !== undefined ? { theme: { ...d.theme, density } } : {}) },
    step,
    vote: opts.vote,
    label: (from, to, fits, checking) => presetTrialLabel(preset.name, from, to, fits, checking),
    apply: (scale) => {
      if (opts.decide) {
        opts.decide();
        return;
      }
      const p = { ...preset, type: { scale }, figure: { maxScale: figure.maxScale } };
      // 余白も、同じ書きこみで（履歴 1 件。「元に戻す」1 回で全部戻る）
      if (density !== undefined) store.applyPreset(p, { density });
      else store.applyPreset(p);
    },
  });
}
