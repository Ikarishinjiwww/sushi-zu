/**
 * ステップ 2「タイトル」。
 *   見出し → だれが決めるか →「いまやること」→ 3 つの案のカード（選ぶと自分だけにプレビュー・投票）
 *   ホストには、下に「『◯◯』に決定」（票の多い案があらかじめ選ばれている。プレビュー中の案があれば、それ）。
 *
 * 「決まった」は、案内と同じ読み方（src/app/guide/facts.ts）だけを使う。ここで別の読み方をしない
 * （パネルと「いまやること」とお祝いがずれないように）。
 */
import { useComputed } from '@preact/signals';
import { useEffect, useState } from 'preact/hooks';
import type { PanelComponent } from '../../../contracts/app.ts';
import type { TitleVariant, TitleVariantId } from '../../../contracts/content.ts';
import type { SushiAvatar } from '../../../contracts/room.ts';
import { packFor } from '../../../content/index.ts';
import { ensureFonts, fontStack, nearestWeight } from '../../../poster/index.ts';
import { Button, Dialog, Icon, PanelSection, PanelShell, VoteCard, cx } from '../../../ui/index.ts';
import type { AppContextX } from '../../context.ts';
import { guideFor, isTitleDecided } from '../../guide/index.ts';
import { useLowScreen } from '../../parts/lowScreen.ts';
import { decideHooks, markVoteTrial } from '../../guide/voteTrial.ts';
import { decidedName } from '../../room/events.ts';
import { OWN_TITLE_LABEL, OWN_TITLE_PATH } from '../../../contracts/edits.ts';
import { blockedText, saveError } from '../../text/open.ts';
import d from './daimoku.module.css';


export function useTitleVotes(ctx: AppContextX) {
  const { store } = ctx;
  return useComputed(() => {
    const votes = store.votes.value.title ?? {};
    const members = store.members.value;
    const byId: Record<string, { kind: SushiAvatar; name: string }[]> = {};
    for (const m of members) {
      const v = votes[m.uid];
      if (typeof v !== 'string') continue;
      (byId[v] ??= []).push({ kind: m.avatar, name: m.name });
    }
    const mine = votes[store.uid];
    return { byId, mine: typeof mine === 'string' ? mine : null, total: members.length };
  }).value;
}

/** 決まったタイトル案の id（決まっていなければ null）。読み方は案内と同じ（facts.ts の isTitleDecided） */
export function useDecided(ctx: AppContextX): TitleVariantId | null {
  return useComputed(() => (isTitleDecided(ctx) ? ctx.store.design.value.titleVariant : null)).value;
}

/**
 * ホストが「決定」で選ぶ案: プレビュー中の案 → 票のいちばん多い案（同数なら、いまポスターに出ている案を先に、次に内容の順）→ いまの案。
 * 票の多い案があらかじめ選ばれていて、ほかの案にしたいときは、その案を押して（プレビューして）から決定する。
 */
export function decideTarget(
  variants: readonly { id: string }[],
  votes: Readonly<Record<string, readonly unknown[]>>,
  trying: string | null,
  current: string,
): string | null {
  if (trying && variants.some((v) => v.id === trying)) return trying;
  let best: string | null = null;
  let bestN = 0;
  const order = [...variants].sort((a, b) => (a.id === current ? -1 : b.id === current ? 1 : 0));
  for (const v of order) {
    const n = votes[v.id]?.length ?? 0;
    if (n > bestN) {
      best = v.id;
      bestN = n;
    }
  }
  if (best) return best;
  return variants.some((v) => v.id === current) ? current : (variants[0]?.id ?? null);
}

export function TitleSample({ ctx, variant, small }: { ctx: AppContextX; variant: TitleVariant; small?: boolean }) {
  const theme = ctx.store.design.value.theme;
  const font = theme.fonts.title;
  useEffect(() => {
    void ensureFonts([font]);
  }, [font]);
  const lines = variant.h1.filter((l) => l.trim());
  return (
    <span
      class={d.titleSample}
      style={{
        fontFamily: fontStack(font),
        fontWeight: nearestWeight(font, theme.titleWeight),
        fontSize: small ? (variant.h1Scale > 1.2 ? '16px' : '14.5px') : variant.h1Scale > 1.2 ? '18px' : '16px',
      }}
      data-testid="title-sample"
    >
      {lines.length > 0 ? lines.map((l) => <span class={d.titleLine}>{l}</span>) : <span class={d.titleLine}>{variant.label}</span>}
    </span>
  );
}

