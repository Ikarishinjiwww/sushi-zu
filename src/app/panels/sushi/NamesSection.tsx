/**
 * 「協力者の呼び名」: ポスターで、協力者の 3 人を何のすしの名前で呼ぶか。たまに 1 回さわるだけの所なので、小さく静かに。
 * 3 人で同じものは選べない（ほかの協力者が使っているものは「使用中」）。
 */
import { useState } from 'preact/hooks';
import type { ParticipantKey } from '../../../contracts/content.ts';
import { SUSHI_AVATARS, SUSHI_LABEL } from '../../../contracts/room.ts';
import { Icon, Popover, Sushi, type Box } from '../../../ui/index.ts';
import type { AppContextX } from '../../context.ts';
import { participantNames } from '../../lane/index.ts';
import s from './sushi.module.css';

export function NamesSection({ ctx }: { ctx: AppContextX }) {
  const { store } = ctx;
  const names = participantNames(ctx.packs.pack.value, store.design.value);
  const canEdit = store.canEdit.value;
  const [open, setOpen] = useState<{ key: ParticipantKey; anchor: Box } | null>(null);
  const now = open ? names.find((n) => n.key === open.key) ?? null : null;
  return (
    <section class={s.names} data-guide="names" data-testid="participant-names">
      <h3 class={s.namesTitle}>協力者の呼び名</h3>
      <p class={s.namesLead}>ポスターでは、協力者の3人をすしの名前で表します</p>
      <div class={s.namesRow}>
        {names.map((n) => (
          <span class={s.nameCell} key={n.key}>
            <span class={s.nameWho}>{n.letter}さん</span>
            <button
              type="button"
              class={s.nameBtn}
              disabled={!canEdit}
              aria-haspopup="dialog"
              aria-expanded={open?.key === n.key ? 'true' : 'false'}
              aria-label={`${n.letter}さんの呼び名：${n.label}`}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setOpen(open?.key === n.key ? null : { key: n.key, anchor: { x: r.left, y: r.top, w: r.width, h: r.height } });
              }}
              data-testid={`name-${n.key}`}
            >
              <Sushi kind={n.kind} size={20} />
              <span>{n.label}</span>
              {canEdit && <Icon name="chevronDown" size={11} stroke={2.6} />}
            </button>
          </span>
        ))}
      </div>
      {open && now && (
        <Popover
          open
          anchor={open.anchor}
          onClose={() => setOpen(null)}
          label={`${now.letter}さんの呼び名を選ぶ`}
          prefer={['top', 'left', 'bottom']}
          width={300}
          autoFocus
          keepOpenOn={(t) => !!t.closest('[data-testid^="name-"]')}
          data-testid="name-picker"
        >
          <div class={s.popBox}>
            <p class={s.popTitle}>{now.letter}さんの呼び名</p>
            <div class={s.nameGrid} role="radiogroup" aria-label={`${now.letter}さんの呼び名`}>
              {SUSHI_AVATARS.map((k) => {
                const on = now.kind === k;
                const taken = !on && names.some((n) => n.key !== now.key && n.kind === k);
                return (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={on ? 'true' : 'false'}
                    class={s.nameItem}
                    disabled={taken || !canEdit}
                    data-autofocus={on ? '' : undefined}
                    data-testid={`name-kind-${k}`}
                    onClick={() => {
                      if (!on) store.setParticipantSushi(now.key, k, ctx.packs.pack.peek());
                      setOpen(null);
                    }}
                  >
                    <Sushi kind={k} size={40} />
                    <span>{SUSHI_LABEL[k]}</span>
                    {taken && <small>使用中</small>}
                  </button>
                );
              })}
            </div>
          </div>
        </Popover>
      )}
    </section>
  );
}
