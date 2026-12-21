import { describe, expect, it } from 'vitest';
import { isWebKitOnly } from './probe.ts';

describe('WebKit だけのブラウザ（PNG を作らない）', () => {
  it('Safari・iPhone のブラウザは WebKit、Chrome・Edge・Firefox はちがう', () => {
    expect(isWebKitOnly('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15')).toBe(true);
    expect(isWebKitOnly('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0 Mobile/15E148 Safari/604.1')).toBe(true);
    expect(isWebKitOnly('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36')).toBe(false);
    expect(isWebKitOnly('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0')).toBe(false);
    expect(isWebKitOnly('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:127.0) Gecko/20100101 Firefox/127.0')).toBe(false);
  });
});
