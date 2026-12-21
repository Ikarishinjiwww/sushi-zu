/**
 * 上のバー。ミッションのお皿（だれでも押せる。押すと自分の画面だけ、その道具が開く）、のこり時間、
 * 部屋にいる人とつながり、もどす。進行役には「つぎへ」と進行役の道具。
 * 進行役がお皿を押したときは、みんなを進めるか・自分だけ見るかを 1 回たずねる（まちがえて全員を動かさない）。
 */
import { useComputed } from '@preact/signals';
import { useState } from 'preact/hooks';
import { MISSIONS, type MissionId } from '../../contracts/room.ts';
import { Button, Dialog, MemberList, RoomBar } from '../../ui/index.ts';
import type { AppContextX } from '../context.ts';
import { useConnection, useMemberViews, useRecentError, connectionText, usePendingSlow, WRITE_FAILED } from './hooks.ts';
import { undoText } from './events.ts';
import s from '../app.module.css';

export function Bar({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  const meta = store.meta.value;
  const isHost = store.isHost.value;
  const members = useMemberViews(store);
  const conn = useConnection(ctx);
  const writeFailed = useRecentError(ctx);
  const sendingSlow = usePendingSlow(ctx);
  const [membersOpen, setMembersOpen] = useState(false);
  const [askMove, setAskMove] = useState<MissionId | null>(null);
  const history = store.history.value;
  // 押せるかは store が決める（つながっていて、変えてよくて、履歴がある）。つながっていないあいだは、古い見え方で上書きしないよう押せない
  const canUndo = store.canUndo.value;
  const offline = (conn === 'offline' || store.status.value !== 'online') && history.length > 0 && store.canEdit.value;
  const mission = meta?.mission ?? 'lobby';
  // 端末の時計とサーバーの時計のずれを直して渡す（Timer は Date.now() で数える）
  const skew = useComputed(() => {
    void store.meta.value;
    try {
      return store.now() - Date.now();
    } catch {
      return 0;
    }
  }).value;
  const endsAt = meta && meta.missionEndsAt > 0 ? meta.missionEndsAt - skew : 0;

  const next = () => {
    const i = MISSIONS.findIndex((m) => m.id === mission);
    const n = MISSIONS[i + 1];
    if (n) void store.setMission(n.id);
  };

  const onStep = (id: MissionId) => {
    if (isHost && id !== mission) setAskMove(id);
    else ctx.panel.value = id;
  };

  const askName = MISSIONS.find((m) => m.id === askMove)?.name ?? '';

  return (
    <>
      <RoomBar
        mission={mission}
        viewing={ctx.panel.value}
        isHost={isHost}
        onStep={onStep}
        onNext={next}
        endsAt={endsAt}
        members={members}
        onMembers={() => setMembersOpen(true)}
        connection={conn}
        canUndo={canUndo}
        undoHint={undoText(history[0], store.members.value, store.uid)}
        undoBlocked={offline ? 'つながっていないあいだは、もどせない' : undefined}
        onUndo={() => {
          ctx.toast(store.undo() ? { text: 'ひとつ前にもどした', tone: 'info', ttl: 3000 } : { text: 'いまは、もどせない', tone: 'info', ttl: 3000 });
        }}
        onHost={() => (ctx.hostDrawer.value = true)}
        status={
          writeFailed && (conn !== 'offline' || writeFailed !== WRITE_FAILED) ? (
            <span data-testid="write-note">{writeFailed}</span>
          ) : sendingSlow && conn !== 'offline' ? (
            <span data-testid="sending-note">送っているところ…</span>
          ) : undefined
        }
      />
      <Dialog
        open={membersOpen}
        onClose={() => setMembersOpen(false)}
        title={`部屋にいる人（${members.length} 人）`}
        actions={
          <Button variant="primary" onClick={() => setMembersOpen(false)}>
            とじる
          </Button>
        }
      >
        <MemberList members={members} />
        <p class={s.connLine} data-testid="conn-line">
          {connectionText(ctx)}
        </p>
      </Dialog>
      <Dialog
        open={askMove !== null}
        onClose={() => setAskMove(null)}
        title={`「${askName}」へ`}
        text="みんなの画面も、このミッションに進める？ 自分だけ見ることもできる"
        actions={
          <>
            <Button
              variant="quiet"
              onClick={() => {
                if (askMove) ctx.panel.value = askMove;
                setAskMove(null);
              }}
            >
              自分だけ見る
            </Button>
            <Button
              variant="primary"
              icon="people"
              onClick={() => {
                if (askMove) void store.setMission(askMove);
                setAskMove(null);
              }}
              data-testid="move-everyone"
            >
              みんなを進める
            </Button>
          </>
        }
      />
    </>
  );
}
