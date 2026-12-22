/**
 * 1行に収める（fit）。
 *
 * 1 回目（fitPass）: 測る状態にする（すべて 1 倍・折り返しなし）→ まとめて読む（レイアウトは 1 回）→ まとめて書く。
 * 2 回目（fitVerify、次のフレーム）: 縮めた行とカードだけを読み、まだはみ出すものを直す。ふつうは何も変わらない。
 * どちらも、読む → 書くの順を 1 回だけ。行ごとの読み書きの往復はしない。ResizeObserver も使わない。
 *
 * DOM の約束（poster.css と描く部品が守る）:
 *   [data-fg]          行のまとまり。--fit（文字の倍率）をここに書く。[data-fit-min] があれば、その下限。
 *                      [data-fit-wrap] があれば、下限でも入らず折り返すときの倍率
 *   [data-fit]         1行に収める行（display:block, white-space:nowrap）。中に .p-fi（inline）が 1 つ
 *   [data-card]        図のカード。--cf（中身ぜんたいの倍率）をここに書く。中身は .p-card-in
 *   [data-stack]       横にならべた列（cols）。下限まで縮めても収まらない行があれば、data-stacked を付けて縦に積む
 *                      [data-stack-min] があれば、1 列がその幅（ポスター座標の px）より狭いときも積む
 */
import { FIT_MIN } from '../contracts/poster.ts';

export interface FitStats {
  shrunk: number;
  broken: number;
  /** 縮めたカード */
  cardsShrunk: number;
  /** 縮めても収まらないカード（id） */
  cardsOver: string[];
}

const EPS = 0.5;
const SAFETY = 0.998;
/** はみ出しとみなす割合（0.1%。1000px の行で 1px） */
const TOL = 1.001;

/** 幅は getBoundingClientRect で小数まで読む（行とその中身は同じ倍率で縮むので、比は拡大・縮小に左右されない） */
function w(el: Element): number {
  return el.getBoundingClientRect().width;
}

function lineGroup(line: HTMLElement): HTMLElement {
  return (line.closest('[data-fg]') as HTMLElement | null) ?? line;
}

/** [data-fit-set="名前"] が同じまとまり（とカード）を、いちばん小さい倍率にそろえる（場面の図: 同じ役の行を同じ大きさに）。無いものは、そのまま */
function alignSets(fit: Map<HTMLElement, number>): void {
  const low = new Map<string, number>();
  for (const [el, f] of fit) {
    const s = el.getAttribute('data-fit-set');
    if (s) low.set(s, Math.min(low.get(s) ?? 1, f));
  }
  for (const el of fit.keys()) {
    const s = el.getAttribute('data-fit-set');
    if (s) fit.set(el, low.get(s)!);
  }
}

function round3(n: number): number {
  return Math.floor(n * 1000) / 1000;
}

interface LineRead {
  el: HTMLElement;
  group: HTMLElement;
  card: HTMLElement | null;
  avail: number;
  nat: number;
  /** 横にならぶ短いリスト（[data-stack]）の中なら、その全体の幅（縦に積んだときの幅） */
  stack: HTMLElement | null;
  stackW: number;
}

function inner(el: HTMLElement): HTMLElement {
  return (el.querySelector(':scope > .p-fi') as HTMLElement | null) ?? el;
}

function cardAvail(card: HTMLElement): { avail: number; content: number } {
  const cs = getComputedStyle(card);
  const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  const inn = card.querySelector(':scope > .p-card-in') as HTMLElement | null;
  return { avail: card.clientHeight - pad, content: inn ? inn.offsetHeight : 0 };
}

