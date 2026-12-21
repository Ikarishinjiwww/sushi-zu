/**
 * 外のサービスを呼ぶ。時間切れ・やり直し・失敗の見分けをここに集める。
 *
 * - 1 回の呼び出しごとに AbortController で時間を切る（読みとり 120 秒、描く 150 秒）。
 * - つながらない・5xx・529 は、少し待って 1 回だけやり直す。429 は retry-after を守って（20 秒まで）1 回だけ。
 * - 外の返事の文は読むだけで、どこにも出さない（鍵の一部が入っていることがある）。
 */
import { AiFailure, isAbort } from './errors.ts';
import type { FailureCode } from './errors.ts';

export type Service = 'reader' | 'painter';

export interface CallTuning {
  /** 1 回の呼び出しの時間切れ（ms） */
  timeoutMs: number;
  /** つながらない・5xx のときに待つ時間（ms） */
  backoffMs: number;
  /** 429 で待つ時間の上限（ms） */
  retryAfterCapMs: number;
}

export interface CallOptions extends CallTuning {
  service: Service;
  /** 外から止める（処理役を止めた・ページを閉じた） */
  signal?: AbortSignal;
}

/** signal が止まったら、待つのをやめる */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AiFailure('stopped'));
      return;
    }
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, Math.max(0, ms));
    const onAbort = () => {
      clearTimeout(t);
      reject(new AiFailure('stopped'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

interface ErrorBody {
  type?: string;
  code?: string;
  message?: string;
}

function errorBody(json: unknown): ErrorBody {
  const e = json && typeof json === 'object' ? (json as { error?: unknown }).error : null;
  if (!e || typeof e !== 'object') return {};
  const o = e as Record<string, unknown>;
  return {
    type: typeof o.type === 'string' ? o.type : undefined,
    code: typeof o.code === 'string' ? o.code : undefined,
    message: typeof o.message === 'string' ? o.message.toLowerCase() : undefined,
  };
}

function retryAfterMs(res: Response, cap: number): number {
  const ms = Number(res.headers.get('retry-after-ms'));
  if (Number.isFinite(ms) && ms > 0) return Math.min(cap, ms);
  const raw = res.headers.get('retry-after');
  if (raw) {
    const s = Number(raw);
    if (Number.isFinite(s) && s >= 0) return Math.min(cap, s * 1000);
    const date = Date.parse(raw);
    if (Number.isFinite(date)) return Math.min(cap, Math.max(0, date - Date.now()));
  }
  return Math.min(cap, 5000);
}

/** HTTP の失敗を、こちらの種類に分ける */
export function classify(service: Service, status: number, json: unknown, res?: Response, cap = 20_000): AiFailure {
  const b = errorBody(json);
  const msg = b.message ?? '';
  const is = (c: FailureCode, retryable = false, wait: number | null = null) => new AiFailure(c, { retryable, retryAfterMs: wait });
  if (status === 401) return is('auth');
  if (status === 403) return is('permission');
  if (status === 404) return is('permission');
  if (status === 429) {
    if (b.code === 'insufficient_quota' || b.type === 'insufficient_quota') return is('quota');
    return is('busy', true, res ? retryAfterMs(res, cap) : Math.min(cap, 5000));
  }
  if (status === 529 || status >= 500) return is('busy', true);
  if (status === 400 || status === 413 || status === 422) {
    if (/credit balance|billing|quota/.test(msg)) return is('quota');
    if (service === 'painter') {
      const c = `${b.code ?? ''} ${b.type ?? ''}`;
      if (/moderation|content_policy|safety/.test(c) || /safety system|moderation|content policy|not allowed/.test(msg)) return is('refused-art');
    }
    return is('bad-request');
  }
  return is('bad-request');
}

/**
 * JSON を返す API を呼ぶ。ok でなければ AiFailure を投げる。止められたら AiFailure('stopped')。
 */
export async function callJson(fetchFn: typeof fetch, url: string, init: RequestInit, o: CallOptions): Promise<unknown> {
  let last: AiFailure | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (o.signal?.aborted) throw new AiFailure('stopped');
    if (attempt > 0 && last) {
      await sleep(last.retryAfterMs ?? o.backoffMs * (0.75 + Math.random() * 0.5), o.signal);
    }
    try {
      return await once(fetchFn, url, init, o);
    } catch (e) {
      const f = e instanceof AiFailure ? e : new AiFailure('network', { retryable: true });
      if (f.code === 'stopped' || !f.retryable) throw f;
      last = f;
    }
  }
  throw last ?? new AiFailure('network');
}

async function once(fetchFn: typeof fetch, url: string, init: RequestInit, o: CallOptions): Promise<unknown> {
  const ctl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctl.abort();
  }, o.timeoutMs);
  const onOuter = () => ctl.abort();
  o.signal?.addEventListener('abort', onOuter, { once: true });
  const fail = (e: unknown): AiFailure => {
    if (e instanceof AiFailure) return e;
    if (timedOut) return new AiFailure('timeout');
    if (o.signal?.aborted || isAbort(e)) return new AiFailure('stopped');
    return new AiFailure('network', { retryable: true });
  };
  try {
    let res: Response;
    try {
      res = await fetchFn(url, { ...init, signal: ctl.signal });
    } catch (e) {
      throw fail(e);
    }
    let json: unknown = null;
    let parsed = true;
    try {
      const text = await res.text();
      json = text ? JSON.parse(text) : null;
    } catch (e) {
      if (timedOut || o.signal?.aborted || isAbort(e)) throw fail(e);
      parsed = false;
    }
    if (timedOut) throw new AiFailure('timeout');
    if (o.signal?.aborted) throw new AiFailure('stopped');
    if (!res.ok) throw classify(o.service, res.status, json, res, o.retryAfterCapMs);
    // 200 なのに JSON でない（途中の機械が返した画面など）。混んでいるのと同じに扱う
    if (!parsed || json === null || typeof json !== 'object') throw new AiFailure('busy', { retryable: true });
    return json;
  } catch (e) {
    throw fail(e);
  } finally {
    clearTimeout(timer);
    o.signal?.removeEventListener('abort', onOuter);
  }
}
