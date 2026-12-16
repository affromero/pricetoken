import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { hasPeakPricing, TierPrice } from './PricingTable';

describe('DeepSeek peak pricing', () => {
  it.each([
    ['deepseek-flash', 0.3, 0.15],
    ['deepseek-flash', 1.2, 0.6],
    ['deepseek-v4-pro', 1.32, 0.66],
    ['deepseek-v4-pro', 3.96, 1.98],
  ] as const)('shows both rates for %s at %s', (modelId, value, offPeak) => {
    expect(hasPeakPricing({ provider: 'deepseek', modelId })).toBe(true);
    const html = renderToStaticMarkup(TierPrice({ value, format: (n) => n.toFixed(2) }));
    expect(html).toContain('Peak ' + value.toFixed(2));
    expect(html).toContain('Off-peak ' + offPeak.toFixed(2));
  });

  it('leaves legacy models and other providers alone', () => {
    expect(hasPeakPricing({ provider: 'deepseek', modelId: 'deepseek-chat' })).toBe(false);
    expect(hasPeakPricing({ provider: 'google', modelId: 'deepseek-flash' })).toBe(false);
  });
});
