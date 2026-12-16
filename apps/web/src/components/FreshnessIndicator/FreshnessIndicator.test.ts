import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FreshnessIndicator } from './FreshnessIndicator';

function render(source?: string, stale = false) {
  return renderToStaticMarkup(createElement(FreshnessIndicator, {
    source,
    confidenceLevel: 'high',
    confidenceScore: 94,
    freshness: { ageHours: stale ? 192 : 4, stale, lastVerified: '2026-04-28T00:00:00Z' },
  }));
}

describe('FreshnessIndicator', () => {
  it.each([
    ['verified', 'Verified'],
    ['admin', 'Manually updated'],
    ['seed', 'Seeded'],
    ['carried', 'Carried forward'],
    ['flagged', 'Flagged'],
    ['fetched', 'Fetched'],
    ['unknown', 'Recorded'],
    [undefined, 'Recorded'],
  ])('labels the timestamp for source %s independently of confidence', (source, label) => {
    expect(render(source)).toContain(`title="${label} 4h ago. Confidence 94/100"`);
  });

  it('warns about stale snapshots even with high confidence', () => {
    expect(render('admin', true)).toContain('Manually updated 8d ago. Confidence 94/100. Data may be outdated');
  });
});
