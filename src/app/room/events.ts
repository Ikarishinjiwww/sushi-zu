/**
 * 部屋で起きたことを、お知らせとお祝いにする。
 * - ほかの人が変えた → 「〇〇が △△」を 1 行で 4 秒（〔もどす〕は付けない。人の変更をうっかり消させない。もどすのは上のバー）
 * - 自分が変えた → 知らせない（自分で分かっている）。ただし、みんなに当てた（ふんいき・ならべ方・題目・案・
 *   のこした形にもどす・読みこむ）ときだけ「みんなに当てた 〔もどす〕」を 6 秒。その履歴がいちばん新しくなくなったら消える
 * - ミッションが変わった → 新しいミッションと目当て
 * - 鍵がかかった・あいた
 * - 進行役が題目を決めた・だれかがのこした → お祝い（1 回だけ。読みこみ直しても、もう一度は出さない）
 */
import { effect, signal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import type { HistoryEntry, Snapshot, SushiAvatar } from '../../contracts/room.ts';
import { HISTORY_KEEP, MISSIONS } from '../../contracts/room.ts';
import type { AppContextX } from '../context.ts';
import { readJson, writeLocal } from '../boot.ts';
import { historyLabel, snapshotName } from './legacy.ts';
import { undoFailText, undoMine } from './undoMark.ts';
import { isQuietArt } from '../../store/artLabel.ts';
import { packFor } from '../../content/orientation.ts';

export interface CelebrationEvent {
  key: string;
  kind: 'decided' | 'saved';
  text?: string;
  /** 題目は、内容包の改行どおりに分けて出す */
  lines?: string[];
  kicker?: string;
  note?: string;
}

/** いま出ているお祝い（部屋の画面とスマホの画面の両方が見る） */
export const celebration = signal<CelebrationEvent | null>(null);

/**
 * 全員に反映されたできごとの数（舞台が、ポスターを 250ms でうつり変わらせる合図）。
 * 自分の「全員に反映」と、ほかの人の名前のある大きな変更（スタイル「…」・レイアウト「…」・タイトル・復元）で増える。
 */
export const sweepTick = signal(0);

/** ホストの「完成にする」が書く保存の名前（仕上げのパネルと同じ） */
export const FINISH_NAME = '完成';

/** これより前に起きたことは、知らせない（あとから入った人に昔のことを並べない） */
export const FRESH_MS = 20_000;

/** ホストがタイトルを決めたときの自動保存の名前（全員の画面がこれを見てお祝いする）。
 *  12/22 より前のルームには「題目「…」」の名前で残っているので、読むときは両方に当たる形にする */
export const decidedName = (label: string) => `タイトル「${label}」`;
export const DECIDED_RE = /^(?:題目|タイトル)「(.+)」$/;
const SEEN_KEEP = 120;

function seenKey(roomId: string, uid: string) {
  return `seen:${roomId}:${uid}`;
}

function loadSeen(roomId: string, uid: string): Set<string> {
  const v = readJson(seenKey(roomId, uid));
  return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(-SEEN_KEEP) : []);
}

function saveSeen(roomId: string, uid: string, seen: Set<string>) {
  writeLocal(seenKey(roomId, uid), JSON.stringify([...seen].slice(-SEEN_KEEP)));
}

export function useRoomEvents(ctx: AppContextX): void {
  useEffect(() => watchRoomEvents(ctx), [ctx]);
}

