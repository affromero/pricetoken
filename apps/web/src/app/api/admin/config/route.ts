import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getFetcherConfig, updateFetcherConfig } from '@/lib/fetcher-config';
import { EXTRACTION_PROVIDERS, getProviderCatalog, usesLocalBridge } from '@/lib/fetcher/ai-registry';

export async function GET() {
  try {
    const config = await getFetcherConfig();
    return NextResponse.json({ data: config, providers: await getProviderCatalog() });
  } catch (err) {
    console.error('GET /api/admin/config error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();

    // Manual validation
    const update: Record<string, unknown> = {};

    if ('extractionProvider' in body) {
      if (typeof body.extractionProvider !== 'string' || !Object.hasOwn(EXTRACTION_PROVIDERS, body.extractionProvider)) {
        return NextResponse.json(
          { error: `Invalid provider. Must be one of: ${Object.keys(EXTRACTION_PROVIDERS).join(', ')}` },
          { status: 400 }
        );
      }
      update.extractionProvider = body.extractionProvider;
    }

    if ('extractionModel' in body) {
      if (typeof body.extractionModel !== 'string') {
        return NextResponse.json({ error: 'extractionModel must be a string' }, { status: 400 });
      }
      update.extractionModel = body.extractionModel;
    }

    if ('maxTextLength' in body) {
      if (typeof body.maxTextLength !== 'number' || body.maxTextLength < 1000 || body.maxTextLength > 100000) {
        return NextResponse.json({ error: 'maxTextLength must be a number between 1000 and 100000' }, { status: 400 });
      }
      update.maxTextLength = body.maxTextLength;
    }

    if ('enabled' in body) {
      if (typeof body.enabled !== 'boolean') {
        return NextResponse.json({ error: 'enabled must be a boolean' }, { status: 400 });
      }
      update.enabled = body.enabled;
    }

    if ('verificationAgents' in body) {
      if (!Array.isArray(body.verificationAgents)) {
        return NextResponse.json({ error: 'verificationAgents must be an array' }, { status: 400 });
      }
      for (const agent of body.verificationAgents) {
        if (
          typeof agent !== 'object' ||
          agent === null ||
          typeof agent.provider !== 'string' ||
          typeof agent.model !== 'string'
        ) {
          return NextResponse.json(
            { error: 'Each verification agent must have provider and model strings' },
            { status: 400 }
          );
        }
        if (!Object.hasOwn(EXTRACTION_PROVIDERS, agent.provider)) {
          return NextResponse.json(
            { error: `Invalid verification agent provider: ${agent.provider}` },
            { status: 400 }
          );
        }
      }
      update.verificationAgents = body.verificationAgents;
    }

    if ('arbitratorAgent' in body) {
      if (body.arbitratorAgent === null) {
        update.arbitratorAgent = null;
      } else if (
        typeof body.arbitratorAgent === 'object' &&
        typeof body.arbitratorAgent.provider === 'string' &&
        typeof body.arbitratorAgent.model === 'string'
      ) {
        if (!Object.hasOwn(EXTRACTION_PROVIDERS, body.arbitratorAgent.provider)) {
          return NextResponse.json(
            { error: `Invalid arbitrator provider: ${body.arbitratorAgent.provider}` },
            { status: 400 }
          );
        }
        update.arbitratorAgent = body.arbitratorAgent;
      } else {
        return NextResponse.json(
          { error: 'arbitratorAgent must be null or {provider, model}' },
          { status: 400 }
        );
      }
    }

    if (Object.keys(update).length === 0) {
      return NextResponse.json({ error: 'No valid fields to update' }, { status: 400 });
    }

    if (usesLocalBridge && ['extractionProvider', 'extractionModel', 'verificationAgents', 'arbitratorAgent']
      .some((key) => key in update)) {
      const selected: { provider: string; model: string }[] = [];
      if ('extractionProvider' in update || 'extractionModel' in update) {
        const current = await getFetcherConfig();
        selected.push({
          provider: body.extractionProvider ?? current.extractionProvider,
          model: body.extractionModel ?? current.extractionModel,
        });
      }
      if (body.verificationAgents) selected.push(...body.verificationAgents);
      if (body.arbitratorAgent) selected.push(body.arbitratorAgent);
      const catalog = selected.length ? await getProviderCatalog() : undefined;
      for (const { provider, model } of selected) {
        if (!catalog || !Object.hasOwn(catalog, provider) || !catalog[provider]?.models.some((item) => item.id === model)) {
          return NextResponse.json({ error: 'Select an available local model for each role.' }, { status: 400 });
        }
      }
    }
    const config = await updateFetcherConfig(update);
    return NextResponse.json({ data: config });
  } catch (err) {
    console.error('PATCH /api/admin/config error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
