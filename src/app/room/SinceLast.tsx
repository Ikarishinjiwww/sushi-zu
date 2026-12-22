/**
 * 「前回のあとの変更」（作り直し 2・DESIGN 9 章）。授業のあと、家から入ったときなど。
 * このブラウザが覚えている「前に見た時刻」のあとに、ほかの人の履歴が増えていたら、入ったときに 1 回だけ、舞台の上のふちに 1 行で出す。
 * 前に見た時刻は、開いているあいだ 30 秒ごとと、閉じるときに覚える。
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { HistoryEntry } from '../../contracts/room.ts';
import { Icon } from '../../ui/index.ts';
import type { AppContextX } from '../context.ts';
import { historyLabel } from './legacy.ts';
import s from '../app.module.css';

const key = (roomId: string, uid: string) => `sushi:last-seen:${roomId}:${uid}`;

function readSeen(roomId: string, uid: string): number | null {
  try {
    const v = Number(localStorage.getItem(key(roomId, uid)));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

function when(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 前に見てから、これより短ければ出さない（読みこみ直しただけのとき） */
export const SINCE_MIN_GAP_MS = 10 * 60_000;

/** 前に見た時刻から、今回入った時刻までの、ほかの人の変更（新しい順）。入ったあとの変更は、ふつうのお知らせが言う */
export function changesSince(history: readonly HistoryEntry[], since: number, until: number, me: string): HistoryEntry[] {
  return (history ?? []).filter((h) => h && h.by !== me && h.at > since && h.at <= until).sort((a, b) => b.at - a.at);
}

export function SinceLast({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  const joined = !!store.me.value;
  // 入った時点で読んだ「前に見た時刻」（このあと覚えなおすので、最初に 1 回だけ読む）
  const [since] = useState(() => readSeen(store.roomId, store.uid));
  // 今回入った時刻（はじめて入れた瞬間に 1 回だけ決める）
  const entered = useRef<number | null>(null);
  if (joined && entered.current === null) entered.current = store.now();
  const [open, setOpen] = useState(true);
  const [more, setMore] = useState(false);

  // 見た時刻を覚える
  useEffect(() => {
    if (!joined) return;
    const save = () => {
      try {
        localStorage.setItem(key(store.roomId, store.uid), String(store.now()));
      } catch {
        /* 覚えられなくてよい */
      }
    };
    const t = setTimeout(save, 5000);
    const iv = setInterval(save, 30_000);
    window.addEventListener('pagehide', save);
    return () => {
      clearTimeout(t);
      clearInterval(iv);
      window.removeEventListener('pagehide', save);
    };
  }, [joined]);

  if (!joined || !open || since === null || entered.current === null || entered.current - since < SINCE_MIN_GAP_MS) return null;
  const list = changesSince(store.history.value, since, entered.current, store.uid);
  if (list.length === 0) return null;
  const names = new Map(store.members.value.map((m) => [m.uid, m.name]));
  return (
    // 舞台の上のふちの 1 行（そのぶんポスターが下がるので、タイトルや図をふさがない）
    <div class={s.sinceLast} role="status" data-testid="since-last">
      <p class={s.sinceHead}>
        <span>
          前回（{when(since)}）以降に、{list.length}件の変更がありました
        </span>
        <button type="button" class={s.sinceBtn} aria-expanded={more ? 'true' : 'false'} onClick={() => setMore(!more)} data-testid="since-more">
          {more ? '折りたたむ' : '内容を見る'}
        </button>
        <button type="button" class={s.sinceBtn} aria-label="閉じる" onClick={() => setOpen(false)} data-testid="since-close">
          <Icon name="close" size={14} stroke={2.6} />
        </button>
      </p>
      {more && (
        <ul class={s.sinceList}>
          {list.slice(0, 5).map((h) => (
            <li key={h.id}>
              <b>{names.get(h.by) ?? 'ほかのメンバー'}</b>：{historyLabel(h.label)}
            </li>
          ))}
          {list.length > 5 && <li>ほか{list.length - 5}件</li>}
        </ul>
      )}
    </div>
  );
}
