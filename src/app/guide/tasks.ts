/**
 * 「いまやること」（案内の設計 3 章）: ステップと事実（GuideFacts）から、画面がそのまま描けばよい行を作る。
 * 画面を持たない純粋な関数。文は設計のまま（言いかえない）。
 *
 * 決まり:
 * - 「いま」は 1 個だけ: 上から見て、最初の「できていない必須の行」。任意の行は「いま」にならない。
 * - チェックは自動（事実から決める）。人が押すチェックは無い。
 * - 分からない（測っている途中など）ものは、できた扱いにしない（うそを付けない）。
 */
import { TYPE_SCALE } from '../../contracts/design.ts';
import type { MissionId } from '../../contracts/room.ts';
import type { GuideFacts } from './facts.ts';
import { likesLine } from './likes.ts';

export interface GuideTask {
  /** 'like' など。ステップの中で重ならない */
  id: string;
  state: 'done' | 'now' | 'todo';
  /** 任意の行（「いま」にならない） */
  optional: boolean;
  /** 行の文（設計のまま） */
  text: string;
  /** 添え書き（動く数字を入れたあとの文） */
  sub?: string;
  /** data-guide の名前（光らせる場所） */
  guide?: string;
  /** 行の中のボタン。押したときの中身は画面の側が持つ */
  action?: { id: string; label: string }[];
  /** だれの画面に出す行か */
  who: 'all' | 'host' | 'member';
  /**
   * 自分では何もせず、だれかを待つ行（「ホストがタイトルを決定します」など）。
   * 画面は「押す」印ではなく「待っている」印にする。待つ行には光らせる相手（guide）を付けない
   */
  wait?: boolean;
}

/** 行の下書き（state の代わりに、できたかどうかだけ持つ） */
interface Draft extends Omit<GuideTask, 'state' | 'optional'> {
  done: boolean;
  optional?: boolean;
}

// ───── 添え書き ─────

const joinedLine = (n: number) => `いま${n}人が参加中`;
/** 「3/5人が投票済み」。数える人がいなければ出さない（「0/0人」を出さない） */
const votedLine = (n: number, total: number) => (total > 0 ? `${Math.min(n, total)}/${total}人が投票済み` : undefined);
const likedLine = (n: number, total: number) => (total > 0 ? `${Math.min(n, total)}/${total}人が♡をつけました` : undefined);
/** 測っている途中（設計の「確認中」。案内の文なので です・ます にした） */
export const CHECKING = '確認中です';

// ───── ステップごとの行 ─────

function lobby(f: GuideFacts): Draft[] {
  if (f.isHost) {
    // 招待が先（いま）。ホスト用リンクはそのあと（はじめてのホストが、目立つほうを LINE に貼ってしまわないように）
    const rows: Draft[] = [
      {
        id: 'invite',
        who: 'host',
        done: f.othersCount > 0,
        text: '招待リンクをメンバーに送る',
        // 「招待リンクをコピー」「QRコードを表示」は、パネルのメンバーの下にいつもある（あとから来る人を誘うため）。行は文だけで、そこを光らせる
        guide: 'invite',
      },
    ];
    // ホスト用リンクが無いブラウザ（古いルームなど）では、押せない行を「いま」にしない
    if (f.hostLinkAvailable) {
      rows.push({
        id: 'host-link',
        who: 'host',
        done: f.hostLinkCopied,
        text: 'ホスト用リンクを保存する',
        // まだのあいだは、まちがえやすいこと（LINE に貼らない）を 1 行で。保存したあとは、何のためのリンクか
        sub: f.hostLinkCopied ? 'ブラウザを閉じても、このリンクからホストとして戻れます' : 'メンバーには送らないでください（自分用）',
        action: [{ id: 'copy-host-link', label: 'ホスト用リンクをコピー' }],
      });
    }
    rows.push(
      // 「始める」を押せばステップが変わるので、集合の中でできた状態にはならない
      { id: 'start', who: 'host', done: false, text: 'そろったら「始める」', sub: joinedLine(f.pcCount), guide: 'start' },
      {
        id: 'pack',
        who: 'host',
        optional: true,
        done: f.packLoaded,
        text: '本番の文章を読み込めます',
        // 読み込みは、このパソコンだけ。メンバーにも表示するかは、ホストが決める（しなくても先へ進める）
        sub: !f.packLoaded
          ? 'サンプルの文章のままでも、デザインは決められます。PDFを作る前までに読み込んでください'
          : f.packShared
            ? 'メンバーの画面にも表示中'
            : 'このパソコンだけに表示中。メンバーの画面はサンプルの文章です',
        action: f.packLoaded && !f.packShared && f.packCanShare ? [{ id: 'share-pack', label: 'メンバーにも表示' }] : undefined,
      },
    );
    return rows;
  }
  return [
    {
      id: 'profile',
      who: 'member',
      done: f.me !== null,
      text: '名前とアイコンを決める',
      sub: f.me ? `${f.me.name}さん・${f.me.avatarLabel}` : undefined,
      action: f.me ? [{ id: 'edit-profile', label: '変更' }] : undefined,
    },
    // ステップが進むまで「いま」のまま（待つことが、いまやること）
    { id: 'wait', who: 'member', wait: true, done: false, text: 'メンバーがそろうのを待つ', sub: joinedLine(f.pcCount) },
    {
      id: 'phone',
      who: 'member',
      optional: true,
      done: f.phoneJoined,
      text: 'スマホをカメラとしてつなげます',
      sub: 'あとで、手描きのイラストを撮影できます',
      action: [{ id: 'show-qr', label: 'QRコードを表示' }],
    },
  ];
}

