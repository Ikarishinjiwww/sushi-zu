/**
 * 上のバー（作り直し 2）。5 つのタブ（だれでも・いつでも・どれからでも。押すと自分の画面だけ切りかわる）、
 * タブの下にそこを開いているほかの人、（ホストが始めたときだけ）残り時間、メンバーの束（メンバーの窓）、
 * 〔元に戻す〕、〔できること〕、〔？〕、ホストには〔ホストメニュー〕。
 */
import { useComputed } from '@preact/signals';
import { useEffect, useState } from 'preact/hooks';
import type { MissionId } from '../../contracts/room.ts';
import { Button, Dialog, HelpSheet, Icon, RoomBar, TAB_IDS, type TabPerson } from '../../ui/index.ts';
import type { AppContextX } from '../context.ts';
import { MembersSheet } from '../members/index.ts';
import { useConnection, useMemberViews, useRecentError, usePendingSlow, WRITE_FAILED } from './hooks.ts';
import { undoText } from './events.ts';
import { undoMine } from './undoMark.ts';
import { historyLabel } from './legacy.ts';
import { welcomeDone } from './welcome.ts';
import s from '../app.module.css';

/** 〔できること〕を一度でも押したか（このブラウザ）。押したら、もう光らせない */
const ABILITIES_KEY = 'sushi:abilities-used';
function abilitiesUsed(): boolean {
  try {
    return localStorage.getItem(ABILITIES_KEY) === '1';
  } catch {
    return false;
  }
}

/** ホストがルームを作った直後の 1 回だけ、メンバーの窓を自動で開く */
function firstRunKey(roomId: string): string {
  return `sushi:members-first:${roomId}`;
}

