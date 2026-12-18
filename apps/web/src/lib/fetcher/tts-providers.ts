import type { ProviderConfig } from './providers';
import type { ExtractedTtsModel } from './tts-extractor';

export function validateVoxtralRate(page: string, models: ExtractedTtsModel[]): void {
  const table = /## Pricing \| Type \| USD \| EUR \| Unit \| \| --- \| --- \| --- \| --- \| \| Input \| \$(\d+(?:\.\d+)?) \| [^|]+ \| \/M Chars \|/;
  const price = Number(page.match(table)?.[1]);
  const model = models[0];
  if (!page.startsWith('# Voxtral Mini TTS 3 Source: /models/voxtral-mini-tts-3-0 ') ||
      models.length !== 1 || model?.modelId !== 'mistral-voxtral-mini-tts-3' ||
      !(price > 0) || price !== model.costPerMChars) {
    throw new Error('Voxtral Mini TTS 3 extraction differs from the USD character rate');
  }
}

export function validateInworldRate(page: string, models: ExtractedTtsModel[]): void {
  const rates = [...page.matchAll(/\$(\d+(?:\.\d+)?) per thousand input characters\b/g)];
  const model = models[0];
  if (models.length !== 1 || model?.modelId !== 'replicate-inworld-realtime-tts-2' ||
      !rates.length || !(model.costPerMChars > 0) ||
      rates.some((rate) => Number(rate[1]) * 1000 !== model.costPerMChars)) {
    throw new Error('Inworld Realtime TTS 2 extraction differs from the USD character rate');
  }
}

export function validateCartesiaRates(page: string, models: ExtractedTtsModel[]): void {
  const text = page.replace(/\s+/g, ' ');
  const tiers = ['Pro', 'Startup', 'Scale'];
  if (!/\bSonic-3\.6\b/i.test(text) || !/Sonic text-to-speech: 1 credit per character\b/i.test(text) ||
      models.length !== tiers.length) {
    throw new Error('Expected Sonic 3.6 character billing and three overage tiers');
  }
  const rates = [...text.matchAll(/\b(Pro|Startup|Scale): \$(\d+(?:\.\d+)?) per 1M credits\b/g)];
  for (const tier of tiers) {
    const matches = rates.filter(rate => rate[1] === tier);
    const price = Number(matches[0]?.[2]);
    const model = models.find(row => row.modelId === 'cartesia-sonic-3-6-' + tier.toLowerCase());
    if (matches.length !== 1 || !(price > 0) || model?.costPerMChars !== price) {
      throw new Error(`Cartesia ${tier} extraction differs from the published overage rate`);
    }
  }
}

export const TTS_PROVIDERS: Record<string, ProviderConfig> = {
  openai: {
    url: 'https://developers.openai.com/api/docs/models/tts-1',
    displayName: 'OpenAI',
    requiresBrowser: false,
  },
  'google-cloud': {
    url: 'https://cloud.google.com/text-to-speech/pricing',
    displayName: 'Google Cloud',
    requiresBrowser: false,
  },
  amazon: {
    url: 'https://aws.amazon.com/polly/pricing/',
    displayName: 'Amazon Polly',
    requiresBrowser: false,
  },
  azure: {
    url: 'https://azure.microsoft.com/en-us/pricing/details/speech/',
    displayName: 'Microsoft Azure',
    requiresBrowser: true,
    fallbackUrls: ['https://learn.microsoft.com/en-us/azure/ai-services/speech-service/text-to-speech'],
    browserOptions: { waitMs: 8000, scrollToBottom: true },
  },
  elevenlabs: {
    url: 'https://elevenlabs.io/pricing/api',
    displayName: 'ElevenLabs',
    requiresBrowser: false,
  },
  deepgram: {
    url: 'https://deepgram.com/pricing',
    displayName: 'Deepgram',
    requiresBrowser: false,
  },
  fal: {
    url: 'https://fal.ai/models?category=text-to-speech',
    displayName: 'FAL',
    requiresBrowser: true,
    fallbackUrls: [
      'https://fal.ai/models/fal-ai/kokoro/american-english',
      'https://fal.ai/models/fal-ai/dia-tts',
      'https://fal.ai/models/fal-ai/f5-tts',
      'https://fal.ai/models/fal-ai/orpheus-tts',
      'https://fal.ai/models/fal-ai/chatterbox/text-to-speech',
      'https://fal.ai/models/xai/tts/v1',
      'https://fal.ai/models/fal-ai/tada/1b/text-to-speech',
      'https://fal.ai/models/fal-ai/tada/3b/text-to-speech',
    ],
    browserOptions: { waitMs: 8000, scrollToBottom: true },
  },
  cartesia: {
    url: 'https://cartesia.ai/pricing',
    displayName: 'Cartesia',
    requiresBrowser: true,
    browserOptions: { waitMs: 8000, scrollToBottom: true },
  },
  mistral: {
    url: 'https://docs.mistral.ai/llms/models/voxtral-mini-tts-3-0/llms.txt',
    displayName: 'Mistral',
    requiresBrowser: false,
  },
  replicate: {
    url: 'https://replicate.com/inworld/realtime-tts-2',
    displayName: 'Replicate',
    requiresBrowser: true,
    browserOptions: { waitForUsdPrice: true },
  },
};
