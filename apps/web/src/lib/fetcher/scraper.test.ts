import { afterEach, describe, it, expect, vi } from 'vitest';
import * as fs from 'node:fs';
import { EventEmitter } from 'node:events';
import { VIDEO_PROVIDERS } from './providers';
import { fetchPricingPage, fetchPricingPageWithBrowser, stripHtml } from './scraper';
import { grokImageRows, IMAGE_PRICING_PROVIDERS } from './image-providers';

vi.mock('node:fs', () => ({ readFileSync: vi.fn() }));
vi.mock('puppeteer-core', async () => {
  const { EventEmitter } = await import('node:events');
  const mockPage = Object.assign(new EventEmitter(), {
    setUserAgent: vi.fn(),
    setExtraHTTPHeaders: vi.fn(),
    setViewport: vi.fn(),
    setRequestInterception: vi.fn(),
    goto: vi.fn(),
    waitForFunction: vi.fn(),
    content: vi.fn().mockResolvedValue('<html><body><p>Model pricing $5.00</p></body></html>'),
    waitForSelector: vi.fn(),
    evaluate: vi.fn().mockResolvedValue(undefined),
  });
  const mockBrowser = {
    newPage: vi.fn().mockResolvedValue(mockPage),
    close: vi.fn(() => mockPage.removeAllListeners()),
  };
  return {
    launch: vi.fn().mockResolvedValue(mockBrowser),
  };
});

describe('stripHtml', () => {
  it('keeps ModelArk headings and prices together beyond the generic text limit', () => {
    const html = 'x'.repeat(31000) + '<h2>Video generation models</h2>Pricing Seedance $7 per million tokens ' +
      '<h2>Image generation models\u200b</h2>Pricing Input image Output image Seedream Free $0.04';
    expect(stripHtml(html, 'video')).toBe('Video generation models Pricing Seedance $7 per million tokens');
    expect(stripHtml(html, 'image')).toBe('Image generation models Pricing Input image Output image Seedream Free $0.04');
    expect(() => stripHtml('Image generation models Pricing Seedream', 'image')).toThrow('Missing ModelArk image rates');
    expect(() => stripHtml('Seedance $5', 'video')).toThrow('Missing ModelArk video pricing section');
  });

  it('removes script and style tags with content', () => {
    const html = '<p>hello</p><script>alert(1)</script><style>.x{}</style><p>world</p>';
    expect(stripHtml(html)).toBe('hello world');
  });

  it('truncates to 30000 characters', () => {
    const html = '<p>' + 'a'.repeat(40_000) + '</p>';
    expect(stripHtml(html).length).toBeLessThanOrEqual(30_000);
  });
});