/** 部屋で起きたことの見はりを始める。止める関数を返す（useRoomEvents の中身。テストから直に呼べる） */
export function watchRoomEvents(ctx: AppContextX): () => void {
  {
    const { store } = ctx;
    const seen = loadSeen(store.roomId, store.uid);
    const fresh = (at: number) => {
      try {
        return Math.abs(store.now() - at) < FRESH_MS;
      } catch {
        return false;
      }
    };
    const who = (uid: string): { kind: SushiAvatar; name: string } | undefined => {
      const m = store.members.peek().find((x) => x.uid === uid);
      return m ? { kind: m.avatar, name: m.name } : undefined;
    };
    const persist = () => saveSeen(store.roomId, store.uid, seen);

    const titleVariantOf = (label: string) => {
      const vs = packFor(ctx.packs.pack.peek(), store.design.peek().orientation).blocks.title.variants;
      return vs.find((x) => x.label === label) ?? vs.find((x) => x.id === store.design.peek().titleVariant) ?? null;
    };
    const titleText = (label: string): string => {
      const v = titleVariantOf(label);
      if (!v) return label;
      const t = v.h1.join('').trim();
      return t || v.label;
    };

    /** 履歴 id ごとに、何回知らせたか（続けた操作がまとめられたかを知るため） */
    const times = new Map<string, number>();
    /** ホストが「決定」した時刻（タイトル・向き）。決定にともなう変更は「…に変更」「全員に反映しました」と言わず、決定の言い方 1 つにする */
    const decidedAt: { title: number; orientation: number } = { title: 0, orientation: 0 };
    const decisionTopic = (h: HistoryEntry): 'title' | 'orientation' | null =>
      h.kind === 'title' ? 'title' : h.kind === 'layout' ? 'orientation' : null;
    const onHistory = (h: HistoryEntry) => {
      // 絵の小さな手直し（移動・大きさ・回転・重なり）は知らせない（動かすたびに全員へ出ると、うるさい）
      if (isQuietArt(h)) return;
      const topic = decisionTopic(h);
      if (topic && h.by === store.meta.peek()?.hostUid) {
        // 決定は「デザインを変える → 決定を書く」の順で届く。少し待って、決定にともなうものか見る
        setTimeout(() => {
          if (Date.now() - decidedAt[topic] < 4000) return;
          tellHistory(h);
        }, 900);
        return;
      }
      tellHistory(h);
    };
    const tellHistory = (h: HistoryEntry) => {
      if (h.by === store.uid) {
        if (!appliedToAll(h, ctx.appliedAt.current, Date.now())) return;
        sweepTick.value += 1;
        // 知らせた「当てた」が 2 回目なら、続けた分がまとめられている
        const n = (times.get(h.id) ?? 0) + 1;
        times.set(h.id, n);
        ctx.toast({
          // 作り直し 2: 「全員に反映」はもう無い。何を変えたかを言う（「スタイルを「ゆうやけ」に変更しました」）
          text: didText(h.label),
          tone: 'info',
          // 「元に戻す」を押しに行くあいだに消えないように
          ttl: 8000,
          key: `mine:${h.id}`,
          undoOf: h.id,
          action: {
            // 続けて当てたものは 1 つにまとめられている。もどす先は、はじめの前
            label: n > 1 ? 'まとめて元に戻す' : '元に戻す',
            run: () => {
              if (store.undoTarget.peek()?.id !== h.id) return;
              if (!undoMine(store, h.id)) ctx.toast({ text: undoFailText(store), tone: 'info', ttl: 3000 });
            },
          },
        });
        return;
      }
      const w = who(h.by);
      if (appliedToAll(h, 0, Date.now())) sweepTick.value += 1;
      ctx.toast({ text: `${w ? `${w.name}さん` : 'ほかのメンバー'}が${didText(h.label)}`, who: w, tone: 'info', ttl: 4000, key: `peer:${h.by}` });
    };

    const offs: (() => void)[] = [];
    /** 最後に「決まった」を祝った時刻（同じ決定を 2 回祝わない） */
    let lastDecidedAt = 0;

    // ほかの人が元に戻したことを知らせる（変更は知らされるのに、戻したことが知らされないと、ポスターが黙って変わる）。
    // 元に戻せるのは自分の変更だけなので、消えた履歴の人 = 戻した人。いちばん新しいものとはかぎらない
    let prevList: readonly HistoryEntry[] = store.history.peek();
    offs.push(
      effect(() => {
        const list = store.history.value;
        const prev = prevList;
        prevList = list;
        const h = undoneEntry(prev, list);
        if (!h || h.by === store.uid || isQuietArt(h)) return;
        const w = who(h.by);
        ctx.toast({ text: `${w ? `${w.name}さん` : 'ほかのメンバー'}が元に戻しました（${historyLabel(h.label)}）`, who: w, tone: 'info', ttl: 5000, key: `undone:${h.id}` });
      }),
    );

    offs.push(
      effect(() => {
        const list = store.history.value;
        let changed = false;
        // 古いものから順に
        for (const h of [...list].reverse()) {
          // 同じ人が続けて変えると、履歴は 1 つのまま説明だけ変わる。説明ごとに 1 回知らせる
          const k = `h:${h.id}:${h.label}`;
          if (seen.has(k)) continue;
          seen.add(k);
          changed = true;
          if (fresh(h.at)) onHistory(h);
        }
        if (changed) persist();
      }),
    );

    offs.push(
      effect(() => {
        const list = store.snapshots.value;
        let changed = false;
        for (const sn of [...list].reverse()) {
          const k = `s:${sn.id}`;
          if (seen.has(k)) continue;
          seen.add(k);
          changed = true;
          if (!fresh(sn.at)) continue;
          const decided = sn.auto && sn.by === store.meta.peek()?.hostUid ? DECIDED_RE.exec(sn.name) : null;
          if (decided) {
            // 新しいルームでは meta.decided のほうで祝う（同じ決定で 2 回出さない）
            if (store.meta.peek()?.decided?.title || (celebration.peek()?.kind === 'decided' && Date.now() - lastDecidedAt < 5000)) continue;
            lastDecidedAt = Date.now();
            const lines = titleVariantOf(decided[1]!)?.h1.filter((l) => l.trim()) ?? [];
            celebration.value = { key: k, kind: 'decided', kicker: 'タイトルが決まりました！', text: titleText(decided[1]!), lines: lines.length > 1 ? lines : undefined };
            continue;
          }
          if (sn.auto) continue;
          // ホストの「完成にする」（仕上げのパネルが「完成」の名前で保存する）は、全員の画面で完成のお祝い
          if (sn.name === FINISH_NAME && sn.by === store.meta.peek()?.hostUid) {
            celebration.value = { key: k, kind: 'saved', text: '完成しました！', note: 'おつかれさまでした' };
            continue;
          }
          const w = sn.by === store.uid ? null : who(sn.by);
          celebration.value = { key: k, kind: 'saved', text: '保存しました', note: w ? `${w.name}さんが「${snapshotName(sn.name)}」を保存しました` : `「${snapshotName(sn.name)}」を保存しました` };
        }
        if (changed) persist();
      }),
    );

    // ホストの「決定」（meta.decided.title）が新しく書かれたら、全員の画面でお祝い（1 回だけ）。
    // 古いルームの「タイトル「…」」の自動保存によるお祝いと重ならないよう、近い時刻のお祝いは 1 つにする
    let lastDecided = store.meta.peek()?.decided?.title ?? null;
    let titleReady = !!store.meta.peek();
    offs.push(
      effect(() => {
        if (store.meta.value && !titleReady) queueMicrotask(() => (titleReady = true));
      }),
    );
    // ルームを読みこむ前（meta が無い）は undefined。読みこんだときの値は、知らせない（前からの決定）
    let lastOrient: string | null | undefined = store.meta.peek() ? (store.meta.peek()?.decided?.orientation ?? null) : undefined;
    offs.push(
      effect(() => {
        const m = store.meta.value;
        if (!m) return;
        const o = m.decided?.orientation ?? null;
        if (lastOrient === undefined) {
          lastOrient = o;
          return;
        }
        if (o === lastOrient) return;
        lastOrient = o;
        if (!o) return;
        decidedAt.orientation = Date.now();
        const name = o === 'portrait' ? '縦' : '横';
        ctx.toast({
          text: store.isHost.peek() ? `用紙の向きを「${name}」に決定しました` : `ホストが用紙の向きを「${name}」に決定しました`,
          tone: 'good',
          ttl: 5000,
          key: 'decided:orientation',
        });
      }),
    );
    offs.push(
      effect(() => {
        const d = store.meta.value?.decided?.title ?? null;
        if (d === lastDecided) return;
        lastDecided = d;
        if (!d) return;
        decidedAt.title = Date.now();
        // ホストには、決めた本人として 1 行（メンバーには、お祝いのカードだけ）
        if (titleReady && store.isHost.peek()) {
          const tv = packFor(ctx.packs.pack.peek(), store.design.peek().orientation).blocks.title.variants.find((x) => x.id === d);
          ctx.toast({ text: `タイトルを「${tv?.label ?? d}」に決定しました`, tone: 'good', ttl: 5000, key: 'decided:title' });
        }
        const k = `d:${d}:${Math.floor(store.now() / 60_000)}`;
        if (seen.has(k)) return;
        seen.add(k);
        persist();
        const cur = celebration.peek();
        if (cur && cur.kind === 'decided' && Date.now() - lastDecidedAt < 5000) return;
        lastDecidedAt = Date.now();
        const v = packFor(ctx.packs.pack.peek(), store.design.peek().orientation).blocks.title.variants.find((x) => x.id === d);
        const lines = v?.h1.filter((l) => l.trim()) ?? [];
        celebration.value = { key: k, kind: 'decided', kicker: 'タイトルが決まりました！', text: v ? v.h1.join('').trim() || v.label : '', lines: lines.length > 1 ? lines : undefined };
      }),
    );

    // だれかが画風を変えた（履歴には入らない。以後のイラスト全部に効くので、ほかの人にも言う）
    let lastStyleAt = store.artStyleChange.peek()?.at ?? 0;
    offs.push(
      effect(() => {
        const c = store.artStyleChange.value;
        if (!c || c.at === lastStyleAt) return;
        lastStyleAt = c.at;
        if (c.by === store.uid || !fresh(c.at)) return;
        const w = who(c.by);
        ctx.toast({ text: `${w ? `${w.name}さん` : 'ほかのメンバー'}が画風を「${c.label ?? 'おまかせ'}」に変更しました`, who: w, tone: 'info', ttl: 4000, key: 'art-style' });
      }),
    );

    const meta0 = store.meta.peek();
    let lastCall: string | null = meta0 ? `${meta0.mission}:${meta0.missionAt ?? 0}` : null;
    let lastLocked = store.meta.peek()?.locked ?? null;
    offs.push(
      effect(() => {
        const m = store.meta.value;
        if (!m) return;
        const call = `${m.mission}:${m.missionAt ?? 0}`;
        if (lastCall !== null && call !== lastCall && m.mission !== 'lobby') {
          const def = MISSIONS.find((x) => x.id === m.mission);
          // ホストの「全員をこのタブに呼ぶ」をスマホにも知らせる（パソコンは context.ts の〔開く〕つきのお知らせ）
          if (def) ctx.toast({ text: `ホストが「${def.name}」を開いています`, tone: 'info', ttl: 6000, phone: true, phoneOnly: true });
        }
        lastCall = call;
        if (lastLocked !== null && m.locked !== lastLocked) {
          const host = store.isHost.peek();
          ctx.toast(
            m.locked
              ? // メンバーのパソコンには、舞台の上に「ホストがロック中です」の 1 行がずっと出るので、お知らせはスマホだけ
                { text: host ? '編集をロックしました。ホスト以外は編集できません' : 'ホストが編集をロックしました。今は閲覧のみです', tone: 'info', ttl: 6000, phone: true, phoneOnly: !host }
              : { text: host ? 'ロックを解除しました。全員が編集できます' : 'ロックが解除されました。また編集できます', tone: 'good', ttl: 6000, phone: true },
          );
        }
        lastLocked = m.locked;
      }),
    );

    return () => {
      for (const off of offs) off();
    };
  }
}

