import { Fragment } from 'preact';
import { useState } from 'preact/hooks';
import { HOST_AVATAR, SUSHI_AVATARS, SUSHI_LABEL, type SushiAvatar } from '../../contracts/room.ts';
import { Sushi } from '../art/sushi.tsx';
import { Button } from '../primitives/Button.tsx';
import { TextField, countChars } from '../primitives/inputs.tsx';
import s from './screens.module.css';

/** 粘土の白いお皿（すしが並ぶ台）。CSS で描く */
function Plate({ kinds, big, wide }: { kinds: readonly SushiAvatar[]; big?: SushiAvatar | null; wide?: boolean }) {
  // 選んだアイコンを、まんなかに乗せる（同じすしが 2 つ並ばないように、元の場所とまんなかを入れかえる）
  const mid = Math.floor(kinds.length / 2);
  const list = [...kinds];
  if (big) {
    const at = list.indexOf(big);
    if (at >= 0) list[at] = list[mid]!;
    list[mid] = big;
  }
  return (
    <div class={wide ? `${s.plate} ${s.plateWide}` : s.plate} aria-hidden="true">
      {list.map((kind, i) => {
        const center = i === mid;
        return (
          <span class={center ? `${s.plateSushi} ${s.plateCenter}` : s.plateSushi} key={`${kind}-${i}`} data-i={i}>
            <Sushi kind={kind} size={center ? 104 : 92} />
          </span>
        );
      })}
    </div>
  );
}

/** 約束の 1 行。長い行は「。」のあとで改行し、終わりの（約40分）は小さく添える */
export function PromiseText({ text }: { text: string }) {
  const m = /^(.*?)(（[^）]+）)$/.exec(text);
  const body = m ? m[1]! : text;
  const note = m ? m[2] : null;
  const parts = body.length > 30 ? body.split(/(?<=。)/) : [body];
  // 添え書き（約40分）が、それだけで次の行に落ちないよう、直前の語（4 字）といっしょに折らない塊にする
  const last = parts[parts.length - 1] ?? '';
  const tail = note ? Array.from(last).slice(-4).join('') : '';
  const lastHead = note ? Array.from(last).slice(0, -4).join('') : last;
  return (
    <span>
      {parts.map((p, i) => (
        <Fragment key={i}>
          {i > 0 && <br />}
          {i < parts.length - 1 ? p : lastHead}
        </Fragment>
      ))}
      {note && (
        <span class={s.promiseTail}>
          {tail}
          <small class={s.promiseNote}>{note}</small>
        </span>
      )}
    </span>
  );
}

// ───────── 入口 ─────────

export interface LandingScreenProps {
  onCreate: () => void;
  /** 「ひとりで試す」（このパソコンだけのルーム）。無ければ出さない */
  onSolo?: () => void;
  busy?: boolean;
}

/**
 * 最初の画面（ホストがルームを作成する）。8 つのすしが白いお皿に並び、その下に主ボタン 1 つ。
 * 「ひとりで試す」は、主ボタンの下に、何ができるかの 1 行といっしょに 1 か所だけ。
 */
