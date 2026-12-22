/**
 * 「やること」の一覧（作り直し 2・DESIGN 15 章）。順番ではない。みんなで分け合う 7 つ。
 * 終わりの印: title・orientation は決定の記録。残り 5 つは design.jobs（役 I2 の店が付ける。まだ無ければ undefined として読む）。
 */
import type { MissionId, SushiAvatar } from '../../contracts/room.ts';
import type { AppContextX } from '../context.ts';

export type JobId = 'title' | 'orientation' | 'layout' | 'style' | 'stamp' | 'art' | 'check';

export interface JobDef {
  id: JobId;
  name: string;
  line: string;
  /** 〔やってみる〕で開くタブ */
  tab: MissionId;
  /** 開いたあと、1 回強く光らせる相手（data-guide） */
  target: string;
  /** カードの絵（public/ui/sushi/ の 8 つから） */
  sushi: SushiAvatar;
}

export const JOBS: readonly JobDef[] = [
  { id: 'title', name: 'タイトルを決める', line: '3つの案から投票して、ホストが決定します', tab: 'daimoku', target: 'title-cards', sushi: 'maguro' },
  { id: 'orientation', name: '用紙の向きを決める', line: '横か縦かを投票して、ホストが決定します', tab: 'narabe', target: 'orientation', sushi: 'tamago' },
  { id: 'layout', name: '並びを整える', line: 'ブロックを動かす・大きさを変える。図を目立たせる', tab: 'narabe', target: 'blocks-howto', sushi: 'salmon' },
  { id: 'style', name: 'スタイルを選ぶ', line: '色・フォント・かたちを決める', tab: 'funiki', target: 'theme-cards', sushi: 'ikura' },
  { id: 'stamp', name: 'スタンプで印をつける', line: '大事な所に、矢印や丸をつける', tab: 'sushi', target: 'stamps', sushi: 'ebi' },
  { id: 'art', name: '絵を足す', line: '描いて撮る・言葉でたのむ・画像を使う', tab: 'sushi', target: 'add-art', sushi: 'ika' },
  { id: 'check', name: '離れて確かめる', line: '3m 離れても読めるかを見る', tab: 'shiage', target: 'distance', sushi: 'kappa' },
];

export interface PersonView {
  uid: string;
  name: string;
  avatar: SushiAvatar;
}

export interface JobState {
  def: JobDef;
  done: boolean;
  /** 決定で終わったもの（title・orientation）。やった人のアイコンのかわりに「決定」 */
  decided: boolean;
  /** 最初にやった人（design.jobs の値） */
  by: PersonView | null;
  /** そのタブを開いているほかの人 */
  viewers: PersonView[];
}

type JobsRecord = Partial<Record<'layout' | 'style' | 'stamp' | 'art' | 'check', string>>;

/** いまの 7 つ（signal を読むので、描く側で呼べば変わったときに描き直る） */
export function readJobs(ctx: AppContextX): JobState[] {
  const { store } = ctx;
  const d = store.design.value as unknown as { jobs?: JobsRecord };
  const jobs: JobsRecord = d && d.jobs && typeof d.jobs === 'object' ? d.jobs : {};
  const decided = store.meta.value?.decided ?? {};
  const members = store.members.value;
  const person = (uid: string | undefined): PersonView | null => {
    if (!uid) return null;
    const m = members.find((x) => x.uid === uid);
    return m ? { uid: m.uid, name: m.name, avatar: m.avatar } : null;
  };
  let presence: Record<string, { tab?: MissionId }> = {};
  try {
    presence = (store.presence?.value ?? {}) as Record<string, { tab?: MissionId }>;
  } catch {
    presence = {};
  }
  return JOBS.map((def) => {
    const isDecision = def.id === 'title' || def.id === 'orientation';
    const done = def.id === 'title' ? !!decided.title : def.id === 'orientation' ? !!decided.orientation : !!jobs[def.id as keyof JobsRecord];
    const viewers: PersonView[] = [];
    for (const m of members) {
      if (m.uid === store.uid) continue;
      if (presence[m.uid]?.tab === def.tab) viewers.push({ uid: m.uid, name: m.name, avatar: m.avatar });
    }
    const byUid = isDecision ? undefined : jobs[def.id as keyof JobsRecord];
    return { def, done, decided: isDecision && done, by: person(byUid), viewers };
  });
}

/** タブの横の「3/7」 */
export function jobsCount(ctx: AppContextX): string {
  const list = readJobs(ctx);
  return `${list.filter((j) => j.done).length}/${list.length}`;
}
