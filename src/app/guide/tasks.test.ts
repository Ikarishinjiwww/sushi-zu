import { describe, expect, it } from 'vitest';
import type { MissionId } from '../../contracts/room.ts';
import type { GuideFacts } from './facts.ts';
import { CHECKING, guideNow, nowTask, orientationOutlook, stepDone, tasksFor } from './tasks.ts';
import type { GuideTask } from './tasks.ts';
import { STEPS } from './steps.ts';

/** 何もしていない事実（入室済み・PC が 5 人） */
function facts(p: Partial<GuideFacts> = {}): GuideFacts {
  return {
    step: 'lobby',
    isHost: false,
    me: { name: 'あお', avatarLabel: 'まぐろ' },
    pcCount: 5,
    othersCount: 0,
    phoneJoined: false,
    packLoaded: false,
    packShared: false,
    packCanShare: true,
    hostLinkAvailable: true,
    hostLinkCopied: false,
    titleVariants: ['toi', 'ketsuron', 'katari'],
    titlesSeen: ['toi'],
    titlePreviewed: false,
    myTitleVote: null,
    titleVotedPc: 0,
    titleDecided: false,
    myOrientationVote: null,
    orientationVotedPc: 0,
    orientationDecided: false,
    onlyFits: null,
    overflowY: null,
    blocksMoved: false,
    themePreviewed: false,
    myStyleLike: false,
    styleLikedPc: 0,
    styleApplied: false,
    topStyles: [],
    partsOpened: false,
    lookTweaked: false,
    themeAsked: false,
    assetCount: 0,
    placedCount: 0,
    namesChosen: false,
    distanceUsed: false,
    checksLeft: null,
    locked: false,
    ...p,
  };
}

/** 行を「状態 文 | 添え書き」の 1 行ずつにする（表で照らすため） */
const view = (ts: GuideTask[]) => ts.map((t) => `${t.state}${t.optional ? '(任意)' : ''} ${t.text}${t.sub ? ` | ${t.sub}` : ''}`);

const ALL_STEPS: MissionId[] = ['lobby', 'daimoku', 'narabe', 'funiki', 'sushi', 'shiage'];

