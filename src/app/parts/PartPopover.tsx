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
import { partNameOf } from '../../contracts/poster.ts';
import type { PickedPart, PosterPart } from '../../contracts/poster.ts';
import { ensureFonts } from '../../poster/index.ts';
import { ChoiceTile, Icon, IconButton, Popover, Stepper, Swatch, cx } from '../../ui/index.ts';
import { partAbout } from '../ask/logic.ts';
import { sceneNow, tallNow } from '../look/figureShape.tsx';
import type { AppContextX } from '../context.ts';
import { bodyMm, snapTo } from '../panels/narabe/fix.ts';
import { pickOuter, stageEl, useFollow } from './follow.ts';
import { pagesFor, readableFor, swatchesFor, colorName, fontGroupOf, ROLE_NAMES, type FontGroupId, type PaletteRole, type Row } from './rows.tsx';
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
  const scene = useComputed(() => sceneNow(ctx)).value;
  useEffect(() => {
    if (!part) return;
    const cur = ctx.askAbout.peek();
    if (!cur || (cur.part && !cur.card && !cur.assetId)) ctx.askAbout.value = partAbout(part, scene);
    return () => {
      const a = ctx.askAbout.peek();
      if (a && a.part === part && !a.card && !a.assetId) ctx.askAbout.value = null;
    };
  }, [part, scene, ctx]);

  const close = () => {
    ctx.pickedPart.value = null;
  };

  return (
    <Popover
      open={!!picked && !!anchor}
      anchor={anchor}
      bounds={bounds ?? undefined}
      onClose={close}
      label={picked ? `${partNameOf(picked.part, scene)}を変更` : '部分を変更'}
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
  const scene = useComputed(() => sceneNow(ctx)).value;
  const tall = tallNow(ctx);
  const titleSample = useMemo(() => {
    const v = ctx.packs.pack.value.blocks.title.variants.find((x) => x.id === store.design.value.titleVariant) ?? ctx.packs.pack.value.blocks.title.variants[0];
    const text = (v?.h1 ?? []).join('').replace(/\s+/g, '');
    return Array.from(text).slice(0, 3).join('') || 'すしーず';
  }, [ctx.packs.pack.value, store.design.value.titleVariant]);
  const pages = useMemo(() => pagesFor(picked.part, { theme, titleSample, scene, portrait: tall }), [picked.part, theme, titleSample, scene, tall]);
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

  // 書体の段を出すときは、見えている組の書体だけを読みこむ（27 書体を一度に読むと重い）
  const [fontGroup, setFontGroup] = useState<FontGroupId | null>(null);
  useEffect(() => setFontGroup(null), [picked.part]);
  useEffect(() => {
    if (!cur) return;
    const ids = new Set<FontId>();
    const add = (t: { patch: Parameters<typeof choose>[1] }) => t.patch.fonts && Object.values(t.patch.fonts).forEach((f) => f && ids.add(f as FontId));
    for (const r of cur.rows) {
      if (r.kind === 'tiles' && FONT_ROWS.has(r.id)) r.tiles.forEach(add);
      if (r.kind === 'fonts') {
        const g = r.groups.find((x) => x.id === (fontGroup ?? fontGroupOf(r.current))) ?? r.groups[0];
        g?.fonts.forEach(add);
      }
      if (r.id === 'weight') ids.add(theme.fonts.title);
    }
    if (ids.size > 0) void ensureFonts([...ids]).catch(() => undefined);
  }, [cur, theme.fonts.title, fontGroup]);

  // 直したことの知らせは、少しで消す
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 3500);
    return () => clearTimeout(t);
  }, [note]);

  const pick = (patch: Parameters<typeof choose>[1]) => {
    if (!canEdit) return;
    const r = choose(ctx, patch);
    if (r.corrected) setNote({ text: '読みやすい色に調整しました', key: Date.now() });
    else if (r.inkChanged) setNote({ text: '読みやすいように、文字の色も変更しました', key: Date.now() });
  };

  const renderRow = (row: Row) => {
    if (row.kind === 'fonts') {
      const gid = fontGroup ?? fontGroupOf(row.current);
      const group = row.groups.find((g) => g.id === gid) ?? row.groups[0];
      return (
        <div class={s.row} role="group" aria-label={row.label} data-row={row.id}>
          <div class={s.fontGroups} role="tablist" aria-label="フォントの種類">
            {row.groups.map((g) => (
              <button
                type="button"
                role="tab"
                class={s.fontGroup}
                aria-selected={g.id === group?.id ? 'true' : 'false'}
                data-has-current={g.fonts.some((t) => t.selected) ? 'true' : undefined}
                onClick={() => setFontGroup(g.id)}
                data-group={g.id}
              >
                {g.label}
              </button>
            ))}
          </div>
          <div class={s.fontList} data-testid="font-list">
            {group?.fonts.map((t) => (
              <button
                type="button"
                class={s.fontItem}
                aria-pressed={t.selected ? 'true' : 'false'}
                disabled={!canEdit}
                onClick={() => !t.selected && pick(t.patch)}
                title={t.caption}
                data-font={t.id}
              >
                <span class={s.fontSample}>{t.art}</span>
                <span class={s.fontName}>{t.caption}</span>
              </button>
            ))}
          </div>
        </div>
      );
    }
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
            label="本文のサイズ"
            value={look.typeScale}
            min={TYPE_SCALE.min}
            max={TYPE_SCALE.max}
            step={TYPE_SCALE.step}
            disabled={!canEdit}
            format={(v) => `${bodyMm(v)}mm`}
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
            <span class={s.roles} role="tablist" aria-label="変更する色">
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
                name={`${ROLE_NAMES[active]}を${colorName(c)}にする`}
                selected={c.toLowerCase() === current.toLowerCase()}
                disabled={!canEdit}
                onClick={() => c.toLowerCase() !== current.toLowerCase() && pick({ palette: { [active]: c } })}
              />
            </span>
          ))}
          <FreeColor role={active} value={current} disabled={!canEdit} onPreview={(c) => choose(ctx, { palette: { [active]: c } })} onCommit={(c) => pick({ palette: { [active]: c } })} />
        </div>
        {picked.part !== 'paper' && <p class={s.colorNote}>「{ROLE_NAMES[active]}」{/色$/.test(ROLE_NAMES[active]) ? '' : 'の色'}は、ポスター全体で共通です</p>}
      </div>
    );
  };

  const outer = picked.outer.filter((p, i, a) => a.indexOf(p) === i && p !== picked.part);

  return (
    <div class={s.body} data-part={picked.part} data-testid="part-body" style={maxH ? { maxHeight: `${maxH}px` } : undefined}>
      <div class={s.head}>
        <h3 class={s.title}>{partNameOf(picked.part, scene)}</h3>
        <span class={s.headNote}>{canEdit ? scopeOf(picked.part) : '閲覧のみ'}</span>
        <IconButton icon="close" label="閉じる" onClick={onClose} />
      </div>
      {outer.length > 0 && (
        <div class={s.trail} data-testid="part-outer">
          <span class={s.trailLabel}>周りの部分：</span>
          {outer.map((o, i) => (
            <>
              {i > 0 && (
                <span class={s.trailSep} aria-hidden="true">
                  ›
                </span>
              )}
              <button type="button" class={s.trailLink} onClick={() => (ctx.pickedPart.value = pickOuter(el, o))}>
                {partNameOf(o, scene)}
              </button>
            </>
          ))}
        </div>
      )}
      {pages.length > 1 && (
        <div class={s.tabs} role="tablist" aria-label="設定する項目">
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
      {/* 言葉でリクエストは、パネルの下の欄が「〇〇について」を付けて受ける（同じ欄を 2 つ出さない） */}
    </div>
  );
}

/** 何に効くか（1 か所をクリックしても、同じ種類の部分は全部そろって変わる） */
function scopeOf(part: PosterPart): string {
  if (part === 'title') return '';
  if (part === 'paper') return 'ポスター全体が変わります';
  return 'すべてに反映されます';
}

/** 部分の名前で選ぶ（ポスターの上をさわるのが苦手な人のため） */
export const PART_ORDER: PosterPart[] = ['title', 'heading', 'label', 'body', 'voice', 'panel', 'card', 'relation', 'place', 'paper'];


/**
 * 「自由に選ぶ」: 候補にない色を、OS の色えらびで。
 * 動かしているあいだは下書き（自分の画面だけ）を 1 フレームに 1 回だけ替え、離したら（change）もう一度選び直して、
 * 読みにくい色を直したときだけ「読みやすい色に調整しました」を 1 回出す（候補の色と同じ流れ）。
 * 色えらびの窓は OS が開くので、パネルの外で切れることはない（ブラウザが画面の中に置く）。
 */
function FreeColor({ role, value, disabled, onPreview, onCommit }: { role: PaletteRole; value: string; disabled: boolean; onPreview: (c: string) => void; onCommit: (c: string) => void }) {
  const frame = { id: 0, next: '' };
  const [ref] = useState(frame);
  const hex = /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : '#000000';
  return (
    <label class={cx(s.free, disabled && s.freeOff)} title="自由に選ぶ" data-testid="free-color">
      <input
        type="color"
        class={s.freeInput}
        value={hex}
        disabled={disabled}
        aria-label={`${ROLE_NAMES[role]}の色を自由に選ぶ`}
        onInput={(e) => {
          ref.next = (e.currentTarget as HTMLInputElement).value;
          if (ref.id) return;
          ref.id = requestAnimationFrame(() => {
            ref.id = 0;
            if (ref.next) onPreview(ref.next);
          });
        }}
        onChange={(e) => {
          if (ref.id) cancelAnimationFrame(ref.id);
          ref.id = 0;
          onCommit((e.currentTarget as HTMLInputElement).value);
        }}
      />
      <span class={s.freeRing} aria-hidden="true" />
      <span class={s.freeText}>自由に選ぶ</span>
    </label>
  );
}
