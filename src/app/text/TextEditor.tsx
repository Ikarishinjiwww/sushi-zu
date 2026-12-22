/**
 * 「文を直す」の編集（右のパネル。AI-FIRST 11-4）。タイトルの 1 つの案、または、1 つのブロックの文を、読む順に欄で並べる。
 * - 入力中は自分の画面のポスターにだけ映る。〔保存〕で、変えた欄をまとめて 1 回で全員に反映。〔キャンセル〕で閉じる。
 * - 協力者の言葉は、鍵の印を付けて変えられない形で見せる。
 * - 同じ所をほかの人が直しているときは 1 行で知らせる。開いたあとに相手が変えた欄を保存するときは、たずねる。
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { OWN_TITLE_PATH, type OwnTitle, type TextChange, type TextField, type TextValue } from '../../contracts/edits.ts';
import { packFor, textFields } from '../../content/index.ts';
import { Badge, Button, Dialog, Icon, PanelSection, PanelShell } from '../../ui/index.ts';
import type { AppContextX } from '../context.ts';
import { EMPTY_OWN, blockedText, fieldOfText, markHint, oneLine, problemOf, rowsRange, sameText, saveError, targetKey, tidy, type TextTarget } from './open.ts';
import { groupFields } from './figure.ts';
import { blockLabel } from './names.ts';
import { editOrientation } from '../../content/edits.ts';
import s from './text.module.css';

const OWN_EXAMPLES: Record<string, string> = {
  h1: '例：すしの好みは、だれが決める？',
  sub: '例：3人へのインタビューから',
  lead: '例：いちばん伝えたいことを短く',
};

/** 自分たちの案の欄（内容包に無い案なので、ここで作る） */
function ownFields(own: OwnTitle | null, by?: string, at?: number): TextField[] {
  const v = own ?? EMPTY_OWN;
  const f = (k: 'h1' | 'sub' | 'lead', label: string, original: TextValue): TextField => ({
    path: `${OWN_TITLE_PATH}/${k}`,
    label,
    value: v[k],
    original,
    edited: false,
    by,
    at,
    maxChars: k === 'h1' ? 60 : 120,
    maxLines: k === 'h1' ? 2 : k === 'lead' ? 3 : 1,
    voice: false,
    voiceLines: [],
  });
  return [f('h1', 'タイトル', v.h1), f('sub', 'サブタイトル', v.sub), f('lead', 'タイトルの横の文', v.lead)];
}