describe('集合', () => {
  it('メンバー: 名前は入った時点で ✓、待つ行はずっと「いま」、スマホは任意', () => {
    const ts = tasksFor('lobby', facts({ pcCount: 3 }));
    expect(view(ts)).toEqual([
      'done 名前とアイコンを決める | あおさん・まぐろ',
      'now メンバーがそろうのを待つ | いま3人が参加中',
      'todo(任意) スマホをカメラとしてつなげます | あとで、手描きのイラストを撮影できます',
    ]);
    expect(ts[0]!.action).toEqual([{ id: 'edit-profile', label: '変更' }]);
    expect(ts[2]!.action).toEqual([{ id: 'show-qr', label: 'QRコードを表示' }]);
    expect(ts.every((t) => t.who === 'member')).toBe(true);
    expect(stepDone(ts)).toBe(false);
    // 待つ行（押す場所は無い）
    expect(ts[1]!.wait).toBe(true);
    expect(guideNow(ts)).toBeNull();
  });

  it('メンバー: まだ入っていなければ、名前が「いま」', () => {
    const ts = tasksFor('lobby', facts({ me: null }));
    expect(view(ts)[0]).toBe('now 名前とアイコンを決める');
    expect(ts[0]!.action).toBeUndefined();
    expect(ts[1]!.state).toBe('todo');
  });

  it('ホスト: 招待 → ホスト用リンク → 始める の順に「いま」が進む。本番の文章は「できること」（下）', () => {
    const h = (p: Partial<GuideFacts>) => view(tasksFor('lobby', facts({ isHost: true, pcCount: 1, ...p })));
    const PACK = 'todo(任意) 本番の文章を読み込めます | サンプルの文章のままでも、デザインは決められます。PDFを作る前までに読み込んでください';
    expect(h({})).toEqual([
      'now 招待リンクをメンバーに送る',
      'todo ホスト用リンクを保存する | メンバーには送らないでください（自分用）',
      'todo そろったら「始める」 | いま1人が参加中',
      PACK,
    ]);
    expect(h({ othersCount: 1, pcCount: 2 })).toEqual([
      'done 招待リンクをメンバーに送る',
      'now ホスト用リンクを保存する | メンバーには送らないでください（自分用）',
      'todo そろったら「始める」 | いま2人が参加中',
      PACK,
    ]);
    expect(h({ hostLinkCopied: true, othersCount: 1, pcCount: 2, packLoaded: true })).toEqual([
      'done 招待リンクをメンバーに送る',
      'done ホスト用リンクを保存する | ブラウザを閉じても、このリンクからホストとして戻れます',
      'now そろったら「始める」 | いま2人が参加中',
      'done(任意) 本番の文章を読み込めます | このパソコンだけに表示中。メンバーの画面はサンプルの文章です',
    ]);
    expect(tasksFor('lobby', facts({ isHost: true })).find((t) => t.id === 'host-link')!.action).toEqual([{ id: 'copy-host-link', label: 'ホスト用リンクをコピー' }]);
    const ts = tasksFor('lobby', facts({ isHost: true }));
    expect(ts.find((t) => t.id === 'invite')!.guide).toBe('invite');
    // 読み込んだだけでは、メンバーに配らない。「メンバーにも表示」はホストが押す（押さなくても先へ進める）
    const loaded = tasksFor('lobby', facts({ isHost: true, packLoaded: true }));
    expect(loaded.find((t) => t.id === 'pack')!.action).toEqual([{ id: 'share-pack', label: 'メンバーにも表示' }]);
    expect(loaded.find((t) => t.id === 'pack')!.optional).toBe(true);
    const shared = tasksFor('lobby', facts({ isHost: true, packLoaded: true, packShared: true })).find((t) => t.id === 'pack')!;
    expect(shared.sub).toBe('メンバーの画面にも表示中');
    expect(shared.action).toBeUndefined();
    // 鍵の無いリンクでは、押せないボタンを出さない
    expect(tasksFor('lobby', facts({ isHost: true, packLoaded: true, packCanShare: false })).find((t) => t.id === 'pack')!.action).toBeUndefined();
    // 招待のボタンはパネルにいつもある（同じボタンを 2 か所に置かない）。行は文だけで、invite を光らせる
    expect(ts.find((t) => t.id === 'invite')!.action).toBeUndefined();
    expect(ts.find((t) => t.id === 'invite')!.guide).toBe('invite');
    expect(ts.find((t) => t.id === 'start')!.guide).toBe('start');
  });

  it('ホスト: ホスト用リンクが無いブラウザでは、その行を出さない（押せない行を「いま」にしない）', () => {
    const ts = tasksFor('lobby', facts({ isHost: true, hostLinkAvailable: false }));
    expect(ts.map((t) => t.id)).toEqual(['invite', 'start', 'pack']);
    expect(nowTask(ts)!.id).toBe('invite');
  });

  it('ホスト: 入っていた人が全員抜けたら、招待の行は「いま」にもどる', () => {
    expect(nowTask(tasksFor('lobby', facts({ isHost: true, hostLinkCopied: true, othersCount: 0 })))!.id).toBe('invite');
  });
});

