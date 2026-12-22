/**
 * パソコンの部屋: 上のバー / まんなかの舞台 / 右のパネル。ホストにはホストメニュー。
 * それぞれが自分の境界（ErrorBoundary）を持つ。1 か所がこけても、ほかは動く。
 * 案内の土台（いまの光・最初のヒント・ステップが変わったときのカード）は GuideLayer。
 */
import { RoomFrame } from '../../ui/index.ts';
import type { AppContextX } from '../context.ts';
import { ErrorBoundary } from '../ErrorBoundary.tsx';
import { HostDrawer } from '../host/HostDrawer.tsx';
import { PANELS } from '../panels/registry.ts';
import * as askModule from '../ask/index.ts';
import { MISSIONS } from '../../contracts/room.ts';
import { StageArea } from '../stage/StageArea.tsx';
import { Bar } from './Bar.tsx';
import { GuideLayer } from './GuideLayer.tsx';
import s from '../app.module.css';

type BoardComponent = (p: { ctx: AppContextX; backLabel: string; onBack: () => void }) => preact.JSX.Element | null;

function PanelHost({ ctx }: { ctx: AppContextX }) {
  const id = ctx.panel.value;
  // 言葉でたのんだ案のボード（AI-FIRST 7 章）: 開いているあいだは、タブの中身（と、その下の決定ボタンなど）のかわりに出す。
  // S の AskBoard は名前を指さずに読む（まだ無ければ、タブの中身のまま）
  const Board = (askModule as unknown as { AskBoard?: BoardComponent }).AskBoard;
  if (ctx.board.value && Board) {
    const name = MISSIONS.find((m) => m.id === id)?.name ?? '';
    return (
      <ErrorBoundary where="board" key="board">
        <div class={s.panelSlot} data-panel="board" data-testid="panel-slot">
          <Board ctx={ctx} backLabel={`${name}にもどる`} onBack={() => (ctx.board.value = null)} />
        </div>
      </ErrorBoundary>
    );
  }
  const Panel = PANELS[id] ?? PANELS.lobby;
  return (
    <ErrorBoundary where={`panel:${id}`} key={id}>
      <div class={s.panelSlot} data-panel={id} data-testid="panel-slot">
        <Panel ctx={ctx} />
      </div>
    </ErrorBoundary>
  );
}

export function RoomPC({ ctx }: { ctx: AppContextX }) {
  return (
    <div class={s.fill} data-testid="room-pc">
      <RoomFrame
        bar={
          <ErrorBoundary where="bar" compact dark>
            <Bar ctx={ctx} />
          </ErrorBoundary>
        }
        stage={
          <ErrorBoundary where="stage">
            <StageArea ctx={ctx} />
          </ErrorBoundary>
        }
        panel={<PanelHost ctx={ctx} />}
      />
      <ErrorBoundary where="guide" renderError={() => null}>
        <GuideLayer ctx={ctx} />
      </ErrorBoundary>
      {ctx.store.isHost.value && (
        <ErrorBoundary where="drawer" compact>
          <HostDrawer ctx={ctx} />
        </ErrorBoundary>
      )}
    </div>
  );
}
