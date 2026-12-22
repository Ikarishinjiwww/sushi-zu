/**
 * 「仕上げ」のタブ。
 *   見出しと 1 行 → 気をつける点（あるときだけ）→ 保存したデザイン → 色覚シミュレーション
 *   （完成したら、いちばん上に）記念の画像・最初のデザインと比べる
 *   下に固定: ホストの「完成にする」（保存 + ロック）→ 完成したら「PDFを作成」
 */
import { useComputed } from '@preact/signals';
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { PanelComponent } from '../../../contracts/app.ts';
import { normalizeDesign } from '../../../contracts/design.ts';
import type { DesignState } from '../../../contracts/design.ts';
import type { Snapshot } from '../../../contracts/room.ts';
import { rasterize, thumbUrl } from '../../../poster/index.ts';
import { Avatar, Button, Dialog, Icon, IconButton, PanelSection, PanelShell, Segmented, Spinner, TextField, countChars, flashGuide, sushiSrc } from '../../../ui/index.ts';
import { useThumb } from '../../ask/preview.tsx';
import type { AppContextX } from '../../context.ts';
import { isTitleDecided } from '../../guide/facts.ts';
import { FINISH_NAME } from '../../room/events.ts';
import { snapshotName } from '../../room/legacy.ts';
import { ProjectControls } from '../../shared/ProjectControls.tsx';
import { PdfButton } from '../../print/index.tsx';
import { planFor, planKey, plannedFor } from '../narabe/plan.ts';
import { checksFor, checksLeft, defaultSnapshotName, evaluateChecks, quoteName, timeLabel, type CheckRow } from './checks.ts';
import { isFinished } from './finished.ts';
import { drawMemento, mementoFileName, saveBlob } from './memento.ts';
import s from './shiage.module.css';


/** はみ出しているとき、レイアウトの「はみ出しを自動調整」で直せるか（レイアウトのパネルと同じ答えを使う） */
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
  const locked = !!store.meta.value?.locked;
  // 完成（〔完成にする〕を押した）と、ロック（今は編集できない）は別のこと
  const finished = isFinished(ctx);

  // 舞台の道具: 全体表示のときは、ほかのタブと同じく全部さわれる（'free'）。離れて見ているあいだは見るだけ（'view'）
  const distance = ctx.distance.value;
  useEffect(() => {
    ctx.tool.value = distance === 'fit' ? 'free' : 'view';
  }, [ctx, distance]);
  useEffect(() => {
    // 色覚シミュレーションは、このタブを離れたら外す（ほかのタブで色を選ぶときに、うその色を見せない）
    return () => {
      ctx.cvd.value = null;
    };
  }, [ctx]);

  const decided = isTitleDecided(ctx);
  const fitPlan = useFitPlanKind(ctx);
  // 「いまやること」（guide/facts.ts）と同じ測り方: 文字の読み込みが済むまでは「確認中」
  const m = ctx.metrics.value;
  const rows = evaluateChecks({ metrics: m && m.fontsReady ? m : null, source: ctx.packs.source.value, titleDecided: decided, fitPlan });
  const problems = rows.filter((r) => r.state === 'warn' && r.id !== 'realText').map((r) => `${r.miss}：${r.sub}`);

  const finish = async () => {
    if (!store.isHost.peek()) return;
    store.saveSnapshot(FINISH_NAME);
    store.setLocked(true);
  };
  // 「!」が残っているときだけ、完成にする前に 1 回たずねる（残っていなければ、今までどおりすぐ）
  const left = checksLeft(rows, isHost) ?? 0;
  const [askFinish, setAskFinish] = useState(false);
  const pressFinish = () => {
    if (left > 0) setAskFinish(true);
    else void finish();
  };

  const primary = isHost ? (
    finished ? (
      // 完成のあと: いちばん下に〔PDFを作成〕（ホストの最後の 1 手）。ロックの解除は、その下に小さく
      <div class={s.hostFoot}>
        <PdfButton ctx={ctx} problems={problems} variant="primary" />
        <Button size="sm" variant="quiet" icon="lock" onClick={() => store.setLocked(false)} data-testid="shiage-unlock">
          ロックを解除
        </Button>
      </div>
    ) : (
      <Button variant="primary" size="lg" block icon="check" onClick={pressFinish} data-guide="finish" data-testid="finish">
        完成にする
      </Button>
    )
  ) : undefined;

  return (
    <PanelShell
      mission="shiage"
      kicker=""
      title="仕上げ"
      // 説明は、この 1 行だけ（くわしい説明は右上の〔使い方〕）
      goal={isHost ? '印刷の前に確認して、PDFを作ります' : '印刷の前に確認します。PDFはホストが作成します'}
      guide={finished ? <FinishedCard ctx={ctx} /> : undefined}
      primary={primary}
      primaryNote={isHost && !finished ? (locked ? '今のデザインを保存して、完成にします' : 'メンバーは編集できなくなります。あとで解除できます') : undefined}
      data-testid="panel-shiage"
    >
      {/* 気をつける点は、あるときだけ。見え方（離れて見る）は舞台の道具、アドバイスはカウンターにある */}
      <ChecksSection ctx={ctx} rows={rows} isHost={isHost} />
      <SaveSection ctx={ctx} />
      <CvdSection ctx={ctx} />
      <div class={s.files}>
        <ProjectControls ctx={ctx} testid="shiage-project" linkClass={s.link} />
      </div>
      <Dialog
        open={askFinish}
        onClose={() => setAskFinish(false)}
        title="確認したい点が残っています。このまま完成にしますか？"
        text="今のデザインを「完成」として保存し、メンバーが編集できないようにロックします。ロックはあとで解除できます"
        actions={
          <>
            <Button
              variant="quiet"
              onClick={() => {
                setAskFinish(false);
                setTimeout(() => flashGuide('checks'), 60);
              }}
              data-testid="finish-see-checks"
            >
              戻って確認する
            </Button>
            <Button
              variant="primary"
              icon="check"
              onClick={() => {
                setAskFinish(false);
                void finish();
              }}
              data-testid="finish-go"
            >
              完成にする
            </Button>
          </>
        }
      />
    </PanelShell>
  );
};

