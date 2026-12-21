/**
 * ミッション 5「しあげ」。はなれて見る・チェック・のこす・（進行役は）鍵をかける・PDF にする。
 */
import { useComputed } from '@preact/signals';
import { useEffect, useState } from 'preact/hooks';
import type { PanelComponent } from '../../../contracts/app.ts';
import type { ViewDistance } from '../../../contracts/poster.ts';
import type { Snapshot } from '../../../contracts/room.ts';
import { Avatar, Button, Dialog, Icon, IconButton, PanelSection, PanelShell, Segmented, Switch, TextField, countChars } from '../../../ui/index.ts';
import type { AppContextX } from '../../context.ts';
import { latestDecision } from '../../room/events.ts';
import { ProjectControls } from '../../shared/ProjectControls.tsx';
import { PdfButton } from '../../print/index.tsx';
import { defaultSnapshotName, evaluateChecks, timeLabel, type CheckRow } from './checks.ts';
import { planFor, planKey, plannedFor } from '../narabe/plan.ts';
import { useLowScreen } from '../../parts/lowScreen.ts';
import s from './shiage.module.css';

const DISTANCES: { value: ViewDistance; label: string; text: string }[] = [
  { value: 'fit', label: 'ふつう', text: '紙ぜんたいを画面に収めて見る' },
  { value: '3m', label: '3m', text: '会場を通りすぎる人の目。題目と図がぱっと分かるか' },
  { value: '1.5m', label: '1.5m', text: '前に立った人の目。本文がらくに読めるか' },
  { value: 'actual', label: '実寸', text: '紙と同じ大きさ。細かいところを近くで確かめる' },
];

function useTitleDecided(ctx: AppContextX): boolean {
  const { store } = ctx;
  return useComputed(() => {
    const d = latestDecision(store.snapshots.value, store.meta.value?.hostUid);
    if (!d) return false;
    const v = ctx.packs.pack.value.blocks.title.variants.find((x) => x.label === d.label);
    // 決めた題目がいまのポスターに出ている（ほかの題目にためし・当てし直していない）
    return !v || v.id === store.design.value.titleVariant;
  }).value;
}

