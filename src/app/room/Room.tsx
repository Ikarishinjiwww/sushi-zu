/**
 * パソコンの部屋: 上のバー / まんなかの台 / 右のパネル。進行役には引き出し。
 * それぞれが自分の境界（ErrorBoundary）を持つ。1 か所がこけても、ほかは動く。
 */
import { RoomFrame } from '../../ui/index.ts';
import type { AppContextX } from '../context.ts';
import { ErrorBoundary } from '../ErrorBoundary.tsx';
import { HostDrawer } from '../host/HostDrawer.tsx';
import { PANELS } from '../panels/registry.ts';
import { StageArea } from '../stage/StageArea.tsx';
import { Bar } from './Bar.tsx';
import s from '../app.module.css';

function PanelHost({ ctx }: { ctx: AppContextX }) {
  const id = ctx.panel.value;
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
      {ctx.store.isHost.value && (
        <ErrorBoundary where="drawer" compact>
          <HostDrawer ctx={ctx} />
        </ErrorBoundary>
      )}
    </div>
  );
}
