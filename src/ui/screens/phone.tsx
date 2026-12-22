import type { ComponentChildren } from 'preact';
import type { SushiAvatar } from '../../contracts/room.ts';
import { Icon } from '../art/icons.tsx';
import { Button, IconButton } from '../primitives/Button.tsx';
import { Segmented, TextField } from '../primitives/inputs.tsx';
import { Sushi } from '../art/sushi.tsx';
import { MISSIONS, type MissionId } from '../../contracts/room.ts';
import s from './screens.module.css';

export interface PhoneBarProps {
  me: { kind: SushiAvatar; name: string };
  mission: MissionId;
  right?: ComponentChildren;
  /** 「？」（使い方）を押したとき。無ければ出さない */
  onHelp?: () => void;
  /** 下の行の代わりに出す 1 行（パソコンにつないだスマホの「みどりさんのスマホ」など） */
  sub?: string;
}

/**
 * スマホの上の帯: 左に自分のアイコン（1 つだけ）、まんなかにいまのステップ、右に「？」（使い方）。
 * （前は左右に同じアイコンが 2 つ並んでいた）
 */
export function PhoneBar({ me, mission, right, onHelp, sub }: PhoneBarProps) {
  const i = Math.max(0, MISSIONS.findIndex((x) => x.id === mission));
  const m = MISSIONS[i] ?? MISSIONS[0]!;
  return (
    <header class={s.phoneBar}>
      <span class={s.phoneBead} role="img" aria-label={`あなた：${me.name}`} title={me.name}>
        <Sushi kind={me.kind} size={38} />
      </span>
      <span class={s.phoneBarTitle}>
        <span class={s.phoneBarName}>
          <span class={s.phoneStepNo}>{`ステップ${i + 1}/${MISSIONS.length}`}</span>
          {m.name}
        </span>
        <span class={s.phoneBarSub}>{sub ?? m.goal}</span>
      </span>
      {right}
      {onHelp && <IconButton icon="help" label="使い方" onClick={onHelp} data-testid="phone-help" />}
    </header>
  );
}

/** スマホの中のまとまり（見出しつき） */
export function PhoneSection({ title, children }: { title: string; children: ComponentChildren }) {
  return (
    <section class={s.phoneSection}>
      <h2 class={s.phoneH}>{title}</h2>
      {children}
    </section>
  );
}

export interface PhoneHomeProps {
  me: { kind: SushiAvatar; name: string };
  mission: MissionId;
  onShoot: () => void;
  /** 撮れないときの理由（ロック中 など）。あれば押せない見た目にして、この 1 行を出す */
  shootBlocked?: string;
  /** 下に足すもの（投票・♡） */
  children?: ComponentChildren;
  /** 「？」（使い方） */
  onHelp?: () => void;
  /** 上の帯の下の行の代わり（「みどりさんのスマホ」） */
  sub?: string;
}

