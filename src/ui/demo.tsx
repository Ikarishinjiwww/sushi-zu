/**
 * 部品の見本帳（公開しない）。 demo/ui.html
 *   #                … すべての部品と状態
 *   #room            … ルームの画面（画面いっぱい・ホスト）。#room/member でメンバーとして
 *   #room/<step>     … そのステップで開く（lobby daimoku narabe funiki sushi shiage）。/try を足すとプレビュー中から
 *   #landing #join #join/picked #phone-home #phone-adjust #phone-sent … 画面いっぱい
 */
import { render, type ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { MISSIONS, SUSHI_AVATARS, SUSHI_LABEL, type MissionId, type SushiAvatar } from '../contracts/room.ts';
import { THEMES } from '../presets/themes.ts';
import {
  AskBox,
  Avatar,
  AvatarStack,
  Badge,
  Button,
  Card,
  Celebration,
  Chip,
  ChoiceTile,
  CoachTip,
  ConnectionDot,
  Dialog,
  EmptyState,
  FitMeter,
  FontSampleCard,
  HelpSheet,
  HostChecklist,
  Icon,
  IconButton,
  JoinScreen,
  LandingScreen,
  Lane,
  LayoutSketch,
  LikeButton,
  LikesRow,
  MemberList,
  MissionBar,
  OptionCards,
  OutlookBadge,
  PartChoices,
  PhoneAdjust,
  PhoneHome,
  PhoneSent,
  PhoneSection,
  Popover,
  PresetCard,
  ProgressDots,
  QRCard,
  Segmented,
  Slider,
  Spinner,
  Stage,
  StageControls,
  StepCard,
  Stepper,
  StyleShelf,
  Sushi,
  SushiCursor,
  SushiSvg,
  Swatch,
  SwatchRow,
  Switch,
  TaskCard,
  TextArea,
  TextField,
  ThemeCard,
  Timer,
  ToastStack,
  Tooltip,
  TryBar,
  UiRoot,
  VoteCard,
  type AskStatus,
  type Box,
  type CutMode,
  type Distance,
  type IconName,
  type ToastItem,
} from './index.ts';
import { RoomMock } from './screens/room.tsx';
import { MOCK_ART_STYLES, MOCK_DRAWINGS, MOCK_HOST_CHECKS, MOCK_LANE, MOCK_MEMBERS, MOCK_TASKS, MOCK_TITLES, ThumbPoster } from './screens/mock.tsx';
import { HostDrawer } from './screens/panels.tsx';
import d from './demo.module.css';

const NOW = Date.UTC(2026, 11, 22, 4, 0, 0);

// ───────── 見本帳の小さな道具 ─────────

function Section({ id, title, lead, children }: { id: string; title: string; lead?: string; children: ComponentChildren }) {
  return (
    <section class={d.section} id={id}>
      <h2 class={d.h2}>{title}</h2>
      {lead && <p class={d.lead}>{lead}</p>}
      {children}
    </section>
  );
}

function Board({ children, tone, label, id }: { children: ComponentChildren; tone?: 'white' | 'stage'; label?: string; id?: string }) {
  return (
    <div class={`${d.board} ${tone === 'white' ? d.white : tone === 'stage' ? d.stageBoard : ''}`} id={id}>
      {label && <span class={d.label}>{label}</span>}
      {children}
    </div>
  );
}

/** 決まった大きさの画面を、見本帳の幅に縮めて見せる */
function ScaledFrame({ w, h, label, children }: { w: number; h: number; label: string; children: ComponentChildren }) {
  const outer = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(0.5);
  useLayoutEffect(() => {
    const el = outer.current;
    if (!el) return;
    const fit = () => setK(Math.min(1, el.clientWidth / w));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [w]);
  return (
    <div>
      <div class={d.frameLabel}>
        <span>{label}</span>
        <span>
          {w}×{h}
          {k < 1 ? `（${Math.round(k * 100)}%で表示）` : ''}
        </span>
      </div>
      <div ref={outer} class={d.frameOuter} style={{ height: `${h * k}px`, maxWidth: `${w}px` }} data-frame={label}>
        <div class={d.frameInner} style={{ width: `${w}px`, height: `${h}px`, transform: `scale(${k})` }}>
          {children}
        </div>
      </div>
    </div>
  );
}

// ───────── 見本帳 ─────────

const COLORS: [string, string, string][] = [
  ['白', '#ffffff', '--ui-surface'],
  ['細い線', '#e6eaee', '--ui-hair'],
  ['うすい灰', '#f5f7f9', '--ui-mist'],
  ['舞台の灰', '#e6e7e9', '--ui-wall'],
  ['インク', '#2a2f45', '--ui-ink'],
  ['ミント', '#19b394', '--ui-mint'],
  ['主ボタン', 'var(--ui-primary)', '--ui-primary'],
  ['ミントの淡色', '#e8f7f2', '--ui-mint-pale'],
  ['いちご', '#ff6f91', '--ui-now'],
  ['いちごの淡色', '#fff2f5', '--ui-now-pale'],
  ['レモン', '#ffd95a', '--ui-tip'],
  ['そら', '#8ec9ff', '--ui-sky'],
];

const ICONS: IconName[] = ['undo', 'plus', 'minus', 'fit', 'eye', 'camera', 'heart', 'heartFill', 'close', 'check', 'help', 'flag', 'clock', 'grip', 'link', 'copy', 'download', 'sheet', 'lock', 'alert', 'ask', 'send', 'image', 'retry', 'phone', 'layout', 'save', 'people', 'rotate', 'vote', 'compare', 'sparkle', 'pencil', 'trash', 'upload', 'arrowDown'];

const LONG = 'とても長い名前のスタイル（クリームソーダとぶどうソーダのあいだ）';

function Gallery({ motion, setMotion }: { motion: 'reduce' | null; setMotion: (m: 'reduce' | null) => void }) {
  const [seg, setSeg] = useState<'landscape' | 'portrait'>('landscape');
  const [seg3, setSeg3] = useState<CutMode>('line');
  const [step, setStep] = useState(1);
  const [slider, setSlider] = useState(40);
  const [sw, setSw] = useState(true);
  const [text, setText] = useState('あお');
  const [area, setArea] = useState('');
  const [chip, setChip] = useState('ミント');
  const [color, setColor] = useState<string | null>('mint');
  const [font, setFont] = useState(0);
  const [like, setLike] = useState(false);
  const [sel, setSel] = useState(1);
  const [pop, setPop] = useState<Box | null>(null);
  const [dialog, setDialog] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [help, setHelp] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [dist, setDist] = useState<Distance | null>(null);
  const [zoom, setZoom] = useState(0.24);
  const [ask, setAsk] = useState('');
  const [attached, setAttached] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const [cele, setCele] = useState(0);
  const [joinName, setJoinName] = useState('こはる');
  const [joinAvatar, setJoinAvatar] = useState<SushiAvatar | null>('ikura');
  const [lane, setLane] = useState(MOCK_LANE.slice(0, 3));
  const [mission, setMission] = useState<MissionId>('funiki');
  const [tip, setTip] = useState(true);
  const [stepCard, setStepCard] = useState(false);
  const [touch, setTouch] = useState<string | null>('gloss3d');
  const [likeCounts, setLikeCounts] = useState<Record<string, number>>({ mint: 3, cobalt: 2, lemon: 1 });
  const [comparing, setComparing] = useState(false);
  // 舞台の下の列（dock）: プレビューの帯の前・次と、お知らせ（2 つの席）
  const DOCK_STEPS = ['プレーン', 'コバルト', 'レモンスカッシュ', 'ゆうやけ', 'ミント'];
  const [dockAt, setDockAt] = useState(1);
  const [dockTry, setDockTry] = useState(true);
  const [dockToasts, setDockToasts] = useState<ToastItem[]>([
    { id: 'w1', text: 'スタイルを変更したら、2.1cmはみ出しました', tone: 'warn', duration: 0, action: { label: 'はみ出しを自動調整', onClick: () => undefined } },
    { id: 'i1', text: 'きいさんがスタイルを変更しました', who: { kind: 'ebi', name: 'きい' }, duration: 0 },
  ]);

  // e2e から、はしにポップオーバーを出すための口
  useEffect(() => {
    (window as unknown as { __uiDemo: unknown }).__uiDemo = {
      openPopoverAt: (b: Box) => setPop(b),
      closePopover: () => setPop(null),
      /** お知らせを dock に足す（同じ席のものは入れかわる。部品は席ごとに 1 つだけ見せる） */
      dockToast: (t: ToastItem) => setDockToasts((l) => [...l.filter((x) => (x.tone === 'warn') !== (t.tone === 'warn')), t]),
      dockTry: (on: boolean) => setDockTry(on),
      stepCard: (on: boolean) => setStepCard(on),
      likes: (c: Record<string, number>) => setLikeCounts(c),
      help: (on: boolean) => setHelp(on),
    };
  }, []);

  const addToast = (t: Omit<ToastItem, 'id'>) => setToasts((l) => [...l, { ...t, id: String(Math.random()) }]);
  const statuses: { s: AskStatus; label: string }[] = [
    { s: { kind: 'waiting' }, label: '受け付けた' },
    { s: { kind: 'reading' }, label: '確認中' },
    { s: { kind: 'drawing', step: 2, total: 3 }, label: '描いている' },
    { s: { kind: 'done', count: 3 }, label: '表示した' },
    { s: { kind: 'error' }, label: 'うまくいかなかった' },
    { s: { kind: 'off' }, label: '受け付けていない' },
  ];
  const likeItems = Object.entries(likeCounts)
    .map(([id, count]) => {
      const th = THEMES.find((x) => x.id === id) ?? THEMES[0]!;
      return { id, label: th.name, count, thumb: <ThumbPoster theme={th} /> };
    })
    .filter((x) => x.count > 0)
    .sort((a, b) => b.count - a.count);
  const T = (id: string) => THEMES.find((x) => x.id === id) ?? THEMES[0]!;

  return (
    <div class={d.page}>
      <header class={d.top}>
        <Sushi kind="maguro" size={36} />
        <h1 class={d.topTitle}>部品の一覧</h1>
        <nav class={d.topLinks}>
          {[
            ['#room/member/funiki/try', 'ルーム'],
            ['#room', 'ルーム（ホスト）'],
            ['#landing', '最初の画面'],
            ['#join', '参加する画面'],
            ['#phone-home', 'スマホ'],
          ].map(([h, t]) => (
            <a class={d.topLink} href={h} key={h}>
              {t}
            </a>
          ))}
        </nav>
        <span class={d.motion}>
          <Switch label="動きを減らす" checked={motion === 'reduce'} onChange={(v) => setMotion(v ? 'reduce' : null)} data-testid="motion-toggle" />
        </span>
      </header>

      <div class={d.wrap}>
        <Section id="tokens" title="色と文字" lead="白い面を1pxの細い線で区切る。主ボタンはミント、いちごは「いまやること」と♡だけ、レモンは最初の1回のヒントだけ。舞台は色を持たない灰。">
          <div class={d.swatches}>
            {COLORS.map(([n, c, v]) => (
              <div class={d.colorChip} key={v}>
                <span class={d.colorDot} style={{ background: c }} />
                <span class={d.colorName}>{n}</span>
                <code class={d.colorCode}>{v}</code>
              </div>
            ))}
          </div>
          <Board label="文字（見出し Kiwi Maru・文字 Zen Maru Gothic・数字 LINE Seed JP）">
            <p class={d.typePop}>スタイルを決める</p>
            <p class={d.typeBody}>色やフォントなど、全体のスタイルを決めます。目安は約40分です。</p>
            <p class={d.typeNum}>
              残り<b>9:57</b>　<b>3/12</b>　<b>14%</b>　<b>4/6</b>
            </p>
          </Board>
          <Board label="記号（24×24、線2.2、まるい端）">
            <div class={d.icons}>
              {ICONS.map((n) => (
                <span class={d.iconCell} key={n} title={n}>
                  <Icon name={n} size={24} />
                </span>
              ))}
            </div>
          </Board>
        </Section>

        <Section id="sushi" title="すしのキャラクター" lead="一人ひとりが、すし。アイコンとカーソルになる。絵が読めないときは、描いた絵（SVG）に切りかわる。">
          <Board>
            <div class={d.sushiRow}>
              {SUSHI_AVATARS.map((k) => (
                <span class={d.sushiCell} key={k} data-kind={k}>
                  <Sushi kind={k} size={72} label={SUSHI_LABEL[k]} />
                  <span>{SUSHI_LABEL[k]}</span>
                </span>
              ))}
            </div>
          </Board>
          <div class={d.grid3}>
            <Board label="Avatar（48・40・32・24）とホストの印">
              <div class={d.row}>
                <Avatar kind="tamago" name="みつ" size={48} host />
                <Avatar kind="maguro" name="りく" size={40} />
                <Avatar kind="kappa" name="あお" size={32} />
                <Avatar kind="ebi" name="きい" size={24} />
                <Avatar kind="ikura" name="こはる" size={40} away />
              </div>
              <div class={d.row} style={{ marginTop: '12px' }}>
                <AvatarStack people={MOCK_MEMBERS.map((m) => ({ kind: m.avatar, name: m.name }))} size={32} max={4} />
              </div>
            </Board>
            <Board tone="stage" label="SushiCursor（ポスターの上）">
              <div style={{ position: 'relative', height: '110px', background: '#fff', borderRadius: '8px' }}>
                <span style={{ position: 'absolute', left: '20px', top: '14px' }}>
                  <SushiCursor kind="kappa" name="あお" />
                </span>
                <span style={{ position: 'absolute', left: '150px', top: '50px' }}>
                  <SushiCursor kind="ebi" name="きい" note="移動中" />
                </span>
              </div>
            </Board>
            <Board label="描いた絵（読めないときの代わり）">
              <div class={d.row}>
                {SUSHI_AVATARS.map((k) => (
                  <SushiSvg key={k} kind={k} size={36} />
                ))}
              </div>
            </Board>
          </div>
        </Section>

        <Section id="buttons" title="ボタンと入力" lead="押せるものだけが丸いカプセル。主ボタン＝ミントの面と下2pxの濃いふち、ふつう＝白と細い線。押すと1px沈む。">
          <div id="kit-1" class={d.kitBlock}>
            <Board label="Button（主・ふつう・文字だけ・削除）× 大きさ・状態">
              <div class={d.row}>
                <Button variant="primary" size="lg">
                  参加する
                </Button>
                <Button variant="primary">全員に反映</Button>
                <Button variant="primary" size="sm">
                  おまかせ
                </Button>
                <Button variant="primary" busy={busy} onClick={() => setBusy(true)}>
                  {busy ? '保存中' : '保存'}
                </Button>
                <Button variant="primary" disabled>
                  投票する
                </Button>
              </div>
              <div class={d.row}>
                <Button icon="undo">元に戻す</Button>
                <Button size="sm">やめる</Button>
                <Button disabled>使えない</Button>
                <Button variant="quiet" icon="retry" onClick={() => setBusy(false)}>
                  ほかの案
                </Button>
                <Button variant="danger" icon="trash">
                  削除
                </Button>
              </div>
              <div class={d.row}>
                <IconButton icon="help" label="使い方" tone="solid" />
                <IconButton icon="close" label="閉じる" />
                <IconButton icon="rotate" label="向きを回転" tone="solid" />
                <IconButton icon="eye" label="表示" pressed />
                <IconButton icon="trash" label="削除" disabled />
                <LikeButton liked={like} count={like ? 3 : 2} onToggle={() => setLike(!like)} of="ミント" />
                <LikeButton liked={false} count={0} onToggle={() => undefined} of="コバルト" />
              </div>
            </Board>

            <div class={d.grid}>
              <Board label="Segmented / Stepper">
                <Segmented
                  label="用紙の向き"
                  value={seg}
                  onChange={setSeg}
                  options={[
                    { value: 'landscape', label: '横向き' },
                    { value: 'portrait', label: '縦向き' },
                  ]}
                />
                <div style={{ height: '12px' }} />
                <Segmented
                  block
                  label="切り抜き方"
                  value={seg3}
                  onChange={setSeg3}
                  options={[
                    { value: 'line', label: '線の絵' },
                    { value: 'color', label: '色つき' },
                    { value: 'none', label: 'そのまま' },
                  ]}
                />
                <div style={{ height: '8px' }} />
                <Stepper label="文字の大きさ" value={step} min={0.85} max={1.15} step={0.05} onChange={setStep} format={(v) => (Math.abs(v - 1) < 0.01 ? '標準' : `${Math.round(v * 100)}%`)} />
                <Stepper label="すき間" value={1.1} min={0.9} max={1.1} step={0.05} onChange={() => undefined} format={() => '広め'} disabled />
              </Board>
              <Board label="Slider / Switch">
                <Slider label="イラストの大きさ" value={slider} min={0} max={100} onChange={setSlider} format={(v) => `${v}%`} ends={['小さく', '大きく']} />
                <Switch label="リクエストを受け付ける" hint="このパソコンのブラウザを閉じると止まります" checked={sw} onChange={setSw} />
                <Switch label="ロックする" checked={false} onChange={() => undefined} disabled />
              </Board>
              <Board label="TextField / TextArea（ふつう・エラー・隠す・長い文）">
                <TextField label="名前" value={text} onInput={setText} max={8} placeholder="例：あお" hint="ニックネームでOK" />
                <TextField label="名前（長すぎ）" value="すしのことばがとても長い" onInput={() => undefined} max={8} error="名前は8文字までです" />
                <TextField label="APIキー" type="password" reveal value="sk-xxxxxxxxxxxx" onInput={() => undefined} />
                <TextArea label="メモ" value={area} onInput={setArea} placeholder="例：見出しを目立たせたい" max={80} rows={2} />
              </Board>
            </div>
          </div>
        </Section>

        <Section id="choices" title="チップ・札・色・フォント">
          <div id="kit-2" class={d.kitBlock}>
            <div class={d.grid}>
              <Board label="Chip / Badge">
                <div class={d.row}>
                  {['ミント', 'コバルト', 'よる'].map((c) => (
                    <Chip key={c} label={c} selected={chip === c} onClick={() => setChip(c)} />
                  ))}
                  <Chip label="使えない" disabled />
                </div>
                <div class={d.row}>
                  <Chip size="sm" label="まぐろ" lead={<Sushi kind="maguro" size={24} />} />
                  <Chip size="sm" label="落ち着いた感じ" />
                </div>
                <div class={d.row}>
                  <Badge>ホスト</Badge>
                  <Badge tone="info">あなた</Badge>
                  <Badge tone="ok">決定</Badge>
                  <Badge tone="warn">あと2件</Badge>
                </div>
              </Board>
              <Board label="Swatch / SwatchRow">
                <SwatchRow
                  label="アクセントの色"
                  value={color}
                  onChange={setColor}
                  options={[
                    { id: 'mint', color: '#19b394', name: 'ミント' },
                    { id: 'cobalt', color: '#2f5fd0', name: 'コバルト' },
                    { id: 'ichigo', color: '#ff6f91', name: 'いちご' },
                    { id: 'lemon', color: '#ffd95a', name: 'レモン' },
                    { id: 'ink', color: '#2a2f45', name: 'インク' },
                    { id: 'mix', color: ['#19b394', '#ffd95a', '#ff6f91'], name: '3色' },
                  ]}
                />
                <div class={d.row}>
                  <Swatch color="#ffffff" name="白" />
                  <Swatch color="#2a2f45" name="インク" selected />
                  <Swatch color="#e6e7e9" name="灰" disabled />
                </div>
              </Board>
              <Board label="FontSampleCard / ChoiceTile">
                <div class={d.grid2}>
                  {[
                    ['Zen Maru Gothic', "'Zen Maru Gothic', sans-serif"],
                    ['Kiwi Maru', "'Kiwi Maru', serif"],
                  ].map(([n, f], i) => (
                    <FontSampleCard key={n} family={f!} name={n!} weight={500} selected={font === i} onClick={() => setFont(i)} />
                  ))}
                </div>
                <div class={d.row}>
                  {['なし', '下線', '帯', 'つまみ'].map((c, i) => (
                    <ChoiceTile key={c} caption={c} selected={i === sel} onClick={() => setSel(i)} art={<span style={{ width: '34px', height: '8px', borderRadius: '4px', background: i === 2 ? '#19b394' : '#2a2f45' }} />} />
                  ))}
                  <ChoiceTile caption="使えない" disabled art={<span style={{ width: '34px', height: '8px', borderRadius: '4px', background: '#9aa0b2' }} />} />
                </div>
              </Board>
            </div>
          </div>
        </Section>

        <Section id="cards" title="カード" lead="スタイルは、小さな絵の下に名前と♡を1行で。プレビュー中はミントの輪・ミントの名前・絵の下の端に札。">
          <div id="kit-3" class={d.kitBlock}>
            <div class={d.grid}>
              <Board tone="white" label="ThemeCard（プレビュー中・適用中・合わせ中・暗い絵・長い名前）">
                <div class={d.grid2} style={{ gap: '16px 14px' }}>
                  <ThemeCard name="ミント" preview={<ThumbPoster theme={T('mint')} />} trying likedBy={[{ kind: 'ebi' }, { kind: 'kappa' }, { kind: 'ikura' }]} liked onLike={() => undefined} onTry={() => undefined} />
                  <ThemeCard name="活字" preview={<ThumbPoster theme={T('katsuji')} />} applied likedBy={[{ kind: 'maguro' }]} onLike={() => undefined} onTry={() => undefined} />
                  <ThemeCard name="レモンスカッシュ" preview={<ThumbPoster theme={T('lemon')} />} busy onLike={() => undefined} onTry={() => undefined} />
                  <ThemeCard name="よる" preview={<ThumbPoster theme={T('yoru')} />} onLike={() => undefined} onTry={() => undefined} />
                  <ThemeCard name={LONG} preview={<ThumbPoster theme={T('soda')} />} fromAsk hint="色数をしぼって、静かな印象に" onLike={() => undefined} onTry={() => undefined} />
                  <ThemeCard name="深夜営業" preview={<ThumbPoster theme={T('shinya')} />} likedBy={[{ kind: 'tamago' }]} onLike={() => undefined} onTry={() => undefined} />
                </div>
              </Board>
              <Board tone="white" label="VoteCard（プレビュー中・投票済み・決定）">
                <div class={d.col}>
                  {MOCK_TITLES.map((x, i) => (
                    <VoteCard
                      key={x.kind}
                      kind={x.kind}
                      preview={<span style={{ fontFamily: 'var(--ui-font-pop)', fontSize: '15px', lineHeight: 1.45 }}>{x.text}</span>}
                      voters={i === 1 ? [{ kind: 'maguro' }, { kind: 'ebi' }, { kind: 'tamago' }] : i === 0 ? [{ kind: 'kappa' }] : []}
                      total={5}
                      voted={i === 1}
                      decided={i === 2}
                      onVote={() => undefined}
                      onTry={() => undefined}
                      trying={i === 0}
                      onDecide={i === 0 ? () => undefined : undefined}
                    />
                  ))}
                </div>
              </Board>
              <Board label="Card / PresetCard">
                <div class={d.grid2}>
                  <PresetCard name="3列" hint="左から右へ読む" selected preview={<LayoutSketch boxes={[{ x: 0, y: 0, w: 1, h: 0.18, strong: true }, { x: 0, y: 0.18, w: 0.33, h: 0.82 }, { x: 0.33, y: 0.18, w: 0.34, h: 0.82 }, { x: 0.67, y: 0.18, w: 0.33, h: 0.82, figure: true }]} />} onSelect={() => undefined} />
                  <PresetCard name="図を大きく" hint="図を中心に" preview={<LayoutSketch boxes={[{ x: 0, y: 0, w: 1, h: 0.18, strong: true }, { x: 0, y: 0.18, w: 0.3, h: 0.82 }, { x: 0.3, y: 0.18, w: 0.7, h: 0.82, figure: true }]} />} onSelect={() => undefined} />
                </div>
                <Card title="押せないカード" sub="説明の文が入ります" media={<div style={{ height: '60px' }} />} />
              </Board>
            </div>
          </div>
        </Section>

        <Section id="overlays" title="浮かぶもの" lead="本当に浮いているもの（吹き出し・対話の窓・引き出し・プレビューの帯・ヒント）だけに影。ポップオーバーは画面のはしで反対へ回る。">
          <div id="kit-4" class={d.kitBlock}>
            <div class={d.grid}>
              <Board label="Popover / Tooltip / Dialog / Sheet">
                <div class={d.row}>
                  <Button
                    onClick={(e) => {
                      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                      setPop({ x: r.left, y: r.top, w: r.width, h: r.height });
                    }}
                    data-testid="open-popover"
                  >
                    ポップオーバー
                  </Button>
                  <Tooltip text="押しているあいだ、反映前のポスターを表示します">
                    <Button variant="quiet">ヒント（ポインターを置く）</Button>
                  </Tooltip>
                </div>
                <div class={d.row}>
                  <Button onClick={() => setDialog(true)}>対話の窓</Button>
                  <Button onClick={() => setSheet(true)}>ホストメニュー</Button>
                  <Button onClick={() => setHelp(true)} icon="help">
                    使い方
                  </Button>
                </div>
              </Board>
              <Board tone="stage" label="ToastStack（お知らせ）">
                <div class={d.row}>
                  <Button size="sm" onClick={() => addToast({ text: 'きいさんがスタイルを変更しました', who: { kind: 'ebi', name: 'きい' } })}>
                    お知らせ
                  </Button>
                  <Button size="sm" onClick={() => addToast({ text: '全員に反映しました', who: { kind: 'tamago', name: 'みつ' }, action: { label: '元に戻す', icon: 'undo', onClick: () => undefined } })}>
                    元に戻すつき
                  </Button>
                  <Button size="sm" onClick={() => addToast({ text: '接続が切れています。再接続すると、自動で続きから再開します', tone: 'warn' })}>
                    気をつける
                  </Button>
                </div>
                <div class={d.toastStatic}>
                  <ToastStack
                    placement="top"
                    max={2}
                    onDismiss={() => undefined}
                    toasts={[
                      { id: 's1', text: '全員に反映しました', who: { kind: 'tamago', name: 'みつ' }, action: { label: '元に戻す', icon: 'undo', onClick: () => undefined }, duration: 0 },
                      { id: 's2', text: '1つ前の状態に戻しました', tone: 'ok', duration: 0 },
                    ]}
                  />
                  <ToastStack placement="top" max={1} onDismiss={() => undefined} toasts={[{ id: 's3', text: 'ホストが一時的に離れています。作業は続けられます', tone: 'warn', duration: 0 }]} />
                </div>
                <div style={{ position: 'relative', height: '120px' }}>
                  <ToastStack toasts={toasts} onDismiss={(id) => setToasts((l) => l.filter((x) => x.id !== id))} placement="stage" />
                </div>
              </Board>
              <Board label="QRCard">
                <QRCard url="https://example.github.io/sushi/#r=demo0room0for0sushi&k=dummy" size={132} />
              </Board>
            </div>
          </div>
        </Section>

        <Section id="wait" title="待つ・空のとき">
          <div id="kit-5" class={d.kitBlock}>
            <div class={d.grid}>
              <Board label="Spinner / ProgressDots / ConnectionDot / Timer">
                <div class={d.row}>
                  <Spinner size={22} label="読み込み中" />
                  <ProgressDots total={3} done={1} label="描いています" />
                  <ConnectionDot state="online" showText />
                  <ConnectionDot state="syncing" showText />
                  <ConnectionDot state="offline" showText />
                </div>
                <div class={d.row}>
                  <Timer endsAt={NOW + 9 * 60_000 + 57_000} minutes={10} now={NOW} />
                  <Timer endsAt={NOW + 40_000} minutes={10} now={NOW} />
                  <Timer endsAt={NOW - 95_000} minutes={10} now={NOW} />
                </div>
              </Board>
              <Board label="EmptyState">
                <EmptyState title="まだイラストがありません" text="スマホで撮るか、言葉でリクエストしてみましょう" action={<Button size="sm" icon="phone">スマホで撮る</Button>} />
              </Board>
              <Board label="Lane（イラスト一覧・空）/ MemberList">
                <Lane items={[]} onAdd={() => undefined} />
                <div style={{ height: '12px' }} />
                <MemberList members={MOCK_MEMBERS.slice(0, 2)} waitingSlots={1} />
              </Board>
            </div>
          </div>
        </Section>

        <Section id="parts" title="この道具の組み合わせ">
          <Board label="MissionBar（ステップの並び。押すと、そのステップを開く）">
            <MissionBar current={mission} onStep={setMission} sushi="tamago" />
          </Board>
          <Board tone="stage" label="TryBar（プレビューの帯）/ FitMeter">
            <div style={{ position: 'relative', height: '70px' }}>
              <TryBar what="スタイル『ミント』" onApply={() => undefined} onCancel={() => undefined} step={{ prev: () => undefined, next: () => undefined, at: '3/12' }} onCompare={setComparing} comparing={comparing} />
            </div>
            <div style={{ position: 'relative', height: '70px' }}>
              <TryBar what="タイトル『問いの形』" onApply={() => undefined} onCancel={() => undefined} busy />
            </div>
            <div class={d.grid}>
              <FitMeter overflowCm={3.2} fix={{ label: 'はみ出しを自動調整', onClick: () => undefined }} />
              <FitMeter overflowCm={0.2} />
              <FitMeter overflowCm={-4} />
            </div>
          </Board>
          <Board tone="stage" label="Stage（右のふちの縦の帯・左下のプレビューの帯・お知らせ）">
            <div style={{ position: 'relative', height: '340px', borderRadius: '8px', overflow: 'hidden' }} data-testid="dock-lab">
              <Stage
                dock={[
                  <StageControls key="c" zoom={zoom} onZoomIn={() => setZoom(zoom * 1.25)} onZoomOut={() => setZoom(zoom / 1.25)} onFit={() => setZoom(0.24)} distance={dist} onDistance={setDist} />,
                  dockTry ? (
                    <TryBar
                      key="t"
                      what={`スタイル『${DOCK_STEPS[dockAt]}』`}
                      onApply={() => setDockTry(false)}
                      onCancel={() => setDockTry(false)}
                      step={{
                        prev: dockAt > 0 ? () => setDockAt(dockAt - 1) : undefined,
                        next: dockAt < DOCK_STEPS.length - 1 ? () => setDockAt(dockAt + 1) : undefined,
                        at: `${dockAt + 1}/${DOCK_STEPS.length}`,
                      }}
                    />
                  ) : null,
                ]}
                notices={<ToastStack toasts={dockToasts} onDismiss={(id) => setDockToasts((l) => l.filter((x) => x.id !== id))} placement="dock" max={dockTry ? 1 : 2} />}
              />
            </div>
          </Board>
          <div class={d.grid3} style={{ marginTop: '14px' }}>
            <Board label="Lane（イラスト一覧）">
              <Lane
                items={lane}
                freshIds={lane.length > 3 ? [lane[lane.length - 1]!.id] : []}
                onAdd={() => setLane((l) => [...l, { ...MOCK_LANE[l.length % 5]!, id: `n${l.length}`, placed: false, lockedBy: undefined }])}
              />
            </Board>
            <Board label="AskBox（ドラッグでイラストを戻せる）">
              <AskBox
                value={ask}
                onInput={setAsk}
                onSubmit={() => setAsk('')}
                examples={['もっと落ち着いた感じに', '見出しを目立たせたい']}
                attached={attached ? { label: 'ちょうちん', thumb: MOCK_DRAWINGS.lantern, onClear: () => setAttached(false) } : null}
                onDropItem={() => setAttached(true)}
              />
              <div style={{ height: '14px' }} />
              <AskBox value="" onInput={() => undefined} onSubmit={() => undefined} dropActive />
            </Board>
            <Board label="AskBox の状態">
              <div class={d.col}>
                {statuses.map((x) => (
                  <AskBox key={x.label} value={x.s.kind === 'error' ? '夏祭りっぽく' : ''} onInput={() => undefined} onSubmit={() => undefined} status={x.s} onRetry={() => undefined} compact />
                ))}
              </div>
            </Board>
          </div>
          <div class={d.grid3} style={{ marginTop: '14px' }}>
            <Board label="OptionCards（イラスト）">
              <OptionCards
                say="3つ描きました"
                reqId="r1"
                picked={picked}
                onPick={setPicked}
                onAgain={() => undefined}
                options={[
                  { kind: 'image', label: 'ちょうちん', thumb: MOCK_DRAWINGS.lantern },
                  { kind: 'image', label: 'なみ', thumb: MOCK_DRAWINGS.wave },
                  { kind: 'image', label: 'はな', thumb: MOCK_DRAWINGS.flower },
                ]}
              />
            </Board>
            <Board label="OptionCards（スタイル）">
              <OptionCards
                say="3つの案を考えました"
                reqId="r2"
                onPick={() => undefined}
                options={['ai', 'yuuyake', 'note'].map((id, i) => ({ kind: 'theme' as const, label: T(id).name, reason: ['色数をしぼって、静かな印象に', '見出しの帯を太く、元気に', '方眼の背景で、ノートのように'][i], preview: <ThumbPoster theme={T(id)} /> }))}
              />
            </Board>
            <Board label="PartChoices（部分ごとに調整）">
              <div style={{ background: 'var(--ui-surface)', borderRadius: '18px', boxShadow: 'var(--ui-lift-3)', width: 'max-content', maxWidth: '100%' }}>
                <PartChoices
                  title="見出し"
                  groups={[
                    {
                      label: '飾り',
                      children: ['なし', '下線', '帯', 'つまみ'].map((c, i) => <ChoiceTile key={c} caption={c} selected={i === 2} art={<span style={{ width: '36px', height: '8px', borderRadius: '4px', background: i === 2 ? '#19b394' : '#2a2f45' }} />} />),
                    },
                    { label: '色', swatches: true, children: ['#19b394', '#2f5fd0', '#ff6f91', '#2a2f45'].map((c, i) => <Swatch key={c} color={c} name={c} selected={i === 0} />) },
                  ]}
                  ask={<AskBox compact value="" onInput={() => undefined} onSubmit={() => undefined} />}
                />
              </div>
            </Board>
          </div>
        </Section>

        <Section id="guide" title="案内" lead="はじめて来た人が、画面の案内だけで動けるように。色がつくのは「いま」の行だけ。押す場所も同じいちご色で光る。">
          <div id="guide-1" class={d.kitBlock}>
            <div class={d.grid3}>
              {(['lobby', 'daimoku', 'narabe'] as const).map((id) => (
                <Board tone="white" key={id} label={`TaskCard: ${MISSIONS.find((m) => m.id === id)!.name}（メンバー）`}>
                  <div class={d.panelish}>
                    <TaskCard tasks={MOCK_TASKS.member[id]!} peek="tamago" onAction={() => undefined} />
                  </div>
                </Board>
              ))}
            </div>
          </div>
          <div id="guide-2" class={d.kitBlock}>
            <div class={d.grid3}>
              {(['funiki', 'sushi', 'shiage'] as const).map((id) => (
                <Board tone="white" key={id} label={`TaskCard: ${MISSIONS.find((m) => m.id === id)!.name}（${id === 'shiage' ? 'ホスト' : 'メンバー'}）`}>
                  <div class={d.panelish}>
                    <TaskCard tasks={(id === 'shiage' ? MOCK_TASKS.host : MOCK_TASKS.member)[id]!} peek={id === 'funiki' ? 'tamago' : 'maguro'} onAction={() => undefined} />
                  </div>
                </Board>
              ))}
            </div>
          </div>
          <div id="guide-wait" class={d.kitBlock}>
            <div class={d.grid3}>
              <Board tone="white" label="TaskCard: 待つ行（押す場所が無い。3 つの点）">
                <div class={d.panelish} data-testid="demo-wait">
                  <TaskCard tasks={MOCK_TASKS.member.daimoku!.map((x) => ({ ...x, state: x.id === 'decide' ? ('now' as const) : ('done' as const) }))} peek="tamago" />
                </div>
              </Board>
              <Board tone="white" label="TaskCard: 待つ行（集合）">
                <div class={d.panelish}>
                  <TaskCard tasks={MOCK_TASKS.member.lobby!} peek="ebi" />
                </div>
              </Board>
              <Board tone="white" label="TaskCard: やる行（くらべる用）">
                <div class={d.panelish}>
                  <TaskCard tasks={MOCK_TASKS.member.shiage!} peek="maguro" />
                </div>
              </Board>
            </div>
          </div>
          <div id="guide-3" class={d.kitBlock}>
            <div class={d.grid3}>
              <Board tone="white" label="TaskCard: 全部できた（メンバー）">
                <div class={d.panelish}>
                  <TaskCard tasks={MOCK_TASKS.member.daimoku!.map((x) => ({ ...x, state: 'done' as const }))} doneLine={{ text: 'このステップは完了です。ホストが次のステップへ進めます' }} />
                </div>
              </Board>
              <Board tone="white" label="TaskCard: 全部できた（ホスト）">
                <div class={d.panelish}>
                  <TaskCard tasks={MOCK_TASKS.host.daimoku!.map((x) => ({ ...x, state: 'done' as const }))} doneLine={{ text: '準備ができました', action: { id: 'next-step', label: '次のステップへ' }, guide: 'next-step' }} onAction={() => undefined} />
                </div>
              </Board>
              <Board tone="white" label="TaskCard: 低い画面（いまの1行だけ）">
                <div class={d.panelish}>
                  <TaskCard tasks={MOCK_TASKS.member.funiki!} compact />
                </div>
                <div style={{ height: '12px' }} />
                <div class={d.panelish}>
                  <TaskCard tasks={MOCK_TASKS.host.lobby!} compact />
                </div>
              </Board>
            </div>
          </div>
          <div id="guide-7" class={d.kitBlock} data-testid="task-states">
            <div class={d.grid3}>
              <Board tone="white" label="動き: できた行は ✓ を 1.2 秒見せてから、たたむ">
                <TaskStepper />
              </Board>
              {(['lobby', 'daimoku', 'narabe', 'funiki', 'sushi', 'shiage'] as const).flatMap((id) => {
                const rows = MOCK_TASKS.member[id]!;
                const firstReq = rows.findIndex((x) => !x.optional);
                const start = rows.map((x, i) => ({ ...x, state: i === firstReq ? ('now' as const) : ('todo' as const) }));
                const all = rows.map((x) => ({ ...x, state: 'done' as const }));
                const name = MISSIONS.find((m) => m.id === id)!.name;
                return [
                  <Board tone="white" key={`${id}-s`} label={`${name}: はじめ`}>
                    <div class={d.panelish} data-task-demo={`${id}-start`}>
                      <TaskCard tasks={start} onAction={() => undefined} />
                    </div>
                  </Board>,
                  <Board tone="white" key={`${id}-m`} label={`${name}: 途中`}>
                    <div class={d.panelish} data-task-demo={`${id}-mid`}>
                      <TaskCard tasks={rows} onAction={() => undefined} />
                    </div>
                  </Board>,
                  <Board tone="white" key={`${id}-d`} label={`${name}: 全部できた`}>
                    <div class={d.panelish} data-task-demo={`${id}-done`}>
                      <TaskCard tasks={all} doneLine={{ text: 'このステップは完了です。ホストが次のステップへ進めます' }} />
                    </div>
                  </Board>,
                ];
              })}
            </div>
          </div>
          <div id="guide-4" class={d.kitBlock}>
            <div class={d.grid3}>
              <Board tone="stage" label="CoachTip（最初の1回だけのヒント）">
                <div class={d.tipLab}>
                  <Button variant="primary" data-guide="demo-apply">
                    全員に反映
                  </Button>
                  <span class={d.tipLabHeart} data-guide="demo-like">
                    <LikeButton liked={false} count={2} onToggle={() => undefined} of="コバルト" />
                  </span>
                </div>
                <CoachTip open={tip} target="demo-apply" text="いまは自分の画面だけのプレビューです。「全員に反映」で、みんなのポスターが変わります" onClose={() => setTip(false)} />
                <CoachTip open={tip} target="demo-like" prefer={['bottom']} text="♡は何個つけてもOK。♡が多いスタイルは上に表示されます" onClose={() => setTip(false)} />
                <Button size="sm" variant="quiet" onClick={() => setTip(!tip)}>
                  {tip ? 'ヒントを閉じる' : 'ヒントをもう一度'}
                </Button>
              </Board>
              <Board tone="stage" label="StepCard（ステップが変わった瞬間）">
                <Button onClick={() => setStepCard(true)} icon="sparkle">
                  ステップを変える
                </Button>
                <StepCard card={stepCard ? { kicker: 'ステップ4', name: 'スタイル', line: '色やフォントなど、全体のスタイルを決めます', minutes: '目安10分' } : null} onClose={() => setStepCard(false)} sushi="tamago" />
              </Board>
              <Board label="OutlookBadge（向きの見こみ）">
                <div class={d.col}>
                  <OutlookBadge outlook={{ text: '文字サイズ：標準', ok: true, steps: 0 }} />
                  <OutlookBadge outlook={{ text: '文字が1段階小さくなります', ok: true, steps: 1 }} />
                  <OutlookBadge outlook={{ text: '文字がかなり小さくなります（読みにくくなります）', ok: true, steps: 3 }} />
                  <OutlookBadge outlook={{ text: '文章が入りきりません', ok: false, steps: null }} />
                </div>
              </Board>
            </div>
          </div>
          <div id="guide-5" class={d.kitBlock}>
            <div class={d.grid3}>
              <Board tone="white" label="LikesRow（みんなの♡。並びが変わると、すべる）">
                <div class={d.panelish}>
                  <LikesRow items={likeItems} previewing="mint" applied="cobalt" onPick={() => undefined} />
                </div>
                <div class={d.row}>
                  <Button size="sm" onClick={() => setLikeCounts({ mint: 3, cobalt: 4, lemon: 1 })}>
                    コバルトに♡が2つ
                  </Button>
                  <Button size="sm" variant="quiet" onClick={() => setLikeCounts({ mint: 3, cobalt: 2, lemon: 1 })}>
                    戻す
                  </Button>
                </div>
                <span class={d.note}>♡が0のときは何も描かない:</span>
                <LikesRow items={[]} />
              </Board>
              <Board tone="white" label="HostChecklist（授業前の準備）">
                <div class={d.panelish}>
                  <HostChecklist items={MOCK_HOST_CHECKS} onAction={() => undefined} />
                </div>
                <div style={{ height: '10px' }} />
                <div class={d.panelish}>
                  <HostChecklist items={MOCK_HOST_CHECKS.map((x) => ({ ...x, done: true, action: undefined }))} />
                </div>
              </Board>
              <Board label="HelpSheet（使い方）">
                <Button icon="help" onClick={() => setHelp(true)}>
                  使い方を開く
                </Button>
              </Board>
            </div>
          </div>
          <div id="guide-6" class={d.kitBlock}>
            <Board tone="white" label="StyleShelf（タッチを選ぶ）">
              <div class={d.panelish} style={{ maxWidth: '340px' }}>
                <StyleShelf items={MOCK_ART_STYLES} value={touch} onPick={setTouch} recommended={['sticker', 'clay']} />
              </div>
            </Board>
          </div>
        </Section>

        <Section id="moments" title="うれしい瞬間" lead="決まったとき、保存したとき。押したものは下へ通り、じゃまをしない。">
          <div class={d.grid}>
            <div class={d.celebrateBox} key={`a${cele}`}>
              <Celebration kind="decided" text={MOCK_TITLES[1]!.text} note="ポスターのタイトルになりました" hold />
            </div>
            <div class={d.celebrateBox} key={`b${cele}`}>
              <Celebration kind="saved" note="いつでも、この状態に戻せます" hold />
            </div>
          </div>
          <div class={d.row} style={{ marginTop: '10px' }}>
            <Button icon="retry" onClick={() => setCele(cele + 1)}>
              もう一度見る
            </Button>
          </div>
        </Section>

        <Section id="screens" title="画面" lead="目標の大きさで組んだ画面（縮めて表示）。それぞれ #room などで画面いっぱいにも開ける。">
          <ScaledFrame w={1280} h={600} label="最初の画面">
            <LandingScreen onCreate={() => undefined} />
          </ScaledFrame>
          <ScaledFrame w={1280} h={600} label="参加する画面">
            <JoinScreen name={joinName} onName={setJoinName} avatar={joinAvatar} onAvatar={setJoinAvatar} taken={{ maguro: 'りく', tamago: 'みつ' }} onJoin={() => undefined} />
          </ScaledFrame>
          <ScaledFrame w={1280} h={720} label="ルーム（スタイル・メンバー）">
            <RoomMock now={NOW} isHost={false} initialTrying="mint" />
          </ScaledFrame>
          <ScaledFrame w={1093} h={520} label="ルーム（いちばん小さい画面）">
            <RoomMock now={NOW} initialMission="narabe" />
          </ScaledFrame>
          <div class={d.grid3}>
            <ScaledFrame w={390} h={844} label="スマホ: ホーム">
              <PhoneHome me={{ kind: 'ikura', name: 'こはる' }} mission="sushi" onShoot={() => undefined} />
            </ScaledFrame>
            <ScaledFrame w={390} h={844} label="スマホ: 整える">
              <PhoneAdjust me={{ kind: 'ikura', name: 'こはる' }} mission="sushi" preview={MOCK_DRAWINGS.fish} mode="line" onMode={() => undefined} label="まぐろ" onLabel={() => undefined} onRotate={() => undefined} onRetake={() => undefined} onSend={() => undefined} />
            </ScaledFrame>
            <ScaledFrame w={390} h={844} label="スマホ: 送信済み">
              <PhoneSent me={{ kind: 'ikura', name: 'こはる' }} mission="sushi" preview={MOCK_DRAWINGS.fish} onMore={() => undefined} />
            </ScaledFrame>
          </div>
        </Section>
      </div>

      <Popover open={!!pop} anchor={pop} onClose={() => setPop(null)} label="見出しを調整" data-testid="lab-popover">
        <PartChoices
          title="見出し"
          onClose={() => setPop(null)}
          groups={[
            { label: '飾り', children: ['なし', '下線', '帯', 'つまみ', 'マーカー'].map((c, i) => <ChoiceTile key={c} caption={c} selected={i === 2} art={<span style={{ width: '36px', height: '8px', borderRadius: '4px', background: '#19b394' }} />} />) },
            { label: '色', swatches: true, children: ['#19b394', '#2f5fd0', '#ff6f91', '#2a2f45', '#e0a000'].map((c, i) => <Swatch key={c} color={c} name={c} selected={i === 0} />) },
          ]}
          ask={<AskBox compact value="" onInput={() => undefined} onSubmit={() => undefined} />}
        />
      </Popover>
      <Dialog
        open={dialog}
        onClose={() => setDialog(false)}
        title="このイラストを外しますか？"
        text="ポスターから外して、イラスト一覧に戻します。あとで、また置けます。"
        actions={
          <>
            <Button onClick={() => setDialog(false)}>やめる</Button>
            <Button variant="primary" onClick={() => setDialog(false)} data-autofocus>
              外す
            </Button>
          </>
        }
      />
      <HostDrawer open={sheet} onClose={() => setSheet(false)} mission="funiki" endsAt={NOW + 200_000} now={NOW} />
      <HelpSheet open={help} onClose={() => setHelp(false)} current={4} isHost />
    </div>
  );
}

// ───────── 画面いっぱいの見本 ─────────

/** 見本帳: 押すたびに「いま」の行が 1 つ進む（できた行がたたまれる動きを見る） */
function TaskStepper() {
  const rows = MOCK_TASKS.member.funiki!;
  const req = rows.filter((x) => !x.optional).map((x) => x.id);
  const [k, setK] = useState(0);
  const tasks = rows.map((x) => {
    const i = req.indexOf(x.id);
    if (i < 0) return { ...x, state: 'todo' as const };
    return { ...x, state: i < k ? ('done' as const) : i === k ? ('now' as const) : ('todo' as const) };
  });
  return (
    <div data-testid="task-stepper">
      <div class={d.panelish}>
        <TaskCard tasks={tasks} doneLine={{ text: 'このステップは完了です。ホストが次のステップへ進めます' }} />
      </div>
      <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
        <Button size="sm" variant="plain" onClick={() => setK((x) => Math.min(req.length, x + 1))} data-testid="task-step-next">
          いまの行を完了にする
        </Button>
        <Button size="sm" variant="plain" onClick={() => setK(0)}>
          はじめから
        </Button>
      </div>
    </div>
  );
}

function Full({ route }: { route: string }) {
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState<SushiAvatar | null>(null);
  const [mode, setMode] = useState<CutMode>('line');
  const [label, setLabel] = useState('まぐろ');
  const body = (() => {
    if (route.startsWith('room')) {
      const parts = route.split('/').slice(1);
      const member = parts.includes('member');
      const step = (parts.find((p) => MISSIONS.some((m) => m.id === p)) as MissionId | undefined) ?? 'funiki';
      const tryOn = parts.includes('try');
      return <RoomMock isHost={!member} initialMission={step} now={NOW} initialTrying={tryOn ? 'mint' : null} initialHint={tryOn} />;
    }
    if (route === 'landing') return <LandingScreen onCreate={() => undefined} />;
    if (route === 'join') return <JoinScreen name={name} onName={setName} avatar={avatar} onAvatar={setAvatar} taken={{ maguro: 'りく', tamago: 'みつ' }} onJoin={() => undefined} />;
    if (route === 'join/picked') return <JoinScreen name="こはる" onName={() => undefined} avatar="ikura" onAvatar={() => undefined} taken={{ maguro: 'りく', tamago: 'みつ' }} onJoin={() => undefined} />;
    if (route === 'phone-home')
      return (
        <PhoneHome me={{ kind: 'ikura', name: 'こはる' }} mission="daimoku" onShoot={() => (location.hash = 'phone-adjust')}>
          <PhoneSection title="タイトルに投票">
            {MOCK_TITLES.slice(0, 2).map((x, i) => (
              <VoteCard key={x.kind} kind={x.kind} preview={<span style={{ fontFamily: 'var(--ui-font-pop)', fontSize: '15px', lineHeight: 1.45 }}>{x.text}</span>} voters={i === 0 ? [{ kind: 'tamago' }] : []} total={5} voted={i === 0} onVote={() => undefined} />
            ))}
          </PhoneSection>
        </PhoneHome>
      );
    if (route === 'phone-adjust')
      return (
        <PhoneAdjust
          me={{ kind: 'ikura', name: 'こはる' }}
          mission="sushi"
          preview={MOCK_DRAWINGS.fish}
          mode={mode}
          onMode={setMode}
          label={label}
          onLabel={setLabel}
          onRotate={() => undefined}
          onRetake={() => (location.hash = 'phone-home')}
          onSend={() => (location.hash = 'phone-sent')}
        />
      );
    if (route === 'phone-sent') return <PhoneSent me={{ kind: 'ikura', name: 'こはる' }} mission="sushi" preview={MOCK_DRAWINGS.fish} onMore={() => (location.hash = 'phone-home')} />;
    return null;
  })();
  return <div class={d.full}>{body}</div>;
}

function App() {
  const [route, setRoute] = useState(() => location.hash.replace(/^#/, ''));
  const [motion, setMotion] = useState<'reduce' | null>(() => (new URLSearchParams(location.search).get('motion') === 'reduce' ? 'reduce' : null));
  useEffect(() => {
    const on = () => setRoute(location.hash.replace(/^#/, ''));
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  const isFull = /^(room|landing|join|phone-)/.test(route);
  return <UiRoot motion={motion}>{isFull ? <Full route={route} key={route} /> : <Gallery motion={motion} setMotion={setMotion} />}</UiRoot>;
}

render(<App />, document.getElementById('app')!);
