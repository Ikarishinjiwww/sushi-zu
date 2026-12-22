/**
 * 「前回のあとの変更」（作り直し 2・DESIGN 9 章）。授業のあと、家から入ったときなど。
 * このブラウザが覚えている「前に見た時刻」のあとに、ほかの人の履歴が増えていたら、舞台の上に 1 枚だけ出す。
 * 前に見た時刻は、開いているあいだ 30 秒ごとと、閉じるときに覚える。
 */
import { useEffect, useState } from 'preact/hooks';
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

/** 前に見た時刻のあとの、ほかの人の変更（新しい順） */
export function changesSince(history: readonly HistoryEntry[], since: number, me: string): HistoryEntry[] {
  return (history ?? []).filter((h) => h && h.by !== me && h.at > since).sort((a, b) => b.at - a.at);
}

export function SinceLast({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  const joined = !!store.me.value;
  // 入った時点で読んだ「前に見た時刻」（このあと覚えなおすので、最初に 1 回だけ読む）
  const [since] = useState(() => readSeen(store.roomId, store.uid));
  const [open, setOpen] = useState(true);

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

  if (!joined || !open || since === null) return null;
  const list = changesSince(store.history.value, since, store.uid);
  if (list.length === 0) return null;
  const names = new Map(store.members.value.map((m) => [m.uid, m.name]));
  return (
    <div class={s.sinceLast} role="status" data-testid="since-last">
      <p class={s.sinceHead}>
        <Icon name="undo" size={15} />
        前回（{when(since)}）のあとに、{list.length}件の変更がありました
      </p>
      <ul class={s.sinceList}>
        {list.slice(0, 3).map((h) => (
          <li key={h.id}>
            <b>{names.get(h.by) ?? 'ほかのメンバー'}</b>：{historyLabel(h.label)}
          </li>
        ))}
      </ul>
      <button type="button" class={s.sinceClose} onClick={() => setOpen(false)} data-testid="since-close">
        閉じる
      </button>
    </div>
  );
}
