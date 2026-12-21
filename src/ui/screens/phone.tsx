import type { ComponentChildren } from 'preact';
import type { SushiAvatar } from '../../contracts/room.ts';
import { Icon } from '../art/icons.tsx';
import { Avatar } from '../primitives/avatar.tsx';
import { Button, IconButton } from '../primitives/Button.tsx';
import { Segmented, TextField } from '../primitives/inputs.tsx';
import { Plate } from '../composites/plates.tsx';
import { MISSIONS, type MissionId } from '../../contracts/room.ts';
import s from './screens.module.css';

/** スマホの上の帯 */
export function PhoneBar({ me, mission, right }: { me: { kind: SushiAvatar; name: string }; mission: MissionId; right?: ComponentChildren }) {
  const m = MISSIONS.find((x) => x.id === mission) ?? MISSIONS[0]!;
  return (
    <header class={s.phoneBar}>
      <Plate mission={mission} state="current" size={30} />
      <span class={s.phoneBarTitle}>
        <span class={s.phoneBarName}>{m.name}</span>
        <span class={s.phoneBarSub}>{m.goal}</span>
      </span>
      {right}
      <Avatar kind={me.kind} name={me.name} size={36} />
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
  /** 撮れないときの理由（鍵がかかっている など）。あれば押せない見た目にして、この 1 行を出す */
  shootBlocked?: string;
  /** 下に足すもの（投票・いいね） */
  children?: ComponentChildren;
}

/** スマホのいちばん大事な画面: 大きな「絵を撮る」 */
export function PhoneHome({ me, mission, onShoot, shootBlocked, children }: PhoneHomeProps) {
  return (
    <div class={s.phone} data-testid="phone-home">
      <PhoneBar me={me} mission={mission} />
      <div class={s.phoneBody}>
        <button type="button" class={s.shoot} onClick={onShoot} disabled={!!shootBlocked} data-testid="shoot" data-blocked={shootBlocked ? 'true' : undefined}>
          <span class={s.shootDisc}>
            <Icon name={shootBlocked ? 'lock' : 'camera'} size={52} stroke={1.8} />
          </span>
          <span class={s.shootText}>絵を撮る</span>
          <span class={s.shootHint}>
            {shootBlocked ?? (
              <>
                紙に描いた絵を撮ると、
                <br />
                白いところが抜けて、レーンに流れる
              </>
            )}
          </span>
        </button>
        <div class={s.tip}>
          <Icon name="sheet" size={20} />
          <span>白い紙に、こいペンで、ふちまで描かずに。明るいところで、真上から撮るときれいに抜ける</span>
        </div>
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

/** 撮った絵を整える: 抜き方・向き・名前 → レーンに送る */
export function PhoneAdjust({ me, mission, preview, mode, onMode, label, onLabel, onRotate, onRetake, onSend, busy }: PhoneAdjustProps) {
  return (
    <div class={s.phone} data-testid="phone-adjust">
      <PhoneBar me={me} mission={mission} />
      <div class={s.phoneBody}>
        <div class={s.photo}>
          {preview && <img src={preview} alt="切り抜いた絵" />}
          <span class={`${s.corner} ${s.c1}`} />
          <span class={`${s.corner} ${s.c2}`} />
          <span class={`${s.corner} ${s.c3}`} />
          <span class={`${s.corner} ${s.c4}`} />
        </div>
        <div class={s.row}>
          <Segmented
            block
            label="抜き方"
            value={mode}
            onChange={onMode}
            options={[
              { value: 'line', label: '線の絵' },
              { value: 'color', label: '色つき' },
              { value: 'none', label: 'そのまま' },
            ]}
          />
          <IconButton icon="rotate" label="向きを回す" tone="solid" onClick={onRotate} />
        </div>
        <TextField label="絵の名前" value={label} onInput={onLabel} max={12} placeholder="たとえば まぐろ" hint="みんなのレーンに、この名前で出る" />
      </div>
      <div class={s.phoneFoot}>
        <div class={s.row}>
          <Button variant="plain" icon="camera" onClick={onRetake}>
            撮り直す
          </Button>
          <Button variant="primary" size="lg" block icon="send" busy={busy} onClick={onSend}>
            レーンに送る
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
                <ellipse cx="50" cy="13" rx="48" ry="11" fill="#fff" stroke="#2a2420" stroke-width="1.8" />
                <ellipse cx="50" cy="12" rx="32" ry="6" fill="none" stroke="#e7dcc8" stroke-width="1.8" />
              </svg>
            </span>
          </div>
          <h2 class={s.sentTitle}>レーンにのった</h2>
          <p class={s.sentText}>パソコンの画面に流れていった。みんなで置き場所を決める</p>
        </div>
      </div>
      <div class={s.phoneFoot}>
        <Button variant="primary" size="lg" block icon="camera" onClick={onMore}>
          もう 1 枚撮る
        </Button>
      </div>
    </div>
  );
}
