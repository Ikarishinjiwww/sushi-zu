/**
 * 二人の役を呼ぶ（送る形と、返事の読み方）。台本・型番・強さは prompts.ts にだけある。
 *
 * 送るのは、たのみごと・デザインの要約（文字は入らない）・部屋の絵・ダミーで描いたポスターの絵だけ。
 */
import type { ThemeTokens } from '../contracts/design.ts';
import { AiFailure } from './errors.ts';
import type { CallTuning } from './http.ts';
import { callJson } from './http.ts';
import type { ArtJob } from './prompts.ts';
import { PAINTER, PAINTER_SYSTEM, PLAN_SCHEMA, READER, READER_REVIEW, painterInput, readerSystem } from './prompts.ts';
import { arrangeRevise } from './prompts.auto.ts';

export const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
export const ANTHROPIC_MODELS_URL = 'https://api.anthropic.com/v1/models';
export const OPENAI_URL = 'https://api.openai.com/v1/responses';
export const OPENAI_MODELS_URL = 'https://api.openai.com/v1/models';

export type ImageMedia = 'image/png' | 'image/webp' | 'image/jpeg' | 'image/gif';
export interface ImageBlock {
  type: 'image';
  source: { type: 'base64'; media_type: ImageMedia; data: string };
}
type TextBlock = { type: 'text'; text: string };
export type UserContent = (TextBlock | ImageBlock)[];
export type ReaderMessage = { role: 'user'; content: UserContent } | { role: 'assistant'; content: string };

/** 読みとり役にもう一度たのむときの、追いの一言（数の決まりを守らなかったとき） */
export const REMINDER =
  '\n\nReminder: answer with the JSON object only. For kind "themes" give exactly three complete proposals; for kind "arrange" exactly three arrangements; for kind "art" at least one complete job; for kind "advice" fill `order`; for kind "talk" fill `say`.';

export function readerHeaders(key: string): Record<string, string> {
  return {
    'x-api-key': key,
    'anthropic-version': READER.apiVersion,
    'content-type': 'application/json',
    'anthropic-dangerous-direct-browser-access': 'true',
  };
}

export function readerBody(themes: ThemeTokens[], messages: ReaderMessage[], effort: string = READER.effort): Record<string, unknown> {
  return {
    model: READER.model,
    max_tokens: READER.maxTokens,
    thinking: { type: 'adaptive' },
    output_config: { effort, format: { type: 'json_schema', schema: PLAN_SCHEMA } },
    system: [{ type: 'text', text: readerSystem(themes), cache_control: { type: 'ephemeral' } }],
    messages,
  };
}

/** 読みとり役に見せる絵と、その前に置く一言（IMAGE_LABELS） */
export interface LabelledImage {
  label: string;
  image: ImageBlock;
}

export function firstMessage(situation: unknown, images: LabelledImage[], remind = false): ReaderMessage {
  const content: UserContent = [{ type: 'text', text: JSON.stringify(situation, null, 1) + (remind ? REMINDER : '') }];
  for (const i of images) content.push({ type: 'text', text: i.label }, i.image);
  return { role: 'user', content };
}

export function reviewMessages(first: ReaderMessage, answer: string, pngs: ImageBlock[]): ReaderMessage[] {
  return [first, { role: 'assistant', content: answer }, { role: 'user', content: [{ type: 'text', text: READER_REVIEW }, ...pngs] }];
}

/** 配置の案を本物の文章で測った結果を見せて、1 回だけ直させる（最初のやりとりの続き） */
export function arrangeMessages(first: ReaderMessage, answer: string, results: string[]): ReaderMessage[] {
  return [first, { role: 'assistant', content: answer }, { role: 'user', content: [{ type: 'text', text: arrangeRevise(results) }] }];
}

export function pngBlock(base64: string): ImageBlock {
  return { type: 'image', source: { type: 'base64', media_type: 'image/png', data: base64 } };
}

/** data:image/...;base64,... を絵の欄にする（読めない形なら null） */
export function dataUrlBlock(url: string): ImageBlock | null {
  const m = /^data:(image\/(?:png|webp|jpeg|gif));base64,([A-Za-z0-9+/=]+)$/.exec(url);
  if (!m || m[2].length < 100) return null;
  return { type: 'image', source: { type: 'base64', media_type: m[1] as ImageMedia, data: m[2] } };
}

/** 読みとり役の返事から、答えの文（JSON）を取り出す */
export function readerText(json: unknown): string {
  const o = json && typeof json === 'object' ? (json as Record<string, unknown>) : {};
  if (o.stop_reason === 'refusal') throw new AiFailure('refused-text');
  if (o.stop_reason !== 'end_turn') throw new AiFailure('bad-answer');
  const content = Array.isArray(o.content) ? o.content : [];
  const text = content
    .map((b) => (b && typeof b === 'object' && (b as { type?: unknown }).type === 'text' ? String((b as { text?: unknown }).text ?? '') : ''))
    .join('');
  if (!text.trim()) throw new AiFailure('bad-answer');
  return text;
}

