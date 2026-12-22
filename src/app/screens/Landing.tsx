/**
 * 入口。「ルームを作成」で、つなぐ先（データベースの設定）がわかっていれば、すぐルームを作る。
 * わからなければ、設定を 1 回だけ貼り付けてもらう（このパソコンに覚える）。
 * 「ひとりで試す」は、このブラウザの中だけのルーム（ボタンは入口の画面の 1 か所だけ）。
 */
import { useState } from 'preact/hooks';
import type { FirebaseConfig } from '../../contracts/sync.ts';
import { Button, Dialog, IconButton, LandingScreen, TextArea } from '../../ui/index.ts';
import { firebaseFromHash, parseFirebaseSnippet, storeFirebase, storedFirebase } from '../boot.ts';
import s from '../app.module.css';
import ls from './screens.module.css';

export interface LandingProps {
  /** ルームを作る（firebase = null なら、このブラウザの中だけ） */
  onCreate: (firebase: FirebaseConfig | null) => void;
  busy?: boolean;
}

/** 空のまま押したとき: 何が起きたか + どうすればよいか */
export const EMPTY_REASON = '設定がまだ貼り付けられていません。firebaseConfig の { } の中をすべてコピーして、ここに貼り付けてください';

export function Landing({ onCreate, busy }: LandingProps) {
  const fromLink = firebaseFromHash(typeof location !== 'undefined' ? location.hash : '');
  const [known, setKnown] = useState<FirebaseConfig | null>(() => fromLink ?? storedFirebase());
  const [askOpen, setAskOpen] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState('');

  const create = () => {
    if (busy) return;
    if (known) onCreate(known);
    else {
      setError('');
      setAskOpen(true);
    }
  };

  const submit = () => {
    const r = parseFirebaseSnippet(text);
    if (!r.ok) {
      setError(text.trim() ? r.reason : EMPTY_REASON);
      return;
    }
    storeFirebase(r.config);
    setKnown(r.config);
    setAskOpen(false);
    onCreate(r.config);
  };

  return (
    <div class={s.fill}>
      <LandingScreen onCreate={create} onSolo={() => !busy && onCreate(null)} busy={busy} />
      {known && !fromLink && (
        <div class={s.landingCorner}>
          <Button
            variant="onDark"
            size="sm"
            onClick={() => {
              setText('');
              setError('');
              setAskOpen(true);
            }}
            data-testid="change-connection"
          >
            接続先を変更
          </Button>
        </div>
      )}
      <Dialog
        open={askOpen}
        onClose={() => setAskOpen(false)}
        title="接続の設定"
        text="最初に1回だけ、ホストが設定します。データベースの設定（firebaseConfig = { … }）を、そのまま貼り付けてください。このパソコンに保存されます"
        class={ls.connectDialog}
        actions={
          <>
            <Button variant="quiet" onClick={() => setAskOpen(false)}>
              キャンセル
            </Button>
            <Button variant="primary" icon="plus" onClick={submit} busy={busy} data-testid="firebase-submit">
              接続して作成
            </Button>
          </>
        }
      >
        <span class={ls.dialogClose}>
          <IconButton icon="close" label="閉じる" onClick={() => setAskOpen(false)} data-testid="firebase-close" />
        </span>
        <TextArea
          label="設定"
          hideLabel
          rows={4}
          value={text}
          onInput={(v) => {
            setText(v);
            if (error) setError('');
          }}
          placeholder="apiKey: … databaseURL: … projectId: …"
          error={error || undefined}
          onEnter={submit}
          data-testid="firebase-paste"
        />
        <p class={ls.dialogNote}>ホスト用リンクから開いた場合、この画面は表示されません</p>
        {known && (
          <div class={s.dialogLine}>
            <Button
              variant="quiet"
              size="sm"
              onClick={() => {
                storeFirebase(null);
                setKnown(null);
              }}
            >
              保存した設定を削除
            </Button>
          </div>
        )}
      </Dialog>
    </div>
  );
}
