/**
 * 「ことばでたのむ」の処理役（進行役のブラウザの中だけで動く）。
 *
 *   import { createHelperHost } from '../ai/index.ts'
 *   const helper = createHelperHost({ store, cutout, probe })   // 部屋を開いたら 1 回だけ
 *   helper.start()                                              // 進行役の画面で。鍵が入っていれば受けつけを始める
 *   helper.saveSettings({ anthropicKey, openaiKey })            // 設定の画面から
 *   helper.stop() / helper.destroy()                            // 受けつけをやめる / 部屋を閉じる
 *
 * 決まり:
 * - store.isHost が true で、start() されていて、鍵が 2 つあるときだけ、たのみごとを受ける。
 * - 待っているたのみごとを古い順に、同時に 3 つまで（待っているものには「順番を待っています…」）。描き役は全部で同時に 4 枚まで。
 * - 受けたら、外を呼ぶ前に必ず working にする。同じたのみごとを 2 回やらない。
 * - どのたのみごとも、最後は必ず done か error になる（止めたとき・読みこみ直したときも）。
 * - 鍵はこの端末の localStorage にだけ。部屋・ログ・例外に出さない。
 * - 鍵に `mock` と入れると、練習用の役（外へ出ない）で同じ処理が動く。
 */
import { computed, effect, signal } from '@preact/signals';
import type { AiCard, AiRequest, HelperHost, HostSettings, SelfTestItem, SelfTestReport } from '../contracts/ai.ts';
import type { CutoutApi } from '../contracts/assets.ts';
import type { ContentPack } from '../contracts/content.ts';
import type { ThemeTokens } from '../contracts/design.ts';
import type { PosterProbe } from '../contracts/poster.ts';
import type { RoomStore } from '../contracts/store.ts';
import { THEMES } from '../presets/themes.ts';
import { AiFailure, SAY, SELF_TEST_SAY, STALE_SAY, codeOf, friendly, isConnectionProblem } from './errors.ts';
import type { CallTuning } from './http.ts';
import { createMockFetch } from './mock.ts';
import { PAINTER, READER } from './prompts.ts';
import { listModels } from './services.ts';
import { loadSampleRef } from './styles.ts';
import { MOCK_KEY, cleanKey, makeLedger, makeVault, normalizeSettings } from './vault.ts';
import { NOTE, firstNote, localTalk, processRequest, sayPartial } from './work.ts';
import type { GateInfo, WorkContext } from './work.ts';

export { repairColors } from './repair.ts';
export { checkPlan } from './plan.ts';
export { MOCK_KEY } from './vault.ts';

/** 時間と数の決まり。テストのときだけ変える */
export interface HelperTuning {
  readerTimeoutMs: number;
  painterTimeoutMs: number;
  selfTestTimeoutMs: number;
  backoffMs: number;
  retryAfterCapMs: number;
  heartbeatMs: number;
  /** working のまま残っていたものを、止まったとみなすまで */
  staleMs: number;
  /** queued のまま、これより古いものは受けない */
  queuedMaxAgeMs: number;
  maxRequests: number;
  maxPainters: number;
  probeTimeoutMs: number;
  /** 1 つのたのみごと全体の上限（これをこえたら止めて error にする） */
  requestDeadlineMs: number;
  /** 指さした絵の画面用の画像を待つ上限 */
  pointedWaitMs: number;
  /** 練習用の役の待ち時間の倍率 */
  mockSpeed: number;
}

export const DEFAULT_TUNING: HelperTuning = {
  readerTimeoutMs: 120_000,
  painterTimeoutMs: 150_000,
  selfTestTimeoutMs: 20_000,
  backoffMs: 1_500,
  retryAfterCapMs: 20_000,
  heartbeatMs: 10_000,
  staleMs: 180_000,
  // 受けつけを止めていたあいだにたまったものを、始めた瞬間にまとめて処理しない（古いものは「時間がたった」で返す）
  queuedMaxAgeMs: 3 * 60_000,
  maxRequests: 3,
  maxPainters: 4,
  probeTimeoutMs: 25_000,
  requestDeadlineMs: 9 * 60_000,
  pointedWaitMs: 8_000,
  mockSpeed: 1,
};

