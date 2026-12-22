/** 「さわって変える」の下書き（session.ts）を、にせの ctx で確かめる */
import { effect, signal } from '@preact/signals';
import { describe, expect, it, vi } from 'vitest';
import type { TryState } from '../../contracts/app.ts';
import { makeDesign } from '../../contracts/design.ts';
import type { DesignState } from '../../contracts/design.ts';
import { LAYOUT_PRESETS } from '../../presets/layouts.ts';
import { THEMES } from '../../presets/themes.ts';
import type { AppContextX } from '../context.ts';
import { DRAFT_LABEL, choose, chooseTypeScale, liveDraft, shownLook } from './session.ts';

function fake() {
  const design = signal<DesignState>(makeDesign(LAYOUT_PRESETS[0]!, THEMES[0]!));
  const trying = signal<TryState | null>(null);
  const applyTheme = vi.fn();
  const applyLook = vi.fn();
  const ctx = {
    store: { design, applyTheme, applyLook },
    trying,
    tryOut(t: TryState) {
      trying.value = { label: t.label, patch: { ...t.patch }, apply: t.apply };
    },
  } as unknown as AppContextX;
  return { ctx, design, trying, applyTheme, applyLook };
}

describe('parts: 下書き', () => {
  it('最初に選ぶと、ためし中になる。選ぶたびに足していく', () => {
    const f = fake();
    choose(f.ctx, { heading: 'band' });
    expect(f.trying.value?.label).toBe(DRAFT_LABEL);
    choose(f.ctx, { panel: 'box' });
    const t = f.trying.value!.patch.theme!;
    expect(t.heading).toBe('band');
    expect(t.panel).toBe('box');
    expect(liveDraft(f.ctx)).not.toBeNull();
  });
  it('当てると applyTheme（custom・名前に＋）。部屋のテーマは選ぶあいだ変わらない', () => {
    const f = fake();
    choose(f.ctx, { heading: 'band' });
    expect(f.design.value.theme.heading).toBe('plain');
    f.trying.value!.apply();
    const [theme, label] = f.applyTheme.mock.calls[0]!;
    expect(theme.id).toBe('custom');
    expect(theme.name).toBe(`${THEMES[0]!.name}＋`);
    expect(theme.heading).toBe('band');
    expect(label).toBe(`${THEMES[0]!.name}＋`);
  });
  it('本文の大きさを変えたら applyLook（大きさつき、履歴 1 件）', () => {
    const f = fake();
    choose(f.ctx, { fonts: { body: 'zen-maru' } });
    chooseTypeScale(f.ctx, 0.95);
    expect(shownLook(f.ctx).typeScale).toBe(0.95);
    f.trying.value!.apply();
    expect(f.applyTheme).not.toHaveBeenCalled();
    expect(f.applyLook.mock.calls[0]![0].typeScale).toBe(0.95);
    expect(f.applyLook.mock.calls[0]![0].theme.fonts.body).toBe('zen-maru');
  });
  it('ほかの案をためしているときは、その案から始め、大きさも引きつぐ', () => {
    const f = fake();
    f.ctx.tryOut({ label: `スタイル「${THEMES[1]!.name}」`, patch: { theme: THEMES[1]!, type: { scale: 0.9 } }, apply: () => undefined });
    choose(f.ctx, { heading: 'underline' });
    const t = f.trying.value!;
    expect(t.patch.theme!.palette.paper).toBe(THEMES[1]!.palette.paper);
    expect(t.patch.theme!.heading).toBe('underline');
    expect(t.patch.type?.scale).toBe(0.9);
    t.apply();
    expect(f.applyLook.mock.calls[0]![0].theme.name).toBe(`${THEMES[1]!.name}＋`);
  });
  it('ほかのものをためす・やめると、下書きは消える', () => {
    const f = fake();
    choose(f.ctx, { heading: 'band' });
    f.ctx.tryOut({ label: '題目', patch: { titleVariant: 'katari' }, apply: () => undefined });
    expect(liveDraft(f.ctx)).toBeNull();
    choose(f.ctx, { panel: 'fill' });
    expect(f.trying.value!.patch.theme!.heading).toBe('plain');
    f.trying.value = null;
    expect(liveDraft(f.ctx)).toBeNull();
  });
  it('見えているものは signal で変わる（描き直しに使える）', () => {
    const f = fake();
    const seen: string[] = [];
    const off = effect(() => void seen.push(shownLook(f.ctx).theme.heading));
    choose(f.ctx, { heading: 'tab' });
    off();
    expect(seen).toEqual(['plain', 'tab']);
  });
});
