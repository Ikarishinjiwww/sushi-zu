/**
 * 構図 koma（まんがのコマ）。向きごとに、別の組み方を持つ（横 = Yoko、縦 = Tate）。
 *
 * 横（紙がほぼ四角）
 * 左: 導入のコマ（流れ。細い線で静かに）→ 横長のコマ 3 つ（①②③。台詞が左・右・左）→ 通しの帯（①②③ のひとこと）→ 注。
 * 右: 上から下までの大ゴマ（区画）。絵 → 流れの右はしのひとこと → ④ の台詞（集中線）→ ④ のひとこと → 注。
 * 2 つのひとことは同じ高さにならび、「3 つ」と「1 つ」が左右で向きあう。
 *
 * 縦（図は横に長い帯。すぐ下に考察が来る）
 * 上から: 導入（場所の札・絵・流れ）→ ①②③ のコマ（それぞれの場所の札の下）→ 通しの帯 → 注 → 幅いっぱいの大ゴマ（区画）。
 * 大ゴマは ④ の台詞から、いちばん下の ④ のひとことで終わる。
 *
 * コマは同じ大きさにそろえず、境目を少し斜めに切る。形は SVG、文字は HTML。
 * 四角（rect）は内容包のものを使わず、カンバスの大きさから決める。
 */
import type { ComponentChildren } from 'preact';
import { useContext } from 'preact/hooks';
import type { PlaceId, Rect, SceneKind, SceneNote, SceneSay, SceneVoice } from '../../../contracts/content.ts';
import { TYPE } from '../../../contracts/poster.ts';
import { contrast, onColor } from '../../../contracts/design.ts';
import type { ThemeTokens } from '../../../contracts/design.ts';
import { Ctx } from '../../ctx.ts';
import { FitLine, R } from '../../Rich.tsx';
import { whoText } from '../../rich.ts';
import { ArtSpot, Box, Lines, Look, No, SayLine, Tag, Voice, useZoneTagStyle } from '../parts.tsx';
import type { CompProps } from '../parts.tsx';
import { StepArrow } from '../shapes.tsx';
import type { SceneLook } from '../skin.ts';
import { mixHex } from '../../theme.ts';

type Pt = readonly [number, number];
const n1 = (v: number) => Math.round(v * 10) / 10;
const poly = (pts: readonly Pt[]) => `M${pts.map((p) => `${n1(p[0])} ${n1(p[1])}`).join('L')}Z`;

/** 台詞の字の大きさ（px）と行の高さ。4 つとも同じ（koma.css の --k-voice と同じ値） */
const VOICE = 52;
const VOICE_LH = 68;

/** 行の幅の見つもり（字いくつぶんか）。全角 1・半角 0.55。行の頭の「 と終わりの 、。 は半字 */
function em(line: string): number {
  let n = 0;
  for (const c of line) n += /[\u0020-\u007e]/.test(c) ? 0.55 : 1;
  if (line.startsWith('「')) n -= 0.5;
  if (/[、。]$/.test(line)) n -= 0.5;
  return n;
}

/** 言葉 1 つぶんの幅（px）。最後の行には「（だれ）」が付く */
function useVoiceWidth(v: SceneVoice): number {
  const ctx = useContext(Ctx)!;
  const name = whoText(ctx.pack, v.by, false, ctx.names);
  const by = 0.62 * (1.2 + [...name].length + (ctx.names === 'sushi' && [...name].length < 4 ? 1.65 : 0));
  return Math.max(...v.lines.map((l, i) => em(l) + (i === v.lines.length - 1 ? by : 0))) * VOICE;
}

/** ふきだしの輪郭。comic = 角を切った形、ほか = 四角に近い、ふくらんだ円 */
function bubblePath(w: number, h: number, look: SceneLook): string {
  if (look.variant === 'comic') {
    const c = 30;
    return poly([[c, 0], [w - c * 0.6, 4], [w, c], [w - 3, h - c], [w - c, h], [c * 0.7, h - 3], [0, h - c], [3, c * 0.8]]);
  }
  const p = 2 / 3.4;
  const pts: Pt[] = [];
  for (let i = 0; i < 64; i += 1) {
    const a = (i / 64) * Math.PI * 2;
    const x = Math.cos(a);
    const y = Math.sin(a);
    pts.push([w / 2 + (w / 2) * Math.sign(x) * Math.abs(x) ** p, h / 2 + (h / 2) * Math.sign(y) * Math.abs(y) ** p]);
  }
  return poly(pts);
}

/** ふきだし（台詞）。tail = しっぽの、根もとの 2 点と先（ふきだしの左上から） */
function Bubble({ v, look, tail, minW = 0, padY = 78 }: { padY?: number; v: SceneVoice; look: SceneLook; tail: (w: number, h: number) => readonly [Pt, Pt, Pt]; minW?: number }) {
  const w = Math.max(minW, Math.round(useVoiceWidth(v) + 82));
  const h = v.lines.length * VOICE_LH + padY;
  const [a, b, tip] = tail(w, h);
  const body = bubblePath(w, h, look);
  const t = look.variant === 'comic' ? poly([a, tip, b]) : `M${a[0]} ${a[1]}Q${n1((a[0] + tip[0]) / 2 + 8)} ${n1((a[1] + tip[1]) / 2)} ${tip[0]} ${tip[1]}Q${n1((b[0] + tip[0]) / 2 + 12)} ${n1((b[1] + tip[1]) / 2)} ${b[0]} ${b[1]}Z`;
  return (
    <div class="p-sc-kbub" style={{ width: `${w}px`, height: `${h}px` }}>
      <svg aria-hidden="true" width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
        <path class="p-sc-kbub-l" d={t} />
        <path class="p-sc-kbub-l" d={body} />
        <path class="p-sc-kbub-f" d={t} />
        <path class="p-sc-kbub-f" d={body} />
      </svg>
      <Voice v={v} cls="p-sc-kvoice" />
    </div>
  );
}

