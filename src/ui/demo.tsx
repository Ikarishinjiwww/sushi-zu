/**
 * 部品の見本帳（公開しない）。 demo/ui.html
 *   #            … すべての部品と状態
 *   #room        … 部屋の画面（画面いっぱい）。#room/member で組員として
 *   #landing #join #phone-home #phone-adjust #phone-sent … 画面いっぱい
 */
import { render, type ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { SUSHI_AVATARS, SUSHI_LABEL, type MissionId, type SushiAvatar } from '../contracts/room.ts';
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
  ConnectionDot,
  Dialog,
  EmptyState,
  FitMeter,
  FontSampleCard,
  Icon,
  IconButton,
  JoinScreen,
  LandingScreen,
  Lane,
  LayoutSketch,
  MemberList,
  MissionBar,
  OptionCards,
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
  StageSheet,
  Stepper,
  Sushi,
  SushiCursor,
  Swatch,
  SwatchRow,
  Switch,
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
import { MOCK_DRAWINGS, MOCK_LANE, MOCK_MEMBERS, MOCK_TITLES, MockPoster } from './screens/mock.tsx';
import { LobbyPanel, NarabePanel, ShiagePanel, SushiPanel, DaimokuPanel, FuniPanel, HostDrawer } from './screens/panels.tsx';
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

function Board({ children, tone, label }: { children: ComponentChildren; tone?: 'dark' | 'stage'; label?: string }) {
  return (
    <div class={`${d.board} ${tone === 'dark' ? d.dark : tone === 'stage' ? d.stageBoard : ''}`}>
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
          {k < 1 ? `（${Math.round(k * 100)}% で表示）` : ''}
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

const COLORS: [string, string][] = [
  ['のれん（藍）', '#1e2a44'],
  ['大事なボタン', '#2c3d63'],
  ['選んだ地', '#e7ebf4'],
  ['墨（文字）', '#2a2420'],
  ['説明の文字', '#5e554d'],
  ['しゃり（面）', '#fffdf9'],
  ['白木', '#ead9bc'],
  ['台（舞台）', '#e3e1dd'],
  ['まぐろ', '#b4303f'],
  ['たまご', '#f2c14e'],
  ['わさび', '#4a7a2a'],
  ['がり', '#f6d5cf'],
];

const ICONS: IconName[] = ['undo', 'plus', 'minus', 'fit', 'far', 'camera', 'heart', 'close', 'check', 'flag', 'clock', 'grip', 'link', 'copy', 'download', 'sheet', 'lock', 'alert', 'ask', 'send', 'image', 'retry', 'phone', 'layout', 'fan', 'eye', 'save', 'people', 'rotate', 'vote'];

function Gallery({ motion, setMotion }: { motion: 'reduce' | null; setMotion: (m: 'reduce' | null) => void }) {
  const [seg, setSeg] = useState<'landscape' | 'portrait'>('landscape');
  const [seg3, setSeg3] = useState<CutMode>('line');
  const [step, setStep] = useState(1);
  const [slider, setSlider] = useState(40);
  const [sw, setSw] = useState(true);
  const [text, setText] = useState('あお');
  const [chip, setChip] = useState('まるい');
  const [color, setColor] = useState<string | null>('ai');
  const [font, setFont] = useState(0);
  const [like, setLike] = useState(false);
  const [sel, setSel] = useState(1);
  const [pop, setPop] = useState<Box | null>(null);
  const [dialog, setDialog] = useState(false);
  const [sheet, setSheet] = useState(false);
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
  const [tryTheme, setTryTheme] = useState<string | null>('kaiten');
  // 舞台の下の列（dock）: ためしの帯の前・次と、左下のお知らせ（2 つの席）
  const DOCK_STEPS = ['しろくろ', 'のれん', 'かいてんずし', 'はんこ', 'きりえ'];
  const [dockAt, setDockAt] = useState(1);
  const [dockTry, setDockTry] = useState(true);
  const [dockToasts, setDockToasts] = useState<ToastItem[]>([
    { id: 'w1', text: 'ふんいきを変えたら 2.1cm はみ出した', tone: 'warn', duration: 0, action: { label: '文字を1段小さく', onClick: () => undefined } },
    { id: 'i1', text: 'きいが ふんいきを「のれん」に変えた', who: { kind: 'tamago', name: 'きい' }, duration: 0 },
  ]);

  // e2e から、はしにポップオーバーを出すための口
  useEffect(() => {
    (window as unknown as { __uiDemo: unknown }).__uiDemo = {
      openPopoverAt: (b: Box) => setPop(b),
      closePopover: () => setPop(null),
      /** お知らせを dock に足す（同じ席のものは入れかわる。部品は席ごとに 1 つだけ見せる） */
      dockToast: (t: ToastItem) => setDockToasts((l) => [...l.filter((x) => (x.tone === 'warn') !== (t.tone === 'warn')), t]),
      dockTry: (on: boolean) => setDockTry(on),
    };
  }, []);

  const addToast = (t: Omit<ToastItem, 'id'>) => setToasts((l) => [...l, { ...t, id: String(Math.random()) }]);
  const statuses: { s: AskStatus; label: string }[] = [
    { s: { kind: 'waiting' }, label: '受けつけた' },
    { s: { kind: 'reading' }, label: '読んでいる' },
    { s: { kind: 'drawing', step: 2, total: 3 }, label: 'かいている 2/3' },
    { s: { kind: 'done', count: 3 }, label: 'できた' },
    { s: { kind: 'error' }, label: 'うまくいかなかった' },
    { s: { kind: 'off' }, label: '受けつけていない' },
  ];

  return (
    <div class={d.page}>
      <header class={d.top}>
        <Sushi kind="maguro" size={30} />
        <h1 class={d.topTitle}>部品の一覧</h1>
        <nav class={d.topLinks}>
          {[
            ['#room', '部屋'],
            ['#room/member', '部屋（組員）'],
            ['#landing', '入口'],
            ['#join', '入る'],
            ['#phone-home', 'スマホ'],
          ].map(([h, t]) => (
            <a class={d.topLink} href={h}>
              {t}
            </a>
          ))}
        </nav>
        <span class={d.motion}>
          <Switch label="動きを減らす" checked={motion === 'reduce'} onChange={(v) => setMotion(v ? 'reduce' : null)} data-testid="motion-toggle" />
        </span>
      </header>

      <div class={d.wrap}>
        <Section id="tokens" title="色と文字" lead="夜のすし屋のカウンター。藍ののれん、白木、しゃりの白、しょうゆの墨。舞台はほぼ無彩色で、ポスターの色を正しく見られる。">
          <Board>
            <div class={d.row}>
              {COLORS.map(([n, c]) => (
                <span class={d.chip}>
                  <span class={d.chipColor} style={{ background: c }} />
                  <span class={d.chipName}>{n}</span>
                  <span class={d.chipHex}>{c}</span>
                </span>
              ))}
            </div>
          </Board>
          <Board>
            <div class={d.col}>
              {[
                ['見出し 36 / Kaisei Decol', 'var(--ui-font-display)', 36, 700, 'すしーず ポスター工房'],
                ['見出し 22', 'var(--ui-font-display)', 22, 700, 'ふんいきを選ぶ'],
                ['本文 15 / Zen Maru Gothic', 'var(--ui-font)', 15, 500, '押すと自分だけにためせる。気に入ったら、みんなに当てる'],
                ['添え書き 12.5', 'var(--ui-font)', 12.5, 500, 'スマホで紙の絵を撮ると、ここに流れてくる'],
              ].map(([meta, fam, size, w, t]) => (
                <div class={d.typeRow}>
                  <span class={d.typeMeta}>{meta}</span>
                  <span style={{ fontFamily: fam as string, fontSize: `${size}px`, fontWeight: w as number, lineHeight: 1.4 }}>{t}</span>
                </div>
              ))}
            </div>
          </Board>
          <Board label="記号（24×24、線 2）">
            <div class={d.row}>
              {ICONS.map((n) => (
                <span title={n} style={{ color: 'var(--ui-ink)' }}>
                  <Icon name={n} size={24} />
                </span>
              ))}
            </div>
          </Board>
        </Section>

        <Section id="sushi" title="すしの仲間" lead="一人ひとりが、すし。アバターとカーソルになる。24px でも見分けられる。">
          <Board>
            <div class={d.row} style={{ gap: '20px' }}>
              {SUSHI_AVATARS.map((k) => (
                <span class={d.sushiCell}>
                  <Sushi kind={k} size={112} label={SUSHI_LABEL[k]} />
                  {SUSHI_LABEL[k]}
                </span>
              ))}
            </div>
            <div class={d.row} style={{ marginTop: '18px' }}>
              {SUSHI_AVATARS.map((k) => (
                <Avatar kind={k} size={48} />
              ))}
              {SUSHI_AVATARS.map((k) => (
                <Avatar kind={k} size={28} />
              ))}
              {SUSHI_AVATARS.map((k) => (
                <Sushi kind={k} size={24} />
              ))}
            </div>
            <div class={d.row} style={{ marginTop: '14px' }}>
              <Avatar kind="maguro" name="あお" size={48} host />
              <Avatar kind="ebi" name="そら" size={48} away />
              <Avatar kind="tamago" name="みつ" size={48} appear />
              <AvatarStack people={MOCK_MEMBERS.map((m) => ({ kind: m.avatar, name: m.name }))} size={32} max={4} />
            </div>
          </Board>
          <Board tone="stage" label="カーソル（先っぽが指しているところ）">
            <div class={d.row}>
              <div class={d.cursorBox}>
                <SushiCursor kind="salmon" name="こはる" x={10} y={10} />
                <SushiCursor kind="ika" name="りく" note="うごかし中" x={170} y={30} />
              </div>
              <div class={d.cursorBox}>
                <SushiCursor kind="anago" name="ながいよびな" x={10} y={10} />
                <SushiCursor kind="kappa" name="そら" x={190} y={34} />
              </div>
            </div>
          </Board>
        </Section>

        <Section id="buttons" title="ボタン" lead="大事なボタンは 1 画面に 1 つ。押すと、少し沈む。">
          <Board>
            <div class={d.row}>
              <Button variant="primary">みんなに当てる</Button>
              <Button variant="primary" icon="save">
                のこす
              </Button>
              <Button variant="primary" busy>
                のこしている
              </Button>
              <Button variant="primary" disabled>
                まだ押せない
              </Button>
              <Button variant="primary" size="lg" iconEnd="chevronRight">
                部屋に入る
              </Button>
            </div>
            <div class={d.row}>
              <Button>ほかの案</Button>
              <Button icon="camera">絵を撮る</Button>
              <Button busy={busy} onClick={() => (setBusy(true), setTimeout(() => setBusy(false), 1400))}>
                押すと待つ
              </Button>
              <Button disabled>押せない</Button>
              <Button variant="quiet" icon="retry">
                もう一度
              </Button>
              <Button variant="danger" icon="close">
                この絵をはずす
              </Button>
              <Button variant="danger" disabled>
                はずす
              </Button>
            </div>
            <div class={d.row}>
              <IconButton icon="undo" label="もどす" />
              <IconButton icon="plus" label="足す" tone="solid" round />
              <IconButton icon="eye" label="見る" pressed />
              <IconButton icon="close" label="閉じる" disabled />
              <IconButton icon="camera" label="撮る" size="lg" tone="solid" />
              <Tooltip text="ひとつ前にもどす（ふんいきを しょうゆ に）">
                <IconButton icon="undo" label="もどす（ヒントつき）" nativeTitle={false} />
              </Tooltip>
            </div>
          </Board>
          <Board tone="dark" label="のれんの上">
            <div class={d.row}>
              <Button variant="onDark" iconEnd="chevronRight">
                つぎへ
              </Button>
              <IconButton icon="undo" label="もどす" tone="dark" />
              <IconButton icon="flag" label="進行役" tone="dark" />
              <ConnectionDot state="online" showText />
              <ConnectionDot state="syncing" showText />
              <ConnectionDot state="offline" showText />
              <ConnectionDot state="solo" showText />
            </div>
          </Board>
        </Section>

        <Section id="inputs" title="えらぶ・変える">
          <div class={d.grid}>
            <Board label="Segmented">
              <div class={d.col}>
                <Segmented label="紙の向き" value={seg} onChange={setSeg} options={[{ value: 'landscape', label: 'よこ' }, { value: 'portrait', label: 'たて' }]} />
                <Segmented
                  block
                  label="抜き方"
                  value={seg3}
                  onChange={setSeg3}
                  options={[
                    { value: 'line', label: '線の絵' },
                    { value: 'color', label: '色つき' },
                    { value: 'none', label: 'そのまま', disabled: true },
                  ]}
                />
              </div>
            </Board>
            <Board label="Stepper">
              <Stepper label="文字の大きさ" value={step} min={0.85} max={1.15} step={0.05} onChange={setStep} format={(v) => (Math.abs(v - 1) < 0.01 ? 'ふつう' : `${Math.round(v * 100)}%`)} />
              <Stepper label="すき間（端）" value={1.1} min={0.9} max={1.1} step={0.05} onChange={() => undefined} format={() => 'ゆったり'} />
              <Stepper label="止めてある" value={1} min={0} max={2} step={1} onChange={() => undefined} disabled />
            </Board>
            <Board label="Slider / Switch">
              <Slider label="紙の模様" value={slider} min={0} max={100} onChange={setSlider} format={(v) => `${v}%`} ends={['うすい', 'こい']} />
              <Switch label="たのみごとを受けつける" hint="このパソコンを閉じると止まる" checked={sw} onChange={setSw} />
              <Switch label="鍵をかける" checked={false} onChange={() => undefined} disabled />
            </Board>
            <Board label="TextField">
              <div class={d.col}>
                <TextField label="呼び名" value={text} onInput={setText} max={8} placeholder="たとえば あお" />
                <TextField label="呼び名（こえた）" value="とてもながいよびなです" onInput={() => undefined} max={8} />
                <TextField label="絵の名前" value="" onInput={() => undefined} max={12} hint="みんなのレーンに、この名前で出る" placeholder="たとえば まぐろ" />
              </div>
            </Board>
          </div>
        </Section>

        <Section id="choices" title="チップ・印・色・書体">
          <div class={d.grid}>
            <Board label="Chip">
              <div class={d.row}>
                {['まるい', 'かたい', 'ふでの字'].map((c) => (
                  <Chip label={c} selected={chip === c} onClick={() => setChip(c)} />
                ))}
                <Chip label="使えない" selected={false} disabled />
                <Chip size="sm" label="もう少しあたたかく" />
                <Chip label="まぐろ" lead={<Sushi kind="maguro" size={26} />} selected />
              </div>
            </Board>
            <Board label="Badge">
              <div class={d.row}>
                <Badge tone="ok">いまの</Badge>
                <Badge tone="info">たのんだ案</Badge>
                <Badge tone="warn">あと 1 つ</Badge>
                <Badge>問いの形</Badge>
              </div>
            </Board>
            <Board label="Swatch / SwatchRow">
              <SwatchRow
                label="強調の色"
                value={color}
                onChange={setColor}
                options={[
                  { id: 'ai', color: '#223a70', name: '藍' },
                  { id: 'shu', color: '#b5452c', name: '朱' },
                  { id: 'wasabi', color: '#3a7f47', name: 'わさび' },
                  { id: 'sumi', color: '#1f1b16', name: '墨' },
                  { id: 'karashi', color: '#e2b33c', name: 'からし' },
                ]}
              />
              <div class={d.row} style={{ marginTop: '8px' }}>
                {THEMES.slice(1, 6).map((t) => (
                  <Swatch color={[t.palette.paper, t.palette.accent, t.palette.mark]} name={t.name} />
                ))}
                <Swatch color="#ffffff" name="白" disabled />
              </div>
            </Board>
            <Board label="FontSampleCard">
              <div class={d.col}>
                {[
                  ["'Kaisei Decol', serif", '品のある明朝'],
                  ["'Zen Maru Gothic', sans-serif", 'まるい'],
                ].map(([f, n], i) => (
                  <FontSampleCard family={f!} name={n!} selected={font === i} onClick={() => setFont(i)} />
                ))}
              </div>
            </Board>
            <Board label="ChoiceTile（絵で見て選ぶ）">
              <div class={d.row} style={{ gap: '2px' }}>
                {['なし', '下線', '帯'].map((c, i) => (
                  <ChoiceTile
                    caption={c}
                    selected={i === 2}
                    art={
                      <svg width="48" height="30" viewBox="0 0 48 30">
                        {i === 2 && <rect x="3" y="8" width="42" height="14" rx="2" fill="#223a70" />}
                        <rect x="8" y="12" width="26" height="6" rx="3" fill={i === 2 ? '#fff' : '#222'} />
                        {i === 1 && <rect x="8" y="22" width="32" height="3" rx="1.5" fill="#223a70" />}
                      </svg>
                    }
                  />
                ))}
              </div>
            </Board>
          </div>
        </Section>

        <Section id="cards" title="カード" lead="押すと、ためせる。ハートで、みんなの好みが見える。">
          <div class={d.grid}>
            <Card
              media={<div style={{ height: '110px', background: '#e3e1dd' }} />}
              title="ふつうのカード"
              sub="押すと選べる"
              selected={sel === 0}
              onSelect={() => setSel(0)}
              likedBy={[{ kind: 'tamago' }, { kind: 'kappa' }]}
              liked={like}
              onLike={() => setLike(!like)}
            />
            <ThemeCard
              name="のれん"
              preview={<MockPoster theme={THEMES[1]} detail="thumb" />}
              trying={sel === 1}
              onTry={() => setSel(1)}
              likedBy={[{ kind: 'ebi' }, { kind: 'ikura' }, { kind: 'maguro' }]}
              liked
              onLike={() => undefined}
            />
            <ThemeCard name="しょうゆ" preview={<MockPoster theme={THEMES[4]} detail="thumb" />} applied onTry={() => setSel(2)} onLike={() => undefined} likedBy={[]} />
            <ThemeCard
              name="ゆげの立つ店"
              hint="赤みを足して、湯気の立つ感じに"
              fromAsk
              preview={<MockPoster theme={THEMES[6]} detail="thumb" />}
              onTry={() => setSel(3)}
              trying={sel === 3}
              onLike={() => undefined}
            />
            <PresetCard
              name="3 つの列"
              hint="左から右へ読む"
              selected
              onSelect={() => undefined}
              preview={
                <LayoutSketch
                  boxes={[
                    { x: 0, y: 0, w: 1, h: 0.16, strong: true },
                    { x: 0, y: 0.16, w: 0.33, h: 0.42 },
                    { x: 0.33, y: 0.16, w: 0.34, h: 0.42 },
                    { x: 0.67, y: 0.16, w: 0.33, h: 0.42 },
                    { x: 0, y: 0.58, w: 1, h: 0.42, figure: true },
                  ]}
                />
              }
            />
            <VoteCard kind={MOCK_TITLES[0]!.kind} preview={<span style={{ fontFamily: 'var(--ui-font-display)', fontWeight: 700, fontSize: '17px' }}>{MOCK_TITLES[0]!.text}</span>} voters={[{ kind: 'tamago' }, { kind: 'maguro' }]} total={5} voted onVote={() => undefined} onDecide={() => undefined} />
            <VoteCard kind={MOCK_TITLES[1]!.kind} preview={<span style={{ fontFamily: 'var(--ui-font-display)', fontWeight: 700, fontSize: '17px' }}>{MOCK_TITLES[1]!.text}</span>} voters={[]} total={5} voted={false} onVote={() => undefined} decided />
          </div>
        </Section>

        <Section id="overlays" title="浮かぶもの" lead="ポップオーバーは、画面のはしでは反対へ回り、矢印は相手を指しつづける。">
          <Board>
            <div class={d.row}>
              <Button onClick={(e) => {
                const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                setPop({ x: r.left, y: r.top, w: r.width, h: r.height });
              }} data-testid="open-popover">
                ポップオーバー
              </Button>
              {(
                [
                  ['左はし', () => ({ x: 0, y: innerHeight / 2 - 20, w: 40, h: 40 })],
                  ['右はし', () => ({ x: innerWidth - 40, y: innerHeight / 2 - 20, w: 40, h: 40 })],
                  ['上はし', () => ({ x: innerWidth / 2 - 20, y: 0, w: 40, h: 30 })],
                  ['下はし', () => ({ x: innerWidth / 2 - 20, y: innerHeight - 30, w: 40, h: 30 })],
                ] as [string, () => Box][]
              ).map(([n, f]) => (
                <Button variant="quiet" onClick={() => setPop(f())}>
                  {n}で
                </Button>
              ))}
              <Button onClick={() => setDialog(true)}>Dialog</Button>
              <Button onClick={() => setSheet(true)}>Sheet</Button>
              <Button onClick={() => addToast({ who: { kind: 'kappa', name: 'りく' }, text: 'りく が のれん を当てた', action: { label: 'もどす', icon: 'undo', onClick: () => undefined } })}>Toast（もどす）</Button>
              <Button onClick={() => addToast({ text: 'のこした', tone: 'ok' })}>Toast</Button>
            </div>
          </Board>
          <div class={d.lab} style={{ marginTop: '14px' }}>
            <ToastStack toasts={toasts} onDismiss={(id) => setToasts((l) => l.filter((x) => x.id !== id))} />
          </div>
        </Section>

        <Section id="wait" title="待つ・空っぽ">
          <div class={d.grid}>
            <Board>
              <div class={d.row}>
                <span style={{ color: 'var(--ui-ai-700)' }}>
                  <Spinner size={24} label="待っている" />
                </span>
                <ProgressDots total={3} done={0} />
                <ProgressDots total={3} done={1} />
                <ProgressDots total={3} done={3} />
              </div>
            </Board>
            <Board>
              <EmptyState title="まだ絵がない" text="スマホで紙の絵を撮ると、ここに流れてくる" action={<Button icon="phone">スマホで撮る</Button>} />
            </Board>
            <QRCard url="https://example.github.io/sushi/#r=demo0room0for0sushi&k=dummy" />
          </div>
        </Section>

        <Section id="parts" title="この道具の組み合わせ">
          <Board tone="dark" label="MissionBar（お皿 = ミッション。押すと、その道具を見る）">
            <MissionBar current={mission} onStep={setMission} />
            <div class={d.row} style={{ marginTop: '10px' }}>
              <Timer endsAt={NOW + 3 * 60_000 + 20_000} minutes={10} now={NOW} />
              <Timer endsAt={NOW + 40_000} minutes={10} now={NOW} />
              <Timer endsAt={NOW - 65_000} minutes={10} now={NOW} />
            </div>
          </Board>
          <Board tone="stage" label="TryBar / StageControls / FitMeter">
            <div style={{ position: 'relative', height: '84px' }}>
              <TryBar what="ふんいき: かいてんずし" onApply={() => undefined} onCancel={() => undefined} />
            </div>
            <div style={{ position: 'relative', height: '72px' }}>
              <StageControls zoom={zoom} onZoomIn={() => setZoom(zoom * 1.25)} onZoomOut={() => setZoom(zoom / 1.25)} onFit={() => setZoom(0.24)} distance={dist} onDistance={setDist} />
            </div>
            <div class={d.grid}>
              <FitMeter overflowCm={3.2} fix={{ label: '文字を 1 段小さくする', onClick: () => undefined }} />
              <FitMeter overflowCm={0.2} />
              <FitMeter overflowCm={-4} fix={{ label: '文字を 1 段大きくする', onClick: () => undefined }} />
            </div>
          </Board>
          <Board tone="stage" label="Stage の下の列（ためしの帯の前・次 / 左下のお知らせ 2 つの席）">
            <div style={{ position: 'relative', height: '300px' }} data-testid="dock-lab">
              <Stage
                dock={[
                  <StageControls key="c" zoom={zoom} onZoomIn={() => setZoom(zoom * 1.25)} onZoomOut={() => setZoom(zoom / 1.25)} onFit={() => setZoom(0.24)} distance={dist} onDistance={setDist} />,
                  dockTry ? (
                    <TryBar
                      key="t"
                      what={`ふんいき「${DOCK_STEPS[dockAt]}」`}
                      onApply={() => setDockTry(false)}
                      onCancel={() => setDockTry(false)}
                      step={{
                        prev: dockAt > 0 ? () => setDockAt(dockAt - 1) : undefined,
                        next: dockAt < DOCK_STEPS.length - 1 ? () => setDockAt(dockAt + 1) : undefined,
                        at: `${dockAt + 1} / ${DOCK_STEPS.length}`,
                      }}
                    />
                  ) : null,
                ]}
                notices={<ToastStack toasts={dockToasts} onDismiss={(id) => setDockToasts((l) => l.filter((x) => x.id !== id))} placement="dock" max={dockTry ? 1 : 2} />}
              />
            </div>
          </Board>
          <div class={d.grid3} style={{ marginTop: '14px' }}>
            <Board label="Lane">
              <Lane
                items={lane}
                freshIds={lane.length > 3 ? [lane[lane.length - 1]!.id] : []}
                onAdd={() => setLane((l) => [...l, { ...MOCK_LANE[(l.length % 5)]!, id: `n${l.length}`, placed: false, lockedBy: undefined }])}
              />
              <div style={{ height: '10px' }} />
              <Lane items={[]} onAdd={() => undefined} />
            </Board>
            <Board label="AskBox（ドラッグでレーンの絵を引きもどせる）">
              <AskBox
                value={ask}
                onInput={setAsk}
                onSubmit={() => setAsk('')}
                examples={['もう少しあたたかく', '線を太く']}
                attached={attached ? { label: 'ちょうちん', thumb: MOCK_DRAWINGS.lantern, onClear: () => setAttached(false) } : null}
                onDropItem={() => setAttached(true)}
              />
              <div style={{ height: '14px' }} />
              <AskBox value="" onInput={() => undefined} onSubmit={() => undefined} dropActive />
            </Board>
            <Board label="AskBox の状態">
              <div class={d.col}>
                {statuses.map((x) => (
                  <AskBox value={x.s.kind === 'error' ? '夜の屋台っぽく' : ''} onInput={() => undefined} onSubmit={() => undefined} status={x.s} onRetry={() => undefined} compact />
                ))}
              </div>
            </Board>
          </div>
          <div class={d.grid3} style={{ marginTop: '14px' }}>
            <Board label="OptionCards（絵）">
              <OptionCards
                say="3 つ描いてみた"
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
            <Board label="OptionCards（ふんいき）">
              <OptionCards
                say="3 つ考えてみた"
                reqId="r2"
                onPick={() => undefined}
                options={THEMES.slice(5, 8).map((t, i) => ({ kind: 'theme' as const, label: t.name, reason: ['赤みを足して、湯気の立つ感じに', '木の色を地に', '夜の明かりで題目を光らせた'][i], preview: <MockPoster theme={t} detail="thumb" /> }))}
              />
            </Board>
            <Board label="OptionCards（えらぶ: 聞き返しの代わり）">
              <OptionCards
                say="どれに近い？"
                onPick={() => undefined}
                onClose={() => undefined}
                options={[
                  { kind: 'choice', label: '色だけあたたかく', reason: '形はそのまま' },
                  { kind: 'choice', label: '書体もやわらかく', reason: 'まるい字にする' },
                  { kind: 'choice', label: '全体を木の店に', reason: '紙も木の色に' },
                ]}
              />
            </Board>
          </div>
          <div class={d.grid3} style={{ marginTop: '14px' }}>
            <Board label="PartChoices（ポップオーバーの中身）">
              <div style={{ background: 'var(--ui-shari)', borderRadius: '20px', boxShadow: 'var(--ui-shadow-3)', width: 'max-content', maxWidth: '100%' }}>
                <PartChoices
                  title="見出し"
                  groups={[
                    {
                      label: '飾り',
                      children: ['なし', '下線', '帯', 'つまみ'].map((c, i) => (
                        <ChoiceTile caption={c} selected={i === 2} art={<span style={{ width: '36px', height: '8px', borderRadius: '4px', background: i === 2 ? '#223a70' : '#222' }} />} />
                      )),
                    },
                    { label: '色', swatches: true, children: ['#223a70', '#b5452c', '#3a7f47', '#1f1b16'].map((c, i) => <Swatch color={c} name={c} selected={i === 0} />) },
                  ]}
                  ask={<AskBox compact value="" onInput={() => undefined} onSubmit={() => undefined} placeholder="ことばでたのむ" />}
                />
              </div>
            </Board>
            <Board label="MemberList">
              <MemberList members={MOCK_MEMBERS.slice(0, 4)} waitingSlots={1} />
            </Board>
            <Board label="Stage（灯りと紙）">
              <div style={{ position: 'relative', height: '300px', borderRadius: '12px', overflow: 'hidden' }}>
                <Stage chrome={<TryBar what="ふんいき: かいてんずし" onApply={() => setTryTheme(null)} onCancel={() => setTryTheme(null)} />}>
                  <StageSheet orientation="landscape" trying={!!tryTheme}>
                    <MockPoster theme={THEMES[2]} />
                  </StageSheet>
                </Stage>
              </div>
            </Board>
          </div>
        </Section>

        <Section id="moments" title="うれしい瞬間" lead="決めたとき、のこしたとき。押したものは下へ通り、じゃまをしない。">
          <div class={d.grid}>
            <div class={d.celebrateBox} key={`a${cele}`}>
              <Celebration kind="decided" text={MOCK_TITLES[1]!.text} note="ポスターの題目になった" hold />
            </div>
            <div class={d.celebrateBox} key={`b${cele}`}>
              <Celebration kind="saved" note="いつでも、ここにもどれる" hold />
            </div>
          </div>
          <div class={d.row} style={{ marginTop: '10px' }}>
            <Button icon="retry" onClick={() => setCele(cele + 1)}>
              もう一度見る
            </Button>
          </div>
        </Section>

        <Section id="screens" title="画面" lead="目標の大きさで組んだ画面（縮めて表示）。それぞれ #room などで画面いっぱいにも開ける。">
          <ScaledFrame w={1280} h={600} label="入口">
            <LandingScreen onCreate={() => undefined} />
          </ScaledFrame>
          <ScaledFrame w={1280} h={600} label="入る（呼び名とすし）">
            <JoinScreen name={joinName} onName={setJoinName} avatar={joinAvatar} onAvatar={setJoinAvatar} taken={{ maguro: 'あお', tamago: 'みつ' }} onJoin={() => undefined} />
          </ScaledFrame>
          <ScaledFrame w={1280} h={600} label="部屋（ふんいき・進行役）">
            <RoomMock now={NOW} />
          </ScaledFrame>
          <ScaledFrame w={1093} h={520} label="部屋（いちばん小さい画面）">
            <RoomMock now={NOW} initialMission="narabe" />
          </ScaledFrame>
          <ScaledFrame w={1440} h={900} label="部屋（題目・組員）">
            <RoomMock now={NOW} initialMission="daimoku" isHost={false} />
          </ScaledFrame>
          <ScaledFrame w={1920} h={1080} label="部屋（すしと絵）">
            <RoomMock now={NOW} initialMission="sushi" />
          </ScaledFrame>
          <div class={d.grid3} style={{ marginTop: '20px' }}>
            <div>
              <span class={d.frameLabel}>あつまる（進行役）</span>
              <div class={d.panelBox}>
                <LobbyPanel isHost />
              </div>
            </div>
            <div>
              <span class={d.frameLabel}>しあげ</span>
              <div class={d.panelBox}>
                <ShiagePanel isHost />
              </div>
            </div>
            <div>
              <span class={d.frameLabel}>すしと絵</span>
              <div class={d.panelBox}>
                <SushiPanel />
              </div>
            </div>
            <div>
              <span class={d.frameLabel}>ならべる（はみ出している）</span>
              <div class={d.panelBox}>
                <NarabePanel overflowCm={3.2} />
              </div>
            </div>
            <div>
              <span class={d.frameLabel}>題目</span>
              <div class={d.panelBox}>
                <DaimokuPanel isHost />
              </div>
            </div>
            <div>
              <span class={d.frameLabel}>ふんいき（案が出た）</span>
              <div class={d.panelBox}>
                <FuniPanel trying="noren" onTry={() => undefined} askStatus={{ kind: 'done', count: 3 }} showOptions />
              </div>
            </div>
          </div>
          <div class={d.phones} style={{ marginTop: '20px' }}>
            <ScaledFrame w={390} h={844} label="スマホ: 入る">
              <JoinScreen name="" onName={() => undefined} avatar={null} onAvatar={() => undefined} taken={{ maguro: 'あお', tamago: 'みつ', kappa: 'りく' }} onJoin={() => undefined} />
            </ScaledFrame>
            <ScaledFrame w={390} h={844} label="スマホ: 絵を撮る">
              <PhoneHome me={{ kind: 'ikura', name: 'こはる' }} mission="daimoku" onShoot={() => undefined}>
            <PhoneSection title="題目に 1 票">
              {MOCK_TITLES.slice(0, 2).map((x, i) => (
                <VoteCard kind={x.kind} preview={<span style={{ fontFamily: 'var(--ui-font-display)', fontWeight: 700, fontSize: '16px' }}>{x.text}</span>} voters={i === 0 ? [{ kind: 'tamago' }] : []} total={5} voted={i === 0} onVote={() => undefined} />
              ))}
            </PhoneSection>
              </PhoneHome>
            </ScaledFrame>
            <ScaledFrame w={390} h={844} label="スマホ: 整える">
              <PhoneAdjust
                me={{ kind: 'ikura', name: 'こはる' }}
                mission="sushi"
                preview={MOCK_DRAWINGS.fish}
                mode="line"
                onMode={() => undefined}
                label="まぐろ"
                onLabel={() => undefined}
                onRotate={() => undefined}
                onRetake={() => undefined}
                onSend={() => undefined}
              />
            </ScaledFrame>
            <ScaledFrame w={390} h={844} label="スマホ: 送れた">
              <PhoneSent me={{ kind: 'ikura', name: 'こはる' }} mission="sushi" preview={MOCK_DRAWINGS.fish} onMore={() => undefined} />
            </ScaledFrame>
          </div>
        </Section>
      </div>

      <Popover open={!!pop} anchor={pop} onClose={() => setPop(null)} label="見出しを変える" data-testid="lab-popover">
        <PartChoices
          title="見出し"
          onClose={() => setPop(null)}
          groups={[
            { label: '飾り', children: ['なし', '下線', '帯', 'つまみ', 'マーカー'].map((c, i) => <ChoiceTile caption={c} selected={i === 2} art={<span style={{ width: '36px', height: '8px', borderRadius: '4px', background: '#223a70' }} />} />) },
            { label: '色', swatches: true, children: ['#223a70', '#b5452c', '#3a7f47', '#1f1b16', '#c99700'].map((c, i) => <Swatch color={c} name={c} selected={i === 0} />) },
          ]}
          ask={<AskBox compact value="" onInput={() => undefined} onSubmit={() => undefined} placeholder="ことばでたのむ" />}
        />
      </Popover>
      <Dialog
        open={dialog}
        onClose={() => setDialog(false)}
        title="この絵をはずす？"
        text="ポスターから外して、レーンにもどす。あとで、また置ける。"
        actions={
          <>
            <Button variant="quiet" onClick={() => setDialog(false)}>
              やめる
            </Button>
            <Button variant="primary" onClick={() => setDialog(false)} data-autofocus>
              はずす
            </Button>
          </>
        }
      />
      <HostDrawer open={sheet} onClose={() => setSheet(false)} mission="funiki" endsAt={NOW + 200_000} now={NOW} />
    </div>
  );
}

// ───────── 画面いっぱいの見本 ─────────

function Full({ route }: { route: string }) {
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState<SushiAvatar | null>(null);
  const [mode, setMode] = useState<CutMode>('line');
  const [label, setLabel] = useState('まぐろ');
  const body = (() => {
    if (route.startsWith('room')) return <RoomMock isHost={route !== 'room/member'} initialMission={(route.split('/')[1] as MissionId) || 'funiki'} />;
    if (route === 'landing') return <LandingScreen onCreate={() => undefined} />;
    if (route === 'join') return <JoinScreen name={name} onName={setName} avatar={avatar} onAvatar={setAvatar} taken={{ maguro: 'あお', tamago: 'みつ' }} onJoin={() => undefined} />;
    if (route === 'phone-home')
      return (
        <PhoneHome me={{ kind: 'ikura', name: 'こはる' }} mission="daimoku" onShoot={() => (location.hash = 'phone-adjust')}>
            <PhoneSection title="題目に 1 票">
              {MOCK_TITLES.slice(0, 2).map((x, i) => (
                <VoteCard kind={x.kind} preview={<span style={{ fontFamily: 'var(--ui-font-display)', fontWeight: 700, fontSize: '16px' }}>{x.text}</span>} voters={i === 0 ? [{ kind: 'tamago' }] : []} total={5} voted={i === 0} onVote={() => undefined} />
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
