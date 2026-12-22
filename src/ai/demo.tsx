/**
 * 「ことばでたのむ」の確認ページ（demo/ai.html）。見た目は最低限。
 *   #r=… が無ければ単機モードの部屋を作る（このページが進行役）。
 *   ?as=<uid>   この uid で入る（同じブラウザでメンバーのふりをする。e2e 用）
 *   ?spy=1      外へは出さず、練習用の役を「外の役」として差しこみ、送った中身を覚える（e2e 用。鍵の欄には何か入れる）
 *   &kinari=1   （spy といっしょに）読みとり役の返事の案の名前を「生成りと藍」「AIの青」に書きかえる（画面の文字の安全弁の確かめ用）
 *   &gate=film|dirty|empty|clipped（spy といっしょに）描き役の返す絵を、門番の確かめ用の絵（testing.ts の gatePicture）に替える
 * ポスターを描いて測る道具（probe）は本物を使う。描いた絵と測った値を覚える（e2e 用）。
 * e2e のために window.__aiDemo（store / helper / probe / state() / sent / renders / gates / loadOtherPack()）を置く。
 * gates = 門番が測った値（描いた 1 枚ごと。ふちの透明度の平均・不透明な点の割合・判定）。
 */
import { h, render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { AiCard, AiTarget, HelperHost, SelfTestReport } from '../contracts/ai.ts';
import { SLOT_IDS } from '../contracts/design.ts';
import { PART_NAMES, POSTER_PARTS } from '../contracts/poster.ts';
import type { PosterAssets, PosterPart } from '../contracts/poster.ts';
import type { ContentPack } from '../contracts/content.ts';
import type { DesignState } from '../contracts/design.ts';
import { Poster, createPosterProbe } from '../poster/index.ts';
import type { PosterProbeEx } from '../poster/index.ts';
import { newRoomId } from '../contracts/room.ts';
import type { RoomLink } from '../contracts/store.ts';
import { cutout } from '../cutout/index.ts';
import { fontStack } from '../poster/fonts.ts';
import { getUid } from '../store/identity.ts';
import { formatLink, parseLink } from '../store/link.ts';
import { createAdapter, defaultDesign, openRoom } from '../store/room.ts';
import type { RoomStoreX } from '../store/room.ts';
import { createHelperHost } from './index.ts';
import { createMockFetch } from './mock.ts';
import { gatePicture, painterOk } from './testing.ts';
import type { GateInfo } from './work.ts';

const q = new URLSearchParams(location.search);
let link: RoomLink | null = parseLink(location.hash);
let create = false;
if (!link) {
  link = { roomId: newRoomId(), firebase: null, key: null, mode: null };
  history.replaceState(null, '', `${location.pathname}${location.search}#${formatLink(link)}`);
  create = true;
}
const asUid = q.get('as');
const uid = asUid && /^[a-z][a-z0-9]{15}$/.test(asUid) ? asUid : getUid();
const store: RoomStoreX = openRoom({ adapter: createAdapter(link), roomId: link.roomId, uid, create: create ? { design: defaultDesign() } : undefined });

// ───── 送った中身・描いた絵を覚える（確かめ用） ─────
interface Sent {
  url: string;
  body: string;
}
interface Rendered {
  themeId: string;
  typeScale: number;
  overflowY: number | null;
  png: string | null;
}
const sent: Sent[] = [];
const renders: Rendered[] = [];
const blobUrl = (b: Blob): Promise<string> =>
  new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => resolve('');
    r.readAsDataURL(b);
  });
