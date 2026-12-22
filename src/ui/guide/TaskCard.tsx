/**
 * 「いまやること」（案内の設計 3 章）。右のパネルの見出しのすぐ下に置く。
 * 行は渡されたまま描く（どの行を出すか・できたかは src/app/guide が決める）。
 *
 * 見え方:
 * - できた行: ミントのチェックと、薄い 1 行。チェックは、できた瞬間に描かれる（300ms）。
 * - いまの行: 1 個だけ。白い吹き出しが浮き、いちごの印と輪。添え書きは、いちごの小さな札。
 *   押す場所（data-guide）が画面の外なら、右に「↓」を出し、押すとそこまでスクロールする。
 * - まだの行: 薄い空の丸。任意の行は、小さく「任意」。
 * - 出す行は「いま」の行・その次の必須の行 1 つ・任意の行 1 つだけ。できた行は、✓ を 1.2 秒見せてから
 *   高さを 200ms で 0 にたたむ（動きを減らす設定では、すぐ）。たたんだ行も DOM に残す（data-collapsed="true"）。
 * - 見出しの右の進みぐあい「2/3」（必須のうち、できた数 / 全部）を押すと、全部の行を出す／戻す。
 * - 必須が全部できたら、1 行にたたむ（doneLine）。
 * - 高さが 600px より低い画面では、いまの 1 行だけにたたむ（「2/3」で開ける）。
 */
import { Fragment } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { SushiAvatar } from '../../contracts/room.ts';
import { Icon } from '../art/icons.tsx';
import { Sushi } from '../art/sushi.tsx';
import { Button } from '../primitives/Button.tsx';
import { cx, motionReduced } from '../util.ts';
import type { GuideDoneLineView, GuideTaskView } from './types.ts';
import s from './guide.module.css';

export interface TaskCardProps {
  tasks: readonly GuideTaskView[];
  /** 必須が全部できたか（無ければ行から数える） */
  done?: boolean;
  /** 必須が全部できたときの 1 行（無ければ、行をそのまま出す） */
  doneLine?: GuideDoneLineView | null;
  /** 行の中のボタン・たたんだ 1 行のボタンを押した */
  onAction?: (actionId: string, taskId: string) => void;
  /** いま待っているボタン（actionId）。くるくるを出す */
  busyAction?: string | null;
  /** 「↓」を押した。無ければ、[data-guide="…"] をスクロールして見せる */
  onReveal?: (guide: string) => void;
  /** 見出し（既定「いまやること」） */
  title?: string;
  /** 盆の右上からのぞくすし（無ければ出さない） */
  peek?: SushiAvatar;
  /** いつも 1 行にたたむ（低い画面でなくても） */
  compact?: boolean;
  /** パネルをスクロールしても上に残す */
  sticky?: boolean;
  /** できた行も、たたまずに並べる（今までの形）。既定は false */
  showDone?: boolean;
  class?: string;
  'data-testid'?: string;
}

/** できた行を見せておく時間と、たたむ時間 */
const LINGER_MS = 1200;
const SHRINK_MS = 200;
type Phase = { kind: 'linger' } | { kind: 'shrink'; h: number };

/** 見えていない押す場所をさがす（ポスターの箱の中は見ない） */
function findTarget(guide: string): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  try {
    const list = document.querySelectorAll<HTMLElement>(`.ui-root [data-guide="${CSS.escape(guide)}"]`);
    for (const el of Array.from(list)) if (!el.closest('.ui-poster-slot') && el.getClientRects().length > 0) return el;
  } catch {
    /* 古いブラウザ */
  }
  return null;
}

/** 要素が、まわりのスクロールの箱と画面の中で、ほとんど見えているか */
function isVisible(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return false;
  let top = 0;
  let bottom = window.innerHeight;
  let p = el.parentElement;
  while (p) {
    const cs = getComputedStyle(p);
    if (/(auto|scroll)/.test(cs.overflowY)) {
      const pr = p.getBoundingClientRect();
      top = Math.max(top, pr.top);
      bottom = Math.min(bottom, pr.bottom);
    }
    p = p.parentElement;
  }
  const visible = Math.min(r.bottom, bottom) - Math.max(r.top, top);
  return visible >= Math.min(r.height, 24) * 0.8;
}