export function TextEditor({ ctx, target }: { ctx: AppContextX; target: TextTarget }) {
  const { store } = ctx;
  const own = target.variant === 'jibun';
  const edits = store.textEdits.value;
  const orientation = store.design.value.orientation;
  const base = ctx.basePack.value;
  const ownEdit = edits[OWN_TITLE_PATH];
  const fields = useMemo(() => {
    if (own) return ownFields((ownEdit?.value as OwnTitle | undefined) ?? null, ownEdit?.by, ownEdit?.at);
    // もとの文が空の欄（名前の無いカード・見出しの無いブロック）は出さない。タイトルの横の文だけは、足せるように残す
    const blank = (v: TextValue) => (Array.isArray(v) ? v.every((x) => !x.trim()) : !v.trim());
    const all = textFields(base, edits, orientation, target.block).filter((f) => !blank(f.original) || !blank(f.value) || f.path.startsWith('title/'));
    if (target.block !== 'title') return all;
    return all.filter((f) => f.path.startsWith(`title/${target.variant}/`) || (target.whole && f.path === 'title/identity'));
  }, [base, edits, orientation, own, target]);
  const shape = packFor(base, orientation).blocks[target.block];
  const groups = useMemo(() => groupFields(fields, shape), [fields, shape]);
  // ポスターの文を押してから開いたら、その欄を開いて、見える所まで送り、カーソルを入れる
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!target.spot) return;
    const { group, text } = target.spot;
    const g = groups.find((x) => x.key === group);
    const el = group ? list.current?.querySelector<HTMLElement>(`[data-group="${group}"]`) : null;
    // 押した文字の欄（同じまとまりの中を先に）。見つからなければ、まとまりのはじめまで
    const hit = fieldOfText(g?.fields ?? fields, text);
    const box = hit ? [...(list.current?.querySelectorAll<HTMLElement>('[data-path]') ?? [])].find((x) => x.dataset.path === hit.path) : null;
    if (el instanceof HTMLDetailsElement) el.open = true;
    const fold = box?.closest('details');
    if (fold) fold.open = true;
    const t = setTimeout(() => {
      el?.scrollIntoView({ block: 'start' });
      if (!box) return;
      // 押した行の欄に、カーソルを入れる（協力者の言葉は変えられないので、見える所まで送るだけ）
      const at = Array.isArray(hit!.value) ? Math.max(0, hit!.value.findIndex((l) => fieldOfText([{ value: l }], text))) : 0;
      const input = [...box.querySelectorAll('textarea')][at] ?? box.querySelector('textarea');
      input?.focus({ preventScroll: true });
      box.scrollIntoView({ block: 'nearest' });
      input?.scrollIntoView({ block: 'nearest' });
    }, 30);
    return () => clearTimeout(t);
  }, [target]);
  // 横と縦で文がちがう欄は、いま見えている向きにだけ入る
  const onlyNow = (path: string): string | null =>
    own || editOrientation(base, path, orientation) === 'both' ? null : orientation === 'portrait' ? '縦向きのポスターだけに反映されます（横向きは、別の文のため）' : '横向きのポスターだけに反映されます（縦向きは、別の文のため）';

  const draft = ctx.textDraft.value;
  const valueOf = (f: TextField): TextValue => draft[f.path] ?? f.value;
  const changed = fields.filter((f) => !f.voice && f.path in draft && !sameText(tidy(f.path, draft[f.path]!), tidy(f.path, f.value)));
  const dirty = changed.length > 0;
  const problems = new Map(changed.map((f) => [f.path, problemOf(f, draft[f.path]!)] as const).filter((x) => x[1]));
  // 新しい案は、タイトルが入るまで保存できない
  const ownEmpty = own && !tidy(`${OWN_TITLE_PATH}/h1`, valueOf(fields[0]!)).length;
  const blocked = blockedText(store.textBlocked.value);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  // 開いたときの、欄ごとの最後の変更の時刻（あとから相手が変えたかを見る）
  const seen = useRef<Record<string, number>>({});
  const ready = useRef('');
  if (ready.current !== targetKey(target)) {
    ready.current = targetKey(target);
    seen.current = Object.fromEntries(fields.map((f) => [f.path, f.at ?? 0]));
  }

  const nameOf = (uid: string | undefined) => {
    const n = uid ? store.members.value.find((m) => m.uid === uid)?.name : undefined;
    return n ? `${n}さん` : 'ほかのメンバー';
  };
  const others = store.members.value.filter((m) => m.uid !== store.uid && (m as { text?: string }).text === targetKey(target));

  // 「1 行に収める」欄（題目・見出し・図の中）が長すぎて折れたら、いま入力している欄の下で知らせる（保存は止めない）
  const broken = ctx.metrics.value?.fit.broken ?? 0;
  const calm = useRef(broken);
  if (!dirty) calm.current = broken;
  const [lastPath, setLastPath] = useState<string | null>(null);
  const tight = dirty && broken > calm.current;

  const setValue = (f: TextField, v: TextValue) => {
    setLastPath(f.path);
    const next = { ...ctx.textDraft.peek() };
    if (sameText(v, f.value)) delete next[f.path];
    else next[f.path] = v;
    ctx.textDraft.value = next;
    setError(null);
  };

  const save = async (force = false) => {
    if (saving || !dirty || problems.size > 0 || ownEmpty || blocked) return;
    if (!force) {
      const hit = changed.find((f) => (f.at ?? 0) !== (seen.current[f.path] ?? 0) && f.by !== store.uid);
      if (hit) {
        setConflict(nameOf(hit.by));
        return;
      }
    }
    setConflict(null);
    setSaving(true);
    const changes: TextChange[] = own
      ? [
          {
            path: OWN_TITLE_PATH,
            value: {
              h1: tidy(fields[0]!.path, valueOf(fields[0]!)) as string[],
              sub: tidy(fields[1]!.path, valueOf(fields[1]!)) as string,
              lead: tidy(fields[2]!.path, valueOf(fields[2]!)) as string[],
            },
          },
        ]
      : changed.map((f) => {
          const v = tidy(f.path, draft[f.path]!);
          return { path: f.path, value: sameText(v, f.original) ? null : v };
        });
    try {
      const r = await store.setTexts(changes, base);
      if (r.ok) ctx.closeText();
      else setError(saveError(r));
    } catch {
      setError(saveError({ ok: false, reason: 'failed' }));
    } finally {
      setSaving(false);
    }
  };

  // ほかのタブへ移ったら閉じる。直しかけがあれば、たずねる（黙って捨てない）
  const panel = ctx.panel.value;
  useEffect(() => {
    if (panel === target.panel) return;
    if (dirty) setLeaving(true);
    else ctx.closeText();
  }, [panel, target.panel]);

  const editedAny = !own && fields.some((f) => !sameText(valueOf(f), f.original) && !f.voice);
  const revertAll = () => {
    const next = { ...ctx.textDraft.peek() };
    for (const f of fields) {
      if (f.voice) continue;
      if (sameText(f.value, f.original)) delete next[f.path];
      else next[f.path] = f.original;
    }
    ctx.textDraft.value = next;
  };

  const title = own && !ownEdit ? '自分たちの案を書く' : `「${blockLabel(ctx, target)}」の文を直す`;
  const one = (f: TextField) => <Field key={f.path} f={f} value={valueOf(f)} problem={problems.get(f.path) ?? null} tight={tight && lastPath === f.path} only={sameText(valueOf(f), f.original) ? null : onlyNow(f.path)} disabled={saving || !!blocked} example={own ? OWN_EXAMPLES[f.path.split('/').pop()!] : undefined} noOriginal={own} onChange={(v) => setValue(f, v)} />;

  return (
    <PanelShell
      title={title}
      goal="入力中の文は、自分の画面だけに表示されます。保存すると、全員のポスターに反映されます"
      class={s.panel}
      primary={
        <div class={s.foot}>
          {(error || blocked) && (
            <p class={s.error} role="alert" data-testid="text-error">
              {error ?? blocked}
            </p>
          )}
          <div class={s.footRow}>
            <Button variant="quiet" size="lg" disabled={saving} onClick={() => ctx.closeText()} data-testid="text-cancel">
              キャンセル
            </Button>
            <Button variant="primary" size="lg" class={s.save} busy={saving} disabled={!dirty || problems.size > 0 || ownEmpty || !!blocked} onClick={() => void save()} data-testid="text-save">
              保存
            </Button>
          </div>
        </div>
      }
      data-testid="text-editor"
    >
      {others.length > 0 && (
        <p class={s.others} role="status" data-testid="text-others">
          <Icon name="people" size={14} stroke={2.4} />
          {others.map((m) => `${m.name}さん`).join('、')}が、{target.block === 'title' ? 'この案' : 'このブロック'}の文を直しています
        </p>
      )}
      <PanelSection>
        <div ref={list}>
        {groups.map((g) =>
          g.title ? (
            <details class={s.group} key={g.key} data-group={g.key} data-testid="text-group">
              <summary class={s.groupHead}>
                <span>{g.title}</span>
                {g.fields.some((f) => !f.voice && !sameText(valueOf(f), f.original)) && <Badge tone="info">変更あり</Badge>}
                <Icon name="chevronDown" size={16} class={s.groupChevron} />
              </summary>
              <div class={s.fields}>{g.fields.map(one)}</div>
            </details>
          ) : (
            <div class={g.key ? `${s.fields} ${s.tail}` : s.fields} key={g.key} data-group={g.key || undefined}>
              {g.fields.map(one)}
            </div>
          ),
        )}
        </div>
        {editedAny && fields.length > 1 && (
          <Button variant="quiet" size="sm" icon="undo" class={s.revertAll} disabled={saving || !!blocked} onClick={revertAll} data-testid="text-revert-all">
            すべてもとの文に戻す
          </Button>
        )}
      </PanelSection>
      <Dialog
        open={!!conflict}
        onClose={() => setConflict(null)}
        title="上書きしますか？"
        text={`${conflict ?? ''}が、同じ文を先に変更しました`}
        actions={
          <>
            <Button variant="quiet" onClick={() => setConflict(null)}>
              キャンセル
            </Button>
            <Button variant="primary" onClick={() => void save(true)} data-testid="text-overwrite">
              上書きする
            </Button>
          </>
        }
      />
      <Dialog
        open={leaving}
        onClose={() => {
          setLeaving(false);
          ctx.panel.value = target.panel;
        }}
        title="保存せずに閉じますか？"
        text="入力した文は、まだ保存されていません"
        actions={
          <>
            <Button
              variant="quiet"
              onClick={() => {
                setLeaving(false);
                ctx.panel.value = target.panel;
              }}
              data-testid="text-stay"
            >
              編集を続ける
            </Button>
            <Button variant="primary" onClick={() => ctx.closeText()} data-testid="text-leave">
              保存せずに閉じる
            </Button>
          </>
        }
      />
    </PanelShell>
  );
}

