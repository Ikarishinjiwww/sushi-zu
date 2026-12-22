/**
 * 部屋の画面の小さな決まり（純粋。テストで照らす）。
 */
import { MISSIONS } from '../../contracts/room.ts';
import type { MissionId } from '../../contracts/room.ts';
import { NEXT_STEP_GUIDE } from '../guide/steps.ts';

/**
 * 根に付ける data-guide-now の値。
 * - 自分だけ、ほかのステップのパネルを開いているあいだは付けない（そのパネルに光る相手がいない）。
 * - 「いま」の行があれば、その押す場所。
 * - ホストで、必須の行が全部できたら「次のステップへ」（最後のステップでは無し）。
 */
export function guideNowFor(args: { now: string | null; done: boolean; isHost: boolean; mission: MissionId; viewing: MissionId }): string | null {
  if (args.viewing !== args.mission) return null;
  if (args.now) return args.now;
  const last = MISSIONS[MISSIONS.length - 1]!.id;
  if (args.done && args.isHost && args.mission !== last) return NEXT_STEP_GUIDE;
  return null;
}

export type StageNoteKind = 'offline' | 'locked' | 'host-away' | 'view-only';

/** 舞台の上のふちに出す 1 行（いちばん大事な 1 つだけ）。つながっていない > ロック中 > ホストがいない > 参加していない人のプレビュー */
export function stageNoteKind(a: { offline: boolean; locked: boolean; isHost: boolean; hostAway: boolean; joined: boolean; trying: boolean }): StageNoteKind | null {
  if (a.offline) return 'offline';
  if (a.locked && !a.isHost) return 'locked';
  if (a.hostAway && !a.isHost) return 'host-away';
  if (a.trying && !a.joined) return 'view-only';
  return null;
}