describe('タイトル', () => {
  it('何もしていない → 見比べるが「いま」', () => {
    const ts = tasksFor('daimoku', facts({ step: 'daimoku', titleVotedPc: 0 }));
    expect(view(ts)).toEqual([
      'now 3つのタイトル案を見比べる | 選ぶと、ポスターで確認できます',
      'todo いちばん良いと思う案に投票する | 0/5人が投票済み',
      'todo ホストがタイトルを決定します',
    ]);
    expect(ts.map((t) => t.guide)).toEqual(['title-cards', 'vote', undefined]);
  });

  it('1 つでもプレビューしたら ✓（「あと1つ」は出さない）', () => {
    const ts = tasksFor('daimoku', facts({ titlesSeen: ['toi', 'ketsuron'], titlePreviewed: true, titleVotedPc: 2 }));
    expect(view(ts)[0]).toBe('done 3つのタイトル案を見比べる');
    expect(view(ts)[1]).toBe('now いちばん良いと思う案に投票する | 2/5人が投票済み');
  });

  it('3 つとも見たら ✓、先に投票しても ✓', () => {
    expect(tasksFor('daimoku', facts({ titlesSeen: ['toi', 'ketsuron', 'katari'], titlePreviewed: true }))[0]!.state).toBe('done');
    const ts = tasksFor('daimoku', facts({ myTitleVote: 'katari', titleVotedPc: 1 }));
    expect(view(ts)).toEqual([
      'done 3つのタイトル案を見比べる',
      'done いちばん良いと思う案に投票する | 1/5人が投票済み',
      'now ホストがタイトルを決定します',
    ]);
  });

  it('ホスト: 決定の行と添え書き。決まったら全部 ✓', () => {
    const h = tasksFor('daimoku', facts({ isHost: true, myTitleVote: 'toi', titleVotedPc: 5 }));
    expect(view(h)[2]).toBe('now 投票がそろったら、タイトルを決定する | 同数のときは、ホストが選びます');
    expect(h[2]!.guide).toBe('decide-title');
    expect(h[2]!.who).toBe('host');
    const d = tasksFor('daimoku', facts({ isHost: true, myTitleVote: 'toi', titleVotedPc: 5, titleDecided: true }));
    expect(stepDone(d)).toBe(true);
    expect(nowTask(d)).toBeNull();
  });

  it('決定したら、投票していないメンバーにも、見比べる・投票を「いま」にしない（うそを言わない）', () => {
    const ts = tasksFor('daimoku', facts({ titleDecided: true }));
    expect(ts.map((t) => t.state)).toEqual(['done', 'done', 'done']);
    expect(nowTask(ts)).toBeNull();
    expect(stepDone(ts)).toBe(true);
    // 決定を元に戻すと、行も戻る
    const undone = tasksFor('daimoku', facts({ titleDecided: false }));
    expect(nowTask(undone)!.id).toBe('compare');
  });

  it('メンバーの「ホストがタイトルを決定します」は待つ行（光らせる相手なし）', () => {
    const ts = tasksFor('daimoku', facts({ myTitleVote: 'toi' }));
    expect(ts[2]!.wait).toBe(true);
    expect(ts[2]!.guide).toBeUndefined();
    expect(guideNow(ts)).toBeNull();
    expect(tasksFor('daimoku', facts({ isHost: true, myTitleVote: 'toi' }))[2]!.wait).toBeUndefined();
  });
});

