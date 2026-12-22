/**
 * ステップごとのパネルの「見本の組み立て」（見本のデータで描く。データの層にはつながない）。
 * 本番の画面（src/app）は、これを手本に組み立てる: 見出し → いまやること（TaskCard）→ 中身 → 下に固定。
 */
import { useState } from 'preact/hooks';
import { THEMES } from '../../presets/themes.ts';
import { MISSIONS, type MissionId } from '../../contracts/room.ts';
import { Icon } from '../art/icons.tsx';
import { Button } from '../primitives/Button.tsx';
import { Chip, Swatch } from '../primitives/choices.tsx';
import { Switch } from '../primitives/inputs.tsx';
import { QRCard } from '../primitives/qr.tsx';
import { Sheet } from '../primitives/overlay.tsx';
import { MemberList, Timer, type MemberView } from '../composites/bar.tsx';
import { PanelSection, PanelShell } from '../composites/panel.tsx';
import { FitMeter } from '../composites/stage.tsx';
import { LayoutSketch, PresetCard, ThemeCard, VoteCard, cardGrid, MiniSheet } from '../composites/cards.tsx';
import { Lane } from '../composites/lane.tsx';
import { AskBox, OptionCards, type AskStatus } from '../composites/ask.tsx';
import { Plate } from '../composites/plates.tsx';
import { TaskCard } from '../guide/TaskCard.tsx';
import { LikesRow } from '../guide/LikesRow.tsx';
import { StyleShelf } from '../guide/StyleShelf.tsx';
import { OutlookBadge } from '../guide/OutlookBadge.tsx';
import { HostChecklist } from '../guide/HostChecklist.tsx';
import { MOCK_ART_STYLES, MOCK_DRAWINGS, MOCK_HOST_CHECKS, MOCK_LANE, MOCK_MEMBERS, MOCK_TASKS, MOCK_TITLES, ThumbPoster } from './mock.tsx';
import s from './screens.module.css';

const people = (uids: string[]) => MOCK_MEMBERS.filter((m) => uids.includes(m.uid)).map((m) => ({ kind: m.avatar, name: m.name }));

const STEP_WHO: Partial<Record<MissionId, string>> = {
  daimoku: '投票で選び、ホストが決定します',
  narabe: '向きは投票で決めます',
  funiki: '「全員に反映」はだれでも押せます。迷ったら♡の多いものを',
  sushi: 'だれでも追加・配置できます',
  shiage: '保存とPDFの作成はホストが行います',
};

/** 見本の「いまやること」 */
function Guide({ step, isHost, peek = 'tamago' }: { step: MissionId; isHost: boolean; peek?: 'tamago' | 'maguro' }) {
  const tasks = MOCK_TASKS[isHost ? 'host' : 'member'][step] ?? [];
  return <TaskCard tasks={tasks} peek={peek} onAction={() => undefined} />;
}

// ───────── 1 集合 ─────────

export function LobbyPanel({ isHost, members = MOCK_MEMBERS, onStart }: { isHost: boolean; members?: MemberView[]; onStart?: () => void }) {
  return (
    <PanelShell
      mission="lobby"
      title="メンバーを待つ"
      goal="メンバーがそろうのを待ちます"
      guide={<Guide step="lobby" isHost={isHost} />}
      primary={
        isHost ? (
          <Button variant="primary" size="lg" block iconEnd="chevronRight" onClick={onStart} data-guide="start">
            始める
          </Button>
        ) : undefined
      }
      primaryNote={isHost ? `いま${members.length}人が参加中` : undefined}
      data-testid="panel-lobby"
    >
      <PanelSection>
        <QRCard url="https://example.github.io/sushi/#r=demo0room0for0sushi&k=dummy" size={140} />
      </PanelSection>
      <PanelSection title="ルームのメンバー" note={`${members.length}人`}>
        <MemberList members={members} waitingSlots={Math.max(0, 5 - members.length)} />
      </PanelSection>
    </PanelShell>
  );
}

