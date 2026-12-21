/**
 * ミッションごとのパネルの「見本の組み立て」（見本のデータで描く。データの層はまだつながない）。
 * 本番の画面（src/app）は、これを手本に組み立てる。
 */
import { useState } from 'preact/hooks';
import { THEMES } from '../../presets/themes.ts';
import { MISSIONS, type MissionId } from '../../contracts/room.ts';
import { Icon } from '../art/icons.tsx';
import { Button } from '../primitives/Button.tsx';
import { Chip, Swatch } from '../primitives/choices.tsx';
import { Segmented, Stepper, Switch } from '../primitives/inputs.tsx';
import { QRCard } from '../primitives/qr.tsx';
import { Sheet } from '../primitives/overlay.tsx';
import { MemberList, ConnectionDot, Timer, type MemberView } from '../composites/bar.tsx';
import { PanelSection, PanelShell } from '../composites/panel.tsx';
import { FitMeter } from '../composites/stage.tsx';
import { LayoutSketch, PresetCard, ThemeCard, VoteCard, cardGrid, MiniSheet } from '../composites/cards.tsx';
import { Lane } from '../composites/lane.tsx';
import { AskBox, OptionCards, type AskStatus } from '../composites/ask.tsx';
import { Plate } from '../composites/plates.tsx';
import { MOCK_DRAWINGS, MOCK_LANE, MOCK_MEMBERS, MOCK_TITLES, MockPoster } from './mock.tsx';
import s from './screens.module.css';

const people = (uids: string[]) =>
  MOCK_MEMBERS.filter((m) => uids.includes(m.uid)).map((m) => ({ kind: m.avatar, name: m.name }));

// ───────── 0 あつまる ─────────

export function LobbyPanel({ isHost, members = MOCK_MEMBERS, onStart }: { isHost: boolean; members?: MemberView[]; onStart?: () => void }) {
  return (
    <PanelShell
      mission="lobby"
      title="みんなが入るのを待つ"
      goal="スマホのカメラで QR をうつすか、リンクを開くと入れる"
      primary={
        isHost ? (
          <Button variant="primary" size="lg" block iconEnd="chevronRight" onClick={onStart}>
            そろった。はじめる
          </Button>
        ) : undefined
      }
      primaryNote={isHost ? `${members.length} 人が入っている` : undefined}
      data-testid="panel-lobby"
    >
      <PanelSection>
        <QRCard url="https://example.github.io/sushi/#r=demo0room0for0sushi&k=dummy" size={150} />
      </PanelSection>
      <PanelSection title="部屋にいる人" note={`${members.length} 人`}>
        <MemberList members={members} waitingSlots={Math.max(0, 5 - members.length)} />
      </PanelSection>
      {!isHost && (
        <PanelSection>
          <p class={cardGrid.hint}>進行役が「はじめる」を押すと、最初のミッションになる</p>
        </PanelSection>
      )}
    </PanelShell>
  );
}

// ───────── 1 題目 ─────────

export function DaimokuPanel({ isHost, onDecide }: { isHost: boolean; onDecide?: (text: string) => void }) {
  const [mine, setMine] = useState<number | null>(1);
  const [trying, setTrying] = useState<number | null>(null);
  const votes: string[][] = [['u2'], ['u3', 'u4'], []];
  return (
    <PanelShell mission="daimoku" title="題目を 1 つ選ぶ" goal="押すと、ポスターの上で見くらべられる。1 人 1 票" data-testid="panel-daimoku">
      <PanelSection>
        <div class={cardGrid.one}>
          {MOCK_TITLES.map((t, i) => {
            const v = [...votes[i]!, ...(mine === i ? ['u1'] : [])];
            return (
              <VoteCard
                kind={t.kind}
                preview={<span class={s.titlePreview}>{t.text}</span>}
                voters={people(v)}
                total={5}
                voted={mine === i}
                onVote={() => setMine(mine === i ? null : i)}
                trying={trying === i}
                onTry={() => setTrying(trying === i ? null : i)}
                onDecide={isHost ? () => onDecide?.(t.text) : undefined}
              />
            );
          })}
        </div>
      </PanelSection>
    </PanelShell>
  );
}

