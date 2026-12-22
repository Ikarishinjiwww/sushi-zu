/**
 * ステップ 1「集合」。
 *   見出し →「いまやること」（GuideCard）→ メンバー（来た人のすしだけ。人数は決めつけない）→ このあとの流れ（3 つの約束）
 * ホストには、招待（リンクをコピー・QRコード）・本番の文章・「始める」。
 * 「いまやること」の行のボタン（変更・QRコードを表示・コピー・リンクをコピー）の中身は、ここが持つ。
 */
import { useComputed } from '@preact/signals';
import { useState } from 'preact/hooks';
import type { PanelComponent } from '../../../contracts/app.ts';
import { SUSHI_AVATARS, SUSHI_LABEL, type SushiAvatar } from '../../../contracts/room.ts';
import { Button, copyText, Dialog, Icon, PanelSection, PanelShell, PROMISES, PromiseText, QRCard, Sushi, TextField, countChars } from '../../../ui/index.ts';
import type { MemberView } from '../../../ui/index.ts';
import { NAME_MAX, cleanName, rememberJoined } from '../../boot.ts';
import type { AppContextX } from '../../context.ts';
import { GuideCard } from '../../guide/GuideCard.tsx';
import { useMemberViews } from '../../room/hooks.ts';
import { HostBrowserNote } from '../../shared/HostBrowserNote.tsx';
import { PackControls } from '../../shared/PackControls.tsx';
import { hostLinkFor, markHostLinkCopied } from '../../shared/hostlink.ts';
import { camLinkFor } from '../../phone/camLink.ts';
import l from './lobby.module.css';

/** 招待リンクをコピーする（「いまやること」の行と、メンバーの欄の下の両方から） */
async function copyInvite(ctx: AppContextX): Promise<void> {
  if (await copyText(ctx.inviteUrl)) {
    // 練習用のルーム（つなぐ先の無いリンク）は、このブラウザの中だけ。メンバーに送っても入れない
    const practice = !ctx.link.firebase;
    ctx.toast({
      text: practice ? '練習用のリンクをコピーしました。このブラウザの別のタブで開けます' : '招待リンクをコピーしました。LINEなどでメンバーに送ってください',
      tone: 'good',
      ttl: 5000,
    });
  }
  else ctx.toast({ text: 'コピーできませんでした。「QRコードを表示」から参加してもらえます', tone: 'warn' });
}

/** ホスト用リンクをコピーする。コピーできたら、この端末に「保存した」と覚える（行に ✓ が付く） */
async function copyHostLink(ctx: AppContextX): Promise<void> {
  const url = hostLinkFor(ctx.link);
  if (!url) {
    ctx.toast({ text: 'このブラウザには、ホスト用リンクがありません', tone: 'warn' });
    return;
  }
  if (await copyText(url)) {
    markHostLinkCopied(ctx.store.roomId);
    ctx.toast({ text: 'ホスト用リンクをコピーしました。メモなどに貼り付けて保存してください', tone: 'good', ttl: 6000 });
  } else ctx.toast({ text: 'コピーできませんでした。ホストメニューからもコピーできます', tone: 'warn' });
}

