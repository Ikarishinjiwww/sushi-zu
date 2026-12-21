/**
 * 「作品をファイルにのこす」「ファイルからひらく」のボタン（進行役の道具と、しあげのパネルが使う）。
 * 進みぐあい（絵を集めている 7 / 12）と、結果の 1 行を出す。ひらく前に、いまの形がのこることを伝えて確かめる。
 */
import { useRef, useState } from 'preact/hooks';
import { Button, Dialog } from '../../ui/index.ts';
import type { AppContextX } from '../context.ts';
import { openedText, readProjectFile, saveProject } from './project.ts';
import { useFilePicker } from './PackControls.tsx';
import p from './project.module.css';

/** 生の DesignState だけのファイル（いちばん古い形）も、デザインだけのファイルとして渡す */
export function asImportable(data: unknown): unknown {
  if (data && typeof data === 'object' && !('app' in data) && !('design' in data) && 'theme' in data) {
    return { v: 1, app: 'sushi-studio', at: 0, design: data };
  }
  return data;
}

export function ProjectControls({
  ctx,
  size = 'sm',
  testid = 'project',
  linkClass,
}: {
  ctx: AppContextX;
  size?: 'sm' | 'md';
  testid?: string;
  /** しずかな文字のボタン（しあげのパネル）にするときの class。あれば、ふだんの説明の行も出さない */
  linkClass?: string;
}) {
  const { store } = ctx;
  const [phase, setPhase] = useState<'idle' | 'saving' | 'opening'>('idle');
  const [prog, setProg] = useState<{ done: number; total: number } | null>(null);
  const [line, setLine] = useState<{ text: string; ok: boolean } | null>(null);
  const [pending, setPending] = useState<unknown>(null);
  const busy = useRef(false);

  const onProgress = (done: number, total: number) => setProg({ done, total });

  const save = async () => {
    if (busy.current) return;
    busy.current = true;
    setPhase('saving');
    setProg(null);
    setLine(null);
    try {
      const r = await saveProject(store, onProgress);
      setLine(r.ok ? { text: r.assets > 0 ? `絵 ${r.assets} 枚といっしょに、ファイルにのこした` : 'ファイルにのこした', ok: true } : { text: r.reason, ok: false });
    } finally {
      busy.current = false;
      setPhase('idle');
      setProg(null);
    }
  };

  const picker = useFilePicker('.json,application/json', async (f) => {
    setLine(null);
    const r = await readProjectFile(f);
    if (!r.ok) {
      setLine({ text: r.reason, ok: false });
      return;
    }
    setPending(asImportable(r.data));
  });

  const open = async () => {
    const data = pending;
    setPending(null);
    if (busy.current || data === null) return;
    busy.current = true;
    setPhase('opening');
    setProg(null);
    try {
      const r = await store.importProject(data, onProgress);
      if (r.ok) {
        setLine({ text: openedText(r), ok: true });
        ctx.toast({ text: openedText(r), tone: 'good', ttl: 5000 });
      } else setLine({ text: r.reason, ok: false });
    } catch {
      setLine({ text: '開けなかった。もう一度ためして', ok: false });
    } finally {
      busy.current = false;
      setPhase('idle');
      setProg(null);
    }
  };

  const progText =
    phase === 'saving'
      ? prog && prog.total > 0
        ? `絵を集めている ${prog.done} / ${prog.total}`
        : '作品をまとめている'
      : phase === 'opening'
        ? prog && prog.total > 0
          ? `絵を入れている ${prog.done} / ${prog.total}`
          : '開いている'
        : null;

  return (
    <div class={p.box} data-testid={testid}>
      {linkClass ? (
        <div class={p.row}>
          <button type="button" class={linkClass} onClick={() => void save()} disabled={phase !== 'idle'} data-testid={`${testid}-save`}>
            作品をファイルにのこす
          </button>
          <span aria-hidden="true">・</span>
          <button type="button" class={linkClass} onClick={picker.open} disabled={phase !== 'idle' || !store.canEdit.value} data-testid={`${testid}-open`}>
            ファイルからひらく
          </button>
        </div>
      ) : (
      <div class={p.row}>
        <Button size={size} variant="plain" icon="download" busy={phase === 'saving'} disabled={phase !== 'idle'} onClick={() => void save()} data-testid={`${testid}-save`}>
          作品をファイルにのこす
        </Button>
        <Button size={size} variant="quiet" icon="sheet" busy={phase === 'opening'} disabled={phase !== 'idle' || !store.canEdit.value} onClick={picker.open} data-testid={`${testid}-open`}>
          ファイルからひらく
        </Button>
      </div>
      )}
      {progText ? (
        <p class={p.line} role="status" data-testid={`${testid}-progress`}>
          {progText}
        </p>
      ) : line ? (
        <p class={p.line} data-ok={line.ok ? 'true' : 'false'} role="status" data-testid={`${testid}-result`}>
          {line.text}
        </p>
      ) : linkClass ? null : (
        <p class={p.line}>絵もいっしょに 1 つのファイルになる。部屋が無くても、このファイルで開ける</p>
      )}
      {picker.el}
      <Dialog
        open={pending !== null}
        onClose={() => setPending(null)}
        title="ファイルからひらく？"
        text="ポスターが、ファイルの形になる。いまの形は「読みこむ前の形」としてのこるので、しあげの「のこした形」からもどせる"
        actions={
          <>
            <Button variant="quiet" onClick={() => setPending(null)}>
              やめる
            </Button>
            <Button variant="primary" icon="sheet" onClick={() => void open()} data-testid={`${testid}-confirm`}>
              ひらく
            </Button>
          </>
        }
      />
    </div>
  );
}
