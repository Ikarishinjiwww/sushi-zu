/**
 * 完成の記念カード（案内の設計 11 章）。ポスターの絵 + メンバーのアイコンと名前 + 日付 +「すしーず」の 1 枚の PNG。
 * その人のパソコンに保存するだけ。どこにも送らない。
 *
 * ポスターの絵は、舞台に出ているポスター（.poster）をそのまま絵にする（置いたイラストも入る）。
 * できなければ、測る係の小さな絵（イラストは入らない）を使い、それも無ければポスターの枠だけで作る（失敗で止めない）。
 */
import type { SushiAvatar } from '../../../contracts/room.ts';

export interface MementoInput {
  poster: Blob | string | null;
  members: { name: string; avatar: SushiAvatar; src: string }[];
  date: Date;
  /** 紙の色（ポスターの絵が無いときの面） */
  paper: string;
  orientation: 'landscape' | 'portrait';
}

/** 「2026年12月22日」 */
export function dateLabel(d: Date): string {
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

/** 保存するファイルの名前（「sushizu-poster-20261222.png」。どの OS・ブラウザでも名前がこわれないよう、英数字だけ） */
export function mementoFileName(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `sushizu-poster-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.png`;
}

function loadImage(src: Blob | string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    let url: string;
    let revoke = false;
    try {
      if (typeof src === 'string') url = src;
      else {
        url = URL.createObjectURL(src);
        revoke = true;
      }
    } catch {
      resolve(null);
      return;
    }
    const img = new Image();
    const done = (v: HTMLImageElement | null) => {
      if (revoke) setTimeout(() => URL.revokeObjectURL(url), 1000);
      resolve(v);
    };
    img.onload = () => done(img);
    img.onerror = () => done(null);
    img.src = url;
  });
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

const W = 1600;
const H = 1000;
const INK = '#2a2f45';
const INK3 = '#6b7084';
const HEAD = "'Kiwi Maru', 'Zen Maru Gothic', 'Hiragino Maru Gothic ProN', 'Yu Gothic UI', sans-serif";
const BODY = "'Zen Maru Gothic', 'Hiragino Maru Gothic ProN', 'Yu Gothic UI', sans-serif";

/** 記念カードを描いて PNG にする。作れなければ null */
export async function drawMemento(input: MementoInput): Promise<Blob | null> {
  try {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    if (!g) return null;
    try {
      await document.fonts?.ready;
    } catch {
      /* 書体を待てなくても描く */
    }
    // 地: 舞台と同じ無彩色の灰。ポスターの色を正しく見せる
    g.fillStyle = '#eceef0';
    g.fillRect(0, 0, W, H);

    // ポスター（左に大きく）
    const area = { x: 64, y: 64, w: 1040, h: H - 128 };
    const ratio = input.orientation === 'portrait' ? 841 / 1189 : 1189 / 841;
    let pw = area.w;
    let ph = pw / ratio;
    if (ph > area.h) {
      ph = area.h;
      pw = ph * ratio;
    }
    const px = area.x + (area.w - pw) / 2;
    const py = area.y + (area.h - ph) / 2;
    g.save();
    g.shadowColor = 'rgba(30,32,40,0.22)';
    g.shadowBlur = 40;
    g.shadowOffsetY = 18;
    g.fillStyle = input.paper || '#ffffff';
    g.fillRect(px, py, pw, ph);
    g.restore();
    const img = input.poster ? await loadImage(input.poster) : null;
    if (img) g.drawImage(img, px, py, pw, ph);

    // 右の列: 名前・日付・メンバー
    const rx = 1160;
    g.fillStyle = INK;
    g.textBaseline = 'alphabetic';
    g.font = `500 64px ${HEAD}`;
    g.fillText('すしーず', rx, 170);
    g.fillStyle = INK3;
    g.font = `500 26px ${BODY}`;
    g.fillText('ポスター工房', rx + 4, 214);
    g.fillStyle = INK;
    g.font = `700 30px ${BODY}`;
    g.fillText(dateLabel(input.date), rx + 4, 290);
    g.fillStyle = '#d5dbe1';
    g.fillRect(rx, 326, 376, 2);

    const list = input.members.slice(0, 8);
    const rowH = list.length > 6 ? 68 : 82;
    const icon = rowH - 14;
    let y = 360;
    for (const m of list) {
      g.fillStyle = '#ffffff';
      roundRect(g, rx, y, icon, icon, icon / 2);
      g.fill();
      const face = await loadImage(m.src);
      if (face) {
        const k = Math.min((icon - 8) / face.width, (icon - 8) / face.height);
        const fw = face.width * k;
        const fh = face.height * k;
        g.drawImage(face, rx + (icon - fw) / 2, y + (icon - fh) / 2, fw, fh);
      }
      g.fillStyle = INK;
      g.font = `700 30px ${BODY}`;
      const name = m.name.length > 10 ? `${m.name.slice(0, 10)}…` : m.name;
      g.fillText(name, rx + icon + 20, y + icon / 2 + 11);
      y += rowH;
    }
    return await new Promise<Blob | null>((resolve) => c.toBlob((b) => resolve(b), 'image/png'));
  } catch {
    return null;
  }
}

/** Blob をファイルとして保存する（その人のパソコンに。どこにも送らない） */
export function saveBlob(blob: Blob, name: string): boolean {
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return true;
  } catch {
    return false;
  }
}
