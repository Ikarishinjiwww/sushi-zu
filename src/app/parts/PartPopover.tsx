/**
 * 「さわって変える」: 指さした部分のすぐ横に出る、小さな選択肢の窓。
 * - 絵で選ぶ。見えるのは 2 段まで（多い部分は、上の切りかえでページを替える）
 * - 最後は色の段。その下に「この外側」（押すと外側の部分へ）と、ことばでたのむ 1 行（その部分について）
 * - 選ぶと下書きが「ためし中」として舞台に出る（session.ts）。読めない色を選んだら、直したと小さく言う
 * - 舞台を動かしても、指さした要素についていく。舞台の外へは出ない。なるべく要素にかぶらない
 * - Esc・外を押すと閉じる（下書きは、当てるかやめるまで残る）
 */
import { useComputed } from '@preact/signals';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { TYPE_SCALE } from '../../contracts/design.ts';
import type { FontId } from '../../contracts/design.ts';
import { PART_NAMES } from '../../contracts/poster.ts';
import type { PickedPart, PosterPart } from '../../contracts/poster.ts';
import { ensureFonts } from '../../poster/index.ts';
import { ChoiceTile, Icon, IconButton, Popover, Stepper, Swatch, cx } from '../../ui/index.ts';
import { Ask } from '../ask/Ask.tsx';
import { partAbout } from '../ask/logic.ts';
import type { AppContextX } from '../context.ts';
import { bodyMm, snapTo } from '../panels/narabe/fix.ts';
import { pickOuter, stageEl, useFollow } from './follow.ts';
import { pagesFor, readableFor, swatchesFor, colorName, ROLE_NAMES, type PaletteRole, type Row } from './rows.tsx';
import { choose, chooseTypeScale, shownLook } from './session.ts';
import s from './parts.module.css';

const FONT_ROWS = new Set(['title-font', 'heading-font', 'body-font', 'voice-font', 'weight']);

export interface PartPopoverProps {
  ctx: AppContextX;
}

export function PartPopover({ ctx }: PartPopoverProps) {
  const picked = ctx.pickedPart.value;
  const { anchor, bounds, el } = useFollow(picked);

  // ことばでたのむ欄に「〇〇 について」を付ける（閉じたら、付けたものだけ外す）
  const part = picked?.part ?? null;
  useEffect(() => {
    if (!part) return;
    const cur = ctx.askAbout.peek();
    if (!cur || (cur.part && !cur.card && !cur.assetId)) ctx.askAbout.value = partAbout(part);
    return () => {
      const a = ctx.askAbout.peek();
      if (a && a.part === part && !a.card && !a.assetId) ctx.askAbout.value = null;
    };
  }, [part, ctx]);

  const close = () => {
    ctx.pickedPart.value = null;
  };

  return (
    <Popover
      open={!!picked && !!anchor}
      anchor={anchor}
      bounds={bounds ?? undefined}
      onClose={close}
      label={picked ? `${PART_NAMES[picked.part]}を変える` : '部分を変える'}
      prefer={['right', 'left', 'bottom', 'top']}
      keepOpenOn={(t) => {
        // 舞台の上（別の部分を指さし直す）と、右のパネルの中では閉じない
        if (stageEl()?.contains(t)) return true;
        if (t.closest('[data-testid=panel-slot]')) return true;
        if (t.closest('[data-testid=try-bar]')) return true;
        return false;
      }}
      data-testid="part-popover"
    >
      {picked && <PartBody ctx={ctx} picked={picked} el={el} onClose={close} maxH={bounds ? Math.max(200, Math.floor(bounds.h - 28)) : null} />}
    </Popover>
  );
}

