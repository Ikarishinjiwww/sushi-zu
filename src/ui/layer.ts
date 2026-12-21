/**
 * 浮かぶもの（ポップオーバー・ダイアログ・引き出し・ヒント）を置く層。
 * 最初に使われたときに document.body の最後に 1 つだけ作る（import しただけでは作らない）。
 * 層にも .ui-root を付けるので、トークンがそのまま効く。
 */
let layer: HTMLElement | null = null;
let motion: string | null = null;

export function getLayer(): HTMLElement | null {
  if (typeof document === 'undefined' || !document.body) return null;
  if (layer && layer.isConnected) return layer;
  layer = document.createElement('div');
  layer.className = 'ui-root ui-layer';
  layer.setAttribute('data-ui-layer', '');
  // 層そのものは場所を取らない。中身が fixed で浮かぶ
  layer.style.cssText = 'position:fixed;inset:0 auto auto 0;width:0;height:0;z-index:2147483000;';
  if (motion) layer.setAttribute('data-motion', motion);
  document.body.appendChild(layer);
  return layer;
}

/** UiRoot の「動きを減らす」設定を層にも写す */
export function syncLayerMotion(value: string | null): void {
  motion = value;
  if (!layer) return;
  if (value) layer.setAttribute('data-motion', value);
  else layer.removeAttribute('data-motion');
}
