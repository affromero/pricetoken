import { getFetcherConfig } from '@/lib/fetcher-config';
import { logUsage } from '@/lib/usage-logger';
import { EXTRACTION_PROVIDERS } from './ai-registry';
import type { ExtractionResult } from './ai-registry';
import { SYSTEM_PROMPT } from './system-prompt';

export interface ExtractedModel {
  modelId: string;
  displayName: string;
  inputPerMTok: number;
  outputPerMTok: number;
  contextWindow?: number;
  maxOutputTokens?: number;
  status?: 'active' | 'deprecated' | 'preview';
  launchDate?: string;
}

export interface ExtractionOutput {
  models: ExtractedModel[];
  usage: { inputTokens: number; outputTokens: number };
  provider: string;
  model: string;
}

export async function extractPricing(
  pricingProvider: string,
  pageText: string
): Promise<ExtractionOutput> {
  const config = await getFetcherConfig();

  const extractionProvider = EXTRACTION_PROVIDERS[config.extractionProvider];
  if (!extractionProvider) {
    throw new Error(`Unknown extraction provider: ${config.extractionProvider}`);
  }

  const apiKey = process.env[extractionProvider.envKey];
  if (!apiKey) {
    throw new Error(`${extractionProvider.envKey} is required for ${extractionProvider.displayName} extraction`);
  }

  const truncated = pageText.slice(0, config.maxTextLength);
  const userPrompt = `Extract ${pricingProvider} model pricing from this page:\n\n${truncated}`;

  const startTime = Date.now();
  let result: ExtractionResult;
  try {
    result = await extractionProvider.extract(apiKey, config.extractionModel, SYSTEM_PROMPT, userPrompt);
  } catch (err) {
    logUsage({
      provider: config.extractionProvider,
      model: config.extractionModel,
      inputTokens: 0,
      outputTokens: 0,
      durationMs: Date.now() - startTime,
      error: err instanceof Error ? err.message : String(err),
      metadata: { pricingProvider },
    });
    throw new Error(
      `Extraction failed with ${config.extractionProvider}/${config.extractionModel}: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  const models = parseModels(result.content, pricingProvider);

  logUsage({
    provider: config.extractionProvider,
    model: config.extractionModel,
    inputTokens: result.usage.inputTokens,
    outputTokens: result.usage.outputTokens,
    durationMs: Date.now() - startTime,
    metadata: { pricingProvider, modelsExtracted: models.length },
  });

  return {
    models,
    usage: result.usage,
    provider: config.extractionProvider,
    model: config.extractionModel,
  };
}

function verifyDeepSeekTiers(page: string, models: ExtractedModel[]) {
  const schedule = 'Peak hours are 01:00 - 04:00 and 06:00 - 10:00 UTC, Monday through Friday, excluding Chinese public holidays. All other hours are off-peak';
  const header = /MODEL deepseek-flash(?: \(\d+\))? deepseek-v4-pro BASE URL/;
  const row = /OFF-PEAK \$([\d.]+) \$([\d.]+) PEAK \$([\d.]+) \$([\d.]+)(?=\s|$)/;
  const input = page.split('1M INPUT TOKENS (CACHE MISS) ')[1]?.match(row);
  const output = page.split('1M OUTPUT TOKENS ')[1]?.match(row);
  if (!header.test(page) || !page.includes(schedule) || !input || !output ||
      input.index !== 0 || output.index !== 0) {
    throw new Error('DeepSeek pricing table or UTC schedule changed');
  }
  for (const model of models) {
    const column = ['deepseek-flash', 'deepseek-v4-pro'].indexOf(model.modelId);
    if (column < 0) continue;
    for (const [rates, price] of [[input, model.inputPerMTok], [output, model.outputPerMTok]] as const) {
      if (price <= 0 || price !== Number(rates[column + 3]) || price / 2 !== Number(rates[column + 1])) {
        throw new Error('Unexpected DeepSeek tier prices for ' + model.modelId);
      }
    }
  }
}

export async function extractKnownPricing(
  provider: string,
  pageText: string,
  knownIds: ReadonlySet<string>
): Promise<ExtractedModel[]> {
  async function attempt() {
    const { models } = await extractPricing(provider, pageText);
    const known = models.filter((model) => knownIds.has(model.modelId));
    if (provider === 'deepseek' && known.length) verifyDeepSeekTiers(pageText, known);
    const unknown = models.length - known.length;
    if (unknown > 0) console.warn(`${provider}: filtered out ${unknown} unknown model(s)`);
    return known;
  }

  const first = await attempt();
  if (first.length > 0) return first;
  console.warn(`${provider}: no known models extracted, retrying once`);
  return attempt();
}

function extractJson(text: string): string {
  const trimmed = text.trim();
  // Strip markdown fences
  const fenced = trimmed.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?\s*```$/);
  if (fenced) return fenced[1]!.trim();
  // Extract JSON array from surrounding text (LLMs sometimes add reasoning)
  const first = trimmed.indexOf('[');
  const last = trimmed.lastIndexOf(']');
  if (first !== -1 && last > first) return trimmed.slice(first, last + 1);
  return trimmed;
}

function parseModels(text: string, pricingProvider: string): ExtractedModel[] {
  try {
    const parsed: unknown = JSON.parse(extractJson(text));
    if (!Array.isArray(parsed)) return [];
    const VALID_STATUSES = ['active', 'deprecated', 'preview'];
    return parsed
      .filter(
        (m): m is ExtractedModel =>
          typeof m === 'object' &&
          m !== null &&
          typeof (m as Record<string, unknown>).modelId === 'string' &&
          typeof (m as Record<string, unknown>).inputPerMTok === 'number' &&
          typeof (m as Record<string, unknown>).outputPerMTok === 'number'
      )
      .map((m) => {
        if (m.status && !VALID_STATUSES.includes(m.status)) {
          m.status = undefined;
        }
        if (m.launchDate && !/^\d{4}-\d{2}-\d{2}$/.test(m.launchDate)) {
          m.launchDate = undefined;
        }
        return m;
      });
  } catch {
    console.warn(`Failed to parse pricing extraction for ${pricingProvider}:`, text.slice(0, 500));
    return [];
  }
}
