import { describe, expect, it } from 'vitest';
import { isChromium } from './browser.ts';

const UA = {
  chromeWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  edgeWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  safariMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15',
  firefoxWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
  chromeIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  lineIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.19.0',
  chromeAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
};

describe('isChromium', () => {
  it('brands があれば、それで決める', () => {
    expect(isChromium({ userAgent: UA.safariMac, userAgentData: { brands: [{ brand: 'Chromium' }, { brand: 'Google Chrome' }] } })).toBe(true);
    expect(isChromium({ userAgent: UA.chromeWin, userAgentData: { brands: [{ brand: 'Not A Brand' }] } })).toBe(false);
  });
  it('UA の文字で見分ける', () => {
    expect(isChromium({ userAgent: UA.chromeWin })).toBe(true);
    expect(isChromium({ userAgent: UA.edgeWin })).toBe(true);
    expect(isChromium({ userAgent: UA.chromeAndroid })).toBe(true);
    expect(isChromium({ userAgent: UA.safariMac })).toBe(false);
    expect(isChromium({ userAgent: UA.firefoxWin })).toBe(false);
    expect(isChromium({ userAgent: UA.chromeIos })).toBe(false);
    expect(isChromium({ userAgent: UA.lineIos })).toBe(false);
  });
  it('分からないときは Chromium とみなす（知らせない）', () => {
    expect(isChromium({})).toBe(true);
    expect(isChromium({ userAgent: '' })).toBe(true);
  });
});