/** ①②③ のコマの中身。flip = 台詞が左、名前が右 */
function Strip({ k, r, look, flip }: { k: SceneKind; r: Rect; look: SceneLook; flip: boolean }) {
  return (
    <In g={`kinds/${k.id}`}><Box id={k.id} r={r} cls="p-sc-kstrip" part="card" tone={k.tone} style={{ '--k-dir': flip ? 'row-reverse' : 'row' }}>
      <div class="p-sc-ktext">
        <div class="p-sc-khead">
          <No n={k.no} />
          <Lines cls="p-sc-kname" lines={k.name} read />
        </div>
        <Lines cls="p-sc-kthings" lines={k.things} read />
      </div>
      <Bubble v={k.voice} look={look} tail={(w, h) => (flip ? [[34, h * 0.42], [30, h * 0.66], [-30, h * 0.24]] : [[w * 0.72, 10], [w * 0.8, 14], [w * 0.86, -46]])} />
    </Box></In>
  );
}

function ZoneName({ text }: { text: string }) {
  return (
    <span style={useZoneTagStyle()}>
      <R text={text} />
    </span>
  );
}

/** ひとことの帯。行は横にならべ、入らなければ折り返す（1 要素 = 1 行のまま） */
function Banner({ s, r, side }: { s: SceneSay; r: Rect; side: 'all' | 'one' }) {
  return (
    <In g={`says/${s.id}`}><Box id={s.id} r={r} cls={`p-sc-kban p-sc-kban-${side}${s.lines.length > 1 ? ' p-sc-kban-2' : ''}`} part="heading" tone={s.tone}>
      <div class="p-sc-slines" data-fg="" data-fit-set={`p-sc-slines-${side}`} data-minbody="small">
        {s.lines.map((l, i) => (
          <SayLine key={i} text={l} last={false} />
        ))}
      </div>
      <Voice v={s.voice} cls="p-sc-svoice" />
    </Box></In>
  );
}

function Note({ n, r }: { n: SceneNote; r: Rect }) {
  return (
    <In g={`notes/${n.id}`}><Box id={n.id} r={r} cls="p-sc-knote" part="card">
      {n.tag ? <Tag text={n.tag} cls="p-sc-ntag" /> : null}
      <Lines cls="p-sc-nhead" lines={n.head} read />
      <Lines cls="p-sc-nlines" lines={n.lines} read />
      {n.voices.length ? (
        <div class="p-sc-nvoices">
          {n.voices.map((v, i) => (
            <Voice key={i} v={v} cls="p-sc-nvoice" />
          ))}
        </div>
      ) : null}
    </Box></In>
  );
}

/** 集中線: 面のふちから、まんなかの楕円へ向かう細い三角。切り抜き（clipPath の id）を使わず、ふちの上の点から描く */
function focusLines(q: readonly [Pt, Pt, Pt, Pt], c: Pt, rx: number, ry: number): string {
  let d = '';
  const N = 84;
  for (let i = 0; i < N; i += 1) {
    const a = ((i + 0.3 * Math.sin(i * 2.7)) / N) * Math.PI * 2;
    const half = 0.008 + 0.012 * Math.abs(Math.sin(i * 1.9));
    const p1 = onEdge(q, c, a - half);
    const p2 = onEdge(q, c, a + half);
    // 線の先。面の外へ出ないように、ふちまでの長さの 0.9 倍で止める
    const e = onEdge(q, c, a);
    const reach = Math.min(1.02 + 0.2 * Math.abs(Math.sin(i * 3.3)), (0.9 * Math.hypot(e[0] - c[0], e[1] - c[1])) / Math.hypot(Math.cos(a) * rx, Math.sin(a) * ry));
    d += poly([p1, p2, [c[0] + Math.cos(a) * rx * reach, c[1] + Math.sin(a) * ry * reach]]);
  }
  return d;
}

/** 点 c から向き a へのばした線が、四辺形 q のふちに当たる点 */
function onEdge(q: readonly [Pt, Pt, Pt, Pt], c: Pt, a: number): Pt {
  const [dx, dy] = [Math.cos(a), Math.sin(a)];
  let best = Infinity;
  for (let i = 0; i < 4; i += 1) {
    const [p, r] = [q[i], q[(i + 1) % 4]];
    const [ex, ey] = [r[0] - p[0], r[1] - p[1]];
    const det = ex * dy - ey * dx;
    if (Math.abs(det) < 1e-6) continue;
    const t = (ex * (p[1] - c[1]) - ey * (p[0] - c[0])) / det;
    const u = (dx * (p[1] - c[1]) - dy * (p[0] - c[0])) / det;
    if (t > 0 && u >= -1e-6 && u <= 1 + 1e-6) best = Math.min(best, t);
  }
  return Number.isFinite(best) ? [c[0] + dx * best, c[1] + dy * best] : c;
}

function Abs({ x, y, w, h, cls, part, g, children }: { x: number; y: number; w?: number; h?: number; cls: string; part?: string; g: string; children: ComponentChildren }) {
  return (
    <div class={cls} data-part={part} data-group={g} style={{ left: `${x}px`, top: `${y}px`, ...(w ? { width: `${w}px` } : {}), ...(h ? { height: `${h}px` } : {}) }}>
      {children}
    </div>
  );
}