const realProbe: PosterProbeEx = createPosterProbe();
const probe: PosterProbeEx = {
  ...realProbe,
  async render(design, opts) {
    const out = await realProbe.render(design, opts);
    renders.push({
      themeId: design.theme.id,
      typeScale: design.type.scale,
      overflowY: out.metrics?.overflowY ?? null,
      png: out.png ? await blobUrl(out.png) : null,
    });
    if (renders.length > 60) renders.splice(0, renders.length - 60);
    return out;
  },
};
const spyFetch: typeof fetch | undefined =
  q.get('spy') === '1'
    ? (() => {
        const mock = createMockFetch({ speed: 0.3 });
        return (input: RequestInfo | URL, init?: RequestInit) => {
          const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
          sent.push({ url, body: typeof init?.body === 'string' ? init.body : '' });
          // 門番の確かめ: 描き役（画像の呼び出し）の返事だけ、決まった形の絵に替える（つながりの確かめ・読みとり役はそのまま）
          const gate = q.get('gate');
          if (gate && url.includes('openai') && init?.method === 'POST' && /image_generation/.test(typeof init.body === 'string' ? init.body : '')) {
            const kind = (['film', 'dirty', 'empty', 'clipped', 'clean'] as const).find((k) => k === gate) ?? 'clean';
            return mock(input, init).then(async () => painterOk(await gatePicture(kind)));
          }
          if (q.get('kinari') !== '1' || !url.includes('anthropic')) return mock(input, init);
          // 案の名前に、画面に出してはいけない字が入った返事を作る（読みとり役が台本を守らなかったとき）
          return mock(input, init).then(async (res) => {
            try {
              const json = (await res.clone().json()) as { content?: { type: string; text?: string }[] };
              const block = json.content?.find((b) => b.type === 'text');
              const plan = block?.text ? (JSON.parse(block.text) as { themes?: { label: string; hint: string }[] }) : null;
              if (!block || !plan?.themes?.length) return res;
              plan.themes[0]!.label = '生成りと藍';
              plan.themes[0]!.hint = '生成りの地で、やわらかく';
              if (plan.themes[1]) plan.themes[1].label = 'AIの青';
              block.text = JSON.stringify(plan);
              return new Response(JSON.stringify(json), { status: res.status, headers: { 'content-type': 'application/json' } });
            } catch {
              return res;
            }
          });
        };
      })()
    : undefined;
const gates: GateInfo[] = [];
const helper: HelperHost = createHelperHost({ store, cutout, probe, fetch: spyFetch, onGate: (g) => void gates.push(g) });

/** ほかの画面が内容包を読みこんで使っている状態を作る（確かめ用）: 見えるところに描き、測る */
async function loadOtherPack(pack: ContentPack): Promise<{ shown: boolean; measured: boolean }> {
  let el = document.getElementById('other-pack');
  if (!el) {
    el = document.createElement('div');
    el.id = 'other-pack';
    el.style.cssText = 'width:449px;height:318px;overflow:hidden;border:1px solid #ccc;margin:12px 0;';
    const inner = document.createElement('div');
    inner.style.cssText = 'transform:scale(0.1);transform-origin:0 0;';
    el.appendChild(inner);
    document.body.appendChild(el);
  }
  const assets: PosterAssets = { src: () => null, meta: () => null };
  const design: DesignState = store.design.peek();
  render(h(Poster, { pack, design, assets, mode: 'screen' }), el.firstElementChild as HTMLElement);
  const m = await realProbe.render(design, { pack });
  await realProbe.fitTypeScale(design, pack);
  return { shown: (el.textContent ?? '').length > 0, measured: !!m.metrics };
}

void store.join({ name: asUid ? 'メンバー' : '進行役', avatar: asUid ? 'ebi' : 'maguro', device: 'pc' });
helper.start();

function state() {
  return {
    uid,
    isHost: store.isHost.value,
    helper: helper.state.value,
    helperAlive: store.helperAlive.value,
    requests: store.requests.value.map((r) => ({ id: r.id, text: r.text, target: r.target, status: r.status, note: r.note ?? null, error: r.error ?? null })),
    options: Object.fromEntries(
      Object.entries(store.options.value).map(([k, o]) => [k, { say: o.say, refused: !!o.refused, cards: o.cards.map((c) => ({ ...c })) }]),
    ),
    assets: store.assets.value.map((a) => ({ id: a.id, label: a.label, reqId: a.reqId ?? null, w: a.w, h: a.h })),
    artStyle: store.artStyle.value,
  };
}

declare global {
  interface Window {
    __aiDemo: {
      store: RoomStoreX;
      helper: HelperHost;
      probe: PosterProbeEx;
      state: typeof state;
      sent: Sent[];
      renders: Rendered[];
      gates: GateInfo[];
      loadOtherPack: typeof loadOtherPack;
    };
  }
}
window.__aiDemo = { store, helper, probe: realProbe, state, sent, renders, gates, loadOtherPack };

const TARGETS: { id: AiTarget; name: string }[] = [
  { id: 'theme', name: 'ふんいき' },
  { id: 'sticker', name: '絵（自由に置く）' },
  ...SLOT_IDS.map((s) => ({ id: s as AiTarget, name: `絵: ${s}` })),
];

const STATE_NAME = { off: '止めている', 'needs-keys': '鍵がない', ready: '待っている', busy: '進めている', error: 'つながらない' } as const;