function daimoku(f: GuideFacts): Draft[] {
  const voted = f.myTitleVote !== null;
  // ホストが決定したら、その前の行（見比べる・投票）はできた扱い（もう決まったことを、まだやれと言わない。
  // 決定を元に戻すと titleDecided が false に戻るので、行も戻る）
  const decided = f.titleDecided;
  // 1 つでも案をプレビューしたら（または投票したら）できた。「あと1つ」は、行ったり来たりして何の数か分からないので出さない
  const compared = decided || voted || f.titlePreviewed;
  return [
    {
      id: 'compare',
      who: 'all',
      done: compared,
      text: '3つのタイトル案を見比べる',
      sub: compared ? undefined : '選ぶと、ポスターで確認できます',
      guide: 'title-cards',
    },
    { id: 'vote', who: 'all', done: voted || decided, text: 'いちばん良いと思う案に投票する', sub: votedLine(f.titleVotedPc, f.pcCount), guide: 'vote' },
    f.isHost
      ? { id: 'decide', who: 'host', done: f.titleDecided, text: '投票がそろったら、タイトルを決定する', sub: '同数のときは、ホストが選びます', guide: 'decide-title' }
      : { id: 'decide', who: 'member', wait: true, done: f.titleDecided, text: 'ホストがタイトルを決定します' },
  ];
}

function narabe(f: GuideFacts): Draft[] {
  const over = f.overflowY !== null && f.overflowY > 0;
  const fits = f.overflowY !== null && f.overflowY <= 0;
  // 収まる向きが 1 つだけなら、投票も決定もいらない（入りきらない向きを選ばせるのは時間のむだ）
  const only: Draft[] | null = f.onlyFits
    ? [{ id: 'orientation', who: 'all', done: true, text: `この文章量では、${f.onlyFits === 'portrait' ? '縦向き' : '横向き'}だけが収まります` }]
    : null;
  return [
    ...(only ?? [
    {
      id: 'orientation',
      who: 'all',
      // 向きが決定したら、投票していない人にも投票を求めない（決定を元に戻せば、行も戻る）
      done: f.myOrientationVote !== null || f.orientationDecided,
      text: '横向き・縦向きを見比べて投票する',
      sub: votedLine(f.orientationVotedPc, f.pcCount),
      guide: 'orientation',
    },
    f.isHost
      ? { id: 'decide', who: 'host', done: f.orientationDecided, text: '向きを決定する', guide: 'decide-orientation' }
      : { id: 'decide', who: 'member', wait: true, done: f.orientationDecided, text: 'ホストが向きを決定します' },
    ]),
    {
      id: 'fit',
      who: 'all',
      done: fits,
      text: '用紙に収まっているか確認する',
      sub: fits ? '収まっています' : over ? 'はみ出しています' : CHECKING,
      // 「はみ出しを自動調整」は、パネルの目もりの下のボタンだけ（行は文だけ。そのボタンが光る）
      guide: over ? 'autofit' : undefined,
    },
    { id: 'drag', who: 'all', optional: true, done: f.blocksMoved, text: 'ブロックはドラッグで入れ替えられます' },
  ];
}

function funiki(f: GuideFacts): Draft[] {
  // ホストの「次へ」の合図は、ステップの結果（だれかが全員に反映した）で決める。ホスト自身が見比べたかどうかでは決めない。
  // メンバーは、反映のあとも、自分で見て♡を付けるように誘う（いまのまま）
  const hostDone = f.isHost && f.styleApplied;
  return [
    { id: 'preview', who: 'all', done: f.themePreviewed || hostDone, text: 'スタイルを選んで、ポスターで確認する', guide: 'theme-cards' },
    { id: 'like', who: 'all', done: f.myStyleLike || hostDone, text: '気に入ったものに♡をつける', sub: likedLine(f.styleLikedPc, f.pcCount), guide: 'like' },
    { id: 'apply', who: 'all', done: f.styleApplied, text: '決まったら「全員に反映」', sub: likesLine(f.topStyles) ?? undefined, guide: 'apply-all' },
    // 任意の行は 1 行だけ（「いまやること」がパネルの一覧をふさがないように）。言葉でリクエストは、パネルの下の欄がいつも見えている
    { id: 'look', who: 'all', optional: true, done: f.lookTweaked, text: '色・フォントや、部分ごとの調整もできます', guide: 'look-tabs' },
  ];
}