function CvdSection({ ctx }: { ctx: AppContextX }) {
  const v = ctx.cvd.value;
  return (
    <PanelSection title="色覚シミュレーション">
      <div data-testid="cvd" class={s.seg}>
        <Segmented<'none' | 'p' | 'd'>
          block
          label="色覚シミュレーション"
          value={v ?? 'none'}
          onChange={(x) => (ctx.cvd.value = x === 'none' ? null : x)}
          options={[
            { value: 'none', label: 'ふつう' },
            { value: 'p', label: 'P型' },
            { value: 'd', label: 'D型' },
          ]}
        />
      </div>
      <p class={s.line}>P型・D型は、赤と緑の区別がつきにくい見え方です。色だけで区別している箇所がないか確認できます</p>
    </PanelSection>
  );
}

/** 気をつける点（あるときだけ、1 つずつ。件数は出さない。通ったものも並べない） */
function ChecksSection({ ctx, rows: all, isHost }: { ctx: AppContextX; rows: CheckRow[]; isHost: boolean }) {
  const trying = ctx.trying.value;
  // 本番の文章を読み込めるのはホストだけ。メンバーには、直せない「!」を見せない
  const rows = checksFor(all, isHost).filter((r) => r.state === 'warn');
  if (rows.length === 0) return null;
  return (
    <PanelSection title="確認したい点">
      <div data-guide="checks" class={s.checksWrap}>
        {trying && (
          <p class={s.tryNote} data-testid="checks-trying">
            <Icon name="eye" size={15} />
            プレビュー中の{quoteName(trying.label)}で確認しています
          </p>
        )}
        <ul class={s.checks} data-testid="checks">
          {rows.map((r) => (
            <li class={s.bad} data-state={r.state} data-check={r.id} key={r.id}>
              <span class={s.mark} aria-hidden="true">
                !
              </span>
              <span class={s.text}>
                <span class={s.main}>{r.miss}</span>
                <span class={s.sub}>{r.sub}</span>
                <Button
                  size="sm"
                  variant="plain"
                  iconEnd="chevronRight"
                  // 本番の文章を読み込む所は、ホストメニューの 1 か所だけ
                  onClick={() => (r.id === 'realText' ? (ctx.hostDrawer.value = true) : (ctx.panel.value = r.panel))}
                  class={s.fix}
                  data-testid={`fix-${r.id}`}
                >
                  {r.go}
                </Button>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </PanelSection>
  );
}

const topicNames = (topics: readonly ('title' | 'orientation')[]) => topics.map((t) => (t === 'title' ? 'タイトル' : '用紙の向き')).join('と');

function SaveSection({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  const [name, setName] = useState(() => defaultSnapshotName(new Date()));
  const [restore, setRestore] = useState<Snapshot | null>(null);
  const [remove, setRemove] = useState<Snapshot | null>(null);
  const [openAuto, setOpenAuto] = useState(false);
  const snaps = store.snapshots.value;
  // 自分たちで保存したものを上に。自動保存（ステップの終わり・タイトルの決定）は、たたんだ 1 行の中へ
  // （並びすぎると、自分で保存したものが見つからない）
  const named = snaps.filter((x) => !x.auto);
  const autos = snaps.filter((x) => x.auto);
  const members = store.members.value;
  const isHost = store.isHost.value;
  const canEdit = store.canEdit.value;
  const n = countChars(name.trim());
  const ok = n > 0 && n <= 12;
  // 保存ごとの、ホストの決定との食いちがい（決定・いまのデザインが変わったら見直す）
  const decided = store.meta.value?.decided;
  const design = store.design.value;
  const conflicts = useMemo(() => new Map(snaps.map((x) => [x.id, store.restoreConflicts(x.id)])), [snaps, decided?.title, decided?.orientation, design.titleVariant, design.orientation]);
  const conflictOf = (id: string) => conflicts.get(id) ?? [];
  /** メンバーが復元できない保存があるときの理由。行ごとに繰り返さず、一覧の下に 1 行 */
  const blockedLine = (list: readonly Snapshot[]) => {
    if (isHost || !canEdit) return null;
    const topics = [...new Set(list.flatMap((x) => conflictOf(x.id)))];
    return topics.length > 0 ? (
      <p class={s.line} data-testid="snaps-blocked">
        {topicNames(topics)}が今の決定とちがうデザインは、ホストだけが復元できます
      </p>
    ) : null;
  };
  const asked = restore ? conflictOf(restore.id) : [];

  // 名前の欄は、時刻で勝手に書きかえない（見えていた名前と、保存された名前がちがう、が起きたため）。
  // はじめの値は、この欄を開いたときと、保存したあとの時刻

  const save = () => {
    if (!ok) return;
    store.saveSnapshot(name.trim());
    setName(defaultSnapshotName(new Date()));
  };
  const now = store.now();
  return (
    <PanelSection title="保存したデザイン">
      {/* ロック中は、保存の欄を出さない（押せない欄を見せない。下に理由の 1 行） */}
      <div class={s.saveRow} data-testid="snap-form" data-guide="save" hidden={!canEdit}>
        <TextField
          label="名前"
          hideLabel
          disabled={!canEdit}
          value={name}
          onInput={(v) => {
            setName(v);
          }}
          // 数（8/12）は、長くなってきたときだけ見せる（ふだん出すと、進み具合の数に見える）
          max={n > 9 ? 12 : undefined}
          onEnter={save}
          enterKeyHint="done"
          class={s.saveField}
          data-testid="snap-name"
        />
        <Button variant="plain" icon="save" onClick={save} disabled={!ok || !canEdit} data-testid="snap-save">
          保存
        </Button>
      </div>
      {snaps.length === 0 ? (
        <p class={s.line}>{canEdit ? '保存しておくと、いつでもこの状態に戻せます' : '編集がロックされているため、保存できません'}</p>
      ) : (
        <>
          {named.length > 0 && (
            <ul class={s.snaps} data-testid="snaps">
              {named.map((sn) => (
                <SnapRow key={sn.id} sn={sn} who={members.find((x) => x.uid === sn.by) ?? null} mine={sn.by === store.uid} canRemove={sn.by === store.uid || isHost} canEdit={canEdit} blocked={!isHost && conflictOf(sn.id).length > 0} now={now} onRestore={setRestore} onRemove={setRemove} />
              ))}
            </ul>
          )}
          {blockedLine(named)}
          {autos.length > 0 && (
            <div class={s.autoBox}>
              <button type="button" class={s.autoToggle} aria-expanded={openAuto ? 'true' : 'false'} onClick={() => setOpenAuto((o) => !o)} data-testid="snaps-auto">
                <Icon name="clock" size={15} />
                <span>自動保存</span>
                <Icon name="chevronDown" size={16} class={openAuto ? s.turned : undefined} />
              </button>
              {openAuto && (
                <ul class={s.snaps} data-testid="snaps" data-auto-list="true">
                  {autos.map((sn) => (
                    <SnapRow key={sn.id} sn={sn} who={null} mine={false} canRemove={isHost} canEdit={canEdit} blocked={!isHost && conflictOf(sn.id).length > 0} now={now} onRestore={setRestore} onRemove={setRemove} />
                  ))}
                </ul>
              )}
              {openAuto && blockedLine(autos)}
            </div>
          )}
          {!canEdit && <p class={s.line}>編集がロックされているため、保存・復元はできません</p>}
        </>
      )}
      <Dialog
        open={!!restore}
        onClose={() => setRestore(null)}
        title={restore ? `${quoteName(snapshotName(restore.name))}を復元しますか？` : ''}
        text={
          asked.length === 0
            ? '全員のポスターが、保存したときの状態になります。「元に戻す」で今の状態に戻せます'
            : isHost
              ? `全員のポスターが、保存したときの状態になります。${topicNames(asked)}の決定が外れ、投票に戻ります`
              : `${topicNames(asked)}が今の決定とちがうため、ホストだけが復元できます`
        }
        actions={
          <>
            <Button variant="quiet" onClick={() => setRestore(null)}>
              キャンセル
            </Button>
            <Button
              variant="primary"
              icon="undo"
              // 窓を開いているあいだに、ホストが決定することがある
              disabled={!canEdit || (!isHost && asked.length > 0)}
              onClick={() => {
                if (restore && !store.restoreSnapshot(restore.id)) ctx.toast({ text: '復元できませんでした。もう一度お試しください', tone: 'warn' });
                setRestore(null);
              }}
              data-testid="snap-restore-go"
            >
              復元する
            </Button>
          </>
        }
      />
      <Dialog
        open={!!remove}
        onClose={() => setRemove(null)}
        title={remove ? `${quoteName(snapshotName(remove.name))}を削除しますか？` : ''}
        text="保存したデザインが削除されます。ポスターは変わりません"
        actions={
          <>
            <Button variant="quiet" onClick={() => setRemove(null)}>
              キャンセル
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (remove) store.removeSnapshot(remove.id);
                setRemove(null);
              }}
              data-testid="snap-remove-go"
            >
              削除
            </Button>
          </>
        }
      />
    </PanelSection>
  );
}

/**
 * 保存したデザインの 1 行。自動保存は、だれの変更かを言わない
 * （自動保存はホストの画面が書くので、記録の by はいつもホスト。メンバーが変えた案まで「ホスト」と出てしまうため）
 */
function SnapRow({
  sn,
  who,
  mine,
  canRemove,
  canEdit,
  blocked,
  now,
  onRestore,
  onRemove,
}: {
  sn: Snapshot;
  who: { avatar: import('../../../contracts/room.ts').SushiAvatar; name: string } | null;
  mine: boolean;
  canRemove: boolean;
  canEdit: boolean;
  /** ホストの決定と食いちがうので、メンバーは復元できない */
  blocked: boolean;
  now: number;
  onRestore: (sn: Snapshot) => void;
  onRemove: (sn: Snapshot) => void;
}) {
  const label = snapshotName(sn.name);
  return (
    <li class={s.snap} data-auto={sn.auto ? 'true' : undefined} data-snap={sn.id}>
      <span class={s.snapWho}>{who && !sn.auto ? <Avatar kind={who.avatar} name={who.name} size={26} /> : <span class={s.snapDot} />}</span>
      <span class={s.snapText}>
        <span class={s.snapName}>{label}</span>
        <span class={s.snapMeta}>
          {timeLabel(sn.at, now)}
          {sn.auto ? '・自動保存' : who ? `・${mine ? 'あなた' : `${who.name}さん`}` : ''}
        </span>
      </span>
      <Button size="sm" variant="quiet" onClick={() => onRestore(sn)} disabled={!canEdit || blocked} data-testid="snap-restore">
        復元
      </Button>
      {canRemove && <IconButton icon="close" label={`${quoteName(label)}を削除`} onClick={() => onRemove(sn)} disabled={!canEdit} data-testid="snap-remove" />}
    </li>
  );
}

// ───── 完成の記念 ─────

/** いちばん古い保存（ふつうは最初のステップの終わりの自動保存）のデザイン */
function firstDesign(ctx: AppContextX): DesignState | null {
  const snaps = ctx.store.snapshots.value;
  if (snaps.length === 0) return null;
  const oldest = snaps.reduce((a, b) => (b.at < a.at ? b : a));
  try {
    return normalizeDesign(JSON.parse(oldest.design), ctx.store.design.peek());
  } catch {
    return null;
  }
}

function FinishedCard({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  const [busy, setBusy] = useState(false);
  const [compare, setCompare] = useState(false);
  const first = useComputed(() => firstDesign(ctx)).value;

  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const d = store.design.peek();
      const el = document.querySelector<HTMLElement>('[data-testid=stage] .poster');
      let poster: Blob | string | null = el ? await rasterize(el, 1600) : null;
      if (!poster) {
        poster = await thumbUrl(d, ctx.packs.pack.peek(), 1200);
      }
      const members = store.members.peek().filter((m) => m.device !== 'phone');
      const blob = await drawMemento({
        poster,
        members: members.map((m) => ({ name: m.name, avatar: m.avatar, src: sushiSrc(m.avatar) })),
        date: new Date(),
        paper: d.theme.palette.paper,
        orientation: d.orientation,
      });
      if (!blob || !saveBlob(blob, mementoFileName(new Date()))) ctx.toast({ text: '記念の画像を作れませんでした。もう一度お試しください', tone: 'warn' });
      else ctx.toast({ text: '記念の画像を保存しました', tone: 'good', ttl: 3000 });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class={s.memento} data-testid="memento">
      <p class={s.mementoText}>
        <span class={s.okMark} aria-hidden="true">
          <Icon name="check" size={13} stroke={3} />
        </span>
        完成しました！ おつかれさまでした
      </p>
      {/* 何が保存されるかが分かるように、小さい見本（ポスター + メンバーのアイコン）を添える */}
      <div class={s.mementoSave}>
        <MementoMini ctx={ctx} />
        <span class={s.mementoSaveText}>
          <Button variant="plain" icon="download" busy={busy} onClick={() => void save()} data-testid="memento-save">
            記念の画像を保存
          </Button>
          <span class={s.mementoNote}>ポスターとメンバーのアイコンが入った1枚</span>
        </span>
      </div>
      {first && (
        <div class={s.mementoRow}>
          <Button variant="quiet" icon="compare" onClick={() => setCompare(true)} data-testid="compare-first">
            最初のデザインと比べる
          </Button>
        </div>
      )}
      {compare && first && <CompareDialog ctx={ctx} first={first} onClose={() => setCompare(false)} />}
    </div>
  );
}

/** 記念の画像の小さい見本（左にポスター、右にメンバーのアイコン。保存される 1 枚と同じ並び） */
function MementoMini({ ctx }: { ctx: AppContextX }) {
  const d = ctx.store.design.value;
  const thumb = useThumb(ctx, d, true, 240);
  const members = ctx.store.members.value.filter((m) => m.device !== 'phone').slice(0, 4);
  return (
    <span class={s.mementoMini} aria-hidden="true" data-testid="memento-mini">
      <span class={s.mementoMiniPoster} data-orientation={d.orientation} style={{ background: d.theme.palette.paper }}>
        {thumb.url && <img src={thumb.url} alt="" onError={thumb.broken} />}
      </span>
      <span class={s.mementoMiniFaces}>
        {members.map((m) => (
          <img key={m.uid} src={sushiSrc(m.avatar)} alt="" />
        ))}
      </span>
    </span>
  );
}

function CompareDialog({ ctx, first, onClose }: { ctx: AppContextX; first: DesignState; onClose: () => void }) {
  const before = useThumb(ctx, first, true, 720);
  const now = useThumb(ctx, ctx.store.design.value, true, 720);
  const pic = (t: { url: string | null; broken: () => void }, label: string) => (
    <figure class={s.cmpFig}>
      <span class={s.cmpImg}>{t.url ? <img src={t.url} alt={label} onError={t.broken} /> : <Spinner size={22} />}</span>
      <figcaption>{label}</figcaption>
    </figure>
  );
  return (
    <Dialog
      open
      onClose={onClose}
      title="最初のデザインと比べる"
      class={s.cmpDialog}
      actions={
        <Button variant="primary" onClick={onClose}>
          閉じる
        </Button>
      }
    >
      <div class={s.cmp} data-testid="compare">
        {pic(before, '最初')}
        {pic(now, '完成')}
      </div>
    </Dialog>
  );
}

export default Shiage;
