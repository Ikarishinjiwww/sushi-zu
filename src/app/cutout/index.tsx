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
import { createCutoutSession, GENERIC_FAILURE, type CutoutSession } from '../../cutout/session.ts';
import { Button, Confetti, Dialog, Icon, IconButton, ProgressDots, Segmented, Sheet, Slider, Spinner, TextField, countChars } from '../../ui/index.ts';
import { CornerEditor } from './CornerEditor.tsx';
import { HELPER_NAME } from '../../ui/helperName.ts';
import { askOffReason } from '../ask/offReason.ts';
import { StylePick } from '../ask/StylePick.tsx';
import type { AppContextX } from '../context.ts';
import { finishAsset, placeOnSheet } from '../lane/index.ts';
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

/** 1 画面に 1 つのこと: 撮る → 角を合わせる → 仕上がりを見る → 名前を付けて追加 → 届いた */
type Step = 'get' | 'corners' | 'result' | 'name' | 'done';

interface Kept {
  roomId: string;
  session: CutoutSession;
  display: HTMLCanvasElement | null;
  step: Step;
  label: string;
  labelTouched: boolean;
  bg: PreviewBg;
  at: number;
}

/** 画面が組みかわっても続きから始められるよう、ここに持つ（同時に開くのは 1 つ） */
let kept: Kept | null = null;
const KEEP_MS = 30 * 60_000;