describe('レイアウト', () => {
  it('何もしていない・測っている途中は「確認中」で、✓ にしない', () => {
    const ts = tasksFor('narabe', facts({ overflowY: null }));
    expect(view(ts)).toEqual([
      'now 横向き・縦向きを見比べて投票する | 0/5人が投票済み',
      'todo ホストが向きを決定します',
      `todo 用紙に収まっているか確認する | ${CHECKING}`,
      'todo(任意) ブロックはドラッグで入れ替えられます',
    ]);
    expect(ts[2]!.action).toBeUndefined();
  });

  it('はみ出していれば、パネルの自動調整のボタンを光らせる（行にボタンは置かない）', () => {
    const ts = tasksFor('narabe', facts({ myOrientationVote: 'landscape', orientationDecided: true, overflowY: 120 }));
    expect(view(ts)[2]).toBe('now 用紙に収まっているか確認する | はみ出しています');
    expect(ts[2]!.guide).toBe('autofit');
    expect(ts[2]!.action).toBeUndefined();
    expect(guideNow(ts)).toBe('autofit');
  });

  it('収まっていれば自動で ✓（ちょうど 0 も収まっている）', () => {
    const ts = tasksFor('narabe', facts({ myOrientationVote: 'portrait', orientationDecided: true, overflowY: 0, orientationVotedPc: 5 }));
    expect(view(ts)).toEqual([
      'done 横向き・縦向きを見比べて投票する | 5/5人が投票済み',
      'done ホストが向きを決定します',
      'done 用紙に収まっているか確認する | 収まっています',
      'todo(任意) ブロックはドラッグで入れ替えられます',
    ]);
    expect(stepDone(ts)).toBe(true);
  });

  it('収まる向きが 1 つだけなら、投票と決定の行は 1 行の ✓ になり、はみ出しの確認が「いま」', () => {
    for (const isHost of [false, true]) {
      const ts = tasksFor('narabe', facts({ isHost, onlyFits: 'landscape', overflowY: 0 }));
      expect(view(ts)).toEqual([
        'done この文章量では、横向きだけが収まります',
        'done 用紙に収まっているか確認する | 収まっています',
        'todo(任意) ブロックはドラッグで入れ替えられます',
      ]);
      expect(ts.some((t) => t.guide === 'decide-orientation' || t.guide === 'orientation')).toBe(false);
      expect(stepDone(ts)).toBe(true);
    }
    const tall = tasksFor('narabe', facts({ onlyFits: 'portrait', overflowY: null }));
    expect(view(tall)[0]).toBe('done この文章量では、縦向きだけが収まります');
    expect(nowTask(tall)!.id).toBe('fit');
  });

  it('向きが決定したら、投票していない人にも投票を「いま」にしない。元に戻すと行も戻る', () => {
    const ts = tasksFor('narabe', facts({ orientationDecided: true, overflowY: -5 }));
    expect(ts[0]!.state).toBe('done');
    expect(stepDone(ts)).toBe(true);
    expect(nowTask(tasksFor('narabe', facts({ orientationDecided: false, overflowY: -5 })))!.id).toBe('orientation');
  });

  it('メンバーの「ホストが向きを決定します」は待つ行', () => {
    const ts = tasksFor('narabe', facts({ myOrientationVote: 'landscape' }));
    expect(nowTask(ts)!.id).toBe('decide');
    expect(nowTask(ts)!.wait).toBe(true);
    expect(guideNow(ts)).toBeNull();
  });

  it('ホストの行', () => {
    const ts = tasksFor('narabe', facts({ isHost: true, myOrientationVote: 'landscape' }));
    expect(view(ts)[1]).toBe('now 向きを決定する');
    expect(ts[1]!.who).toBe('host');
  });
});

describe('スタイル', () => {
  it('何もしていない → プレビューが「いま」。みんなの♡はまだ出さない', () => {
    const ts = tasksFor('funiki', facts());
    expect(view(ts)).toEqual([
      'now スタイルを選んで、ポスターで確認する',
      'todo 気に入ったものに♡をつける | 0/5人が♡をつけました',
      'todo 決まったら「全員に反映」',
      'todo(任意) 色・フォントや、部分ごとの調整もできます',
    ]);
    expect(ts.slice(0, 3).map((t) => t.guide)).toEqual(['theme-cards', 'like', 'apply-all']);
  });

  it('色・フォント・部分の行は任意の 1 行: 「いま」にならず、替えたら ✓。光らせる相手は look-tabs', () => {
    const before = tasksFor('funiki', facts({ themePreviewed: true, myStyleLike: true, styleApplied: true }));
    const look = before.find((t) => t.id === 'look')!;
    expect(look.optional).toBe(true);
    expect(look.state).toBe('todo');
    expect(look.guide).toBe('look-tabs');
    expect(stepDone(before)).toBe(true);
    const after = tasksFor('funiki', facts({ lookTweaked: true }));
    expect(after.find((t) => t.id === 'look')!.state).toBe('done');
    expect(nowTask(after)!.id).toBe('preview');
  });

  it('途中: ♡の上位 2 つを添え書きに', () => {
    const ts = tasksFor('funiki', facts({
      themePreviewed: true,
      myStyleLike: true,
      styleLikedPc: 3,
      topStyles: [
        { id: 'theme:a', label: 'ミント', count: 3 },
        { id: 'theme:b', label: 'コバルト', count: 2 },
        { id: 'theme:c', label: 'すみ', count: 1 },
      ],
    }));
    expect(view(ts).slice(0, 3)).toEqual([
      'done スタイルを選んで、ポスターで確認する',
      'done 気に入ったものに♡をつける | 3/5人が♡をつけました',
      'now 決まったら「全員に反映」 | ミント ♡3・コバルト ♡2',
    ]);
  });

  it('ホスト: ほかの人が全員に反映したら、自分がプレビュー・♡をしていなくても完了（「次へ」の合図はステップの結果で決める）', () => {
    const h = tasksFor('funiki', facts({ isHost: true, styleApplied: true }));
    expect(h.filter((t) => !t.optional).map((t) => t.state)).toEqual(['done', 'done', 'done']);
    expect(stepDone(h)).toBe(true);
    // メンバーは、反映のあとも自分で見て♡をつけるように誘う
    const m = tasksFor('funiki', facts({ styleApplied: true }));
    expect(nowTask(m)!.id).toBe('preview');
    expect(stepDone(m)).toBe(false);
  });

  it('だれかが反映したら ✓。任意の行が残っていても完了', () => {
    const ts = tasksFor('funiki', facts({ themePreviewed: true, myStyleLike: true, styleApplied: true }));
    expect(stepDone(ts)).toBe(true);
    expect(nowTask(ts)).toBeNull();
    expect(ts.filter((t) => t.optional).every((t) => t.state === 'todo')).toBe(true);
  });

  it('自分がまだでも、ほかの人の反映は付く（反映の行だけ ✓）', () => {
    const ts = tasksFor('funiki', facts({ styleApplied: true }));
    expect(ts.map((t) => t.state)).toEqual(['now', 'todo', 'done', 'todo']);
  });
});

