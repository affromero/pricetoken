import { expect, it, vi } from 'vitest';
import { getCheapestTtsModel, getTtsProviderSummaries } from '../tts-pricing-queries';
import { TTS_PROVIDERS, validateCartesiaRates, validateInworldRate, validateVoxtralRate } from './tts-providers';
import { TTS_SYSTEM_PROMPT } from './tts-system-prompt';
import { carryForwardMissingTts, getLatestTtsPricing, registryValidateCarriedTts } from './tts-store';

const { query, findMany, updateMany } = vi.hoisted(() => ({
  query: vi.fn(), findMany: vi.fn(), updateMany: vi.fn(),
}));
vi.mock('@/lib/prisma', () => ({
  prisma: { $queryRaw: query, ttsPricingSnapshot: { findMany, updateMany } },
}));

it('requires three explicit Cartesia overage prices and one credit per character', () => {
  const page = 'Sonic-3.6 Sonic text-to-speech: 1 credit per character. ' +
    'Pro: $65 per 1M credits Startup: $45 per 1M credits Scale: $38 per 1M credits';
  const rows = ['pro', 'startup', 'scale'].map((tier, i) => ({
    modelId: 'cartesia-sonic-3-6-' + tier, displayName: tier, costPerMChars: [65, 45, 38][i]!,
  }));
  expect(TTS_PROVIDERS.cartesia?.staticFallbackText).toBeUndefined();
  for (const row of rows) expect(TTS_SYSTEM_PROMPT).toContain(row.modelId);
  expect(() => validateCartesiaRates(page, rows)).not.toThrow();
  for (const invalid of [page.replace('1 credit', '2 credits'), page.replace('Scale:', ''),
    page + ' Pro: $65 per 1M credits', page.replace('$65', '$45').replace('Startup: $45', 'Startup: $65')]) {
    expect(() => validateCartesiaRates(invalid, rows)).toThrow();
  }
  expect(() => validateCartesiaRates(page, rows.slice(1))).toThrow();
  expect(() => validateCartesiaRates(page, [rows[0]!, rows[0]!, rows[2]!])).toThrow();
  expect(() => validateCartesiaRates(page, rows.map(row => ({ ...row, costPerMChars: 37.38 })))).toThrow();
});

it('validates carried Cartesia overages only for the named provider and plan', async () => {
  const pro = {
    id: 'pro', provider: 'cartesia', modelId: 'cartesia-sonic-3-6-pro',
    source: 'carried', costPerMChars: 65, createdAt: new Date(),
  };
  const startup = { ...pro, id: 'startup', modelId: 'cartesia-sonic-3-6-startup', costPerMChars: 45 };
  const scale = { ...pro, id: 'scale', modelId: 'cartesia-sonic-3-6-scale', costPerMChars: 38 };
  findMany.mockResolvedValueOnce([pro, startup, scale]);
  expect(await registryValidateCarriedTts()).toEqual({ validated: 3, unvalidated: 0 });
  findMany.mockResolvedValueOnce([
    { ...pro, provider: 'other' },
    { ...startup, costPerMChars: pro.costPerMChars },
    { ...scale, modelId: 'cartesia-sonic-3-6' },
  ]);
  expect(await registryValidateCarriedTts()).toEqual({ validated: 0, unvalidated: 3 });
});

it('checks Flux TTS default and plan rates per million input characters', async () => {
  const rows = [
    ['deepgram-flux-tts', 45],
    ['deepgram-flux-tts-payg', 45],
    ['deepgram-flux-tts-growth', 40.5],
  ] as const;
  const snapshots = rows.map(([modelId, costPerMChars]) => ({
    id: modelId, modelId, provider: 'deepgram', source: 'carried', costPerMChars, createdAt: new Date(),
  }));
  for (const [id] of rows) expect(TTS_SYSTEM_PROMPT).toContain(id);
  findMany.mockResolvedValueOnce(snapshots);
  expect(await registryValidateCarriedTts()).toEqual({ validated: 3, unvalidated: 0 });
  findMany.mockResolvedValueOnce(snapshots.map(row => ({
    ...row, costPerMChars: row.costPerMChars === 45 ? 40.5 : 45,
  })));
  expect(await registryValidateCarriedTts()).toEqual({ validated: 0, unvalidated: 3 });
});

it('checks the current Inworld character rate independently of the old price', () => {
  const page = '$0.025 per thousand input characters Price cut: $35/M → $25/M';
  const model = { modelId: 'replicate-inworld-realtime-tts-2', displayName: 'Inworld Realtime TTS 2', costPerMChars: 25 };
  expect(TTS_PROVIDERS.replicate?.url).toBe('https://replicate.com/inworld/realtime-tts-2');
  expect(() => validateInworldRate(page, [model])).not.toThrow();
  for (const costPerMChars of [35, 0.025]) {
    expect(() => validateInworldRate(page, [{ ...model, costPerMChars }])).toThrow();
  }
  expect(() => validateInworldRate('$25/M', [model])).toThrow();
  expect(() => validateInworldRate(page, [model, model])).toThrow();
});