// ───────── 2 タイトル ─────────

export function DaimokuPanel({ isHost, onDecide }: { isHost: boolean; onDecide?: (text: string) => void }) {
  const [mine, setMine] = useState<number | null>(isHost ? 1 : null);
  const [trying, setTrying] = useState<number | null>(null);
  const votes: string[][] = [['u2'], ['u3', 'u4'], ['u5']];
  return (
    <PanelShell
      mission="daimoku"
      title="タイトルを決める"
      goal="ポスターのタイトルを、3つの案から選びます"
      who={STEP_WHO.daimoku}
      guide={<Guide step="daimoku" isHost={isHost} />}
      data-testid="panel-daimoku"
    >
      <PanelSection>
        <div class={cardGrid.one} data-guide="title-cards">
          {MOCK_TITLES.map((tt, i) => {
            const v = [...votes[i]!, ...(mine === i ? ['u1'] : [])];
            return (
              <VoteCard
                key={tt.kind}
                kind={tt.kind}
                preview={<span class={s.titlePreview}>{tt.text}</span>}
                voters={people(v)}
                total={5}
                voted={mine === i}
                onVote={() => setMine(mine === i ? null : i)}
                trying={trying === i}
                onTry={() => setTrying(trying === i ? null : i)}
                onDecide={isHost ? () => onDecide?.(tt.text) : undefined}
                compact
              />
            );
          })}
        </div>
      </PanelSection>
    </PanelShell>
  );
}

// ───────── 3 レイアウト ─────────

const PRESETS = [
  {
    id: 'three',
    name: '3列',
    hint: '左から右へ読む',
    boxes: [
      { x: 0, y: 0, w: 1, h: 0.16, strong: true },
      { x: 0, y: 0.16, w: 0.33, h: 0.42 },
      { x: 0.33, y: 0.16, w: 0.34, h: 0.42 },
      { x: 0.67, y: 0.16, w: 0.33, h: 0.42 },
      { x: 0, y: 0.58, w: 1, h: 0.42, figure: true },
    ],
  },
  {
    id: 'figure',
    name: '図を大きく',
    hint: '図を中心に、文章は左',
    boxes: [
      { x: 0, y: 0, w: 1, h: 0.16, strong: true },
      { x: 0, y: 0.16, w: 0.3, h: 0.84 },
      { x: 0.3, y: 0.16, w: 0.7, h: 0.84, figure: true },
    ],
  },
];

export function NarabePanel({ overflowCm, onFix, isHost = false }: { overflowCm: number; onFix?: () => void; isHost?: boolean }) {
  const [orient, setOrient] = useState<'landscape' | 'portrait'>('landscape');
  const [preset, setPreset] = useState('three');
  return (
    <PanelShell
      mission="narabe"
      title="レイアウトを決める"
      goal="用紙の向きと、ブロックの並びを決めます"
      who={STEP_WHO.narabe}
      guide={<Guide step="narabe" isHost={isHost} />}
      data-testid="panel-narabe"
    >
      <PanelSection title="用紙の向き">
        <div class={cardGrid.two} data-guide="orientation">
          {(['landscape', 'portrait'] as const).map((o) => (
            <div class={s.orient} key={o}>
              <PresetCard
                name={o === 'landscape' ? '横向き' : '縦向き'}
                preview={<LayoutSketch orientation={o} boxes={PRESETS[0]!.boxes} />}
                orientation={o}
                selected={orient === o}
                onSelect={() => setOrient(o)}
              />
              <OutlookBadge outlook={o === 'landscape' ? { text: '文字サイズ：標準', ok: true, steps: 0 } : { text: '文字が1段階小さくなります', ok: true, steps: 1 }} />
            </div>
          ))}
        </div>
      </PanelSection>
      <PanelSection title="用紙に収まっているか">
        <FitMeter overflowCm={overflowCm} fix={overflowCm > 0.5 ? { label: 'はみ出しを自動調整', onClick: () => onFix?.() } : undefined} />
      </PanelSection>
      <PanelSection title="ブロックの並び">
        <div class={cardGrid.two}>
          {PRESETS.map((p) => (
            <PresetCard key={p.id} name={p.name} hint={p.hint} preview={<LayoutSketch boxes={p.boxes} />} selected={preset === p.id} onSelect={() => setPreset(p.id)} />
          ))}
        </div>
      </PanelSection>
    </PanelShell>
  );
}