/** 文を直す画面の欄のまとまりの名前（src/app/text/figure.ts の groupAt と同じ形）。箱を作らない（display: contents） */
function In({ g, children }: { g: string; children: ComponentChildren }) {
  return (
    <div class="p-sc-kg" data-group={g}>
      {children}
    </div>
  );
}

/**
 * 強調の面の色。上の文字（--on-accent）との比が 4.5 に届くまで、強調の色を濃く（文字が濃い色なら明るく）する。スタイルの値は変えない。
 *   --k-acc 面 ／ --k-ray 集中線（文字から遠ざかる向きに、もう一段）／ --k-pale 区画の淡い面 ／ --k-acc-t 淡い面の上の、強調の色の字
 */
function accentVars(theme: ThemeTokens, bg: string): Record<string, string> {
  const p = theme.palette;
  const on = onColor(p.accent, p.paper, p.ink);
  const away = contrast(on, '#000000') > contrast(on, '#ffffff') ? '#000000' : '#ffffff';
  const reach = (from: string, to: string, over: string) => {
    for (let t = 0; t < 1; t += 0.02) {
      const c = mixHex(to, from, t);
      if (contrast(c, over) >= 4.6) return c;
    }
    return to;
  };
  const acc = reach(p.accent, away, on);
  const pale = mixHex(acc, bg, 0.13);
  return { '--k-acc': acc, '--k-ray': mixHex(away, acc, 0.2), '--k-pale': pale, '--k-acc-t': reach(acc, p.ink, pale) };
}

export function Koma(props: CompProps) {
  const { theme } = useContext(Ctx)!;
  return (
    <div class="p-sc-kg" data-ori={props.portrait ? 'tate' : 'yoko'} style={accentVars(theme, props.look.vars['--sc-bg'])}>
      {props.portrait ? <Tate {...props} /> : <Yoko {...props} />}
    </div>
  );
}

