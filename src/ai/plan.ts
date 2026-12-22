/**
 * 読みとり役の返事を、信じてよい形にする（純粋な処理）。
 *
 * 返事は PLAN_SCHEMA の形で来るはずだが、外から来た値なので、1 つずつ確かめる。
 * 足りないもの・こわれたものは捨てる。「ちょうど 3 つ」などの数の決まりは、ここで見て、
 * 呼ぶ側がもう 1 回たのむか決める。
 */
import { isHex } from '../contracts/design.ts';
import type { BlockId } from '../contracts/content.ts';
import type { ArrangeProposal, ArtJob, ArtJobKind, DirectorPlan, LookProposal, PlanKind } from './prompts.ts';
import { SCALABLE_BLOCKS, TEXT_LIMITS } from './prompts.ts';

const PALETTE_KEYS = ['paper', 'ink', 'accent', 'mark', 'soft', 'line'] as const;
const JOB_KINDS: ArtJobKind[] = ['NEW', 'COMPANION', 'EDIT', 'FINISH'];
export const MAX_ART_JOBS = 4;

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown): string => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim() : '');
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** 画面に出す前に、文字数で切る（サロゲートペアを割らない） */
export function cut(s: string, max: number): string {
  const chars = Array.from(s);
  return chars.length <= max ? s : chars.slice(0, max).join('');
}

// ───── 画面に出る文字の安全弁 ─────
// 台本（prompts.ts）でも決めてあるが、守られないことがある。画面に「生成」「AI」「モデル」の字を出さない。
// 「生成り」（きなり。色の名前）は、かなに置きかえる。それでも残る欄は、その欄だけ安全な形にする。
// 描き役へ渡す英語の注文（subject・style・colors・notes・promptEn）は画面に出ないので、さわらない。
const BANNED = /生成|AI|ＡＩ|モデル/;

/** 画面に出す文字を、出してよい形にする。だめなら fallback（名前は「案1」、説明は空） */
export function screenText(s: string, fallback = ''): string {
  const t = s.replace(/生成り/g, 'きなり');
  return BANNED.test(t) ? fallback : t;
}

function safePlan(plan: DirectorPlan): DirectorPlan {
  return {
    ...plan,
    // 言葉だけの返事は長いので、出してはいけない言葉のある文だけを落とす
    say: plan.kind === 'talk' ? (plan.say.match(/[^。.!?！？]+[。.!?！？]*\s*/g) ?? []).map((x) => screenText(x)).join('').trim() : screenText(plan.say),
    themes: plan.themes.map((t, i) => ({ ...t, label: screenText(t.label, `案${i + 1}`), hint: screenText(t.hint), why: screenText(t.why ?? '') })),
    art: plan.art.map((a, i) => ({ ...a, label: screenText(a.label, `イラスト${i + 1}`), styleLabel: screenText(a.styleLabel) })),
    arranges: plan.arranges.map((a, i) => ({ ...a, label: screenText(a.label, `配置${i + 1}`), hint: screenText(a.hint), why: screenText(a.why) })),
    choices: plan.choices.map((c, i) => ({ ...c, label: screenText(c.label, `案${i + 1}`), hint: screenText(c.hint), why: screenText(c.why ?? '') })),
  };
}

export function validProposal(v: unknown): LookProposal | null {
  const p = rec(v);
  const label = text(p.label);
  const t = rec(p.tokens);
  const pal = rec(t.palette);
  if (!label) return null;
  if (!PALETTE_KEYS.every((k) => isHex(pal[k]))) return null;
  if (Object.keys(rec(t.fonts)).length === 0) return null;
  return {
    label,
    hint: text(p.hint),
    why: text(p.why),
    tokens: t as unknown as LookProposal['tokens'],
    typeScale: num(p.typeScale),
    figureMaxScale: num(p.figureMaxScale),
  };
}

export function validJob(v: unknown): ArtJob | null {
  const j = rec(v);
  const job = JOB_KINDS.includes(j.job as ArtJobKind) ? (j.job as ArtJobKind) : null;
  const subject = text(j.subject);
  const style = text(j.style);
  if (!job || !subject || !style) return null;
  return {
    label: text(j.label) || 'イラスト',
    job,
    subject: cut(subject, 1200),
    styleLabel: text(j.styleLabel),
    // 持ち札の文（450 字ほど）に、題材に合わせた書き足しが付く。末尾の決まり（影なし・色なし）が切れない長さに
    style: cut(style, 1600),
    colors: cut(text(j.colors), 400),
    notes: cut(text(j.notes), 600),
  };
}