export async function callReader(
  fetchFn: typeof fetch,
  key: string,
  body: Record<string, unknown>,
  tuning: CallTuning,
  signal?: AbortSignal,
): Promise<string> {
  const json = await callJson(
    fetchFn,
    ANTHROPIC_URL,
    { method: 'POST', headers: readerHeaders(key), body: JSON.stringify(body) },
    { ...tuning, service: 'reader', signal },
  );
  return readerText(json);
}

// ───── 描き役 ─────

export function painterHeaders(key: string): Record<string, string> {
  return { authorization: `Bearer ${key}`, 'content-type': 'application/json' };
}

export function painterBody(job: ArtJob, refs: string[], quality: string = PAINTER.quality): Record<string, unknown> {
  return {
    model: PAINTER.model,
    store: false,
    instructions: PAINTER_SYSTEM,
    input: [
      {
        role: 'user',
        content: [{ type: 'input_text', text: painterInput(job) }, ...refs.map((url) => ({ type: 'input_image', image_url: url }))],
      },
    ],
    reasoning: { effort: PAINTER.effort },
    tools: [{ type: 'image_generation', background: 'transparent', quality, size: PAINTER.size }],
    tool_choice: { type: 'image_generation' },
    // 参照つきだと、1 回のたのみで 2〜3 回描くことがある（80 秒かかり、2 枚目が別の物になる例も見た）。1 回で終わらせる
    max_tool_calls: 1,
  };
}

/** 返事の中の、絵の呼び出し（数を数える・確かめる用） */
export function painterCalls(json: unknown): Record<string, unknown>[] {
  const o = json && typeof json === 'object' ? (json as Record<string, unknown>) : {};
  const out = Array.isArray(o.output) ? o.output : [];
  return out.filter((i): i is Record<string, unknown> => !!i && typeof i === 'object' && (i as Record<string, unknown>).type === 'image_generation_call');
}

/**
 * 描き役の返事から、絵（base64 の PNG）を取り出す。
 * 絵の呼び出しが 2 つ以上あっても、完了した最初の 1 枚を使う（完了の印が無い古い形の返事なら、最初に絵のあるもの）。
 */
export function painterImage(json: unknown): string {
  const o = json && typeof json === 'object' ? (json as Record<string, unknown>) : {};
  const out = Array.isArray(o.output) ? o.output : [];
  const calls = painterCalls(json);
  const has = (c: Record<string, unknown>) => typeof c.result === 'string' && c.result.length > 100;
  const done = calls.find((c) => c.status === 'completed' && has(c)) ?? calls.find((c) => (c.status === undefined || c.status === null) && has(c));
  if (done) return done.result as string;
  const err = o.error && typeof o.error === 'object' ? (o.error as Record<string, unknown>) : null;
  const sig = `${String(err?.code ?? '')} ${String(err?.message ?? '')}`.toLowerCase();
  if (/moderation|safety|content_policy|content policy/.test(sig)) throw new AiFailure('refused-art');
  const call = out.find((i) => i && typeof i === 'object' && (i as Record<string, unknown>).type === 'image_generation_call') as
    | Record<string, unknown>
    | undefined;
  if (call && call.status === 'failed') throw new AiFailure('refused-art');
  throw new AiFailure('bad-answer');
}

export async function callPainter(
  fetchFn: typeof fetch,
  key: string,
  body: Record<string, unknown>,
  tuning: CallTuning,
  signal?: AbortSignal,
): Promise<string> {
  const json = await callJson(
    fetchFn,
    OPENAI_URL,
    { method: 'POST', headers: painterHeaders(key), body: JSON.stringify(body) },
    { ...tuning, service: 'painter', signal },
  );
  return painterImage(json);
}

// ───── 自己診断 ─────

/** 型番の一覧から id を集める（ページが続くときは、Anthropic は after_id で 5 ページまで） */
export async function listModels(
  fetchFn: typeof fetch,
  service: 'reader' | 'painter',
  key: string,
  tuning: CallTuning,
  signal?: AbortSignal,
): Promise<Set<string>> {
  const ids = new Set<string>();
  let after: string | null = null;
  for (let page = 0; page < 5; page += 1) {
    const url =
      service === 'reader'
        ? `${ANTHROPIC_MODELS_URL}?limit=1000${after ? `&after_id=${encodeURIComponent(after)}` : ''}`
        : OPENAI_MODELS_URL;
    const headers: Record<string, string> =
      service === 'reader'
        ? { 'x-api-key': key, 'anthropic-version': READER.apiVersion, 'anthropic-dangerous-direct-browser-access': 'true' }
        : { authorization: `Bearer ${key}` };
    const json = (await callJson(fetchFn, url, { method: 'GET', headers }, { ...tuning, service, signal })) as Record<string, unknown>;
    const data = Array.isArray(json.data) ? json.data : [];
    for (const m of data) {
      const id = m && typeof m === 'object' ? (m as Record<string, unknown>).id : null;
      if (typeof id === 'string') ids.add(id);
    }
    if (service === 'painter' || json.has_more !== true || typeof json.last_id !== 'string') break;
    after = json.last_id;
  }
  return ids;
}
