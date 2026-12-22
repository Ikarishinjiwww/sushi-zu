/**
 * 撮った絵をとりこむ画面の、純粋な処理（名前・画面の上の位置・縮めた写真・4すみ）。
 */
import type { CutoutMode, Pt } from '../../contracts/assets.ts';

export type Corners = [Pt, Pt, Pt, Pt];

export const LABEL_MAX = 12;

/** 「イラスト1」「イラスト2」… いちばん大きい番号の次（12/22 より前の「絵 3」も数える） */
export function nextDrawingName(labels: string[]): string {
  let n = 0;
  for (const l of labels) {
    const m = /^(?:イラスト|絵)\s*([0-9０-９]+)$/.exec((l ?? '').trim());
    if (!m) continue;
    const k = Number(m[1]!.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)));
    if (Number.isFinite(k) && k > n) n = k;
  }
  return `イラスト${n + 1}`;
}

/** 名前を整える（前後の空白、改行、12 字まで）。空なら null */
export function cleanLabel(v: string): string | null {
  const t = (v ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  return Array.from(t).slice(0, LABEL_MAX).join('');
}

/** 箱の中に、縦横比を保って収める（まんなか） */
export function fitInBox(boxW: number, boxH: number, w: number, h: number): { k: number; x: number; y: number; w: number; h: number } {
  if (!(boxW > 0 && boxH > 0 && w > 0 && h > 0)) return { k: 0, x: 0, y: 0, w: 0, h: 0 };
  const k = Math.min(boxW / w, boxH / h);
  const dw = w * k;
  const dh = h * k;
  return { k, x: (boxW - dw) / 2, y: (boxH - dh) / 2, w: dw, h: dh };
}

export function clampPt(p: Pt, w: number, h: number): Pt {
  return { x: Math.min(w, Math.max(0, p.x)), y: Math.min(h, Math.max(0, p.y)) };
}

export function fullFrame(w: number, h: number): Corners {
  return [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ];
}

/** 向きを 90° 回す（できあがりの左上になる角を 1 つずらす） */
export function rotateCorners(c: Corners): Corners {
  return [c[3], c[0], c[1], c[2]];
}

/** 4 すみが、つぶれていない四角か（面積がある・ねじれていない） */
export function quadOk(c: Corners): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i += 1) {
    const a = c[i]!;
    const b = c[(i + 1) % 4]!;
    const d = c[(i + 2) % 4]!;
    const cross = (b.x - a.x) * (d.y - b.y) - (b.y - a.y) * (d.x - b.x);
    if (Math.abs(cross) < 1e-6) return false;
    const sg = Math.sign(cross);
    if (sign === 0) sign = sg;
    else if (sg !== sign) return false;
  }
  return true;
}

/**
 * 写真を長辺 maxSide くらいまで縮める（整数倍の箱で平均）。画面に出すため・虫めがね用。
 * 4000px の写真を丸ごと canvas に置くより、ずっと軽い。
 */
export function shrinkPixels(src: Uint8ClampedArray, w: number, h: number, maxSide: number): { data: Uint8ClampedArray; w: number; h: number } {
  const k = Math.max(1, Math.ceil(Math.max(w, h) / Math.max(1, maxSide)));
  if (k === 1) return { data: src, w, h };
  const ow = Math.max(1, Math.floor(w / k));
  const oh = Math.max(1, Math.floor(h / k));
  const out = new Uint8ClampedArray(ow * oh * 4);
  const inv = 1 / (k * k);
  for (let oy = 0; oy < oh; oy += 1) {
    for (let ox = 0; ox < ow; ox += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let dy = 0; dy < k; dy += 1) {
        let p = ((oy * k + dy) * w + ox * k) * 4;
        for (let dx = 0; dx < k; dx += 1) {
          r += src[p]!;
          g += src[p + 1]!;
          b += src[p + 2]!;
          a += src[p + 3]!;
          p += 4;
        }
      }
      const q = (oy * ow + ox) * 4;
      out[q] = r * inv;
      out[q + 1] = g * inv;
      out[q + 2] = b * inv;
      out[q + 3] = a * inv;
    }
  }
  return { data: out, w: ow, h: oh };
}

