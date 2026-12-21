/**
 * このブラウザが Chromium（Chrome・Edge など）か。進行役の仕事（測る係の絵・書体の合わせ直し・A0 の PDF）は
 * Chromium でしか全部は動かないので、そうでないブラウザで進行役になったときに、そっと知らせるために使う。
 *
 * まず navigator.userAgentData.brands（Chromium だけが持つ）を見て、無ければ UA の文字で見分ける。
 * iPhone・iPad の中のブラウザは、名前が Chrome（CriOS）や Edge（EdgiOS）でも中身は WebKit なので、Chromium ではない。
 * 印刷（src/app/print）の注意も、これを使う。
 */
export interface UaLike {
  userAgent?: string;
  userAgentData?: { brands?: { brand: string }[] } | null;
}

export function isChromium(nav: UaLike | null | undefined = typeof navigator !== 'undefined' ? (navigator as UaLike) : undefined): boolean {
  if (!nav) return true; // 分からないときは、知らせない（うるさくしない）
  try {
    const brands = nav.userAgentData?.brands;
    if (Array.isArray(brands) && brands.length > 0) return brands.some((b) => /Chromium/i.test(String(b?.brand ?? '')));
    const ua = String(nav.userAgent ?? '');
    if (!ua) return true;
    if (/iPhone|iPad|iPod|CriOS|FxiOS|EdgiOS/i.test(ua)) return false;
    if (/Firefox\//i.test(ua)) return false;
    return /Chrome\/|Chromium\/|Edg\//.test(ua);
  } catch {
    return true;
  }
}
