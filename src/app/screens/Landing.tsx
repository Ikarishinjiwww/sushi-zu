/**
 * 入口。「部屋をつくる」で、つなぐ先（Firebase）がわかっていれば、すぐ部屋を作る。
 * わからなければ、設定を 1 回だけ貼りつけてもらう（この端末に覚える）。
 * 「ひとりで ためす」は、このブラウザの中だけの部屋。
 */
import { useState } from 'preact/hooks';
import type { FirebaseConfig } from '../../contracts/sync.ts';
import { Button, Dialog, LandingScreen, TextArea } from '../../ui/index.ts';
import { firebaseFromHash, parseFirebaseSnippet, storeFirebase, storedFirebase } from '../boot.ts';
import s from '../app.module.css';

export interface LandingProps {
  /** 部屋を作る（firebase = null なら、このブラウザの中だけ） */
  onCreate: (firebase: FirebaseConfig | null) => void;
  busy?: boolean;
}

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
      setError(r.reason);
      return;
    }
    storeFirebase(r.config);
    setKnown(r.config);
    setAskOpen(false);
    onCreate(r.config);
  };

  return (
    <div class={s.fill}>
      <LandingScreen onCreate={create} busy={busy} />
      <div class={s.landingCorner}>
        <Button variant="onDark" size="sm" onClick={() => !busy && onCreate(null)} data-testid="create-solo">
          ひとりで ためす
        </Button>
        {known && !fromLink && (
          <Button
            variant="onDark"
            size="sm"
            onClick={() => {
              setText('');
              setError('');
              setAskOpen(true);
            }}
          >
            つなぐ先を変える
          </Button>
        )}
      </div>
      <Dialog
        open={askOpen}
        onClose={() => setAskOpen(false)}
        title="みんなをつなぐ設定"
        text="進行役がはじめに 1 回だけ。Firebase の画面の「firebaseConfig = { … }」を、そのまま貼りつける。このパソコンが覚えておく"
        actions={
          <>
            <Button
              variant="quiet"
              onClick={() => {
                setAskOpen(false);
                onCreate(null);
              }}
            >
              ひとりで ためす
            </Button>
            <Button variant="primary" icon="plus" onClick={submit} busy={busy} data-testid="firebase-submit">
              つないで つくる
            </Button>
          </>
        }
      >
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
              覚えている設定を消す
            </Button>
          </div>
        )}
      </Dialog>
    </div>
  );
}