/** はみ出しているとき、「ならべる」の〔紙におさめる〕で直せるか（ならべるのパネルと同じ答えを使う） */
function useFitPlanKind(ctx: AppContextX): 'fits' | 'options' | null {
  const d = ctx.store.design.value;
  const m = ctx.metrics.value;
  const over = !!m && m.fontsReady && m.overflowY > 0 && !ctx.trying.value;
  const key = planKey(d);
  const [got, setGot] = useState<{ key: string; kind: 'fits' | 'options' } | null>(null);
  useEffect(() => {
    if (!over) return;
    let alive = true;
    const t = setTimeout(() => {
      void planFor(ctx, ctx.store.design.peek()).then((p) => {
        if (alive && p && planKey(ctx.store.design.peek()) === key) setGot({ key, kind: p.fits ? 'fits' : 'options' });
      });
    }, 400);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [over, key, ctx.probe.value]);
  if (!over) return null;
  const cached = plannedFor(ctx, d);
  if (cached) return cached.fits ? 'fits' : 'options';
  return got?.key === key ? got.kind : null;
}

const Shiage: PanelComponent = ({ ctx: c }) => {
  const ctx = c as AppContextX;
  const { store } = ctx;
  const isHost = store.isHost.value;

  useEffect(() => {
    ctx.tool.value = 'view';
  }, [ctx]);

  const decided = useTitleDecided(ctx);
  const low = useLowScreen();
  const fitPlan = useFitPlanKind(ctx);
  const rows = evaluateChecks({ metrics: ctx.metrics.value, source: ctx.packs.source.value, titleDecided: decided, fitPlan });
  const problems = rows.filter((r) => r.state === 'warn' && r.id !== 'realText').map((r) => `${r.main}: ${r.sub}`);

  return (
    <PanelShell
      mission="shiage"
      title="はなれて見て、のこす"
      goal="会場で見る人の目で確かめて、のこす"
      primary={<PdfButton ctx={ctx} problems={problems} variant={isHost ? 'primary' : 'plain'} />}
      primaryNote={isHost ? 'A0 の紙 1 枚の PDF になる' : 'このパソコンの文字で PDF になる'}
      data-testid="panel-shiage"
    >
      {/* 低い画面では、確かめの表を先に（スクロールしなくても見えるように） */}
      {low ? <ChecksSection ctx={ctx} rows={rows} /> : <DistanceSection ctx={ctx} />}
      {low ? <DistanceSection ctx={ctx} /> : <ChecksSection ctx={ctx} rows={rows} />}
      <SaveSection ctx={ctx} />
      {isHost && <HostSection ctx={ctx} />}
      <FileSection ctx={ctx} />
    </PanelShell>
  );
};

function DistanceSection({ ctx }: { ctx: AppContextX }) {
  const d = ctx.distance.value;
  const cur = DISTANCES.find((x) => x.value === d) ?? DISTANCES[0]!;
  return (
    <PanelSection title="はなれて見る">
      <Segmented<ViewDistance>
        block
        label="見る距離"
        value={d}
        onChange={(v) => {
          ctx.distance.value = v;
          if (v === 'fit') ctx.editor.peek()?.fit();
        }}
        options={DISTANCES.map((x) => ({ value: x.value, label: x.label }))}
      />
      <p class={s.line} data-testid="distance-note">
        {cur.text}
        {d !== 'fit' && <span class={s.quiet}>（画面の大きさで変わる。だいたいの見え方）</span>}
      </p>
    </PanelSection>
  );
}

function ChecksSection({ ctx, rows }: { ctx: AppContextX; rows: CheckRow[] }) {
  const trying = ctx.trying.value;
  const warn = rows.filter((r) => r.state === 'warn').length;
  return (
    <PanelSection title="チェック" note={warn === 0 && rows.every((r) => r.state === 'ok') ? 'ぜんぶ よい' : undefined}>
      {trying && (
        <p class={s.tryNote} data-testid="checks-trying">
          <Icon name="eye" size={15} />
          いまは、ためし中の「{trying.label}」で見ている
        </p>
      )}
      <ul class={s.checks} data-testid="checks">
        {rows.map((r) => (
          <li class={s.check} data-state={r.state} data-check={r.id}>
            <span class={s.mark} aria-hidden="true">
              {r.state === 'ok' ? <Icon name="check" size={14} stroke={3} /> : r.state === 'warn' ? '!' : '…'}
            </span>
            <span class={s.text}>
              <span class={s.main}>
                {r.main}
                <span class="ui-visually-hidden">{r.state === 'ok' ? '（できている）' : r.state === 'warn' ? '（直すとよい）' : '（測っている）'}</span>
              </span>
              <span class={s.sub}>{r.sub}</span>
              {r.state === 'warn' && (
                <button type="button" class={s.fix} onClick={() => (ctx.panel.value = r.panel)} data-testid={`fix-${r.id}`}>
                  {r.go}
                  <Icon name="chevronRight" size={14} />
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </PanelSection>
  );
}

function SaveSection({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  const [name, setName] = useState(() => defaultSnapshotName(new Date()));
  const [touched, setTouched] = useState(false);
  const [restore, setRestore] = useState<Snapshot | null>(null);
  const [remove, setRemove] = useState<Snapshot | null>(null);
  const snaps = store.snapshots.value;
  const members = store.members.value;
  const isHost = store.isHost.value;
  const canEdit = store.canEdit.value;
  const n = countChars(name.trim());
  const ok = n > 0 && n <= 12;

  // さわっていなければ、時刻に合わせて名前を新しくする
  useEffect(() => {
    if (touched) return;
    const t = setInterval(() => setName(defaultSnapshotName(new Date())), 20_000);
    return () => clearInterval(t);
  }, [touched]);

  const save = () => {
    if (!ok) return;
    store.saveSnapshot(name.trim());
    setTouched(false);
    setName(defaultSnapshotName(new Date()));
  };
  const now = store.now();
  return (
    <PanelSection title="のこす" note={snaps.length > 0 ? `${snaps.length} こ` : undefined}>
      <div class={s.saveRow} data-testid="snap-form">
        <TextField
          label="名前"
          value={name}
          onInput={(v) => {
            setTouched(true);
            setName(v);
          }}
          max={12}
          onEnter={save}
          enterKeyHint="done"
          class={s.saveField}
          data-testid="snap-name"
        />
        <Button variant="plain" icon="save" onClick={save} disabled={!ok} data-testid="snap-save">
          のこす
        </Button>
      </div>
      {snaps.length === 0 ? (
        <p class={s.line}>のこすと、あとで いつでもこの形にもどせる</p>
      ) : (
        <ul class={s.snaps} data-testid="snaps">
          {snaps.map((sn) => {
            const m = members.find((x) => x.uid === sn.by);
            const mine = sn.by === store.uid;
            return (
              <li class={s.snap} data-auto={sn.auto ? 'true' : undefined} data-snap={sn.id}>
                <span class={s.snapWho}>{m ? <Avatar kind={m.avatar} name={m.name} size={26} /> : <span class={s.snapDot} />}</span>
                <span class={s.snapText}>
                  <span class={s.snapName}>{sn.name}</span>
                  <span class={s.snapMeta}>
                    {timeLabel(sn.at, now)}
                    {m ? `・${mine ? 'あなた' : m.name}` : ''}
                    {sn.auto ? '・自動' : ''}
                  </span>
                </span>
                <Button size="sm" variant="quiet" onClick={() => setRestore(sn)} disabled={!canEdit} data-testid="snap-restore">
                  これにもどす
                </Button>
                {(mine || isHost) && <IconButton icon="close" label={`「${sn.name}」を消す`} onClick={() => setRemove(sn)} disabled={!canEdit} data-testid="snap-remove" />}
              </li>
            );
          })}
        </ul>
      )}
      <Dialog
        open={!!restore}
        onClose={() => setRestore(null)}
        title={restore ? `「${restore.name}」にもどす？` : ''}
        text="みんなのポスターが、のこしたときの形になる。もどしたあとでも、上の「もどす」で今の形にもどせる"
        actions={
          <>
            <Button variant="quiet" onClick={() => setRestore(null)}>
              やめる
            </Button>
            <Button
              variant="primary"
              icon="undo"
              onClick={() => {
                if (restore) store.restoreSnapshot(restore.id);
                setRestore(null);
              }}
              data-testid="snap-restore-go"
            >
              もどす
            </Button>
          </>
        }
      />
      <Dialog
        open={!!remove}
        onClose={() => setRemove(null)}
        title={remove ? `「${remove.name}」を消す？` : ''}
        text="のこした形が消える。ポスターは変わらない"
        actions={
          <>
            <Button variant="quiet" onClick={() => setRemove(null)}>
              やめる
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (remove) store.removeSnapshot(remove.id);
                setRemove(null);
              }}
              data-testid="snap-remove-go"
            >
              消す
            </Button>
          </>
        }
      />
    </PanelSection>
  );
}

function HostSection({ ctx }: { ctx: AppContextX }) {
  const locked = !!ctx.store.meta.value?.locked;
  return (
    <PanelSection title="進行役だけ">
      <Switch label="鍵をかける" hint="進行役のほかは、見るだけになる。PDF にする前に" checked={locked} onChange={(v) => ctx.store.setLocked(v)} data-testid="shiage-lock" />
    </PanelSection>
  );
}

function FileSection({ ctx }: { ctx: AppContextX }) {
  // 作品をまるごと（絵ごと）ファイルにのこす・ひらく。処理は進行役の道具と共通（src/app/shared/project.ts）
  return (
    <div class={s.files}>
      <ProjectControls ctx={ctx} testid="shiage-project" linkClass={s.link} />
    </div>
  );
}

export default Shiage;