/** いまの行の押す場所が画面の外かどうかを、静かに見はる */
function useOffscreen(guide: string | undefined, self: { current: HTMLElement | null }): boolean {
  const [off, setOff] = useState(false);
  useEffect(() => {
    if (!guide || typeof window === 'undefined') {
      setOff(false);
      return;
    }
    const check = () => {
      const el = findTarget(guide);
      // 自分の中のボタン（行の中のボタン）が相手なら、スクロールはいらない
      if (!el || self.current?.contains(el)) {
        setOff(false);
        return;
      }
      setOff(!isVisible(el));
    };
    check();
    const iv = setInterval(check, 700);
    window.addEventListener('scroll', check, true);
    window.addEventListener('resize', check);
    return () => {
      clearInterval(iv);
      window.removeEventListener('scroll', check, true);
      window.removeEventListener('resize', check);
    };
  }, [guide]);
  return off;
}

/** 文の中の「♡」を、カードの♡と同じ小さなカプセルに（「いま」の行）か、小さな♡の記号に（添え書き）する */
function withHearts(text: string, pill: boolean) {
  const parts = text.split('♡');
  if (parts.length === 1) return text;
  return parts.map((p, i) => (
    <Fragment key={i}>
      {p}
      {i < parts.length - 1 &&
        (pill ? (
          <span class={s.miniHeart} role="img" aria-label="♡">
            <Icon name="heart" size={13} stroke={2.4} />
          </span>
        ) : (
          <span class={s.inlineHeart} role="img" aria-label="♡">
            <Icon name="heartFill" size={11} />
          </span>
        ))}
    </Fragment>
  ));
}

/** 添え書きの「3/5人が…」から、人数の点（●●●○○）を作る。数が読めなければ出さない */
function Dots({ sub }: { sub: string }) {
  const m = /(\d+)\/(\d+)人/.exec(sub);
  if (!m) return null;
  const n = Number(m[1]);
  const total = Number(m[2]);
  if (!(total > 0 && total <= 12)) return null;
  return (
    <span class={s.dots} aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <i key={i} class={i < n ? s.dotOn : undefined} />
      ))}
    </span>
  );
}

function Mark({ task }: { task: GuideTaskView }) {
  if (task.state === 'done')
    return (
      <span class={cx(s.mark, s.markDone)} aria-hidden="true">
        <svg viewBox="0 0 24 24" width="11" height="11">
          <path class={s.checkPath} d="M5.5 12.6l4.1 4 8.9-9.2" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" pathLength={1} />
        </svg>
      </span>
    );
  // 待つ行: 押す場所は無いので、矢印ではなく、ゆっくり動く 3 つの点（「いま」の面の色はそのまま）
  if (task.state === 'now' && task.wait)
    return (
      <span class={cx(s.mark, s.markNow, s.markWait)} aria-hidden="true" data-mark="wait">
        <i />
        <i />
        <i />
      </span>
    );
  if (task.state === 'now')
    return (
      <span class={cx(s.mark, s.markNow)} aria-hidden="true">
        <Icon name={task.guide === 'like' ? 'heartFill' : 'pointer'} size={16} stroke={2.4} />
      </span>
    );
  // できること（任意）は、小さい「＋」の印（やることの丸とは見分ける）
  if (task.optional)
    return (
      <span class={cx(s.mark, s.markOpt)} aria-hidden="true">
        <Icon name="plus" size={12} stroke={2.4} />
      </span>
    );
  return <span class={cx(s.mark, s.markTodo)} aria-hidden="true" />;
}

/** いまの行のボタンが 1 つで、名前が短い（5 字まで）なら、文の右に置く */
function sideAction(t: GuideTaskView): boolean {
  return t.state === 'now' && !!t.action && t.action.length === 1 && Array.from(t.action[0]!.label).length <= 5;
}

