/**
 * 「前回のあとの変更」（DESIGN 9 章）。入ったとき、このブラウザが前にこのルームを見た時刻よりあとに、
 * ほかの人の変更（store.history）が増えていたら、舞台の上に 1 枚だけ出す:
 *   「前回（12/23 11:40）のあとに、3件の変更がありました」+ 新しい順に 3 件（アイコン・だれが・何を）+〔閉じる〕
 * はじめて入った人には出さない。自分の変更は数えない。見ているあいだも「見た時刻」を進める（次に入ったときの基準）。
 *
 * 置き方（役 P）: 舞台を包む、位置の基準になる箱（position: relative）の中に <AwayCard ctx={ctx} /> を置くだけ。
 * カードは自分で上のまんなかに浮く。
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { HistoryEntry } from '../../contracts/room.ts';
import { Avatar, Button, Icon } from '../../ui/index.ts';
import type { AppContextX } from '../context.ts';
import { changesSince, readSeen, seenLabel, writeSeen } from './seen.ts';
import s from './away.module.css';

/** 入ってから、履歴が届くのを待つ時間（届く前に「変更なし」と決めない） */
const SETTLE_MS = 1500;
/** 見た時刻を進める間かく */
const TICK_MS = 30_000;

export function AwayCard({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  // 入った時点の「前に見た時刻」（このあと進めても、カードの基準は変えない）
  const seen = useRef<number | null>(readSeen(store.roomId, store.uid));
  const [list, setList] = useState<HistoryEntry[] | null>(null);
  const [open, setOpen] = useState(true);

  useEffect(() => {
    const now = () => {
      try {
        return store.now();
      } catch {
        return Date.now();
      }
    };
    // 履歴が届くのを少し待ってから、1 回だけ数える
    const t = setTimeout(() => {
      setList(changesSince(store.history.peek(), seen.current, store.uid));
      writeSeen(store.roomId, store.uid, now());
    }, SETTLE_MS);
    const iv = setInterval(() => writeSeen(store.roomId, store.uid, now()), TICK_MS);
    const bye = () => writeSeen(store.roomId, store.uid, now());
    window.addEventListener('pagehide', bye);
    return () => {
      clearTimeout(t);
      clearInterval(iv);
      window.removeEventListener('pagehide', bye);
      bye();
    };
  }, [store]);

  if (!open || !list || list.length === 0 || seen.current === null) return null;
  const members = [...store.members.value, ...(store.companions?.value ?? [])];
  const who = (uid: string) => {
    const m = members.find((x) => x.uid === uid);
    // つないだスマホの変更は、持ち主の名前で
    const owner = m?.owner ? members.find((x) => x.uid === m.owner) : null;
    return owner ?? m ?? null;
  };
  return (
    <section class={s.card} role="status" aria-live="polite" data-testid="away-card">
      <div class={s.head}>
        <Icon name="clock" size={18} />
        <p class={s.title}>
          前回（{seenLabel(seen.current)}）のあとに、{list.length}件の変更がありました
        </p>
        <Button size="sm" variant="quiet" onClick={() => setOpen(false)} data-testid="away-close">
          閉じる
        </Button>
      </div>
      <ul class={s.list}>
        {list.slice(0, 3).map((h) => {
          const m = who(h.by);
          return (
            <li class={s.row} key={h.id}>
              <span class={s.face}>{m ? <Avatar kind={m.avatar} name={m.name} size={24} /> : <span class={s.dot} />}</span>
              <span class={s.text}>
                <b>{m ? m.name : 'メンバー'}</b>：{h.label}
              </span>
              <span class={s.time}>{seenLabel(h.at)}</span>
            </li>
          );
        })}
      </ul>
      {list.length > 3 && <p class={s.more}>ほかに{list.length - 3}件。上のバーの「元に戻す」で、1つずつ戻せます</p>}
    </section>
  );
}
