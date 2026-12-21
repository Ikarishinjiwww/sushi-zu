/**
 * 紙に描いた絵を、写真からとりこむ画面（スマホでは画面いっぱい、パソコンでは右から出る引き出し）。
 *
 *   <CutoutSheet ctx={ctx} source="camera" onClose={…} />
 *
 * 1. 絵をもらう: 「絵を撮る」（カメラ）か「画像をえらぶ」。パソコンでは、落とす・貼りつけるでも入る
 * 2. 整える: 紙の 4 すみ（虫めがねつき）・絵の種類・線の濃さ・できあがり（地の色を切りかえて見る）
 * 3. 名前 → 〔レーンに入れる〕 → みんなのレーンに流れる
 *
 * 途中の状態は、この画面が一度消えても（スマホを横にして画面が組みかわっても）残り、開き直すと続きから。
 * 閉じたら（「おわる」・すてて閉じる）メモリを返す。
 */
import { useComputed } from '@preact/signals';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { AppContext } from '../../contracts/app.ts';
import type { CutoutMode } from '../../contracts/assets.ts';
import { createCutoutSession, type CutoutSession } from '../../cutout/session.ts';
import { Button, Confetti, Dialog, Icon, IconButton, ProgressDots, Segmented, Sheet, Slider, Spinner, TextField, countChars } from '../../ui/index.ts';
import { CornerEditor } from './CornerEditor.tsx';
import { CAMERA_LOST_TEXT, CAMERA_TIP_SHORT, MODE_TEXT, SENDING_TEXT, SEND_SLOW_TEXT, doneTitle, sendState, cameraLostOnReload, clearCameraOpen, markCameraOpen, cleanLabel, friendly, fullFrame, nextDrawingName, rotateCorners, shrinkPixels, type Corners } from './logic.ts';
import { PreviewPane, type PreviewBg } from './PreviewPane.tsx';
import s from './cutout.module.css';

export interface CutoutSheetProps {
  ctx: AppContext;
  source?: 'camera' | 'file';
  /** はじめから読みこむ画像（パソコンの画面に落とした写真など） */
  file?: Blob | null;
  onClose(): void;
}

type Step = 'get' | 'adjust' | 'name' | 'done';
type Tab = 'corners' | 'result';

interface Kept {
  roomId: string;
  session: CutoutSession;
  display: HTMLCanvasElement | null;
  step: Step;
  label: string;
  labelTouched: boolean;
  bg: PreviewBg;
  tab: Tab;
  at: number;
}

/** 画面が組みかわっても続きから始められるよう、ここに持つ（同時に開くのは 1 つ） */
let kept: Kept | null = null;
const KEEP_MS = 30 * 60_000;

const PHONE_MAX = 760;
const TIP = '紙ぜんたいが入るように。かげが強いところはさける';

/** このページを開いた時刻（ms）。カメラの印がそれより前なら、カメラのあいだにページが開き直した */
function pageStartedAt(): number {
  try {
    return typeof performance !== 'undefined' && Number.isFinite(performance.timeOrigin) ? performance.timeOrigin : Date.now();
  } catch {
    return Date.now();
  }
}

function makeDisplay(session: CutoutSession): HTMLCanvasElement | null {
  const img = session.image.peek();
  if (!img) return null;
  try {
    const small = shrinkPixels(img.data.data, img.w, img.h, 1400);
    const c = document.createElement('canvas');
    c.width = small.w;
    c.height = small.h;
    const g = c.getContext('2d');
    if (!g) return null;
    g.putImageData(new ImageData(new Uint8ClampedArray(small.data), small.w, small.h), 0, 0);
    return c;
  } catch {
    return null;
  }
}

