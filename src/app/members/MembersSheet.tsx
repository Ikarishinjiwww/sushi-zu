/**
 * メンバー一覧（右の引き出し）。上から:
 *   （ホストがルームを作った直後の 1 回だけ）「招待リンクをメンバーに送ってください」
 *   メンバー … 来た人のすし。自分には「あなた」と〔変更〕（名前とアイコン）。スマホがつながっている人には小さいスマホの印
 *   メンバーを招待 … 〔招待リンクをコピー〕〔招待用のQRコードを表示〕。練習用のルームなら、その 1 行
 *   自分のスマホをカメラとして接続 … QR（読んだスマホは、別のメンバーにならず、自分のカメラになる）
 */
import { useComputed } from '@preact/signals';
import { useState } from 'preact/hooks';
import { HOST_AVATAR, SUSHI_AVATARS, SUSHI_LABEL, type SushiAvatar } from '../../contracts/room.ts';
import { Button, copyText, Dialog, Icon, QRCard, Sheet, Sushi, TextField, countChars } from '../../ui/index.ts';
import type { MemberView } from '../../ui/index.ts';
import { NAME_MAX, cleanName, rememberJoined } from '../boot.ts';
import type { AppContextX } from '../context.ts';
import { camLinkFor } from '../phone/camLink.ts';
import { useMemberViews } from '../room/hooks.ts';
import m from './members.module.css';

export interface MembersSheetProps {
  ctx: AppContextX;
  open: boolean;
  onClose: () => void;
  /** ホストがルームを作った直後の 1 回（招待の 1 行を、いちばん上に出す） */
  firstRun?: boolean;
}

/** 練習用のルーム（つなぐ先の入っていないリンク）。作ったブラウザの中にしか無い */
const PRACTICE_LINE = 'ひとりで試すモードです。ほかのパソコンからは参加できません（このブラウザの別のタブでは開けます）';

async function copyInvite(ctx: AppContextX): Promise<void> {
  if (await copyText(ctx.inviteUrl)) {
    const practice = !ctx.link.firebase;
    ctx.toast({
      text: practice ? '練習用のリンクをコピーしました。このブラウザの別のタブで開けます' : '招待リンクをコピーしました。LINEなどでメンバーに送ってください',
      tone: 'good',
      ttl: 5000,
    });
  } else ctx.toast({ text: 'コピーできませんでした。「招待用のQRコードを表示」から参加してもらえます', tone: 'warn' });
}

export function MembersSheet({ ctx, open, onClose, firstRun = false }: MembersSheetProps) {
  const { store } = ctx;
  const members = useMemberViews(store);
  const me = store.me.value;
  const practice = !ctx.link.firebase;
  const [editing, setEditing] = useState(false);
  const [qr, setQr] = useState(false);
  const [cam, setCam] = useState(false);
  const camUrl = camLinkFor({ link: ctx.link, uid: store.uid, me: me ? { name: me.name, avatar: me.avatar } : null, fallback: ctx.inviteUrl });
  const myCamera = members.some((x) => x.me && x.camera);

  return (
    <>
      <Sheet open={open} onClose={onClose} title="メンバー一覧" lead={<Icon name="people" size={22} />} width={400} data-testid="members-sheet">
        {firstRun && !practice && (
          <p class={m.first} data-testid="members-first">
            <Icon name="link" size={18} />
            招待リンクをメンバーに送ってください
          </p>
        )}

        <section class={m.sec}>
          <div class={m.secHead}>
            <h3 class={m.secTitle}>参加中のメンバー</h3>
            <span class={m.secNote}>{members.length}人</span>
          </div>
          <MemberGrid members={members} onEditMe={me ? () => setEditing(true) : undefined} />
        </section>

        <section class={m.sec}>
          <div class={m.secHead}>
            <h3 class={m.secTitle}>メンバーを招待</h3>
          </div>
          <div class={m.invite} data-testid="members-invite">
            <Button size="sm" variant={firstRun && !practice ? 'primary' : 'plain'} icon="link" onClick={() => void copyInvite(ctx)} data-testid="members-copy-invite">
              招待リンクをコピー
            </Button>
            <Button size="sm" variant="plain" icon="phone" onClick={() => setQr(true)} data-testid="members-show-qr">
              招待用のQRコードを表示
            </Button>
          </div>
          {practice && (
            <p class={m.sampleNote} data-testid="members-practice-note">
              <Icon name="lock" size={15} />
              {PRACTICE_LINE}
            </p>
          )}
        </section>

        {me && (
          <section class={m.sec}>
            <div class={m.secHead}>
              <h3 class={m.secTitle}>自分のスマホをカメラとして接続</h3>
              {myCamera && <span class={m.secNote}>接続中</span>}
            </div>
            <p class={m.lead}>紙に描いた絵をスマホで撮影すると、あなたのイラストとして追加されます。スマホはメンバーの人数に含まれません</p>
            {cam ? (
              <div class={m.camBox} data-testid="members-cam-qr">
                <h4 class={m.camTitle}>カメラ用のQRコード</h4>
                <QRCard url={camUrl} size={168} caption="スマホのカメラで読み取ってください" />
                <Button size="sm" variant="quiet" onClick={() => setCam(false)}>
                  閉じる
                </Button>
              </div>
            ) : (
              <Button size="sm" variant="plain" icon="camera" onClick={() => setCam(true)} data-testid="members-show-cam">
                カメラ用のQRコードを表示
              </Button>
            )}
          </section>
        )}
      </Sheet>
      {editing && me && <EditMe ctx={ctx} onClose={() => setEditing(false)} />}
      <Dialog open={qr} onClose={() => setQr(false)} title="招待用のQRコード">
        <div class={m.qr} data-testid="members-qr">
          <QRCard url={ctx.inviteUrl} size={180} caption={practice ? PRACTICE_LINE : 'スマホのカメラで読み取ると参加できます'} />
        </div>
      </Dialog>
    </>
  );
}