const SCALABLE = new Set<string>(SCALABLE_BLOCKS);

/** 配置の案。layout の中身（読めるか・おさまるか）は、呼ぶ側が測って決める。ここでは形だけ */
export function validArrange(v: unknown): ArrangeProposal | null {
  const p = rec(v);
  const label = text(p.label);
  if (!label) return null;
  const blockScale: ArrangeProposal['blockScale'] = [];
  for (const b of arr(p.blockScale)) {
    const r = rec(b);
    if (typeof r.block === 'string' && SCALABLE.has(r.block) && num(r.scale) > 0) blockScale.push({ block: r.block as BlockId, scale: num(r.scale) });
  }
  return {
    label,
    hint: text(p.hint),
    why: text(p.why),
    layout: cut(text(p.layout), 2000),
    blockScale: blockScale.slice(0, 12),
    typeScale: num(p.typeScale),
    figureMaxScale: num(p.figureMaxScale),
  };
}

/** advice の order の 1 つ（"theme:0" など）。読めなければ null */
export function parseOrder(s: string): { kind: 'theme' | 'arrange' | 'choice'; index: number } | null {
  const m = /^\s*(theme|arrange|choice)s?\s*:\s*(\d{1,2})\s*$/.exec(s);
  return m ? { kind: m[1] as 'theme' | 'arrange' | 'choice', index: Number(m[2]) } : null;
}

const KINDS: PlanKind[] = ['themes', 'art', 'arrange', 'advice', 'choices', 'refuse', 'talk'];

export interface CheckedPlan {
  plan: DirectorPlan;
  /** 数の決まりを満たしているか（満たさなければ、呼ぶ側がもう 1 回たのむ） */
  complete: boolean;
  /** 使えるものが 1 つでもあるか */
  usable: boolean;
}

/** 返事の文（JSON）を確かめる。読めなければ null */
export function checkPlan(raw: string): CheckedPlan | null {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    // ``` で囲まれていることがある
    const m = /\{[\s\S]*\}/.exec(raw);
    if (!m) return null;
    try {
      json = JSON.parse(m[0]);
    } catch {
      return null;
    }
  }
  const o = rec(json);
  const kind = o.kind;
  if (!KINDS.includes(kind as PlanKind)) return null;
  const themes = arr(o.themes).map(validProposal).filter((p): p is LookProposal => p !== null);
  const art = arr(o.art).map(validJob).filter((j): j is ArtJob => j !== null).slice(0, MAX_ART_JOBS);
  const choices = arr(o.choices)
    .map((c) => {
      const r = rec(c);
      const label = text(r.label);
      const followText = text(r.followText);
      return label && followText ? { label, hint: text(r.hint), why: text(r.why), followText } : null;
    })
    .filter((c): c is { label: string; hint: string; why: string; followText: string } => c !== null)
    .slice(0, 4);
  const arranges = arr(o.arranges).map(validArrange).filter((a): a is ArrangeProposal => a !== null).slice(0, 3);
  const order = arr(o.order).map(text).filter((x) => parseOrder(x) !== null).slice(0, 6);
  const plan: DirectorPlan = safePlan({ kind: kind as PlanKind, say: text(o.say), themes: themes.slice(0, 3), art, arranges, choices, order });
  switch (kind as PlanKind) {
    case 'arrange':
      return { plan, complete: arr(o.arranges).length === 3 && arranges.length === 3, usable: arranges.length >= 1 };
    case 'advice': {
      // order が指すカードのうち、実際にあるもの（無ければ、あるものを順に）
      const exists = (x: string) => {
        const r = parseOrder(x)!;
        const list = r.kind === 'theme' ? plan.themes : r.kind === 'arrange' ? plan.arranges : plan.choices;
        return r.index < list.length;
      };
      const n = plan.order.filter(exists).length || plan.themes.length + plan.arranges.length + plan.choices.length;
      return { plan, complete: n >= 1, usable: n >= 1 };
    }
    case 'themes':
      return { plan, complete: arr(o.themes).length === 3 && themes.length === 3, usable: themes.length >= 1 };
    case 'art':
      return { plan, complete: art.length >= 1, usable: art.length >= 1 };
    case 'choices':
      return { plan, complete: choices.length >= 1, usable: choices.length >= 1 };
    case 'talk':
      return { plan: { ...plan, choices: plan.choices.slice(0, 3) }, complete: text(o.say) !== '', usable: text(o.say) !== '' };
    case 'refuse':
      return { plan, complete: true, usable: true };
  }
}

/** 文字数の決まり */
export const LIMITS = TEXT_LIMITS;
