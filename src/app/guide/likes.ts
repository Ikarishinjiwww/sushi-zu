/**
 * 「みんなの♡」（案内の設計 6 章）の純粋な処理。
 *
 * - ♡の多い順。同じ数なら、候補の元の順（♡が先についた順は、データに時刻が無いので分からない。
 *   元の順なら、だれの画面でも同じ並びになり、数が変わらないかぎり入れかわらない）。
 * - 0 のものは出さない。
 * - 下の一覧の順番は動かさない（ここは「みんなの♡」の段だけの並び）。
 */

/** ♡をつけられるもの。id は store.likes の targetId（「theme:noren」「opt:<reqId>:<i>」） */
export interface LikeCandidate {
  id: string;
  /** 画面に出す名前（「ミント」） */
  label: string;
}

export interface LikedItem extends LikeCandidate {
  count: number;
}

/**
 * いまルームにいる人の♡だけにする（抜けた人の♡は数えない。カードの上のアイコンの並びと数を合わせる）。
 * 同じ人の重なりも 1 つにする。
 */
export function likesOfMembers(likes: Readonly<Record<string, readonly string[]>>, memberUids: Iterable<string>): Record<string, string[]> {
  const here = new Set(memberUids);
  const out: Record<string, string[]> = {};
  for (const [id, uids] of Object.entries(likes ?? {})) {
    if (!Array.isArray(uids)) continue;
    const kept = [...new Set(uids.filter((u) => typeof u === 'string' && here.has(u)))];
    if (kept.length > 0) out[id] = kept;
  }
  return out;
}

export function topLiked(likes: Readonly<Record<string, readonly string[]>>, candidates: readonly LikeCandidate[], n = 3): LikedItem[] {
  const seen = new Set<string>();
  const rows: (LikedItem & { order: number })[] = [];
  candidates.forEach((c, order) => {
    if (!c || typeof c.id !== 'string' || seen.has(c.id)) return;
    seen.add(c.id);
    const uids = likes?.[c.id];
    const count = Array.isArray(uids) ? new Set(uids).size : 0;
    if (count > 0) rows.push({ id: c.id, label: c.label, count, order });
  });
  rows.sort((a, b) => b.count - a.count || a.order - b.order);
  return rows.slice(0, Math.max(0, Math.floor(n))).map(({ id, label, count }) => ({ id, label, count }));
}

/** 添え書き「ミント ♡3・コバルト ♡2」（上位 2 つ）。♡がまだ無ければ null（出さない） */
export function likesLine(top: readonly LikedItem[]): string | null {
  const two = top.filter((x) => x.count > 0).slice(0, 2);
  if (two.length === 0) return null;
  // 「みんなの♡：ゆうやけ1」は数が名前にくっついて読みにくいので、名前と ♡ の数を分けた小さなかたまりで並べる
  return two.map((x) => `${x.label} ♡${x.count}`).join('・');
}
