/**
 * ルームの画面の見本（見本帳用）。部品がどう組み合わさるかを、動くかたちで見せる。
 * 本番の画面は src/app が作る。ここはデータの層につながない。
 */
import { useRef, useState } from 'preact/hooks';
import { THEMES } from '../../presets/themes.ts';
import { MISSIONS, type MissionId } from '../../contracts/room.ts';
import { SushiCursor } from '../primitives/avatar.tsx';
import { ChoiceTile, Swatch } from '../primitives/choices.tsx';
import { Popover, ToastStack, type ToastItem } from '../primitives/overlay.tsx';
import type { Box } from '../primitives/placement.ts';
import { RoomBar } from '../composites/bar.tsx';
import { RoomFrame } from '../composites/panel.tsx';
import { Stage, StageControls, StageSheet, TryBar, type Distance } from '../composites/stage.tsx';
import { AskBox, PartChoices } from '../composites/ask.tsx';
import { Celebration } from '../composites/celebrate.tsx';
import { CoachTip } from '../guide/CoachTip.tsx';
import { HelpSheet } from '../guide/HelpSheet.tsx';
import { DaimokuPanel, FuniPanel, HostDrawer, LobbyPanel, NarabePanel, ShiagePanel, SushiPanel } from './panels.tsx';
import { MOCK_MEMBERS, MOCK_TASKS, RealPoster } from './mock.tsx';
import s from './screens.module.css';

/** 見出しの飾りの小さな見本 */
function HeadingArt({ kind }: { kind: 'plain' | 'underline' | 'band' | 'tab' | 'marker' }) {
  return (
    <svg width="52" height="34" viewBox="0 0 52 34" aria-hidden="true">
      {kind === 'band' && <rect x="4" y="9" width="44" height="16" rx="3" fill="#19b394" />}
      {kind === 'marker' && <rect x="6" y="16" width="38" height="9" rx="4" fill="#ffd95a" />}
      {kind === 'tab' && <rect x="4" y="9" width="6" height="16" rx="2" fill="#19b394" />}
      <rect x={kind === 'tab' ? 14 : 8} y="13" width="28" height="8" rx="3" fill={kind === 'band' ? '#fff' : '#2a2f45'} />
      {kind === 'underline' && <rect x="8" y="25" width="36" height="3" rx="1.5" fill="#19b394" />}
    </svg>
  );
}

type PartHit = { id: string; name: string; left: number; top: number; w: number; h: number };
const HITS: PartHit[] = [
  { id: 'title', name: 'タイトル', left: 3.5, top: 3.5, w: 60, h: 13 },
  { id: 'heading', name: '見出し', left: 3.5, top: 20.5, w: 22, h: 5.5 },
  { id: 'card', name: '図のカード', left: 68, top: 70, w: 14, h: 10 },
];

export interface RoomMockProps {
  initialMission?: MissionId;
  isHost?: boolean;
  /** 見本の時刻（止めておくため） */
  now?: number;
  /** はじめからプレビュー中にしておくスタイル（見本の写真用） */
  initialTrying?: string | null;
  /** はじめに出しておく最初の 1 回のヒント（見本の写真用） */
  initialHint?: boolean;
}

