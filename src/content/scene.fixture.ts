/** 単体で使う、小さい場面の図（文字は置き文字。本物の内容もダミーの内容包の文字も入れない） */
import type { SceneFigureBlock } from '../contracts/content.ts';

export function sceneSample(): SceneFigureBlock {
  return {
    kind: 'figure',
    id: 'kekka',
    form: 'scene',
    no: '3',
    label: '結果',
    heading: ['図の見出しの文'],
    size: { w: 1200, h: 900 },
    places: [
      { id: 'self', name: ['場所いち'], sub: ['説明いち'], rect: { x: 0, y: 40, w: 300, h: 120 }, art: { x: 310, y: 20, w: 200, h: 200 } },
      { id: 'screen', name: ['場所に'], sub: ['説明に'], rect: { x: 600, y: 40, w: 300, h: 120 } },
    ],
    flow: {
      rect: { x: 0, y: 240, w: 900, h: 180 },
      dir: 'right',
      label: '帯の名前',
      cells: [
        { place: 'self', rect: { x: 0, y: 250, w: 400, h: 160 }, voice: { lines: ['「帯の言葉だよ」'], by: 'A' } },
        { place: 'screen', rect: { x: 600, y: 250, w: 400, h: 160 }, head: ['帯の見出し'], headTone: 'accent', lines: ['帯の本文の行'] },
      ],
      steps: [{ at: [420, 310], label: '境目の札' }],
    },
    zones: [{ id: 'z1', rect: { x: 560, y: 10, w: 640, h: 800 }, label: '区画の名前', tone: 'accent' }],
    labels: [{ id: 'l1', at: [0, 430], text: '段の名前' }],
    kinds: [
      { id: 'k1', no: '1', place: 'self', rect: { x: 0, y: 480, w: 520, h: 280 }, name: ['項目いち'], voice: { lines: ['「項目の言葉', 'つづきの行」'], by: 'B' }, things: ['具体いちの行'], tone: 'plain' },
      { id: 'k2', no: '2', place: 'screen', rect: { x: 600, y: 480, w: 520, h: 280 }, name: ['項目にの名前'], voice: { lines: ['「次の言葉」'], by: 'C' }, things: [], tone: 'accent' },
    ],
    says: [{ id: 's1', rect: { x: 0, y: 770, w: 520, h: 40 }, lines: ['①まとめの文'], voice: { lines: ['「まとめの言葉」'], by: 'A' }, tone: 'plain', form: 'block' }],
    notes: [
      {
        id: 'n1',
        place: 'self',
        rect: { x: 0, y: 815, w: 1200, h: 40 },
        tag: '注の札',
        head: ['注の見出し'],
        lines: ['注の本文（{B}）'],
        voices: [
          { lines: ['「注の言葉その一」'], by: 'A' },
          { lines: ['「注の言葉その二」'], by: 'C' },
        ],
      },
    ],
    caption: '図の注記の文',
  };
}