// ───────── 2 ならべる ─────────

const PRESETS = [
  {
    id: 'three',
    name: '3 つの列',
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
    name: '図を主役に',
    hint: '図を大きく、文字は左に',
    boxes: [
      { x: 0, y: 0, w: 1, h: 0.16, strong: true },
      { x: 0, y: 0.16, w: 0.3, h: 0.84 },
      { x: 0.3, y: 0.16, w: 0.7, h: 0.84, figure: true },
    ],
  },
];

export function NarabePanel({ overflowCm, onFix }: { overflowCm: number; onFix?: () => void }) {
  const [orient, setOrient] = useState<'landscape' | 'portrait'>('landscape');
  const [preset, setPreset] = useState('three');
  const [scale, setScale] = useState(1);
  const [gap, setGap] = useState(1);
  return (
    <PanelShell
      mission="narabe"
      title="ならべ方を決める"
      goal="ブロックはポスターの上で引っぱって入れかえられる"
      peek={<FitMeter overflowCm={overflowCm} fix={overflowCm > 0.5 ? { label: '文字を 1 段小さくする', onClick: () => onFix?.() } : undefined} />}
      data-testid="panel-narabe"
    >
      <PanelSection title="紙の向き">
        <Segmented
          block
          label="紙の向き"
          value={orient}
          onChange={setOrient}
          options={[
            { value: 'landscape', label: 'よこ' },
            { value: 'portrait', label: 'たて' },
          ]}
        />
      </PanelSection>
      <PanelSection title="ならべ方">
        <div class={cardGrid.two}>
          {PRESETS.map((p) => (
            <PresetCard name={p.name} hint={p.hint} preview={<LayoutSketch boxes={p.boxes} />} selected={preset === p.id} onSelect={() => setPreset(p.id)} />
          ))}
        </div>
      </PanelSection>
      <PanelSection title="大きさとすき間">
        <Stepper label="文字の大きさ" value={scale} min={0.85} max={1.15} step={0.05} onChange={setScale} format={(v) => (Math.abs(v - 1) < 0.01 ? 'ふつう' : `${Math.round(v * 100)}%`)} />
        <Stepper label="すき間" value={gap} min={0.9} max={1.1} step={0.05} onChange={setGap} format={(v) => (Math.abs(v - 1) < 0.01 ? 'ふつう' : v < 1 ? 'つめる' : 'ゆったり')} />
      </PanelSection>
    </PanelShell>
  );
}

// ───────── 3 ふんいき ─────────

export const ASK_EXAMPLES = ['もう少しあたたかく', '夜の屋台っぽく', '線を太く、元気に', '落ちついた和の色'];

export function FuniPanel({ trying, onTry, askStatus = { kind: 'idle' }, showOptions }: { trying: string | null; onTry: (id: string | null) => void; askStatus?: AskStatus; showOptions?: boolean }) {
  const [text, setText] = useState('');
  const [likes, setLikes] = useState<Record<string, boolean>>({ noren: true });
  const [picked, setPicked] = useState<number | null>(null);
  const likers: Record<string, string[]> = { noren: ['u2', 'u4'], kaiten: ['u3'], 'washi-sumi': [], shoyu: ['u5'] };
  const list = THEMES.filter((t) => ['noren', 'kaiten', 'washi-sumi', 'shoyu', 'wasabi', 'yatai'].includes(t.id)).slice(0, 6);
  return (
    <PanelShell
      mission="funiki"
      title="ふんいきを選ぶ"
      goal="押すと自分だけにためせる。気に入ったら、みんなに当てる"
      primary={<AskBox compact value={text} onInput={setText} onSubmit={() => setText('')} status={askStatus} onRetry={() => undefined} placeholder="ことばでたのむ" />}
      primaryNote={askStatus.kind === 'idle' ? '書かずに送ると、よくする案が 3 つ出る' : undefined}
      data-testid="panel-funiki"
    >
      {showOptions && (
        <PanelSection>
          <OptionCards
            say="3 つ考えてみた"
            reqId="demo"
            picked={picked}
            onPick={setPicked}
            onAgain={() => undefined}
            options={THEMES.slice(5, 8).map((t, i) => ({
              kind: 'theme' as const,
              label: t.name,
              reason: ['赤みを足して、湯気の立つ感じに', '木の色を地にして、手ざわりを出した', '夜の明かりで、題目を光らせた'][i],
              preview: <MockPoster theme={t} detail="thumb" />,
            }))}
          />
        </PanelSection>
      )}
      <PanelSection title="ふんいき" note={`${list.length} 種類`}>
        <div class={cardGrid.two}>
          {list.map((t) => {
            const by = [...(likers[t.id] ?? []), ...(likes[t.id] ? ['u1'] : [])];
            return (
              <ThemeCard
                name={t.name}
                preview={<MockPoster theme={t} detail="thumb" />}
                trying={trying === t.id}
                applied={t.id === 'shoyu'}
                likedBy={people(by)}
                liked={!!likes[t.id]}
                onLike={() => setLikes({ ...likes, [t.id]: !likes[t.id] })}
                onTry={() => onTry(trying === t.id ? null : t.id)}
              />
            );
          })}
        </div>
      </PanelSection>
    </PanelShell>
  );
}