export function RoomMock({ initialMission = 'funiki', isHost = true, now, initialTrying = null, initialHint = false }: RoomMockProps) {
  const t0 = useRef(now ?? Date.now());
  const [mission, setMission] = useState<MissionId>(initialMission);
  const [viewing, setViewing] = useState<MissionId>(initialMission);
  const [trying, setTrying] = useState<string | null>(initialTrying);
  const [applied, setApplied] = useState('katsuji');
  const [sweep, setSweep] = useState(0);
  const [toasts, setToasts] = useState<ToastItem[]>([{ id: 't0', text: 'きいさんがレイアウトを変更しました', who: { kind: 'ebi', name: 'きい' }, duration: 0 }]);
  const [zoom, setZoom] = useState(0.18);
  const [dist, setDist] = useState<Distance | null>(null);
  const [host, setHost] = useState(false);
  const [help, setHelp] = useState(false);
  const [hint, setHint] = useState(initialHint);
  const [comparing, setComparing] = useState(false);
  const [part, setPart] = useState<{ hit: PartHit; rect: Box; bounds?: Box } | null>(null);
  const [heading, setHeading] = useState<'plain' | 'underline' | 'band' | 'tab' | 'marker'>('tab');
  const [askText, setAskText] = useState('');
  const [celebrate, setCelebrate] = useState<null | { kind: 'decided' | 'saved'; text?: string }>(null);
  const [saving, setSaving] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);

  const order = THEMES.map((x) => x.id);
  const shown = trying && !comparing ? trying : applied;
  const theme = THEMES.find((x) => x.id === shown) ?? THEMES[0]!;
  const tryingTheme = trying ? THEMES.find((x) => x.id === trying) : null;
  const m = MISSIONS.find((x) => x.id === mission)!;
  const endsAt = t0.current + m.minutes * 60_000 - 3_000;
  const tasks = MOCK_TASKS[isHost ? 'host' : 'member'][viewing] ?? [];
  const guideNow = tasks.find((x) => x.state === 'now')?.guide ?? null;

  const toast = (x: Omit<ToastItem, 'id'>) => setToasts((l) => [...l, { ...x, id: String(Date.now() + Math.random()) }]);

  const panel =
    viewing === 'lobby' ? (
      <LobbyPanel isHost={isHost} onStart={() => go('daimoku')} />
    ) : viewing === 'daimoku' ? (
      <DaimokuPanel isHost={isHost} onDecide={(text) => setCelebrate({ kind: 'decided', text })} />
    ) : viewing === 'narabe' ? (
      <NarabePanel overflowCm={2.1} isHost={isHost} />
    ) : viewing === 'funiki' ? (
      <FuniPanel
        isHost={isHost}
        trying={trying}
        onTry={(id) => {
          setTrying(id);
          if (id && !trying) setHint(true);
        }}
      />
    ) : viewing === 'sushi' ? (
      <SushiPanel isHost={isHost} />
    ) : (
      <ShiagePanel
        isHost={isHost}
        saving={saving}
        onDistance={() => setDist('3')}
        onSave={() => {
          setSaving(true);
          setTimeout(() => {
            setSaving(false);
            setCelebrate({ kind: 'saved' });
          }, 700);
        }}
      />
    );

  function go(id: MissionId) {
    setMission(id);
    setViewing(id);
  }

  const idx = tryingTheme ? order.indexOf(tryingTheme.id) : -1;
  const stepTo = (d: number) => {
    const next = THEMES[idx + d];
    if (next) setTrying(next.id);
  };

  return (
    <div class={`ui-root ${s.roomRoot}`} data-guide-now={guideNow ?? undefined}>
      <RoomFrame
        bar={
          <RoomBar
            mission={mission}
            viewing={viewing}
            isHost={isHost}
            onStep={(id) => (isHost ? go(id) : setViewing(id))}
            onNext={() => {
              const i = MISSIONS.findIndex((x) => x.id === mission);
              const next = MISSIONS[i + 1];
              if (next) go(next.id);
            }}
            nextReady={false}
            endsAt={endsAt}
            now={now}
            members={isHost ? MOCK_MEMBERS : MOCK_MEMBERS.map((x) => ({ ...x, host: x.uid === 'u5' }))}
            connection="online"
            canUndo
            undoHint="スタイルを「活字」に戻す"
            onUndo={() => toast({ text: '1つ前の状態に戻しました', tone: 'ok' })}
            onHost={() => setHost(true)}
            onHelp={() => setHelp(true)}
          />
        }
        stage={
          <div ref={stageRef}>
            <Stage
              dock={[
                <StageControls
                  key="controls"
                  zoom={dist === 'real' ? 1 : zoom}
                  onZoomIn={() => setZoom((z) => Math.min(1, z * 1.25))}
                  onZoomOut={() => setZoom((z) => Math.max(0.08, z / 1.25))}
                  onFit={() => setZoom(0.18)}
                  distance={dist}
                  onDistance={setDist}
                />,
                tryingTheme ? (
                  <TryBar
                    key="try"
                    what={`スタイル「${tryingTheme.name}」`}
                    step={{ prev: idx > 0 ? () => stepTo(-1) : undefined, next: idx < THEMES.length - 1 ? () => stepTo(1) : undefined, at: `${idx + 1}/${THEMES.length}` }}
                    onCompare={setComparing}
                    comparing={comparing}
                    onCancel={() => {
                      setTrying(null);
                      setHint(false);
                    }}
                    onApply={() => {
                      const before = applied;
                      setApplied(tryingTheme.id);
                      setTrying(null);
                      setHint(false);
                      setSweep((n) => n + 1);
                      toast({ who: { kind: 'tamago', name: 'みつ' }, text: '全員に反映しました', action: { label: '元に戻す', icon: 'undo', onClick: () => setApplied(before) } });
                    }}
                  />
                ) : null,
              ]}
              notices={<ToastStack toasts={toasts} onDismiss={(id) => setToasts((l) => l.filter((x) => x.id !== id))} placement="dock" max={tryingTheme ? 1 : 2} />}
              chrome={
                celebrate ? (
                  <Celebration kind={celebrate.kind} text={celebrate.text} note={celebrate.kind === 'saved' ? 'いつでも、この状態に戻せます' : 'ポスターのタイトルになりました'} onDone={() => setCelebrate(null)} />
                ) : undefined
              }
            >
              <StageSheet
                orientation="landscape"
                trying={!!tryingTheme && !comparing}
                sweepKey={sweep || undefined}
                overlay={
                  <>
                    {/* 部分ごとに調整: 部分の当たり（本番は編集の舞台が受ける） */}
                    {HITS.map((h) => (
                      <button
                        type="button"
                        key={h.id}
                        data-part-hit={h.id}
                        aria-label={`${h.name}を調整`}
                        class={s.hit}
                        data-active={part?.hit.id === h.id ? 'true' : 'false'}
                        style={{ left: `${h.left}%`, top: `${h.top}%`, width: `${h.w}%`, height: `${h.h}%` }}
                        onClick={(e) => {
                          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                          const st = stageRef.current?.getBoundingClientRect();
                          setPart({ hit: h, rect: { x: r.left, y: r.top, w: r.width, h: r.height }, bounds: st ? { x: st.left, y: st.top, w: st.width, h: st.height } : undefined });
                        }}
                      />
                    ))}
                    <div class={s.cursors} aria-hidden="true">
                      <span class={s.cursorAt} style={{ left: '30%', top: '40%' }}>
                        <SushiCursor kind="kappa" name="あお" />
                      </span>
                      <span class={s.cursorAt} style={{ left: '73%', top: '62%' }}>
                        <SushiCursor kind="ebi" name="きい" />
                      </span>
                    </div>
                  </>
                }
              >
                <RealPoster theme={theme} />
              </StageSheet>
            </Stage>
          </div>
        }
        panel={panel}
      />
      <CoachTip
        open={hint && !!tryingTheme}
        target="apply-all"
        text="いまは自分の画面だけのプレビューです。「全員に反映」で、みんなのポスターが変わります"
        onClose={() => setHint(false)}
      />
      <Popover
        open={!!part}
        anchor={part?.rect ?? null}
        bounds={part?.bounds}
        onClose={() => setPart(null)}
        label={`${part?.hit.name ?? ''}を調整`}
        keepOpenOn={(el) => !!el.closest('[data-part-hit]')}
        data-testid="part-popover"
      >
        <PartChoices
          title={part?.hit.name ?? ''}
          onClose={() => setPart(null)}
          groups={[
            {
              label: '飾り',
              children: (['plain', 'underline', 'band', 'tab', 'marker'] as const).map((k) => (
                <ChoiceTile
                  key={k}
                  art={<HeadingArt kind={k} />}
                  caption={{ plain: 'なし', underline: '下線', band: '帯', tab: 'つまみ', marker: 'マーカー' }[k]}
                  selected={heading === k}
                  onClick={() => setHeading(k)}
                />
              )),
            },
            {
              label: '色',
              swatches: true,
              children: ['#19b394', '#2f5fd0', '#ff6f91', '#2a2f45', '#e0a000', '#8a5cd0'].map((c, i) => (
                <Swatch key={c} color={c} name={['ミント', 'コバルト', 'いちご', 'インク', 'からし', 'ぶどう'][i]!} selected={i === 0} />
              )),
            },
          ]}
          ask={<AskBox compact value={askText} onInput={setAskText} onSubmit={() => setAskText('')} />}
        />
      </Popover>
      <HostDrawer open={host} onClose={() => setHost(false)} mission={mission} onJump={go} endsAt={endsAt} now={now} />
      <HelpSheet open={help} onClose={() => setHelp(false)} current={MISSIONS.findIndex((x) => x.id === mission) + 1} isHost={isHost} />
    </div>
  );
}
