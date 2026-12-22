/**
 * 見た目のカードをクリックしたとき、文字をいちばん小さくしても用紙に入りきらなければ、聞く窓（パネルに 1 つ置く）。
 */
import { Button, Dialog } from '../../ui/index.ts';
import type { AppContextX } from '../context.ts';
import { overflowAskOf } from './hoverPeek.ts';
import { askDraft } from './AskDock.tsx';

export function OverflowAsk({ ctx }: { ctx: AppContextX }) {
  const q = overflowAskOf(ctx).value;
  return (
    <Dialog
      open={!!q}
      onClose={() => q?.answer(false)}
      title="このスタイルでは、文章が収まりません"
      text={`「${q?.name ?? ''}」は、文字を最小にしても用紙からはみ出します。このまま変更しますか？（あとで元に戻せます）`}
      actions={
        <>
          <Button variant="quiet" onClick={() => q?.answer(false)}>
            キャンセル
          </Button>
          {/* 言葉でリクエスト: カウンターの欄に例の言葉を入れて、カーソルを置く（送るのは本人） */}
          <Button
            variant="plain"
            onClick={() => {
              q?.answer(false);
              askDraft(ctx, '用紙に収まるように並べて');
            }}
            data-testid="overflow-ask"
          >
            言葉でリクエスト
          </Button>
          <Button variant="primary" onClick={() => q?.answer(true)} data-testid="overflow-apply">
            変更する
          </Button>
        </>
      }
    />
  );
}
