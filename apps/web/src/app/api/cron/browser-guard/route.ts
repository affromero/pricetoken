import { checkBrowserMemory } from '../../../../lib/fetcher/scraper';

export function POST(request: Request): Response {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return new Response(null, { status: 401 });
  }
  if (process.env.PRICETOKEN_BROWSER_MEMORY_GUARD !== '1') {
    return new Response(null, { status: 503 });
  }
  try {
    checkBrowserMemory();
    return new Response(null, { status: 204, headers: { 'X-Browser-Guard': 'v1' } });
  } catch {
    return new Response(null, { status: 503 });
  }
}