describe('イラスト', () => {
  it('何もしていない → 用意するが「いま」。行は文だけで、パネルの入口と切りかえを光らせる（同じボタンを 2 か所に置かない）', () => {
    const ts = tasksFor('sushi', facts());
    expect(view(ts)).toEqual(['now イラストを用意する', 'todo イラスト一覧からドラッグして、ポスターに置く', 'todo(任意) 協力者の呼び方を選べます']);
    expect(ts.every((t) => t.action === undefined)).toBe(true);
    expect(ts.map((t) => t.guide)).toEqual(['add-art', 'lane', 'names']);
    expect(guideNow(ts)).toBe('add-art');
  });

  it('途中・全部', () => {
    expect(view(tasksFor('sushi', facts({ assetCount: 4 })))).toEqual([
      'done イラストを用意する | いま4個',
      'now イラスト一覧からドラッグして、ポスターに置く',
      'todo(任意) 協力者の呼び方を選べます',
    ]);
    const done = tasksFor('sushi', facts({ assetCount: 4, placedCount: 2, namesChosen: true }));
    expect(done.map((t) => t.state)).toEqual(['done', 'done', 'done']);
    expect(stepDone(done)).toBe(true);
  });

  it('置いたイラストを全部消したら、置く行は「いま」にもどる', () => {
    expect(nowTask(tasksFor('sushi', facts({ assetCount: 1, placedCount: 0 })))!.id).toBe('place');
  });
});

describe('仕上げ', () => {
  it('何もしていない（測っている途中）', () => {
    expect(view(tasksFor('shiage', facts()))).toEqual([
      'now 離れて見て、読めるか確認する',
      `todo チェック項目を確認する | ${CHECKING}`,
      'todo ホストが保存すると完成です',
    ]);
  });

  it('通らないチェックがあれば「あと2件」', () => {
    const ts = tasksFor('shiage', facts({ distanceUsed: true, checksLeft: 2 }));
    expect(view(ts)[1]).toBe('now チェック項目を確認する | あと2件');
    expect(guideNow(ts)).toBe('checks');
  });

  it('ホスト: 行は文だけ。「完成にする」はパネルの下の主ボタン（finish）を光らせる。PDF は完成のカード', () => {
    const a = tasksFor('shiage', facts({ isHost: true, distanceUsed: true, checksLeft: 0 }));
    expect(view(a)[2]).toBe('now 保存して完成にする');
    expect(a[2]!.action).toBeUndefined();
    expect(a[2]!.guide).toBe('finish');
    expect(guideNow(a)).toBe('finish');
    const b = tasksFor('shiage', facts({ isHost: true, distanceUsed: true, checksLeft: 0, locked: true }));
    expect(b[2]!.state).toBe('done');
    expect(b[2]!.action).toBeUndefined();
    expect(stepDone(b)).toBe(true);
  });

  it('メンバーの「ホストが保存すると完成です」は待つ行', () => {
    const ts = tasksFor('shiage', facts({ distanceUsed: true, checksLeft: 0 }));
    expect(nowTask(ts)!.id).toBe('finish');
    expect(nowTask(ts)!.wait).toBe(true);
    expect(guideNow(ts)).toBeNull();
  });

  it('メンバー: ロックされたら完成', () => {
    expect(stepDone(tasksFor('shiage', facts({ distanceUsed: true, checksLeft: 0, locked: true })))).toBe(true);
  });
});