function useNarrow(): boolean {
  const [w, setW] = useState(() => (typeof window === 'undefined' ? 1280 : window.innerWidth));
  const [h, setH] = useState(() => (typeof window === 'undefined' ? 800 : window.innerHeight));
  useEffect(() => {
    const on = () => {
      setW(window.innerWidth);
      setH(window.innerHeight);
    };
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return w < PHONE_MAX || h < 520;
}

export function CutoutSheet({ ctx, source = 'file', file, onClose }: CutoutSheetProps) {
  const { store } = ctx;
  const phone = useNarrow();
  const k = useMemo<Kept>(() => {
    if (kept && kept.roomId === store.roomId && Date.now() - kept.at < KEEP_MS && kept.step !== 'done') {
      kept.at = Date.now();
      return kept;
    }
    kept?.session.dispose();
    kept = { roomId: store.roomId, session: createCutoutSession(), display: null, step: 'get', label: '', labelTouched: false, bg: 'paper', tab: 'result', at: Date.now() };
    return kept;
  }, [store.roomId]);
  const session = k.session;
  const [step, setStepRaw] = useState<Step>(k.step);
  const [label, setLabelRaw] = useState(k.label);
  const [bg, setBgRaw] = useState<PreviewBg>(k.bg);
  const [tab, setTabRaw] = useState<Tab>(k.tab);
  const [display, setDisplay] = useState<HTMLCanvasElement | null>(k.display);
  const [err, setErr] = useState<string | null>(null);
  // カメラのあいだにページが開き直して、写真がなくなった（iPhone）。開いたときに 1 回だけ見る
  const [cameraLost] = useState(() => source === 'camera' && cameraLostOnReload(pageStartedAt()));
  const [submitting, setSubmitting] = useState<null | 'cut' | 'send'>(null);
  const [askLeave, setAskLeave] = useState(false);
  const [done, setDone] = useState<{ thumb: string; label: string; lineArt: boolean; sentAt: number } | null>(null);
  // 送った書きこみが届いたか（一度届いたら、そのまま）。8 秒こえたら「つながりが弱い」を出すために、ときどき見直す
  const [arrived, setArrived] = useState(false);
  const [, setTick] = useState(0);
  const pendingNow = store.pending.value;
  const send = done ? sendState(pendingNow, done.sentAt, Date.now(), arrived) : null;
  useEffect(() => {
    if (done && !arrived && !(pendingNow > 0)) setArrived(true);
  }, [done, arrived, pendingNow]);
  useEffect(() => {
    if (!done || arrived) return;
    const iv = setInterval(() => setTick((n) => n + 1), 500);
    return () => clearInterval(iv);
  }, [done, arrived]);
  const [over, setOver] = useState(false);
  const busyRef = useRef(false);
  const closed = useRef(false);
  const camInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  /** できた画面に変わった時刻（二度押しの 2 回目が「もう1枚」を押さないように） */
  const doneAt = useRef(0);
  const tooSoon = () => Date.now() - doneAt.current < 700;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const setStep = (v: Step) => {
    k.step = v;
    setStepRaw(v);
  };
  const setLabel = (v: string) => {
    k.label = v;
    k.labelTouched = true;
    setLabelRaw(v);
  };
  const setBg = (v: PreviewBg) => {
    k.bg = v;
    setBgRaw(v);
  };
  const setTab = (v: Tab) => {
    k.tab = v;
    setTabRaw(v);
  };

  const theme = store.design.value.theme;
  const paper = theme.palette.paper;
  const ink = theme.palette.ink;

  const image = session.image.value;
  const preview = session.preview.value;
  const mode = session.mode.value;
  const loading = session.loading.value;
  const previewing = session.previewing.value;
  const empty = session.empty.value;
  const needsCorners = session.needsCorners.value;
  const lineArt = session.isLineArt.value && !session.inkColor.value;
  const defaultName = useComputed(() => nextDrawingName(store.assets.value.map((a) => a.label))).value;

  // 名前の最初の値（さわっていなければ、いつも次の番号）
  useEffect(() => {
    if (!k.labelTouched && label !== defaultName) {
      k.label = defaultName;
      setLabelRaw(defaultName);
    }
  }, [defaultName]);

  // 写真があるのに縮めた写真が無い（開き直した）ときは作る
  useEffect(() => {
    if (image && !display) {
      const d = makeDisplay(session);
      k.display = d;
      setDisplay(d);
    }
  }, [image]);

  const close = () => {
    if (closed.current) return;
    closed.current = true;
    if (kept === k) kept = null;
    session.dispose();
    onClose();
  };
  const requestClose = () => {
    if (busyRef.current) return;
    if (session.image.peek() && step !== 'done') setAskLeave(true);
    else close();
  };

  const take = async (file: File | Blob | null | undefined) => {
    if (!file || busyRef.current) return;
    setErr(null);
    const ok = await session.loadFile(file);
    if (!alive.current || closed.current) return;
    if (!ok) {
      setErr(session.error.peek() ?? '画像を読めなかった。べつの写真でためして');
      return;
    }
    // 画面にひと息つかせてから、縮めた写真を作る
    await new Promise((r) => setTimeout(r, 0));
    const d = makeDisplay(session);
    k.display = d;
    setDisplay(d);
    setTab(session.needsCorners.peek() ? 'corners' : 'result');
    setStep('adjust');
  };

  // 落とした写真から始めるとき: その写真を読む（1 回だけ）
  const startedWith = useRef<Blob | null>(null);
  useEffect(() => {
    if (!file || startedWith.current === file) return;
    startedWith.current = file;
    if (step !== 'get' || session.image.peek()) retakeFor(file);
    else void take(file);
  }, [file]);

  const openCamera = () => {
    markCameraOpen();
    camInput.current?.click();
  };
  const openFile = () => fileInput.current?.click();

  // カメラから始めるとき: 直前のタップの勢いが残っていれば、そのままカメラを開く（無ければ大きなボタンを押してもらう）
  useEffect(() => {
    if (source !== 'camera' || step !== 'get' || session.image.peek()) return;
    const ua = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
    if (ua?.isActive) {
      try {
        markCameraOpen();
        camInput.current?.click();
      } catch {
        /* ボタンを押してもらう */
      }
    }
  }, []);

  // 貼りつけ（パソコン）
  useEffect(() => {
    if (step !== 'get') return;
    const onPaste = (e: ClipboardEvent) => {
      const items = Array.from(e.clipboardData?.items ?? []);
      const f = items.find((i) => i.kind === 'file' && i.type.startsWith('image/'))?.getAsFile();
      if (f) {
        e.preventDefault();
        void take(f);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [step]);

  const dropHandlers = {
    onDragOver: (e: DragEvent) => {
      if (!Array.from(e.dataTransfer?.types ?? []).includes('Files')) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = step === 'get' ? 'copy' : 'none';
      if (step === 'get') setOver(true);
    },
    onDragLeave: () => setOver(false),
    onDrop: (e: DragEvent) => {
      if (!Array.from(e.dataTransfer?.types ?? []).includes('Files')) return;
      e.preventDefault();
      setOver(false);
      if (step !== 'get') return;
      const f = Array.from(e.dataTransfer?.files ?? []).find((x) => !x.type || x.type.startsWith('image/'));
      if (f) void take(f);
      else setErr('画像のファイルではない。写真か画像をえらんで');
    },
  };

  const retake = () => {
    session.clear();
    k.display = null;
    setDisplay(null);
    setErr(null);
    setStep('get');
  };
  /** 途中の絵があっても、新しく落とした写真に替える */
  function retakeFor(f: Blob) {
    retake();
    void take(f);
  }

  const nameN = countChars(label.trim());
  const nameOk = nameN > 0 && nameN <= 12;

  const submit = async () => {
    if (busyRef.current || !nameOk) return;
    busyRef.current = true;
    setErr(null);
    setSubmitting('cut');
    try {
      const res = await session.apply();
      if (!alive.current) return;
      if (!res) {
        setErr(session.error.peek() ?? 'うまく切りぬけなかった。「整える」にもどって、もう一度ためして');
        return;
      }
      setSubmitting('send');
      const name = cleanLabel(label) ?? defaultName;
      await store.addAsset({ kind: 'drawing', label: name, mock: false, lineArt: session.isLineArt.peek() && !session.inkColor.peek() }, res);
      if (!alive.current) return;
      setArrived(false);
      setDone({ thumb: res.thumb, label: name, lineArt: session.isLineArt.peek() && !session.inkColor.peek(), sentAt: Date.now() });
      doneAt.current = Date.now();
      setStep('done');
    } catch (e) {
      if (alive.current) setErr(friendly(e, 'レーンに入れられなかった。もう一度おして'));
    } finally {
      busyRef.current = false;
      if (alive.current) setSubmitting(null);
    }
  };

  const again = () => {
    if (tooSoon()) return;
    session.clear();
    k.display = null;
    k.labelTouched = false;
    k.label = defaultName;
    setLabelRaw(defaultName);
    setDisplay(null);
    setDone(null);
    setErr(null);
    setStep('get');
    // 押したその場で開く（ブラウザは、押したときにしかカメラやファイルを開かせない）
    if (source === 'camera') openCamera();
    else openFile();
  };

  const inputs = (
    <>
      <input
        ref={camInput}
        type="file"
        accept="image/*"
        capture="environment"
        class="ui-visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="cutout-camera-input"
        onChange={(e) => {
          const t = e.currentTarget as HTMLInputElement;
          const f = t.files?.[0];
          t.value = '';
          if (f) clearCameraOpen();
          void take(f);
        }}
      />
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        class="ui-visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="cutout-file-input"
        onChange={(e) => {
          const t = e.currentTarget as HTMLInputElement;
          const f = t.files?.[0];
          t.value = '';
          void take(f);
        }}
      />
    </>
  );

  const corners: Corners | null = session.corners.value;
  const rotate = () => session.setCorners(rotateCorners(corners ?? (image ? fullFrame(image.w, image.h) : fullFrame(1, 1))));

  // ───── それぞれの段 ─────

  const errLine = err ? (
    <>
      <p class={s.err} role="alert" data-testid="cutout-error">
        <Icon name="alert" size={16} />
        {err}
      </p>
      {source === 'camera' && step === 'get' && err.includes('うまくいかなかった') && (
        <p class={s.errTip} data-testid="cutout-error-tip">
          {CAMERA_TIP_SHORT}
        </p>
      )}
    </>
  ) : null;

  const albumButton = (
    <Button variant={cameraLost ? 'primary' : 'quiet'} icon="image" onClick={openFile} data-testid="cutout-album">
      写真の中からえらぶ
    </Button>
  );
  const getBody = (
    <div class={s.get} data-over={over ? 'true' : undefined}>
      {cameraLost && source === 'camera' && !loading && (
        <>
          <p class={s.tip} role="status" data-testid="cutout-camera-lost">
            <Icon name="camera" size={18} />
            <span>{CAMERA_LOST_TEXT}</span>
          </p>
          {albumButton}
        </>
      )}
      {loading ? (
        <div class={s.loading} data-testid="cutout-loading">
          <Spinner size={30} />
          <span>写真を読みこんでいる</span>
        </div>
      ) : source === 'camera' ? (
        <button type="button" class={s.shoot} onClick={openCamera} data-testid="cutout-shoot">
          <span class={s.shootDisc}>
            <Icon name="camera" size={50} stroke={1.8} />
          </span>
          <span class={s.shootText}>絵を撮る</span>
          <span class={s.shootHint}>真上から、明るいところで</span>
        </button>
      ) : (
        <button type="button" class={s.dropZone} onClick={openFile} data-testid="cutout-pick">
          <span class={s.dropIcon}>
            <Icon name="image" size={34} />
          </span>
          <span class={s.dropText}>画像をえらぶ</span>
          <span class={s.dropHint}>{phone ? '写真か画像をえらぶ' : 'ここに落とすか、貼りつけ（Ctrl + V）でも入る'}</span>
        </button>
      )}
      <p class={s.tip}>
        <Icon name="sheet" size={18} />
        <span>{TIP}</span>
      </p>
      {source === 'camera' && !loading && !cameraLost && albumButton}
      {errLine}
    </div>
  );

  const kindControls = (
    <div class={s.controls}>
      <Segmented<CutoutMode>
        block
        label="絵の種類"
        value={mode}
        onChange={(m) => session.setMode(m)}
        options={(['line', 'color', 'none'] as CutoutMode[]).map((m) => ({ value: m, label: MODE_TEXT[m].label }))}
      />
      <p class={s.explain} data-testid="mode-explain">
        {MODE_TEXT[mode].text}
        {mode === 'line' && (
          <>
            <br />
            <span class={s.inkNote}>
              <span class={s.inkDot} style={{ background: ink }} />
              線は、ポスターの文字の色になる
            </span>
          </>
        )}
      </p>
      <Slider
        label="線の濃さ"
        value={Math.round(session.strength.value * 100)}
        min={0}
        max={100}
        step={1}
        onChange={(v) => session.setStrength(v / 100)}
        format={(v) => (v < 34 ? 'くっきり' : v > 66 ? 'うすい線も' : 'ふつう')}
        ends={['こい線だけ', 'うすい線ものこす']}
        disabled={mode === 'none'}
      />
    </div>
  );

  const bgSwitch = (
    <Segmented<PreviewBg>
      label="できあがりの地の色"
      value={bg}
      onChange={setBg}
      class={s.bgSeg}
      options={[
        { value: 'white', label: '白' },
        { value: 'paper', label: '紙の色' },
        { value: 'dark', label: 'こい色' },
      ]}
    />
  );

  const cornersHint = needsCorners ? (
    <div class={s.needCorners} data-testid="needs-corners">
      <span>
        <Icon name="crop" size={16} />
        紙の4すみに合わせて
      </span>
      <Button size="sm" variant="plain" onClick={() => session.confirmCorners()} data-testid="corners-ok">
        このままでいい
      </Button>
    </div>
  ) : null;

  const editor = image ? (
    <CornerEditor imgW={image.w} imgH={image.h} display={display} corners={corners} attention={needsCorners} onChange={(c) => session.setCorners(c)} />
  ) : null;

  const previewPane = <PreviewPane image={preview} lineArt={lineArt} bg={bg} paper={paper} ink={ink} busy={previewing} empty={empty} />;

  const adjustBody = phone ? (
    <div class={s.adjustPhone}>
      <Segmented<Tab>
        block
        label="見るもの"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'corners', label: '紙のすみ', icon: 'crop' },
          { value: 'result', label: 'できあがり', icon: 'eye' },
        ]}
      />
      <div class={s.stagePhone}>
        {tab === 'corners' ? editor : previewPane}
        {tab === 'corners' && cornersHint}
        <div class={s.stageTools}>
          {tab === 'result' && bgSwitch}
          <IconButton icon="rotate" label="向きを回す" tone="solid" onClick={rotate} data-testid="cutout-rotate" />
        </div>
      </div>
      {tab === 'result' ? kindControls : <p class={s.explain}>まるいつまみを、紙のすみまで引っぱる。指のそばに大きく出る</p>}
    </div>
  ) : (
    <div class={s.adjustPc}>
      <div class={s.colPhoto}>
        <div class={s.colHead}>
          <b>紙のすみ</b>
          <span>つまみを紙のすみに合わせる</span>
        </div>
        <div class={s.photoWrap}>
          {editor}
          {cornersHint}
        </div>
      </div>
      <div class={s.colResult}>
        <div class={s.colHead}>
          <b>できあがり</b>
          <span class={s.colTools}>
            {bgSwitch}
            <IconButton icon="rotate" label="向きを回す" onClick={rotate} data-testid="cutout-rotate" />
          </span>
        </div>
        {previewPane}
        {kindControls}
      </div>
    </div>
  );

  const nameBody = (
    <div class={s.nameStep}>
      <div class={s.namePreview}>
        <PreviewPane image={preview} lineArt={lineArt} bg="paper" paper={paper} ink={ink} busy={false} empty={false} large />
      </div>
      <TextField label="絵の名前" value={label} onInput={setLabel} max={12} placeholder="たとえば まぐろ" hint="みんなのレーンに、この名前で出る" onEnter={() => void submit()} enterKeyHint="send" data-testid="cutout-name" />
      {submitting && (
        <p class={s.progress} role="status" data-testid="cutout-progress">
          <Spinner size={16} />
          {submitting === 'cut' ? 'きれいに切りぬいている' : 'レーンに送っている'}
        </p>
      )}
      {errLine}
    </div>
  );

  const doneBody = done ? (
    <div class={s.done} data-testid="cutout-done">
      <div class={s.doneLane} aria-hidden="true">
        <span class={s.doneBelt} />
        <span class={s.doneRide}>
          <span class={s.doneArt} style={{ background: paper }}>
            <DoneThumb thumb={done.thumb} lineArt={done.lineArt} ink={ink} />
          </span>
          <svg width="120" height="30" viewBox="0 0 100 25">
            <ellipse cx="50" cy="13" rx="48" ry="11" fill="#fff" stroke="#2a2420" stroke-width="1.8" />
            <ellipse cx="50" cy="12" rx="32" ry="6" fill="none" stroke="#e7dcc8" stroke-width="1.8" />
          </svg>
        </span>
        {send === 'arrived' && (
          <span class={s.confetti}>
            <Confetti count={16} seed={5} />
          </span>
        )}
      </div>
      {send === 'arrived' ? (
        <>
          <h2 class={s.doneTitle} data-testid="cutout-arrived">
            レーンにのった
          </h2>
          <p class={s.doneText}>「{done.label}」が、みんなのレーンに流れていった。{phone ? 'パソコンで、置き場所を決める' : '引っぱって、ポスターに置ける'}</p>
        </>
      ) : (
        <div role="status" data-testid="cutout-sending" data-send={send ?? undefined}>
          <h2 class={`${s.doneTitle} ${s.doneSending}`}>
            {send === 'slow' ? <Icon name="alert" size={20} /> : <Spinner size={20} />}
            {SENDING_TEXT}
          </h2>
          <p class={s.doneText}>{send === 'slow' ? SEND_SLOW_TEXT : `「${done.label}」を、みんなのレーンへ送っている`}</p>
        </div>
      )}
    </div>
  ) : null;

  const body = step === 'get' ? getBody : step === 'adjust' ? adjustBody : step === 'name' ? nameBody : doneBody;

  const foot =
    step === 'get' ? null : step === 'adjust' ? (
      <div class={s.foot}>
        <Button variant="plain" icon={source === 'camera' ? 'camera' : 'image'} onClick={retake} data-testid="cutout-retake">
          {source === 'camera' ? '撮り直す' : 'えらび直す'}
        </Button>
        <Button
          variant="primary"
          size="lg"
          iconEnd="chevronRight"
          disabled={!image || empty}
          onClick={() => {
            if (session.needsCorners.peek()) session.confirmCorners();
            setStep('name');
          }}
          class={s.grow}
          data-testid="cutout-next"
        >
          つぎへ
        </Button>
      </div>
    ) : step === 'name' ? (
      <div class={s.foot}>
        <Button variant="plain" icon="chevronLeft" disabled={!!submitting} onClick={() => setStep('adjust')} data-testid="cutout-back">
          もどる
        </Button>
        <Button variant="primary" size="lg" icon="send" busy={!!submitting} disabled={!nameOk} onClick={() => void submit()} class={s.grow} data-testid="cutout-submit">
          レーンに入れる
        </Button>
      </div>
    ) : (
      <div class={s.foot}>
        <Button variant="plain" onClick={() => !tooSoon() && close()} data-testid="cutout-finish">
          おわる
        </Button>
        <Button variant="primary" size="lg" icon={source === 'camera' ? 'camera' : 'image'} onClick={again} class={s.grow} data-testid="cutout-again">
          もう1枚
        </Button>
      </div>
    );

  const stepNo = step === 'get' ? 0 : step === 'adjust' ? 1 : step === 'name' ? 2 : 3;
  const title = step === 'get' ? (source === 'camera' ? '絵を撮る' : '絵をいれる') : step === 'adjust' ? '整える' : step === 'name' ? '名前をつける' : doneTitle(send);

  const leave = (
    <Dialog
      open={askLeave}
      onClose={() => setAskLeave(false)}
      title="とちゅうの絵をすてる？"
      text="閉じると、いま整えている絵は消える。レーンには入らない"
      actions={
        <>
          <Button variant="quiet" onClick={() => setAskLeave(false)} data-testid="leave-stay">
            つづける
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              setAskLeave(false);
              close();
            }}
            data-testid="leave-discard"
          >
            すてて閉じる
          </Button>
        </>
      }
    />
  );

  if (phone) {
    return (
      <div class={s.phone} data-testid="cutout-sheet" data-step={step} {...dropHandlers}>
        <header class={s.phoneHead}>
          <IconButton icon="close" label="閉じる" tone="dark" onClick={requestClose} data-testid="cutout-close" />
          <span class={s.phoneTitle}>{title}</span>
          <span class={s.dotsOnDark}>
            <ProgressDots total={3} done={stepNo} label={`${Math.min(3, stepNo + 1)} / 3`} />
          </span>
        </header>
        <div class={s.phoneBody} data-step={step}>
          {body}
        </div>
        {foot && <div class={s.phoneFoot}>{foot}</div>}
        {inputs}
        {leave}
      </div>
    );
  }
  return (
    <>
      <Sheet
        open
        onClose={requestClose}
        title={title}
        lead={
          <span class={s.dotsOnDark}>
            <ProgressDots total={3} done={stepNo} label={`${Math.min(3, stepNo + 1)} / 3`} />
          </span>
        }
        foot={foot ?? undefined}
        class={`${s.wide} ${s.wideStep}`}
        data-testid="cutout-sheet"
      >
        <div class={s.pcBody} data-step={step} {...dropHandlers}>
          {body}
        </div>
        {inputs}
      </Sheet>
      {leave}
    </>
  );
}

/** できた絵の小さな見本（線の絵は、ポスターの文字の色で） */
function DoneThumb({ thumb, lineArt, ink }: { thumb: string; lineArt: boolean; ink: string }) {
  if (!lineArt) return <img src={thumb} alt="" />;
  const url = `url("${thumb.replace(/"/g, '%22')}")`;
  return <span class={s.doneLine} style={{ background: ink, maskImage: url, WebkitMaskImage: url }} role="img" aria-hidden="true" />;
}

export default CutoutSheet;