function Yoko({ block, w, h }: CompProps) {
  const look = useContext(Look);
  const { design } = useContext(Ctx)!;
  /** その場所に絵が入っているか。無いときは、場所の名前を大きくして絵の分の広さを使い、「＋」の置き場は小さく脇に */
  const has = (id: PlaceId) => !!design.slots?.[`place:${id}`];
  const kinds = block.kinds;
  const outer = kinds.filter((k) => k.tone !== 'accent');
  const one = kinds.find((k) => k.tone === 'accent');
  const sayAll = block.says.find((s) => s.tone !== 'accent');
  const sayOne = block.says.find((s) => s.tone === 'accent');
  const place = (id: string) => block.places.find((p) => p.id === id);
  const cell = (id: string) => block.flow?.cells.find((c) => c.place === id);
  const [self, screen, beyond] = [place('self'), place('screen'), place('beyond')];
  const zone = block.zones[0];
  const noteOut = block.notes.filter((n) => n.place !== 'beyond');
  const noteIn = block.notes.find((n) => n.place === 'beyond');

  const G = 26; // コマの間の溝
  const TAB = 80; // 場所の見出し（左はしの縦の札）
  const zoneW = 744;
  /** 大ゴマの左のふち（下へいくほど左へ広がる） */
  const edge = (y: number) => w - zoneW - (44 * y) / h;
  const capH = 48; // 図の説明は、いちばん下に、カンバスの幅いっぱい
  const H = h - capH;
  // 行の数から高さを決める（文を直して行がふえたら、そのぶんコマのほうがちぢむ）
  const [tagL, headL, lineL, voiceL] = [TYPE.scene.tag[1], TYPE.scene.noteHead[1], TYPE.scene.noteLines[1], TYPE.scene.noteVoice[1]];
  const noteH = Math.max(
    220,
    ...block.notes.map((n) => 24 + (n.tag ? tagL : 0) + (n.head?.length ?? 0) * headL + n.lines.length * lineL + n.voices.reduce((m, v) => m + v.lines.length, 0) * voiceL),
  );
  const banH = 196;
  const introH = 398;
  const oneH = 22 + (sayOne?.lines.length ?? 0) * 94 + (sayOne?.voice?.lines.length ?? 0) * 52; // ④ のひとことの帯は、左の帯より高い（行を縦に積み、大きく）
  // 下から決める: 図の説明 → 注 → 帯。残りを 3 つのコマで分ける（2 つめを少し高く）
  const noteY = H - noteH;
  const banY = noteY - G - banH;
  const top = introH + G + 14;
  const room = banY - G - top - G * 2;
  const hs = [room * 0.325, room * 0.355, room * 0.32];
  const ys = [top, top + hs[0] + G, top + hs[0] + hs[1] + G * 2];
  const SL = 13; // 境目の斜め（左右で上下にずれる量の半分）
  const x0 = TAB + 10;
  const strip = (i: number): readonly [Pt, Pt, Pt, Pt] => {
    const [a, b] = [ys[i], ys[i] + hs[i]];
    const s0 = i === 0 ? 0 : i === 1 ? SL : -SL;
    const s1 = i === 0 ? SL : i === 1 ? -SL : 0;
    return [[x0, a - s0], [edge(a) - G, a + s0], [edge(b) - G, b + s1], [x0, b - s1]];
  };

  // 大ゴマの中
  const zx = (y: number) => edge(y) + 34;
  /** ④ のコマに要る高さ（名前 → しっぽ → ふきだし → 流れ）。行がふえて足りなければ、上へのばし、そのぶん絵をちぢめる */
  const fourNeed = one
    ? 74 + Math.max(124, one.name.length * 66) + 82 + one.voice.lines.length * VOICE_LH + 78 + 14 + one.things.length * 54
    : 0;
  /** 上半分（流れの終わり）と下半分（④）の境目。絵が無いときは上半分を低く */
  const base = has('beyond') ? 664 : 600;
  const up = Math.min(has('beyond') ? 150 : 90, Math.max(0, base + fourNeed - (banY + banH - oneH - 12)));
  const headY = has('beyond') ? base - 164 - up : base - 188 - up;
  const fourY = base - up;
  const four: readonly [Pt, Pt, Pt, Pt] = [[edge(fourY), fourY + 22], [w, fourY - 14], [w, banY + banH - oneH - 12], [edge(banY + banH - oneH - 12), banY + banH - oneH - 12]];
  const zoneQ: readonly [Pt, Pt, Pt, Pt] = [[edge(0), 0], [w, 0], [w, H], [edge(H), H]];
  const introR = edge(0) - G;
  const intro: readonly [Pt, Pt, Pt, Pt] = [[0, 0], [introR, 0], [edge(introH) - G, introH + SL], [0, introH - SL]];
  const ban: readonly [Pt, Pt, Pt, Pt] = [[0, banY], [edge(banY) - G, banY], [edge(banY + banH) - G, banY + banH], [0, banY + banH]];
  const oneY = banY + banH - oneH;
  const banOne: readonly [Pt, Pt, Pt, Pt] = [[edge(oneY), oneY], [w, oneY], [w, banY + banH], [edge(banY + banH), banY + banH]];

  return (
    <>
      <svg class="p-sc-kpage" aria-hidden="true" width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
        <path class="p-sc-kintro" d={poly(intro)} />
        {outer.map((k, i) => (
          <path class="p-sc-kpan" key={k.id} d={poly(strip(i))} />
        ))}
        <path class="p-sc-kban-f" d={poly(ban)} />
        <path class="p-sc-kzone" d={poly(zoneQ)} />
        <path class="p-sc-kfour" d={poly(four)} />
        <path class="p-sc-krays" d={focusLines(four, [(four[3][0] + w) / 2, (four[0][1] + four[3][1]) / 2 + 24], 352, 215)} />
        <path class="p-sc-kban-o" d={poly(banOne)} />
        <path class="p-sc-kgut" d={poly([[edge(fourY), fourY + 8], [w, fourY - 28], [w, fourY - 14], [edge(fourY), fourY + 22]])} />
        <path class="p-sc-kzone-l" d={poly(zoneQ)} />
      </svg>

      {/* 導入のコマ: 流れ */}
      {block.flow?.label ? (
        <Abs x={30} y={-20} cls="p-sc-kftag" g="flow">
          <Tag text={block.flow.label} cls="" />
        </Abs>
      ) : null}
      {self?.art ? <In g="places"><ArtSpot id="self" r={has('self') ? { x: 26, y: 40, w: 290, h: 290 } : { x: 700, y: 96, w: 140, h: 140 }} /></In> : null}
      {self ? (
        <Abs x={has('self') ? 334 : 40} y={36} w={has('self') ? 380 : 580} cls={`p-sc-kplace${has('self') ? '' : ' p-sc-kplace-big'}`} part="place" g="places">
          <Lines cls="p-sc-pname" lines={self.name} />
          <Lines cls="p-sc-psub" lines={self.sub} />
        </Abs>
      ) : null}
      {cell('self') ? (
        <In g="flow"><Box id="cell-self" r={{ x: has('self') ? 334 : 40, y: has('self') ? 164 : 236, w: has('self') ? 558 : 820, h: has('self') ? 160 : 148 }} cls={`p-sc-kcell${has('self') ? '' : ' p-sc-kcell-big'}`} part="relation">
          <Lines cls="p-sc-chead" lines={cell('self')!.head} read />
          <Lines cls="p-sc-clines" lines={cell('self')!.lines} read />
          <Voice v={cell('self')!.voice} cls="p-sc-cvoice" />
        </Box></In>
      ) : null}
      {screen?.art ? <In g="places"><ArtSpot id="screen" r={has('screen') ? { x: 892, y: 20, w: 264, h: 264 } : { x: introR - 160, y: 96, w: 140, h: 140 }} /></In> : null}
      {screen ? (
        <Abs x={has('screen') ? 1172 : 896} y={36} w={has('screen') ? introR - 1172 - 10 : 500} cls={`p-sc-kplace${has('screen') ? '' : ' p-sc-kplace-big'}`} part="place" g="places">
          <Lines cls="p-sc-pname" lines={screen.name} />
          <Lines cls="p-sc-psub" lines={screen.sub} />
        </Abs>
      ) : null}
      {cell('screen') ? (
        <In g="flow"><Box id="cell-screen" r={{ x: 896, y: has('screen') ? introH - 110 : 244, w: introR - 896 - 16, h: has('screen') ? 106 : 140 }} cls={`p-sc-kcell${has('screen') ? '' : ' p-sc-kcell-big'}`} part="relation">
          <Lines cls="p-sc-chead" lines={cell('screen')!.head} read />
          <Lines cls="p-sc-clines" lines={cell('screen')!.lines} read />
          <Voice v={cell('screen')!.voice} cls="p-sc-cvoice" />
        </Box></In>
      ) : null}
      {block.flow?.steps.map((s, i) => (
        <Abs key={i} x={i === 0 ? 720 : introR - 168} y={52} cls="p-sc-step" part="relation" g="flow">
          <span class="p-sc-step-t">
            <R text={s.label} />
          </span>
          <StepArrow look={look} />
        </Abs>
      ))}

      {/* 場所の見出し（左はしの縦の札）。2 つめの場所は、2 つのコマにまたがる 1 枚 */}
      {self ? (
        <div class="p-sc-ktab" data-group="places" data-part="place" style={{ left: '0px', top: `${ys[0]}px`, width: `${TAB}px`, height: `${hs[0] - SL}px` }}>
          <R text={self.name.join('')} />
        </div>
      ) : null}
      {screen ? (
        <div class="p-sc-ktab" data-group="places" data-part="place" style={{ left: '0px', top: `${ys[1] - SL}px`, width: `${TAB}px`, height: `${ys[2] + hs[2] - ys[1] + SL}px` }}>
          <R text={screen.name.join('')} />
        </div>
      ) : null}
      {outer.map((k, i) => (
        <Strip key={k.id} k={k} look={look} flip={i % 2 === 0} r={{ x: x0, y: ys[i], w: edge(ys[i] + hs[i]) - G - x0, h: hs[i] }} />
      ))}
      {block.labels[0] ? (
        <Abs x={x0 + 40} y={ys[0] - 21} cls="p-sc-kltag" g="tags">
          <Tag text={block.labels[0].text} cls="" />
        </Abs>
      ) : null}

      {sayAll ? <Banner s={sayAll} side="all" r={{ x: 0, y: banY, w: edge(banY + banH) - G, h: banH }} /> : null}
      {block.labels[1] ? (
        <Abs x={40} y={banY - 21} cls="p-sc-kltag" g="tags">
          <Tag text={block.labels[1].text} cls="" />
        </Abs>
      ) : null}
      {noteOut.map((n) => (
        <Note key={n.id} n={n} r={{ x: 0, y: noteY + 6, w: edge(H) - G, h: noteH - 6 }} />
      ))}

      {/* 大ゴマ: 区画（zone） */}
      {zone?.label ? (
        <Abs x={edge(0)} y={0} cls="p-sc-kztag" part="label" g="tags">
          <ZoneName text={zone.label} />
        </Abs>
      ) : null}
      {beyond?.art ? <In g="places"><ArtSpot id="beyond" r={has('beyond') ? { x: zx(500) - 6, y: 94, w: 376 - up, h: 388 - up } : { x: w - 176, y: 232 - up, w: 150, h: 150 }} /></In> : null}
      {beyond ? (
        <Abs x={has('beyond') ? zx(400) + 376 : zx(300)} y={has('beyond') ? 134 : 112} w={w - zx(400) - (has('beyond') ? 376 : 0) - 10} cls={`p-sc-kplace${has('beyond') ? '' : ' p-sc-kplace-big p-sc-kplace-one'}`} part="place" g="places">
          <Lines cls="p-sc-pname" lines={beyond.name} />
          <Lines cls="p-sc-psub" lines={beyond.sub} />
        </Abs>
      ) : null}
      {cell('beyond') ? (
        <In g="flow"><Box id="cell-beyond" r={{ x: zx(headY), y: headY, w: w - zx(headY) - 24, h: fourY - headY - 26 }} cls={`p-sc-kcell p-sc-kcell-one${has('beyond') ? '' : ' p-sc-kcell-big'}`} part="relation" tone={cell('beyond')!.headTone}>
          <Lines cls="p-sc-chead" lines={cell('beyond')!.head} read />
          <Lines cls="p-sc-clines" lines={cell('beyond')!.lines} read />
          <Voice v={cell('beyond')!.voice} cls="p-sc-cvoice" />
        </Box></In>
      ) : null}
      {one ? (
        <In g={`kinds/${one.id}`}><Box id={one.id} r={{ x: edge(fourY) + 6, y: fourY, w: w - edge(fourY) - 6, h: oneY - 12 - fourY }} cls="p-sc-kone" part="card" tone={one.tone}>
          <div class="p-sc-khead">
            <No n={one.no} />
            <Lines cls="p-sc-kname" lines={one.name} read />
          </div>
          <Bubble v={one.voice} look={look} minW={w - edge(fourY) + 24} tail={(bw) => [[bw * 0.6, 12], [bw * 0.69, 16], [bw * 0.74, -44]]} />
          <Lines cls="p-sc-kthings" lines={one.things} read />
        </Box></In>
      ) : null}
      {sayOne ? <Banner s={sayOne} side="one" r={{ x: edge(oneY), y: oneY, w: w - edge(oneY), h: oneH }} /> : null}
      {noteIn ? <Note n={noteIn} r={{ x: zx(noteY) - 10, y: noteY + 6, w: w - zx(noteY) - 10, h: noteH - 8 }} /> : null}

      {block.caption ? (
        <div class="p-sc-caption" data-part="body" data-group="end">
          <FitLine text={block.caption} group />
        </div>
      ) : null}
    </>
  );
}

