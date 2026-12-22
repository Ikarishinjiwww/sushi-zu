/**
 * ホストメニュー（右の引き出し）。ホストのブラウザにだけ出る。
 *
 * 上から順に:
 *   1. 授業前の準備 … 本番の文章／言葉でリクエストの設定／招待リンク／ホスト用リンク。上から順にやれば終わる形にする
 *   2. 授業中に使う機能 … 全員をこのタブに呼ぶ・タイマー（使うときだけ）・ロック・メンバー（当日、ホストがひとりで使う所）
 *   3. 設定 … 接続・セキュリティ・キー・本番の文章・書き出しとバックアップ（ふだんは閉じておく。当日あわてて開いても迷わないように、見出しで分ける）
 *
 * キー（API のかぎ）は、この部品の中の入力欄から helper.saveSettings にだけ渡す。ほかへは出さない。
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { SelfTestReport } from '../../contracts/ai.ts';
import { MISSIONS, type MissionId } from '../../contracts/room.ts';
import { mergeTexts } from '../../content/index.ts';
import { sealPack } from '../../store/index.ts';
import { Button, ConnectionDot, copyText, Dialog, HostChecklist, Icon, Sheet, Spinner, Switch, TextField, type HostCheckView } from '../../ui/index.ts';
import type { AppContextX } from '../context.ts';
import { ErrorBoundary } from '../ErrorBoundary.tsx';
import { isFinished } from '../panels/shiage/finished.ts';
import { saveBlob } from '../panels/shiage/memento.ts';
import { editedPackFile, editedPackText, lostEdits } from './textFile.ts';
import { MembersSheet } from '../members/index.ts';
import { timerText } from '../guide/steps.ts';
import { loadNewRulesText, runRulesCheck, type RulesVerdict } from './rulesCheck.ts';
import { connectionText, useConnection } from '../room/hooks.ts';
import { useFilePicker } from '../shared/PackControls.tsx';
import { HostBrowserNote } from '../shared/HostBrowserNote.tsx';
import { backupNow, latestBackup, loadBackup, refreshLatest } from '../shared/backup.ts';
import { openedText } from '../shared/project.ts';
import pc from '../shared/project.module.css';
import { hostLinkCopied, hostLinkFor, markHostLinkCopied } from '../shared/hostlink.ts';
import h from './host.module.css';

/** 版の印（ビルドした時刻）。テストなどで define が無いときは「—」 */
function buildStamp(): string {
  try {
    return typeof __BUILD_STAMP__ === 'string' && __BUILD_STAMP__ ? __BUILD_STAMP__ : '—';
  } catch {
    return '—';
  }
}

/** 「設定」を開いたままにするか（このタブの中だけ覚える。読めなければ閉じた状態から） */
const SETTINGS_KEY = 'sushi-studio:host-settings-open';
function readSettingsOpen(): boolean {
  try {
    return globalThis.sessionStorage?.getItem(SETTINGS_KEY) === '1';
  } catch {
    return false;
  }
}
function writeSettingsOpen(on: boolean): void {
  try {
    globalThis.sessionStorage?.setItem(SETTINGS_KEY, on ? '1' : '0');
  } catch {
    /* 覚えられなくても動く */
  }
}

/** 言葉でリクエストを受け付けているか（準備の行の ✓） */
function helperReady(ctx: AppContextX): boolean {
  const helper = ctx.helperSig.value;
  if (!helper) return false;
  const st = helper.settings.value;
  const state = helper.state.value;
  return st.enabled && !!st.anthropicKey && (state === 'ready' || state === 'busy');
}

