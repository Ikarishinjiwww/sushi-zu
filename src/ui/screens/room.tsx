/**
 * 部屋の画面の見本（見本帳用）。部品がどう組み合わさるかを、動くかたちで見せる。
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
import { DaimokuPanel, FuniPanel, HostDrawer, LobbyPanel, NarabePanel, ShiagePanel, SushiPanel } from './panels.tsx';
import { MOCK_MEMBERS, MockPoster } from './mock.tsx';
import s from './screens.module.css';

/** 見出しの飾りの小さな見本 */
function HeadingArt({ kind }: { kind: 'plain' | 'underline' | 'band' | 'tab' | 'marker' }) {
  return (
    <svg width="52" height="34" viewBox="0 0 52 34" aria-hidden="true">
      {kind === 'band' && <rect x="4" y="9" width="44" height="16" rx="2" fill="#223a70" />}
      {kind === 'marker' && <rect x="6" y="16" width="38" height="9" rx="4" fill="#f2c14e" />}
      {kind === 'tab' && <rect x="4" y="9" width="6" height="16" rx="1.5" fill="#223a70" />}
      <rect x={kind === 'tab' ? 14 : 8} y="13" width="28" height="8" rx="3" fill={kind === 'band' ? '#fff' : '#1b1b1b'} />
      {kind === 'underline' && <rect x="8" y="25" width="36" height="3" rx="1.5" fill="#223a70" />}
    </svg>
  );
}

type PartHit = { id: string; name: string; left: number; top: number; w: number; h: number };
const HITS: PartHit[] = [
  { id: 'title', name: '題目', left: 3.7, top: 5.2, w: 92.6, h: 15 },
  { id: 'heading', name: '見出し', left: 3.7, top: 23.5, w: 29, h: 5.5 },
  { id: 'card', name: '図のカード', left: 12.5, top: 63.5, w: 14, h: 9 },
];

export interface RoomMockProps {
  initialMission?: MissionId;
  isHost?: boolean;
  /** 見本の時刻（止めておくため） */
  now?: number;
}

