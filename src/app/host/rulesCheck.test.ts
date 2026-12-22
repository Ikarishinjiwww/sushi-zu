/** 部屋のまもりを確かめる: checkRoomRules を差しかえて、4 つの結果の出方を見る */
import { describe, expect, it } from 'vitest';
import { CHECK_PREFIX, runRulesCheck, type CheckRoomRules, type RulesReport } from './rulesCheck.ts';

const FB = { apiKey: 'demo-web-key-0123456789', databaseURL: 'https://demo.example.app', projectId: 'demo' };
const ok = (name: string) => ({ name, ok: true });
const ng = (name: string) => ({ name, ok: false, detail: 'PERMISSION_DENIED' });
const fake = (r: RulesReport | Error): CheckRoomRules & { calls: unknown[][] } => {
  const calls: unknown[][] = [];
  const fn = (async (...args: unknown[]) => {
    calls.push(args);
    if (r instanceof Error) throw r;
    return r;
  }) as CheckRoomRules & { calls: unknown[][] };
  fn.calls = calls;
  return fn;
};

describe('部屋のまもり', () => {
  it('新しい決まり・両方 ok → まもりが入っている', async () => {
    const f = fake({ ruleSet: 'new', essentialsOk: true, protectedOk: true, checks: [ok('join: set members/<uid>')] });
    const v = await runRulesCheck(FB, f);
    expect(v.state).toBe('good');
    expect(v.text).toBe('セキュリティルールが設定されています。ホストの乗っ取りとルーム全体の削除を防げます');
    expect(v.offerCopy).toBe(false);
    expect(f.calls[0]).toEqual([FB.databaseURL, CHECK_PREFIX, { apiKey: FB.apiKey, projectId: FB.projectId }]);
    expect(CHECK_PREFIX.startsWith('zz')).toBe(true);
  });
  it('古い決まり → 古いまま。コピーの一手', async () => {
    const v = await runRulesCheck(FB, fake({ ruleSet: 'old', essentialsOk: true, protectedOk: false, checks: [] }));
    expect(v.state).toBe('old');
    expect(v.text).toContain('セキュリティルールが古いまま');
    expect(v.offerCopy).toBe(true);
  });
  it('新しいが、要る書きこみが落ちた → ちがう。落ちた項目をやさしいことばで', async () => {
    const v = await runRulesCheck(FB, fake({ ruleSet: 'new', essentialsOk: false, protectedOk: true, checks: [ok('join: set members/<uid>'), ng('cursor: set cursors/<uid>'), ng('lock: set locks/theme')] }));
    expect(v.state).toBe('wrong');
    expect(v.text).toBe('ルールの一部が正しくありません。もう一度コピーして貼り直してください');
    expect(v.failed).toEqual(['カーソル', '操作中マーク']);
    expect(v.failed.join('')).not.toMatch(/[A-Za-z]/);
  });
  it('つながらない・わからない・こけた → 少し待って、もう一度', async () => {
    for (const r of [
      { ruleSet: 'unreachable', essentialsOk: false, protectedOk: false, checks: [] } as RulesReport,
      { ruleSet: 'unknown', essentialsOk: false, protectedOk: false, checks: [] } as RulesReport,
      new Error('boom'),
    ]) {
      const v = await runRulesCheck(FB, fake(r));
      expect(v.state).toBe('unreachable');
      expect(v.text).toBe('データベースに接続できません。少し待ってから、もう一度お試しください');
    }
  });
});

import { keyMixup } from './HostDrawer.tsx';
describe('鍵の欄の入れちがい', () => {
  it('頭の形だけで見分ける。mock と空は通す', () => {
    expect(keyMixup('sk-ant-abc', 'sk-proj-abc')).toBe('none');
    expect(keyMixup('sk-proj-abc', '')).toBe('reader');
    expect(keyMixup('', 'sk-ant-xyz')).toBe('painter');
    expect(keyMixup('mock', 'mock')).toBe('none');
    expect(keyMixup('sk-abc', 'sk-abc')).toBe('reader');
  });
});