describe('どのステップ・どの立場・どの場面でも守ること', () => {
  // 事実の組み合わせを広く作る
  const variants: Partial<GuideFacts>[] = [
    {},
    { me: null },
    { pcCount: 0, othersCount: 0 },
    { hostLinkCopied: true, othersCount: 2, packLoaded: true, myTitleVote: 'toi', titleDecided: true, myOrientationVote: 'landscape', overflowY: 50 },
    { orientationDecided: true, overflowY: -10, themePreviewed: true, myStyleLike: true, assetCount: 3, distanceUsed: true, checksLeft: 3 },
    {
      hostLinkCopied: true, othersCount: 4, packLoaded: true, phoneJoined: true, titlesSeen: ['toi', 'ketsuron', 'katari'], myTitleVote: 'toi', titleDecided: true,
      myOrientationVote: 'portrait', orientationDecided: true, overflowY: 0, blocksMoved: true, themePreviewed: true, myStyleLike: true, styleApplied: true,
      partsOpened: true, themeAsked: true, assetCount: 2, placedCount: 1, namesChosen: true, distanceUsed: true, checksLeft: 0, locked: true,
    },
  ];
  for (const step of ALL_STEPS) {
    for (const isHost of [false, true]) {
      it(`${step} / ${isHost ? 'ホスト' : 'メンバー'}`, () => {
        for (const v of variants) {
          const ts = tasksFor(step, facts({ step, isHost, ...v }));
          expect(ts.length).toBeGreaterThanOrEqual(2);
          expect(ts.length).toBeLessThanOrEqual(5);
          // 任意の行は、どのステップでも 1 行まで（「いまやること」がパネルをふさがないように）
          expect(ts.filter((t) => t.optional).length).toBeLessThanOrEqual(1);
          // 「いま」は 0 個か 1 個
          const nows = ts.filter((t) => t.state === 'now');
          expect(nows.length).toBeLessThanOrEqual(1);
          // 任意の行は「いま」にならない
          expect(ts.some((t) => t.optional && t.state === 'now')).toBe(false);
          // 「いま」は、上から見て最初の、できていない必須の行
          const firstOpen = ts.find((t) => !t.optional && t.state !== 'done');
          expect(nowTask(ts)).toBe(firstOpen ?? null);
          // 必須が全部できたら「いま」は無い。できていなければ必ず 1 つある
          expect(stepDone(ts)).toBe(nows.length === 0);
          // id は重ならない
          expect(new Set(ts.map((t) => t.id)).size).toBe(ts.length);
          // 立場に合わない行は出さない
          expect(ts.some((t) => t.who === (isHost ? 'member' : 'host'))).toBe(false);
        }
      });
    }
  }
});

