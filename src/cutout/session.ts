/**
 * 切り抜きの「状態」だけを持つ小さな部品（見た目は持たない）。画面の担当がこの上に作る。
 *
 *   const s = createCutoutSession()
 *   await s.loadFile(file)        // 読みこみ → 紙の4すみ → 方法の見当 → たしかめ が自動で走る
 *   s.setMode('color'); s.setStrength(0.7); s.setCorners([...])
 *   s.preview.value               // ImageData | null（長辺 640、条件を変えると少し待ってから作りなおす）
 *   const result = await s.apply() // CutoutResult | null（失敗は s.error に 1 文で）
 *
 * strength は「大きいほど、うすい線・うすい色を多く残す」。
 */
import { batch, computed, effect, signal } from '@preact/signals';
import type { CutoutMode, CutoutOptions, CutoutResult, LoadedImage, Pt } from '../contracts/assets.ts';
import { cutout, cutoutDetail, type PreviewDetail, type ProcessDetail } from './index.ts';

/** 理由の分からない失敗のときの文。画面はこの値と比べて、カメラの案内を足すかを決める（文字の一部では見分けない） */
export const GENERIC_FAILURE = 'うまくいきませんでした。もう一度お試しください';

export type Corners = [Pt, Pt, Pt, Pt];

export interface CutoutSessionOptions {
  /** たしかめの長辺（標準 640） */
  previewSide?: number;
  /** 条件が変わってから、たしかめを作りなおすまでの待ち（ms、標準 70） */
  debounceMs?: number;
}

/** 写真の四すみ（紙が見つからないときの初期値） */
export function fullFrame(img: LoadedImage): Corners {
  return [
    { x: 0, y: 0 },
    { x: img.w, y: 0 },
    { x: img.w, y: img.h },
    { x: 0, y: img.h },
  ];
}