const Daimoku: PanelComponent = ({ ctx: c }) => {
  const ctx = c as AppContextX;
  const { store } = ctx;
  // 向きごとにタイトルを持つ内容包がありうるので、いまの向きの内容から読む
  const pack = packFor(ctx.packs.pack.value, store.design.value.orientation);
  const variants = pack.blocks.title.variants;
  const isHost = store.isHost.value;
  const { byId, mine, total } = useTitleVotes(ctx);
  const decided = useDecided(ctx);
  const tryingId = ctx.trying.value?.patch.titleVariant ?? null;
  const current = store.design.value.titleVariant;
  const anyVotes = Object.keys(byId).length > 0;
  const canEdit = store.canEdit.value;
  // 低い画面では、カードを小さい形にして 3 枚を見えるように
  const low = useLowScreen();
  const nowGuide = guideFor(ctx).now.value?.guide ?? null;
  // ホストが最後に押した案（プレビューをやめたあとも、決定の相手として覚えておく）
  const [picked, setPicked] = useState<string | null>(null);

  // 文を直す・自分たちの案（11-4）。決定のあとも、言い回しは直せる
  const edits = store.textEdits.value;
  const editedIds = new Set(Object.values(edits).map((e) => /^title\/(\w+)\/(?:h1|sub|lead)$/.exec(e.path)?.[1]));
  const textNo = blockedText(store.textBlocked.value);
  const [removing, setRemoving] = useState(false);
  const removeOwn = async () => {
    setRemoving(false);
    const r = await store.setTexts([{ path: OWN_TITLE_PATH, value: null }], ctx.basePack.peek());
    if (!r.ok) ctx.toast({ text: saveError(r), tone: 'warn' });
  };

  const tryOut = (v: TitleVariant) => {
    setPicked(v.id);
    // いまポスターに出ている案・プレビュー中の案をもう一度押したら、プレビューをやめる
    if (tryingId === v.id || v.id === current) {
      ctx.stopTrying();
      return;
    }
    // 帯の主ボタンは、メンバー「この案に投票」・ホスト「この案に決定」（タイトルは投票とホストの決定だけで決まる）
    ctx.tryOut({ label: `タイトル「${v.label}」`, patch: { titleVariant: v.id }, apply: markVoteTrial(() => decideHooks.title?.(v.id), { kind: 'title', value: v.id }) });
  };

  const targetId = decideTarget(variants, byId, tryingId ?? picked, current);
  const target = variants.find((v) => v.id === targetId) ?? null;

  const decideId = (id: string) => {
    const v = variants.find((x) => x.id === id);
    if (!v || !store.isHost.peek()) return;
    ctx.stopTrying();
    // 先にポスターを決めた案にしてから、決定を記録する（store.decide はデザインを変えない）
    store.setTitleVariant(v.id);
    store.decide('title', v.id);
    // 「タイトルが決まりました」のお祝いと、古いルームの読み方のための印
    store.saveSnapshot(decidedName(v.label), true);
  };
  const decide = () => {
    if (!target || !isHost) return;
    decideId(target.id);
  };
  // プレビューの帯の「この案に決定」（ホスト）も、同じ決め方で
  useEffect(() => {
    decideHooks.title = decideId;
    return () => {
      if (decideHooks.title === decideId) decideHooks.title = undefined;
    };
  });

  // プレビュー中は、帯の〔この案に決定〕だけ（同じ働きのボタンを 2 つ並べない）
  const foot = !isHost || tryingId ? undefined : decided ? (
    <p class={d.decidedLine} data-testid="title-decided-line">
      <span class={d.decidedMark} aria-hidden="true">
        <Icon name="check" size={12} stroke={3.4} />
      </span>
      タイトルが決まりました
    </p>
  ) : target ? (
    <Button
      variant={nowGuide === 'decide-title' ? 'primary' : 'plain'}
      size="lg"
      block
      disabled={!canEdit}
      onClick={decide}
      data-guide="decide-title"
      data-testid="decide-title"
    >
      「{target.label}」に決定
    </Button>
  ) : undefined;

  return (
    <PanelShell
      mission="daimoku"
      title="タイトル"
      primary={foot}
      data-testid="panel-daimoku"
    >
      <PanelSection>
        <div class={d.list} data-guide="title-cards">
          {variants.map((v) => {
            const isDecided = decided === v.id;
            return (
              <div
                class={d.item}
                data-variant={v.id}
                data-current={v.id === current ? 'true' : undefined}
                data-target={isHost && !decided && v.id === targetId ? 'true' : undefined}
                data-decided={isDecided ? 'true' : undefined}
                key={v.id}
              >
                <VoteCard
                  kind={v.label}
                  preview={<TitleSample ctx={ctx} variant={v} small={low} />}
                  // 3 枚を並べて見比べられるように、いつも小さい形（票の数とボタンを 1 段に）
                  compact
                  voters={byId[v.id] ?? []}
                  total={total}
                  voted={mine === v.id}
                  onVote={() => {
                    // 「投票済み」をもう一度押すと取り消す（黙って取り消さない）
                    if (mine === v.id) {
                      store.vote('title', null);
                      ctx.toast({ text: '投票を取り消しました', tone: 'info', ttl: 3000 });
                    } else store.vote('title', v.id);
                  }}
                  onTry={() => tryOut(v)}
                  trying={tryingId === v.id}
                  decided={isDecided}
                  voteClosed={!!decided}
                />
                <span class={d.tools}>
                  <button type="button" class={d.tool} disabled={!!textNo} title={textNo ?? undefined} aria-label={`「${v.label}」の文を直す`} onClick={() => ctx.openText('title', v.id)} data-testid="title-edit">
                    文を直す
                  </button>
                  {v.id === 'jibun' && (!isDecided || isHost) && (
                    <button type="button" class={d.tool} disabled={!!textNo} aria-label={`「${v.label}」を削除`} onClick={() => setRemoving(true)} data-testid="title-own-remove">
                      削除
                    </button>
                  )}
                  {editedIds.has(v.id) && <span class={d.edited}>変更あり</span>}
                </span>
                {/* 札の言い方は、どのステップも同じ: 全員のポスターに出ている =「適用中」、自分だけ見ている =「プレビュー中」、決まった =「決定」（左上の札） */}
                {!isDecided && tryingId === v.id ? (
                  <span class={cx(d.onSheet, d.onSheetTry)}>プレビュー中</span>
                ) : v.id === current && !isDecided ? (
                  <span class={d.onSheet}>適用中</span>
                ) : null}
              </div>
            );
          })}
          {!store.hasOwnTitle.value && (
            <div class={d.own} data-testid="title-own">
              <span>どれも選ばない</span>
              <Button size="sm" variant="plain" disabled={!!textNo} onClick={() => ctx.openText('title', 'jibun')} data-testid="title-own-write">
                自分たちの案を書く
              </Button>
            </div>
          )}
        </div>
        {textNo && (
          <p class={d.redecide} data-testid="title-text-off">
            {textNo}
          </p>
        )}
        {/* 決めたあとも、案をクリック → 帯の〔この案に決定〕で決め直せる（変えられるのはホストだけなので、メンバーには出さない） */}
        {isHost && decided && !tryingId && (
          <p class={d.redecide} data-testid="title-redecide">
            決定後も、ほかの案をクリックして変更できます
          </p>
        )}
        {isHost && anyVotes && !decided && (
          <Button size="sm" variant="quiet" icon="close" class={d.clear} onClick={() => store.clearVotes('title')} data-testid="clear-votes">
            投票をリセット
          </Button>
        )}
      </PanelSection>
      <Dialog
        open={removing}
        onClose={() => setRemoving(false)}
        title={`「${OWN_TITLE_LABEL}」を削除しますか？`}
        text="この案への投票も取り消されます"
        actions={
          <>
            <Button variant="quiet" onClick={() => setRemoving(false)}>
              キャンセル
            </Button>
            <Button variant="danger" icon="close" onClick={() => void removeOwn()} data-testid="title-own-remove-ok">
              削除
            </Button>
          </>
        }
      />
    </PanelShell>
  );
};

export default Daimoku;
