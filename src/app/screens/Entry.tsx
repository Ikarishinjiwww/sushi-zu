/**
 * 部屋に入るまでの画面: 待っているあいだ / 部屋が見つからない / 呼び名とすしを選ぶ。
 */
import { useComputed } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Profile, RoomStore } from '../../contracts/store.ts';
import type { SushiAvatar } from '../../contracts/room.ts';
import { Button, EmptyState, JoinScreen, Spinner, Sushi, countChars } from '../../ui/index.ts';
import { NAME_MAX, cleanName, detectDevice, goLanding, prefillProfile } from '../boot.ts';
import s from '../app.module.css';

/** 読みこみ中。白い画面にしない。長くかかったら、そう言う */
export function Waiting({ text = '部屋をひらいている', slowText }: { text?: string; slowText?: string }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 6000);
    return () => clearTimeout(t);
  }, []);
  return (
    <div class={s.centerScreen} data-testid="waiting" aria-busy="true">
      <div class={s.waitCard}>
        <span class={s.waitSushi} aria-hidden="true">
          <Sushi kind="tamago" size={64} />
        </span>
        <p class={s.waitText}>
          <Spinner size={18} />
          <span>{text}</span>
        </p>
        {slow && <p class={s.waitSlow}>{slowText ?? '時間がかかっている。つながるまで、このまま待っていてね'}</p>}
      </div>
    </div>
  );
}

export function Missing() {
  return (
    <div class={s.centerScreen} data-testid="missing">
      <div class={s.missingCard}>
        <EmptyState
          title="その部屋は見つからない"
          text="リンクが少し欠けているのかもしれない。もらったリンクを、もう一度開いてみて"
          action={
            <Button variant="primary" icon="arrowBack" onClick={goLanding} data-testid="to-landing">
              入口へ
            </Button>
          }
        />
      </div>
    </div>
  );
}

export function Join({ store, onJoined }: { store: RoomStore; onJoined: (p: Profile) => void }) {
  const pre = useRef(prefillProfile(store.roomId, store.uid));
  const [name, setName] = useState(pre.current.name);
  const [avatar, setAvatar] = useState<SushiAvatar | null>(pre.current.avatar);
  const [busy, setBusy] = useState(false);
  const going = useRef(false);

  const taken = useComputed(() => {
    const out: Partial<Record<SushiAvatar, string>> = {};
    for (const m of store.members.value) if (m.uid !== store.uid) out[m.avatar] = m.name;
    return out;
  }).value;

  // 選んでいたすしを、ほかの人が先に取ったら外す
  useEffect(() => {
    if (avatar && taken[avatar]) setAvatar(null);
  }, [avatar, taken[avatar ?? 'maguro']]);

  const join = async () => {
    const n = cleanName(name);
    if (going.current || !avatar || !n || countChars(name.trim()) > NAME_MAX || taken[avatar]) return;
    going.current = true;
    setBusy(true);
    const p: Profile = { name: n, avatar, device: detectDevice() };
    try {
      // 書きこみが遅くても、手元ではもう入っている（待ちすぎない）
      await Promise.race([store.join(p), new Promise((r) => setTimeout(r, 4000))]);
    } catch {
      /* status で分かる */
    }
    onJoined(p);
  };

  const count = store.members.value.length;
  return (
    <div class={s.fill}>
      <JoinScreen
        name={name}
        onName={setName}
        avatar={avatar}
        onAvatar={setAvatar}
        taken={taken}
        onJoin={() => void join()}
        busy={busy}
        roomNote={count > 0 ? `いま ${count} 人が部屋にいる。本名でなくてよい` : undefined}
      />
    </div>
  );
}