export function HostDrawer({ ctx }: { ctx: AppContextX }) {
  const open = ctx.hostDrawer.value && ctx.store.isHost.value;
  const [settingsOpen, setSettingsOpenRaw] = useState(readSettingsOpen);
  const [membersOpen, setMembersOpen] = useState(false);
  const setSettingsOpen = (on: boolean) => {
    setSettingsOpenRaw(on);
    writeSettingsOpen(on);
  };



  return (
    <>
    <MembersSheet ctx={ctx} open={membersOpen} onClose={() => setMembersOpen(false)} />
    <Sheet open={open} onClose={() => (ctx.hostDrawer.value = false)} title="ホストメニュー" lead={<Icon name="flag" size={22} />} width={440} data-testid="host-drawer">
      <ErrorBoundary where="drawer:browser" renderError={() => null}>
        <HostBrowserNote ctx={ctx} />
      </ErrorBoundary>

      {/* いちばん上: 「言葉でリクエスト」を使えるようにする（このツールのいちばんの見せ場。キーを入れていないホストに、最初に目に入る所） */}
      <ErrorBoundary where="drawer:helper">
        <div data-host-anchor="keys">
          <HelperSection ctx={ctx} />
        </div>
      </ErrorBoundary>

      <ErrorBoundary where="drawer:prep">
        <Prep ctx={ctx} />
      </ErrorBoundary>

      <Group title="授業中に使う機能">
        <ErrorBoundary where="drawer:progress">
          <Progress ctx={ctx} />
        </ErrorBoundary>
        <ErrorBoundary where="drawer:room">
          <RoomSection
            ctx={ctx}
            onMembers={() => {
              ctx.hostDrawer.value = false;
              setMembersOpen(true);
            }}
          />
        </ErrorBoundary>
      </Group>

      <section class={h.settings} data-testid="host-settings" data-open={settingsOpen ? 'true' : 'false'}>
        <button type="button" class={h.settingsHead} aria-expanded={settingsOpen ? 'true' : 'false'} aria-controls="host-settings-body" onClick={() => setSettingsOpen(!settingsOpen)} data-testid="host-settings-toggle">
          <span class={h.settingsText}>
            <span class={h.groupTitle}>設定</span>
            <span class={h.settingsSub}>接続・本番の文章・バックアップ</span>
          </span>
          <Icon name="chevronDown" size={20} class={h.chev} />
        </button>
        {settingsOpen && (
          <div class={h.settingsBody} id="host-settings-body">
            <ErrorBoundary where="drawer:conn">
              <ConnectionSection ctx={ctx} />
            </ErrorBoundary>
            {ctx.link.firebase && (
              <ErrorBoundary where="drawer:rules">
                <RulesSection ctx={ctx} />
              </ErrorBoundary>
            )}
            <ErrorBoundary where="drawer:content">
              <ContentSection ctx={ctx} />
            </ErrorBoundary>
            <ErrorBoundary where="drawer:export">
              <ExportSection ctx={ctx} />
            </ErrorBoundary>
            <p class={h.stamp} data-testid="build-stamp">
              バージョン {buildStamp()}
            </p>
          </div>
        )}
      </section>
    </Sheet>
    </>
  );
}

/** 大きなまとまり（授業中に使う機能） */
function Group({ title, children }: { title: string; children: preact.ComponentChildren }) {
  return (
    <section class={h.group}>
      <h3 class={h.groupTitle}>{title}</h3>
      {children}
    </section>
  );
}

/** まとまりの中の 1 つ（ステップ・メンバー・接続 など） */
function Section({ title, children, testid, aside }: { title: string; children: preact.ComponentChildren; testid?: string; aside?: preact.ComponentChildren }) {
  return (
    <section class={h.section} data-testid={testid}>
      <div class={h.sectionHead}>
        <h4 class={h.sectionTitle}>{title}</h4>
        {aside}
      </div>
      {children}
    </section>
  );
}

// ───── 授業前の準備 ─────

