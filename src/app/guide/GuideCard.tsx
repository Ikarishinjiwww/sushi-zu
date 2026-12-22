/**
 * 「いまやること」を出す、ただ 1 つの口。パネルは
 *   <PanelShell … guide={<GuideCard ctx={ctx} actions={{ autofit: () => … }} />}>
 * と書くだけでよい。中で useGuide(ctx) → ui の TaskCard を描く。
 *
 * - 共通の操作 'next-step'（ホストの「次のステップへ」）は、ここで受ける。
 * - それ以外の action.id は、そのパネルが actions で渡す。渡し忘れた id は、押しても何も起きない
 *   ボタンになってしまうので、開発中だけコンソールに 1 回知らせる（画面は落とさない）。
 * - 押したあと、返ってきた Promise が終わるまで、そのボタンにくるくるを出す（2 度押しも止める）。
 * - 高さは部品の TaskCard が保つ（いま・次の必須・任意の 3 行まで。高さ 600px より低い画面では、いまの 1 行だけ）。
 *   前にここにあった「パネルの 3 分の 1 をこえたら、たたむ」は、部品がつまったので外した。
 * - 自分が見ているパネルが、いまのステップでないとき（ステップの並びから、自分だけ開いたとき）は、
 *   そのパネルの行ではなく「いまは◯◯のステップです」の 1 行と戻るボタンにする
 *   （ほかのステップの「いま」を光らせると、光る相手が画面に無いので、うそになる）。
 */
import { useRef, useState } from 'preact/hooks';
import { MISSIONS } from '../../contracts/room.ts';
import type { MissionId } from '../../contracts/room.ts';
import { Button, Dialog, TaskCard } from '../../ui/index.ts';
import { SHARE_PACK_CONFIRM, sharePackToMembers } from '../shared/PackControls.tsx';
import type { AppContextX } from '../context.ts';
import { doneLine, doneWithNote, stepInfo, useGuide } from './index.ts';
import s from './GuideCard.module.css';

export interface GuideCardProps {
  ctx: AppContextX;
  /** このパネルが持つ操作。行のボタンの action.id → 中身。ここに無い id は、共通の操作が受ける */
  actions?: Record<string, () => void | Promise<void>>;
}

/** 渡し忘れの知らせを、id ごとに 1 回だけにする */
const warned = new Set<string>();

function warnMissing(id: string): void {
  if (warned.has(id)) return;
  warned.add(id);
  try {
    if (import.meta.env?.DEV) console.warn(`[GuideCard] 「いまやること」のボタン '${id}' の中身が渡されていません（actions に足してください）`);
  } catch {
    /* 知らせられないだけ */
  }
}

/** ホストの「次のステップへ」: いまのステップの次へ、全員を進める */
export async function goNextStep(ctx: AppContextX): Promise<void> {
  const cur = ctx.store.meta.peek()?.mission ?? 'lobby';
  const i = MISSIONS.findIndex((m) => m.id === cur);
  const n = MISSIONS[i + 1];
  if (!n || !ctx.store.isHost.peek()) return;
  await ctx.store.setMission(n.id);
}

/**
 * 作り直し 2: 「いまやること」はやめた（各タブのいちばん上は「このタブでできること」= ui の TabAbilities）。
 * まだ GuideCard を置いているパネルでも、何も出さない（パネルの持ち主が TabAbilities に置きかえる）。
 */
export function GuideCard(_props: GuideCardProps) {
  return null;
}

/** 前の「いまやること」（残しておく。使わない） */
export function OldGuideCard({ ctx, actions }: GuideCardProps) {
  const g = useGuide(ctx);
  const { store } = ctx;
  const isHost = store.isHost.value;
  const mission: MissionId = store.meta.value?.mission ?? 'lobby';
  const viewing = ctx.panel.value;
  const me = store.members.value.find((m) => m.uid === store.uid);
  const [busy, setBusy] = useState<string | null>(null);
  const busyRef = useRef<string | null>(null);
  const [askShare, setAskShare] = useState(false);

  const run = (actionId: string): void => {
    if (busyRef.current) return;
    let fn: (() => void | Promise<void>) | undefined = actions?.[actionId];
    if (!fn && actionId === 'next-step') fn = () => goNextStep(ctx);
    // 本番の文章を、メンバーの画面にも表示する（1 回たずねてから。研究の中身を配るかは、ホストが自分で決める）
    if (!fn && actionId === 'share-pack') fn = () => setAskShare(true);
    if (!fn) {
      warnMissing(actionId);
      return;
    }
    try {
      const r = fn();
      if (r && typeof (r as Promise<void>).then === 'function') {
        busyRef.current = actionId;
        setBusy(actionId);
        (r as Promise<void>)
          .catch(() => {
            /* 失敗の知らせは、操作の中身が出す */
          })
          .finally(() => {
            busyRef.current = null;
            setBusy(null);
          });
      }
    } catch {
      /* 操作の中身がこけても、案内は落とさない */
    }
  };

  // 自分だけ、ほかのステップのパネルを開いているとき
  if (viewing !== mission) {
    const cur = stepInfo(mission);
    const here = stepInfo(viewing);
    return (
      <div class={s.elsewhere} data-testid="guide-elsewhere" role="status">
        <span class={s.elsewhereText}>
          <b>{`ステップ${here.no}を見ています`}</b>
          <span>{`いまは、ステップ${cur.no}「${cur.name}」です`}</span>
        </span>
        <Button size="sm" variant="primary" iconEnd="chevronRight" class={s.elsewhereBtn} onClick={() => (ctx.panel.value = mission)} data-testid="guide-back">
          {`「${cur.name}」に戻る`}
        </Button>
      </div>
    );
  }

  return (
    <div class={s.fit}>
    <TaskCard
      tasks={g.tasks}
      done={g.done}
      doneLine={doneWithNote(doneLine(isHost), g.model.facts.value.step === 'narabe' ? g.model.facts.value.onlyFits : null)}
      onAction={(actionId) => run(actionId)}
      busyAction={busy}
      peek={me?.avatar}
    />
    {askShare && (
      <Dialog
        open
        onClose={() => setAskShare(false)}
        title="メンバーにも表示"
        text={SHARE_PACK_CONFIRM}
        actions={
          <>
            <Button variant="quiet" onClick={() => setAskShare(false)}>
              キャンセル
            </Button>
            <Button
              variant="primary"
              data-testid="share-pack-ok"
              onClick={() => {
                setAskShare(false);
                void sharePackToMembers(ctx);
              }}
            >
              表示する
            </Button>
          </>
        }
      />
    )}
    </div>
  );
}