// ───────── 4 すしと絵 ─────────

export function SushiPanel() {
  const [names, setNames] = useState<Record<string, string>>({ A: 'まぐろ', B: 'たまご', C: '' });
  const choices = ['まぐろ', 'たまご', 'いくら', 'えび', 'かっぱ'];
  return (
    <PanelShell
      mission="sushi"
      title="絵をのせる"
      goal="スマホで撮った絵がレーンに流れてくる。ポスターへ引っぱって置く"
      primary={
        <Button variant="plain" block icon="phone">
          スマホで撮る（QR を出す）
        </Button>
      }
      data-testid="panel-sushi"
    >
      <PanelSection title="レーン" note="引っぱって置く">
        <Lane items={MOCK_LANE} onAdd={() => undefined} freshIds={['a5']} />
      </PanelSection>
      <PanelSection title="協力者の呼び名" note="すしの名前で呼ぶ">
        <div class={s.stack}>
          {(['A', 'B', 'C'] as const).map((k) => (
            <div class={s.slotRow}>
              <span class={s.slotKey}>{k}</span>
              <span class={s.slotName}>{names[k] || 'まだ決めていない'}</span>
            </div>
          ))}
        </div>
      </PanelSection>
      <PanelSection title="C さんの呼び名">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {choices.map((c) => (
            <Chip label={c} selected={names.C === c} onClick={() => setNames({ ...names, C: c })} disabled={(names.A === c || names.B === c) && names.C !== c} />
          ))}
        </div>
      </PanelSection>
    </PanelShell>
  );
}

// ───────── 5 しあげ ─────────

