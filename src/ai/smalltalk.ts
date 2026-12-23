/**
 * 「頼みごとではない」とはっきり分かる言葉への、その場の返事（どこにも送らない）。
 *
 * 控えめに: 全体が決まった形のものだけ。少しでもポスターへの願いに見えたら null を返し、読みとり役に任せる
 * （読みとり役も、言葉だけの返事 kind "talk" ができる）。
 */
export interface SmallTalk {
  /** 画面に出す文 */
  say: string;
  /** 次に頼める例（押すと followText を送る） */
  choices: { label: string; followText: string }[];
}

type Topic = 'test' | 'who' | 'howto' | 'thanks';
type Lang = 'ja' | 'zh' | 'en';

/** 全体がこれと同じときだけ */
const TEST = new Set(
  'テスト,てすと,テストです,テスト問題,test,testing,测试,測試,测试问题,test问题,こんにちは,こんにちわ,こんばんは,おはよう,おはようございます,やっほー,やあ,もしもし,hello,hi,hey,你好,您好,あ,ああ,あいうえお,a,aaa,見えてる,聞こえる'.split(','),
);
const THANKS = new Set('ありがとう,ありがとうございます,サンキュー,thanks,thank you,谢谢,謝謝'.split(','));
/** 中国語の決まった言葉（漢字だけなので、かなの無いことだけでは見分けられない） */
const ZH = new Set('测试,測試,测试问题,test问题,你好,您好,谢谢,謝謝'.split(','));

const WHO_JA = [
  /^(あなた|きみ|君|大将)(は|って)?(だれ|誰|何者)(ですか|なの|なのか|なんですか|だ|か)?$/,
  /^(だれ|誰)(ですか)?$/,
  /(何|なに)が(でき|出来)(る|ます)/,
  /できること/,
];
const WHO_EN = [/who are you/, /what can you do/];
const WHO_ZH = [/你是谁/, /你能(做|干)(什么|啥)/, /你会(做)?什么/];
const HOWTO_JA = [/使い方|つかいかた/, /^どうやって(使|つか)/];
const HOWTO_EN = [/how do i use/];
const HOWTO_ZH = [/怎么用/];
/** 短い文だけを見る（長い文には、ほかの願いが入っている） */
const SHORT_MAX = 30;
/** これがあれば、ポスターへの願いかもしれない（「使い方を書いたイラスト」「できることを一覧の図に」）ので、読みとり役へ */
const WISH = /図|イラスト|絵|写真|描|書い|色|文字|文章|タイトル|見出し|レイアウト|スタイル|デザイン|ポスター|感じ|風に|っぽ|みたい|にして|てほしい|作って|大き|小さ|图|海报|插画|颜色|标题|排版|风格|diagram|poster|illustrat|draw|picture|colou?r|title|layout|style/;

const SAY: Record<Lang, Record<Topic, string>> = {
  ja: {
    test: '届いています。大将です。どんなポスターにしたいか、言葉でどうぞ。',
    who: '大将です。ポスターの見た目を、言葉で頼めます。スタイル・レイアウト・図の形は案を3つ出し、イラストも描きます。文章の中身とタイトル、用紙の向きは変えません。',
    howto: '下の欄に、してほしいことを書いて送るだけです。案はカードにカーソルを合わせると試せて、クリックで全員に反映されます。画面ごとの説明は右上の〔使い方〕にあります。',
    thanks: 'どういたしまして。また何でもどうぞ。',
  },
  zh: {
    test: '收到了。我是大将。想把海报做成什么样，直接说就行。',
    who: '我是这里的大将。海报的外观可以用一句话交给我：风格、排版、图的画法各出三个方案，也能画插画、把手绘整理成成品、给建议。文字内容、标题和纸的方向由大家决定，我不改。',
    howto: '在下面的输入栏写上想要的效果发出来就行。把鼠标放到方案卡片上可以预览，点一下就对所有人生效。每个画面的说明在右上角的〔使い方〕。',
    thanks: '不客气，随时再说。',
  },
  en: {
    test: 'Got it. This is Taisho. Tell me how you would like the poster to look.',
    who: "I'm Taisho, the helper of this studio. Ask me in plain words about how the poster looks: three options for the style, the layout or the form of the diagram, illustrations, cleaning up a hand drawing, and advice. I don't change the wording, the title or the sheet's orientation.",
    howto: 'Type what you want in the box below and send it. Point at a card to preview it; click to apply it for everyone. 〔使い方〕 at the top right explains each screen.',
    thanks: "You're welcome. Ask again any time.",
  },
};

const same = (t: string) => ({ label: t, followText: t });
const CHOICES: Record<Lang, SmallTalk['choices']> = {
  ja: [same('夜の回転ずしみたいに'), same('図をもっと目立たせて'), same('えびの握りのイラスト')],
  zh: [same('做成夜晚回转寿司的感觉'), same('让图更显眼'), same('画一个虾握寿司的插画')],
  // 名前は 12 字まで。送る文はそのまま
  en: [
    { label: 'Night sushi', followText: 'Make it feel like a late-night sushi bar' },
    { label: 'Bold diagram', followText: 'Make the diagram stand out more' },
    { label: 'Shrimp', followText: 'Draw a shrimp nigiri' },
  ],
};

/** 前後の空白・終わりの句読点を取り、英字を小文字にする */
export function normalizeTalk(text: string): string {
  return text
    .trim()
    .replace(/[A-Z]/g, (c) => c.toLowerCase())
    .replace(/[\s。.!！?？〜…・]+$/, '');
}

/** その場で返せる言葉なら、返事。そうでなければ null */
export function smallTalk(text: string): SmallTalk | null {
  const t = normalizeTalk(text);
  if (!t) return null;
  const any = (list: RegExp[]) => list.some((re) => re.test(t));
  const short = Array.from(t).length <= SHORT_MAX && !WISH.test(t);
  let topic: Topic | null = null;
  if (TEST.has(t)) topic = 'test';
  else if (THANKS.has(t)) topic = 'thanks';
  else if (short && any([...WHO_JA, ...WHO_EN, ...WHO_ZH])) topic = 'who';
  else if (short && any([...HOWTO_JA, ...HOWTO_EN, ...HOWTO_ZH])) topic = 'howto';
  if (!topic) return null;
  const kana = /[\u3041-\u3096\u30a1-\u30fa]/.test(t);
  const lang: Lang = kana ? 'ja' : ZH.has(t) || any([...WHO_ZH, ...HOWTO_ZH]) ? 'zh' : any([...WHO_EN, ...HOWTO_EN]) ? 'en' : 'ja';
  return { say: SAY[lang][topic], choices: topic === 'thanks' ? [] : CHOICES[lang] };
}