function Settings() {
  const s = helper.settings.value;
  const [a, setA] = useState(s.anthropicKey);
  const [o, setO] = useState(s.openaiKey);
  const [report, setReport] = useState<SelfTestReport | null>(null);
  const [testing, setTesting] = useState(false);
  const item = (name: string, r: SelfTestReport['reader'] | undefined) =>
    r && (
      <div data-k={`test-${name}`} class={r.ok ? 'ok' : 'ng'}>
        {name}: {r.ok ? 'つながった' : r.detail} （{r.ms} ms）
      </div>
    );
  return (
    <section>
      <h2>進行役の設定（この端末の中だけ）</h2>
      <div class="row">
        <div>
          <label for="ak">読みとり役の鍵（console.anthropic.com の鍵）</label>
          <input id="ak" data-k="anthropicKey" type="password" autocomplete="off" value={a} onInput={(e) => setA((e.target as HTMLInputElement).value)} />
        </div>
        <div>
          <label for="ok">描き役の鍵（platform.openai.com の鍵）</label>
          <input id="ok" data-k="openaiKey" type="password" autocomplete="off" value={o} onInput={(e) => setO((e.target as HTMLInputElement).value)} />
        </div>
      </div>
      <p class="muted">練習のときは、どちらにも mock と入れる（外へは出ない）。</p>
      <div class="row">
        <button data-act="save" class="main" onClick={() => helper.saveSettings({ anthropicKey: a, openaiKey: o })}>
          のこす
        </button>
        <button
          data-act="selftest"
          disabled={testing}
          onClick={async () => {
            setTesting(true);
            try {
              setReport(await helper.selfTest());
            } finally {
              setTesting(false);
            }
          }}
        >
          {testing ? '確かめている…' : 'つながるか確かめる'}
        </button>
        <button data-act="start" onClick={() => helper.start()}>
          受けつける
        </button>
        <button data-act="stop" onClick={() => helper.stop()}>
          止める
        </button>
        <span data-k="helper-state">いま: {STATE_NAME[helper.state.value]}</span>
      </div>
      {report && (
        <div>
          {item('読みとり役', report.reader)}
          {item('描き役', report.painter)}
        </div>
      )}
    </section>
  );
}

