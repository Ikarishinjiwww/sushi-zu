/**
 * 上のバー。ステップの並び（だれでも押せる。メンバーは自分の画面だけ、そのステップのパネルが開く）、残り時間、
 * メンバーとつながり、「元に戻す」、「？」（使い方）。ホストには「次のステップへ」とホストメニュー。
 * ホストがステップの並びを押したときは、全員を動かすか・自分だけ開くかを 1 回たずねる（まちがえて全員を動かさない）。
 * 「次のステップへ」は、必須の行が全部できたら主ボタンの色になる（押せばすぐ進む。並びを押せば戻れる）。
 */
import { useComputed } from '@preact/signals';
import { useState } from 'preact/hooks';
import { MISSIONS, type MissionId } from '../../contracts/room.ts';
import { Button, Dialog, HelpSheet, MemberList, RoomBar } from '../../ui/index.ts';
import { STEPS, useGuide } from '../guide/index.ts';
import { goNextStep } from '../guide/GuideCard.tsx';
import type { AppContextX } from '../context.ts';
import { useConnection, useMemberViews, useRecentError, connectionText, usePendingSlow, WRITE_FAILED } from './hooks.ts';
import { undoText } from './events.ts';
import { undoMine } from './undoMark.ts';
import { historyLabel } from './legacy.ts';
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
  const [helpOpen, setHelpOpen] = useState(false);
  const g = useGuide(ctx);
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
  // 完成したあと（仕上げでロック）は、もう計るものが無いので、タイマーを出さない（ロックを解除すれば、また出る）
  const finished = mission === 'shiage' && !!meta?.locked;
  const endsAt = !finished && meta && meta.missionEndsAt > 0 ? meta.missionEndsAt - skew : 0;

  const next = () => void goNextStep(ctx);
  const [askUndo, setAskUndo] = useState(false);
  const undoNow = () => {
    const ok = undoMine(store);
    ctx.toast(ok ? { text: '1つ前の状態に戻しました', tone: 'info', ttl: 3000 } : { text: '元に戻せる操作がありません', tone: 'info', ttl: 3000 });
  };
  const undoTop = history[0];
  const undoWho = undoTop ? store.members.value.find((m) => m.uid === undoTop.by)?.name : undefined;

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
        // 集合のあいだは、パネルの「始める」で進める（同じ操作を 2 か所に置かない）。ステップ 2 からはバーの「次のステップへ」
        onNext={mission === 'lobby' ? undefined : next}
        nextReady={isHost && g.done}
        onHelp={() => setHelpOpen(true)}
        onUndoBlocked={() => ctx.toast({ text: offline ? '接続が切れているため、元に戻せません' : '元に戻せる操作がありません', tone: 'info', ttl: 3000 })}
        endsAt={endsAt}
        members={members}
        onMembers={() => setMembersOpen(true)}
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
      <Dialog
        open={membersOpen}
        onClose={() => setMembersOpen(false)}
        title={`ルームのメンバー（${members.length}人）`}
        actions={
          <Button variant="primary" onClick={() => setMembersOpen(false)}>
            閉じる
          </Button>
        }
      >
        <MemberList members={members} />
        <p class={s.connLine} data-testid="conn-line">
          {connectionText(ctx)}
        </p>
      </Dialog>
      <HelpSheet
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        steps={STEPS.map((st, i) => ({ no: i + 1, name: st.name, line: st.line }))}
        current={Math.max(0, MISSIONS.findIndex((m) => m.id === mission)) + 1}
        isHost={isHost}
      />
      <Dialog
        open={askUndo}
        onClose={() => setAskUndo(false)}
        title="元に戻しますか？"
        text={undoTop ? `${undoWho ? `${undoWho}さん` : 'ほかのメンバー'}の変更（${historyLabel(undoTop.label)}）を元に戻します。全員のポスターが変わります` : ''}
        actions={
          <>
            <Button variant="quiet" onClick={() => setAskUndo(false)}>
              やめる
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
      <Dialog
        open={askMove !== null}
        onClose={() => setAskMove(null)}
        title={`ステップ「${askName}」`}
        text="全員の画面をこのステップに切り替えるか、自分の画面だけで開くかを選んでください"
        actions={
          <>
            <Button
              variant="quiet"
              onClick={() => {
                if (askMove) ctx.panel.value = askMove;
                setAskMove(null);
              }}
            >
              自分だけ開く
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
              全員をこのステップへ
            </Button>
          </>
        }
      />
    </>
  );
}
