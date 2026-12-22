/**
 * こけたところだけを、やさしい一文と「もう一度」に置きかえる。ほかの場所は動きつづける。
 * 同じ場所が何度もこけるときは、ログを 1 回だけ出す。
 */
import { Component, type ComponentChildren } from 'preact';
import { Button, Icon } from '../ui/index.ts';
import s from './app.module.css';

interface Props {
  /** どこか（ログ用。画面には出さない） */
  where: string;
  children: ComponentChildren;
  /** 小さく出す（バーなど、場所がせまいとき） */
  compact?: boolean;
  /** 暗い地の上 */
  dark?: boolean;
  /** 「もう一度」を押したとき（中身を作り直す前に呼ぶ） */
  onReset?: () => void;
  /** こけたときに出すもの（無ければ、やさしい一文と「もう一度」） */
  renderError?: (reset: () => void) => ComponentChildren;
}

interface State {
  error: unknown;
  epoch: number;
}

const logged = new Set<string>();

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, epoch: 0 };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error: error ?? new Error('unknown') };
  }

  componentDidCatch(error: unknown): void {
    const key = `${this.props.where}:${error instanceof Error ? error.message : String(error)}`;
    if (!logged.has(key)) {
      logged.add(key);
      console.warn(`[app] ${this.props.where} でつまずいた`, error);
    }
    if (!this.state.error) this.setState({ error: error ?? new Error('unknown') });
  }

  reset = (): void => {
    try {
      this.props.onReset?.();
    } catch {
      /* 作り直すだけ */
    }
    this.setState((st) => ({ error: null, epoch: st.epoch + 1 }));
  };

  render() {
    if (!this.state.error) {
      // epoch を key にして、もう一度のときは中身を作り直す
      return <ErrorEpoch key={this.state.epoch}>{this.props.children}</ErrorEpoch>;
    }
    const { compact, dark, renderError } = this.props;
    if (renderError) return <>{renderError(this.reset)}</>;
    return (
      <div class={compact ? s.oopsCompact : s.oops} data-dark={dark ? 'true' : undefined} role="alert" data-testid="oops">
        {!compact && (
          <span class={s.oopsIcon} aria-hidden="true">
            <Icon name="alert" size={22} />
          </span>
        )}
        <span class={s.oopsText}>{compact ? 'この部分を表示できませんでした' : 'この部分を表示できませんでした。ほかの部分はそのまま使えます'}</span>
        <Button size="sm" variant={dark ? 'onDark' : 'plain'} icon="retry" onClick={this.reset}>
          再読み込み
        </Button>
      </div>
    );
  }
}

function ErrorEpoch({ children }: { children: ComponentChildren }) {
  return <>{children}</>;
}

/** どこにも受けとめられなかった Promise の失敗を、1 回だけ記録する（画面にそのまま出さない） */
export function installGlobalGuards(): void {
  if (typeof window === 'undefined') return;
  const w = window as unknown as { __sushiGuards?: boolean };
  if (w.__sushiGuards) return;
  w.__sushiGuards = true;
  const seen = new Set<string>();
  window.addEventListener('unhandledrejection', (e) => {
    e.preventDefault();
    const r = e.reason;
    const key = r instanceof Error ? `${r.name}:${r.message}` : String(r);
    if (seen.has(key)) return;
    seen.add(key);
    console.warn('[app] 受けとめられなかった失敗', r);
  });
}