export interface HelperDeps {
  store: RoomStore;
  cutout: CutoutApi;
  probe?: PosterProbe | null;
  themes?: ThemeTokens[];
  fetch?: typeof fetch;
  now?: () => number;
  storage?: Storage;
  tuning?: Partial<HelperTuning>;
  /** 画風の見本の参照（public/art-styles/ref/<id>.webp）を読む。テストで差しかえる */
  loadSample?: (id: string, signal: AbortSignal) => Promise<string | null>;
  /** 門番が測った値（確かめ用のページ・テストだけが使う） */
  onGate?: (info: GateInfo) => void;
  /**
   * いま部屋で見せている内容包（P が渡す）。配置の数字を本物の文章で測るのに使う。
   * 外へは出さない（絵はマスクしたもの、数字だけを渡す）。無ければダミーで測る。
   */
  pack?: () => ContentPack | null;
}

type HelperState = 'off' | 'needs-keys' | 'ready' | 'busy' | 'error';

/** 数を数える札（描き役の同時の数）。止められたら待つのをやめる */
function slots(max: number) {
  let used = 0;
  const waiters: (() => void)[] = [];
  return async <T>(fn: () => Promise<T>, signal: AbortSignal): Promise<T> => {
    while (used >= max) {
      if (signal.aborted) throw new AiFailure('stopped');
      await new Promise<void>((resolve, reject) => {
        const go = () => {
          signal.removeEventListener('abort', stop);
          resolve();
        };
        const stop = () => {
          const i = waiters.indexOf(go);
          if (i >= 0) waiters.splice(i, 1);
          reject(new AiFailure('stopped'));
        };
        waiters.push(go);
        signal.addEventListener('abort', stop, { once: true });
      });
    }
    if (signal.aborted) throw new AiFailure('stopped');
    used += 1;
    try {
      return await fn();
    } finally {
      used -= 1;
      waiters.shift()?.();
    }
  };
}