// ───────── 4 スタイル ─────────

export const ASK_EXAMPLES = ['もっと落ち着いた感じに', '夏祭りっぽく', '見出しを目立たせたい', '和の色で'];

/** 見本に並べるスタイル（THEMES の順のまま。下の一覧の順番は動かさない） */
const FUNI_IDS = ['mint', 'cobalt', 'lemon', 'yuuyake', 'ai', 'soda', 'shinya', 'katsuji'];
const LIKERS: Record<string, string[]> = { mint: ['u2', 'u3', 'u4'], cobalt: ['u5', 'u2'], lemon: ['u4'] };

export function FuniPanel({
  trying,
  onTry,
  askStatus = { kind: 'idle' },
  showOptions,
  isHost = false,
}: {
  trying: string | null;
  onTry: (id: string | null) => void;
  askStatus?: AskStatus;
  showOptions?: boolean;
  isHost?: boolean;
}) {
  const [text, setText] = useState('');
  const [likes, setLikes] = useState<Record<string, boolean>>({});
  const [picked, setPicked] = useState<number | null>(null);
  const list = FUNI_IDS.map((id) => THEMES.find((x) => x.id === id)).filter((x): x is (typeof THEMES)[number] => !!x);
  const count = (id: string) => (LIKERS[id]?.length ?? 0) + (likes[id] ? 1 : 0);
  const top = list
    .map((x, order) => ({ id: x.id, label: x.name, count: count(x.id), order, thumb: <ThumbPoster theme={x} /> }))
    .filter((x) => x.count > 0)
    .sort((a, b) => b.count - a.count || a.order - b.order)
    .slice(0, 3);
  return (
    <PanelShell
      mission="funiki"
      title="スタイルを決める"
      goal="色やフォントなど、全体のスタイルを決めます"
      who={STEP_WHO.funiki}
      guide={<Guide step="funiki" isHost={isHost} />}
      ask={<AskBox compact value={text} onInput={setText} onSubmit={() => setText('')} status={askStatus} onRetry={() => undefined} />}
      data-testid="panel-funiki"
    >
      {showOptions && (
        <PanelSection>
          <OptionCards
            say="3つの案を考えました"
            reqId="demo"
            picked={picked}
            onPick={setPicked}
            onAgain={() => undefined}
            options={THEMES.slice(8, 11).map((x, i) => ({
              kind: 'theme' as const,
              label: x.name,
              reason: ['色数をしぼって、静かな印象に', '見出しの帯を太く、元気に', '背景を濃くして、文字を白で'][i],
              preview: <ThumbPoster theme={x} />,
            }))}
          />
        </PanelSection>
      )}
      <PanelSection>
        <LikesRow items={top} previewing={trying} applied="katsuji" onPick={(id) => onTry(id)} />
      </PanelSection>
      <PanelSection>
        <div class={cardGrid.two} data-guide="theme-cards">
          {list.map((x, i) => {
            const by = [...(LIKERS[x.id] ?? []), ...(likes[x.id] ? ['u1'] : [])];
            return (
              <ThemeCard
                key={x.id}
                name={x.name}
                preview={<ThumbPoster theme={x} />}
                trying={trying === x.id}
                applied={x.id === 'katsuji'}
                likedBy={people(by)}
                liked={!!likes[x.id]}
                onLike={() => setLikes({ ...likes, [x.id]: !likes[x.id] })}
                onTry={() => onTry(trying === x.id ? null : x.id)}
                likeGuide={i < 2 ? 'like' : undefined}
              />
            );
          })}
        </div>
      </PanelSection>
    </PanelShell>
  );
}

