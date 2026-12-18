import type { BrowserFetchOptions } from './providers';
import { readFileSync } from 'node:fs';

const MAX_TEXT_LENGTH = 30_000;
const DEFAULT_BROWSER_WAIT_MS = 5_000;

export function checkBrowserMemory(): void {
  const read = (file: string) => readFileSync('/sys/fs/cgroup/memory.' + file, 'utf8').trim();
  const limit = Number(read('max'));
  const current = Number(read('current'));
  const inactive = Number(read('stat').match(/^inactive_file (\d+)$/m)?.[1]);
  if (!Number.isSafeInteger(limit) || limit <= 0 || !Number.isSafeInteger(current) ||
      current < 0 || !Number.isSafeInteger(inactive) || inactive < 0 || inactive > current) {
    throw new Error('Invalid browser memory accounting');
  }
  if (current - inactive >= limit * 0.8) {
    throw new Error('Browser stopped at the container memory threshold');
  }
}

const GROK_VIDEO = 'https://docs.grok.com/developers/models.md#video';
const GROK_GENERATION = 'https://docs.grok.com/developers/model-capabilities/video/generation.md';

export async function fetchPricingPage(url: string): Promise<string> {
  if (url === GROK_VIDEO) {
    const [page, guide] = await Promise.all([fetchSource(url), fetchSource(GROK_GENERATION)]);
    const sections = page.split(/^### Image & Video Pricing\r?$/m);
    const table = sections[1]?.trim().split(/\r?\n\s*\r?\n/)[0] ?? '';
    const rows = table.split(/\r?\n/).filter(line => line.split('|')[1]?.trim() === 'grok-imagine-video');
    const rate = /^\| grok-imagine-video \| \$(\d+\.\d+) \/ sec \|$/.exec(rows[0] ?? '')?.[1];
    if (sections.length !== 2 || rows.length !== 1 || !rate || !Number.isFinite(Number(rate)) || Number(rate) <= 0) {
      throw new Error('Invalid Grok video pricing');
    }
    const durations = guide.split(/^### Duration\r?$/m);
    const seconds = /^Set `duration` from 1 to ([1-9]\d*) seconds[;.]/.exec(durations[1]?.trim() ?? '')?.[1];
    if (durations.length !== 2 || !seconds) throw new Error('Invalid Grok video duration');
    return 'grok-imagine-video text to video $' + rate + ' per second, maximum duration ' + seconds + ' seconds';
  }
  if (url === 'https://dev.pika.art/llms/pika/pika-2.5/text-to-video') {
    const [text, image] = await Promise.all([fetchSource(url), fetchSource(url.replace('text-to-video', 'image-to-video'))]);
    const rate = pikaRate(text, 'text');
    if (rate !== pikaRate(image, 'image')) throw new Error('Pika input rates disagree');
    return 'pika-2.5-1080p text and image to video $' + rate +
      ' per second for the maximum duration of 10 seconds';
  }
  return fetchSource(url);
}

async function fetchSource(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'PriceToken/1.0 (https://pricetoken.ai)',
      'Accept-Language': 'en-US,en;q=0.9',
    },
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: HTTP ${res.status}`);
  }

  const html = await res.text();
  if (url === GROK_VIDEO || url === GROK_GENERATION) return html;
  if (url.startsWith('https://dev.pika.art/llms/')) return html;
  if (url === 'https://docs.ltx.io/pricing.md') return ltxPricing(html);
  if (url === 'https://docs.grok.com/developers/models.md#image') return html;
  if (url === 'https://docs.grok.com/developers/models.md') {
    // HTML stripping would consume Markdown comparisons like "< 200k".
    const table = html.split('### Text API Pricing')[1]?.trim().split(/\r?\n\s*\r?\n/)[0];
    const header = '| Model | Context | Input / 1M tokens | Cached input / 1M tokens | Output / 1M tokens |';
    const rows = table?.split(/\r?\n/) ?? [];
    const base = rows.filter(row =>
      /^\| grok-[\d.]+ \(< 200k prompt tokens\) \| \d+[kM] \| (?:\$\d+\.\d+ \| ){2}\$\d+\.\d+ \|$/.test(row)
    );
    const separator = '| --- | --- | --- | --- | --- |';
    if (rows[0] !== header || rows[1] !== separator ||
        base.filter(row => row.startsWith('| grok-4.7 ')).length !== 1) {
      throw new Error('Unexpected Grok text pricing table or base tier');
    }
    return [header, separator, ...base].join('\n');
  }
  if (url === 'https://cloud.google.com/model-garden/pricing#imagen') {
    return imagenPricing(html);
  }
  return stripHtml(html);
}

function pikaRate(markdown: string, mode: 'text' | 'image'): string {
  const lines = markdown.replaceAll('`', '').split(/\r?\n/);
  const rates = lines.filter(line => line.startsWith('- 1080p:'));
  const rate = rates[0]?.match(/^- 1080p: \$(\d+\.\d+) per second$/)?.[1];
  const model = mode === 'text' ? 'pika-2.5' : 'pika/pika-2.5/image-to-video';
  if (!lines.includes('- Model ID: ' + model) ||
      !lines.includes('| duration_s | 5, 10 | 5 |') ||
      rates.length !== 1 || !rate || Number(rate) <= 0) {
    throw new Error('Invalid Pika 2.5 duration or 1080p rate');
  }
  return rate;
}

function ltxPricing(markdown: string): string {
  const section = markdown.split(/^## Text-to-Video\s*$/m)[1]?.split(/^## /m)[0];
  const rows = section?.split(/\r?\n/).filter(line => line.startsWith('|')) ?? [];
  if (rows[0]?.replace(/\s+/g, ' ') !== '| Model | Resolution | Cost per second |') {
    throw new Error('Unexpected LTX text-to-video pricing table');
  }
  const rates = new Map<string, string>();
  let model = '';
  for (const row of rows.slice(2)) {
    const [, label, resolution, price] = row.replace(/[\x60*\\]/g, '').split('|').map(cell => cell.trim());
    if (label) model = label;
    if (!/^ltx-2-3-(fast|pro)$/.test(model)) continue;
    const size = resolution?.split(' ')[0];
    if (size !== '1920x1080' && size !== '3840x2160') continue;
    const id = model.replace('2-3', '2.3') + (size === '1920x1080' ? '-1080p' : '-4k');
    if (!price || !/^\$\d+\.\d+$/.test(price) || rates.has(id)) {
      throw new Error('Invalid or duplicate LTX video rate');
    }
    rates.set(id, price);
  }
  if (rates.size !== 4) throw new Error('Incomplete LTX video rates');
  // Maximum text-to-video clip lengths from https://docs.ltx.io/models/ltx-2-3
  return Array.from(rates, ([id, price]) => {
    const seconds = id === 'ltx-2.3-fast-1080p' ? 20 : 10;
    return `${id} ${price} per second, maximum duration ${seconds} seconds`;
  }).join('\n');
}

function imagenPricing(html: string): string {
  const start = html.indexOf('id="imagen"');
  const end = html.indexOf('id="veo"', start);
  if (start < 0 || end < 0) throw new Error('Missing Google Cloud Imagen section');
  const rows = (html.slice(start, end).match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) ?? [])
    .map((row) => stripHtml(row));
  if (!rows[0]?.includes('Price / 1 count (USD)')) {
    throw new Error('Unexpected Google Cloud Imagen billing unit');
  }
  const rates = rows.filter((row) => /^Imagen \d.*? Image generation\b/.test(row));
  if (!rates.length || rates.some((row) => !/ Image \$\d+(?:\.\d+)?$/.test(row))) {
    throw new Error('Missing Google Cloud Imagen generation rates');
  }
  return ['Google Cloud Imagen generation, USD per output image', ...rates].join('\n');
}

export async function fetchPricingPageWithBrowser(
  url: string,
  options?: BrowserFetchOptions
): Promise<string> {
  const waitMs = options?.waitMs ?? DEFAULT_BROWSER_WAIT_MS;
  const scrollToBottom = options?.scrollToBottom ?? false;
  const waitForSelector = options?.waitForSelector;

  const guard = process.env.PRICETOKEN_BROWSER_MEMORY_GUARD === '1';
  if (guard) checkBrowserMemory();
  const puppeteer = await import('puppeteer-core');
  const browser = await puppeteer.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });
  let timer: ReturnType<typeof setInterval> | undefined;
  const scrape = async (onCrash: (error: Error) => void) => {
    const page = await browser.newPage();
    page.once('error', onCrash);
    if (options?.klingBalance || new URL(url).hostname === 'replicate.com') {
      await page.setRequestInterception(true);
      page.on('request', request => {
        const skip = ['image', 'media', 'font'].includes(request.resourceType());
        void (skip ? request.abort() : request.continue()).catch(onCrash);
      });
    }
    await page.setViewport({ width: 1280, height: 800 });
    await page.setUserAgent(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36'
    );
    await page.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' });
    const response = await page.goto(url, {
      waitUntil: options?.waitForUsdPrice || options?.klingBalance ? 'domcontentloaded' : 'networkidle2',
      timeout: options?.waitForUsdPrice || options?.klingBalance ? 30_000 : 90_000,
    });
    if (response && !response.ok()) {
      throw new Error(`Failed to fetch ${url}: HTTP ${response.status()}`);
    }

    if (options?.klingBalance) {
      await page.waitForFunction(() => /Units\/s/i.test(document.body.innerText), { timeout: 15000 });
      await page.evaluate(() => {
        for (const tab of document.querySelectorAll<HTMLElement>('*')) {
          if (!tab.children.length && tab.innerText === 'Balance' && tab.offsetWidth) tab.click();
        }
      });
      await page.waitForFunction(() => {
        const tables = Array.from(document.querySelectorAll('table')).filter(t => t.offsetWidth);
        return tables.length && tables.every(t => /\$[\d.]+\/s/.test(t.innerText) && !/Units\/s/i.test(t.innerText));
      }, { timeout: 15000 });
      const rows = await page.evaluate(() => Array.from(document.querySelectorAll('table'))
        .filter(table => table.offsetWidth)
        .flatMap(table => Array.from(table.rows, row => Array.from(row.cells, cell => {
          cell.querySelectorAll('.cell-badge').forEach(badge => badge.parentElement?.remove());
          return cell.innerText.trim().replace(/\s+/g, ' ');
        }).join(' | '))).join('\n'));
      if (!/Kling/i.test(rows) || !/\$\d+(?:\.\d+)?\/s/.test(rows) || /Units\/s/i.test(rows)) {
        throw new Error('Missing Kling USD video rates');
      }
      // Model limits and API names from https://kling.ai/llms.txt.
      // Only attach metadata for exact models present in the live balance table.
      const limits = [
        ['Kling 3.0', 'Kling 3.0 (API kling-v3) maximum duration 15 seconds. PriceToken tracks both aliases kling-3.0-1080p and kling-v3-1080p.'],
        ['Kling 3.0 Omni', 'Kling 3.0 Omni (API kling-v3-omni) maximum duration 15 seconds.'],
        ['Kling O1', 'Kling O1 (API kling-video-o1) maximum duration 10 seconds.'],
      ] as const;
      const names = new Set(rows.split('\n').map(line => line.split(' | ')[0]));
      const present = limits.filter(([name]) => names.has(name));
      if (!present.length || !rows.includes('Price (1080p)')) {
        throw new Error('Missing tracked Kling 1080p table');
      }
      return [
        rows,
        'Kling 1080p base rates exclude native audio and video input. Use the Price (1080p) column.',
        ...present.map(([, description]) => description),
      ].join('\n');
    }
    if (waitForSelector) {
      try {
        await page.waitForSelector(waitForSelector, { timeout: 15_000 });
      } catch {
        // Selector didn't appear — continue with whatever rendered
      }
    }

    if (scrollToBottom) {
      await autoScroll(page);
    }

    if (options?.waitForUsdPrice) {
      // Replicate can render a free offer before the paid model rate.
      await page.waitForFunction(
        () => /\$\s*0*(?:[1-9]|\.\d*[1-9])/.test(document.body.innerText),
        { timeout: 15_000 }
      );
    }

    await new Promise((r) => setTimeout(r, waitMs));
    const html = await page.content();
    return stripHtml(html, options?.modelArkSection);
  };
  try {
    if (guard) checkBrowserMemory();
    return await new Promise<string>((resolve, reject) => {
      scrape(reject).then(resolve, reject);
      if (!guard) return;
      timer = setInterval(() => {
        try {
          checkBrowserMemory();
        } catch (error) {
          reject(error);
        }
      }, 150);
    });
  } finally {
    clearInterval(timer);
    await browser.close();
  }
}

