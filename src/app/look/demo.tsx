/**
 * 確かめ用のページ（demo/look.html）。役 B2 がパネルに置く前でも、色・フォントの部品を見て・押して確かめられる。
 *   ?what=color|font   どちらを出すか（ページの上の切りかえでも替えられる）
 *   ?theme=<id>        はじめに反映されているスタイル（既定 mint）
 * 左にポスター（プレビュー中ならプレビューのテーマ）、右にパネルの幅（360px）で部品を置く。
 * window.__look に、押された記録（tries）と、反映（apply）・プレビューをやめる（stop）を出す（e2e が使う）。
 */
import { render } from 'preact';
import { signal } from '@preact/signals';
import { useEffect, useState } from 'preact/hooks';
import type { ContentPack } from '../../contracts/content.ts';
import type { DesignState, ThemeTokens } from '../../contracts/design.ts';
import { loadDummyPack, thumbUrl } from '../../poster/index.ts';
import { THEMES } from '../../presets/themes.ts';
import { PanelSection, Segmented, UiRoot } from '../../ui/index.ts';
import { mockDesign } from '../../ui/screens/mock.tsx';
import type { AppContextX } from '../context.ts';
import { ColorwayPicker, TypesetPicker } from './pickers.tsx';

const q = new URLSearchParams(location.search);
const start = THEMES.find((t) => t.id === q.get('theme')) ?? THEMES.find((t) => t.id === 'mint')!;
const design = signal<DesignState>(mockDesign(start));
const trying = signal<{ label: string; patch: { theme: ThemeTokens }; apply: () => void } | null>(null);
const tryingKey = signal<string | null>(null);
const what = signal<'color' | 'font'>(q.get('what') === 'font' ? 'font' : 'color');
const tries: { key: string; name: string; what: string; theme: ThemeTokens }[] = [];

// 部品が読むのは ctx.trying と ctx.store.design だけ
const ctx = { trying, store: { design } } as unknown as AppContextX;

let packP: Promise<ContentPack | null> | null = null;

/** 小さな絵（テーマ全体で覚える。id だけで覚えると、色ちがいが同じ絵になる） */
function Thumb({ theme, width = 360, fit = 'cover' }: { theme: ThemeTokens; width?: number; fit?: 'cover' | 'contain' }) {
  const [url, setUrl] = useState<string | null>(null);
  const key = JSON.stringify(theme);
  useEffect(() => {
    let alive = true;
    const pp = (packP ??= loadDummyPack());
    void pp
      .then((p) => (p ? thumbUrl({ ...design.peek(), theme }, p, width) : null))
      .then((u) => alive && setUrl(u))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [key, width]);
  return url ? <img src={url} alt="" style={{ display: 'block', width: '100%', height: '100%', objectFit: fit }} draggable={false} /> : <span style={{ display: 'block', width: '100%', height: '100%', background: theme.palette.ground }} />;
}

function onTry(o: { key: string; name: string; theme: ThemeTokens; what: 'color' | 'font' }) {
  tries.push(o);
  if (tryingKey.value === o.key) {
    trying.value = null;
    tryingKey.value = null;
    return;
  }
  tryingKey.value = o.key;
  trying.value = {
    label: `${o.what === 'color' ? '色' : 'フォント'}「${o.name}」`,
    patch: { theme: o.theme },
    apply: () => {
      design.value = { ...design.value, theme: o.theme };
      trying.value = null;
      tryingKey.value = null;
    },
  };
}

declare global {
  interface Window {
    __look?: { tries: typeof tries; apply: () => void; stop: () => void; design: () => DesignState; setWhat: (w: 'color' | 'font') => void };
  }
}
window.__look = {
  tries,
  apply: () => trying.value?.apply(),
  stop: () => {
    trying.value = null;
    tryingKey.value = null;
  },
  design: () => design.value,
  setWhat: (w) => (what.value = w),
};

function App() {
  const shown = trying.value?.patch.theme ?? design.value.theme;
  const P = what.value === 'color' ? ColorwayPicker : TypesetPicker;
  return (
    <UiRoot>
      <div style={{ display: 'flex', height: '100vh', background: '#e9eaee' }}>
        <div style={{ flex: 1, minWidth: 0, padding: '16px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }} data-testid="look-stage">
            <Thumb theme={shown} width={1400} fit="contain" />
          </div>
          <div style={{ font: '13px system-ui', color: '#333' }} data-testid="look-bar">
            {trying.value ? `プレビュー中（自分だけに表示）　${trying.value.label}` : '反映中のポスター'}
          </div>
        </div>
        <aside style={{ width: '360px', flex: 'none', background: '#fff', overflowY: 'auto', padding: '16px', boxSizing: 'border-box' }} data-testid="look-panel">
          <div style={{ marginBottom: '12px' }}>
            <Segmented
              value={what.value}
              options={[
                { value: 'color', label: '色' },
                { value: 'font', label: 'フォント' },
              ]}
              onChange={(v) => (what.value = v)}
              label="変えるもの"
            />
          </div>
          <PanelSection title={what.value === 'color' ? '色' : 'フォント'}>
            <P ctx={ctx} thumb={(t) => <Thumb theme={t} />} onTry={onTry} tryingKey={tryingKey.value} />
          </PanelSection>
        </aside>
      </div>
    </UiRoot>
  );
}

render(<App />, document.getElementById('app')!);