// ───────── 5 イラスト ─────────

export function SushiPanel({ isHost = false }: { isHost?: boolean }) {
  const [names, setNames] = useState<Record<string, string>>({ A: 'まぐろ', B: 'たまご', C: '' });
  const [touch, setTouch] = useState<string | null>(null);
  const choices = ['まぐろ', 'たまご', 'いくら', 'えび', 'かっぱ巻き'];
  return (
    <PanelShell
      mission="sushi"
      title="イラストを置く"
      goal="イラストを用意して、ポスターに置きます"
      who={STEP_WHO.sushi}
      guide={<Guide step="sushi" isHost={isHost} peek="maguro" />}
      data-testid="panel-sushi"
    >
      <PanelSection title="イラスト一覧" note="ドラッグして置く">
        <Lane items={MOCK_LANE} onAdd={() => undefined} freshIds={['a5']} />
      </PanelSection>
      <PanelSection>
        <StyleShelf items={MOCK_ART_STYLES} value={touch} onPick={setTouch} recommended={['gloss3d', 'sticker']} />
      </PanelSection>
      <PanelSection title="協力者の呼び方" note="すしの名前">
        <div class={s.stack}>
          {(['A', 'B', 'C'] as const).map((k) => (
            <div class={s.slotRow} key={k}>
              <span class={s.slotKey}>{k}</span>
              <span class={s.slotName}>{names[k] || 'まだ決めていません'}</span>
            </div>
          ))}
        </div>
        <div class={s.chipRow}>
          {choices.map((c) => (
            <Chip key={c} label={c} selected={names.C === c} onClick={() => setNames({ ...names, C: c })} disabled={(names.A === c || names.B === c) && names.C !== c} />
          ))}
        </div>
      </PanelSection>
    </PanelShell>
  );
}

// ───────── 6 仕上げ ─────────

export function ShiagePanel({ isHost, onSave, saving, onDistance }: { isHost: boolean; onSave?: () => void; saving?: boolean; onDistance?: () => void }) {
  const checks: { ok: boolean; main: string; sub: string }[] = [
    { ok: true, main: '用紙に収まっています', sub: 'はみ出しはありません' },
    { ok: true, main: '文字が読める大きさです', sub: 'いちばん小さい文字でも、3m離れて読めます' },
    { ok: false, main: '用紙からはみ出したイラストが1つあります', sub: '「ちょうちん」を用紙の中へ動かしてください' },
  ];
  return (
    <PanelShell
      mission="shiage"
      title="仕上げる"
      goal="離れて見て確認し、保存します"
      who={STEP_WHO.shiage}
      guide={<Guide step="shiage" isHost={isHost} peek="maguro" />}
      primary={
        isHost ? (
          <div class={s.footCol}>
            <Button variant="primary" size="lg" block icon="save" busy={saving} onClick={onSave} data-testid="save" data-guide="finish">
              完成にする
            </Button>
            <Button variant="plain" block icon="sheet">
              PDFを作成
            </Button>
          </div>
        ) : (
          <Button variant="plain" size="lg" block icon="save" busy={saving} onClick={onSave} data-testid="save">
            保存
          </Button>
        )
      }
      data-testid="panel-shiage"
    >
      <PanelSection>
        <Button variant="plain" block icon="eye" onClick={onDistance} data-guide="distance">
          3m離れて見る
        </Button>
      </PanelSection>
      <PanelSection title="チェック項目">
        <ul class={s.checks} data-guide="checks">
          {checks.map((c) => (
            <li key={c.main} class={`${s.check} ${c.ok ? s.checkOk : s.checkWarn}`}>
              <span class={s.checkMark}>
                <Icon name={c.ok ? 'check' : 'alert'} size={14} stroke={3} />
              </span>
              <span class={s.checkText}>
                <span class={s.checkMain}>{c.main}</span>
                <span class={s.checkSub}>{c.sub}</span>
              </span>
            </li>
          ))}
        </ul>
      </PanelSection>
    </PanelShell>
  );
}

