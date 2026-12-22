import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { encode } from 'uqr';
import { Sushi } from '../art/sushi.tsx';
import { cx } from '../util.ts';
import { IconButton } from './Button.tsx';
import s from './qr.module.css';

/** QR の黒いところを 1 本の path にする（純粋） */
export function qrPath(text: string): { d: string; size: number } {
  const { data, size } = encode(text, { ecc: 'Q', border: 0 });
  let d = '';
  for (let y = 0; y < size; y += 1) {
    const row = data[y]!;
    let x = 0;
    while (x < size) {
      if (!row[x]) {
        x += 1;
        continue;
      }
      let run = 1;
      while (x + run < size && row[x + run]) run += 1;
      d += `M${x} ${y}h${run}v1h-${run}z`;
      x += run;
    }
  }
  return { d, size };
}

/** 文字をクリップボードへ（安全でない場所では、隠した欄からのコピーにたよる） */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* 下へ */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export interface QRCardProps {
  /** 招待リンク */
  url: string;
  /** QR の一辺（px） */
  size?: number;
  caption?: string;
  /** リンクの行を出すか */
  showLink?: boolean;
  class?: string;
}

/** ルームに参加するための QR。まんなかに小さなすし。リンクはコピーできる */
export function QRCard({ url, size = 180, caption = 'スマホのカメラで読み取ると参加できます', showLink = true, class: cls }: QRCardProps) {
  const qr = useMemo(() => {
    try {
      return qrPath(url);
    } catch {
      return null;
    }
  }, [url]);
  const [copied, setCopied] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (t.current && clearTimeout(t.current)), []);
  return (
    <div class={cx(s.qr, cls)}>
      <div class={s.code} style={{ width: `${size + 20}px` }}>
        {qr ? (
          <svg width={size} height={size} viewBox={`0 0 ${qr.size} ${qr.size}`} shape-rendering="crispEdges" role="img" aria-label="ルームに参加するためのQRコード">
            <path d={qr.d} fill="#2a2f45" />
          </svg>
        ) : (
          <div style={{ width: `${size}px`, height: `${size}px` }} />
        )}
        <span class={s.center} style={{ width: `${Math.round(size * 0.2)}px`, height: `${Math.round(size * 0.2)}px` }} aria-hidden="true">
          <Sushi kind="maguro" size={Math.round(size * 0.19)} />
        </span>
      </div>
      <p class={s.caption}>{caption}</p>
      {showLink && (
        <div class={s.linkRow}>
          <span class={cx(s.link, copied && s.copied)} title={url} data-truncate-ok="">
            {copied ? 'リンクをコピーしました' : url}
          </span>
          <IconButton
            icon={copied ? 'check' : 'copy'}
            label="リンクをコピー"
            onClick={async () => {
              const ok = await copyText(url);
              if (!ok) return;
              setCopied(true);
              if (t.current) clearTimeout(t.current);
              t.current = setTimeout(() => setCopied(false), 2200);
            }}
          />
        </div>
      )}
    </div>
  );
}