describe('文の決まり', () => {
  const texts = (): string[] => {
    const out: string[] = [];
    const pool: Partial<GuideFacts>[] = [
      {},
      { overflowY: 10, checksLeft: 2, assetCount: 3, titlePreviewed: true, titlesSeen: ['toi', 'katari'], topStyles: [{ id: 'x', label: 'ミント', count: 3 }] },
      { overflowY: -1, checksLeft: 0, locked: true },
    ];
    for (const step of ALL_STEPS)
      for (const isHost of [false, true])
        for (const v of pool)
          for (const t of tasksFor(step, facts({ step, isHost, ...v }))) {
            out.push(t.text);
            if (t.sub) out.push(t.sub);
            for (const a of t.action ?? []) out.push(a.label);
          }
    for (const s of STEPS) out.push(s.name, s.heading, s.line, s.who ?? '');
    return out.filter(Boolean);
  };

  it('使わない言葉が、作った文のどこにも無い', () => {
    for (const s of texts()) for (const bad of ['組', '組員', 'ミッション', '題目', 'ふんいき', 'AI', '生成']) expect(s, s).not.toContain(bad);
  });

  it('数字と英字は半角。数字の前後に空白を入れない', () => {
    for (const s of texts()) {
      expect(s, s).not.toMatch(/[０-９Ａ-Ｚａ-ｚ]/);
      expect(s, s).not.toMatch(/[ \u3000]\d|\d[ \u3000]/);
      // 「！」は祝うときだけ（案内には使わない）
      expect(s, s).not.toMatch(/[!！]/);
    }
  });

  it('案内の文は設計のとおり（1 字もちがわない）', () => {
    // 案内の設計 3 章の行の文。ここにある文だけが行の文に出る
    const SPEC = new Set([
      '名前とアイコンを決める', 'メンバーがそろうのを待つ', 'スマホをカメラとしてつなげます',
      '本番の文章を読み込めます', 'ホスト用リンクを保存する', '招待リンクをメンバーに送る', 'そろったら「始める」',
      '3つのタイトル案を見比べる', 'いちばん良いと思う案に投票する', 'ホストがタイトルを決定します', '投票がそろったら、タイトルを決定する',
      '横向き・縦向きを見比べて投票する', 'ホストが向きを決定します', '向きを決定する', '用紙に収まっているか確認する', 'ブロックはドラッグで入れ替えられます',
      'スタイルを選んで、ポスターで確認する', '気に入ったものに♡をつける', '決まったら「全員に反映」', '色・フォントや、部分ごとの調整もできます',
      'イラストを用意する', 'イラスト一覧からドラッグして、ポスターに置く', '協力者の呼び方を選べます',
      '離れて見て、読めるか確認する', 'チェック項目を確認する', 'ホストが保存すると完成です', '保存して完成にする',
    ]);
    const used = new Set<string>();
    for (const step of ALL_STEPS) for (const isHost of [false, true]) for (const t of tasksFor(step, facts({ step, isHost }))) used.add(t.text);
    expect([...used].filter((t) => !SPEC.has(t))).toEqual([]);
    expect([...SPEC].filter((t) => !used.has(t))).toEqual([]);
  });

  it('添え書きの形', () => {
    const f = facts({ pcCount: 5, titleVotedPc: 3, styleLikedPc: 3, assetCount: 4, checksLeft: 2 });
    expect(tasksFor('daimoku', f)[1]!.sub).toBe('3/5人が投票済み');
    expect(tasksFor('funiki', f)[1]!.sub).toBe('3/5人が♡をつけました');
    expect(tasksFor('sushi', f)[0]!.sub).toBe('いま4個');
    expect(tasksFor('lobby', facts({ pcCount: 3 }))[1]!.sub).toBe('いま3人が参加中');
    // 数える PC のメンバーがいなければ「0/0人」を出さない
    expect(tasksFor('daimoku', facts({ pcCount: 0 }))[1]!.sub).toBeUndefined();
    // 分子が分母をこえない（数えるタイミングがずれても「6/5人」を出さない）
    expect(tasksFor('daimoku', facts({ pcCount: 5, titleVotedPc: 6 }))[1]!.sub).toBe('5/5人が投票済み');
  });
});

describe('向きのカードの見こみ', () => {
  it('段階に合わせた文。入りきらなければ主ボタンの色にしない', () => {
    expect(orientationOutlook({ typeScale: 1, fits: true }, 1)).toEqual({ text: '文字サイズ：標準', ok: true, steps: 0 });
    expect(orientationOutlook({ typeScale: 0.95, fits: true }, 1)).toEqual({ text: '文字が1段階小さくなります', ok: true, steps: 1 });
    expect(orientationOutlook({ typeScale: 0.85, fits: true }, 1)?.text).toBe('文字がかなり小さくなります（読みにくくなります）');
    expect(orientationOutlook({ typeScale: 0.85, fits: false }, 1)).toEqual({ text: '文章が入りきりません', ok: false, steps: null });
    expect(orientationOutlook(null, 1)).toBeNull();
    expect(orientationOutlook({ typeScale: Number.NaN, fits: true }, 1)).toBeNull();
    // いまより大きくできる答えでも「標準」
    expect(orientationOutlook({ typeScale: 1.05, fits: true }, 1)?.text).toBe('文字サイズ：標準');
  });
});