async function autoScroll(page: { evaluate: (fn: () => Promise<void>) => Promise<void> }): Promise<void> {
  await page.evaluate(async () => {
    await new Promise<void>((resolve) => {
      let totalHeight = 0;
      const distance = 400;
      const timer = setInterval(() => {
        window.scrollBy(0, distance);
        totalHeight += distance;
        if (totalHeight >= document.body.scrollHeight || totalHeight > 10_000) {
          clearInterval(timer);
          resolve();
        }
      }, 150);
    });
  });
}

export function stripHtml(html: string, section?: BrowserFetchOptions['modelArkSection']): string {
  const text = html
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!section) return text.slice(0, MAX_TEXT_LENGTH);
  const normalized = text.replace(/\u200b/g, '').replace(/\s+/g, ' ');
  const start = normalized.search(new RegExp(`${section} generation models Pricing\\b`, 'i'));
  if (start < 0) throw new Error(`Missing ModelArk ${section} pricing section`);
  const content = normalized.slice(start).split(/ (?=\w+ generation models Pricing\b)/i, 1)[0]!;
  const excerpt = content.slice(0, MAX_TEXT_LENGTH);
  const model = section === 'image' ? /seedream/i : /seedance/i;
  if (!model.test(excerpt) || !/\$\s*\d/.test(excerpt)) {
    throw new Error(`Missing ModelArk ${section} rates`);
  }
  return excerpt;
}