export function LandingScreen({ onCreate, onSolo, busy }: LandingScreenProps) {
  return (
    <div class={s.landing} data-testid="landing">
      <div class={s.landingInner}>
        <Plate kinds={SUSHI_AVATARS} wide />
        <h1 class={s.brandTitle}>
          すしーず<span class={s.brandSub}>ポスター工房</span>
        </h1>
        <p class={s.pitch}>1枚のポスターを全員で見ながら、デザインを決めましょう</p>
        <div class={s.cta}>
          <Button variant="primary" size="lg" icon="plus" busy={busy} onClick={onCreate} data-testid="create-room">
            ルームを作成
          </Button>
          <p class={s.ctaNote}>招待された人は、受け取ったリンクをそのまま開いてください</p>
        </div>
        {onSolo && (
          <div class={s.solo}>
            <Button variant="quiet" onClick={onSolo} disabled={busy} data-testid="create-solo">
              ひとりで試す
            </Button>
            <p class={s.soloNote}>このパソコンだけで試せます。ほかの人とは共有されません</p>
          </div>
        )}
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
  /** ほかの人が選んだアイコン → その人の名前 */
  taken: Partial<Record<SushiAvatar, string>>;
  onJoin: () => void;
  busy?: boolean;
  /** ルームの名前など、上に小さく */
  roomNote?: string;
  /** 練習用のルームのときの 1 行（カードの下に、いつも見える形で） */
  practiceNote?: string;
  /** ホストの画面か（ホストにだけ、シャリを列の先頭に出す） */
  host?: boolean;
}

const PLATE5: SushiAvatar[] = ['maguro', 'ebi', 'tamago', 'ikura', 'kappa'];

/** 入る画面。左に 3 つの約束、右に名前とアイコン。選んだアイコンが、お皿のまんなかに乗る */
export function JoinScreen({ name, onName, avatar, onAvatar, taken, onJoin, busy, roomNote, practiceNote, host = false }: JoinScreenProps) {
  const kinds: readonly SushiAvatar[] = host ? [HOST_AVATAR, ...SUSHI_AVATARS] : SUSHI_AVATARS;
  const n = countChars(name.trim());
  const ready = n > 0 && n <= NAME_MAX && !!avatar && !taken[avatar];
  const missing = !avatar ? 'アイコンを1つ選んでください' : n === 0 ? '名前を入力してください' : n > NAME_MAX ? `名前は${NAME_MAX}文字までです` : '';
  // ほかの人が使っているアイコンを押したとき、だれが使っているかを 1 行で言う（下に人の名前を出すと、すしの名前に見えるため）
  const [takenNote, setTakenNote] = useState('');
  return (
    <div class={s.screen}>
      <div class={s.join} data-testid="join">
        <section class={s.intro} aria-live="polite">
          <h1 class={s.brandTitle}>
            すしーず<span class={s.brandSub}>ポスター工房</span>
          </h1>
          <Plate kinds={PLATE5} big={avatar} />
          {/* 入ったあとの「はじめのカード」（役 P）が、できることを言う。ここは 1 行だけ（同じことを 2 回言わない） */}
          <p class={s.joinPitch}>みんなで1枚のポスターをデザインします。名前とアイコンを選ぶと、すぐに始められます</p>
        </section>
        <form
          class={s.joinCard}
          onSubmit={(e) => {
            e.preventDefault();
            if (ready && !busy) onJoin();
          }}
        >
          {roomNote && <p class={s.joinNote}>{roomNote}</p>}
          <h2 class={s.joinTitle}>名前とアイコンを選んで参加</h2>
          <TextField label="名前" value={name} onInput={onName} max={NAME_MAX} placeholder="例：あお" hint="ニックネームでOK" enterKeyHint="go" data-testid="join-name" />
          <div class={s.pickBlock}>
            <div class={s.pickHead}>
              <p class={s.pickLabel} id="pick-label">
                アイコン
              </p>
              {/* 使用中のアイコンを押したとき、だれが使っているかを見出しの右に 1 行で（高さを増やさない） */}
              <p class={s.pickNote} role="status" data-testid="pick-note">
                {takenNote}
              </p>
            </div>
            <div class={host ? `${s.picks} ${s.picks5}` : s.picks} role="radiogroup" aria-labelledby="pick-label">
              {kinds.map((k) => {
                const who = taken[k];
                return (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={avatar === k ? 'true' : 'false'}
                    class={s.pick}
                    aria-disabled={who ? 'true' : undefined}
                    data-taken={who ? 'true' : undefined}
                    aria-label={who ? `${SUSHI_LABEL[k]}（${who}さんが使用中）` : SUSHI_LABEL[k]}
                    title={who ? `${who}さんが使用中です` : undefined}
                    onClick={() => {
                      if (who) {
                        setTakenNote(`${SUSHI_LABEL[k]}は、${who}さんが使用中です`);
                        return;
                      }
                      setTakenNote('');
                      onAvatar(k);
                    }}
                    key={k}
                  >
                    <span class={s.pickArt}>
                      <Sushi kind={k} size={58} />
                    </span>
                    {who ? <span class={s.pickTaken}>使用中</span> : <span class={s.pickName}>{SUSHI_LABEL[k]}</span>}
                  </button>
                );
              })}
            </div>
          </div>
          <Button type="submit" variant="primary" size="lg" block disabled={!ready} busy={busy} class={s.joinGo} data-testid="join-submit">
            {ready ? '参加する' : missing}
          </Button>
          {practiceNote && (
            <p class={s.practiceNote} data-testid="practice-note">
              {practiceNote}
            </p>
          )}
        </form>
      </div>
    </div>
  );
}
