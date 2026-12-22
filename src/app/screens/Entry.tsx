/**
 * 部屋に入るまでの画面: 待っているあいだ / 部屋が見つからない / 呼び名とすしを選ぶ。
 */
import { useComputed } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Profile, RoomStore } from '../../contracts/store.ts';
import { HOST_AVATAR, type SushiAvatar } from '../../contracts/room.ts';
import { Button, EmptyState, JoinScreen, Spinner, Sushi, countChars } from '../../ui/index.ts';
import { NAME_MAX, cleanName, detectDevice, goLanding, prefillProfile } from '../boot.ts';
import s from '../app.module.css';

/** 読みこみ中。白い画面にしない。長くかかったら、そう言う */
export function Waiting({ text = 'ルームを開いています', slowText }: { text?: string; slowText?: string }) {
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
        {slow && <p class={s.waitSlow}>{slowText ?? '接続に時間がかかっています。このままお待ちください'}</p>}
      </div>
    </div>
  );
}

/** 練習用のルーム（ひとりで試す）だと、いつも出しておく 1 行 */
export const PRACTICE_NOTE = 'ひとりで試すモードです。ほかのパソコンからは参加できません（このブラウザの別のタブでは開けます）';

/**
 * ルームが見つからない。練習用のルーム（つなぐ先の入っていないリンク）は、作ったブラウザの中にしか無いので、
 * 別のブラウザで開いたときは「切れている」ではなく、そう言う
 */
export function Missing({ practice = false }: { practice?: boolean }) {
  return (
    <div class={s.centerScreen} data-testid="missing" data-practice={practice ? 'true' : undefined}>
      <div class={s.missingCard}>
        <EmptyState
          title={practice ? '練習用のルームのリンクです' : 'ルームが見つかりません'}
          text={
            practice
              ? '作成したパソコンの、同じブラウザでしか開けません'
              : 'リンクが途中で切れている可能性があります。受け取ったリンクをもう一度開いてください'
          }
          action={
            <Button variant="primary" icon="arrowBack" onClick={goLanding} data-testid="to-landing">
              トップへ
            </Button>
          }
        />
      </div>
    </div>
  );
}

export function Join({ store, onJoined, practice = false }: { store: RoomStore; onJoined: (p: Profile) => void; practice?: boolean }) {
  const pre = useRef(prefillProfile(store.roomId, store.uid));
  const [name, setName] = useState(pre.current.name);
  // ホストには、はじめからシャリを選んでおく（ほかに変えてもよい）。メンバーの画面には出さない
  const isHost = store.isHost.value;
  const shariTaken = store.members.value.some((m) => m.uid !== store.uid && m.avatar === HOST_AVATAR);
  const [avatar, setAvatar] = useState<SushiAvatar | null>(() => (store.isHost.peek() ? HOST_AVATAR : pre.current.avatar === HOST_AVATAR ? null : pre.current.avatar));
  const picked = useRef(false);
  useEffect(() => {
    // ホストかどうかは、ルームの情報が届いてから・引き継いでから分かることがある
    if (isHost) {
      // 引き継いだ直後は、元のホストがまだシャリを使っている。空いてから選ぶ
      if (!picked.current && !shariTaken) setAvatar(HOST_AVATAR);
    } else setAvatar((a) => (a === HOST_AVATAR ? null : a));
  }, [isHost, shariTaken]);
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
        onAvatar={(k) => {
          picked.current = true;
          setAvatar(k);
        }}
        host={isHost}
        taken={taken}
        onJoin={() => void join()}
        busy={busy}
        roomNote={count > 0 ? `${count}人が参加中です` : undefined}
        practiceNote={practice ? PRACTICE_NOTE : undefined}
      />
    </div>
  );
}
