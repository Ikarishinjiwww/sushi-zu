/**
 * はじめて入ったとき（1 回だけ・その人の画面だけ）のカード（AI-FIRST 5 章）。
 * いちばん上は「言葉でたのむと、ポスターがその場で変わります」と、押せる例 3 つ（押すと閉じて、そのまま送る）。
 * たのめないとき（examples が空）は例を出さず、直接さわる話だけ。
 */
import { Button } from '../primitives/Button.tsx';
import { Dialog } from '../primitives/overlay.tsx';
import { Sushi } from '../art/sushi.tsx';
import s from './welcome.module.css';

export interface WelcomeCardProps {
  open: boolean;
  /** 〔はじめる〕・閉じる */
  onStart: () => void;
  /** 〔使い方を見る〕 */
  onShow: () => void;
  /** 押せる例（言葉でたのめるときだけ。空なら例を出さない） */
  examples?: string[];
  /** 例を押した（閉じて、そのまま送る） */
  onExample?: (text: string) => void;
  /** アドバイスが届いている（いちばん上を「気になった点が3つ届いています」〔見る〕に） */
  onAdvice?: () => void;
  /** たのめないホストに〔キーを入力〕（ホストメニューを開く） */
  onKeys?: () => void;
}

export function WelcomeCard({ open, onStart, onShow, examples = [], onExample, onAdvice, onKeys }: WelcomeCardProps) {
  const canAsk = examples.length > 0 && !!onExample;
  return (
    <Dialog
      open={open}
      onClose={onStart}
      title="みんなで1枚のポスターをデザインします"
      actions={
        <>
          <Button variant="plain" onClick={onShow} data-testid="welcome-show">
            使い方を見る
          </Button>
          <Button variant="primary" onClick={onStart} data-testid="welcome-start">
            はじめる
          </Button>
        </>
      }
    >
      <div class={s.body} data-testid="welcome">
        {onAdvice ? (
          <section class={s.ask} data-testid="welcome-advice">
            <p class={s.askHead}>
              <Sushi kind="maguro" size={40} class={s.askChar} />
              <span>
                <b>このポスターを見て、気になった点が3つ届いています</b>
                <small>カードにカーソルを合わせると、自分の画面だけで試せます</small>
              </span>
            </p>
            <div class={s.examples}>
              <Button variant="primary" size="sm" onClick={onAdvice} data-testid="welcome-advice-open">
                見る
              </Button>
            </div>
          </section>
        ) : onKeys ? (
          <section class={s.ask} data-testid="welcome-keys">
            <p class={s.askHead}>
              <Sushi kind="maguro" size={40} class={s.askChar} />
              <span>
                <b>ホストメニューでAPIキーを入力すると、言葉でリクエストできます</b>
                <small>「夜の回転ずしみたいに」のように入力すると、ポスターの案が届きます</small>
              </span>
            </p>
            <div class={s.examples}>
              <Button variant="primary" size="sm" onClick={onKeys} data-testid="welcome-keys-open">
                APIキーを入力
              </Button>
            </div>
          </section>
        ) : canAsk ? (
          <section class={s.ask}>
            <p class={s.askHead}>
              <Sushi kind="maguro" size={40} class={s.askChar} />
              <span>
                <b>言葉でリクエストすると、ポスターの案が3つ届きます</b>
                <small>ポスターの下の欄に入力します。例をクリックすると、そのまま送れます</small>
              </span>
            </p>
            <div class={s.examples}>
              {examples.map((t) => (
                <button type="button" class={s.example} key={t} onClick={() => onExample!(t)} data-testid="welcome-example">
                  「{t}」
                </button>
              ))}
            </div>
          </section>
        ) : null}
        <ul class={s.list}>
          <li>ブロックはドラッグして動かせます。角をドラッグすると、文字の大きさが変わります</li>
          <li>誰かが変更すると、全員のポスターに反映されます。「元に戻す」でいつでも戻せます</li>
          <li>文の気になるところは、だれでも直せます。上のタブは、どれからでも開けます</li>
        </ul>
      </div>
    </Dialog>
  );
}
