/**
 * 時刻順に並ぶキー（Firebase の push id と同じ形: 20 文字）。
 * 先頭 8 文字が時刻、残り 12 文字がでたらめ。同じ ms の中では 1 ずつ増やすので、作った順に並ぶ。
 * 時計が後ろにもどっても（サーバー時刻の補正）、前のキーより小さくならない。
 */
const CHARS = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';

let lastTime = 0;
const lastRand: number[] = [];

export function pushId(now: number = Date.now()): string {
  let t = Math.max(Math.floor(Number.isFinite(now) ? now : Date.now()), lastTime);
  const same = t === lastTime;
  lastTime = t;
  const head: string[] = new Array(8);
  for (let i = 7; i >= 0; i -= 1) {
    head[i] = CHARS.charAt(t % 64);
    t = Math.floor(t / 64);
  }
  if (!same || lastRand.length !== 12) {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < 12; i += 1) lastRand[i] = bytes[i] % 64;
    // 増やしても桁あふれしにくいように、先頭は小さめにする
    lastRand[0] = lastRand[0] % 32;
  } else {
    let i = 11;
    while (i >= 0 && lastRand[i] === 63) {
      lastRand[i] = 0;
      i -= 1;
    }
    if (i >= 0) lastRand[i] += 1;
    else {
      // 12 桁すべてあふれた（同じ ms に 2^72 回）: 時刻を 1 進める
      lastTime += 1;
      return pushId(lastTime);
    }
  }
  return head.join('') + lastRand.map((r) => CHARS.charAt(r)).join('');
}

export function isPushId(s: unknown): s is string {
  return typeof s === 'string' && /^[-0-9A-Za-z_]{20}$/.test(s);
}