const PHONE_MAX = 760;
const TIP = '紙全体が入るように、明るい場所で真上から撮影します';
const TIP_FILE = '紙全体が写った写真を選ぶと、きれいに切り抜けます';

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
    kept = { roomId: store.roomId, session: createCutoutSession(), display: null, step: 'get', label: '', labelTouched: false, bg: 'paper', at: Date.now() };
    return kept;
  }, [store.roomId]);
  const session = k.session;
  const [step, setStepRaw] = useState<Step>(k.step);
  const [label, setLabelRaw] = useState(k.label);
  const [bg, setBgRaw] = useState<PreviewBg>(k.bg);
  const [display, setDisplay] = useState<HTMLCanvasElement | null>(k.display);
  const [err, setErr] = useState<string | null>(null);
  const [skipCorners, setSkipCorners] = useState(false);
  // カメラのあいだにページが開き直して、写真がなくなった（iPhone）。開いたときに 1 回だけ見る
  const [cameraLost] = useState(() => source === 'camera' && cameraLostOnReload(pageStartedAt()));
  const [submitting, setSubmitting] = useState<null | 'cut' | 'send'>(null);
  const [askLeave, setAskLeave] = useState(false);
  const [done, setDone] = useState<{ id: string; thumb: string; label: string; lineArt: boolean; sentAt: number } | null>(null);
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
      setErr(session.error.peek() ?? '画像を読み込めませんでした。別の写真でお試しください');
      return;
    }
    // 画面にひと息つかせてから、縮めた写真を作る
    await new Promise((r) => setTimeout(r, 0));
    const d = makeDisplay(session);
    k.display = d;
    setDisplay(d);
    // 紙の角を自信をもって見つけられたら、角の画面は飛ばす（「角を調整」で戻れる）。飛ばしたら、進みの点からも外す
    const skip = !session.needsCorners.peek();
    setSkipCorners(skip);
    setStep(skip ? 'result' : 'corners');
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
      else setErr('画像ファイルではありません。写真か画像を選んでください');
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
        setErr(session.error.peek() ?? '切り抜きに失敗しました。「戻る」から調整して、もう一度お試しください');
        return;
      }
      setSubmitting('send');
      const name = cleanLabel(label) ?? defaultName;
      const id = await store.addAsset({ kind: 'drawing', label: name, mock: false, lineArt: session.isLineArt.peek() && !session.inkColor.peek() }, res);
      if (!alive.current) return;
      setArrived(false);
      setDone({ id, thumb: res.thumb, label: name, lineArt: session.isLineArt.peek() && !session.inkColor.peek(), sentAt: Date.now() });
      doneAt.current = Date.now();
      setStep('done');
    } catch (e) {
      if (alive.current) setErr(friendly(e, 'イラスト一覧に追加できませんでした。もう一度お試しください'));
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
      {source === 'camera' && step === 'get' && err === GENERIC_FAILURE && (
        <p class={s.errTip} data-testid="cutout-error-tip">
          {CAMERA_TIP_SHORT}
        </p>
      )}
    </>
  ) : null;

  const albumButton = (
    <Button variant={cameraLost ? 'primary' : 'quiet'} icon="image" onClick={openFile} data-testid="cutout-album">
      写真から選ぶ
    </Button>
  );
  // 何をどう撮るかは、文の段落ではなく小さな絵 + 1 文で
  const howTo = (
    <p class={s.howTo}>
      <ShootPicture />
      <span>{source === 'camera' ? TIP : TIP_FILE}</span>
    </p>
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
          <span>写真を読み込んでいます…</span>
        </div>
      ) : source === 'camera' ? (
        <button type="button" class={s.shoot} onClick={openCamera} data-testid="cutout-shoot">
          <span class={s.shootDisc}>
            <Icon name="camera" size={46} stroke={1.8} />
          </span>
          <span class={s.shootText}>イラストを撮影</span>
        </button>
      ) : (
        <button type="button" class={s.dropZone} onClick={openFile} data-testid="cutout-pick">
          <span class={s.dropIcon}>
            <Icon name="image" size={30} />
          </span>
          <span class={s.dropText}>画像を選ぶ</span>
          {!phone && <span class={s.dropHint}>ドロップ・貼り付け（Ctrl+V）でも追加できます</span>}
        </button>
      )}
      {!loading && howTo}
      {source === 'camera' && !loading && !cameraLost && albumButton}
      {errLine}
    </div>
  );

  const kindControls = (
    <div class={s.controls}>
      <Segmented<CutoutMode>
        block
        label="イラストの種類"
        value={mode}
        onChange={(m) => session.setMode(m)}
        options={(['line', 'color', 'none'] as CutoutMode[]).map((m) => ({ value: m, label: MODE_TEXT[m].label }))}
      />
      <p class={s.explain} data-testid="mode-explain">
        {mode === 'line' ? (
          <span class={s.inkNote}>
            <span class={s.inkDot} style={{ background: ink }} />
            {MODE_TEXT.line.text}
          </span>
        ) : (
          MODE_TEXT[mode].text
        )}
      </p>
      {mode !== 'none' && <Slider
        label="線の濃さ"
        value={Math.round(session.strength.value * 100)}
        min={0}
        max={100}
        step={1}
        onChange={(v) => session.setStrength(v / 100)}
        format={(v) => (v < 34 ? 'くっきり' : v > 66 ? '薄い線も' : '標準')}
        ends={['濃い線だけ', '薄い線も残す']}
      />}
    </div>
  );

  const bgSwitch = (
    <Segmented<PreviewBg>
      label="完成イメージの背景色"
      value={bg}
      onChange={setBg}
      class={s.bgSeg}
      options={[
        { value: 'white', label: '白' },
        { value: 'paper', label: '紙の色' },
        { value: 'dark', label: '濃い色' },
      ]}
    />
  );

  const editor = image ? (
    <CornerEditor imgW={image.w} imgH={image.h} display={display} corners={corners} attention={needsCorners} onChange={(c) => session.setCorners(c)} />
  ) : null;

  const previewPane = <PreviewPane image={preview} lineArt={lineArt} bg={bg} paper={paper} ink={ink} busy={previewing} empty={empty} />;

  const cornersBody = (
    <div class={s.cornersStep}>
      <p class={s.stepLead} data-testid={needsCorners ? 'needs-corners' : 'corners-lead'}>
        <Icon name="crop" size={16} />
        {phone ? '丸いつまみを、紙の4つの角までドラッグします' : '丸いつまみを、紙の4つの角に合わせます'}
      </p>
      <div class={s.photoWrap}>{editor}</div>
      <div class={s.stepTools}>
        <IconButton icon="rotate" label="回転" tone="solid" onClick={rotate} data-testid="cutout-rotate" />
      </div>
    </div>
  );

  const resultBody = (
    <div class={phone ? s.resultPhone : s.resultPc}>
      <div class={s.resultView}>
        {previewPane}
        <div class={s.resultTools}>
          {/* 見くらべるための背景。イラストには入らない（種類の選びものと並ぶので、名前を付ける） */}
          <span class={s.bgPick}>
            <span class={s.bgLabel}>背景で見え方を確認</span>
            {bgSwitch}
          </span>
          <Button size="sm" variant="quiet" icon="crop" onClick={() => {
              setSkipCorners(false);
              setStep('corners');
            }} data-testid="cutout-corners">
            角を調整
          </Button>
        </div>
      </div>
      {kindControls}
    </div>
  );

  const nameBody = (
    <div class={s.nameStep}>
      <div class={s.namePreview}>
        <PreviewPane image={preview} lineArt={lineArt} bg="paper" paper={paper} ink={ink} busy={false} empty={false} large />
      </div>
      <TextField label="イラストの名前" value={label} onInput={setLabel} max={12} placeholder="例：まぐろ" hint="全員のイラスト一覧に、この名前で表示されます" onEnter={() => void submit()} enterKeyHint="send" data-testid="cutout-name" />
      {submitting && (
        <p class={s.progress} role="status" data-testid="cutout-progress">
          <Spinner size={16} />
          {submitting === 'cut' ? '切り抜いています…' : 'イラスト一覧に送信中…'}
        </p>
      )}
      {errLine}
    </div>
  );

  // 届いたら、そのまま次の 1 手を押せるようにする（パソコンだけ。スマホでは配置しない）。
  // 入口が「紙に描いた絵を清書する」なので、清書がいちばん目立つ。清書しないで、そのまま使うこともできる
  const finishOff = done && !phone ? askOffReason(ctx as AppContextX) : null;
  const nextMoves =
    done && send === 'arrived' && !phone ? (
      <>
      <p class={s.doneText}>{finishOff ? `清書：${finishOff.text}` : `清書すると、描き直した案がポスターの下の${HELPER_NAME}とのやりとりに出ます`}</p>
      <div class={s.doneMoves}>
        {!finishOff && <StylePick ctx={ctx as AppContextX} />}
        <Button
          variant={finishOff ? 'plain' : 'primary'}
          icon="pencil"
          disabled={!!finishOff}
          onClick={() => {
            finishAsset(ctx, done.id);
            close();
          }}
          data-testid="cutout-clean"
        >
          清書する
        </Button>
        <Button
          variant="plain"
          icon="image"
          onClick={() => {
            if (placeOnSheet(ctx, done.id)) close();
          }}
          data-testid="cutout-place"
        >
          このままポスターに置く
        </Button>
      </div>
      </>
    ) : null;

  const doneBody = done ? (
    <div class={s.done} data-testid="cutout-done">
      <div class={s.doneArtWrap} aria-hidden="true">
        <span class={s.doneArt} style={{ background: paper }}>
          <DoneThumb thumb={done.thumb} lineArt={done.lineArt} ink={ink} />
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
            イラスト一覧に追加しました
          </h2>
          {phone && <p class={s.doneText}>「{done.label}」は、パソコンでポスターに配置できます</p>}
          {nextMoves}
        </>
      ) : (
        <div role="status" data-testid="cutout-sending" data-send={send ?? undefined}>
          <h2 class={`${s.doneTitle} ${s.doneSending}`}>
            {send === 'slow' ? <Icon name="alert" size={20} /> : <Spinner size={20} />}
            {SENDING_TEXT}
          </h2>
          <p class={s.doneText}>{send === 'slow' ? SEND_SLOW_TEXT : `「${done.label}」を全員のイラスト一覧に送信しています`}</p>
        </div>
      )}
    </div>
  ) : null;

  const body = step === 'get' ? getBody : step === 'corners' ? cornersBody : step === 'result' ? resultBody : step === 'name' ? nameBody : doneBody;

  const retakeButton = (
    <Button variant="plain" icon={source === 'camera' ? 'camera' : 'image'} onClick={retake} data-testid="cutout-retake">
      {source === 'camera' ? '撮り直す' : '選び直す'}
    </Button>
  );
  const foot =
    step === 'get' ? null : step === 'corners' ? (
      <div class={s.foot}>
        {retakeButton}
        <Button
          variant="primary"
          size="lg"
          iconEnd="chevronRight"
          disabled={!image}
          onClick={() => {
            if (session.needsCorners.peek()) session.confirmCorners();
            setStep('result');
          }}
          class={s.grow}
          data-testid="cutout-next"
        >
          次へ
        </Button>
      </div>
    ) : step === 'result' ? (
      <div class={s.foot}>
        {retakeButton}
        <Button variant="primary" size="lg" iconEnd="chevronRight" disabled={!image || empty} onClick={() => setStep('name')} class={s.grow} data-testid="cutout-next">
          次へ
        </Button>
      </div>
    ) : step === 'name' ? (
      <div class={s.foot}>
        <Button variant="plain" icon="chevronLeft" disabled={!!submitting} onClick={() => setStep('result')} data-testid="cutout-back">
          戻る
        </Button>
        <Button variant="primary" size="lg" icon="send" busy={!!submitting} disabled={!nameOk || !!submitting} onClick={() => void submit()} class={s.grow} data-testid="cutout-submit">
          一覧に追加
        </Button>
      </div>
    ) : (
      <div class={s.foot}>
        <Button variant="plain" onClick={() => !tooSoon() && close()} data-testid="cutout-finish">
          終了
        </Button>
        <Button variant={nextMoves ? 'plain' : 'primary'} size="lg" icon={source === 'camera' ? 'camera' : 'image'} onClick={again} class={s.grow} data-testid="cutout-again">
          もう1枚
        </Button>
      </div>
    );

  const STEPS_N = skipCorners ? 3 : 4;
  const skipped = skipCorners ? 1 : 0;
  const stepNo = step === 'get' ? 0 : step === 'corners' ? 1 : step === 'result' ? 2 - skipped : 3 - skipped;
  const title =
    step === 'get'
      ? source === 'camera'
        ? 'イラストを撮影'
        : 'イラストを追加'
      : step === 'corners'
        ? '角を合わせる'
        : step === 'result'
          ? '仕上がりを見る'
          : step === 'name'
            ? '名前を付ける'
            : doneTitle(send);
  const dots = <ProgressDots total={STEPS_N} done={step === 'done' ? STEPS_N : stepNo} label={`${Math.min(STEPS_N, stepNo + 1)}/${STEPS_N}`} />;

  const leave = (
    <Dialog
      open={askLeave}
      onClose={() => setAskLeave(false)}
      title="編集中のイラストを削除しますか？"
      text="閉じると、調整中のイラストは削除されます。一覧には追加されません"
      actions={
        <>
          <Button variant="quiet" onClick={() => setAskLeave(false)} data-testid="leave-stay">
            続ける
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              setAskLeave(false);
              close();
            }}
            data-testid="leave-discard"
          >
            削除して閉じる
          </Button>
        </>
      }
    />
  );

  if (phone) {
    // パソコンにつないだスマホ（その人のカメラ）なら、だれのスマホかを見出しの下に添える
    const meNow = ctx.store.me.value;
    const ownerName = meNow?.owner ? meNow.name : null;
    return (
      <div class={s.phone} data-testid="cutout-sheet" data-step={step} {...dropHandlers}>
        <header class={s.phoneHead}>
          <IconButton icon="close" label="閉じる" onClick={requestClose} data-testid="cutout-close" />
          {ownerName ? (
            <span class={s.phoneTitleBox}>
              <span class={s.phoneTitle}>{title}</span>
              <span class={s.phoneOwner} data-testid="cutout-owner">
                {ownerName}さんのスマホ
              </span>
            </span>
          ) : (
            <span class={s.phoneTitle}>{title}</span>
          )}
          <span class={s.dotsOnDark}>
            {dots}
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
            {dots}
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

/** 真上から紙を撮る小さな絵（説明の段落の代わり） */
function ShootPicture() {
  return (
    <svg class={s.howPic} width="56" height="44" viewBox="0 0 56 44" aria-hidden="true">
      <rect x="6" y="20" width="34" height="20" rx="2" fill="#fff" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.4" />
      <path d="M13 33c4-6 10-7 15-3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
      <rect x="30" y="2" width="16" height="24" rx="3.5" fill="var(--ui-mint-pale)" stroke="var(--ui-primary-ink)" stroke-width="1.5" />
      <circle cx="38" cy="9" r="2.6" fill="none" stroke="var(--ui-primary-ink)" stroke-width="1.3" />
      <path d="M38 28v4" stroke="var(--ui-primary-ink)" stroke-width="1.4" stroke-dasharray="1.6 2" />
    </svg>
  );
}

/** できた絵の小さな見本（線の絵は、ポスターの文字の色で） */
function DoneThumb({ thumb, lineArt, ink }: { thumb: string; lineArt: boolean; ink: string }) {
  if (!lineArt) return <img src={thumb} alt="" />;
  const url = `url("${thumb.replace(/"/g, '%22')}")`;
  return <span class={s.doneLine} style={{ background: ink, maskImage: url, WebkitMaskImage: url }} role="img" aria-hidden="true" />;
}

export default CutoutSheet;