function Field({ f, value, problem, tight, only, disabled, example, noOriginal, onChange }: { f: TextField; value: TextValue; problem: string | null; tight: boolean; only: string | null; disabled: boolean; example?: string; noOriginal?: boolean; onChange: (v: TextValue) => void }) {
  const list = Array.isArray(value);
  const rows = list ? value : [value];
  const range = list && f.voiceLines.length === 0 ? rowsRange(f.path) : null;
  const edited = !noOriginal && !f.voice && !sameText(value, f.original);
  const hint = f.voice ? null : markHint(value);
  const set = (i: number, v: string) => onChange(list ? rows.map((x, k) => (k === i ? v : x)) : v);
  const box = useRef<HTMLDivElement>(null);
  const addRow = () => {
    onChange([...rows, '']);
    setTimeout(() => {
      const all = box.current?.querySelectorAll('textarea');
      all?.[all.length - 1]?.focus();
    }, 0);
  };
  return (
    <div class={s.field} ref={box} role="group" aria-label={f.label} data-path={f.path} data-edited={edited ? 'true' : undefined} data-testid="text-field">
      <div class={s.fieldHead}>
        <span class={s.fieldName}>{f.label}</span>
        {edited && <Badge tone="info">変更あり</Badge>}
        {edited && (
          <button type="button" class={s.link} disabled={disabled} onClick={() => onChange(f.original)} data-testid="text-revert">
            もとの文に戻す
          </button>
        )}
      </div>
      {f.voice && (
        <p class={s.locked} data-testid="text-locked">
          <Icon name="lock" size={13} stroke={2.4} />
          <span>
            {rows.map((x, i) => (
              <span class={s.lockedLine} key={i}>
                {x}
              </span>
            ))}
          </span>
        </p>
      )}
      {(f.voice ? [] : rows).map((x, i) => {
        const locked = f.voiceLines.includes(i);
        return (
          <div class={s.row} key={i}>
            {locked ? (
              <p class={s.locked} data-testid="text-locked">
                <Icon name="lock" size={13} stroke={2.4} />
                <span>{x}</span>
              </p>
            ) : (
              <textarea
                class={s.input}
                rows={Math.min(8, Math.max(1, Math.ceil(Array.from(x).length / 21)))}
                value={x}
                placeholder={example}
                aria-label={rows.length > 1 ? `${f.label} ${i + 1}行目` : f.label}
                aria-invalid={problem ? 'true' : undefined}
                disabled={disabled}
                spellcheck={false}
                onInput={(e) => set(i, oneLine((e.currentTarget as HTMLTextAreaElement).value))}
                onKeyDown={(e) => {
                  // 1 つの欄 = 1 つの文。改行は入れない（変換を決める Enter はそのまま）
                  if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) e.preventDefault();
                }}
              />
            )}
            {range && rows.length > range.min && (
              <button type="button" class={s.del} disabled={disabled} aria-label={`${i + 1}行目を削除`} title="行を削除" onClick={() => onChange(rows.filter((_, k) => k !== i))} data-testid="text-row-del">
                <Icon name="close" size={13} stroke={2.6} />
              </button>
            )}
          </div>
        );
      })}
      {range && rows.length < range.max && (
        <button type="button" class={s.link} disabled={disabled} onClick={addRow} data-testid="text-row-add">
          ＋ 行を追加
        </button>
      )}
      {problem && <p class={s.problem}>{problem}</p>}
      {tight && !problem && (
        <p class={s.tight} role="status" data-testid="text-tight">
          1行に入りきらない行があります。短くするか、行を分けてください
        </p>
      )}
      {(f.voice || f.voiceLines.length > 0) && <p class={s.hint}>協力者の言葉は変更できません（話されたとおりに載せるため）</p>}
      {hint && <p class={s.hint}>{hint}</p>}
      {only && (
        <p class={s.hint} data-testid="text-one-side">
          {only}
        </p>
      )}
    </div>
  );
}
