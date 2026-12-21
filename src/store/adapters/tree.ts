/**
 * Realtime Database と同じ意味の JSON の木（不変。書くたびに、通り道だけを新しく作る）。
 *
 * - 葉は string / number / boolean。null は「無い」。
 * - 配列は { "0": …, "1": … } で持つ（RTDB と同じ）。読むときに配列らしければ配列にもどす。
 * - 空のオブジェクトは残らない（null になる）。undefined は書く前に落とす。
 * - キーに . # $ [ ] / と制御文字は使えない（RTDB と同じ。使うと書きこみが失敗する）。
 *
 * LocalAdapter はこの木そのものを持つ。FirebaseAdapter は書く前の値をここで整える。
 * どちらも同じ関数を通すので、ローカルでのテストで RTDB の落とし穴が見つかる。
 */

export type TreeObj = { [key: string]: TreeNode };
export type TreeNode = string | number | boolean | TreeObj;
export type Tree = TreeNode | null;

const MAX_DEPTH = 32;
const MAX_KEY_BYTES = 768;
// eslint-disable-next-line no-control-regex
const BAD_KEY = /[.#$[\]/\u0000-\u001f\u007f]/;
const INT_KEY = /^(0|[1-9]\d{0,9})$/;

export function isObj(n: unknown): n is TreeObj {
  return typeof n === 'object' && n !== null;
}

export function isValidKey(k: unknown): k is string {
  if (typeof k !== 'string' || k.length === 0 || BAD_KEY.test(k)) return false;
  // 768 バイトまで（UTF-8）。ほとんどの文字列はここで早く通る
  if (k.length * 3 <= MAX_KEY_BYTES) return true;
  return new TextEncoder().encode(k).length <= MAX_KEY_BYTES;
}

/** 'a/b//c/' → ['a','b','c']。'' → []。使えない文字があれば例外 */
export function splitPath(path: string): string[] {
  if (typeof path !== 'string') throw new Error(`path must be a string`);
  const segs = path.split('/').filter((s) => s.length > 0);
  for (const s of segs) {
    if (!isValidKey(s)) throw new Error(`invalid path segment "${s}" in "${path}"`);
  }
  return segs;
}

export function joinPath(segs: readonly string[]): string {
  return segs.join('/');
}

/**
 * 外から来た値を木の形にする（深いコピー）。
 * undefined と null は落とす。空のオブジェクト・配列は null。NaN / Infinity / 関数などは例外。
 */
export function ingest(value: unknown, depth = 0): Tree {
  if (depth > MAX_DEPTH) throw new Error('value is nested too deeply');
  if (value === null || value === undefined) return null;
  switch (typeof value) {
    case 'string':
    case 'boolean':
      return value;
    case 'number':
      if (!Number.isFinite(value)) throw new Error('value contains NaN or Infinity');
      return value === 0 ? 0 : value; // -0 → 0
    case 'object': {
      const out: TreeObj = {};
      let n = 0;
      if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i += 1) {
          const c = ingest(value[i], depth + 1);
          if (c !== null) {
            out[String(i)] = c;
            n += 1;
          }
        }
      } else {
        const proto = Object.getPrototypeOf(value);
        if (proto !== Object.prototype && proto !== null) throw new Error('value contains a non-plain object');
        for (const k of Object.keys(value)) {
          if (!isValidKey(k)) throw new Error(`invalid key "${k}"`);
          const c = ingest((value as Record<string, unknown>)[k], depth + 1);
          if (c !== null) {
            out[k] = c;
            n += 1;
          }
        }
      }
      return n === 0 ? null : out;
    }
    default:
      throw new Error(`value of type ${typeof value} cannot be stored`);
  }
}