export function RoomMock({ initialMission = 'funiki', isHost = true, now }: RoomMockProps) {
  const t0 = useRef(now ?? Date.now());
  const [mission, setMission] = useState<MissionId>(initialMission);
  const [viewing, setViewing] = useState<MissionId>(initialMission);
  const [trying, setTrying] = useState<string | null>(null);
  const [applied, setApplied] = useState('shoyu');
  const [sweep, setSweep] = useState(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [zoom, setZoom] = useState(0.18);
  const [dist, setDist] = useState<Distance | null>(null);
  const [host, setHost] = useState(false);
  const [part, setPart] = useState<{ hit: PartHit; rect: Box; bounds?: Box } | null>(null);
  const [heading, setHeading] = useState<'plain' | 'underline' | 'band' | 'tab' | 'marker'>('tab');
  const [askText, setAskText] = useState('');
  const [celebrate, setCelebrate] = useState<null | { kind: 'decided' | 'saved'; text?: string }>(null);
  const [saving, setSaving] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);

  const theme = THEMES.find((t) => t.id === (trying ?? applied)) ?? THEMES[0]!;
  const tryingTheme = trying ? THEMES.find((t) => t.id === trying) : null;
  const m = MISSIONS.find((x) => x.id === mission)!;
  const endsAt = t0.current + m.minutes * 60_000 - 75_000;
  const panelMission = viewing;

  const toast = (x: Omit<ToastItem, 'id'>) => setToasts((l) => [...l, { ...x, id: String(Date.now() + Math.random()) }]);

  const panel =
    panelMission === 'lobby' ? (
      <LobbyPanel isHost={isHost} onStart={() => go('daimoku')} />
    ) : panelMission === 'daimoku' ? (
      <DaimokuPanel isHost={isHost} onDecide={(text) => setCelebrate({ kind: 'decided', text })} />
    ) : panelMission === 'narabe' ? (
      <NarabePanel overflowCm={3.2} />
    ) : panelMission === 'funiki' ? (
      <FuniPanel trying={trying} onTry={setTrying} />
    ) : panelMission === 'sushi' ? (
      <SushiPanel />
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

  return (
    <>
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
            endsAt={endsAt}
            now={now}
            members={MOCK_MEMBERS}
            connection="online"
            canUndo
            undoHint="ふんいきを しょうゆ にもどす"
            onUndo={() => toast({ text: 'ひとつ前にもどした', tone: 'ok' })}
            onHost={() => setHost(true)}
          />
        }
        stage={
          <div ref={stageRef}>
            <Stage
              chrome={
                <>
                  {tryingTheme && (
                    <TryBar
                      what={`ふんいき: ${tryingTheme.name}`}
                      onCancel={() => setTrying(null)}
                      onApply={() => {
                        setApplied(tryingTheme.id);
                        setTrying(null);
                        setSweep((n) => n + 1);
                        toast({ who: { kind: 'maguro', name: 'あお' }, text: `あお が ${tryingTheme.name} を当てた`, action: { label: 'もどす', icon: 'undo', onClick: () => setApplied(applied) } });
                      }}
                    />
                  )}
                  <StageControls
                    zoom={dist === 'real' ? 1 : zoom}
                    onZoomIn={() => setZoom((z) => Math.min(1, z * 1.25))}
                    onZoomOut={() => setZoom((z) => Math.max(0.08, z / 1.25))}
                    onFit={() => setZoom(0.18)}
                    distance={dist}
                    onDistance={setDist}
                  />
                  <ToastStack toasts={toasts} onDismiss={(id) => setToasts((l) => l.filter((x) => x.id !== id))} />
                  {celebrate && <Celebration kind={celebrate.kind} text={celebrate.text} note={celebrate.kind === 'saved' ? 'いつでも、ここにもどれる' : 'ポスターの題目になった'} onDone={() => setCelebrate(null)} />}
                </>
              }
            >
              <StageSheet
                orientation="landscape"
                trying={!!tryingTheme}
                sweepKey={sweep || undefined}
                overlay={
                  <>
                    {/* さわって変える: 部分の当たり（本番は編集の舞台が受ける） */}
                    {HITS.map((h) => (
                      <button
                        type="button"
                        data-part-hit={h.id}
                        aria-label={`${h.name}を変える`}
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
                      <span class={s.cursorAt} style={{ left: '42%', top: '27%' }}>
                        <SushiCursor kind="tamago" name="みつ" />
                      </span>
                      <span class={s.cursorAt} style={{ left: '62%', top: '66%' }}>
                        <SushiCursor kind="kappa" name="りく" note="うごかし中" />
                      </span>
                    </div>
                  </>
                }
              >
                <MockPoster theme={theme} />
              </StageSheet>
            </Stage>
          </div>
        }
        panel={panel}
      />
      <Popover
        open={!!part}
        anchor={part?.rect ?? null}
        bounds={part?.bounds}
        onClose={() => setPart(null)}
        label={`${part?.hit.name ?? ''}を変える`}
        keepOpenOn={(t) => !!t.closest('[data-part-hit]')}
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
              children: ['#223a70', '#b5452c', '#3a7f47', '#1f1b16', '#c99700', '#7e5230'].map((c, i) => (
                <Swatch color={c} name={['藍', '朱', 'わさび', '墨', 'からし', 'くり'][i]!} selected={i === 0} />
              )),
            },
          ]}
          ask={<AskBox compact value={askText} onInput={setAskText} onSubmit={() => setAskText('')} placeholder="ことばでたのむ" />}
        />
      </Popover>
      <HostDrawer open={host} onClose={() => setHost(false)} mission={mission} onJump={go} endsAt={endsAt} now={now} />
    </>
  );
}