/** 自分の変更が「みんなに当てた」ものか（知らせるか）。それより小さい手直しは知らせない */
export const APPLIED_WINDOW_MS = 4000;
export function appliedToAll(h: Pick<HistoryEntry, 'kind' | 'label'>, appliedAt: number, now: number): boolean {
  // 「みんなに当てる」を押した直後の変更
  if (appliedAt > 0 && now - appliedAt >= 0 && now - appliedAt < APPLIED_WINDOW_MS) return true;
  // のこした形にもどした・ファイルから読みこんだ
  if (h.kind === 'restore' || h.kind === 'title') return true;
  // 文を直した（保存 1 回 = 1 件。中身の文字は履歴にも入っていない）
  if (h.kind === 'text') return true;
  // 名前のある 1 つを当てた（ふんいき「のれん」・ならべ方「…」）。つまみ・ならべかえ・大きさは小さい手直し
  if ((h.kind === 'theme' || h.kind === 'layout') && /「.+」/.test(h.label)) return true;
  return false;
}

/** 前の履歴と比べて、「元に戻す」で消えた 1 件（なければ null）。HISTORY_KEEP 件をこえて押し出された古いものは、数えない */
export function undoneEntry(prev: readonly HistoryEntry[], list: readonly HistoryEntry[]): HistoryEntry | null {
  const ids = new Set(list.map((h) => h.id));
  const oldest = list[list.length - 1];
  const gone = prev.filter((h) => !ids.has(h.id) && !(prev.length >= HISTORY_KEEP && oldest && h.at <= oldest.at));
  return gone.length === 1 ? gone[0]! : null;
}

/** 履歴の説明を「〜しました」に（「…の文をもとに戻す」→「…の文をもとに戻しました」） */
export function didText(label: string): string {
  const t = historyLabel(label);
  return /戻す$/.test(t) ? t.replace(/戻す$/, '戻しました') : `${t}しました`;
}

/** 「元に戻す」の説明: 何を戻すか（戻るのは、いつも自分の最後の変更） */
export function undoText(h: Pick<HistoryEntry, 'label'> | null | undefined): string | undefined {
  return h ? `元に戻す：${historyLabel(h.label)}` : undefined;
}

/** いちばん新しい「題目を決めた」保存（なければ null） */
export function latestDecision(snaps: Snapshot[], hostUid: string | undefined): { label: string; at: number; by: string } | null {
  for (const sn of snaps) {
    if (!sn.auto || sn.by !== hostUid) continue;
    const m = DECIDED_RE.exec(sn.name);
    if (m) return { label: m[1]!, at: sn.at, by: sn.by };
  }
  return null;
}
