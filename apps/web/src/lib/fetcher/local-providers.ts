import {
  CliBridgeClient,
  resolveCliBridgeConfig,
  type CliBridgeProvider,
} from 'thesidedoor-core/runtime/cli-bridge';

// The host runs one extraction at a time per site. Queue parallel reviewers.
let available = Promise.resolve();

const localNames = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
  agy: 'Antigravity',
} as const;

export function localProvider(provider: CliBridgeProvider) {
  return {
    displayName: localNames[provider],
    envKey: 'SIDEDOOR_CLI_BRIDGE_SOCKET',
    models: [],
    async extract(socket: string, model: string, systemPrompt: string, prompt: string) {
      if (!socket.trim() || socket !== process.env.SIDEDOOR_CLI_BRIDGE_SOCKET || !model.trim()) {
        throw new Error('Select a local model and configure its socket');
      }
      const pending = available.then(() => connect().exec({
        provider, model, prompt, systemPrompt, timeoutMs: 210000,
      }));
      available = pending.then(() => undefined, () => undefined);
      const result = await pending;
      if (result.model !== model || !result.content?.trim()) {
        throw new Error('The local provider returned an unexpected model or empty answer');
      }
      return {
        content: result.content,
        usage: {
          inputTokens: result.usage?.inputTokens ?? 0,
          outputTokens: result.usage?.outputTokens ?? 0,
        },
      };
    },
  };
}

function connect() {
  const config = resolveCliBridgeConfig(process.env);
  if (!config || !process.env.SIDEDOOR_CLI_BRIDGE_SOCKET || process.env.SIDEDOOR_CLI_BRIDGE_URL) {
    throw new Error('Configure a local Sidedoor socket');
  }
  return new CliBridgeClient(config);
}

export async function localCatalog() {
  const names = Object.keys(localNames) as CliBridgeProvider[];
  return Object.fromEntries(await Promise.all(names.map(async (provider) => {
    const displayName = localNames[provider];
    try {
      const result = await connect().models(provider, AbortSignal.timeout(10000));
      if (result.error || !result.models.length) throw new Error('Model discovery failed');
      const models = result.models.map(({ id, name }) => ({ id, name }));
      return [provider, { displayName, models }] as const;
    } catch {
      console.warn('Local model discovery unavailable for', provider);
      return [provider, { displayName: displayName + ' (unavailable)', models: [] }] as const;
    }
  })));
}
