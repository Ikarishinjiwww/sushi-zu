/**
 * 案内の部品が受けとる形。src/app/guide の形と、同じ形（構造が同じなので、そのまま渡せる）。
 * 部品は store も src/app も知らない。渡されたものを描くだけ。
 */
import type { ComponentChildren } from 'preact';

/** 行の中のボタン（押したときの中身は画面の側が持つ） */
export interface GuideActionView {
  id: string;
  label: string;
}

/** 「いまやること」の 1 行（src/app/guide/tasks.ts の GuideTask と同じ形） */
export interface GuideTaskView {
  id: string;
  state: 'done' | 'now' | 'todo';
  /** 任意の行（「いま」にならない。小さく「任意」） */
  optional: boolean;
  text: string;
  /** 添え書き（動く数字を入れたあとの文） */
  sub?: string;
  /** data-guide の名前（光らせる場所） */
  guide?: string;
  action?: GuideActionView[];
  who?: 'all' | 'host' | 'member';
  /** だれかを待つ行（自分では何もしない）。印を「押す」ではなく「待っている」（3 つの点）にする */
  wait?: boolean;
}

/** 必須が全部できたときの 1 行（src/app/guide/steps.ts の doneLine と同じ形） */
export interface GuideDoneLineView {
  text: string;
  action?: GuideActionView;
  guide?: string;
}

/** ステップが変わった瞬間のカード（src/app/guide/steps.ts の StepCard と同じ形） */
export interface StepCardView {
  kicker: string;
  name: string;
  line: string;
  minutes: string;
}

/** ステップの表の 1 行（ヘルプに出す） */
export interface StepView {
  no: number;
  name: string;
  line: string;
}

/** 向きのカードの見こみ（src/app/guide/tasks.ts の Outlook と同じ形） */
export interface OutlookView {
  text: string;
  ok: boolean;
  steps: number | null;
}

/** 「みんなの♡」の 1 つ */
export interface LikedView {
  id: string;
  label: string;
  count: number;
  /** 小さい絵（URL か、描いたもの） */
  thumb?: string | ComponentChildren;
}

/** タッチの見本 1 つ（src/ai の ART_STYLES と同じ形） */
export interface ArtStyleView {
  id: string;
  label: string;
  group: string;
  /** 見本の絵の URL */
  url: string;
}

/** 「授業前の準備」の 1 行 */
export interface HostCheckView {
  id: string;
  label: string;
  done: boolean;
  /** 小さい添え書き（「サンプルの文章で進みます」など） */
  sub?: string;
  action?: GuideActionView;
}
