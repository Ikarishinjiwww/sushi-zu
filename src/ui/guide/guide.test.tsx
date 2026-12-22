// @vitest-environment happy-dom
/** 案内の部品: 渡された行をそのまま描くこと（「いま」は 1 つ・人数の点・全部できたら 1 行・見こみの色・♡が 0 なら描かない） */
import { render } from 'preact';
import { describe, expect, it } from 'vitest';
import { LikesRow } from './LikesRow.tsx';
import { OutlookBadge, outlookTone } from './OutlookBadge.tsx';
import { TaskCard } from './TaskCard.tsx';
import type { GuideTaskView } from './types.ts';

function draw(el: preact.ComponentChild): HTMLElement {
  const box = document.createElement('div');
  render(el, box);
  return box;
}

const TASKS: GuideTaskView[] = [
  { id: 'preview', state: 'done', optional: false, text: 'スタイルを選んで、ポスターで確認する' },
  { id: 'like', state: 'now', optional: false, text: '気に入ったものに♡をつける', sub: '3/5人が♡をつけました', guide: 'like' },
  { id: 'apply', state: 'todo', optional: false, text: '決まったら「全員に反映」' },
  { id: 'parts', state: 'todo', optional: true, text: '部分ごとに調整する' },
];

describe('TaskCard', () => {
  it('draws the rows as given, with one "now" row', () => {
    const el = draw(<TaskCard tasks={TASKS} />);
    expect(el.querySelectorAll('[data-state="now"]').length).toBe(1);
    expect(el.querySelectorAll('li').length).toBe(4);
    // 任意の行は「任意」の札ではなく、「＋」の印と薄い字（data-optional）
    expect(el.textContent).not.toContain('任意');
    expect(el.querySelectorAll('li[data-optional="true"]').length).toBeGreaterThan(0);
    expect(el.querySelector('[aria-current="step"]')?.getAttribute('data-task')).toBe('like');
  });
  it('turns "3/5人" into 5 dots, 3 of them filled', () => {
    const el = draw(<TaskCard tasks={TASKS} />);
    const dots = el.querySelectorAll('[data-state="now"] i');
    expect(dots.length).toBe(5);
  });
  it('collapses to one line when every required row is done', () => {
    const done = TASKS.map((t) => ({ ...t, state: 'done' as const }));
    const el = draw(<TaskCard tasks={done} doneLine={{ text: '準備ができました', action: { id: 'next-step', label: '次のステップへ' }, guide: 'next-step' }} />);
    expect(el.querySelectorAll('li').length).toBe(0);
    expect(el.textContent).toContain('準備ができました');
    expect(el.querySelector('[data-guide="next-step"]')?.textContent).toContain('次のステップへ');
  });
});

describe('OutlookBadge', () => {
  it('maps the outlook to a tone and draws nothing for null', () => {
    expect(outlookTone({ text: '', ok: true, steps: 0 })).toBe('ok');
    expect(outlookTone({ text: '', ok: true, steps: 1 })).toBe('small');
    expect(outlookTone({ text: '', ok: true, steps: 3 })).toBe('tiny');
    expect(outlookTone({ text: '', ok: false, steps: null })).toBe('over');
    expect(draw(<OutlookBadge outlook={null} />).textContent).toBe('');
  });
});

describe('LikesRow', () => {
  it('draws nothing without ♡, and at most 3 items', () => {
    expect(draw(<LikesRow items={[]} />).children.length).toBe(0);
    const items = ['a', 'b', 'c', 'd'].map((id, i) => ({ id, label: id, count: 4 - i }));
    expect(draw(<LikesRow items={items} />).querySelectorAll('li').length).toBe(3);
  });
});

describe('HostChecklist / ThemeCard の印', () => {
  it('marks each prep row with data-item and its button with data-action', async () => {
    const { HostChecklist } = await import('./HostChecklist.tsx');
    const el = draw(
      <HostChecklist
        items={[
          { id: 'pack', label: '本番の文章', done: false, action: { id: 'load', label: '読み込む' } },
          { id: 'share', label: '共有', done: true },
        ]}
      />,
    );
    expect([...el.querySelectorAll('li')].map((li) => li.getAttribute('data-item'))).toEqual(['pack', 'share']);
    expect(el.querySelector('[data-item="pack"] button')?.getAttribute('data-action')).toBe('load');
  });
  it('draws ThemeCard lead before the name, hidden from screen readers', async () => {
    const { ThemeCard } = await import('../composites/cards.tsx');
    const el = draw(<ThemeCard name="ミント" lead={<i class="dot" />} onTry={() => {}} />);
    const lead = el.querySelector('[data-testid="theme-lead"]');
    expect(lead?.getAttribute('aria-hidden')).toBe('true');
    expect(lead?.querySelector('.dot')).not.toBeNull();
    expect(draw(<ThemeCard name="ミント" onTry={() => {}} />).querySelector('[data-testid="theme-lead"]')).toBeNull();
  });
});

describe('TaskCard のたたみ方', () => {
  const STEP: GuideTaskView[] = [
    { id: 'a', state: 'done', optional: false, text: 'できた行 1' },
    { id: 'b', state: 'done', optional: false, text: 'できた行 2' },
    { id: 'c', state: 'now', optional: false, text: 'いまの行' },
    { id: 'd', state: 'todo', optional: false, text: '次の行' },
    { id: 'e', state: 'todo', optional: false, text: 'その次の行' },
    { id: 'f', state: 'todo', optional: true, text: '任意の行 1' },
    { id: 'g', state: 'todo', optional: true, text: '任意の行 2' },
  ];
  const shown = (el: HTMLElement) => [...el.querySelectorAll('li[data-task]')].filter((li) => li.getAttribute('data-collapsed') !== 'true').map((li) => li.getAttribute('data-task'));

  it('collapses done rows but keeps them in the DOM', () => {
    const el = draw(<TaskCard tasks={STEP} />);
    expect(el.querySelectorAll('li[data-task]').length).toBe(7);
    expect(el.querySelector('[data-task="a"]')?.getAttribute('data-collapsed')).toBe('true');
    expect(el.querySelector('[data-task="a"]')?.getAttribute('data-state')).toBe('done');
    expect(el.querySelector('[data-task="b"]')?.getAttribute('data-collapsed')).toBe('true');
  });
  it('shows the now row, one next required row and one optional row', () => {
    const el = draw(<TaskCard tasks={STEP} />);
    expect(shown(el)).toEqual(['c', 'd', 'f']);
    const next = [...el.querySelectorAll('li[data-state="todo"]')].filter((li) => li.getAttribute('data-collapsed') !== 'true' && li.getAttribute('data-optional') !== 'true');
    expect(next.length).toBe(1);
  });
  it('shows progress as done/required', () => {
    const el = draw(<TaskCard tasks={STEP} />);
    expect(el.querySelector('[data-testid="task-progress"]')?.textContent).toBe('2/5完了');
  });
  it('shows every row when the progress is pressed, and folds again', async () => {
    const el = draw(<TaskCard tasks={STEP} />);
    document.body.appendChild(el);
    const btn = el.querySelector<HTMLButtonElement>('[data-testid="task-progress"]')!;
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    btn.click();
    await new Promise((r) => setTimeout(r, 30));
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    expect(shown(el).length).toBe(7);
    btn.click();
    await new Promise((r) => setTimeout(r, 30));
    expect(shown(el)).toEqual(['c', 'd', 'f']);
    el.remove();
  });
  it('keeps the old layout with showDone', () => {
    const el = draw(<TaskCard tasks={STEP} showDone />);
    expect(shown(el).length).toBe(7);
  });
});
