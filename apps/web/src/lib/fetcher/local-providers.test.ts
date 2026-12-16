import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localCatalog, localProvider } from './local-providers';

const { models, exec } = vi.hoisted(() => ({ models: vi.fn(), exec: vi.fn() }));

vi.mock('thesidedoor-core/runtime/cli-bridge', () => ({
  resolveCliBridgeConfig: () => ({ socketPath: '/run/test' }),
  CliBridgeClient: class {
    models = models;
    exec = exec;
  },
}));

describe('Sidedoor pricing models', () => {
  beforeEach(() => {
    vi.stubEnv('SIDEDOOR_CLI_BRIDGE_SOCKET', '/run/test');
    vi.stubEnv('SIDEDOOR_CLI_BRIDGE_URL', '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetAllMocks();
  });

  it('keeps working providers selectable when one catalog fails', async () => {
    models.mockImplementation(async (provider: string) => {
      if (provider === 'codex') throw new Error('private diagnostic');
      return { models: [{ id: provider, name: provider, private: true }] };
    });
    const catalog = await localCatalog();
    expect(catalog.codex?.models).toEqual([]);
    expect(catalog.codex?.displayName).toContain('unavailable');
    expect(catalog.agy?.models).toEqual([{ id: 'agy', name: 'agy' }]);
    expect(JSON.stringify(catalog)).not.toContain('private');
  });

  it.each(['claude-code', 'codex', 'agy'] as const)('executes the selected %s model', async provider => {
    exec.mockImplementation(async request => ({
      content: request.provider + '/' + request.model,
      model: request.model,
      usage: { inputTokens: 12, outputTokens: 3 },
    }));
    const result = await localProvider(provider).extract('/run/test', 'selected', 'system', 'prompt');
    expect(result.content).toBe(provider + '/selected');
    expect(result.usage.inputTokens).toBe(12);
  });

  it('keeps the settings readable when a second endpoint conflicts', async () => {
    vi.stubEnv('SIDEDOOR_CLI_BRIDGE_URL', 'https://invalid.example');
    expect((await localCatalog()).codex?.models).toEqual([]);
    await expect(localProvider('codex').extract('/run/test', 'm', '', 'p'))
      .rejects.toThrow('local Sidedoor socket');
  });

  it('continues after an empty answer and handles missing usage', async () => {
    exec.mockResolvedValueOnce({ model: 'm' }).mockResolvedValueOnce({ model: 'm', content: 'OK' });
    const run = () => localProvider('codex').extract('/run/test', 'm', '', 'p');
    await expect(run()).rejects.toThrow('empty answer');
    expect((await run()).usage).toEqual({ inputTokens: 0, outputTokens: 0 });
  });

  it('rejects a substituted model', async () => {
    exec.mockResolvedValue({ model: 'different', content: 'result' });
    await expect(localProvider('codex').extract('/run/test', 'selected', 'system', 'prompt'))
      .rejects.toThrow('unexpected model');
  });
});