export function Bar({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  const meta = store.meta.value;
  const isHost = store.isHost.value;
  const members = useMemberViews(store);
  const conn = useConnection(ctx);
  const writeFailed = useRecentError(ctx);
  const sendingSlow = usePendingSlow(ctx);
  const [membersOpen, setMembersOpen] = useState(false);
  const [firstRun, setFirstRun] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const history = store.history.value;
  const canUndo = store.canUndo.value;
  const offline = (conn === 'offline' || store.status.value !== 'online') && history.length > 0 && store.canEdit.value;
  const viewing = ctx.panel.value === 'lobby' ? 'daimoku' : ctx.panel.value;

  // 時計のずれを直す（Timer は Date.now() で数える）。タイマーは、ホストが自分で始めたときだけ（missionEndsAt > 0）
  const skew = useComputed(() => {
    void store.meta.value;
    try {
      return store.now() - Date.now();
    } catch {
      return 0;
    }
  }).value;
  const finished = !!meta?.locked;
  const endsAt = !finished && meta && meta.missionEndsAt > 0 ? meta.missionEndsAt - skew : 0;

  // タブの下の人: そのタブを開いているほかの人（自分は出さない。自分のタブは太字で分かる）
  const presence = (store.presence?.value ?? {}) as Record<string, { tab?: MissionId }>;
  const people: Partial<Record<MissionId, TabPerson[]>> = {};
  for (const m of store.members.value) {
    if (m.uid === store.uid) continue;
    let tab = presence[m.uid]?.tab;
    if (tab === 'lobby') tab = 'daimoku';
    if (!tab || !TAB_IDS.includes(tab)) continue;
    (people[tab] ??= []).push({ uid: m.uid, name: m.name, avatar: m.avatar });
  }
  const decided: MissionId[] = meta?.decided?.title ? ['daimoku'] : [];

  // 〔できること〕: 入って最初の 3 分は、まだ押していなければ軽く光らせる
  const [glow, setGlow] = useState(() => !abilitiesUsed());
  useEffect(() => {
    if (!glow) return;
    const t = setTimeout(() => setGlow(false), 180_000);
    return () => clearTimeout(t);
  }, []);
  const onAbilities = () => {
    ctx.abilities.value = !ctx.abilities.peek();
    if (glow) {
      setGlow(false);
      try {
        localStorage.setItem(ABILITIES_KEY, '1');
      } catch {
        /* 覚えられなくてよい */
      }
    }
  };

  // 札が出ているあいだ、どこかを押したら消す（〔できること〕そのものを押したときは、ボタンが切りかえる）
  const abilitiesOn = ctx.abilities.value;
  useEffect(() => {
    if (!abilitiesOn) return;
    const off = (e: Event) => {
      const t = e.target as Element | null;
      if (t && typeof t.closest === 'function' && t.closest('[data-testid=abilities], [data-testid=help-more]')) return;
      ctx.abilities.value = false;
    };
    const id = setTimeout(() => window.addEventListener('pointerdown', off, true), 0);
    return () => {
      clearTimeout(id);
      window.removeEventListener('pointerdown', off, true);
    };
  }, [abilitiesOn]);

  // ホストがルームを作った直後の 1 回だけ、メンバーの窓を開く（招待リンクを送ってもらう）
  useEffect(() => {
    if (!isHost || !meta) return;
    const fresh = Date.now() - meta.createdAt < 5 * 60_000;
    if (!fresh) return;
    try {
      if (localStorage.getItem(firstRunKey(store.roomId))) return;
      localStorage.setItem(firstRunKey(store.roomId), '1');
    } catch {
      return;
    }
    setFirstRun(true);
    setFirstPending(true);
  }, [isHost, !!meta]);
  // はじめのカードを閉じてから開く（窓を 2 枚つづけて重ねない）
  const [firstPending, setFirstPending] = useState(false);
  const wDone = welcomeDone.value;
  useEffect(() => {
    if (!firstPending || !wDone) return;
    const t = setTimeout(() => {
      setFirstPending(false);
      setMembersOpen(true);
    }, 350);
    return () => clearTimeout(t);
  }, [firstPending, wDone]);

  const [askUndo, setAskUndo] = useState(false);
  const undoNow = () => {
    const ok = undoMine(store);
    ctx.toast(ok ? { text: '1つ前の状態に戻しました', tone: 'info', ttl: 3000 } : { text: '元に戻せる操作がありません', tone: 'info', ttl: 3000 });
  };
  const undoTop = history[0];
  const undoWho = undoTop ? store.members.value.find((m) => m.uid === undoTop.by)?.name : undefined;

  return (
    <>
      <RoomBar
        mission={viewing}
        viewing={viewing}
        isHost={isHost}
        tabs={{ viewing, onTab: (id) => { ctx.board.value = null; ctx.panel.value = id; }, people, decided }}
        onAbilities={onAbilities}
        abilitiesOn={ctx.abilities.value}
        abilitiesGlow={glow}
        onUndoBlocked={() => ctx.toast({ text: offline ? '接続が切れているため、元に戻せません' : '元に戻せる操作がありません', tone: 'info', ttl: 3000 })}
        endsAt={endsAt}
        members={members}
        onMembers={() => {
          setFirstRun(false);
          setMembersOpen(true);
        }}
        connection={conn}
        canUndo={canUndo}
        undoHint={undoText(history[0], store.members.value, store.uid)}
        undoBlocked={offline ? '接続が切れているため、元に戻せません' : undefined}
        onUndo={() => {
          // いちばん新しい変更がほかの人のものなら、1 回たずねる（ホストの決定などを、だまって戻さない）
          const top = store.history.peek()[0];
          if (top && top.by !== store.uid) setAskUndo(true);
          else undoNow();
        }}
        onHost={() => (ctx.hostDrawer.value = true)}
        status={
          writeFailed && (conn !== 'offline' || writeFailed !== WRITE_FAILED) ? (
            <span data-testid="write-note">{writeFailed}</span>
          ) : sendingSlow && conn !== 'offline' ? (
            <span data-testid="sending-note">送信中…</span>
          ) : undefined
        }
      />
      <MembersSheet ctx={ctx} open={membersOpen} onClose={() => setMembersOpen(false)} firstRun={firstRun} />
      {/* 〔使い方〕を押すと、ポスターの上に札が重なる（舞台は役 E）。すみのボタンから、文章の説明へ */}
      {abilitiesOn && (
        <button
          type="button"
          class={s.helpMore}
          onClick={() => {
            ctx.abilities.value = false;
            setHelpOpen(true);
          }}
          data-testid="help-more"
        >
          詳しい説明
          <Icon name="chevronRight" size={14} stroke={2.6} />
        </button>
      )}
      <HelpSheet
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        isHost={isHost}
      />
      <Dialog
        open={askUndo}
        onClose={() => setAskUndo(false)}
        title="元に戻しますか？"
        text={undoTop ? `${undoWho ? `${undoWho}さん` : 'ほかのメンバー'}の変更（${historyLabel(undoTop.label)}）を元に戻します。全員のポスターに反映されます` : ''}
        actions={
          <>
            <Button variant="quiet" onClick={() => setAskUndo(false)}>
              キャンセル
            </Button>
            <Button
              variant="primary"
              icon="undo"
              onClick={() => {
                setAskUndo(false);
                undoNow();
              }}
              data-testid="undo-confirm"
            >
              元に戻す
            </Button>
          </>
        }
      />
    </>
  );
}