export function ShiagePanel({ isHost, onSave, saving, onDistance }: { isHost: boolean; onSave?: () => void; saving?: boolean; onDistance?: () => void }) {
  const checks: { ok: boolean; main: string; sub: string }[] = [
    { ok: true, main: '紙におさまっている', sub: 'はみ出しはない' },
    { ok: true, main: '文字が読める大きさ', sub: 'いちばん小さい字でも 3 m から読める' },
    { ok: false, main: '紙からはみ出した絵が 1 枚ある', sub: '「ちょうちん」を紙の中へ動かすと、しあがる' },
  ];
  return (
    <PanelShell
      mission="shiage"
      title="遠くから見て、のこす"
      goal="会場で見る人の目で、最後に確かめる"
      primary={
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <Button variant="primary" size="lg" block icon="save" busy={saving} onClick={onSave} data-testid="save">
            このデザインをのこす
          </Button>
          {isHost && (
            <Button variant="plain" block icon="sheet">
              PDF にする
            </Button>
          )}
        </div>
      }
      data-testid="panel-shiage"
    >
      <PanelSection>
        <Button variant="plain" block icon="far" onClick={onDistance}>
          3 m はなれて見る
        </Button>
      </PanelSection>
      <PanelSection title="チェック">
        <ul class={s.checks}>
          {checks.map((c) => (
            <li class={`${s.check} ${c.ok ? s.checkOk : s.checkWarn}`}>
              <span class={s.checkMark}>
                <Icon name={c.ok ? 'check' : 'alert'} size={15} stroke={2.6} />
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

// ───────── 進行役の引き出し ─────────

export interface HostDrawerProps {
  open: boolean;
  onClose: () => void;
  mission: MissionId;
  onJump?: (id: MissionId) => void;
  endsAt?: number;
  now?: number;
}

/** 進行役の道具（骨組み）。進行・部屋に入る・ことばでたのむ・しあげ・のこしたもの */
export function HostDrawer({ open, onClose, mission, onJump, endsAt = 0, now }: HostDrawerProps) {
  const [accept, setAccept] = useState(true);
  const [locked, setLocked] = useState(false);
  const ci = MISSIONS.findIndex((m) => m.id === mission);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="進行役の道具"
      lead={<Icon name="flag" size={22} />}
      foot={
        <Button variant="primary" block icon="sheet">
          PDF にする
        </Button>
      }
      data-testid="host-drawer"
    >
      <section class={s.hostSection}>
        <h3 class={s.hostTitle}>進め方</h3>
        <div class={s.hostMissions}>
          {MISSIONS.map((m, i) => (
            <div class={`${s.hostMission} ${m.id === mission ? s.hostMissionNow : ''}`}>
              <Plate mission={m.id} state={i < ci ? 'done' : m.id === mission ? 'plain' : 'upcoming'} size={26} light />
              <span class={s.hostMissionName}>{m.name}</span>
              {m.id === mission ? (
                endsAt ? <Timer endsAt={endsAt} minutes={m.minutes} now={now} light /> : null
              ) : (
                <Button size="sm" variant="quiet" onClick={() => onJump?.(m.id)}>
                  ここへ進める
                </Button>
              )}
            </div>
          ))}
        </div>
      </section>
      <section class={s.hostSection}>
        <h3 class={s.hostTitle}>ことばでたのむ</h3>
        <div class={s.hostRow}>
          <ConnectionDot state={accept ? 'online' : 'solo'} />
          <span class={s.hostRowText}>{accept ? 'このパソコンが受けつけている' : '受けつけていない（手で選ぶ道具は使える）'}</span>
          <Button size="sm" variant="plain" icon="lock">
            鍵
          </Button>
        </div>
        <Switch label="たのみごとを受けつける" hint="このパソコンを閉じると止まる" checked={accept} onChange={setAccept} />
      </section>
      <section class={s.hostSection}>
        <h3 class={s.hostTitle}>しあげ</h3>
        <Switch label="鍵をかける" hint="進行役のほかは、変えられなくなる" checked={locked} onChange={setLocked} />
      </section>
      <section class={s.hostSection}>
        <h3 class={s.hostTitle}>のこしたもの</h3>
        {[
          { name: 'ふんいき決定', when: '10 分前', theme: THEMES[1] },
          { name: 'ならべる のおわり', when: '22 分前', theme: THEMES[0] },
        ].map((x) => (
          <div class={s.snap}>
            <span class={s.snapThumb}>
              <MiniSheet>
                <MockPoster theme={x.theme} detail="thumb" />
              </MiniSheet>
            </span>
            <span class={s.snapText}>
              <span class={s.snapName}>{x.name}</span>
              <span class={s.snapWhen}>{x.when}</span>
            </span>
            <Button size="sm" variant="quiet" icon="undo">
              もどす
            </Button>
          </div>
        ))}
      </section>
      <section class={s.hostSection}>
        <h3 class={s.hostTitle}>部屋に入る QR</h3>
        <QRCard url="https://example.github.io/sushi/#r=demo0room0for0sushi&k=dummy" size={132} />
      </section>
    </Sheet>
  );
}

/** パネルの中の色えらび（見本） */
export function DemoSwatches() {
  return (
    <div style={{ display: 'flex', gap: '2px' }}>
      <Swatch color="#223a70" name="藍" selected />
      <Swatch color="#b5452c" name="朱" />
      <Swatch color="#3a7f47" name="わさび" />
    </div>
  );
}

export { MOCK_DRAWINGS };
