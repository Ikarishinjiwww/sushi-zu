/**
 * 「文を直す」の状態と、小さな決まり（画面は TextEditor.tsx）。
 * 入力中の文は自分の画面だけ（ctx.textDraft → 舞台の preview.texts）。〔保存〕で store.setTexts を 1 回呼ぶ。
 */
import type { BlockId, TitleVariantId } from '../../contracts/content.ts';
import type { OwnTitle, SetTextsResult, TextBlocked, TextField, TextValue } from '../../contracts/edits.ts';
import type { MissionId } from '../../contracts/room.ts';

export interface TextTarget {
  block: BlockId;
  /** タイトルのとき、どの案か */
  variant?: TitleVariantId;
  /** タイトルのブロックから開いた（発表者・所属の欄も出す） */
  whole?: boolean;
  /** どのタブから開いたか（タブを移ったら閉じる。直しかけがあれば、たずねる） */
  panel: MissionId;
}

/** いっしょに直している人に見せる目印（presence の text）。中身の文字は入れない */
export const targetKey = (t: Pick<TextTarget, 'block' | 'variant'>): string => (t.block === 'title' && t.variant ? `title/${t.variant}` : t.block);

export const sameText = (a: TextValue | undefined, b: TextValue | undefined): boolean => JSON.stringify(a) === JSON.stringify(b);

/** 改行を取る（行は、欄を分けて表す） */
export const oneLine = (s: string): string => s.replace(/\s*[\r\n]+\s*/g, '');

/** 行を足したり消したりできる欄か（できるなら、行の数の範囲）。数が形と結びついている欄（シールの枠・図のカードなど）は変えない */
export function rowsRange(path: string): { min: number; max: number } | null {
  if (/^title\/[^/]+\/h1$/.test(path)) return { min: 1, max: 2 };
  if (/^title\/[^/]+\/lead$/.test(path)) return { min: 0, max: 3 };
  if (/\/heading$/.test(path)) return { min: 1, max: 3 };
  if (/\/items\/\d+\/(?:cols\/\d+\/)?lines$/.test(path)) return { min: 1, max: 8 };
  return null;
}

/** 空にしてよい欄か */
const canBeEmpty = (path: string): boolean => /^title\/[^/]+\/(?:sub|lead)$/.test(path);

/** 保存する形にする: 足した空の行は落とす */
export function tidy(path: string, v: TextValue): TextValue {
  if (!Array.isArray(v)) return v.trim() ? v : '';
  return rowsRange(path) ? v.filter((x) => x.trim()) : v;
}

/** この欄を保存できない理由（無ければ null） */
export function problemOf(f: Pick<TextField, 'path' | 'maxChars' | 'original'>, value: TextValue): string | null {
  const v = tidy(f.path, value);
  const list = Array.isArray(v) ? v : [v];
  if (list.some((x) => Array.from(x).length > f.maxChars)) return `${f.maxChars}文字以内で入力してください`;
  if (canBeEmpty(f.path)) return null;
  // もとの文でも空の行（空けておきたい行）は、そのままでよい
  const orig = Array.isArray(f.original) ? f.original : [f.original];
  if (list.length === 0 || list.some((x, i) => !x.trim() && !!(orig[i] ?? 'x').trim())) return '文を入力してください';
  return null;
}

/** 欄の下に出す、書き方の 1 行（その書き方が使われている欄だけ） */
export function markHint(v: TextValue): string | null {
  const t = Array.isArray(v) ? v.join('\n') : v;
  const out: string[] = [];
  if (/\*\*[^*]+\*\*/.test(t)) out.push('**で囲んだ部分は太字になります');
  if (/\{[ABC](?:さん)?\}/.test(t)) out.push('{Aさん}などは協力者の呼び名に置き換わります');
  if (/(^|[\s,.(])_[^_]+_/.test(t)) out.push('_で囲んだ部分は斜体になります');
  return out.length ? out.join('。') : null;
}

/** 〔文を直す〕を押せない理由 */
export function blockedText(b: TextBlocked): string | null {
  if (b === 'no-key') return '招待リンクから開き直すと、文を直せます';
  if (b === 'locked') return '編集がロックされているため、文を直せません';
  if (b === 'offline') return '接続が切れているため、文を直せません';
  if (b === 'not-joined') return 'ルームに参加すると、文を直せます';
  return null;
}

export function saveError(r: Exclude<SetTextsResult, { ok: true }>): string {
  switch (r.reason) {
    case 'no-key':
    case 'locked':
    case 'offline':
    case 'not-joined':
      return blockedText(r.reason)!;
    case 'too-long':
      return '長すぎる文があります。短くしてから保存してください';
    case 'empty':
      return 'タイトルを入力してください';
    case 'voice':
      return '協力者の言葉は変更できません';
    case 'limit':
      return '直した文が多すぎます。どれかをもとの文に戻してから保存してください';
    case 'unknown':
      return '文章が入れ替わったため、保存できませんでした。閉じてから、もう一度開いてください';
    case 'host-decision':
      return 'ホストが決定した案のため、削除できるのはホストだけです';
    default:
      return '保存できませんでした。もう一度お試しください';
  }
}

/** 図のように欄が多いとき、まとまりごとに分ける（カード 1 枚ずつ・線の言葉・図の見方）。まとまりの無い欄は、開いたまま先頭に */
export function groupFields(fields: readonly TextField[]): { key: string; title: string | null; fields: TextField[] }[] {
  const out: { key: string; title: string | null; fields: TextField[] }[] = [];
  let cards = 0;
  for (const f of fields) {
    const m = /^kekka\/(heads|places|cards|relations|groups|legend)(?:\/([^/]+))?/.exec(f.path);
    const kind = m?.[1];
    const key = !kind ? '' : kind === 'cards' ? `cards/${m![2]}` : kind === 'heads' || kind === 'places' ? 'heads' : kind === 'relations' || kind === 'groups' ? 'lines' : 'legend';
    let g = out.find((x) => x.key === key);
    if (!g) {
      const title = !key ? null : key === 'heads' ? '列と行の名前' : key === 'lines' ? '線と囲みの言葉' : key === 'legend' ? '図の見方' : `カード ${(cards += 1)}`;
      g = { key, title, fields: [] };
      out.push(g);
    }
    // まとまりの名前と同じ言葉は、欄の名前からはぶく（「カード 2 の名前」→「名前」）
    g.fields.push(g.title && f.label.startsWith(`${g.title} の`) ? { ...f, label: f.label.slice(g.title.length + 2) } : f);
  }
  return out.sort((a, b) => (a.key === '' ? -1 : b.key === '' ? 1 : 0));
}

export const EMPTY_OWN: OwnTitle = { h1: [''], sub: '', lead: [] };
