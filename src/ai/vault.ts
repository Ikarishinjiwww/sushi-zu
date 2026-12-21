/**
 * 進行役の設定（鍵）の置き場。この端末の localStorage の 1 つの欄にだけ入る。
 * 読み書きがこけても（見えない窓・保存を止めた設定）、このタブの中では使えるようにする。
 * 鍵は、ログ・例外・部屋のデータのどこにも出さない。
 */
import type { HostSettings } from '../contracts/ai.ts';

export const SETTINGS_KEY = 'sushi-studio.helper.v1';
export const MOCK_KEY = 'mock';

const MAX_KEY = 400;

export const EMPTY_SETTINGS: HostSettings = { anthropicKey: '', openaiKey: '', enabled: true };

/** 鍵は前後の空白と、貼りつけで入りがちな改行・ゼロ幅の字を落とす */
export function cleanKey(v: unknown): string {
  if (typeof v !== 'string') return '';
  const k = v.replace(/[\s\u200b-\u200d\ufeff]+/g, '');
  return k.length > MAX_KEY ? '' : k;
}

export function normalizeSettings(v: unknown): HostSettings {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  return {
    anthropicKey: cleanKey(o.anthropicKey),
    openaiKey: cleanKey(o.openaiKey),
    enabled: typeof o.enabled === 'boolean' ? o.enabled : true,
  };
}

export interface Vault {
  read(): HostSettings;
  write(s: HostSettings): void;
}

export function makeVault(storage?: Storage | null): Vault {
  let memory: HostSettings = { ...EMPTY_SETTINGS };
  const store = (): Storage | null => {
    if (storage !== undefined) return storage;
    try {
      return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
      return null;
    }
  };
  return {
    read() {
      try {
        const raw = store()?.getItem(SETTINGS_KEY);
        if (raw) {
          memory = normalizeSettings(JSON.parse(raw));
        }
      } catch {
        /* こわれていても、手元の値で動く */
      }
      return { ...memory };
    },
    write(s: HostSettings) {
      memory = normalizeSettings(s);
      try {
        store()?.setItem(SETTINGS_KEY, JSON.stringify(memory));
      } catch {
        /* 保存できなくても、このタブの中では使える */
      }
    },
  };
}

/** 読みこみ直しのあとに、続きからやり直したたのみごとの印（2 回目は続けない）。鍵は入らない */
export const RESUME_KEY = 'sushi-studio.helper.resume.v1';

export interface ResumeLedger {
  /** reqId → 受けた時刻 */
  claimed: Record<string, number>;
  /** 一度やり直したもの */
  resumed: Record<string, number>;
}

export function makeLedger(storage?: Storage | null) {
  let memory: ResumeLedger = { claimed: {}, resumed: {} };
  const store = (): Storage | null => {
    if (storage !== undefined) return storage;
    try {
      return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
      return null;
    }
  };
  const clean = (v: unknown): Record<string, number> => {
    const out: Record<string, number> = {};
    if (!v || typeof v !== 'object') return out;
    for (const [k, t] of Object.entries(v as Record<string, unknown>)) {
      if (typeof t === 'number' && Number.isFinite(t) && /^[A-Za-z0-9_-]{1,64}$/.test(k)) out[k] = t;
    }
    return out;
  };
  const load = (): ResumeLedger => {
    try {
      const raw = store()?.getItem(RESUME_KEY);
      if (raw) {
        const o = JSON.parse(raw) as Record<string, unknown>;
        memory = { claimed: clean(o.claimed), resumed: clean(o.resumed) };
      }
    } catch {
      /* 手元の値で */
    }
    return memory;
  };
  const save = (now: number) => {
    // 1 時間より古いものは捨てる
    const keep = (r: Record<string, number>) => Object.fromEntries(Object.entries(r).filter(([, t]) => now - t < 3_600_000));
    memory = { claimed: keep(memory.claimed), resumed: keep(memory.resumed) };
    try {
      store()?.setItem(RESUME_KEY, JSON.stringify(memory));
    } catch {
      /* 保存できなくても動く */
    }
  };
  return {
    load,
    claim(id: string, now: number) {
      load();
      memory.claimed[id] = now;
      save(now);
    },
    markResumed(id: string, now: number) {
      load();
      memory.resumed[id] = now;
      save(now);
    },
    finish(id: string, now: number) {
      load();
      delete memory.claimed[id];
      save(now);
    },
  };
}