// ───────── ホストメニュー ─────────

export interface HostDrawerProps {
  open: boolean;
  onClose: () => void;
  mission: MissionId;
  onJump?: (id: MissionId) => void;
  endsAt?: number;
  now?: number;
}

/** ホストメニュー（骨組み）。授業前の準備・進め方・言葉でリクエスト・ロック・保存したデザイン・QR */
export function HostDrawer({ open, onClose, mission, onJump, endsAt = 0, now }: HostDrawerProps) {
  const [accept, setAccept] = useState(true);
  const [locked, setLocked] = useState(false);
  const ci = MISSIONS.findIndex((m) => m.id === mission);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="ホストメニュー"
      foot={
        <Button variant="primary" block icon="sheet">
          PDFを作成
        </Button>
      }
      data-testid="host-drawer"
    >
      <section class={s.hostSection}>
        <HostChecklist items={MOCK_HOST_CHECKS} onAction={() => undefined} />
      </section>
      <section class={s.hostSection}>
        <h3 class={s.hostTitle}>進め方</h3>
        <div class={s.hostMissions}>
          {MISSIONS.map((m, i) => (
            <div key={m.id} class={`${s.hostMission} ${m.id === mission ? s.hostMissionNow : ''}`}>
              <Plate mission={m.id} state={i < ci ? 'done' : m.id === mission ? 'current' : 'upcoming'} size={30} />
              <span class={s.hostMissionName}>{m.name}</span>
              {m.id === mission ? (
                endsAt ? <Timer endsAt={endsAt} minutes={m.minutes} now={now} /> : null
              ) : (
                <Button size="sm" variant="quiet" onClick={() => onJump?.(m.id)}>
                  全員をこのステップへ
                </Button>
              )}
            </div>
          ))}
        </div>
      </section>
      <section class={s.hostSection}>
        <h3 class={s.hostTitle}>言葉でリクエスト</h3>
        <Switch label="リクエストを受け付ける" hint="このパソコンのブラウザを閉じると止まります" checked={accept} onChange={setAccept} />
      </section>
      <section class={s.hostSection}>
        <h3 class={s.hostTitle}>ロック</h3>
        <Switch label="ロックする" hint="ホスト以外は編集できなくなります" checked={locked} onChange={setLocked} />
      </section>
      <section class={s.hostSection}>
        <h3 class={s.hostTitle}>保存したデザイン</h3>
        {[
          { name: 'スタイルを決定', when: '10分前', theme: THEMES.find((x) => x.id === 'mint') ?? THEMES[0]! },
          { name: 'レイアウトの終わり', when: '22分前', theme: THEMES[0]! },
        ].map((x) => (
          <div class={s.snap} key={x.name}>
            <span class={s.snapThumb}>
              <MiniSheet>
                <ThumbPoster theme={x.theme} />
              </MiniSheet>
            </span>
            <span class={s.snapText}>
              <span class={s.snapName}>{x.name}</span>
              <span class={s.snapWhen}>{x.when}</span>
            </span>
            <Button size="sm" variant="quiet" icon="undo">
              この状態に戻す
            </Button>
          </div>
        ))}
      </section>
      <section class={s.hostSection}>
        <h3 class={s.hostTitle}>招待用のQRコード</h3>
        <QRCard url="https://example.github.io/sushi/#r=demo0room0for0sushi&k=dummy" size={132} />
      </section>
    </Sheet>
  );
}

/** パネルの中の色選び（見本） */
export function DemoSwatches() {
  return (
    <div style={{ display: 'flex', gap: '2px' }}>
      <Swatch color="#19b394" name="ミント" selected />
      <Swatch color="#2f5fd0" name="コバルト" />
      <Swatch color="#ff6f91" name="いちご" />
    </div>
  );
}

export { MOCK_DRAWINGS };
