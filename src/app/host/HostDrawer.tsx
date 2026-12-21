/**
 * 進行役の道具（右の引き出し）。進行役のブラウザにだけ出る。
 *   進行 / 部屋 / 文字（内容） / ことばでたのむ / 書き出し
 * 鍵（API のかぎ）は、この部品の中の入力欄から helper.saveSettings にだけ渡す。ほかへは出さない。
 */
import { useEffect, useState } from 'preact/hooks';
import type { SelfTestReport } from '../../contracts/ai.ts';
import { MISSIONS } from '../../contracts/room.ts';
import { sealPack } from '../../store/index.ts';
import { Button, ConnectionDot, copyText, Dialog, Icon, MemberList, Plate, QRCard, Sheet, Spinner, Switch, TextField, Timer } from '../../ui/index.ts';
import type { AppContextX } from '../context.ts';
import { ErrorBoundary } from '../ErrorBoundary.tsx';
import { loadNewRulesText, runRulesCheck, type RulesVerdict } from './rulesCheck.ts';
import { connectionText, useConnection, useMemberViews } from '../room/hooks.ts';
import { PackControls } from '../shared/PackControls.tsx';
import { ProjectControls } from '../shared/ProjectControls.tsx';
import { HostBrowserNote } from '../shared/HostBrowserNote.tsx';
import { backupNow, latestBackup, loadBackup, refreshLatest } from '../shared/backup.ts';
import { openedText } from '../shared/project.ts';
import pc from '../shared/project.module.css';
import { hostLinkFor, markHostLinkCopied } from '../shared/hostlink.ts';
import s from '../app.module.css';
import h from './host.module.css';

/** 版の印（ビルドした時刻）。テストなどで define が無いときは「—」 */
function buildStamp(): string {
  try {
    return typeof __BUILD_STAMP__ === 'string' && __BUILD_STAMP__ ? __BUILD_STAMP__ : '—';
  } catch {
    return '—';
  }
}

export function HostDrawer({ ctx }: { ctx: AppContextX }) {
  const open = ctx.hostDrawer.value && ctx.store.isHost.value;
  return (
    <Sheet open={open} onClose={() => (ctx.hostDrawer.value = false)} title="進行役の道具" lead={<Icon name="flag" size={22} />} data-testid="host-drawer">
      <ErrorBoundary where="drawer:browser" renderError={() => null}>
        <HostBrowserNote ctx={ctx} />
      </ErrorBoundary>
      <ErrorBoundary where="drawer:progress">
        <Progress ctx={ctx} />
      </ErrorBoundary>
      <ErrorBoundary where="drawer:room">
        <RoomSection ctx={ctx} />
      </ErrorBoundary>
      <ErrorBoundary where="drawer:hostlink">
        <HostLinkSection ctx={ctx} />
      </ErrorBoundary>
      {ctx.link.firebase && (
        <ErrorBoundary where="drawer:rules">
          <RulesSection ctx={ctx} />
        </ErrorBoundary>
      )}
      <ErrorBoundary where="drawer:content">
        <ContentSection ctx={ctx} />
      </ErrorBoundary>
      <ErrorBoundary where="drawer:helper">
        <HelperSection ctx={ctx} />
      </ErrorBoundary>
      <ErrorBoundary where="drawer:export">
        <ExportSection ctx={ctx} />
      </ErrorBoundary>
      <p class={h.stamp} data-testid="build-stamp">
        版 {buildStamp()}
      </p>
    </Sheet>
  );
}

function Section({ title, children, testid }: { title: string; children: preact.ComponentChildren; testid?: string }) {
  return (
    <section class={s.hostSection} data-testid={testid}>
      <h3 class={s.hostTitle}>{title}</h3>
      {children}
    </section>
  );
}

// ───── 進行 ─────