/** 1 回目。結果の数を返す */
export function fitPass(root: HTMLElement): FitStats {
  const lines = Array.from(root.querySelectorAll<HTMLElement>('[data-fit]'));
  const cards = Array.from(root.querySelectorAll<HTMLElement>('[data-card]'));
  // ── 書く（測る状態へ。属性 1 つで全部を 1 倍・折り返しなしにする）
  root.setAttribute('data-measuring', '');
  // ── 読む（ここでレイアウトが 1 回だけ走る）
  const cardReads = cards.map((c) => ({ el: c, ...cardAvail(c) }));
  const stackW = new Map<HTMLElement, number>();
  const reads: LineRead[] = lines.map((el) => {
    const stack = el.closest('[data-stack]') as HTMLElement | null;
    if (stack && !stackW.has(stack)) stackW.set(stack, w(stack));
    return {
      el,
      group: lineGroup(el),
      card: el.closest('[data-card]') as HTMLElement | null,
      avail: w(el),
      nat: w(inner(el)),
      stack,
      stackW: stack ? (stackW.get(stack) ?? 0) : 0,
    };
  });
  // ── 計算
  const cf = new Map<HTMLElement, number>();
  let cardsShrunk = 0;
  for (const c of cardReads) {
    let f = 1;
    if (c.content > c.avail + EPS && c.content > 0) f = Math.max(FIT_MIN, round3(((c.avail - EPS) / c.content) * SAFETY));
    if (f < 1) cardsShrunk += 1;
    cf.set(c.el, f);
  }
  alignSets(cf);
  const floorOf = (r: LineRead, c: number) => {
    const minAttr = parseFloat(r.group.getAttribute('data-fit-min') ?? '');
    return Math.min(1, (Number.isFinite(minAttr) ? minAttr : FIT_MIN) / c);
  };
  // 横にならべた列: 下限まで縮めても収まらない行があれば、縦に積む（行はリストの幅いっぱいを使える）
  const stacked = new Set<HTMLElement>();
  // 1 列が data-stack-min（ポスター座標の px）より狭くなるなら、はじめから積む
  for (const st of stackW.keys()) {
    const min = parseFloat(st.getAttribute('data-stack-min') ?? '');
    const n = st.children.length;
    if (Number.isFinite(min) && n > 1 && st.offsetWidth / n < min) stacked.add(st);
  }
  for (const r of reads) {
    if (!r.stack || stacked.has(r.stack)) continue;
    if (r.nat > 0 && (r.avail / r.nat) * SAFETY < floorOf(r, 1) + 0.012) stacked.add(r.stack);
  }
  for (const r of reads) if (r.stack && stacked.has(r.stack)) r.avail = r.stackW;
  const groupFit = new Map<HTMLElement, number>();
  const groupMin = new Map<HTMLElement, number>();
  const need = new Map<HTMLElement, number>();
  for (const r of reads) {
    const c = r.card ? (cf.get(r.card) ?? 1) : 1;
    const nat = r.nat * c;
    // raw = そのままの比（下限と比べる）。want = 少し余裕をもたせた倍率
    const raw = nat > r.avail * TOL && nat > 0 ? r.avail / nat : 1;
    const want = raw < 1 ? raw * SAFETY : 1;
    need.set(r.el, raw);
    const floor = floorOf(r, c);
    groupMin.set(r.group, floor);
    groupFit.set(r.group, Math.min(groupFit.get(r.group) ?? 1, Math.max(floor, round3(want))));
  }
  // 下限まで縮めても入らず折り返すまとまり: 縮めたまま折ると、小さい字が何行にもなる。
  // [data-fit-wrap] があれば、折ると決めたときはその倍率に戻す（題: 遠くから読める大きさ）
  for (const r of reads) {
    const wrap = parseFloat(r.group.getAttribute('data-fit-wrap') ?? '');
    if (!Number.isFinite(wrap) || (need.get(r.el) ?? 1) >= (groupMin.get(r.group) ?? FIT_MIN) - 1e-6) continue;
    groupFit.set(r.group, Math.min(1, wrap));
    groupMin.set(r.group, Math.min(1, wrap));
  }
  // ── 書く
  let shrunk = 0;
  let broken = 0;
  for (const st of stackW.keys()) {
    if (stacked.has(st)) st.setAttribute('data-stacked', '');
    else st.removeAttribute('data-stacked');
  }
  for (const c of cardReads) {
    const f = cf.get(c.el) ?? 1;
    if (f < 1) c.el.style.setProperty('--cf', String(f));
    else c.el.style.removeProperty('--cf');
  }
  alignSets(groupFit);
  for (const [g, f] of groupFit) {
    if (f < 1) g.style.setProperty('--fit', String(f));
    else g.style.removeProperty('--fit');
  }
  for (const r of reads) {
    const f = groupFit.get(r.group) ?? 1;
    const want = need.get(r.el) ?? 1;
    let state = 'ok';
    if (want < (groupMin.get(r.group) ?? FIT_MIN) - 1e-6) state = 'broken';
    else if (f < 1) state = 'shrunk';
    if (state === 'broken') broken += 1;
    else if (state === 'shrunk' && want < 1) shrunk += 1;
    if (r.el.getAttribute('data-fit') !== state) r.el.setAttribute('data-fit', state);
  }
  root.removeAttribute('data-measuring');
  return { shrunk, broken, cardsShrunk, cardsOver: [] };
}

/**
 * 2 回目（次のフレーム）。縮めた行・カードだけを読み直す。
 * 返す changed が 0 なら、そこで止まっている（不動点）。
 */
export function fitVerify(root: HTMLElement, prev: FitStats): { stats: FitStats; changed: number } {
  const lines = Array.from(root.querySelectorAll<HTMLElement>('[data-fit="shrunk"]'));
  const cards = Array.from(root.querySelectorAll<HTMLElement>('[data-card]'));
  // ── 読む
  const lr = lines.map((el) => ({ el, group: lineGroup(el), avail: w(el), nat: w(inner(el)) }));
  const cr = cards.map((el) => ({ el, ...cardAvail(el) }));
  // ── 書く（直すものがあるときだけ）
  let changed = 0;
  let broken = prev.broken;
  const fixed = new Set<HTMLElement>();
  for (const r of lr) {
    if (r.nat <= r.avail * TOL || fixed.has(r.group)) continue;
    const cur = parseFloat(r.group.style.getPropertyValue('--fit')) || 1;
    const minAttr = parseFloat(r.group.getAttribute('data-fit-min') ?? '');
    const card = r.el.closest('[data-card]') as HTMLElement | null;
    const c = card ? parseFloat(card.style.getPropertyValue('--cf')) || 1 : 1;
    const floor = Math.min(1, (Number.isFinite(minAttr) ? minAttr : FIT_MIN) / c);
    const next = round3(cur * (r.avail / r.nat) * SAFETY);
    changed += 1;
    fixed.add(r.group);
    const set = r.group.getAttribute('data-fit-set');
    if (set) root.querySelectorAll<HTMLElement>(`[data-fit-set="${set}"][data-fg]`).forEach((g) => g !== r.group && g.style.setProperty('--fit', String(Math.max(floor, next))));
    if (next >= floor) r.group.style.setProperty('--fit', String(next));
    else {
      r.group.style.setProperty('--fit', String(floor));
      r.el.setAttribute('data-fit', 'broken');
      broken += 1;
    }
  }
  const cardsOver: string[] = [];
  for (const c of cr) {
    if (c.content > c.avail + 1) cardsOver.push(c.el.getAttribute('data-card') ?? '');
  }
  return { stats: { ...prev, broken, cardsOver }, changed };
}