function Prep({ ctx }: { ctx: AppContextX }) {
  const { store, packs, link } = ctx;
  const source = packs.source.value;
  const sealed = store.sealed.value;
  const others = store.members.value.filter((m) => m.uid !== store.uid).length;
  // 人数は、集合のパネルと同じ数え方（自分もふくめた参加中の人数）
  const joined = store.members.value.length;
  // 完成のあとは、準備の表をたたんだ 1 行にする（編集をロックしただけのときは、そのまま）
  const started = isFinished(ctx);
  const [prepOpen, setPrepOpen] = useState(false);
  const hostUrl = hostLinkFor(link);
  const hostCopied = hostLinkCopied(store.roomId);
  const [busy, setBusy] = useState<string | null>(null);
  const [packBad, setPackBad] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (copiedTimer.current && clearTimeout(copiedTimer.current)), []);
  const flash = (id: string) => {
    setCopied(id);
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(null), 2400);
  };

  // 読み込みは、このパソコンだけ。メンバーにも表示するかは、下のスイッチでホストが自分で決める（既定はオフ）
  const picker = useFilePicker('.json,application/json', async (f) => {
    setBusy('pack-pick');
    try {
      const r = await packs.loadFile(f);
      // うまくいかなかったら、押した行にも残す（お知らせは消えるので）
      setPackBad(!r.ok);
      if (r.ok) ctx.toast({ text: '本番の文章を読み込みました（このパソコンだけに表示）', tone: 'good' });
      else ctx.toast({ text: r.reason, tone: 'warn', ttl: 8000 });
    } finally {
      setBusy(null);
    }
  });

  // 1. 本番の文章を読み込む
  // 直しがあるときは、ファイルを選ぶ前に、どうなるかを言っておく
  const fixes = store.textEditsCount.value;
  const carry = fixes > 0 ? `今の直し（${fixes}件）は、同じ文にだけ引き継がれます` : '';
  const pack: HostCheckView =
    source === 'dummy'
      ? { id: 'pack', label: '本番の文章を読み込む', done: false, sub: packBad ? 'このファイルは読み込めませんでした。本番の文章のファイル（.json）を選んでください' : `サンプルの文章のままでも、デザインは決められます。PDFを作る前までに読み込んでください${carry ? `。${carry}` : ''}`, action: { id: 'pack-pick', label: '読み込む' } }
      : {
          id: 'pack',
          label: '本番の文章を読み込む',
          done: true,
          sub: (sealed || source === 'shared' ? 'メンバーの画面にも表示中' : 'このパソコンだけに表示中') + (carry && source === 'file' ? `。別のファイルを読み込むと、${carry}` : ''),
          // 読み込みはここだけなので、取り替えもここから
          ...(source === 'file' ? { action: { id: 'pack-pick', label: '別のファイル' } } : {}),
        };

  // 1b. 本番の文章をメンバーにも表示する（読み込んだあとに出す。授業ではオンにする。押すのはホスト自身）
  const shareOk = !!link.key;
  const shareRow: HostCheckView | null =
    source === 'file' || sealed
      ? sealed
        ? { id: 'share', label: '本番の文章をメンバーにも表示する', done: true, sub: 'メンバーの画面にも表示しています。「設定」の「本番の文章」から停止できます' }
        : {
            id: 'share',
            label: '本番の文章をメンバーにも表示する',
            done: false,
            sub: shareOk ? '授業では、メンバーにも本番の文章を表示します' : 'このルームのリンクでは使えません。新しくルームを作成すると使えます',
            ...(shareOk ? { action: { id: 'share-pack', label: '表示する' } } : {}),
          }
      : null;

  // 2. 言葉でリクエスト は、準備の表ではなく、ホストメニューのいちばん上の欄で（同じものを 2 か所に置かない）

  // 3. 招待リンク
  const invite: HostCheckView = {
    id: 'invite',
    label: '招待リンク',
    done: others > 0,
    sub: others > 0 ? `${joined}人が参加中` : 'LINEなどでメンバーに送ります',
    action: { id: 'copy-invite', label: copied === 'copy-invite' ? 'コピーしました' : '招待リンクをコピー' },
  };

  // 4. ホスト用リンク（この端末に無ければ、行ごと出さない。押せない行を残さない）
  const hostRow: HostCheckView | null = hostUrl
    ? {
        id: 'hostlink',
        label: 'ホスト用リンク',
        done: hostCopied,
        sub: 'ホスト専用です。メンバーには送らないでください。ブラウザを閉じても、このリンクからホストとして戻れます',
        action: { id: 'copy-host-link', label: copied === 'copy-host-link' ? 'コピーしました' : 'ホスト用リンクをコピー' },
      }
    : null;

  const run = async (actionId: string) => {
    if (busy) return;
    if (actionId === 'pack-pick') picker.open();
    else if (actionId === 'share-pack') {
      if (!link.key) return;
      setBusy(actionId);
      try {
        await ctx.followOnShare();
        store.setSealed(await sealPack(ctx.basePack.peek(), link.key));
        ctx.toast({ text: 'メンバーの画面にも、本番の文章を表示しました', tone: 'good' });
      } catch {
        ctx.toast({ text: '表示できませんでした。もう一度お試しください', tone: 'warn' });
      } finally {
        setBusy(null);
      }
    }
    else if (actionId === 'copy-invite') {
      if (await copyText(ctx.inviteUrl)) flash(actionId);
      else ctx.toast({ text: 'コピーできませんでした。もう一度お試しください', tone: 'warn' });
    } else if (actionId === 'copy-host-link' && hostUrl) {
      if (await copyText(hostUrl)) {
        markHostLinkCopied(store.roomId);
        flash(actionId);
      } else ctx.toast({ text: 'コピーできませんでした。もう一度お試しください', tone: 'warn' });
    }
  };

  const items = [pack, ...(shareRow ? [shareRow] : []), invite, ...(hostRow ? [hostRow] : [])];
  // 数（あと◯件）は出さない。完成のあと（ロック中）は、たたんだ 1 行にする
  const table = (
    <div class={h.prepCalm} hidden={started && !prepOpen}>
      <HostChecklist items={items} onAction={(id) => void run(id)} busyAction={busy} />
    </div>
  );
  return (
    <div class={h.prep} data-testid="host-prep" data-folded={started && !prepOpen ? 'true' : 'false'}>
      {started ? (
        <button type="button" class={h.prepFold} aria-expanded={prepOpen ? 'true' : 'false'} onClick={() => setPrepOpen((o) => !o)} data-testid="host-prep-toggle">
          <span>授業前の準備</span>
          <Icon name="chevronDown" size={18} class={h.chev} />
        </button>
      ) : (
        <h3>授業前の準備</h3>
      )}
      {table}
      {picker.el}
    </div>
  );
}

// ───── 全員を呼ぶ・タイマー・ロック ─────

function useClock(ms = 1000): number {
  const [t, setT] = useState(() => Date.now());
  useEffect(() => {
    const iv = setInterval(() => setT(Date.now()), ms);
    return () => clearInterval(iv);
  }, [ms]);
  return t;
}

/** タブ（集合は無くなった。古い 'lobby' は「タイトル」と読む） */
const TABS = MISSIONS.filter((m) => m.id !== 'lobby');
const TIMER_CHOICES = [5, 10, 15] as const;