/** スマホのいちばん大事な画面: 大きな「イラストを撮影」 */
export function PhoneHome({ me, mission, onShoot, shootBlocked, children, onHelp, sub }: PhoneHomeProps) {
  return (
    <div class={s.phone} data-testid="phone-home" data-companion={sub ? 'true' : undefined}>
      <PhoneBar me={me} mission={mission} onHelp={onHelp} sub={sub} />
      {/* 下の余白は、お知らせ（トースト）の高さぶん。いちばん下の文やボタンが、お知らせに隠れない */}
      <div class={`${s.phoneBody} ${s.phoneBodyHome}`}>
        <button type="button" class={s.shoot} onClick={onShoot} disabled={!!shootBlocked} data-testid="shoot" data-blocked={shootBlocked ? 'true' : undefined}>
          <span class={s.shootDisc}>
            <Icon name={shootBlocked ? 'lock' : 'camera'} size={50} stroke={2.2} />
          </span>
          <span class={s.shootText}>イラストを撮影</span>
          {shootBlocked && <span class={s.shootHint}>{shootBlocked}</span>}
        </button>
        {!shootBlocked && (
          <div class={s.tip}>
            <Icon name="sheet" size={20} />
            <span>白い紙に濃いペンで描いて、明るい場所で真上から撮影してください。白い部分は切り抜かれて、イラスト一覧に追加されます</span>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

export type CutMode = 'line' | 'color' | 'none';

export interface PhoneAdjustProps {
  me: { kind: SushiAvatar; name: string };
  mission: MissionId;
  /** 切り抜いた見本 */
  preview: string | null;
  mode: CutMode;
  onMode: (m: CutMode) => void;
  label: string;
  onLabel: (v: string) => void;
  onRotate: () => void;
  onRetake: () => void;
  onSend: () => void;
  busy?: boolean;
}

/** 撮った絵を整える: 切り抜き方・向き・名前 → イラスト一覧に送る */
export function PhoneAdjust({ me, mission, preview, mode, onMode, label, onLabel, onRotate, onRetake, onSend, busy }: PhoneAdjustProps) {
  return (
    <div class={s.phone} data-testid="phone-adjust">
      <PhoneBar me={me} mission={mission} />
      <div class={s.phoneBody}>
        <div class={s.photo}>
          {preview && <img src={preview} alt="切り抜いたイラスト" />}
          <span class={`${s.corner} ${s.c1}`} />
          <span class={`${s.corner} ${s.c2}`} />
          <span class={`${s.corner} ${s.c3}`} />
          <span class={`${s.corner} ${s.c4}`} />
        </div>
        <div class={s.row}>
          <Segmented
            block
            label="切り抜き方"
            value={mode}
            onChange={onMode}
            options={[
              { value: 'line', label: '線画' },
              { value: 'color', label: '色つき' },
              { value: 'none', label: 'そのまま' },
            ]}
          />
          <IconButton icon="rotate" label="向きを回転" tone="solid" onClick={onRotate} />
        </div>
        <TextField label="イラストの名前" value={label} onInput={onLabel} max={12} placeholder="例：まぐろ" hint="イラスト一覧に、この名前で表示されます" />
      </div>
      <div class={s.phoneFoot}>
        <div class={s.row}>
          <Button variant="plain" icon="camera" onClick={onRetake}>
            撮り直す
          </Button>
          <Button variant="primary" size="lg" block icon="send" busy={busy} onClick={onSend}>
            イラスト一覧に送る
          </Button>
        </div>
      </div>
    </div>
  );
}

/** 送れた */
export function PhoneSent({ me, mission, preview, onMore }: { me: { kind: SushiAvatar; name: string }; mission: MissionId; preview: string | null; onMore: () => void }) {
  return (
    <div class={s.phone} data-testid="phone-sent">
      <PhoneBar me={me} mission={mission} />
      <div class={s.phoneBody}>
        <div class={s.sent}>
          <div class={s.sentLane} aria-hidden="true">
            <span class={s.sentBelt} />
            <span class={s.sentRide}>
              {preview && <img src={preview} alt="" />}
              <svg width="120" height="30" viewBox="0 0 100 25">
                <ellipse cx="50" cy="15" rx="47" ry="9.5" fill="#dce4eb" />
                <ellipse cx="50" cy="12.5" rx="47" ry="9.5" fill="#fff" />
                <ellipse cx="50" cy="12.5" rx="31" ry="5.5" fill="#edf2f6" />
              </svg>
            </span>
          </div>
          <h2 class={s.sentTitle}>イラスト一覧に追加しました</h2>
          <p class={s.sentText}>パソコンの画面に表示されています。置く場所は、みんなで決めましょう</p>
        </div>
      </div>
      <div class={s.phoneFoot}>
        <Button variant="primary" size="lg" block icon="camera" onClick={onMore}>
          もう1枚撮る
        </Button>
      </div>
    </div>
  );
}
