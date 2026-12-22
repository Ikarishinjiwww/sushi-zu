/**
 * ホストが Chromium でないブラウザ（Safari・Firefox など）のときだけ出す、しずかな札（止めない）。
 * 「ホストは Chrome か Edge で…」〔このリンクをコピー〕（ホストのリンク。Chrome で開き直すため）。メンバーには出さない。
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
        <p class={p.browserText}>ホストはChromeかEdgeを使ってください。このブラウザでは、PDFの用紙サイズや「言葉でリクエスト」が正しく動かないことがあります</p>
        {url && (
          <Button
            size="sm"
            variant="plain"
            icon={copied ? 'check' : 'copy'}
            onClick={async () => {
              if (await copyText(url)) {
                markHostLinkCopied(ctx.store.roomId);
                setCopied(true);
              } else ctx.toast({ text: 'コピーできませんでした。もう一度お試しください', tone: 'warn' });
            }}
            data-testid="host-browser-copy"
          >
            {copied ? 'コピーしました' : 'このリンクをコピー'}
          </Button>
        )}
      </div>
    </div>
  );
}