export function createCutoutSession(opts: CutoutSessionOptions = {}) {
  const previewSide = opts.previewSide ?? 640;
  const debounceMs = opts.debounceMs ?? 70;

  const image = signal<LoadedImage | null>(null);
  /** 自動で見つけた紙の4すみ（見つからなければ null） */
  const detected = signal<Corners | null>(null);
  const mode = signal<CutoutMode>('line');
  const suggested = signal<CutoutMode | null>(null);
  /** いま使う4すみ。null なら写真全体 */
  const corners = signal<Corners | null>(null);
  /** 使う人が4すみを動かした、または「これでいい」と決めた */
  const cornersConfirmed = signal(false);
  const crop = signal<CutoutOptions['crop'] | null>(null);
  const strength = signal(0.5);
  const inkColor = signal<string | null>(null);

  const preview = signal<ImageData | null>(null);
  const previewInfo = signal<PreviewDetail | null>(null);
  const loading = signal(false);
  const previewing = signal(false);
  const applying = signal(false);
  /** 最後に作った結果（バイト数と時間つき） */
  const applied = signal<ProcessDetail | null>(null);
  const error = signal<string | null>(null);

  const options = computed<CutoutOptions>(() => {
    const o: CutoutOptions = { mode: mode.value, strength: strength.value };
    if (corners.value) o.corners = corners.value;
    if (crop.value) o.crop = crop.value;
    if (inkColor.value && mode.value === 'line') o.inkColor = inkColor.value;
    return o;
  });
  const busy = computed(() => loading.value || applying.value);
  /**
   * 紙が見つからなかったので、使う人に4すみを合わせてもらう必要がある。
   * 4すみを動かすか confirmCorners() を呼ぶまで true（画面はこのとき「紙のすみを合わせて」と出す）
   */
  const needsCorners = computed(() => !!image.value && detected.value === null && !cornersConfirmed.value);
  /** 線の絵か（線の絵は lineArt として保存され、ポスターのインクの色で塗られる。透明度だけが使われる） */
  const isLineArt = computed(() => mode.value === 'line');
  /** 何も見えるものが残っていない（たしかめの結果から） */
  const empty = computed(() => previewInfo.value?.empty ?? false);
  const canApply = computed(() => !!image.value && !busy.value && !empty.value);

  let timer: ReturnType<typeof setTimeout> | null = null;
  let previewSeq = 0;
  let disposed = false;
  let loadSeq = 0;

  const runPreview = () => {
    timer = null;
    const img = image.value;
    if (!img || disposed) return;
    const seq = ++previewSeq;
    previewing.value = true;
    cutoutDetail.preview(img, options.peek(), previewSide).then(
      (d) => {
        if (disposed || seq !== previewSeq || image.peek() !== img) return;
        preview.value = d.image;
        previewInfo.value = d;
        previewing.value = false;
        if (error.peek() && !applying.peek()) error.value = null;
      },
      (e: unknown) => {
        if (disposed || seq !== previewSeq) return;
        previewing.value = false;
        error.value = messageOf(e);
      },
    );
  };

  // 条件が変わったら、少し待ってから作りなおす（スライダーを動かしている間は、まとめて 1 回）
  const stop = effect(() => {
    void options.value;
    const img = image.value;
    if (!img) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(runPreview, preview.peek() ? debounceMs : 0);
  });

  async function loadFile(file: Blob): Promise<boolean> {
    const my = ++loadSeq;
    loading.value = true;
    error.value = null;
    try {
      const img = await cutout.load(file);
      if (my !== loadSeq || disposed) return false;
      // 紙さがしと見当は同期の処理なので、間で画面に手を返す（続けて走らせて画面を止めない）
      await nextTask();
      if (my !== loadSeq || disposed) return false;
      const found = cutout.detectPaper(img);
      await nextTask();
      if (my !== loadSeq || disposed) return false;
      const sug = cutout.suggestMode(img);
      // まとめて入れる（たしかめは 1 回だけ走る）
      batch(() => {
        preview.value = null;
        previewInfo.value = null;
        detected.value = found;
        corners.value = found;
        cornersConfirmed.value = false;
        crop.value = null;
        suggested.value = sug;
        mode.value = sug;
        strength.value = 0.5;
        inkColor.value = null;
        applied.value = null;
        image.value = img;
      });
      return true;
    } catch (e) {
      if (my === loadSeq) error.value = messageOf(e);
      return false;
    } finally {
      if (my === loadSeq) loading.value = false;
    }
  }

  /** 3 つの大きさを作る。二度押ししても 1 回だけ動く（同じ Promise を返す） */
  let applyPromise: Promise<CutoutResult | null> | null = null;
  function apply(): Promise<CutoutResult | null> {
    if (applyPromise) return applyPromise;
    const img = image.value;
    if (!img) return Promise.resolve(null);
    applying.value = true;
    error.value = null;
    applied.value = null;
    applyPromise = cutoutDetail
      .process(img, options.peek())
      .then(
        (r): CutoutResult => {
          applied.value = r;
          return { thumb: r.thumb, screen: r.screen, orig: r.orig };
        },
        (e: unknown) => {
          error.value = messageOf(e);
          return null;
        },
      )
      .finally(() => {
        applying.value = false;
        applyPromise = null;
      });
    return applyPromise;
  }

  return {
    image,
    detected,
    suggested,
    mode,
    corners,
    crop,
    strength,
    inkColor,
    options,
    preview,
    previewInfo,
    loading,
    previewing,
    applying,
    applied,
    busy,
    needsCorners,
    isLineArt,
    cornersConfirmed,
    empty,
    canApply,
    error,
    loadFile,
    apply,
    setMode: (m: CutoutMode) => {
      mode.value = m;
    },
    setStrength: (v: number) => {
      strength.value = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.5;
    },
    /** 使う人が4すみを動かした（needsCorners が false になる） */
    setCorners: (c: Corners | null) => {
      batch(() => {
        corners.value = c;
        crop.value = null;
        cornersConfirmed.value = true;
      });
    },
    /** いまの4すみ（見つからなければ写真全体）で「これでいい」と決める */
    confirmCorners: () => {
      cornersConfirmed.value = true;
    },
    /** 自動で見つけた4すみにもどす（なければ写真全体） */
    resetCorners: () => {
      corners.value = detected.peek();
      crop.value = null;
    },
    setCrop: (c: CutoutOptions['crop'] | null) => {
      crop.value = c;
    },
    setInkColor: (c: string | null) => {
      inkColor.value = c && /^#[0-9a-fA-F]{6}$/.test(c) ? c : null;
    },
    /** 写真をすてて、はじめにもどす */
    clear: () => {
      loadSeq += 1;
      previewSeq += 1;
      if (timer) clearTimeout(timer);
      timer = null;
      image.value = null;
      applied.value = null;
      preview.value = null;
      previewInfo.value = null;
      detected.value = null;
      corners.value = null;
      cornersConfirmed.value = false;
      crop.value = null;
      error.value = null;
      loading.value = false;
      previewing.value = false;
    },
    dispose: () => {
      disposed = true;
      if (timer) clearTimeout(timer);
      stop();
    },
  };
}

export type CutoutSession = ReturnType<typeof createCutoutSession>;

const nextTask = () => new Promise<void>((r) => setTimeout(r, 0));

function messageOf(e: unknown): string {
  const m = e instanceof Error ? e.message : '';
  // 日本語のやさしい文（こちらで作ったもの）だけをそのまま出す
  return m && /[ぁ-んァ-ン一-龯]/.test(m) ? m : GENERIC_FAILURE;
}