function Progress({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  const meta = store.meta.value;
  if (!meta) return null;
  const ci = MISSIONS.findIndex((m) => m.id === meta.mission);
  const cur = MISSIONS[ci] ?? MISSIONS[0]!;
  let skew = 0;
  try {
    skew = store.now() - Date.now();
  } catch {
    skew = 0;
  }
  const endsAt = meta.missionEndsAt > 0 ? meta.missionEndsAt - skew : 0;
  return (
    <Section title="進行" testid="host-progress">
      <div class={s.hostMissions}>
        {MISSIONS.map((m, i) => (
          <div class={s.hostMission} data-now={m.id === meta.mission ? 'true' : undefined}>
            <Plate mission={m.id} state={i < ci ? 'done' : m.id === meta.mission ? 'plain' : 'upcoming'} size={26} light />
            <span class={s.hostMissionName}>
              {i + 1}. {m.name}
            </span>
            {m.id === meta.mission ? (
              <span class={s.nowTag}>いま</span>
            ) : (
              <Button size="sm" variant="quiet" onClick={() => void store.setMission(m.id)}>
                ここへ進める
              </Button>
            )}
          </div>
        ))}
      </div>
      <div class={s.timerBox}>
        <div class={s.timerRow}>
          <span class={s.timerLabel}>時間の目安</span>
          <span class={s.grow} />
          {endsAt > 0 ? <Timer endsAt={endsAt} minutes={cur.minutes} light /> : <span class={s.muted}>計っていない</span>}
        </div>
        <div class={s.timerRow}>
          <Button size="sm" variant="plain" onClick={() => (endsAt > 0 ? store.addMinutes(1) : void store.setMission(meta.mission, 1))} aria-label="1 分のばす">
            ＋1分
          </Button>
          <Button size="sm" variant="plain" onClick={() => store.addMinutes(-1)} disabled={endsAt === 0} aria-label="1 分ちぢめる">
            −1分
          </Button>
          <span class={s.grow} />
          {endsAt > 0 ? (
            <Button size="sm" variant="quiet" onClick={() => void store.setMission(meta.mission, 0)}>
              計るのをとめる
            </Button>
          ) : (
            <Button size="sm" variant="quiet" onClick={() => void store.setMission(meta.mission)}>
              {cur.minutes} 分はかる
            </Button>
          )}
        </div>
      </div>
      <Switch
        label="鍵をかける"
        hint={meta.locked ? '鍵がかかっている。進行役のほかは見るだけ' : 'かけると、進行役のほかは変えられなくなる'}
        checked={meta.locked}
        onChange={(v) => store.setLocked(v)}
        data-testid="lock-switch"
      />
    </Section>
  );
}

// ───── 部屋 ─────

function RoomSection({ ctx }: { ctx: AppContextX }) {
  const members = useMemberViews(ctx.store);
  const conn = useConnection(ctx);
  return (
    <Section title="部屋" testid="host-room">
      <QRCard url={ctx.inviteUrl} size={132} />
      <div class={s.hostGap} />
      <MemberList members={members} />
      <p class={s.hostConn}>
        <ConnectionDot state={conn} />
        <span>{connectionText(ctx)}</span>
      </p>
    </Section>
  );
}

// ───── 進行役のリンク ─────

function HostLinkSection({ ctx }: { ctx: AppContextX }) {
  const url = hostLinkFor(ctx.link);
  const [copied, setCopied] = useState(false);
  return (
    <Section title="進行役のリンク" testid="host-link">
      {url ? (
        <>
          <p class={s.hostLead}>このリンクは進行役だけのもの。自分のメモに貼っておくと、ブラウザを閉じても、別のパソコンでも、進行役で入り直せる。組員には配らない</p>
          <div class={s.hostRow}>
            <Button
              size="sm"
              variant="plain"
              icon={copied ? 'check' : 'copy'}
              onClick={async () => {
                const ok = await copyText(url);
                if (ok) {
                  markHostLinkCopied(ctx.store.roomId);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2400);
                } else ctx.toast({ text: 'コピーできなかった。もう一度ためして', tone: 'warn' });
              }}
              data-testid="host-link-copy"
            >
              {copied ? 'コピーした' : 'リンクをコピー'}
            </Button>
          </div>
        </>
      ) : (
        <p class={s.muted} data-testid="host-link-none">
          この部屋の進行役のリンクは、作った端末にある
        </p>
      )}
    </Section>
  );
}