const Lobby: PanelComponent = ({ ctx: c }) => {
  const ctx = c as AppContextX;
  const { store } = ctx;
  const isHost = store.isHost.value;
  const members = useMemberViews(store);
  const me = store.me.value;
  const [editing, setEditing] = useState(false);
  const [qr, setQr] = useState(false);
  const [starting, setStarting] = useState(false);

  const start = async () => {
    if (starting) return;
    setStarting(true);
    try {
      await store.setMission('daimoku');
    } finally {
      setStarting(false);
    }
  };

  return (
    <PanelShell
      mission="lobby"
      // バーの名前（集合）と見出しをつなげる（ほかのステップの「タイトル → タイトルを決める」と同じ）
      title={isHost ? 'メンバーを集める' : 'メンバーの集合を待つ'}
      guide={
        <GuideCard
          ctx={ctx}
          actions={{
            'edit-profile': () => setEditing(true),
            'show-qr': () => setQr(true),
            'copy-host-link': () => copyHostLink(ctx),
          }}
        />
      }
      primary={
        isHost ? (
          <Button variant="primary" size="lg" block iconEnd="chevronRight" busy={starting} onClick={start} data-testid="start" data-guide="start">
            始める
          </Button>
        ) : undefined
      }
      data-testid="panel-lobby"
    >
      {isHost && <HostBrowserNote ctx={ctx} />}
      <PanelSection title="メンバー" note={`${members.length}人`}>
        <MemberGrid members={members} onEditMe={me ? () => setEditing(true) : undefined} />
        {isHost && (
          // 「いまやること」の「招待リンクをメンバーに送る」は文だけ。ここ（data-guide="invite"）が光る
          <div class={l.invite} data-testid="lobby-invite" data-guide="invite">
            <Button size="sm" variant="plain" icon="link" onClick={() => copyInvite(ctx)} data-testid="lobby-copy-invite">
              招待リンクをコピー
            </Button>
            <Button size="sm" variant="plain" icon="phone" onClick={() => setQr(true)} data-testid="lobby-show-qr">
              QRコードを表示
            </Button>
          </div>
        )}
        {!ctx.link.firebase && (
          <p class={l.sampleNote} data-testid="lobby-practice-note">
            <Icon name="lock" size={15} />
            ひとりで試すモードです。ほかのパソコンからは入れません
          </p>
        )}
      </PanelSection>
      {isHost && (
        <PanelSection title="ポスターの文章">
          <PackControls ctx={ctx} compact />
        </PanelSection>
      )}
      {!isHost && ctx.packs.source.value === 'dummy' && (
        <p class={l.sampleNote} data-testid="lobby-sample-note">
          <Icon name="sheet" size={15} />
          ポスターの文字はサンプルです（デザインを決めるための仮の文字）
        </p>
      )}
      <PanelSection title="このあとの流れ">
        <ol class={l.promises} data-testid="lobby-promises">
          {PROMISES.map((p, i) => (
            <li key={p}>
              <span class={l.promiseNo} aria-hidden="true">
                {i + 1}
              </span>
              <PromiseText text={p} />
            </li>
          ))}
        </ol>
      </PanelSection>
      {editing && me && <EditMe ctx={ctx} onClose={() => setEditing(false)} />}
      <Dialog open={qr} onClose={() => setQr(false)} title={isHost ? '招待用のQRコード' : 'スマホをカメラとしてつなぐ'}>
        <div class={l.qr} data-testid="lobby-qr">
          {/* ホストの QR はふつうの招待。メンバーの QR は、読んだスマホがその人のカメラになるリンク（役 P2） */}
          <QRCard
            url={isHost ? ctx.inviteUrl : camLinkFor({ link: ctx.link, uid: store.uid, me: me ? { name: me.name, avatar: me.avatar } : null, fallback: ctx.inviteUrl })}
            size={180}
            caption={isHost ? 'スマホのカメラで読み取ると参加できます' : 'スマホのカメラで読み取ると、そのスマホで撮ったイラストが、あなたのイラストとして追加されます'}
          />
        </div>
      </Dialog>
    </PanelShell>
  );
};

/** 来た人のすしを並べる（まだ来ていない席は出さない）。自分にはミントの輪と「あなた」 */
function MemberGrid({ members, onEditMe }: { members: MemberView[]; onEditMe?: () => void }) {
  return (
    <ul class={l.grid} aria-label="ルームのメンバー" data-testid="lobby-members">
      {members.map((m) => (
        <li class={l.member} data-me={m.me ? 'true' : undefined} key={m.uid}>
          <span class={l.face} aria-hidden="true">
            <Sushi kind={m.avatar} size={38} />
            {m.device === 'phone' && <span class={l.device}>スマホ</span>}
            {m.camera && (
              <span class={l.camera} title="スマホとつながっています">
                <Icon name="phone" size={11} stroke={2.6} />
              </span>
            )}
          </span>
          <span class={l.name} title={m.name}>
            {m.name}
            {m.camera && <span class="ui-visually-hidden">（スマホとつながっています）</span>}
          </span>
          <span class={l.sub}>
            {m.me ? <b class={l.meTag}>あなた</b> : m.host ? 'ホスト' : SUSHI_LABEL[m.avatar]}
            {m.me && onEditMe && (
              <button type="button" class={l.edit} onClick={onEditMe} data-testid="edit-me" aria-label="名前とアイコンを変更">
                変更
              </button>
            )}
          </span>
        </li>
      ))}
    </ul>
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
      title="名前とアイコンを変更"
      actions={
        <>
          <Button variant="quiet" onClick={onClose}>
            キャンセル
          </Button>
          <Button variant="primary" onClick={save} disabled={!ok} data-testid="edit-me-save">
            変更する
          </Button>
        </>
      }
    >
      <TextField label="名前" value={name} onInput={setName} max={NAME_MAX} onEnter={save} hint="ニックネームでOK" />
      <div class={l.picks} role="radiogroup" aria-label="アイコン">
        {SUSHI_AVATARS.map((k) => {
          const who = taken[k];
          return (
            <button
              type="button"
              role="radio"
              aria-checked={avatar === k ? 'true' : 'false'}
              class={l.pick}
              disabled={!!who}
              // 入る画面と同じ言い方: 名前の欄は「使用中」。だれが使っているかは、読み上げと、マウスを乗せたときに
              aria-label={who ? `${SUSHI_LABEL[k]}（使用中：${who}さん）` : SUSHI_LABEL[k]}
              title={who ? `${who}さんが使用中` : undefined}
              onClick={() => setAvatar(k)}
              key={k}
            >
              <span class={l.pickArt}>
                <Sushi kind={k} size={40} />
              </span>
              <span class={l.pickName}>{who ? '使用中' : SUSHI_LABEL[k]}</span>
            </button>
          );
        })}
      </div>
    </Dialog>
  );
}

export default Lobby;
