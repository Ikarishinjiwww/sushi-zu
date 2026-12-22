/**
 * 〔画風：おまかせ ▾〕— イラストの画風の選びもの。画風が効く場所（カウンターの入力欄のとなり・清書の窓）に置く。
 *   import { StylePick } from '../ask/index.ts'
 *   <StylePick ctx={ctx} />            カウンター: 画風の名前つき（せまいときは見本の絵 +「画風」だけ）
 *   <StylePick ctx={ctx} compact />    いつも短い形
 * 押すと棚が開く。先頭が「おまかせ」（決めない）。選ぶと部屋の設定（store.artStyle。全員に効く）が変わり、棚は閉じる。
 * main = ctx.styleShelfOpen が変わったときに開くもの（カウンターの 1 つだけ。2 つ同時に開かないように）。
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { ART_GROUPS, ART_STYLES, styleFromSample } from '../../ai/styles.ts';
import { Icon, Popover, StyleShelf, cx } from '../../ui/index.ts';
import type { AppContextX } from '../context.ts';
import { recommendedTouch } from '../panels/sushi/touch.ts';
import s from './stylepick.module.css';

const ITEMS = ART_STYLES.map((x) => ({ id: x.id, label: x.label, group: x.group, url: x.thumb }));
/** 窓の部品が、収める範囲のふちから空ける幅（ui/primitives/placement.ts の margin） */
const EDGE = 12;
const LEAD = '言葉でリクエストしたイラストと、手描きの清書に使われます。「おまかせ」のあいだは、毎回3つの画風で届きます';

export function StylePick({ ctx, compact, main }: { ctx: AppContextX; compact?: boolean; main?: boolean }) {
  const { store } = ctx;
  const btn = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [bounds, setBounds] = useState<{ x: number; y: number; w: number; h: number } | undefined>(undefined);
  const open = !!anchor;
  const width = Math.min(748, (bounds?.w ?? window.innerWidth) - EDGE * 2);
  const style = store.artStyle.value;
  // 棚から選んだもの。リクエストの絵から決まったときは id が無いので、名前で見本を探す
  const sample = style ? ART_STYLES.find((x) => (style.sampleId ? x.id === style.sampleId : x.label === style.label)) ?? null : null;
  const from = style?.anchorAssetId ? store.assets.value.find((a) => a.id === style.anchorAssetId)?.thumb : undefined;
  const pic = sample?.thumb ?? from ?? null;
  const canEdit = store.canEdit.value;
  const show = () => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    // カウンターの中では、カウンターの幅に収める（右のパネルにかぶせない）
    const dock = btn.current?.closest('[data-testid=ask-dock]')?.getBoundingClientRect();
    setBounds(dock ? { x: dock.left - EDGE, y: 0, w: dock.width + EDGE * 2, h: window.innerHeight } : undefined);
    setAnchor({ x: r.left, y: r.top, w: r.width, h: r.height });
  };
  const close = () => setAnchor(null);

  // お知らせの〔変更〕などから開く
  useEffect(() => {
    if (!main) return;
    let first = true;
    return ctx.styleShelfOpen.subscribe(() => {
      if (first) first = false;
      else requestAnimationFrame(show);
    });
  }, [ctx, main]);
  // 窓の大きさが変わったら、位置を合わせ直す
  useEffect(() => {
    if (!open) return;
    window.addEventListener('resize', show);
    return () => window.removeEventListener('resize', show);
  }, [open]);

  const rec = open ? recommendedTouch(store.design.value.theme) : null;
  const name = style?.label ?? 'おまかせ';
  return (
    <>
      <button
        ref={btn}
        type="button"
        class={cx(s.pick, compact && s.compact)}
        onClick={() => (open ? close() : show())}
        disabled={!canEdit}
        aria-haspopup="dialog"
        aria-expanded={open ? 'true' : 'false'}
        aria-label={`イラストの画風：${name}`}
        title={`イラストの画風：${name}`}
        data-testid="style-pick"
      >
        {pic ? <img class={s.pic} src={pic} alt="" draggable={false} /> : <Icon name="image" size={16} />}
        <span class={s.word}>画風</span>
        <span class={s.name}>：{name}</span>
        <Icon name="chevronDown" size={13} stroke={2.6} class={s.arrow} />
      </button>
      <Popover
        open={open}
        anchor={anchor}
        onClose={close}
        label="イラストの画風"
        prefer={['top', 'bottom']}
        bounds={bounds}
        width={width}
        keepOpenOn={(t) => !!btn.current?.contains(t)}
        data-testid="style-pick-shelf"
      >
        <div class={cx(s.panel, width < 560 && s.narrow)}>
          <div class={s.head}>
            <h3 class={s.title}>イラストの画風（全員共通）</h3>
            <button
              type="button"
              class={cx(s.auto, !style && s.autoOn)}
              aria-pressed={style ? 'false' : 'true'}
              onClick={() => {
                if (style) store.setArtStyle(null);
                close();
              }}
              data-testid="style-auto"
            >
              {!style && <Icon name="check" size={15} stroke={3} />}
              おまかせ
            </button>
            <button type="button" class={s.close} onClick={close} aria-label="閉じる">
              <Icon name="close" size={16} />
            </button>
          </div>
          <p class={s.lead}>{LEAD}</p>
          <StyleShelf
            title=""
            note=""
            columns={5}
            class={s.shelf}
            items={ITEMS}
            groups={ART_GROUPS}
            value={sample?.id ?? null}
            recommended={rec ? [rec] : []}
            onPick={(id) => {
              if (id !== sample?.id || !style?.sampleId) store.setArtStyle(styleFromSample(id));
              close();
            }}
          />
        </div>
      </Popover>
    </>
  );
}
