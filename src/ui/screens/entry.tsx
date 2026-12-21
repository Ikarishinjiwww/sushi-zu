import { SUSHI_AVATARS, SUSHI_LABEL, type SushiAvatar } from '../../contracts/room.ts';
import { Sushi } from '../art/sushi.tsx';
import { SushiCursor } from '../primitives/avatar.tsx';
import { Button } from '../primitives/Button.tsx';
import { TextField, countChars } from '../primitives/inputs.tsx';
import s from './screens.module.css';

/** 大きなお皿（入る画面のすしの台） */
function BigPlate() {
  return (
    <svg class={s.heroPlate} viewBox="0 0 200 60" aria-hidden="true">
      <ellipse cx="100" cy="34" rx="96" ry="24" fill="rgba(60,40,20,.18)" />
      <ellipse cx="100" cy="29" rx="96" ry="25" fill="#fff" stroke="#2a2420" stroke-width="2.4" />
      <ellipse cx="100" cy="27" rx="66" ry="14" fill="none" stroke="#e7dcc8" stroke-width="2.4" />
      <ellipse cx="100" cy="29" rx="96" ry="25" fill="none" stroke="#2c3d63" stroke-width="5" stroke-dasharray="1 12" stroke-linecap="round" opacity=".55" />
    </svg>
  );
}

function SmallPlate({ w }: { w: number }) {
  return (
    <svg class={s.ridePlate} width={w} height={w * 0.3} viewBox="0 0 100 30" aria-hidden="true">
      <ellipse cx="50" cy="15" rx="48" ry="13" fill="#fff" stroke="#2a2420" stroke-width="2" />
      <ellipse cx="50" cy="14" rx="32" ry="7" fill="none" stroke="#e7dcc8" stroke-width="2" />
    </svg>
  );
}

// ───────── 入口 ─────────

export interface LandingScreenProps {
  onCreate: () => void;
  busy?: boolean;
}

/** 入口: のれんをくぐると、カウンターにすしが流れている */
export function LandingScreen({ onCreate, busy }: LandingScreenProps) {
  const row = [...SUSHI_AVATARS, ...SUSHI_AVATARS];
  return (
    <div class={s.landing} data-testid="landing">
      <div class={s.noren}>
        <span class={s.rod} aria-hidden="true" />
        <span class={s.cloth} aria-hidden="true" />
        <span class={s.cloth} aria-hidden="true" />
        <span class={s.cloth} aria-hidden="true" />
        <div class={s.norenText}>
          <h1 class={s.norenName}>すしーず</h1>
          <span class={s.norenSub}>ポスター工房</span>
        </div>
      </div>
      <div class={s.counter}>
        <p class={s.pitch}>
          みんなで同じ 1 枚を見て、さわって、
          <br />
          ポスターの見た目を決める。
        </p>
        <div class={s.cta}>
          <Button variant="primary" size="lg" icon="plus" busy={busy} onClick={onCreate} data-testid="create-room">
            部屋をつくる
          </Button>
          <p class={s.ctaNote}>リンクをもらった人は、そのリンクを開くだけで入れる</p>
        </div>
        <div class={s.landingLane} aria-hidden="true">
          <div class={s.conveyor}>
            {row.map((k) => (
              <span class={s.ride}>
                <Sushi kind={k} size={64} />
                <SmallPlate w={84} />
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ───────── 入る ─────────

export const NAME_MAX = 8;

export interface JoinScreenProps {
  name: string;
  onName: (v: string) => void;
  avatar: SushiAvatar | null;
  onAvatar: (k: SushiAvatar) => void;
  /** ほかの人が選んだすし → その人の呼び名 */
  taken: Partial<Record<SushiAvatar, string>>;
  onJoin: () => void;
  busy?: boolean;
  /** 部屋の名前など、上に小さく */
  roomNote?: string;
}

/** 呼び名と、すしを選ぶ。選んだすしが左のお皿に乗る */
export function JoinScreen({ name, onName, avatar, onAvatar, taken, onJoin, busy, roomNote }: JoinScreenProps) {
  const n = countChars(name.trim());
  const ready = n > 0 && n <= NAME_MAX && !!avatar && !taken[avatar];
  const missing = !avatar ? 'すしを 1 つ選ぶと入れる' : n === 0 ? '呼び名を入れると入れる' : n > NAME_MAX ? `呼び名は ${NAME_MAX} 字まで` : '';
  return (
    <div class={s.screen}>
      <div class={s.join} data-testid="join">
        <div class={s.hero} aria-live="polite">
          <div class={s.heroStage}>
            <BigPlate />
            {avatar && (
              <span class={s.heroSushi} key={avatar}>
                <Sushi kind={avatar} size={150} />
              </span>
            )}
          </div>
          <span class={s.heroName}>{avatar ? SUSHI_LABEL[avatar] : 'どのすしにする？'}</span>
          {!avatar && <span class={s.heroHint}>すしを選ぶと、このお皿に乗る</span>}
          {avatar && (
            <>
              <div class={s.heroCursor} aria-hidden="true">
                <SushiCursor kind={avatar} name={name.trim() || '呼び名'} x={40} y={4} />
              </div>
              <span class={s.heroHint}>みんなの画面では、この形で見える</span>
            </>
          )}
        </div>
        <form
          class={s.joinCard}
          onSubmit={(e) => {
            e.preventDefault();
            if (ready && !busy) onJoin();
          }}
        >
          <h1 class={s.joinTitle}>呼び名と、すしを選ぶ</h1>
          <p class={s.joinLead}>{roomNote ?? '本名でなくてよい。みんなが分かる名前に'}</p>
          <TextField label="呼び名" value={name} onInput={onName} max={NAME_MAX} placeholder="たとえば あお" size="lg" enterKeyHint="go" data-testid="join-name" />
          <div>
            <p class={s.pickLabel} id="pick-label">
              すし
            </p>
            <div class={s.picks} role="radiogroup" aria-labelledby="pick-label">
              {SUSHI_AVATARS.map((k) => {
                const who = taken[k];
                return (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={avatar === k ? 'true' : 'false'}
                    class={s.pick}
                    disabled={!!who}
                    aria-label={who ? `${SUSHI_LABEL[k]}（${who} が選んだ）` : SUSHI_LABEL[k]}
                    onClick={() => onAvatar(k)}
                  >
                    <span class={s.pickArt}>
                      <Sushi kind={k} size={44} />
                    </span>
                    {who ? <span class={s.pickTaken}>{who}</span> : <span class={s.pickName}>{SUSHI_LABEL[k]}</span>}
                  </button>
                );
              })}
            </div>
          </div>
          <Button type="submit" variant="primary" size="lg" block disabled={!ready} busy={busy} iconEnd="chevronRight" data-testid="join-submit">
            {ready ? '部屋に入る' : missing}
          </Button>
        </form>
      </div>
    </div>
  );
}