/** 来た人のすしを並べる（まだ来ていない席は出さない）。自分にはミントの輪と「あなた」 */
function MemberGrid({ members, onEditMe }: { members: MemberView[]; onEditMe?: () => void }) {
  return (
    <ul class={m.grid} aria-label="ルームのメンバー" data-testid="members-list">
      {members.map((x) => (
        <li class={m.member} data-me={x.me ? 'true' : undefined} key={x.uid}>
          <span class={m.face} aria-hidden="true">
            <Sushi kind={x.avatar} size={38} />
            {x.device === 'phone' && !x.camera && <span class={m.device}>スマホ</span>}
            {x.camera && (
              <span class={m.camera} title="スマホと接続中">
                <Icon name="phone" size={11} stroke={2.6} />
              </span>
            )}
          </span>
          <span class={m.name} title={x.name}>
            {x.name}
            {x.camera && <span class="ui-visually-hidden">（スマホと接続中）</span>}
          </span>
          <span class={m.sub}>
            {x.me ? <b class={m.meTag}>あなた</b> : x.host ? 'ホスト' : SUSHI_LABEL[x.avatar]}
            {x.me && onEditMe && (
              <button type="button" class={m.edit} onClick={onEditMe} data-testid="members-edit-me" aria-label="名前とアイコンを変更">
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
    for (const x of store.members.value) if (x.uid !== store.uid) out[x.avatar] = x.name;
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
          <Button variant="primary" onClick={save} disabled={!ok} data-testid="members-edit-save">
            変更する
          </Button>
        </>
      }
    >
      <TextField label="名前" value={name} onInput={setName} max={NAME_MAX} onEnter={save} hint="ニックネームでOK" />
      <div class={m.picks} data-host={store.isHost.value ? 'true' : undefined} role="radiogroup" aria-label="アイコン">
        {/* シャリは、ホストにだけ */}
        {(store.isHost.value ? [HOST_AVATAR, ...SUSHI_AVATARS] : SUSHI_AVATARS).map((k) => {
          const who = taken[k];
          return (
            <button
              type="button"
              role="radio"
              aria-checked={avatar === k ? 'true' : 'false'}
              class={m.pick}
              disabled={!!who}
              aria-label={who ? `${SUSHI_LABEL[k]}（${who}さんが使用中）` : SUSHI_LABEL[k]}
              title={who ? `${who}さんが使用中です` : undefined}
              onClick={() => setAvatar(k)}
              key={k}
            >
              <span class={m.pickArt}>
                <Sushi kind={k} size={40} />
              </span>
              <span class={m.pickName}>{who ? '使用中' : SUSHI_LABEL[k]}</span>
            </button>
          );
        })}
      </div>
    </Dialog>
  );
}
