/**
 * ステップ 6「仕上げ」。
 *   見出し → いまやること → 離れて見る → 色覚シミュレーション → チェック（通らないものだけ大きく）
 *   → 保存したデザイン →（完成したら）記念カード・最初のデザインと比べる
 *   下に固定: ホストの「完成にする」（保存 + ロック）→ 完成したら「PDFを作成」
 */
import { useComputed } from '@preact/signals';
import { useEffect, useState } from 'preact/hooks';
import type { PanelComponent } from '../../../contracts/app.ts';
import { normalizeDesign } from '../../../contracts/design.ts';
import type { DesignState } from '../../../contracts/design.ts';
import type { ViewDistance } from '../../../contracts/poster.ts';
import type { Snapshot } from '../../../contracts/room.ts';
import { rasterize, thumbUrl } from '../../../poster/index.ts';
import { Avatar, Button, Dialog, Icon, IconButton, PanelSection, PanelShell, Segmented, Spinner, TabAbilities, TextField, countChars, flashGuide, sushiSrc } from '../../../ui/index.ts';
import { useThumb } from '../../ask/preview.tsx';
import type { AppContextX } from '../../context.ts';
import { isTitleDecided } from '../../guide/facts.ts';
import { FINISH_NAME } from '../../room/events.ts';
import { snapshotName } from '../../room/legacy.ts';
import { ProjectControls } from '../../shared/ProjectControls.tsx';
import { PdfButton } from '../../print/index.tsx';
import { askOffReason } from '../../ask/offReason.ts';
import { planFor, planKey, plannedFor } from '../narabe/plan.ts';
import { checksFor, checksLeft, defaultSnapshotName, evaluateChecks, quoteName, timeLabel, type CheckRow } from './checks.ts';
import { drawMemento, mementoFileName, saveBlob } from './memento.ts';
import s from './shiage.module.css';