function Ask() {
  const [text, setText] = useState('');
  const [target, setTarget] = useState<AiTarget>('theme');
  const [part, setPart] = useState<PosterPart | ''>('');
  const [asset, setAsset] = useState('');
  const send = () => {
    const about: { part?: PosterPart; assetId?: string } = {};
    if (part) about.part = part;
    if (asset) about.assetId = asset;
    store.request(text, target, Object.keys(about).length ? { about } : undefined);
    setText('');
  };
  return (
    <section>
      <h2>ことばでたのむ</h2>
      <p class="muted">ことばで書くと、案が 3 つ出る。何も書かずにたのむと、いまの形をよくする案が出る。</p>
      <div class="row">
        <div style="flex-basis: 320px">
          <label for="text">たのみごと</label>
          <input
            id="text"
            data-k="text"
            type="text"
            maxLength={200}
            value={text}
            placeholder="もっとあったかい感じ / まぐろの絵がほしい"
            onInput={(e) => setText((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.isComposing) send();
            }}
          />
        </div>
        <div>
          <label for="target">なにについて</label>
          <select id="target" data-k="target" value={target} onChange={(e) => setTarget((e.target as HTMLSelectElement).value as AiTarget)}>
            {TARGETS.map((t) => (
              <option value={t.id}>{t.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label for="part">指さした部分（任意）</label>
          <select id="part" data-k="part" value={part} onChange={(e) => setPart((e.target as HTMLSelectElement).value as PosterPart | '')}>
            <option value="">なし</option>
            {POSTER_PARTS.map((p) => (
              <option value={p}>{PART_NAMES[p]}</option>
            ))}
          </select>
        </div>
        <div>
          <label for="asset">引きもどした絵（任意）</label>
          <select id="asset" data-k="asset" value={asset} onChange={(e) => setAsset((e.target as HTMLSelectElement).value)}>
            <option value="">なし</option>
            {store.assets.value.map((a) => (
              <option value={a.id}>{a.label}</option>
            ))}
          </select>
        </div>
        <button data-act="ask" class="main" onClick={send}>
          たのむ
        </button>
      </div>
    </section>
  );
}

function ThemeCard({ card }: { card: Extract<AiCard, { kind: 'theme' }> }) {
  const t = card.tokens;
  const p = t.palette;
  return (
    <div class="tcard" data-card="theme">
      <div class="paper" style={{ background: p.paper, color: p.ink, border: `0 solid ${p.line}` }}>
        <div style={{ fontFamily: fontStack(t.fonts.title), fontWeight: t.titleWeight, fontSize: '20px', lineHeight: 1.2 }}>すしの題目</div>
        <div style={{ fontFamily: fontStack(t.fonts.heading), fontSize: '13px', fontWeight: 700, color: p.ink, background: t.heading === 'band' ? p.accent : 'transparent', display: 'inline-block', padding: '0 4px', borderBottom: t.heading === 'underline' ? `2px solid ${p.accent}` : 'none' }}>
          見出し
        </div>
        <div style={{ fontFamily: fontStack(t.fonts.body), fontSize: '11px' }}>
          本文の字。<span style={{ fontFamily: fontStack(t.fonts.voice), background: p.mark }}>「語り」</span>
        </div>
        <div class="sw">
          {(['paper', 'ink', 'accent', 'mark', 'soft', 'line'] as const).map((k) => (
            <span title={k} style={{ background: p[k] }} />
          ))}
          {(['A', 'B', 'C'] as const).map((k) => (
            <span title={k} style={{ background: t.participants[k], borderRadius: '3px' }} />
          ))}
        </div>
      </div>
      <div class="meta">
        <b>{card.label}</b> {card.hint && <span class="muted">— {card.hint}</span>}
        <div class="muted">
          {t.fonts.title} / {t.fonts.body} ・ {t.heading} ・ {t.voice}
          {card.typeScale !== undefined && ` ・ 文字 ×${card.typeScale}`}
          {card.figureMaxScale !== undefined && ` ・ 図 ×${card.figureMaxScale}`}
        </div>
        <button data-act="apply" onClick={() => store.applyLook({ theme: t, typeScale: card.typeScale, figureMaxScale: card.figureMaxScale }, card.label)}>
          みんなに当てる
        </button>
      </div>
    </div>
  );
}

function ImageCard({ card }: { card: Extract<AiCard, { kind: 'image' }> }) {
  const src = store.assetSrc(card.assetId).value;
  const paper = store.design.value.theme.palette.paper;
  return (
    <div class="icard" data-card="image">
      <div class="pair">
        <div style={{ background: paper }}>{src && <img src={src} alt={card.label} />}</div>
        <div style={{ background: '#14213d' }}>{src && <img src={src} alt="" />}</div>
      </div>
      <div class="meta">
        <b>{card.label}</b> {card.style && <span class="muted">{card.style.label}</span>}
        <div>
          <button
            data-act="use-style"
            onClick={() => card.style && store.setArtStyle({ label: card.style.label, promptEn: card.style.promptEn, anchorAssetId: card.assetId })}
          >
            この絵にそろえる
          </button>
        </div>
      </div>
    </div>
  );
}

function Requests() {
  const reqs = store.requests.value;
  const opts = store.options.value;
  return (
    <section>
      <h2>たのみごと</h2>
      {reqs.length === 0 && <p class="muted">まだない</p>}
      {reqs.map((r) => {
        const o = opts[r.id];
        return (
          <div class="req" data-req={r.id} data-status={r.status}>
            <span class={`badge ${r.status}`}>{r.status}</span>
            <b>{r.text || 'おまかせ'}</b> <span class="muted">（{TARGETS.find((t) => t.id === r.target)?.name ?? r.target}）</span>{' '}
            {r.status === 'working' && r.note && <span data-k="note">{r.note}</span>}
            {r.status === 'error' && <span class="ng">{r.error}</span>}
            {o && (
              <div>
                <div class="say">{o.say}</div>
                <div class="cards">
                  {o.cards.map((c, i) =>
                    c.kind === 'theme' ? (
                      <ThemeCard card={c} />
                    ) : c.kind === 'image' ? (
                      <ImageCard card={c} />
                    ) : c.kind === 'arrange' ? (
                      <div data-card="arrange">{c.label}{c.hint && <span class="muted"> — {c.hint}</span>}</div>
                    ) : (
                      <button data-card="choice" onClick={() => store.request(c.followText, r.target, { follow: { reqId: r.id, card: i } })}>
                        {c.label}
                        {c.hint && <span class="muted"> — {c.hint}</span>}
                      </button>
                    ),
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}

function App() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 2000);
    return () => clearInterval(t);
  }, []);
  return (
    <div>
      <h1>ことばでたのむ</h1>
      <p class="muted">
        部屋 {link!.roomId}（単機）・{store.isHost.value ? '進行役' : 'メンバー'}・受けつけ {store.helperAlive.value ? 'あり' : 'なし'}
      </p>
      {store.isHost.value && <Settings />}
      <Ask />
      <Requests />
    </div>
  );
}

render(<App />, document.getElementById('app')!);
