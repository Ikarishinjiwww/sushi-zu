/**
 * 進行役が Chromium でないブラウザ（Safari・Firefox など）のときだけ出す、しずかな札（止めない）。
 * 「進行役は Chrome か Edge で…」〔このリンクをコピー〕（進行役のリンク。Chrome で開き直すため）。組員には出さない。
 */
import { useState } from 'preact/hooks';
import { Button, copyText, Icon } from '../../ui/index.ts';
import type { AppContextX } from '../context.ts';
import { isChromium } from './browser.ts';
import { hostLinkFor, markHostLinkCopied } from './hostlink.ts';
import p from './project.module.css';

const CHROMIUM = isChromium();

export function HostBrowserNote({ ctx, force }: { ctx: AppContextX; /** テスト・見本用 */ force?: boolean }) {
  const [copied, setCopied] = useState(false);
  if (!ctx.store.isHost.value || (CHROMIUM && !force)) return null;
  const url = hostLinkFor(ctx.link);
  return (
    <div class={p.browserNote} role="note" data-testid="host-browser-note">
      <Icon name="alert" size={18} />
      <div class={p.browserBody}>
        <p class={p.browserText}>進行役は Chrome か Edge で。このブラウザでは、PDF の紙の大きさや ことばのたのみが正しく動かないことがある</p>
        {url && (
          <Button
            size="sm"
            variant="plain"
            icon={copied ? 'check' : 'copy'}
            onClick={async () => {
              if (await copyText(url)) {
                markHostLinkCopied(ctx.store.roomId);
                setCopied(true);
              } else ctx.toast({ text: 'コピーできなかった。もう一度ためして', tone: 'warn' });
            }}
            data-testid="host-browser-copy"
          >
            {copied ? 'コピーした' : 'このリンクをコピー'}
          </Button>
        )}
      </div>
    </div>
  );
}