// ───── 部屋のまもり（Firebase のときだけ） ─────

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
    else ctx.toast({ text: 'コピーできなかった。もう一度ためして', tone: 'warn' });
  };
  return (
    <Section title="部屋のまもり" testid="host-rules">
      <p class={s.hostLead}>リンクを知った人が、進行役を乗っ取ったり、部屋を消したりできないかを確かめる</p>
      <div class={s.hostRow}>
        <Button size="sm" variant="plain" icon="check" busy={busy} onClick={() => void run()} data-testid="rules-check">
          まもりを確かめる
        </Button>
      </div>
      {busy && (
        <p class={s.muted}>
          <Spinner size={14} /> 確かめている
        </p>
      )}
      {v && !busy && (
        <div class={h.rules} data-state={v.state} role="status" data-testid="rules-result">
          <p class={h.rulesText}>{v.text}</p>
          {v.failed.length > 0 && <p class={h.rulesFailed}>うまくいかなかったこと: {v.failed.join('・')}</p>}
          {v.offerCopy && (
            <>
              <div class={s.hostRow}>
                <Button size="sm" variant="plain" icon={copied ? 'check' : 'copy'} onClick={() => void copy()} data-testid="rules-copy">
                  {copied ? 'コピーした' : '新しい決まりをコピー'}
                </Button>
              </div>
              <p class={h.rulesHow}>Firebase のコンソール → Realtime Database → ルール に貼って「公開」を押し、もう一度確かめる</p>
            </>
          )}
        </div>
      )}
    </Section>
  );
}

// ───── 文字（内容） ─────

