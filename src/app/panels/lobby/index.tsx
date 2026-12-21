/**
 * ミッション 0「あつまる」。QR とリンク、入ってきた人、自分の呼び名とすし、いま見えている文字。
 * 進行役は「はじめる」で、みんなを題目へ進める。
 */
import { useComputed } from '@preact/signals';
import { useState } from 'preact/hooks';
import type { PanelComponent } from '../../../contracts/app.ts';
import { SUSHI_AVATARS, SUSHI_LABEL, type SushiAvatar } from '../../../contracts/room.ts';
import { Avatar, Button, copyText, Dialog, Icon, MemberList, PanelSection, PanelShell, QRCard, Sushi, TextField, countChars } from '../../../ui/index.ts';
import { NAME_MAX, cleanName, rememberJoined } from '../../boot.ts';
import type { AppContextX } from '../../context.ts';
import { useMemberViews } from '../../room/hooks.ts';
import { PackControls } from '../../shared/PackControls.tsx';
import { hostLinkCopied, hostLinkFor, markHostLinkCopied } from '../../shared/hostlink.ts';
import l from './lobby.module.css';
import { HostBrowserNote } from '../../shared/HostBrowserNote.tsx';
import s from '../../app.module.css';

const EXPECTED = 5;

const Lobby: PanelComponent = ({ ctx: c }) => {
  const ctx = c as AppContextX;
  const { store } = ctx;
  const isHost = store.isHost.value;
  const members = useMemberViews(store);
  const me = store.me.value;
  const [editing, setEditing] = useState(false);
  const [starting, setStarting] = useState(false);

  return (
    <PanelShell
      mission="lobby"
      title="みんなが入るのを待つ"
      goal="スマホのカメラで QR をうつすか、リンクを開くと入れる"
      peek={<PackControls ctx={ctx} compact />}
      primary={
        isHost ? (
          <Button
            variant="primary"
            size="lg"
            block
            iconEnd="chevronRight"
            busy={starting}
            onClick={async () => {
              if (starting) return;
              setStarting(true);
              try {
                await store.setMission('daimoku');
              } finally {
                setStarting(false);
              }
            }}
            data-testid="start"
          >
            そろった。はじめる
          </Button>
        ) : undefined
      }
      primaryNote={isHost ? `${members.length} 人が入っている` : undefined}
      data-testid="panel-lobby"
    >
      <PanelSection>
        <HostBrowserNote ctx={ctx} />
        <QRCard url={ctx.inviteUrl} size={116} />
        {isHost && <HostLinkNudge ctx={ctx} />}
      </PanelSection>
      <PanelSection title="部屋にいる人" note={`${members.length} 人`}>
        <MemberList members={members} waitingSlots={Math.max(0, EXPECTED - members.length)} />
        {me && (
          <div class={s.meRow}>
            <Avatar kind={me.avatar} name={me.name} size={32} />
            <span class={s.meText}>
              <b>{me.name}</b>
              <span class={s.meSub}>あなた・{SUSHI_LABEL[me.avatar]}</span>
            </span>
            <Button size="sm" variant="quiet" onClick={() => setEditing(true)} data-testid="edit-me">
              変える
            </Button>
          </div>
        )}
      </PanelSection>
      <PanelSection title="ポスターの文字" note="このパソコンの中だけ">
        <PackControls ctx={ctx} hideLine />
      </PanelSection>
      {!isHost && store.meta.value?.mission === 'lobby' && (
        <PanelSection>
          <p class={s.hint}>進行役が「はじめる」を押すと、最初のミッションになる</p>
        </PanelSection>
      )}
      {editing && me && <EditMe ctx={ctx} onClose={() => setEditing(false)} />}
    </PanelShell>
  );
};

/** 進行役だけ: まだ 1 回もコピーしていなければ「進行役のリンクを控える 〔コピー〕」（目立たせない。主役は QR） */
function HostLinkNudge({ ctx }: { ctx: AppContextX }) {
  const url = hostLinkFor(ctx.link);
  if (!url || hostLinkCopied(ctx.store.roomId)) return null;
  return (
    <div class={l.nudge} data-testid="host-link-nudge">
      <Icon name="flag" size={16} />
      <span class={l.nudgeText}>進行役のリンクを控える</span>
      <Button
        size="sm"
        variant="quiet"
        onClick={async () => {
          if (await copyText(url)) {
            markHostLinkCopied(ctx.store.roomId);
            ctx.toast({ text: '進行役のリンクをコピーした。自分のメモに貼っておく', tone: 'good', ttl: 5000 });
          } else ctx.toast({ text: 'コピーできなかった。進行役の道具からもコピーできる', tone: 'warn' });
        }}
        data-testid="host-link-nudge-copy"
      >
        コピー
      </Button>
    </div>
  );
}

function EditMe({ ctx, onClose }: { ctx: AppContextX; onClose: () => void }) {
  const { store } = ctx;
  const me = store.me.peek()!;
  const [name, setName] = useState(me.name);
  const [avatar, setAvatar] = useState<SushiAvatar>(me.avatar);
  const taken = useComputed(() => {
    const out: Partial<Record<SushiAvatar, string>> = {};
    for (const m of store.members.value) if (m.uid !== store.uid) out[m.avatar] = m.name;
    return out;
  }).value;
  const n = countChars(name.trim());
  const ok = n > 0 && n <= NAME_MAX && !taken[avatar];
  const save = () => {
    if (!ok) return;
    const p = { name: cleanName(name), avatar, device: me.device };
    store.updateProfile(p);
    rememberJoined(store.roomId, store.uid, p);
    onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title="呼び名と、すしを変える"
      actions={
        <>
          <Button variant="quiet" onClick={onClose}>
            やめる
          </Button>
          <Button variant="primary" onClick={save} disabled={!ok} data-testid="edit-me-save">
            これにする
          </Button>
        </>
      }
    >
      <TextField label="呼び名" value={name} onInput={setName} max={NAME_MAX} onEnter={save} />
      <div class={s.sushiGrid} role="radiogroup" aria-label="すし">
        {SUSHI_AVATARS.map((k) => {
          const who = taken[k];
          return (
            <button
              type="button"
              role="radio"
              aria-checked={avatar === k ? 'true' : 'false'}
              class={s.sushiPick}
              disabled={!!who}
              aria-label={who ? `${SUSHI_LABEL[k]}（${who} が選んだ）` : SUSHI_LABEL[k]}
              onClick={() => setAvatar(k)}
            >
              <Sushi kind={k} size={34} />
              <span class={s.sushiPickName}>{who ?? SUSHI_LABEL[k]}</span>
            </button>
          );
        })}
      </div>
    </Dialog>
  );
}

export default Lobby;