function PartBody({ ctx, picked, el, onClose, maxH }: { ctx: AppContextX; picked: PickedPart; el: Element | null; onClose: () => void; maxH: number | null }) {
  const { store } = ctx;
  const look = useComputed(() => shownLook(ctx)).value;
  const theme = look.theme;
  const canEdit = store.canEdit.value;
  const titleSample = useMemo(() => {
    const v = ctx.packs.pack.value.blocks.title.variants.find((x) => x.id === store.design.value.titleVariant) ?? ctx.packs.pack.value.blocks.title.variants[0];
    const text = (v?.h1 ?? []).join('').replace(/\s+/g, '');
    return Array.from(text).slice(0, 3).join('') || 'すしーず';
  }, [ctx.packs.pack.value, store.design.value.titleVariant]);
  const pages = useMemo(() => pagesFor(picked.part, { theme, titleSample }), [picked.part, theme, titleSample]);
  const [page, setPage] = useState(0);
  const [note, setNote] = useState<{ text: string; key: number } | null>(null);
  const [role, setRole] = useState<PaletteRole | null>(null);

  // 部分が替わったら、最初のページから
  useEffect(() => {
    setPage(0);
    setRole(null);
    setNote(null);
  }, [picked.part]);
  const cur = pages[Math.min(page, pages.length - 1)] ?? pages[0];

  // 書体の段を出すときは、その書体を読みこむ
  useEffect(() => {
    if (!cur) return;
    const ids = new Set<FontId>();
    for (const r of cur.rows) {
      if (r.kind === 'tiles' && FONT_ROWS.has(r.id)) for (const t of r.tiles) if (t.patch.fonts) Object.values(t.patch.fonts).forEach((f) => f && ids.add(f as FontId));
      if (r.id === 'weight') ids.add(theme.fonts.title);
    }
    if (ids.size > 0) void ensureFonts([...ids]).catch(() => undefined);
  }, [cur, theme.fonts.title]);

  // 直したことの知らせは、少しで消す
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 3500);
    return () => clearTimeout(t);
  }, [note]);

  const pick = (patch: Parameters<typeof choose>[1]) => {
    if (!canEdit) return;
    const r = choose(ctx, patch);
    if (r.corrected) setNote({ text: '読みやすい色に直した', key: Date.now() });
    else if (r.inkChanged) setNote({ text: '読めるように、文字の色も変えた', key: Date.now() });
  };

  const renderRow = (row: Row) => {
    if (row.kind === 'tiles') {
      return (
        <div class={s.row} role="group" aria-label={row.label} data-row={row.id}>
          <span class={s.rowLabel}>{row.label}</span>
          <div class={s.tiles}>
            {row.tiles.map((t) => (
              <ChoiceTile art={t.art} caption={t.caption} selected={t.selected} disabled={!canEdit} onClick={() => !t.selected && pick(t.patch)} />
            ))}
          </div>
        </div>
      );
    }
    if (row.kind === 'size') {
      return (
        <div class={s.row} data-row="size">
          <Stepper
            label="本文の大きさ"
            value={look.typeScale}
            min={TYPE_SCALE.min}
            max={TYPE_SCALE.max}
            step={TYPE_SCALE.step}
            disabled={!canEdit}
            format={(v) => `${bodyMm(v)} mm`}
            onChange={(v) => chooseTypeScale(ctx, snapTo(v, TYPE_SCALE.min, TYPE_SCALE.max, TYPE_SCALE.step))}
          />
        </div>
      );
    }
    const roles = row.roles;
    const active = role && roles.includes(role) ? role : roles[0]!;
    const current = theme.palette[active];
    return (
      <div class={s.row} role="group" aria-label={row.label} data-row={row.id}>
        <span class={s.rowLabel}>
          {roles.length > 1 ? (
            <span class={s.roles} role="tablist" aria-label="どの色">
              {roles.map((r) => (
                <button type="button" role="tab" aria-selected={r === active ? 'true' : 'false'} class={s.role} onClick={() => setRole(r)} data-role={r}>
                  <span class={s.roleDot} style={{ background: theme.palette[r] }} />
                  {ROLE_NAMES[r]}
                </button>
              ))}
            </span>
          ) : (
            row.label
          )}
        </span>
        <div class={cx(s.tiles, s.swatches)} role="radiogroup" aria-label={ROLE_NAMES[active]} data-role-active={active}>
          {swatchesFor(active, current).map((c) => (
            <span class={cx(s.sw, !readableFor(active, c, theme) && s.swWeak)}>
              <Swatch
                color={c}
                name={`${ROLE_NAMES[active]}を${colorName(c)}に`}
                selected={c.toLowerCase() === current.toLowerCase()}
                disabled={!canEdit}
                onClick={() => c.toLowerCase() !== current.toLowerCase() && pick({ palette: { [active]: c } })}
              />
            </span>
          ))}
        </div>
      </div>
    );
  };

  const outer = picked.outer.filter((p, i, a) => a.indexOf(p) === i && p !== picked.part);

  return (
    <div class={s.body} data-part={picked.part} data-testid="part-body" style={maxH ? { maxHeight: `${maxH}px` } : undefined}>
      <div class={s.head}>
        <h3 class={s.title}>{PART_NAMES[picked.part]}</h3>
        <span class={s.headNote}>{canEdit ? 'ここだけ変わる' : '見るだけ'}</span>
        <IconButton icon="close" label="閉じる" onClick={onClose} />
      </div>
      {outer.length > 0 && (
        <div class={s.trail} data-testid="part-outer">
          <span class={s.trailLabel}>この外側:</span>
          {outer.map((o, i) => (
            <>
              {i > 0 && (
                <span class={s.trailSep} aria-hidden="true">
                  ›
                </span>
              )}
              <button type="button" class={s.trailLink} onClick={() => (ctx.pickedPart.value = pickOuter(el, o))}>
                {PART_NAMES[o]}
              </button>
            </>
          ))}
        </div>
      )}
      {pages.length > 1 && (
        <div class={s.tabs} role="tablist" aria-label="選ぶもの">
          {pages.map((p, i) => (
            <button type="button" role="tab" class={s.tab} aria-selected={i === Math.min(page, pages.length - 1) ? 'true' : 'false'} onClick={() => setPage(i)}>
              {p.label}
            </button>
          ))}
        </div>
      )}
      <div class={s.rows} key={`${picked.part}:${page}`}>
        {cur?.rows.map(renderRow)}
        <p class={cx(s.note, note && s.noteOn)} role="status" aria-live="polite" data-testid="part-note">
          {note && (
            <>
              <Icon name="check" size={14} stroke={2.6} />
              {note.text}
            </>
          )}
        </p>
      </div>
      <div class={s.ask}>
        <Ask ctx={ctx} target="theme" compact placeholder={`${PART_NAMES[picked.part]}を、どうしたい？`} />
      </div>
    </div>
  );
}

/** 部分の名前で選ぶ（ポスターの上をさわるのが苦手な人のため） */
export const PART_ORDER: PosterPart[] = ['title', 'heading', 'label', 'body', 'voice', 'panel', 'card', 'relation', 'place', 'paper'];

