/**
 * 見た目のカードをクリックしたとき、文字をいちばん小さくしても用紙に入りきらなければ、聞く窓（パネルに 1 つ置く）。
 */
import { Button, Dialog } from '../../ui/index.ts';
import type { AppContextX } from '../context.ts';
import { overflowAskOf } from './hoverPeek.ts';

export function OverflowAsk({ ctx }: { ctx: AppContextX }) {
  const q = overflowAskOf(ctx).value;
  return (
    <Dialog
      open={!!q}
      onClose={() => q?.answer(false)}
      title="このスタイルでは、文章が入りきりません"
      text={`「${q?.name ?? ''}」は、文字をいちばん小さくしても用紙からはみ出します。このまま変更しますか？（あとで元に戻せます）`}
      actions={
        <>
          <Button variant="quiet" onClick={() => q?.answer(false)}>
            やめる
          </Button>
          <Button variant="primary" onClick={() => q?.answer(true)} data-testid="overflow-apply">
            変更する
          </Button>
        </>
      }
    />
  );
}