function ContentSection({ ctx }: { ctx: AppContextX }) {
  const { store, packs, link } = ctx;
  const source = packs.source.value;
  const sealed = store.sealed.value;
  const [busy, setBusy] = useState(false);
  const hasReal = source === 'file';
  const reason = !link.key ? 'この部屋のリンクには、配るための鍵が入っていない。新しく部屋をつくると使える' : !hasReal ? '先に、このパソコンに本当の文字を読みこむ' : '';

  const share = async (on: boolean) => {
    if (busy) return;
    if (!on) {
      store.setSealed(null);
      ctx.toast({ text: '本当の文字を配るのをやめた。みんなは自分の文字にもどる', tone: 'info' });
      return;
    }
    if (reason || !link.key) return;
    setBusy(true);
    try {
      const sp = await sealPack(packs.pack.peek(), link.key);
      store.setSealed(sp);
      ctx.toast({ text: 'みんなにも本当の文字が見えるようにした', tone: 'good' });
    } catch {
      ctx.toast({ text: '配れなかった。もう一度ためして', tone: 'warn' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="文字（内容）" testid="host-content">
      <PackControls ctx={ctx} showDrop={false} />
      <div class={s.hostGap} />
      <Switch
        label="みんなにも 本当の文字を見せる"
        hint={reason || 'まぜて読めない形にして送る。この部屋のリンクを持っている人だけが読める'}
        checked={!!sealed}
        disabled={busy || (!sealed && !!reason)}
        onChange={(v) => void share(v)}
        data-testid="share-switch"
      />
    </Section>
  );
}

// ───── ことばでたのむ ─────

const HELPER_WORDS: Record<string, string> = {
  off: '止めている。手で選ぶ道具は、ぜんぶ使える',
  'needs-keys': '鍵がまだ入っていない',
  ready: '受けつけている。たのみごとが来たら、すぐ取りかかる',
  busy: 'たのみごとに取りかかっている',
  error: 'つながらない。鍵と、ネットにつながっているかを確かめて',
};

function HelperSection({ ctx }: { ctx: AppContextX }) {
  const helper = ctx.helperSig.value;
  if (!helper) {
    return (
      <Section title="ことばでたのむ" testid="host-helper">
        <p class={s.muted}>いまは使えない。手で選ぶ道具は、ぜんぶ使える</p>
      </Section>
    );
  }
  return <HelperForm ctx={ctx} />;
}

function HelperForm({ ctx }: { ctx: AppContextX }) {
  const helper = ctx.helperSig.value!;
  const settings = helper.settings.value;
  const state = helper.state.value;
  const [reader, setReader] = useState(settings.anthropicKey);
  const [painter, setPainter] = useState(settings.openaiKey);
  const [testing, setTesting] = useState(false);
  const [report, setReport] = useState<SelfTestReport | null>(null);
  const dirty = reader !== settings.anthropicKey || painter !== settings.openaiKey;
  const swapped = keyMixup(reader, painter);

  const save = () => {
    if (!dirty) return;
    helper.saveSettings({ anthropicKey: reader.trim(), openaiKey: painter.trim() });
    // 受けつける設定のまま鍵が入ったら、すぐ始める
    if (helper.settings.peek().enabled && reader.trim() && (helper.state.peek() === 'off' || helper.state.peek() === 'needs-keys')) helper.start();
  };
  const hint = !settings.enabled
    ? HELPER_WORDS.off!
    : !settings.anthropicKey
      ? '鍵を入れると、受けつけはじめる'
      : state === 'off'
        ? 'まだ始まっていない。スイッチを入れ直すと始まる'
        : (HELPER_WORDS[state] ?? '');

  const test = async () => {
    if (testing) return;
    save();
    setTesting(true);
    setReport(null);
    try {
      setReport(await helper.selfTest());
    } catch {
      setReport({ reader: { ok: false, ms: 0, detail: 'たしかめられなかった' }, painter: { ok: false, ms: 0, detail: 'たしかめられなかった' } });
    } finally {
      setTesting(false);
    }
  };

  const toggle = (on: boolean) => {
    save();
    helper.saveSettings({ enabled: on });
    if (on && (reader.trim() || settings.anthropicKey)) helper.start();
    else helper.stop();
  };

  const line = (name: string, r: SelfTestReport['reader']) =>
    r.ok ? `${name}: つながった（${(r.ms / 1000).toFixed(1)} 秒）` : `${name}: つながらない${r.detail ? `。${r.detail}` : ''}`;

  return (
    <Section title="ことばでたのむ" testid="host-helper">
      <p class={s.hostLead}>このパソコンが、みんなのたのみごとを受けて、案を返す。鍵はこのパソコンの中にだけ入る</p>
      <TextField type="password" reveal label="読みとり役の鍵" hint="sk-ant- で始まる鍵" value={reader} onInput={setReader} data-testid="key-reader" />
      <TextField type="password" reveal label="描き役の鍵" hint="sk-proj- か sk- で始まる鍵" value={painter} onInput={setPainter} data-testid="key-painter" />
      {swapped !== 'none' && (
        <div class={h.keySwap} role="status" data-testid="key-swap">
          <Icon name="alert" size={16} />
          <span>{swapped === 'reader' ? 'これは描き役の鍵のよう。入れかえる？' : 'これは読みとり役の鍵のよう。入れかえる？'}</span>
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
            入れかえる
          </Button>
        </div>
      )}
      <div class={s.hostRow}>
        <Button size="sm" variant="plain" icon="check" busy={testing} onClick={() => void test()} disabled={!reader.trim() && !painter.trim()}>
          つながるか たしかめる
        </Button>
        {dirty && (
          <Button size="sm" variant="quiet" onClick={save}>
            鍵を覚える
          </Button>
        )}
      </div>
      {testing && (
        <p class={s.muted}>
          <Spinner size={14} /> たしかめている
        </p>
      )}
      {report && (
        <ul class={s.testList} data-testid="self-test">
          <li data-ok={report.reader.ok ? 'true' : 'false'}>{line('読みとり役', report.reader)}</li>
          <li data-ok={report.painter.ok ? 'true' : 'false'}>{line('描き役', report.painter)}</li>
        </ul>
      )}
      <Switch label="たのみごとを受けつける" hint={hint} checked={settings.enabled} onChange={toggle} data-testid="helper-switch" />
    </Section>
  );
}

/**
 * 鍵を逆の欄に入れていないか（頭の形だけを見る。鍵そのものはどこにも出さない）。
 *   reader = 読みとり役の欄に、読みとり役でない鍵 / painter = 描き役の欄に、読みとり役の鍵 / none = だいじょうぶ（空・mock も）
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

// ───── 書き出し ─────


function ExportSection({ ctx }: { ctx: AppContextX }) {
  return (
    <Section title="作品をのこす" testid="host-export">
      <ProjectControls ctx={ctx} testid="host-project" />
      <BackupBox ctx={ctx} />
      <p class={s.muted}>PDF は、最後のミッション「しあげ」で作る</p>
    </Section>
  );
}

/** この端末の控え: 「この端末の控え: 14:32（絵 12 枚）」〔控えからもどす〕〔いま控える〕 */
function BackupBox({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  const latest = latestBackup.value;
  const [busy, setBusy] = useState<'take' | 'restore' | null>(null);
  const [ask, setAsk] = useState(false);
  const [line, setLine] = useState<string | null>(null);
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
    setLine(r ? null : 'いまは控えをとれなかった');
  };
  const restore = async () => {
    setAsk(false);
    if (busy || !mine) return;
    setBusy('restore');
    setLine(null);
    try {
      const file = await loadBackup(store.roomId, mine.at);
      if (!file) {
        setLine('控えが読めなかった');
        return;
      }
      const r = await store.importProject(file);
      if (r.ok) ctx.toast({ text: `控えからもどした。${openedText(r)}`, tone: 'good', ttl: 5000 });
      else setLine(r.reason);
    } catch {
      setLine('控えからもどせなかった');
    } finally {
      setBusy(null);
    }
  };
  return (
    <div class={pc.backup} data-testid="backup">
      <div class={pc.backupHead}>
        <span>この端末の控え:</span>
        {mine ? (
          <span class={pc.backupWhen} data-testid="backup-when">
            {when}
            <span class={pc.backupSub}>（絵 {mine.assets} 枚）</span>
          </span>
        ) : (
          <span class={pc.backupSub}>まだない</span>
        )}
      </div>
      <div class={pc.row}>
        <Button size="sm" variant="plain" icon="undo" disabled={!mine || !!busy || !store.canEdit.value} busy={busy === 'restore'} onClick={() => setAsk(true)} data-testid="backup-restore">
          控えからもどす
        </Button>
        <Button size="sm" variant="quiet" busy={busy === 'take'} disabled={!!busy} onClick={() => void take()} data-testid="backup-take">
          いま控える
        </Button>
      </div>
      <p class={pc.line} data-ok={line ? 'false' : undefined}>
        {line ?? 'ミッションが変わったときと 4 分ごとに、このパソコンの中に自動でとる'}
      </p>
      <Dialog
        open={ask}
        onClose={() => setAsk(false)}
        title="控えからもどす？"
        text={`${when ?? ''} の形にもどす。いまの形は「読みこむ前の形」としてのこる`}
        actions={
          <>
            <Button variant="quiet" onClick={() => setAsk(false)}>
              やめる
            </Button>
            <Button variant="primary" icon="undo" onClick={() => void restore()} data-testid="backup-confirm">
              もどす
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