/**
 * 授業中に使う機能:
 *   全員をこのタブに呼ぶ … 押すと meta.mission にそのタブを書く（確認の窓なし。メンバーの画面は勝手に切りかえず、お知らせで誘うだけ）
 *   タイマー … 既定は止まっている。ホストが「◯分」を押したときだけ、全員のバーに残り時間
 *   編集をロック
 */
function Progress({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  useClock();
  const meta = store.meta.value;
  if (!meta) return null;
  // まだ誰も呼んでいないとき（作ったばかりのルームは 'lobby'）は、どの行にも印を付けない
  const called = meta.mission === 'lobby' ? null : meta.mission;
  let now = Date.now();
  try {
    now = store.now();
  } catch {
    /* 手元の時計で */
  }
  const timer = timerText(meta.missionEndsAt, now);
  const running = meta.missionEndsAt > 0;
  const call = (id: MissionId, name: string) => {
    // call: 同じタブをもう一度呼んだときも、メンバーに届くようにする（タイマーのボタンは call を渡さない）
    void store.setMission(id, running ? Math.max(0, (meta.missionEndsAt - now) / 60_000) : 0, { call: true });
    ctx.toast({ text: `全員に「${name}」を開くよう知らせました`, tone: 'good', ttl: 4000 });
  };
  return (
    <>
      <Section title="全員をこのタブに呼ぶ" testid="host-progress">
        <p class={h.note}>メンバーの画面に「ホストが「◯◯」を開いています〔開く〕」と表示されます。画面は自動では切り替わりません</p>
        <ol class={h.steps}>
          {TABS.map((m) => {
            const isCalled = m.id === called;
            return (
              <li class={h.step} data-now={isCalled ? 'true' : undefined} key={m.id}>
                <span class={h.stepName}>{m.name}</span>
                {isCalled && <span class={h.nowTag}>最後に呼んだタブ</span>}
                <Button size="sm" variant="quiet" onClick={() => call(m.id, m.name)} data-testid={`host-call-${m.id}`}>
                  呼ぶ
                </Button>
              </li>
            );
          })}
        </ol>
      </Section>
      <Section title="タイマー" testid="host-timer-section">
        {running ? (
          <>
            <div class={h.timer} data-over={timer?.over ? 'true' : undefined}>
              <span class={h.timerIcon} aria-hidden="true">
                <Icon name="clock" size={18} />
              </span>
              <span class={h.timerText} data-testid="host-timer">
                {timer ? timer.text : ''}
              </span>
              <span class={h.grow} />
              <Button size="sm" variant="plain" onClick={() => store.addMinutes(-1)} aria-label="1分短縮">
                −1分
              </Button>
              <Button size="sm" variant="plain" onClick={() => store.addMinutes(1)} aria-label="1分延長">
                +1分
              </Button>
            </div>
            <div class={h.timerFoot}>
              <Button size="sm" variant="quiet" onClick={() => void store.setMission(meta.mission, 0)} data-testid="host-timer-stop">
                タイマーを止める
              </Button>
            </div>
          </>
        ) : (
          <>
            <p class={h.note}>始めると、全員の画面の上に残り時間が表示されます</p>
            <div class={h.timerChoices}>
              {TIMER_CHOICES.map((n) => (
                <Button key={n} size="sm" variant="plain" icon="clock" onClick={() => void store.setMission(meta.mission, n)} data-testid={`host-timer-${n}`}>
                  {n}分
                </Button>
              ))}
            </div>
          </>
        )}
      </Section>
      <div class={h.lock}>
        <Switch
          label="編集をロック"
          hint={meta.locked ? 'ロック中です。ホスト以外は編集できません' : 'オンにすると、ホスト以外は編集できなくなります'}
          checked={meta.locked}
          onChange={(v) => store.setLocked(v)}
          data-testid="lock-switch"
        />
      </div>
    </>
  );
}

/** メンバー: 一覧は「メンバー一覧」に任せて、ここは〔メンバー一覧を開く〕と接続の 1 行だけ（同じものを 2 か所に置かない） */
function RoomSection({ ctx, onMembers }: { ctx: AppContextX; onMembers: () => void }) {
  const conn = useConnection(ctx);
  const n = ctx.store.members.value.length;
  return (
    <Section
      title="メンバー"
      testid="host-room"
      aside={
        <Button size="sm" variant="plain" icon="people" onClick={onMembers} data-testid="host-open-members">
          メンバー一覧を開く
        </Button>
      }
    >
      <p class={h.conn}>
        <ConnectionDot state={conn} />
        <span>
          {n}人が参加中。{connectionText(ctx)}
        </span>
      </p>
    </Section>
  );
}

// ───── 設定: 接続 ─────

function ConnectionSection({ ctx }: { ctx: AppContextX }) {
  const conn = useConnection(ctx);
  const fb = ctx.link.firebase;
  return (
    <Section title="接続" testid="host-connection">
      <p class={h.line}>
        <ConnectionDot state={conn} />
        <span>{connectionText(ctx)}</span>
      </p>
      {fb && (
        <p class={h.note}>
          接続先：<span class={h.mono}>{fb.projectId}</span>
        </p>
      )}
    </Section>
  );
}

// ───── 設定: セキュリティ（Firebase のときだけ） ─────

function RulesSection({ ctx }: { ctx: AppContextX }) {
  const [busy, setBusy] = useState(false);
  const [v, setV] = useState<RulesVerdict | null>(null);
  const [copied, setCopied] = useState(false);
  const fb = ctx.link.firebase;
  if (!fb) return null;
  const run = async () => {
    if (busy) return;
    setBusy(true);
    setCopied(false);
    try {
      setV(await runRulesCheck(fb));
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    const t = await loadNewRulesText();
    if (t && (await copyText(t))) setCopied(true);
    else ctx.toast({ text: 'コピーできませんでした。もう一度お試しください', tone: 'warn' });
  };
  return (
    <Section title="セキュリティ" testid="host-rules">
      <p class={h.note}>リンクを知っている人に、ホストを乗っ取られたり、ルームを削除されたりしないかを確認します</p>
      <div class={h.row}>
        <Button size="sm" variant="plain" icon="check" busy={busy} onClick={() => void run()} data-testid="rules-check">
          セキュリティを確認
        </Button>
      </div>
      {busy && (
        <p class={h.note}>
          <Spinner size={14} /> 確認しています…
        </p>
      )}
      {v && !busy && (
        <div class={h.rules} data-state={v.state} role="status" data-testid="rules-result">
          <p class={h.rulesText}>{v.text}</p>
          {v.failed.length > 0 && <p class={h.rulesFailed}>うまくいかなかった項目：{v.failed.join('・')}</p>}
          {v.offerCopy && (
            <>
              <div class={h.row}>
                <Button size="sm" variant="plain" icon={copied ? 'check' : 'copy'} onClick={() => void copy()} data-testid="rules-copy">
                  {copied ? 'コピーしました' : '新しいルールをコピー'}
                </Button>
              </div>
              <p class={h.rulesHow}>Firebase コンソールの Realtime Database →「ルール」に貼り付けて「公開」を押し、もう一度確認してください</p>
            </>
          )}
        </div>
      )}
    </Section>
  );
}

// ───── 設定: 本番の文章 ─────

function ContentSection({ ctx }: { ctx: AppContextX }) {
  // 読み込んでから出す（押せないスイッチだけの箱を見せない）
  const share = ctx.packs.source.value === 'file' || !!ctx.store.sealed.value;
  if (!share && ctx.store.textEditsCount.value === 0) return null;
  return (
    <Section title="本番の文章" testid="host-content">
      {share && <ShareSwitch ctx={ctx} />}
      <SaveTexts ctx={ctx} />
    </Section>
  );
}

/** ポスターの上で直した文を、文章ファイルにして、このパソコンに保存する（どこにも送らない） */
function SaveTexts({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  const [done, setDone] = useState<boolean | null>(null);
  const base = ctx.basePack.value;
  const edits = store.textEdits.value;
  const { applied, stale } = mergeTexts(base, edits);
  const lost = useMemo(() => lostEdits(base, edits, stale), [base, edits, stale]);
  // 保存したあとに文が変わったら、「保存しました」は消す（新しい直しは、まだファイルに入っていない）
  useEffect(() => setDone(null), [base, edits]);
  const noKey = store.textBlocked.value === 'no-key';
  const save = () => {
    const now = new Date();
    const text = editedPackText(ctx.packs.pack.peek(), now);
    setDone(text !== null && saveBlob(new Blob([text], { type: 'application/json' }), editedPackFile(now)));
  };
  return (
    <div class={h.texts} data-testid="host-texts">
      <div class={h.row}>
        <Button size="sm" variant="plain" icon="download" disabled={applied === 0} onClick={save} data-testid="texts-save">
          直した文章をファイルに保存
        </Button>
        {applied > 0 && <span class={h.textsCount} data-testid="texts-count">{applied}件の直し</span>}
      </div>
      {lost.length > 0 && (
        <p class={h.note} data-testid="texts-stale">
          合わなくなった直し {lost.length}件。もとの文章が変わったため、ポスターには表示されません
        </p>
      )}
      {done !== null ? (
        <p class={pc.line} data-ok={done ? 'true' : 'false'} role="status" data-testid="texts-result">
          {done ? 'このパソコンに保存しました' : '保存できませんでした。もう一度お試しください'}
        </p>
      ) : applied === 0 && lost.length > 0 ? null : (
        <p class={h.note}>
          {noKey ? 'このルームのリンクでは、文を直せません。新しくルームを作成すると使えます' : applied > 0 ? '直した文が入った文章ファイルを作成します。あとで「本番の文章を読み込む」から使えます' : stale.length > 0 ? '直した文は、読み込んだファイルに入っています' : '直した文はまだありません'}
        </p>
      )}
    </div>
  );
}

/**
 * 「メンバーにも表示する」（任意。既定はオフ）。読み込み（このパソコンだけ）とは別の、ホストが自分で押す操作。
 * オンにすると、本番の文章を暗号化してルームに置き、メンバーの画面にも出す。
 */
function ShareSwitch({ ctx }: { ctx: AppContextX }) {
  const { store, packs, link } = ctx;
  const source = packs.source.value;
  const sealed = store.sealed.value;
  const [busy, setBusy] = useState(false);
  const reason = !link.key ? 'このルームのリンクでは使えません。新しくルームを作成すると使えます' : source !== 'file' && !sealed ? '本番の文章を読み込むと使えます' : '';

  const share = async (on: boolean) => {
    if (busy) return;
    if (!on) {
      store.setSealed(null);
      ctx.toast({ text: 'メンバーの画面を、サンプルの文章に戻しました', tone: 'info' });
      return;
    }
    if (reason || !link.key) return;
    setBusy(true);
    try {
      await ctx.followOnShare();
      store.setSealed(await sealPack(ctx.basePack.peek(), link.key));
      ctx.toast({ text: 'メンバーの画面にも、本番の文章を表示しました', tone: 'good' });
    } catch {
      ctx.toast({ text: '表示できませんでした。もう一度お試しください', tone: 'warn' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class={h.share} data-testid="host-share">
      <Switch
        label="本番の文章をメンバーにも表示する"
        hint={reason || (sealed ? '暗号化して、メンバーの画面にも表示中です' : 'メンバーの画面はサンプルの文章のままです')}
        checked={!!sealed}
        disabled={busy || (!sealed && !!reason)}
        onChange={(v) => void share(v)}
        data-testid="share-switch"
      />
    </div>
  );
}

// ───── 言葉でリクエスト（キー） ─────

const HELPER_WORDS: Record<string, string> = {
  off: '停止中です。ほかの機能はすべて使えます',
  'needs-keys': 'APIキーが入力されていません',
  ready: '受付中です',
  busy: 'リクエストを処理しています',
  error: '接続できません。APIキーと、インターネットの接続を確認してください',
};

const HELPER_TITLE = '「言葉でリクエスト」を使えるようにする';
const HELPER_KEEP_OPEN = 'リクエストは、このパソコンで処理します。授業中は、このタブを開いたままにしてください';

function HelperSection({ ctx }: { ctx: AppContextX }) {
  const helper = ctx.helperSig.value;
  if (!helper) {
    return (
      <Section title={HELPER_TITLE} testid="host-helper">
        <p class={h.note}>準備中です。少し待ってから開き直してください。ほかの機能はすべて使えます</p>
      </Section>
    );
  }
  return <HelperForm ctx={ctx} />;
}

/**
 * 言葉でリクエスト の準備（ホストメニューのいちばん上）。
 *   受付中なら: 「受付中です」と、いま処理しているリクエストの数・〔APIキーを変更〕（押すと下の欄が開く）
 *   まだなら: キーの欄 2 つ・〔接続を確認〕・（受付の切りかえは、接続が確認できてから出す）
 * どの鍵かが分かる最小限の表示（頭の形）は、この欄だけに出す。
 */
function HelperForm({ ctx }: { ctx: AppContextX }) {
  const helper = ctx.helperSig.value!;
  const settings = helper.settings.value;
  const state = helper.state.value;
  const ready = helperReady(ctx);
  const hasKeys = !!settings.anthropicKey && !!settings.openaiKey;
  // ホストがスイッチで止めている
  const paused = hasKeys && !settings.enabled;
  const [reader, setReader] = useState(settings.anthropicKey);
  const [painter, setPainter] = useState(settings.openaiKey);
  const [testing, setTesting] = useState(false);
  const [report, setReport] = useState<SelfTestReport | null>(null);
  // 受付中なら欄はたたむ（開いた時点で決める。入れた直後に欄が消えないように、開いているあいだは変えない）
  const [showForm, setShowForm] = useState(() => !ready && !paused);
  const dirty = reader !== settings.anthropicKey || painter !== settings.openaiKey;
  const swapped = keyMixup(reader, painter);
  const working = ctx.store.requests.value.filter((r) => r.status === 'queued' || r.status === 'working').length;

  const save = () => {
    if (!dirty) return;
    setReport(null);
    helper.saveSettings({ anthropicKey: reader.trim(), openaiKey: painter.trim() });
    // 受けつける設定のままキーが入ったら、すぐ始める
    if (helper.settings.peek().enabled && reader.trim() && (helper.state.peek() === 'off' || helper.state.peek() === 'needs-keys')) helper.start();
  };
  // 〔接続を確認〕を押さずに閉じても、入力した APIキーは消えない
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => () => saveRef.current(), []);
  const failed = !!report && (!report.reader.ok || !report.painter.ok);
  // 受付の切りかえは、止める・再開するためのもの。接続が確認できるまでは出さない（まだ受け付けていないのに、オンに見えるため）
  const canSwitch = !testing && !dirty && !failed && (paused || (hasKeys && ready));
  // 前に入れた APIキーがあるのに受け付けていない理由（確認の結果が出ているときは、そちらが言う）
  const stuck = testing || dirty || report || ready || !hasKeys || !settings.enabled ? null : state === 'error' ? HELPER_WORDS.error! : '受付が始まっていません。「接続を確認」をクリックしてください';

  const test = async () => {
    if (testing) return;
    // 新しい APIキーは、確認できるまで受付を始めない（まちがったキーのまま、最初のアドバイスが失敗して届くのを防ぐ）
    const hold = dirty && helper.settings.peek().enabled;
    if (dirty) helper.saveSettings({ anthropicKey: reader.trim(), openaiKey: painter.trim(), ...(hold ? { enabled: false } : {}) });
    setTesting(true);
    setReport(null);
    try {
      setReport(await helper.selfTest());
    } catch {
      setReport({ reader: { ok: false, ms: 0, detail: '確認できませんでした' }, painter: { ok: false, ms: 0, detail: '確認できませんでした' } });
    } finally {
      if (hold) helper.saveSettings({ enabled: true });
      if (helper.settings.peek().enabled && helper.settings.peek().anthropicKey) helper.start();
      setTesting(false);
    }
  };

  const toggle = (on: boolean) => {
    save();
    helper.saveSettings({ enabled: on });
    if (on && (reader.trim() || settings.anthropicKey)) helper.start();
    else helper.stop();
  };

  const line = (name: string, r: SelfTestReport['reader']) => (r.ok ? `${name}：接続できました` : `${name}：接続できません${r.detail ? `。${r.detail}` : ''}`);

  return (
    <section class={h.helperTop} data-testid="host-helper" data-ready={ready ? 'true' : 'false'}>
      <div class={h.helperHead}>
        <span class={h.helperMark} aria-hidden="true">
          <Icon name={ready ? 'check' : 'ask'} size={18} stroke={2.4} />
        </span>
        <h3 class={h.helperTitle}>{HELPER_TITLE}</h3>
      </div>
      {ready && failed ? (
        // 確認でうまくいかなかったのに「受付中です」と言わない
        <p class={h.helperBad} role="status" data-testid="helper-state">
          {report!.reader.ok ? 'イラストを作成できない状態です。OpenAI の APIキーを確認してください' : 'リクエストを処理できない状態です。Anthropic の APIキーを確認してください'}
        </p>
      ) : ready ? (
        <p class={h.helperState} role="status" data-testid="helper-state">
          受付中です{working > 0 ? `。${working}件のリクエストを処理しています` : '。メンバーが言葉でリクエストできます'}
        </p>
      ) : stuck ? (
        <p class={h.helperBad} role="status" data-testid="helper-state">
          {stuck}
        </p>
      ) : paused && !testing && !dirty ? null : (
        <p class={h.note}>2つのAPIキーを入力して、「接続を確認」をクリックしてください。メンバー全員が使えるようになります。APIキーは、このパソコンにだけ保存されます</p>
      )}
      <p class={h.helperKeep}>
        <Icon name="alert" size={15} />
        <span>{HELPER_KEEP_OPEN}</span>
      </p>
      {(ready || paused) && !showForm ? (
        <div class={h.row}>
          <Button size="sm" variant="quiet" onClick={() => setShowForm(true)} data-testid="helper-edit">
            APIキーを変更
          </Button>
        </div>
      ) : (
        <>
          <TextField type="password" reveal label="Anthropic の APIキー" hint="sk-ant- で始まるキー" value={reader} onInput={setReader} data-testid="key-reader" />
          <TextField type="password" reveal label="OpenAI の APIキー" hint="sk-proj- か sk- で始まるキー" value={painter} onInput={setPainter} data-testid="key-painter" />
          {swapped !== 'none' && (
            <div class={h.keySwap} role="status" data-testid="key-swap">
              <Icon name="alert" size={16} />
              <span>{swapped === 'reader' ? 'これは OpenAI の APIキーのようです。入れ替えますか？' : 'これは Anthropic の APIキーのようです。入れ替えますか？'}</span>
              <Button
                size="sm"
                variant="plain"
                onClick={() => {
                  const r = reader;
                  setReader(painter);
                  setPainter(r);
                }}
                data-testid="key-swap-do"
              >
                入れ替える
              </Button>
            </div>
          )}
          <div class={h.row}>
            <Button size="sm" variant={ready ? 'plain' : 'primary'} icon="check" busy={testing} onClick={() => void test()} disabled={!reader.trim() || !painter.trim()} data-testid="helper-test">
              接続を確認
            </Button>
          </div>
          {testing && (
            <p class={h.note}>
              <Spinner size={14} /> 確認しています…
            </p>
          )}
          {report && (
            <ul class={h.testList} data-testid="self-test">
              <li data-ok={report.reader.ok ? 'true' : 'false'}>{line('Anthropic', report.reader)}</li>
              <li data-ok={report.painter.ok ? 'true' : 'false'}>{line('OpenAI', report.painter)}</li>
            </ul>
          )}
        </>
      )}
      {canSwitch && (
        <div class={h.lock}>
          <Switch label="リクエストを受け付ける" hint={settings.enabled ? HELPER_WORDS[state] : HELPER_WORDS.off} checked={settings.enabled} onChange={toggle} data-testid="helper-switch" />
        </div>
      )}
    </section>
  );
}

/**
 * キーを逆の欄に入れていないか（頭の形だけを見る。キーそのものはどこにも出さない）。
 *   reader = 案の作成用の欄に、そうでないキー / painter = イラスト作成用の欄に、案の作成用のキー / none = だいじょうぶ（空・mock も）
 */
export function keyMixup(reader: string, painter: string): 'reader' | 'painter' | 'none' {
  const r = (reader ?? '').trim();
  const p = (painter ?? '').trim();
  const isReader = (k: string) => k.startsWith('sk-ant-');
  const isPainter = (k: string) => k.startsWith('sk-') && !isReader(k);
  if (r && r !== 'mock' && !isReader(r) && isPainter(r)) return 'reader';
  if (p && p !== 'mock' && isReader(p)) return 'painter';
  return 'none';
}

// ───── 設定: 書き出しとバックアップ ─────

/** ファイルへの書き出し・読み込みと PDF は「仕上げ」のタブにある（2 か所に置かない）。ここは自動のバックアップだけ */
function ExportSection({ ctx }: { ctx: AppContextX }) {
  return (
    <Section title="バックアップ" testid="host-export">
      <BackupBox ctx={ctx} />
    </Section>
  );
}

/** この端末のバックアップ: 「この端末のバックアップ：14:32（イラスト12個）」〔バックアップから復元〕〔今すぐバックアップ〕 */
function BackupBox({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  const latest = latestBackup.value;
  const [busy, setBusy] = useState<'take' | 'restore' | null>(null);
  const [ask, setAsk] = useState(false);
  const [line, setLine] = useState<string | null>(null);
  const [took, setTook] = useState(false);
  useEffect(() => {
    void refreshLatest(store.roomId);
  }, [store]);
  const mine = latest && latest.roomId === store.roomId ? latest : null;
  const when = mine ? clock(mine.at) : null;
  const take = async () => {
    if (busy) return;
    setBusy('take');
    setLine(null);
    const r = await backupNow(store);
    setBusy(null);
    setTook(!!r);
    setLine(r ? 'バックアップしました' : 'バックアップを作成できませんでした');
  };
  const restore = async () => {
    setAsk(false);
    if (busy || !mine) return;
    setBusy('restore');
    setTook(false);
    setLine(null);
    try {
      const file = await loadBackup(store.roomId, mine.at);
      if (!file) {
        setLine('バックアップを読み込めませんでした');
        return;
      }
      const r = await store.importProject(file);
      if (r.ok) ctx.toast({ text: `バックアップから復元しました。${openedText(r)}`, tone: 'good', ttl: 5000 });
      else setLine(r.reason);
    } catch {
      setLine('バックアップから復元できませんでした');
    } finally {
      setBusy(null);
    }
  };
  return (
    <div class={pc.backup} data-testid="backup">
      <div class={pc.backupHead}>
        <span>このパソコンのバックアップ：</span>
        {mine ? (
          <span class={pc.backupWhen} data-testid="backup-when">
            {when}
            <span class={pc.backupSub}>（イラスト{mine.assets}個）</span>
          </span>
        ) : (
          <span class={pc.backupSub}>まだありません</span>
        )}
      </div>
      <div class={pc.row}>
        <Button size="sm" variant="plain" icon="undo" disabled={!mine || !!busy || !store.canEdit.value} busy={busy === 'restore'} onClick={() => setAsk(true)} data-testid="backup-restore">
          バックアップから復元
        </Button>
        <Button size="sm" variant="quiet" busy={busy === 'take'} disabled={!!busy} onClick={() => void take()} data-testid="backup-take">
          今すぐバックアップ
        </Button>
      </div>
      <p class={pc.line} data-ok={line ? (took ? 'true' : 'false') : undefined}>
        {line ?? '4分ごとに、このパソコンに自動でバックアップします'}
      </p>
      <Dialog
        open={ask}
        onClose={() => setAsk(false)}
        title="バックアップから復元しますか？"
        text={`${when ?? ''}の状態に復元します。今のデザインは「読み込む前のデザイン」として保存されます`}
        actions={
          <>
            <Button variant="quiet" onClick={() => setAsk(false)}>
              キャンセル
            </Button>
            <Button variant="primary" icon="undo" onClick={() => void restore()} data-testid="backup-confirm">
              復元する
            </Button>
          </>
        }
      />
    </div>
  );
}

function clock(at: number): string {
  const d = new Date(at);
  const p = (n: number) => String(n).padStart(2, '0');
  const today = new Date();
  const same = d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth() && d.getDate() === today.getDate();
  return same ? `${p(d.getHours())}:${p(d.getMinutes())}` : `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
