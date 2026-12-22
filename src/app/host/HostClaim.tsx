/**
 * 進行役用のリンク（h= つき）で開いたときの引きつぎ。入る前の画面（Entry）でも、入ったあとでも動く。
 *
 *   部屋が読めたら:
 *   - もう進行役 → 合いことばをこの端末にしまうだけ
 *   - いまの進行役が部屋にいる → たずねる（持ち主が自分のスマホで開いて、パソコンの進行役が外れてしまうのを防ぐ）
 *   - いない → たずねずに引きつぐ
 *   成功したら合いことばをしまう。失敗しても何も変えない（「このリンクでは、進行役になれなかった」）。
 *
 * アドレス欄の h= は、開いたときに App が外している。ここでは合いことばを画面にも記録にも出さない。
 */
import { useSignalEffect } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Button, Dialog } from '../../ui/index.ts';
import type { AppContextX } from '../context.ts';
import { markHostLinkCopied, writeHostKey } from '../shared/hostlink.ts';
import h from './host.module.css';

/** 部屋が読めてから、いる人の一覧が届くのを待つ時間（ms）。届く前に「いない」と決めて、いる進行役を外さないため */
export const CLAIM_SETTLE_MS = 1200;

type State = 'wait' | 'ask' | 'busy' | 'done';

export function HostClaim({ ctx, claim }: { ctx: AppContextX; claim: string | null }) {
  const { store } = ctx;
  const [state, setStateRaw] = useState<State>(claim ? 'wait' : 'done');
  const stateRef = useRef<State>(state);
  const setState = (v: State) => {
    stateRef.current = v;
    setStateRaw(v);
  };
  const [settled, setSettled] = useState(false);
  const readyAt = useRef(0);

  const run = async () => {
    if (!claim || stateRef.current === 'busy' || stateRef.current === 'done') return;
    setState('busy');
    let ok = false;
    try {
      ok = await store.claimHost(claim);
    } catch {
      ok = false;
    }
    if (ok) {
      writeHostKey(store.roomId, claim);
      // ホスト用リンクで入った人は、もうそのリンクを持っている（準備の「ホスト用リンク」を済みにする）
      markHostLinkCopied(store.roomId);
      ctx.toast({ text: 'ホストを引き継ぎました', tone: 'good', ttl: 6000 });
    } else {
      ctx.toast({ text: 'このリンクではホストになれませんでした', tone: 'warn', ttl: 8000 });
    }
    setState('done');
  };

  // 部屋が読めてから少し待つ（いる人の一覧が届くまで）
  useSignalEffect(() => {
    if (!claim || store.phase.value !== 'ready' || readyAt.current) return;
    readyAt.current = Date.now();
    const t = setTimeout(() => setSettled(true), CLAIM_SETTLE_MS);
    return () => clearTimeout(t);
  });

  useSignalEffect(() => {
    const phase = store.phase.value;
    const meta = store.meta.value;
    const isHost = store.isHost.value;
    const members = store.members.value;
    const online = store.status.value === 'online';
    if (!claim || stateRef.current !== 'wait') return;
    if (phase === 'missing') {
      setState('done');
      return;
    }
    if (phase !== 'ready' || !meta) return;
    if (isHost) {
      // もう進行役: しまうだけ
      writeHostKey(store.roomId, claim);
      setState('done');
      return;
    }
    if (!settled || !online) return;
    const present = members.some((m) => m.uid === meta.hostUid && m.uid !== store.uid);
    if (present) setState('ask');
    else void run();
  });
  // settled が変わったときにも、もう一度決める（signal ではないので）
  useEffect(() => {
    if (!settled || stateRef.current !== 'wait') return;
    const meta = store.meta.peek();
    if (store.phase.peek() !== 'ready' || !meta || store.status.peek() !== 'online') return;
    if (store.isHost.peek()) {
      writeHostKey(store.roomId, claim!);
      setState('done');
      return;
    }
    const present = store.members.peek().some((m) => m.uid === meta.hostUid && m.uid !== store.uid);
    if (present) setState('ask');
    else void run();
  }, [settled]);

  if (state !== 'ask' && state !== 'busy') return null;
  return (
    <Dialog
      open={state === 'ask'}
      onClose={() => setState('done')}
      title="ホストを引き継ぎますか？"
      text="今は別のパソコンがホストになっています。このパソコンに引き継ぎますか？"
      actions={
        <>
          <Button variant="quiet" onClick={() => setState('done')} data-testid="claim-skip">
            メンバーとして参加
          </Button>
          <Button variant="primary" icon="flag" onClick={() => void run()} data-testid="claim-take">
            引き継ぐ
          </Button>
        </>
      }
      modal
    >
      <p class={h.claimNote} data-testid="claim-ask">
        引き継ぐと、元のパソコンはメンバーの画面に切り替わります
      </p>
    </Dialog>
  );
}