it('leaves an earlier Azure carry untouched after a verified retry', async () => {
  const row = { provider: 'azure', modelId: 'azure-tts-neural' };
  findMany.mockResolvedValueOnce([
    { ...row, id: 'retry', source: 'verified', costPerMChars: 15, createdAt: new Date(20) },
    { ...row, id: 'prior', source: 'carried', costPerMChars: 12, createdAt: new Date(10) },
  ]);
  expect(await registryValidateCarriedTts()).toEqual({ validated: 0, unvalidated: 0 });
});

it('keeps Inworld 1.5 prices in history without renewing them', async () => {
  const old = ['max', 'mini'].map((variant, index) => ({
    modelId: 'replicate-inworld-tts-1.5-' + variant, provider: 'replicate',
    costPerMChars: index ? 5 : 10, status: 'active', source: 'seed', createdAt: new Date(),
  }));
  query.mockResolvedValueOnce(old);
  expect(await getLatestTtsPricing()).toMatchObject([
    { status: 'deprecated', costPerMChars: 10 }, { status: 'deprecated', costPerMChars: 5 },
  ]);
  findMany.mockResolvedValueOnce(old).mockResolvedValueOnce([]);
  expect(await carryForwardMissingTts()).toBe(0);
  findMany.mockResolvedValueOnce(old.map(row => ({ ...row, source: 'carried' })));
  expect(await registryValidateCarriedTts()).toEqual({ validated: 0, unvalidated: 0 });
  const current = { ...old[0], modelId: 'replicate-inworld-realtime-tts-2', costPerMChars: 25 };
  query.mockResolvedValueOnce([...old, current]).mockResolvedValueOnce([...old, current]);
  expect(await getCheapestTtsModel('replicate')).toMatchObject({ modelId: current.modelId });
  expect(await getTtsProviderSummaries()).toMatchObject([
    { id: 'replicate', modelCount: 1, cheapestCostPerMChars: 25 },
  ]);
});

it('requires a single Voxtral Mini TTS 3 rate in USD per million characters', () => {
  const source = '# Voxtral Mini TTS 3 Source: /models/voxtral-mini-tts-3-0 ' +
    '## Pricing | Type | USD | EUR | Unit | | --- | --- | --- | --- | | Input | $13 | 11.05€ | /M Chars |';
  const model = { modelId: 'mistral-voxtral-mini-tts-3', displayName: 'Voxtral Mini TTS 3', costPerMChars: 13 };
  expect(TTS_PROVIDERS.mistral).toMatchObject({
    url: 'https://docs.mistral.ai/llms/models/voxtral-mini-tts-3-0/llms.txt',
    requiresBrowser: false,
  });
  expect(() => validateVoxtralRate(source, [model])).not.toThrow();
  expect(() => validateVoxtralRate(source, [model, model])).toThrow();
  expect(() => validateVoxtralRate(source, [{ ...model, modelId: 'mistral-voxtral' }])).toThrow();
  expect(() => validateVoxtralRate(source, [{ ...model, costPerMChars: 11.05 }])).toThrow();
  expect(() => validateVoxtralRate(source.replace('/M Chars', '/Min'), [model])).toThrow();
});

it('preserves the old Voxtral rate separately from the Mini TTS 3 preview', async () => {
  const old = {
    provider: 'mistral', modelId: 'mistral-voxtral', costPerMChars: 16,
    status: 'active', source: 'seed', createdAt: new Date(),
  };
  query.mockResolvedValueOnce([old, {
    ...old, modelId: 'mistral-voxtral-mini-tts-3', status: 'preview', costPerMChars: 13,
  }]);
  const [legacy, preview] = await getLatestTtsPricing();
  expect(legacy).toMatchObject({ status: 'deprecated', costPerMChars: 16 });
  expect(preview).toMatchObject({ status: 'preview', costPerMChars: 13 });
  expect(old.status).toBe('active');
});

it('keeps the last PlayHT price deprecated without changing the original snapshot', async () => {
  const snapshot = {
    provider: 'playht', modelId: 'playht-2', costPerMChars: 30,
    status: 'active', source: 'seed', createdAt: new Date(),
  };
  query.mockResolvedValueOnce([snapshot, {
    ...snapshot, provider: 'openai', modelId: 'openai-tts-1', status: 'preview',
  }]);
  const [retired, current] = await getLatestTtsPricing();
  expect(retired).toMatchObject({ status: 'deprecated', costPerMChars: 30 });
  expect(snapshot.status).toBe('active');
  expect(current?.status).toBe('preview');
});

it('excludes PlayHT from weekly scraping and new carry-forward snapshots', async () => {
  expect(TTS_PROVIDERS.playht).toBeUndefined();
  expect(TTS_SYSTEM_PROMPT).not.toMatch(/playht/i);
  findMany.mockResolvedValueOnce([{ modelId: 'playht-2' }]).mockResolvedValueOnce([]);
  expect(await carryForwardMissingTts()).toBe(0);
});
