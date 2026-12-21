/**
 * ミッション 1「題目」。3 つの題目を、いまのふんいきの題目の書体で見せる。
 * 押すと自分のポスターだけで見くらべられる（ためす）。1 人 1 票。進行役が「これに決める」。
 */
import { useComputed } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import type { PanelComponent } from '../../../contracts/app.ts';
import type { TitleVariant, TitleVariantId } from '../../../contracts/content.ts';
import type { SushiAvatar } from '../../../contracts/room.ts';
import { ensureFonts, fontStack, nearestWeight } from '../../../poster/index.ts';
import { Button, Icon, PanelSection, PanelShell, VoteCard } from '../../../ui/index.ts';
import type { AppContextX } from '../../context.ts';
import { decidedName, latestDecision } from '../../room/events.ts';
import { useLowScreen } from '../../parts/lowScreen.ts';
import s from '../../app.module.css';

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

export function useDecided(ctx: AppContextX): TitleVariantId | null {
  const { store } = ctx;
  return useComputed(() => {
    const d = latestDecision(store.snapshots.value, store.meta.value?.hostUid);
    if (!d) return null;
    const v = ctx.packs.pack.value.blocks.title.variants.find((x) => x.label === d.label);
    return v && v.id === store.design.value.titleVariant ? v.id : null;
  }).value;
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
      class={s.titleSample}
      style={{
        fontFamily: fontStack(font),
        fontWeight: nearestWeight(font, theme.titleWeight),
        fontSize: small ? (variant.h1Scale > 1.2 ? '17px' : '15px') : variant.h1Scale > 1.2 ? '19px' : '16px',
      }}
      data-testid="title-sample"
    >
      {lines.length > 0 ? lines.map((l) => <span class={s.titleLine}>{l}</span>) : <span class={s.titleLine}>{variant.label}</span>}
    </span>
  );
}

function dummyNote(low: boolean) {
  return (
    <PanelSection>
      <p class={s.softNote} data-testid="dummy-note">
        <Icon name="sheet" size={16} />
        {low ? 'いまは ためし用のことばの題目' : 'いまは ためし用のことば。本当の文字を読みこむと、本当の題目が出る'}
      </p>
    </PanelSection>
  );
}

const Daimoku: PanelComponent = ({ ctx: c }) => {
  const ctx = c as AppContextX;
  const { store } = ctx;
  const pack = ctx.packs.pack.value;
  const variants = pack.blocks.title.variants;
  const isHost = store.isHost.value;
  const { byId, mine, total } = useTitleVotes(ctx);
  const decided = useDecided(ctx);
  const tryingId = ctx.trying.value?.patch.titleVariant ?? null;
  const current = store.design.value.titleVariant;
  const anyVotes = Object.keys(byId).length > 0;
  // 低い画面では、札を小さい形にして 3 枚を見えるように
  const low = useLowScreen();

  const tryOut = (v: TitleVariant) => {
    if (tryingId === v.id) {
      ctx.stopTrying();
      return;
    }
    if (v.id === current) {
      // いま当たっているものは、ためすまでもない
      ctx.stopTrying();
      return;
    }
    ctx.tryOut({ label: `題目「${v.label}」`, patch: { titleVariant: v.id }, apply: () => store.setTitleVariant(v.id) });
  };

  const decide = (v: TitleVariant) => {
    ctx.stopTrying();
    store.setTitleVariant(v.id);
    store.saveSnapshot(decidedName(v.label), true);
  };

  return (
    <PanelShell
      mission="daimoku"
      title="題目を 1 つ選ぶ"
      goal="押すとポスターで見くらべられる。1 人 1 票"
      primary={
        isHost && anyVotes ? (
          <Button variant="quiet" block icon="close" onClick={() => store.clearVotes('title')} data-testid="clear-votes">
            票をけす
          </Button>
        ) : undefined
      }
      primaryNote={isHost ? '決めるのは進行役。票を見て「これに決める」' : undefined}
      data-testid="panel-daimoku"
    >
      {pack.kind === 'dummy' && !low && dummyNote(low)}
      <PanelSection>
        <div class={s.voteList}>
          {variants.map((v) => (
            <div class={s.voteItem} data-variant={v.id} data-current={v.id === current ? 'true' : undefined}>
              <VoteCard
                kind={v.label}
                preview={<TitleSample ctx={ctx} variant={v} small={low} />}
                compact={low}
                voters={byId[v.id] ?? []}
                total={total}
                voted={mine === v.id}
                onVote={() => store.vote('title', mine === v.id ? null : v.id)}
                onTry={() => tryOut(v)}
                trying={tryingId === v.id}
                onDecide={isHost ? () => decide(v) : undefined}
                decided={decided === v.id}
              />
              {v.id === current && decided !== v.id && <span class={s.nowOnSheet}>いまポスターに出ている</span>}
            </div>
          ))}
        </div>
      </PanelSection>
      {/* 低い画面では、ためし用のことばの知らせを 3 枚の札のあとに置く（主役は 3 つを見くらべること。札を先に見せる） */}
      {pack.kind === 'dummy' && low && dummyNote(low)}
    </PanelShell>
  );
};

export default Daimoku;
