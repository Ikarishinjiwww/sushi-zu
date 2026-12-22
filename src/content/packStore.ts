/**
 * 内容包の置き場（その端末の中だけ）。
 * - 最初はダミー（./packs/dummy.json をページの場所から読む）。読めるまでは、文字の入っていない仮の内容包。
 * - この端末に保存した本物（IndexedDB）があれば、それを使う。読むたびに検査し、おかしければ捨てる。
 * - 配られた内容包（useShared）は保存しない。
 */
import { batch, signal } from '@preact/signals';
import type { ContentPack } from '../contracts/content.ts';
import type { PackSource, PackStore } from '../contracts/store.ts';
import { openKV } from '../store/idb.ts';
import type { KV } from '../store/idb.ts';
import { PACK_BYTES_MAX, validatePack } from './validate.ts';

const SAVED_KEY = 'pack';

/** ダミーが読めるまでの仮の内容包（題目だけ。文字は入れない） */
export const PLACEHOLDER_PACK: ContentPack = {
  v: 1,
  kind: 'dummy',
  name: '読み込み中',
  participants: { A: { letter: 'A', sushi: 'まぐろ' }, B: { letter: 'B', sushi: 'えび' }, C: { letter: 'C', sushi: 'たまご' } },
  blocks: {
    title: {
      kind: 'title',
      id: 'title',
      variants: [
        { id: 'toi', label: '問いかけ', h1: [''], h1Scale: 1, sub: '', lead: [] },
        { id: 'ketsuron', label: '結論', h1: [''], h1Scale: 1, sub: '', lead: [] },
        { id: 'katari', label: '語り', h1: [''], h1Scale: 1, sub: '', lead: [] },
      ],
      identity: [],
    },
  },
};

export interface PackStoreOptions {
  /** ダミーの場所（標準: ページの場所から ./packs/dummy.json） */
  dummyUrl?: string;
  /** 保存先（テスト用。標準: IndexedDB 'sushi-packs'。null で保存しない） */
  kv?: KV | null;
  fetch?: typeof fetch;
}

function defaultDummyUrl(): string {
  try {
    const base = typeof document !== 'undefined' ? document.baseURI : typeof location !== 'undefined' ? location.href : '';
    return new URL('./packs/dummy.json', base).href;
  } catch {
    return './packs/dummy.json';
  }
}

export function createPackStore(opts: PackStoreOptions = {}): PackStore {
  const pack = signal<ContentPack>(PLACEHOLDER_PACK);
  const source = signal<PackSource>('dummy');
  const kv = opts.kv !== undefined ? opts.kv : openKV('sushi-packs');
  let dummy: ContentPack | null = null;
  let initDone: Promise<void> | null = null;
  /** init の途中でファイルや配られたものに切りかえたら、init はそれを上書きしない */
  let touched = false;

  async function loadDummy(): Promise<ContentPack | null> {
    if (dummy) return dummy;
    try {
      const f = opts.fetch ?? fetch;
      const res = await f(opts.dummyUrl ?? defaultDummyUrl(), { cache: 'no-cache' });
      if (!res.ok) return null;
      const r = validatePack(await res.json());
      if (r.ok) dummy = r.pack;
    } catch {
      /* 読めなければ仮のまま */
    }
    return dummy;
  }

  async function loadSaved(): Promise<ContentPack | null> {
    if (!kv) return null;
    const saved = await kv.get(SAVED_KEY);
    if (saved === null || saved === undefined) return null;
    const r = validatePack(saved);
    if (r.ok) return r.pack;
    await kv.del(SAVED_KEY); // こわれている: 捨てる
    return null;
  }

  /** 内容包と出どころは、いっしょに替える（片方だけ新しい瞬間を見ると、配っている文章の配り直しをまちがえる） */
  const use = (p: ContentPack, from: PackSource): void =>
    batch(() => {
      pack.value = p;
      source.value = from;
    });

  return {
    pack,
    source,
    sample: loadDummy,

    init() {
      if (!initDone) {
        initDone = (async () => {
          const [d, saved] = await Promise.all([loadDummy(), loadSaved().catch(() => null)]);
          if (touched) return;
          if (saved) {
            use(saved, 'file');
          } else if (d) {
            use(d, 'dummy');
          }
        })();
      }
      return initDone;
    },

    async loadFile(file: Blob) {
      try {
        if (!file || typeof (file as Blob).size !== 'number') return { ok: false as const, reason: 'ファイルを読み込めませんでした' };
        if (file.size > PACK_BYTES_MAX * 2) return { ok: false as const, reason: '文章ファイルが大きすぎます（1.5MBまで）' };
        let json: unknown;
        try {
          json = JSON.parse(await file.text());
        } catch {
          return { ok: false as const, reason: '文章ファイルをJSONとして読み込めませんでした。ファイルが正しいか確認してください' };
        }
        const r = validatePack(json);
        if (!r.ok) return { ok: false as const, reason: r.reason };
        touched = true;
        use(r.pack, 'file');
        if (kv) await kv.set(SAVED_KEY, r.pack); // 保存できなくても、このページでは使える
        return { ok: true as const };
      } catch {
        return { ok: false as const, reason: 'ファイルを読み込めませんでした' };
      }
    },

    useShared(p: ContentPack) {
      const r = validatePack(p);
      if (!r.ok) return;
      touched = true;
      use(r.pack, 'shared');
    },

    async forget() {
      touched = true;
      if (kv) await kv.del(SAVED_KEY);
      const d = await loadDummy();
      use(d ?? PLACEHOLDER_PACK, 'dummy');
    },
  };
}