/** RTDB の子の順番: 整数のキーが先（数の順）、ほかは文字列の順 */
export function compareKeys(a: string, b: string): number {
  const ai = INT_KEY.test(a);
  const bi = INT_KEY.test(b);
  if (ai && bi) return Number(a) - Number(b);
  if (ai) return -1;
  if (bi) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

export function childKeys(n: Tree): string[] {
  return isObj(n) ? Object.keys(n).sort(compareKeys) : [];
}

/** 木から外へ出す（深いコピー）。配列らしいもの（整数のキーで、最大のキー < 2×個数）は配列にもどす */
export function egress(n: Tree): unknown {
  if (!isObj(n)) return n;
  const keys = Object.keys(n);
  let allInt = true;
  let max = -1;
  for (const k of keys) {
    if (!INT_KEY.test(k)) {
      allInt = false;
      break;
    }
    const v = Number(k);
    if (v > max) max = v;
  }
  if (allInt && keys.length > 0 && max < 2 * keys.length) {
    const arr: unknown[] = [];
    for (const k of keys) arr[Number(k)] = egress(n[k]);
    return arr;
  }
  const out: Record<string, unknown> = {};
  for (const k of keys.sort(compareKeys)) out[k] = egress(n[k]);
  return out;
}

export function getAt(tree: Tree, segs: readonly string[]): Tree {
  let n: Tree = tree;
  for (const s of segs) {
    if (!isObj(n)) return null;
    n = Object.prototype.hasOwnProperty.call(n, s) ? n[s] : null;
  }
  return n;
}

/** segs の場所を value に置きかえた新しい木（変わらなければ同じ参照）。空になった親は消える */
export function setAt(tree: Tree, segs: readonly string[], value: Tree, i = 0): Tree {
  if (i === segs.length) return value;
  const k = segs[i];
  const obj: TreeObj | null = isObj(tree) ? tree : null;
  const prevChild: Tree = obj && Object.prototype.hasOwnProperty.call(obj, k) ? obj[k] : null;
  const child = setAt(prevChild, segs, value, i + 1);
  if (child === prevChild) return tree;
  const next: TreeObj = obj ? { ...obj } : {};
  if (child === null) delete next[k];
  else next[k] = child;
  return Object.keys(next).length > 0 ? next : null;
}

export function deepEqual(a: Tree, b: Tree): boolean {
  if (a === b) return true;
  if (!isObj(a) || !isObj(b)) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    if (!deepEqual(a[k], b[k])) return false;
  }
  return true;
}

/** 1 回の書きこみ（いくつかの場所を同時に置きかえる。場所どうしは重ならない） */
export interface Write {
  paths: string[][];
  values: Tree[];
}

export function makeSetWrite(path: string, value: unknown): Write {
  return { paths: [splitPath(path)], values: [ingest(value)] };
}

/** update の patch を Write にする。キーに / を含めると深い場所。場所が重なれば例外（RTDB と同じ） */
export function makeUpdateWrite(path: string, patch: Record<string, unknown>): Write {
  if (!isObj(patch) || Array.isArray(patch)) throw new Error('update patch must be an object');
  const base = splitPath(path);
  const paths: string[][] = [];
  const values: Tree[] = [];
  for (const key of Object.keys(patch)) {
    const v = (patch as Record<string, unknown>)[key];
    if (v === undefined) continue;
    const rel = splitPath(key);
    if (rel.length === 0) throw new Error(`invalid update key "${key}"`);
    paths.push([...base, ...rel]);
    values.push(ingest(v));
  }
  const joined = paths.map((p) => p.join('/') + '/');
  for (let i = 0; i < joined.length; i += 1) {
    for (let j = 0; j < joined.length; j += 1) {
      if (i !== j && joined[j].startsWith(joined[i])) {
        throw new Error(`update paths overlap: "${joined[i]}" and "${joined[j]}"`);
      }
    }
  }
  return { paths, values };
}

export function applyWrite(tree: Tree, w: Write): Tree {
  let t = tree;
  for (let i = 0; i < w.paths.length; i += 1) t = setAt(t, w.paths[i], w.values[i]);
  return t;
}

export function prefixWrite(prefix: readonly string[], w: Write): Write {
  return { paths: w.paths.map((p) => [...prefix, ...p]), values: w.values };
}