function sushi(f: GuideFacts): Draft[] {
  // 3 つの入口（スマホで撮る・言葉でリクエスト・画像を追加）と協力者の呼び方の切りかえは、パネルにいつも出ている。
  // 行は文だけにして、その置き場（data-guide）を光らせる（同じボタンを 2 か所に置かない。行はできるとたたまれるので、
  // 2 枚目を足したい人・あとから来た人が入口を見失わないよう、入口はパネルの側に置く）
  return [
    {
      id: 'add',
      who: 'all',
      done: f.assetCount > 0,
      text: 'イラストを用意する',
      sub: f.assetCount > 0 ? `いま${f.assetCount}個` : undefined,
      guide: 'add-art',
    },
    { id: 'place', who: 'all', done: f.placedCount > 0, text: 'イラスト一覧からドラッグして、ポスターに置く', guide: 'lane' },
    { id: 'names', who: 'all', optional: true, done: f.namesChosen, text: '協力者の呼び方を選べます', guide: 'names' },
  ];
}

function shiage(f: GuideFacts): Draft[] {
  const checksOk = f.checksLeft === 0;
  return [
    { id: 'distance', who: 'all', done: f.distanceUsed, text: '離れて見て、読めるか確認する', guide: 'distance' },
    {
      id: 'checks',
      who: 'all',
      done: checksOk,
      text: 'チェック項目を確認する',
      sub: checksOk ? undefined : f.checksLeft === null ? CHECKING : `あと${f.checksLeft}件`,
      guide: 'checks',
    },
    f.isHost
      ? {
          id: 'finish',
          who: 'host',
          done: f.locked,
          text: '保存して完成にする',
          // 「完成にする」はパネルの下の主ボタンだけ（行は文だけ。その主ボタンが光る）。完成のあとの「PDFを作成」は完成のカードにある
          guide: 'finish',
        }
      : { id: 'finish', who: 'member', wait: true, done: f.locked, text: 'ホストが保存すると完成です' },
  ];
}

const BY_STEP: Record<MissionId, (f: GuideFacts) => Draft[]> = { lobby, daimoku, narabe, funiki, sushi, shiage };

export function tasksFor(step: MissionId, facts: GuideFacts): GuideTask[] {
  const make = BY_STEP[step] ?? lobby;
  let nowGiven = false;
  return make(facts).map((d) => {
    const optional = d.optional === true;
    let state: GuideTask['state'];
    if (d.done) state = 'done';
    else if (!optional && !nowGiven) {
      state = 'now';
      nowGiven = true;
    } else state = 'todo';
    const t: GuideTask = { id: d.id, state, optional, text: d.text, who: d.who };
    if (d.sub) t.sub = d.sub;
    if (d.wait) t.wait = true;
    // 待つ行には、光らせる相手を付けない（押す場所が無いので）
    else if (d.guide) t.guide = d.guide;
    if (d.action && d.action.length > 0) t.action = d.action;
    return t;
  });
}

/** 「いま」の 1 個（無ければ null） */
export function nowTask(tasks: readonly GuideTask[]): GuideTask | null {
  return tasks.find((t) => t.state === 'now') ?? null;
}

/** 必須の行が全部できたか（必須の行が 1 つも無いときは false: 何もしていないのに「完了」と言わない） */
export function stepDone(tasks: readonly GuideTask[]): boolean {
  const req = tasks.filter((t) => !t.optional);
  return req.length > 0 && req.every((t) => t.state === 'done');
}

/** アプリの根に付ける data-guide-now の値（「いま」の行に光らせる場所が無ければ null） */
export function guideNow(tasks: readonly GuideTask[]): string | null {
  return nowTask(tasks)?.guide ?? null;
}

// ───── 向きのカードの見こみ（3 章「レイアウト」） ─────

export interface Outlook {
  text: string;
  /** 主ボタンの色にしてよいか（入りきらない向きは、選べるが目立たせない） */
  ok: boolean;
  /** 文字が何段階小さくなるか（入りきらないときは null） */
  steps: number | null;
}

/**
 * 向きのカードに、選ぶ前に出す正直な見こみ。r は測る係の fitTypeScale の答え（いまの内容包で測ったもの）。
 * base は、いまの文字の倍率（そこから何段階下げれば収まるか）。測れていなければ null（何も言わない）。
 */
export function orientationOutlook(r: { typeScale: number; fits: boolean } | null | undefined, base: number): Outlook | null {
  if (!r || !Number.isFinite(r.typeScale) || !Number.isFinite(base)) return null;
  if (!r.fits) return { text: '文章が入りきりません', ok: false, steps: null };
  const steps = Math.max(0, Math.round((base - r.typeScale) / TYPE_SCALE.step));
  if (steps === 0) return { text: '文字サイズ：標準', ok: true, steps };
  if (steps === 1) return { text: '文字が1段階小さくなります', ok: true, steps };
  return { text: '文字がかなり小さくなります（読みにくくなります）', ok: true, steps };
}