export function createHelperHost(deps: HelperDeps): HelperHost {
  const { store, cutout } = deps;
  const tune: HelperTuning = { ...DEFAULT_TUNING, ...(deps.tuning ?? {}) };
  const clock = deps.now ?? (() => Date.now());
  const realFetch: typeof fetch = deps.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const mockFetch = createMockFetch({ speed: tune.mockSpeed });
  const vault = makeVault(deps.storage);
  const ledger = makeLedger(deps.storage);
  const themes = deps.themes ?? THEMES;

  const settings = signal<HostSettings>(vault.read());
  const started = signal(false);
  const lockHeld = signal(false);
  const active = signal(0);
  const failed = signal(false);
  /**
   * 状態（failed）の世代。キーを替えたとき・接続の確認が通ったときに進める。
   * それより前に始めたリクエストの成り行きでは、いまの状態を変えない（前のキーの失敗で「接続できません」に戻さない）。
   */
  let epoch = 0;
  let destroyed = false;

  const hasKeys = computed(() => settings.value.anthropicKey.length > 0 && settings.value.openaiKey.length > 0);
  const running = computed(() => started.value && settings.value.enabled && hasKeys.value && store.isHost.value && lockHeld.value);
  const state = computed<HelperState>(() => {
    if (!started.value || !settings.value.enabled || !store.isHost.value) return 'off';
    if (!hasKeys.value) return 'needs-keys';
    if (active.value > 0) return 'busy';
    if (failed.value) return 'error';
    return 'ready';
  });

  const readerTuning = (): CallTuning => ({ timeoutMs: tune.readerTimeoutMs, backoffMs: tune.backoffMs, retryAfterCapMs: tune.retryAfterCapMs });
  const painterTuning = (): CallTuning => ({ timeoutMs: tune.painterTimeoutMs, backoffMs: tune.backoffMs, retryAfterCapMs: tune.retryAfterCapMs });
  const fetchFor = (key: string) => (key === MOCK_KEY ? mockFetch : realFetch);
  const painterSlot = slots(tune.maxPainters);
  // 見本はこのサイトの中の静的なファイル（外のサービスではない）。ふつうの fetch で読む
  const loadSample = deps.loadSample ?? ((id: string, signal: AbortSignal) => loadSampleRef(id, undefined, signal));

  // ───── 受けつけ ─────

  /** この処理役が手をつけた（あるいは片づけた）たのみごと */
  const seen = new Set<string>();
  const inflight = new Map<string, AbortController>();
  /** 「順番を待っています」を書いたもの */
  const waitNoted = new Set<string>();

  const finishWith = (id: string, patch: Partial<Pick<AiRequest, 'status' | 'note' | 'error'>>) => {
    store.updateRequest(id, patch);
    ledger.finish(id, clock());
  };

  async function run(req: AiRequest): Promise<void> {
    const ctl = new AbortController();
    inflight.set(req.id, ctl);
    active.value += 1;
    let ended = false;
    let timedOut = false;
    const saved: Extract<AiCard, { kind: 'image' }>[] = [];
    let lastNote: string = firstNote(req);
    const born = epoch;
    const end = (patch: Partial<Pick<AiRequest, 'status' | 'note' | 'error'>>) => {
      if (ended) return;
      ended = true;
      finishWith(req.id, patch);
    };
    try {
      const s = settings.peek();
      const ctx: WorkContext = {
        store,
        cutout,
        probe: deps.probe ?? null,
        themes,
        readerFetch: fetchFor(s.anthropicKey),
        painterFetch: fetchFor(s.openaiKey),
        anthropicKey: s.anthropicKey,
        openaiKey: s.openaiKey,
        reader: readerTuning(),
        painter: painterTuning(),
        painterSlot,
        note: (text) => {
          // 同じ言葉を続けて書かない（画面は出た言葉を積んで見せる）
          if (ended || ctl.signal.aborted || text === lastNote) return;
          lastNote = text;
          store.updateRequest(req.id, { note: text });
        },
        signal: ctl.signal,
        probeTimeoutMs: tune.probeTimeoutMs,
        pointedWaitMs: tune.pointedWaitMs,
        loadSample,
        onGate: deps.onGate,
        pack: deps.pack,
        onSaved: (card) => {
          // 終わったあと（止めた・こけた）に届いた絵は、カードにならないので片づける
          if (ended) store.removeAsset(card.assetId);
          else saved.push(card);
        },
      };
      // 止めた・時間をこえたら、中で何かが返ってこなくても（切り抜き・保存など）、すぐに終わらせる
      const watchdog = setTimeout(() => {
        timedOut = true;
        ctl.abort();
      }, tune.requestDeadlineMs);
      const stopped = new Promise<never>((_, reject) => {
        const fire = () => reject(new AiFailure(timedOut ? 'timeout' : 'stopped'));
        if (ctl.signal.aborted) fire();
        else ctl.signal.addEventListener('abort', fire, { once: true });
      });
      stopped.catch(() => undefined);
      let options;
      try {
        options = await Promise.race([processRequest(ctx, req), stopped]);
      } finally {
        clearTimeout(watchdog);
      }
      if (ctl.signal.aborted) throw new AiFailure(timedOut ? 'timeout' : 'stopped');
      store.publishOptions(options);
      end({ status: 'done', note: '', error: '' });
      if (born === epoch) failed.value = false;
    } catch (e) {
      const code = timedOut ? 'timeout' : ctl.signal.aborted ? 'stopped' : codeOf(e);
      const stale = born !== epoch;
      if (isConnectionProblem(code) && !stale) failed.value = true;
      if (saved.length > 0) {
        // 途中まで描けた絵は、カードにして出す（カードのない絵を残さない）
        store.publishOptions({ reqId: req.id, say: sayPartial(saved.length), cards: [...saved], at: store.now() });
        end({ status: 'done', note: '', error: '' });
      } else {
        end({ status: 'error', note: '', error: stale && isConnectionProblem(code) ? STALE_SAY : (SAY[code] ?? friendly(e)) });
      }
    } finally {
      // ここまで来れば end は呼ばれている。念のため
      if (!ended) end({ status: 'error', note: '', error: SAY.stopped });
      inflight.delete(req.id);
      active.value -= 1;
      schedule();
    }
  }

  function claim(req: AiRequest, note: string = firstNote(req)) {
    seen.add(req.id);
    store.updateRequest(req.id, { status: 'working', note, error: '' });
    ledger.claim(req.id, clock());
    void run(req);
  }

  function pump() {
    if (destroyed || !running.peek()) return;
    const all = store.requests.peek();
    const now = store.now();
    // 読みこみ直しで working のまま残ったもの（この処理役が手をつけていないもの）
    const led = ledger.load();
    for (const r of all) {
      if (r.status !== 'working' || seen.has(r.id) || inflight.has(r.id)) continue;
      const claimedAt = led.claimed[r.id];
      const age = claimedAt !== undefined ? clock() - claimedAt : now - r.at;
      if (age > tune.staleMs || led.resumed[r.id] !== undefined) {
        seen.add(r.id);
        finishWith(r.id, { status: 'error', note: '', error: SAY.stopped });
        continue;
      }
      if (inflight.size >= tune.maxRequests) continue;
      ledger.markResumed(r.id, clock());
      claim(r);
    }
    const queued = all
      .filter((r) => r.status === 'queued' && !seen.has(r.id) && !inflight.has(r.id))
      .sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    for (const r of queued) {
      if (now - r.at > tune.queuedMaxAgeMs) {
        seen.add(r.id);
        finishWith(r.id, { status: 'error', note: '', error: SAY.expired });
        continue;
      }
      // その場で返せる言葉は、順番を待たせない
      if (inflight.size >= tune.maxRequests && !localTalk(r)) {
        // 順番待ち（全員の画面に出る）。1 つに 1 回だけ書く
        if (!waitNoted.has(r.id) && r.note !== NOTE.waiting) {
          waitNoted.add(r.id);
          store.updateRequest(r.id, { note: NOTE.waiting });
        }
        continue;
      }
      claim(r);
    }
  }

  let scheduled = false;
  function schedule() {
    if (scheduled || destroyed) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      try {
        pump();
      } catch {
        /* 次の変化でもう一度 */
      }
    });
  }

  // ───── 受けつけ中の印 ─────

  let beatTimer: ReturnType<typeof setInterval> | null = null;
  let beating = false;
  const beatOn = () => {
    store.beatHelper(true);
    beating = true;
  };
  const beatOff = () => {
    if (beatTimer) clearInterval(beatTimer);
    beatTimer = null;
    if (beating) store.beatHelper(false);
    beating = false;
  };

  const disposers: (() => void)[] = [];
  disposers.push(
    effect(() => {
      // たのみごと・ホストかどうか・設定が変わるたびに、次を探す
      void store.requests.value;
      void running.value;
      schedule();
    }),
  );
  disposers.push(
    effect(() => {
      if (running.value) {
        if (!beatTimer) {
          beatOn();
          beatTimer = setInterval(() => {
            if (running.peek() && !destroyed) beatOn();
          }, tune.heartbeatMs);
        }
      } else {
        beatOff();
      }
    }),
  );

  // ページを閉じる・裏に回る（bfcache）ときは印を消し、もどってきたら付け直す
  const onHide = () => {
    if (beating) store.beatHelper(false);
    beating = false;
  };
  const onShow = (e: Event) => {
    if ((e as PageTransitionEvent).persisted && running.peek() && !destroyed) beatOn();
  };
  const win = typeof window !== 'undefined' && typeof window.addEventListener === 'function' ? window : null;
  win?.addEventListener('pagehide', onHide);
  win?.addEventListener('pageshow', onShow);

  // ───── 同じブラウザのタブどうしで、処理役は 1 つだけ（Web Locks があれば） ─────

  // メンバーのタブは処理役にならないので、ホストのタブだけが札を取りにいく（メンバーが札を持ったままにしない）
  let releaseLock: (() => void) | null = null;
  let lockAbort: AbortController | null = null;
  let lockToken = 0;
  function takeLock() {
    if (lockAbort || releaseLock || lockHeld.peek()) return;
    const locks = (globalThis.navigator as Navigator | undefined)?.locks;
    if (!locks || typeof locks.request !== 'function') {
      lockHeld.value = true;
      return;
    }
    const token = ++lockToken;
    const ctl = new AbortController();
    lockAbort = ctl;
    locks
      .request(`sushi-studio-helper-${store.roomId}`, { signal: ctl.signal }, () => {
        if (token !== lockToken || destroyed) return undefined;
        lockAbort = null;
        lockHeld.value = true;
        return new Promise<void>((resolve) => {
          releaseLock = resolve;
        });
      })
      .catch(() => {
        /* 止めた */
      });
  }
  function dropLock() {
    lockToken += 1;
    lockAbort?.abort();
    lockAbort = null;
    releaseLock?.();
    releaseLock = null;
    lockHeld.value = false;
  }
  const wantLock = computed(() => started.value && settings.value.enabled && store.isHost.value);
  disposers.push(
    effect(() => {
      if (wantLock.value) takeLock();
      else dropLock();
    }),
  );

  // ───── 自己診断 ─────

  async function testOne(service: 'reader' | 'painter'): Promise<SelfTestItem> {
    const s = settings.peek();
    const key = service === 'reader' ? s.anthropicKey : s.openaiKey;
    if (!key) return { ok: false, ms: 0, detail: SELF_TEST_SAY.noKey };
    const t0 = clock();
    try {
      const ids = await listModels(fetchFor(key), service, key, {
        timeoutMs: tune.selfTestTimeoutMs,
        backoffMs: tune.backoffMs,
        retryAfterCapMs: Math.min(tune.retryAfterCapMs, 5000),
      });
      const want = service === 'reader' ? READER.model : PAINTER.model;
      const ok = ids.has(want);
      return ok ? { ok, ms: clock() - t0 } : { ok, ms: clock() - t0, detail: SELF_TEST_SAY.noModel };
    } catch (e) {
      const code = codeOf(e);
      const detail =
        code === 'auth'
          ? SELF_TEST_SAY.auth
          : code === 'permission'
            ? SELF_TEST_SAY.permission
            : code === 'quota'
              ? SELF_TEST_SAY.quota
              : code === 'network'
                ? SELF_TEST_SAY.network
                : code === 'timeout'
                  ? SELF_TEST_SAY.timeout
                  : code === 'busy'
                    ? SELF_TEST_SAY.busy
                    : SELF_TEST_SAY.other;
      return { ok: false, ms: clock() - t0, detail, ...{ code } };
    }
  }

  return {
    state,
    settings,
    saveSettings(patch: Partial<HostSettings>) {
      if (destroyed) return;
      const cur = settings.peek();
      const next = normalizeSettings({
        anthropicKey: patch.anthropicKey !== undefined ? cleanKey(patch.anthropicKey) : cur.anthropicKey,
        openaiKey: patch.openaiKey !== undefined ? cleanKey(patch.openaiKey) : cur.openaiKey,
        enabled: typeof patch.enabled === 'boolean' ? patch.enabled : cur.enabled,
      });
      if (next.anthropicKey !== cur.anthropicKey || next.openaiKey !== cur.openaiKey) {
        epoch += 1;
        failed.value = false;
      }
      vault.write(next);
      settings.value = next;
    },
    async selfTest(): Promise<SelfTestReport> {
      const before = settings.peek();
      const [reader, painter] = await Promise.all([testOne('reader'), testOne('painter')]);
      const now = settings.peek();
      // 確かめているあいだにキーが替わったら、その結果で状態を変えない
      const same = before.anthropicKey === now.anthropicKey && before.openaiKey === now.openaiKey;
      const strip = (i: SelfTestItem & { code?: string }): SelfTestItem => {
        const out: SelfTestItem = { ok: i.ok, ms: Math.max(0, Math.round(i.ms)) };
        if (i.detail) out.detail = i.detail;
        return out;
      };
      const codes = [reader, painter].map((i) => (i as { code?: string }).code).filter((c): c is string => !!c);
      if (!same) {
        /* 前のキーの結果 */
      } else if (reader.ok && painter.ok) {
        epoch += 1;
        failed.value = false;
      } else if (codes.some((c) => isConnectionProblem(c as never)) || reader.detail === SELF_TEST_SAY.noModel || painter.detail === SELF_TEST_SAY.noModel) {
        failed.value = true;
      }
      return { reader: strip(reader), painter: strip(painter) };
    },
    start() {
      if (destroyed || started.peek()) return;
      started.value = true;
      schedule();
    },
    stop() {
      if (!started.peek()) return;
      started.value = false;
      beatOff();
    },
    destroy() {
      if (destroyed) return;
      // 進んでいるものを止める（それぞれ error「とちゅうで止まった」で終わる）
      for (const ctl of inflight.values()) ctl.abort();
      started.value = false;
      dropLock();
      beatOff();
      destroyed = true;
      for (const d of disposers) d();
      win?.removeEventListener('pagehide', onHide);
      win?.removeEventListener('pageshow', onShow);
    },
  };
}