describe('fetchPricingPage', () => {
  it('checks both Pika API modes and excludes the shorter 5s tier', async () => {
    const text = [
      '- Model ID: `pika-2.5`',
      '| `duration_s` | `5`, `10` | `5` |',
      '- 1080p: $0.06 per second',
      '- 1080p · 5s: $0.09 per second',
    ].join('\n');
    const image = text.replace('pika-2.5', 'pika/pika-2.5/image-to-video');
    const config = VIDEO_PROVIDERS.pika!;
    expect(config.requiresBrowser).toBeUndefined();
    let imageDoc = image;
    vi.stubGlobal('fetch', async (url: string) =>
      new Response(url.endsWith('/image-to-video') ? imageDoc : text));
    try {
      expect(await fetchPricingPage(config.url)).toBe(
        'pika-2.5-1080p text and image to video $0.06 per second for the maximum duration of 10 seconds'
      );
      for (imageDoc of [text, image + '\n' + image, image.replace('10', '15'),
        image.replace('$0.06', '$0.07'), image.replace('per second', 'per minute'),
        image.replace('1080p:', '720p:')]) {
        await expect(fetchPricingPage(config.url)).rejects.toThrow('Pika');
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('isolates registered LTX text-to-video rates and rejects ambiguous tables', async () => {
    const page = [
      '## Text-to-Video',
      '| Model | Resolution | Cost per second |',
      '| --- | --- | --- |',
      '| **ltx-2-5-fast** | 1920x1080 | $0.13 |',
      '| **ltx-2-3-fast** | 1280x720 | $0.03 |',
      '| | 1920x1080 / 1080x1920 | \\$0.06 |',
      '| | 3840x2160 | $0.24 |',
      '| **ltx-2-3-pro** | 1280x720 | $0.04 |',
      '| | 1920x1080 | $0.08 |',
      '| | 3840x2160 | $0.32 |',
      '## Image-to-Video',
      '| **ltx-2-3-pro** | 3840x2160 | $0.99 |',
    ].join('\n');
    const config = VIDEO_PROVIDERS.ltx!;
    expect(config.requiresBrowser).toBeUndefined();
    const fetch = vi.fn(async () => new Response(page));
    vi.stubGlobal('fetch', fetch);
    try {
      expect(await fetchPricingPage(config.url)).toBe([
        'ltx-2.3-fast-1080p $0.06 per second, maximum duration 20 seconds',
        'ltx-2.3-fast-4k $0.24 per second, maximum duration 10 seconds',
        'ltx-2.3-pro-1080p $0.08 per second, maximum duration 10 seconds',
        'ltx-2.3-pro-4k $0.32 per second, maximum duration 10 seconds',
      ].join('\n'));
      for (const broken of [page.replace('3840x2160', '2560x1440'),
        page.replace('1280x720', '1920x1080'), page.replace('second', 'minute')]) {
        fetch.mockResolvedValueOnce(new Response(broken));
        await expect(fetchPricingPage(config.url)).rejects.toThrow('LTX');
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('pairs only the base Grok video rate with the text generation duration', async () => {
    const config = VIDEO_PROVIDERS.xai!;
    expect(config.requiresBrowser).toBeUndefined();
    const base = '| grok-imagine-video | $0.050 / sec |';
    const table = ['### Image & Video Pricing', '', '| Model | Cost |', '| --- | --- |',
      '| grok-imagine-image | $0.02 / image |', '| grok-imagine-video-1.5 | $0.080 / sec |',
      base, '| grok-imagine-video-1.5-lite | $0.020 / sec |'].join('\r\n');
    const guide = '### Duration\n\nSet `duration` from 1 to 15 seconds; reference allows up to 10 seconds.';
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const read = (prices: string, duration: string) => {
      fetch.mockResolvedValueOnce(new Response(prices)).mockResolvedValueOnce(new Response(duration));
      return fetchPricingPage(config.url);
    };
    try {
      expect(await read(table, guide)).toBe('grok-imagine-video text to video $0.050 per second, maximum duration 15 seconds');
      for (const invalid of [table.replace(base, ''), table.replace('###', '##'), table + '\n' + table,
        table + '\n' + base, table + '\n' + base.replace('sec', 'min'), table.replace('0.050', '0.000'),
        table.replace(base, base.replace('sec', 'min'))]) {
        await expect(read(invalid, guide)).rejects.toThrow('Invalid Grok video pricing');
      }
      for (const invalid of ['', guide.replace('15 seconds', '15 minutes'), guide + '\n' + guide]) {
        await expect(read(table, invalid)).rejects.toThrow('Invalid Grok video duration');
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps both Grok image prices separate from text and video rates', async () => {
    const base = '| grok-imagine-image | $0.02 / image |';
    const newer = '| grok-imagine-image-2.0 | $0.04 / image |';
    const page = ['Grok (< 200k tokens)', '### Image & Video Pricing', '',
      '| Model | Cost |', '| --- | --- |', base, newer, '| grok-imagine-video | $0.05 / sec |'].join('\n');
    vi.stubGlobal('fetch', async () => new Response(page));
    try {
      const source = await fetchPricingPage(IMAGE_PRICING_PROVIDERS.xai!.url);
      expect([...grokImageRows(source)]).toEqual([['grok-imagine-image', 0.02], ['grok-imagine-image-2.0', 0.04]]);
      for (const invalid of [source.replace(newer, ''), source.replace(base, newer),
        source.replace('0.02', '0.00'), source.replace('/ image', '/ sec')]) {
        expect(() => grokImageRows(invalid)).toThrow(/Grok image/);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('keeps Grok base pricing separate from long context and dated variants', async () => {
    const url = 'https://docs.grok.com/developers/models.md';
    const header = '| Model | Context | Input / 1M tokens | Cached input / 1M tokens | Output / 1M tokens |';
    const base = '| grok-4.7 (< 200k prompt tokens) | 500k | $2.00 | $0.50 | $6.00 |';
    const page = ['### Text API Pricing', '', header, '| --- | --- | --- | --- | --- |',
      base, base.replace('<', '≥'), base.replace('4.7', '4.20-0309-reasoning'), '', 'Other prices'].join('\n');
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    try {
      fetch.mockResolvedValueOnce(new Response(page));
      const text = await fetchPricingPage(url);
      expect(text).toContain(base);
      expect(text).not.toMatch(/≥|0309|Other prices/);
      for (const invalid of [
        page.replace('Input /', 'Batch /'), page.replace('<', '≥'),
        page.replace(base, base + '\n' + base), '<html></html>',
      ]) {
        fetch.mockResolvedValueOnce(new Response(invalid));
        await expect(fetchPricingPage(url)).rejects.toThrow('Grok text pricing');
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('isolates Imagen generation before truncation and rejects changed billing units', async () => {
    const url = IMAGE_PRICING_PROVIDERS.google!.url;
    const html = 'x'.repeat(40000) + '<div id="imagen"><table>' +
      '<tr><th>Price / 1 count (USD)</th></tr>' +
      '<tr><td>Imagen 4</td><td>Upscaling</td><td>Image $0.06</td></tr>' +
      '<tr><td>Imagen 4</td><td>Image generation</td><td>Image $0.04</td></tr>' +
      '</table></div><div id="veo">Veo $0.40</div>';
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    try {
      fetch.mockResolvedValueOnce(new Response(html));
      expect(await fetchPricingPage(url)).toBe(
        'Google Cloud Imagen generation, USD per output image\nImagen 4 Image generation Image $0.04'
      );
      for (const changed of [html.replace('USD', 'EUR'), html.replace('imagen', 'other'),
        html.replace('$0.04', 'unavailable'), html.replace('veo', 'other')]) {
        fetch.mockResolvedValueOnce(new Response(changed));
        await expect(fetchPricingPage(url)).rejects.toThrow('Google Cloud Imagen');
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('rejects non-OK responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 404 })
    );
    await expect(fetchPricingPage('https://example.com')).rejects.toThrow('HTTP 404');
    vi.unstubAllGlobals();
  });
});

describe('fetchPricingPageWithBrowser', () => {
  const noWait = { waitMs: 0 };
  it('blocks Replicate media while allowing pricing scripts and data', async () => {
    const puppeteer = await import('puppeteer-core');
    const page = await (await puppeteer.launch()).newPage();
    const allowed: string[] = [];
    const blocked: string[] = [];
    vi.mocked(page.goto).mockImplementationOnce(async () => {
      for (const type of ['image', 'media', 'font', 'script', 'xhr', 'fetch']) {
        EventEmitter.prototype.emit.call(page, 'request', {
          resourceType: () => type,
          abort: async () => blocked.push(type),
          continue: async () => allowed.push(type),
        });
      }
      return null;
    });
    await fetchPricingPageWithBrowser('https://replicate.com/veed/fabric-1.0', noWait);
    expect(blocked).toEqual(['image', 'media', 'font']);
    expect(allowed).toEqual(['script', 'xhr', 'fetch']);
  });
  it('keeps the Kling resolution headings and older model rows for extraction', async () => {
    const source = VIDEO_PROVIDERS.kling!;
    const puppeteer = await import('puppeteer-core');
    const page = await (await puppeteer.launch()).newPage();
    const rows = [
      'Model | Features | Price (720p) | Price (1080p)',
      'Kling 3.0 | No Native Audio | $0.084/s | $0.112/s',
      'Kling 3.0 Omni | No Reference Video Input x No Native Audio | $0.084/s | $0.112/s',
      'Kling O1 | No Reference Video Input | $0.084/s | $0.112/s',
    ].join('\n');
    vi.mocked(page.evaluate).mockResolvedValueOnce(undefined).mockResolvedValueOnce(rows);
    const result = await fetchPricingPageWithBrowser(source.url, source.browserOptions);
    expect(result).toContain(rows);
    expect(result).toContain('kling-3.0-1080p and kling-v3-1080p');
    expect(result).toContain('kling-v3-omni) maximum duration 15 seconds');
    expect(result).toContain('kling-video-o1) maximum duration 10 seconds');
    vi.mocked(page.evaluate).mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce('Price (1080p)\nKling 3.0 Turbo | $0.14/s');
    await expect(fetchPricingPageWithBrowser(source.url, source.browserOptions))
      .rejects.toThrow('Missing tracked Kling 1080p table');
  });
  it.each(['Kling $500', 'Kling $0.1/s 3 Units/s', 'Other $0.1/s'])(
    'rejects incomplete Kling balance tables containing %s', async rows => {
      const puppeteer = await import('puppeteer-core');
      const page = await (await puppeteer.launch()).newPage();
      vi.mocked(page.evaluate).mockResolvedValueOnce(undefined).mockResolvedValueOnce(rows);
      await expect(fetchPricingPageWithBrowser(VIDEO_PROVIDERS.kling!.url, { klingBalance: true }))
        .rejects.toThrow('Missing Kling USD video rates');
    }
  );
  it('rejects a crashed renderer during navigation and closes the browser', async () => {
    const puppeteer = await import('puppeteer-core');
    const browser = await puppeteer.launch();
    const page = await browser.newPage();
    vi.mocked(page.goto).mockImplementationOnce(() => {
      page.emit('error', new Error('Page crashed!'));
      return new Promise<never>(() => {});
    });
    await expect(fetchPricingPageWithBrowser('https://example.com', noWait))
      .rejects.toThrow('Page crashed!');
    expect(browser.close).toHaveBeenCalled();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it('closes a pending browser when active container memory reaches the limit', async () => {
    vi.stubEnv('PRICETOKEN_BROWSER_MEMORY_GUARD', '1');
    vi.useFakeTimers();
    let current = 850;
    vi.mocked(fs.readFileSync).mockImplementation((file) => {
      if (String(file).endsWith('.stat')) return 'inactive_file 100';
      return String(file).endsWith('.max') ? '1000' : String(current);
    });
    const puppeteer = await import('puppeteer-core');
    const browser = await puppeteer.launch({});
    const pending = fetchPricingPageWithBrowser('https://example.com', { waitMs: 5000 });
    const failed = expect(pending).rejects.toThrow('container memory threshold');
    await vi.advanceTimersByTimeAsync(100);
    current = 900;
    await vi.advanceTimersByTimeAsync(150);
    await failed;
    expect(browser.close).toHaveBeenCalled();
    await vi.runAllTimersAsync();
  });

  it('launches browser, navigates, and returns stripped HTML', async () => {
    const result = await fetchPricingPageWithBrowser('https://example.com/pricing', noWait);

    const puppeteer = await import('puppeteer-core');
    expect(puppeteer.launch).toHaveBeenCalledWith(
      expect.objectContaining({ headless: true })
    );
    expect(result).toContain('Model pricing $5.00');
  });

  it('rejects a rendered error page even if it contains pricing text', async () => {
    const puppeteer = await import('puppeteer-core');
    const page = await (await puppeteer.launch()).newPage();
    vi.mocked(page.goto, { partial: true }).mockResolvedValueOnce({
      ok: () => false, status: () => 404,
    });
    await expect(fetchPricingPageWithBrowser('https://example.com', noWait))
      .rejects.toThrow('HTTP 404');
  });

  it('rejects a missing price instead of extracting unrelated page content', async () => {
    const puppeteer = await import('puppeteer-core');
    const page = await (await puppeteer.launch()).newPage();
    vi.mocked(page.waitForFunction).mockRejectedValueOnce(new Error('No visible price'));
    await expect(fetchPricingPageWithBrowser('https://example.com', {
      ...noWait, waitForUsdPrice: true,
    })).rejects.toThrow('No visible price');
  });

  it('ignores free offers until a paid model price appears', async () => {
    const puppeteer = await import('puppeteer-core');
    const page = await (await puppeteer.launch()).newPage();
    vi.mocked(page.waitForFunction).mockClear();
    await fetchPricingPageWithBrowser('https://example.com', {
      ...noWait, waitForUsdPrice: true,
    });
    const ready = vi.mocked(page.waitForFunction).mock.lastCall?.[0];
    if (typeof ready !== 'function') throw new Error('Expected a browser predicate');
    const body = { innerText: 'Start for $0 or $0.00' };
    vi.stubGlobal('document', { body });
    try {
      expect(ready()).toBe(false);
      body.innerText += ' Fabric $0.002 per second';
      expect(ready()).toBe(true);
      body.innerText = 'Model $12';
      expect(ready()).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('sets viewport to 1280x800', async () => {
    await fetchPricingPageWithBrowser('https://example.com/pricing', noWait);

    const puppeteer = await import('puppeteer-core');
    const browser = await puppeteer.launch({} as never);
    const page = await browser.newPage();
    expect(page.setViewport).toHaveBeenCalledWith({ width: 1280, height: 800 });
  });

  it('calls waitForSelector when provided', async () => {
    await fetchPricingPageWithBrowser('https://example.com/pricing', {
      ...noWait,
      waitForSelector: '[data-pricing]',
    });

    const puppeteer = await import('puppeteer-core');
    const browser = await puppeteer.launch({} as never);
    const page = await browser.newPage();
    expect(page.waitForSelector).toHaveBeenCalledWith('[data-pricing]', { timeout: 15_000 });
  });

  it('calls evaluate for scroll when scrollToBottom is true', async () => {
    await fetchPricingPageWithBrowser('https://example.com/pricing', {
      ...noWait,
      scrollToBottom: true,
    });

    const puppeteer = await import('puppeteer-core');
    const browser = await puppeteer.launch({} as never);
    const page = await browser.newPage();
    expect(page.evaluate).toHaveBeenCalled();
  });

  it('closes browser even if navigation fails', async () => {
    const puppeteer = await import('puppeteer-core');
    const mockBrowser = await puppeteer.launch();
    const page = await mockBrowser.newPage();
    vi.mocked(page.goto).mockRejectedValueOnce(new Error('timeout'));

    await expect(fetchPricingPageWithBrowser('https://example.com', noWait)).rejects.toThrow('timeout');
    expect(mockBrowser.close).toHaveBeenCalled();
  });
});