export function TaskCard({
  tasks,
  done,
  doneLine,
  onAction,
  busyAction,
  onReveal,
  title = 'いまやること',
  peek,
  compact,
  sticky,
  showDone = false,
  class: cls,
  ...rest
}: TaskCardProps) {
  const required = tasks.filter((t) => !t.optional);
  const allDone = done ?? (required.length > 0 && required.every((t) => t.state === 'done'));
  const now = tasks.find((t) => t.state === 'now');
  const box = useRef<HTMLElement>(null);
  const off = useOffscreen(now?.guide, box);
  const [open, setOpen] = useState(false);

  // できた瞬間だけチェックを描く（はじめから できていた行は描かない）
  const prev = useRef<Map<string, GuideTaskView['state']>>(new Map());
  const fresh = new Set<string>();
  for (const t of tasks) {
    const before = prev.current.get(t.id);
    if (t.state === 'done' && before && before !== 'done') fresh.add(t.id);
  }
  // できた行の見せ方: linger（✓ を見せる）→ shrink（高さを 0 に）→ たたむ
  const [phase, setPhase] = useState<Record<string, Phase>>({});
  const timers = useRef<number[]>([]);
  useLayoutEffect(() => {
    prev.current = new Map(tasks.map((t) => [t.id, t.state]));
    if (fresh.size === 0 || typeof window === 'undefined') return;
    if (motionReduced(box.current)) return; // 動きを減らす: すぐたたむ
    const ids = [...fresh];
    setPhase((p) => {
      const n = { ...p };
      for (const id of ids) n[id] = { kind: 'linger' };
      return n;
    });
    for (const id of ids) {
      timers.current.push(
        window.setTimeout(() => {
          const row = box.current?.querySelector<HTMLElement>(`[data-task="${CSS.escape(id)}"]`);
          const h = row?.offsetHeight ?? 0;
          setPhase((p) => (p[id] ? { ...p, [id]: { kind: 'shrink', h } } : p));
          timers.current.push(
            window.setTimeout(() => {
              setPhase((p) => {
                const n = { ...p };
                delete n[id];
                return n;
              });
            }, SHRINK_MS),
          );
        }, LINGER_MS),
      );
    }
  });
  useEffect(() => () => timers.current.forEach((x) => clearTimeout(x)), []);
  const reveal = (guide: string) => {
    if (onReveal) return onReveal(guide);
    const el = findTarget(guide);
    el?.scrollIntoView({ block: 'center', behavior: motionReduced(el) ? 'auto' : 'smooth' });
  };

  // 出す行: いま・その次の必須 1 つ・任意 1 つ（と、できたばかりの行）
  const nowIdx = tasks.findIndex((t) => t.state === 'now');
  const nextReq = tasks.find((t, i) => !t.optional && t.state === 'todo' && i > nowIdx);
  const firstOpt = tasks.find((t) => t.optional && t.state !== 'done');
  const doneCount = required.filter((t) => t.state === 'done').length;
  const expanded = open || showDone;
  const isShown = (t: GuideTaskView) =>
    expanded || t.state === 'now' || t === nextReq || t === firstOpt || (t.state === 'done' && (fresh.has(t.id) || !!phase[t.id]));
  const toggle = required.length > 0 || tasks.some((t) => !isShown(t));

  return (
    <section
      ref={box}
      class={cx(s.todo, sticky && s.sticky, compact && s.compact, open && s.open, allDone && doneLine && s.allDone, cls)}
      aria-label={title}
      data-testid={rest['data-testid'] ?? 'task-card'}
    >
      <div class={s.todoHead}>
        <h2 class={s.todoTitle}>{title}</h2>
        {!(allDone && doneLine) && toggle && (
          <button
            type="button"
            class={s.progress}
            aria-expanded={open ? 'true' : 'false'}
            aria-label={`${doneCount}/${required.length} 完了。${open ? 'できた行をたたむ' : 'すべての行を表示'}`}
            title={open ? 'できた行をたたむ' : 'すべての行を表示'}
            onClick={() => setOpen(!open)}
            data-testid="task-progress"
          >
            <span class={s.progressNum}>
              {doneCount}/{required.length}
            </span>
            <span class={s.progressWord}>完了</span>
            <Icon name="chevronDown" size={14} stroke={2.4} class={s.progressChev} />
          </button>
        )}
      </div>
      {allDone && doneLine ? (
        <div class={s.doneLine} role="status">
          <span class={cx(s.mark, s.markDone)} aria-hidden="true">
            <Icon name="check" size={11} stroke={3.4} />
          </span>
          <span class={s.doneText}>{doneLine.text}</span>
          {doneLine.action && (
            <Button
              variant="primary"
              size="sm"
              class={s.doneBtn}
              data-guide={doneLine.guide}
              busy={busyAction === doneLine.action.id}
              onClick={() => onAction?.(doneLine.action!.id, 'done')}
            >
              {doneLine.action.label}
            </Button>
          )}
        </div>
      ) : (
        <ol class={s.tasks}>
          {/* 必須の行が上、できること（任意）は下。開いたときは「ほかにできること」の小見出しのあとに */}
          {[...tasks.filter((t) => !t.optional), ...tasks.filter((t) => t.optional)].map((t, idx, arr) => {
            const optHead = expanded && t.optional && (idx === 0 || !arr[idx - 1]!.optional);
            const ph = phase[t.id];
            const shown = isShown(t);
            return (
            <Fragment key={t.id}>
            {optHead && (
              <li class={s.optHead} aria-hidden="true">
                ほかにできること
              </li>
            )}
            <li
              key={t.id}
              class={cx(s.task, s[`t_${t.state}`], t.optional && s.taskOpt, (fresh.has(t.id) || ph?.kind === 'linger') && s.fresh, !expanded && ph?.kind === 'shrink' && s.shrink)}
              style={!expanded && ph?.kind === 'shrink' ? { '--ui-task-h': `${ph.h}px` } : undefined}
              aria-current={t.state === 'now' ? 'step' : undefined}
              aria-hidden={shown ? undefined : 'true'}
              data-state={t.state}
              data-task={t.id}
              data-collapsed={shown ? undefined : 'true'}
              data-next={t === nextReq ? 'true' : undefined}
              data-wait={t.wait ? 'true' : undefined}
              data-optional={t.optional ? 'true' : undefined}
            >
              <Mark task={t} />
              <span class={s.tBody}>
                <span class={s.tMain}>
                  {withHearts(t.text, t.state === 'now')}

                  <span class="ui-visually-hidden">{t.state === 'done' ? '（完了）' : t.state === 'now' ? (t.wait ? '（待っています）' : '（いまやること）') : ''}</span>
                </span>
                {sideAction(t) ? (
                  // ボタンが 1 つで短いときは、添え書きの右に置く（行を低く保つ。文は折らずに 1 行目に残す）
                  <span class={s.tSubRow}>
                    {t.sub && (
                      <span class={s.tSub}>
                        <span>{withHearts(t.sub, false)}</span>
                      </span>
                    )}
                    <Button size="sm" variant="primary" class={s.tSideBtn} busy={busyAction === t.action![0]!.id} data-guide={t.guide} onClick={() => onAction?.(t.action![0]!.id, t.id)}>
                      {t.action![0]!.label}
                    </Button>
                  </span>
                ) : (
                  t.sub && (
                    <span class={s.tSub}>
                      {t.state === 'now' && <Dots sub={t.sub} />}
                      <span>{withHearts(t.sub, false)}</span>
                    </span>
                  )
                )}
                {t.action && t.state === 'todo' && (
                  <span class={s.tLinks}>
                    {t.action.map((a, i) => (
                      <button
                        type="button"
                        key={a.id}
                        class={s.inlineLink}
                        data-guide={i === 0 ? t.guide : undefined}
                        aria-busy={busyAction === a.id ? 'true' : undefined}
                        onClick={() => onAction?.(a.id, t.id)}
                      >
                        {a.label}
                      </button>
                    ))}
                  </span>
                )}
                {t.action && t.state === 'now' && !sideAction(t) && (
                  <span class={s.tActions}>
                    {t.action.map((a, i) => (
                      <Button
                        key={a.id}
                        size="sm"
                        variant={t.state === 'now' && i === 0 ? 'primary' : 'plain'}
                        busy={busyAction === a.id}
                        data-guide={i === 0 ? t.guide : undefined}
                        onClick={() => onAction?.(a.id, t.id)}
                      >
                        {a.label}
                      </Button>
                    ))}
                  </span>
                )}
                {t.action && t.state === 'done' && t.action.length === 1 && (
                  <button type="button" class={s.inlineLink} onClick={() => onAction?.(t.action![0]!.id, t.id)}>
                    {t.action[0]!.label}
                  </button>
                )}
              </span>
              {t.state === 'now' && peek && <Sushi kind={peek} size={54} class={s.peek} />}
              {t.state === 'now' && off && t.guide && (
                <button type="button" class={s.reveal} aria-label="押す場所まで移動" title="押す場所まで移動" onClick={() => reveal(t.guide!)}>
                  <Icon name="arrowDown" size={16} stroke={2.4} />
                </button>
              )}
            </li>
            </Fragment>
            );
          })}
        </ol>
      )}
    </section>
  );
}