export const MODE_TEXT: Record<CutoutMode, { label: string; text: string }> = {
  line: { label: '線画', text: '線だけを残します。線はポスターの文字の色になります' },
  color: { label: '色つき', text: 'まわりの紙だけを透明にします。塗った色は残ります' },
  none: { label: 'そのまま', text: '写真のまま、四角い形で置きます' },
};

/** できあがりの見本の色: 線の絵は、その地の上でのポスターの文字の色にする */
export function lineInkFor(bg: 'white' | 'paper' | 'dark', _paper: string, ink: string): string {
  if (bg === 'dark') return '#fffaf0';
  if (bg === 'paper') return ink;
  return isLight(ink) ? '#2a2420' : ink;
}

export function isLight(hex: string): boolean {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return true;
  const n = parseInt(m[1]!, 16);
  const l = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  return l > 0.6;
}

/** あやまりのことばを 1 文にする（こちらで作ったやさしい日本語はそのまま） */
export function friendly(e: unknown, fallback: string): string {
  const m = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
  if (m && /[ぁ-んァ-ン一-龯]/.test(m) && m.length <= 80) return m;
  return fallback;
}

// ───── カメラからもどったら、ページが開き直していた（iPhone） ─────
// iOS は、カメラを開いているあいだにタブを開き直すことがあり、撮った写真がなくなる。
// カメラを開く直前に印を付け、写真が来たら外す。シートを開いたときに、ページを開く前の印が残っていたら、
// 「開き直した？」と 1 行で言い、「写真の中からえらぶ」を先に出す。

export const CAMERA_FLAG_KEY = 'sushi-studio.camera-open.v1';

type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function session(): KV | null {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage : null;
  } catch {
    return null;
  }
}

/** カメラを開く直前 */
export function markCameraOpen(now = Date.now(), kv: KV | null = session()): void {
  try {
    kv?.setItem(CAMERA_FLAG_KEY, String(now));
  } catch {
    /* 保存できなくても撮れる */
  }
}

/** 写真が来た */
export function clearCameraOpen(kv: KV | null = session()): void {
  try {
    kv?.removeItem(CAMERA_FLAG_KEY);
  } catch {
    /* なくてよい */
  }
}

/**
 * このページを開くより前にカメラを開いたまま、写真が来ていなかったか（= カメラのあいだにページが開き直した）。
 * 見たら印は外す（何度も言わない）。同じページのうちにカメラをやめただけなら false。
 */
export function cameraLostOnReload(pageStart: number, kv: KV | null = session()): boolean {
  let raw: string | null = null;
  try {
    raw = kv?.getItem(CAMERA_FLAG_KEY) ?? null;
  } catch {
    return false;
  }
  if (raw == null) return false;
  const at = Number(raw);
  const lost = Number.isFinite(at) && at > 0 && at < pageStart;
  if (lost) clearCameraOpen(kv);
  return lost;
}

export const CAMERA_LOST_TEXT = 'カメラから戻ったときに、画面が再読み込みされましたか？ カメラアプリで撮影してから「写真から選ぶ」で追加することもできます';
export const CAMERA_TIP_SHORT = 'カメラアプリで撮影して、「写真から選ぶ」で追加することもできます';

// ───── 送った絵が、ほんとうに届いたか ─────
// addAsset は書きこみの返事を待たずに返る。「レーンにのった」は、送った書きこみがぜんぶ届いてから（store.pending が 0）。
// 8 秒たっても届かなければ「つながりが弱い」。言い方と時間は、スマホのはじめの画面とそろえる。

export const SEND_SLOW_MS = 8000;
export const SENDING_TEXT = '送信中…';
export const SEND_SLOW_TEXT = '通信が不安定です。このままお待ちください（閉じると送信されません）';

export type SendState = 'sending' | 'slow' | 'arrived';

/** 送ったあとの状態。arrived は一度なったら戻さない（呼ぶ側が覚える） */
/** できあがりの画面の題。届くまでは「できた」と言わない（本文の「おくっています…」と食いちがわないように） */
export function doneTitle(send: SendState | null): string {
  return send === 'arrived' ? '完了' : '送信中';
}

export function sendState(pending: number, sentAt: number, now: number, arrivedBefore: boolean): SendState {
  if (arrivedBefore || !(pending > 0)) return 'arrived';
  return now - sentAt >= SEND_SLOW_MS ? 'slow' : 'sending';
}