const DISTANCES: { value: ViewDistance; label: string; text: string }[] = [
  { value: 'fit', label: '全体表示', text: '用紙全体を表示しています' },
  { value: '3m', label: '3m', text: '3m離れて見たときの目安です。タイトルと図が分かりますか' },
  { value: '1.5m', label: '1.5m', text: 'ポスターの前に立ったときの目安です。本文が読めますか' },
  { value: 'actual', label: '実寸', text: '印刷したときと同じ大きさです' },
];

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
    if (!store.isHost.peek() || store.meta.peek()?.locked) return;
    store.saveSnapshot(FINISH_NAME);
    store.setLocked(true);
  };
  // 「!」が残っているときだけ、完成にする前に 1 回たずねる（残っていなければ、今までどおりすぐ）
  const leftRaw = checksLeft(rows, isHost);
  const left = leftRaw ?? 0;
  const checksDone = leftRaw !== null;
  const savedN = store.snapshots.value.filter((x) => !x.auto).length;
  // たたんだまとまりのうち、開いているもの（1 つだけ）。「このタブでできること」の行・確認の窓からも開く
  const [fold, setFold] = useState<FoldId | null>(null);
  const toggle = (id: FoldId) => setFold((f) => (f === id ? null : id));
  const openFold = (id: FoldId) => {
    setFold(id);
    // 開いてから、そこへ動いて光らせる
    setTimeout(() => flashGuide(id === 'checks' ? 'checks' : id === 'save' ? 'save' : 'cvd'), 60);
  };
  const [askFinish, setAskFinish] = useState(false);
  const pressFinish = () => {
    if (left > 0) setAskFinish(true);
    else void finish();
  };

  const primary = isHost ? (
    locked ? (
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
      goal="印刷の前に確かめて、PDFを作ります"
      who={isHost ? undefined : 'PDFの作成はホストが行います'}
      // 完成したあとは、完成の 1 行と、すぐ押せる「記念の画像を保存」「PDFを作成」。それまでは「いまやること」は出さない（タブは順番に進むものではないため）
      guide={
        locked ? (
          <FinishedCard ctx={ctx} />
        ) : (
          <TabAbilities
            items={[
              { id: 'distance', icon: 'eye', text: '離れて見る', sub: '3mや1.5mから読めるか', target: 'distance' },
              { id: 'checks', icon: 'check', text: 'チェックを見る', sub: 'はみ出し・文字の大きさ', onClick: () => openFold('checks') },
              { id: 'save', icon: 'save', text: '保存する', sub: 'いまのデザインに名前を付けて', onClick: () => openFold('save') },
            ]}
          />
        )
      }
      primary={primary}
      primaryNote={isHost && !locked ? '保存して、編集をロックします' : undefined}
      data-testid="panel-shiage"
    >
      {/* 最初に目に入るのは「離れて見る」（押すとすぐ結果が見える）。チェック・保存・色覚は、たたんで下へ */}
      <DistanceSection ctx={ctx} />
      <Fold
        id="checks"
        title="チェック"
        note={left > 0 ? `あと${left}件` : left === 0 && checksDone ? 'すべてOK' : undefined}
        warn={left > 0}
        open={fold === 'checks'}
        onToggle={toggle}
      >
        <ChecksSection ctx={ctx} rows={rows} isHost={isHost} />
      </Fold>
      <Fold id="save" title="保存したデザイン" note={savedN > 0 ? `${savedN}件` : undefined} open={fold === 'save'} onToggle={toggle}>
        <SaveSection ctx={ctx} />
      </Fold>
      <Fold id="cvd" title="色覚シミュレーション" note={ctx.cvd.value ? '表示中' : undefined} open={fold === 'cvd'} onToggle={toggle}>
        <CvdSection ctx={ctx} />
      </Fold>
      <div class={s.files}>
        <ProjectControls ctx={ctx} testid="shiage-project" linkClass={s.link} />
      </div>
      <Dialog
        open={askFinish}
        onClose={() => setAskFinish(false)}
        title={`確認が必要な項目が${left}件残っています。このまま完成にしますか？`}
        text="完成にすると、保存して編集をロックします。ロックはあとで解除できます"
        actions={
          <>
            <Button
              variant="quiet"
              onClick={() => {
                setAskFinish(false);
                openFold('checks');
              }}
              data-testid="finish-see-checks"
            >
              項目を見る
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

/**
 * 「アドバイスをもらう」への 1 行（離れて見たあとに、次に何をすればよいかを聞ける所）。
 * カウンター（役 S）の〔アドバイスをもらう〕と同じ: 文字なしの auto を送る。答えはカウンターの上の段に出る
 */
function AdviceLine({ ctx }: { ctx: AppContextX }) {
  const off = askOffReason(ctx);
  const [sent, setSent] = useState(false);
  return (
    <div class={s.advice} data-testid="shiage-advice">
      <p class={s.adviceText}>{off ? off.text : sent ? '送りました。ポスターの下に、気になる点が3つ届きます' : 'いまのポスターを見て、気になる点を3つ教えてもらえます'}</p>
      {off?.hostAction ? (
        <Button size="sm" variant="plain" onClick={() => (ctx.hostDrawer.value = true)}>
          キーを入力
        </Button>
      ) : (
        <Button
          size="sm"
          variant="plain"
          icon="ask"
          disabled={!!off}
          onClick={() => {
            ctx.store.request('', 'auto');
            setSent(true);
          }}
          data-testid="shiage-advice-go"
        >
          アドバイスをもらう
        </Button>
      )}
    </div>
  );
}

type FoldId = 'checks' | 'save' | 'cvd';

/** たたんだまとまり（見出しの行を押すと開く。中身は今までの PanelSection のまま） */
function Fold({ id, title, note, warn, open, onToggle, children }: { id: FoldId; title: string; note?: string; warn?: boolean; open: boolean; onToggle: (id: FoldId) => void; children: preact.ComponentChildren }) {
  return (
    <div class={s.fold} data-open={open ? 'true' : 'false'} data-fold={id}>
      <button type="button" class={s.foldHead} aria-expanded={open ? 'true' : 'false'} onClick={() => onToggle(id)} data-testid={`fold-${id}`}>
        <span class={s.foldTitle}>{title}</span>
        {note && <span class={warn ? `${s.foldNote} ${s.foldWarn}` : s.foldNote}>{note}</span>}
        <Icon name="chevronDown" size={18} class={open ? s.turned : undefined} />
      </button>
      {open && <div class={s.foldBody}>{children}</div>}
    </div>
  );
}

function DistanceSection({ ctx }: { ctx: AppContextX }) {
  const d = ctx.distance.value;
  const cur = DISTANCES.find((x) => x.value === d) ?? DISTANCES[0]!;
  return (
    <PanelSection title="離れて見る">
      <div data-guide="distance" data-testid="distance" class={s.seg}>
        <Segmented<ViewDistance>
          block
          label="見る距離"
          value={d}
          onChange={(v) => {
            ctx.distance.value = v;
            // 「やること」の「離れて確かめる」に印（3m・1.5m を開いたとき。店の口が入るまでは ?. で）
            if (v === '3m' || v === '1.5m') (ctx.store as { markJob?: (job: 'check') => void }).markJob?.('check');
            if (v === 'fit') ctx.editor.peek()?.fit();
          }}
          options={DISTANCES.map((x) => ({ value: x.value, label: x.label }))}
        />
      </div>
      <p class={s.line} data-testid="distance-note">
        {cur.text}
      </p>
      <AdviceLine ctx={ctx} />
    </PanelSection>
  );
}

function CvdSection({ ctx }: { ctx: AppContextX }) {
  const v = ctx.cvd.value;
  return (
    <PanelSection>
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
      <p class={s.line}>P型・D型は、赤と緑の区別がつきにくい見え方です。色だけで区別している所がないか確認できます</p>
    </PanelSection>
  );
}

function ChecksSection({ ctx, rows: all, isHost }: { ctx: AppContextX; rows: CheckRow[]; isHost: boolean }) {
  const trying = ctx.trying.value;
  // 本番の文章を読み込めるのはホストだけ。メンバーには、直せない「!」を見せない。
  // 件数は「いまやること」の「あとN件」と同じ関数で数える（checks.ts）
  const rows = checksFor(all, isHost);
  const bad = rows.filter((r) => r.state !== 'ok');
  const good = rows.filter((r) => r.state === 'ok');
  const [openGood, setOpenGood] = useState(false);
  return (
    <PanelSection>
      <div data-guide="checks" class={s.checksWrap}>
        {trying && (
          <p class={s.tryNote} data-testid="checks-trying">
            <Icon name="eye" size={15} />
            プレビュー中の{quoteName(trying.label)}で確認しています
          </p>
        )}
        <ul class={s.checks} data-testid="checks">
          {bad.map((r) => (
            <li class={s.bad} data-state={r.state} data-check={r.id}>
              <span class={s.mark} aria-hidden="true">
                {r.state === 'warn' ? '!' : <Spinner size={14} />}
              </span>
              <span class={s.text}>
                <span class={s.main}>
                  {r.state === 'warn' ? r.miss : r.main}
                  <span class="ui-visually-hidden">{r.state === 'warn' ? '（要確認）' : '（確認中）'}</span>
                </span>
                <span class={s.sub}>{r.sub}</span>
                {r.state === 'warn' && (
                  <Button size="sm" variant="plain" iconEnd="chevronRight" onClick={() => (ctx.panel.value = r.panel)} class={s.fix} data-testid={`fix-${r.id}`}>
                    {r.go}
                  </Button>
                )}
              </span>
            </li>
          ))}
          {good.length > 0 && (
            <li class={s.goodRow}>
              <button type="button" class={s.goodToggle} aria-expanded={openGood ? 'true' : 'false'} onClick={() => setOpenGood((o) => !o)} data-testid="checks-ok">
                <span class={s.okMark} aria-hidden="true">
                  <Icon name="check" size={13} stroke={3} />
                </span>
                <span class={s.goodText}>
                  {good.map((r, i) => (
                    <span class={s.goodItem}>
                      {r.main}
                      {i < good.length - 1 ? '・' : ''}
                    </span>
                  ))}
                </span>
                <Icon name="chevronDown" size={16} class={openGood ? s.turned : undefined} />
              </button>
              <ul class={s.goodList} hidden={!openGood}>
                {good.map((r) => (
                  <li class={s.good} data-state="ok" data-check={r.id}>
                    <span class={s.main}>
                      {r.main}
                      <span class="ui-visually-hidden">（OK）</span>
                    </span>
                    <span class={s.sub}>{r.sub}</span>
                  </li>
                ))}
              </ul>
            </li>
          )}
        </ul>
      </div>
    </PanelSection>
  );
}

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

  // 名前の欄は、時刻で勝手に書きかえない（見えていた名前と、保存された名前がちがう、が起きたため）。
  // はじめの値は、この欄を開いたときと、保存したあとの時刻

  const save = () => {
    if (!ok) return;
    store.saveSnapshot(name.trim());
    setName(defaultSnapshotName(new Date()));
  };
  const now = store.now();
  return (
    <PanelSection>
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
          max={12}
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
        <p class={s.line}>{canEdit ? '保存しておくと、いつでもこの状態に復元できます' : '編集がロックされているため、保存できません'}</p>
      ) : (
        <>
          {named.length > 0 && (
            <ul class={s.snaps} data-testid="snaps">
              {named.map((sn) => (
                <SnapRow key={sn.id} sn={sn} who={members.find((x) => x.uid === sn.by) ?? null} mine={sn.by === store.uid} canRemove={sn.by === store.uid || isHost} canEdit={canEdit} now={now} onRestore={setRestore} onRemove={setRemove} />
              ))}
            </ul>
          )}
          {autos.length > 0 && (
            <div class={s.autoBox}>
              <button type="button" class={s.autoToggle} aria-expanded={openAuto ? 'true' : 'false'} onClick={() => setOpenAuto((o) => !o)} data-testid="snaps-auto">
                <Icon name="clock" size={15} />
                <span>自動保存（{autos.length}件）</span>
                <Icon name="chevronDown" size={16} class={openAuto ? s.turned : undefined} />
              </button>
              {openAuto && (
                <ul class={s.snaps} data-testid="snaps" data-auto-list="true">
                  {autos.map((sn) => (
                    <SnapRow key={sn.id} sn={sn} who={null} mine={false} canRemove={isHost} canEdit={canEdit} now={now} onRestore={setRestore} onRemove={setRemove} />
                  ))}
                </ul>
              )}
            </div>
          )}
          {!canEdit && <p class={s.line}>編集がロックされているため、保存・復元はできません</p>}
        </>
      )}
      <Dialog
        open={!!restore}
        onClose={() => setRestore(null)}
        title={restore ? `${quoteName(snapshotName(restore.name))}を復元しますか？` : ''}
        text="全員のポスターが、保存したときの状態になります。「元に戻す」で今の状態に戻せます"
        actions={
          <>
            <Button variant="quiet" onClick={() => setRestore(null)}>
              キャンセル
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
  now,
  onRestore,
  onRemove,
}: {
  sn: Snapshot;
  who: { avatar: import('../../../contracts/room.ts').SushiAvatar; name: string } | null;
  mine: boolean;
  canRemove: boolean;
  canEdit: boolean;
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
      <Button size="sm" variant="quiet" onClick={() => onRestore(sn)} disabled={!canEdit} data-testid="snap-restore">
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