/** 縦向きの、ふきだしの上下の余白（合わせて） */
const PAD_T = 62;

/** 縦向きの ④ の面の集中線: 上下と左右のふちに、同じ間かくで立つ細い三角。横に長い面なので、1 点からの放射にはしない（はしで太いかたまりになる） */
function edgeLines(q: readonly [Pt, Pt, Pt, Pt], c: Pt): string {
  let d = '';
  for (let e = 0; e < 4; e += 1) {
    const [a, b] = [q[e], q[(e + 1) % 4]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.round(len / 34);
    for (let i = 0; i < n; i += 1) {
      const t = (i + 0.5 + 0.3 * Math.sin(i * 2.7 + e)) / n;
      const p: Pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const g: Pt = [p[0] + (c[0] - p[0]) * 0.22, c[1]];
      const m = Math.hypot(g[0] - p[0], g[1] - p[1]) || 1;
      const reach = Math.min(34 + 58 * Math.abs(Math.sin(i * 1.9 + e)), m * 0.8);
      const half = (4 + 5 * Math.abs(Math.sin(i * 3.3))) / len;
      d += poly([
        [p[0] - (b[0] - a[0]) * half, p[1] - (b[1] - a[1]) * half],
        [p[0] + (b[0] - a[0]) * half, p[1] + (b[1] - a[1]) * half],
        [p[0] + ((g[0] - p[0]) / m) * reach, p[1] + ((g[1] - p[1]) / m) * reach],
      ]);
    }
  }
  return d;
}

/** 縦向きの ①②③ のコマ。番号と名前 → 台詞 → 具体。right = ふきだしを右へ寄せる ／ tight = 高さが足りない */
function Panel({ k, r, look, right, tight }: { tight: boolean; k: SceneKind; r: Rect; look: SceneLook; right: boolean }) {
  return (
    <In g={`kinds/${k.id}`}>
      <Box id={k.id} r={r} cls={`p-sc-kpanel${tight ? ' p-sc-kpanel-s' : ''}`} part="card" tone={k.tone}>
        <div class="p-sc-khead">
          <No n={k.no} />
          <Lines cls="p-sc-kname" lines={k.name} read />
        </div>
        <div class={`p-sc-kbubrow${right ? ' p-sc-kbubrow-r' : ''}`}>
          <Bubble v={k.voice} look={look} padY={PAD_T} tail={(bw) => [[bw * 0.74, 10], [bw * 0.82, 14], [bw * 0.88, -50]]} />
        </div>
        <Lines cls="p-sc-kthings" lines={k.things} read />
      </Box>
    </In>
  );
}

function Tate({ block, look, w, h }: CompProps) {
  const { design } = useContext(Ctx)!;
  const has = (id: PlaceId) => !!design.slots?.[`place:${id}`];
  const outer = block.kinds.filter((k) => k.tone !== 'accent');
  const one = block.kinds.find((k) => k.tone === 'accent');
  const sayAll = block.says.find((s) => s.tone !== 'accent');
  const sayOne = block.says.find((s) => s.tone === 'accent');
  const place = (id: string) => block.places.find((p) => p.id === id);
  const cell = (id: string) => block.flow?.cells.find((c) => c.place === id);
  const [self, screen, beyond] = [place('self'), place('screen'), place('beyond')];
  const zone = block.zones[0];
  const noteOut = block.notes.find((n) => n.place !== 'beyond');
  const noteIn = block.notes.find((n) => n.place === 'beyond');
  const len = (l: readonly unknown[] | undefined) => l?.length ?? 0;
  const vl = (n: SceneNote) => n.voices.reduce((m, v) => m + v.lines.length, 0);
  const T = TYPE.scene;

  // ── 高さ。行の数から要る高さを出し、残りを導入（絵の大きさ）にあてる。文を直して行がふえたら、絵がちぢむ
  const G = 20;
  const capH = 54; // 図の説明 1 行と、その下の少しの空き
  const bandH = sayAll ? Math.max(len(sayAll.lines) > 1 ? 24 + len(sayAll.lines) * 70 : 128, 20 + len(sayAll.voice?.lines) * 66) : 0;
  const outH = noteOut ? 8 + Math.max(T.tag[1] + len(noteOut.head) * T.noteHead[1], noteOut.lines.length * T.noteLines[1] + Math.max(0, ...noteOut.voices.map((v) => v.lines.length)) * T.noteVoice[1]) : 0;
  const bub = (n: number) => n * VOICE_LH + PAD_T;
  const panH = Math.max(...outer.map((k) => 48 + Math.max(92, len(k.name) * 54) + 16 + bub(k.voice.lines.length) + 10 + len(k.things) * T.kindThings[1]));
  const oneNeed = one ? 36 + Math.max(150, len(one.name) * 70, bub(one.voice.lines.length) + 14, len(one.things) * 54) : 0;
  const sayNeed = sayOne ? 26 + len(sayOne.lines) * (len(sayOne.lines) > 1 ? 84 : 126) + len(sayOne.voice?.lines) * 60 : 0;
  const inNeed = noteIn ? 24 + (noteIn.tag ? T.tag[1] : 0) + len(noteIn.head) * T.noteHead[1] + noteIn.lines.length * T.noteLines[1] + vl(noteIn) * T.noteVoice[1] : 0;
  const lowH = Math.max(sayNeed, inNeed);
  const zoneH = oneNeed + 14 + lowH;
  const rest = h - capH - zoneH - 13 - outH - 9 - bandH - G - (G + 16);
  const inCell = (id: string) => len(cell(id)?.head) * 60 + len(cell(id)?.lines) * 50 + len(cell(id)?.voice?.lines) * T.cellVoice[1];
  const introH = Math.max(150, 14 + Math.max(inCell('self'), inCell('screen')), rest - panH);
  const py = introH + G + 16;
  const ph = rest - introH;
  const bandY = py + ph + G;
  const outY = bandY + bandH + 9;
  const zy = outY + outH + 13;
  const lowY = zy + oneNeed + 14;
  const zb = zy + zoneH;

  // ── 横の割り。1 つめの境目が「1 つめ｜2 つめの場所」。導入の札と、その下のコマが同じ列にそろう
  const c1 = (y: number) => 1072 - (46 * y) / bandY;
  const c2 = (y: number) => 2030 + (50 * (y - py)) / ph;
  const panes: readonly (readonly [Pt, Pt, Pt, Pt])[] = [
    [[0, py], [c1(py) - 17, py + 10], [c1(py + ph) - 17, py + ph], [0, py + ph - 8]],
    [[c1(py) + 17, py + 10], [c2(py) - 13, py], [c2(py + ph) - 13, py + ph - 8], [c1(py + ph) + 17, py + ph]],
    [[c2(py) + 13, py], [w, py + 12], [w, py + ph], [c2(py + ph) + 13, py + ph - 8]],
  ];
  const lefts = [0, c1(py) + 17, c2(py + ph) + 13];
  const rights = [c1(py + ph) - 17, c2(py) - 13, w];
  // 場所の札（濃い面）の右はし
  const p1 = has('self') ? 238 : 330;
  const p2 = c1(0) + 17 + (has('screen') ? 520 : 620);
  const intro = (a: (y: number) => number, b: (y: number) => number): readonly [Pt, Pt, Pt, Pt] => [[a(0), 0], [b(0), 0], [b(introH), introH], [a(introH), introH]];
  const x2 = c1(0) + 17;
  const artI = introH - 14;

  // ── 大ゴマ。左 = 流れの終わり（淡い面）、右 = ④（濃い面）、右下 = ひとことと注
  const zc = (y: number) => 812 - (52 * (y - zy)) / zoneH;
  const nx = (y: number) => 2262 - (26 * (y - lowY)) / Math.max(1, lowH);
  const lowW = noteIn ? nx(zb) - 16 : w;
  const four: readonly [Pt, Pt, Pt, Pt] = [[zc(zy), zy], [w, zy], [w, zy + oneNeed - 6], [zc(zy + oneNeed), zy + oneNeed + 4]];
  const low: readonly [Pt, Pt, Pt, Pt] = [[zc(lowY), lowY + 4], [noteIn ? nx(lowY) - 16 : w, lowY - 2], [lowW, zb], [zc(zb), zb]];
  const zoneQ: readonly [Pt, Pt, Pt, Pt] = [[0, zy], [w, zy], [w, zb], [0, zb]];
  const tagH = 92;
  const cellH = 24 + len(cell('beyond')?.head) * 76 + len(cell('beyond')?.lines) * 47 + len(cell('beyond')?.voice?.lines) * 54;
  const midH = zoneH - tagH - cellH - 10;

  return (
    <>
      <svg class="p-sc-kpage" aria-hidden="true" width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
        <path class="p-sc-kintro" d={poly(intro(() => 0, (y) => c1(y) - 17))} />
        <path class="p-sc-kintro" d={poly(intro((y) => c1(y) + 17, () => w))} />
        <path class="p-sc-kplate" d={poly([[0, 0], [p1 + 14, 0], [p1 - 14, introH], [0, introH]])} />
        <path class="p-sc-kplate" d={poly([[x2, 0], [p2 + 14, 0], [p2 - 14, introH], [c1(introH) + 17, introH]])} />
        {outer.map((k, i) => (
          <path class="p-sc-kpan" key={k.id} d={poly(panes[i] ?? panes[2])} />
        ))}
        <path class="p-sc-kban-f" d={poly([[0, bandY], [w, bandY], [w, bandY + bandH], [0, bandY + bandH]])} />
        <path class="p-sc-kzone" d={poly(zoneQ)} />
        <path class="p-sc-kfour" d={poly(four)} />
        <path class="p-sc-krays" d={edgeLines(four, [2030, zy + oneNeed / 2])} />
        <path class="p-sc-kban-o" d={poly(low)} />
        <path class="p-sc-kgut" d={poly([[zc(zy) - 7, zy], [zc(zy) + 7, zy], [zc(zb) + 7, zb], [zc(zb) - 7, zb]])} />
        <path class="p-sc-kzone-l" d={poly(zoneQ)} />
      </svg>

      {/* 導入: 場所の札・絵・流れ */}
      {self ? (
        <Abs x={0} y={0} w={p1} h={introH} cls={`p-sc-kplace p-sc-kplace-t${has('self') ? '' : ' p-sc-kplace-tb'}`} part="place" g="places">
          <Lines cls="p-sc-pname" lines={self.name} />
          <Lines cls="p-sc-psub" lines={self.sub} />
        </Abs>
      ) : null}
      {self?.art ? <In g="places"><ArtSpot id="self" r={has('self') ? { x: p1 + 22, y: 7, w: artI, h: artI } : { x: c1(0) - 122, y: 8, w: 94, h: 94 }} /></In> : null}
      {cell('self') ? (
        <In g="flow"><Box id="cell-self" r={{ x: p1 + (has('self') ? 22 + artI + 18 : 40), y: 4, w: c1(introH) - 17 - (p1 + (has('self') ? 40 + artI : 40)) - 12, h: introH - 8 }} cls={`p-sc-kcell p-sc-kcell-t${has('self') ? '' : ' p-sc-kcell-big'}`} part="relation">
          <Lines cls="p-sc-chead" lines={cell('self')!.head} read />
          <Lines cls="p-sc-clines" lines={cell('self')!.lines} read />
          <Voice v={cell('self')!.voice} cls="p-sc-cvoice" />
        </Box></In>
      ) : null}
      {screen ? (
        <Abs x={x2} y={0} w={p2 - x2} h={introH} cls={`p-sc-kplace p-sc-kplace-t${has('screen') ? '' : ' p-sc-kplace-tb'}`} part="place" g="places">
          <Lines cls="p-sc-pname" lines={screen.name} />
          <Lines cls="p-sc-psub" lines={screen.sub} />
        </Abs>
      ) : null}
      {screen?.art ? <In g="places"><ArtSpot id="screen" r={has('screen') ? { x: p2 + 34, y: 7, w: artI, h: artI } : { x: w - 130, y: 60, w: 110, h: 110 }} /></In> : null}
      {cell('screen') ? (
        <In g="flow"><Box id="cell-screen" r={{ x: p2 + (has('screen') ? 34 + artI + 26 : 60), y: 4, w: w - p2 - (has('screen') ? 60 + artI : 60) - 24, h: introH - 8 }} cls={`p-sc-kcell p-sc-kcell-t${has('screen') ? '' : ' p-sc-kcell-big'}`} part="relation">
          <Lines cls="p-sc-chead" lines={cell('screen')!.head} read />
          <Lines cls="p-sc-clines" lines={cell('screen')!.lines} read />
          <Voice v={cell('screen')!.voice} cls="p-sc-cvoice" />
        </Box></In>
      ) : null}
      {block.flow?.label ? (
        <Abs x={p1 + 40} y={-20} cls="p-sc-kftag" g="flow">
          <Tag text={block.flow.label} cls="" />
        </Abs>
      ) : null}

      {/* ①②③ */}
      {outer.map((k, i) => (
        <Panel key={k.id} k={k} look={look} right={i % 2 === 0} tight={ph < panH - 1} r={{ x: lefts[i] ?? 0, y: py, w: (rights[i] ?? w) - (lefts[i] ?? 0), h: ph }} />
      ))}
      {block.labels[0] ? (
        <Abs x={40} y={py - 21} cls="p-sc-kltag" g="tags">
          <Tag text={block.labels[0].text} cls="" />
        </Abs>
      ) : null}
      {sayAll ? <Banner s={sayAll} side="all" r={{ x: 0, y: bandY, w, h: bandH }} /> : null}
      {block.labels[1] ? (
        <Abs x={40} y={bandY - 28} cls="p-sc-kltag" g="tags">
          <Tag text={block.labels[1].text} cls="" />
        </Abs>
      ) : null}
      {noteOut ? (
        <In g={`notes/${noteOut.id}`}><Box id={noteOut.id} r={{ x: 0, y: outY, w, h: outH }} cls="p-sc-knote p-sc-knote-w" part="card">
          <div class="p-sc-knote-h">
            {noteOut.tag ? <Tag text={noteOut.tag} cls="p-sc-ntag" /> : null}
            <Lines cls="p-sc-nhead" lines={noteOut.head} read />
          </div>
          <div class="p-sc-knote-b">
            <Lines cls="p-sc-nlines" lines={noteOut.lines} read />
            {noteOut.voices.length ? (
              <div class="p-sc-nvoices">
                {noteOut.voices.map((v, i) => (
                  <Voice key={i} v={v} cls="p-sc-nvoice" />
                ))}
              </div>
            ) : null}
          </div>
        </Box></In>
      ) : null}

      {/* 大ゴマ */}
      {zone?.label ? (
        <Abs x={0} y={zy} cls="p-sc-kztag" part="label" g="tags">
          <ZoneName text={zone.label} />
        </Abs>
      ) : null}
      {beyond?.art ? <In g="places"><ArtSpot id="beyond" r={has('beyond') ? { x: 26, y: zy + tagH + 6 + Math.max(0, midH - 250) / 2, w: Math.min(250, midH), h: Math.min(250, midH) } : { x: 668, y: zy + 12, w: 104, h: 104 }} /></In> : null}
      {beyond ? (
        <Abs x={has('beyond') ? 298 : 34} y={zy + tagH} w={has('beyond') ? 470 : 720} h={midH} cls={`p-sc-kplace p-sc-kplace-z${has('beyond') ? '' : ' p-sc-kplace-zb'}`} part="place" g="places">
          <Lines cls="p-sc-pname" lines={beyond.name} />
          <Lines cls="p-sc-psub" lines={beyond.sub} />
        </Abs>
      ) : null}
      {cell('beyond') ? (
        <In g="flow"><Box id="cell-beyond" r={{ x: 34, y: zb - cellH - 4, w: zc(zb) - 34 - 16, h: cellH }} cls="p-sc-kcell p-sc-kcell-one" part="relation" tone={cell('beyond')!.headTone}>
          <Lines cls="p-sc-chead" lines={cell('beyond')!.head} read />
          <Lines cls="p-sc-clines" lines={cell('beyond')!.lines} read />
          <Voice v={cell('beyond')!.voice} cls="p-sc-cvoice" />
        </Box></In>
      ) : null}
      {block.flow?.steps.map((s, i) => (
        <Abs key={i} x={i === 0 ? c1(0) - (has('self') ? 138 : 236) : w - 150} y={12} cls={`p-sc-step${i === 0 ? '' : ' p-sc-step-down'}`} part="relation" g="flow">
          <span class="p-sc-step-t">
            <R text={s.label} />
          </span>
          <StepArrow look={look} />
        </Abs>
      ))}
      {one ? (
        <In g={`kinds/${one.id}`}><Box id={one.id} r={{ x: zc(zy) + 10, y: zy, w: w - zc(zy) - 10, h: oneNeed }} cls="p-sc-kone p-sc-kone-t" part="card" tone={one.tone}>
          <div class="p-sc-khead">
            <No n={one.no} />
            <Lines cls="p-sc-kname" lines={one.name} read />
          </div>
          <Bubble v={one.voice} look={look} padY={PAD_T} tail={(_, bh) => [[30, bh * 0.4], [28, bh * 0.62], [-44, bh * 0.3]]} />
          <Lines cls="p-sc-kthings" lines={one.things} read />
        </Box></In>
      ) : null}
      {sayOne ? <Banner s={sayOne} side="one" r={{ x: zc(lowY) + 6, y: lowY, w: lowW - zc(lowY) - 6, h: lowH }} /> : null}
      {noteIn ? <Note n={noteIn} r={{ x: nx(lowY) + 8, y: lowY + 2, w: w - nx(lowY) - 20, h: lowH - 6 }} /> : null}

      {block.caption ? (
        <div class="p-sc-caption" data-part="body" data-group="end">
          <FitLine text={block.caption} group />
        </div>
      ) : null}
    </>
  );
}
