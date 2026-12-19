import assert from 'node:assert/strict';
import { createReadStream, existsSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { createBrotliCompress, createGzip } from 'node:zlib';
import AxeBuilder from '@axe-core/playwright';
import { launch } from 'chrome-launcher';
import lighthouse from 'lighthouse';
import { chromium, type Browser, type Page, type Route } from 'playwright';
import de from '../locales/de.json';

const outputRoot = path.resolve('dist');
const chromePath = process.env.CHROME_PATH || chromium.executablePath();
const wcagTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const contentTypes: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.xml': 'application/xml; charset=utf-8',
};

async function startStaticServer() {
  assert.ok(existsSync(path.join(outputRoot, 'index.html')), 'Run npm run build before the frontend audit');
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    let pathname: string;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      response.writeHead(400).end();
      return;
    }
    if (pathname.endsWith('/')) pathname += 'index.html';
    const file = path.resolve(outputRoot, `.${pathname}`);
    if (!file.startsWith(`${outputRoot}${path.sep}`) || !existsSync(file)) {
      response.writeHead(404).end();
      return;
    }

    response.setHeader('Content-Type', contentTypes[path.extname(file)] ?? 'application/octet-stream');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader(
      'Cache-Control',
      pathname.startsWith('/_astro/')
        ? 'public, max-age=31536000, immutable'
        : pathname.endsWith('.html') ? 'no-cache' : 'public, max-age=3600',
    );
    const source = createReadStream(file);
    const acceptedEncodings = request.headers['accept-encoding'] ?? '';
    const compressible = ['.css', '.html', '.js', '.json', '.svg', '.xml'].includes(path.extname(file));
    if (compressible && acceptedEncodings.includes('br')) {
      response.setHeader('Content-Encoding', 'br');
      response.setHeader('Vary', 'Accept-Encoding');
      source.pipe(createBrotliCompress()).pipe(response);
    } else if (compressible && acceptedEncodings.includes('gzip')) {
      response.setHeader('Content-Encoding', 'gzip');
      response.setHeader('Vary', 'Accept-Encoding');
      source.pipe(createGzip()).pipe(response);
    } else {
      source.pipe(response);
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

function htmlRoutes(): string[] {
  return readdirSync(outputRoot, { recursive: true })
    .filter((file): file is string => typeof file === 'string' && file.endsWith('.html'))
    .map((file) => `/${file.replaceAll(path.sep, '/').replace(/index\.html$/, '')}`)
    .sort();
}

async function switchLocale(page: Page, locale: string): Promise<void> {
  await page.locator('.language-switcher summary').click();
  await page.locator(`[data-locale-link="${locale}"]`).click();
}

async function waitForPath(page: Page, pathname: string, locale?: string): Promise<void> {
  await page.waitForURL((url) => url.pathname === pathname);
  if (locale) {
    await page.waitForFunction((expected) => document.documentElement.lang === expected, locale);
  }
}

async function setDocumentMarker(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as { __frontendAuditMarker?: string }).__frontendAuditMarker = 'same-document';
  });
}

async function assertDocumentMarker(page: Page): Promise<void> {
  const marker = await page.evaluate(() =>
    (window as unknown as { __frontendAuditMarker?: string }).__frontendAuditMarker,
  );
  assert.equal(marker, 'same-document', 'Client-side navigation replaced the document');
}

async function runInteractionChecks(browser: Browser, baseUrl: string): Promise<string> {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors: string[] = [];
  const subscriptionRequests: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    if (message.location().url.includes('/api/subscriptions')) return;
    errors.push(message.text());
  });
  page.on('request', (request) => {
    if (request.url().includes('/api/subscriptions')) subscriptionRequests.push(request.url());
  });

  await page.goto(`${baseUrl}/en/`, { waitUntil: 'networkidle' });
  const expectedConfigured = process.env.PUBLIC_SUBSCRIPTIONS_ENABLED === 'true' ? 'true' : 'false';
  assert.equal(
    await page.locator('[data-subscription-form]').getAttribute('data-configured'),
    expectedConfigured,
    'Rendered subscription flag does not match PUBLIC_SUBSCRIPTIONS_ENABLED',
  );
  const cardCount = await page.locator('[data-breach-card]').count();
  assert.ok(cardCount > 0, 'The current overview should contain at least one breach');
  assert.equal(await page.locator('[data-criticality-explanation]').count(), cardCount);
  for (const explanation of await page.locator('[data-criticality-explanation]').all()) {
    assert.ok((await explanation.innerText()).trim().length > 0, 'Empty criticality explanation');
  }

  await setDocumentMarker(page);
  await switchLocale(page, 'de');
  await waitForPath(page, '/de/', 'de');
  await assertDocumentMarker(page);
  assert.equal(await page.locator('h1').innerText(), de.home.title);
  assert.equal(await page.evaluate(() => localStorage.getItem('leakfolio.locale')), 'de');

  const follow = page.locator('[data-follow-service]').first();
  const followedSlug = await follow.getAttribute('data-follow-service');
  assert.ok(followedSlug);
  await follow.click();
  assert.equal(await follow.getAttribute('aria-pressed'), 'true');
  await follow.click();
  assert.equal(await follow.getAttribute('aria-pressed'), 'false');

  const search = page.locator('[data-filter-search]');
  await search.fill('no-such-service-exists');
  await page.waitForFunction(() =>
    [...document.querySelectorAll<HTMLElement>('[data-breach-card]')].every((card) => card.hidden),
  );
  await search.fill('');
  await page.waitForFunction((expected) =>
    [...document.querySelectorAll<HTMLElement>('[data-breach-card]')]
      .filter((card) => !card.hidden).length === expected,
  cardCount);

  const subscriptionForm = page.locator('[data-subscription-form]');
  const subscriptionButton = subscriptionForm.locator('button[type="submit"]');
  await subscriptionForm.locator('input[type="email"]').fill('user@example.com');
  await subscriptionForm.evaluate((form) => {
    (form as HTMLElement).dataset.configured = 'false';
  });
  await subscriptionButton.click();
  await page.waitForFunction((message) =>
    document.querySelector('[data-subscription-status]')?.textContent === message,
  de.subscribe.local_note);
  assert.equal(new URL(page.url()).pathname, '/de/');
  await assertDocumentMarker(page);
  assert.deepEqual(subscriptionRequests, [], 'The disabled subscription form made a request');

  let notifyRequest = () => {};
  let releaseFirstResponse = () => {};
  const firstRequest = new Promise<void>((resolve) => { notifyRequest = resolve; });
  const firstResponseReleased = new Promise<void>((resolve) => { releaseFirstResponse = resolve; });
  const payloads: Array<Record<string, unknown>> = [];
  let mockedRequests = 0;
  await page.route('**/api/subscriptions', async (route) => {
    mockedRequests += 1;
    payloads.push(route.request().postDataJSON() as Record<string, unknown>);
    if (mockedRequests === 1) {
      notifyRequest();
      await firstResponseReleased;
      await route.fulfill({ status: 202, contentType: 'application/json', body: '{"status":"pending"}' });
    } else {
      await route.fulfill({ status: 500, contentType: 'application/json', body: '{"status":"error"}' });
    }
  });
  await subscriptionForm.evaluate((form) => {
    (form as HTMLElement).dataset.configured = 'true';
  });
  await subscriptionButton.click();
  await firstRequest;
  assert.equal(await subscriptionButton.isDisabled(), true);
  releaseFirstResponse();
  await page.waitForFunction((message) =>
    document.querySelector('[data-subscription-status]')?.textContent === message,
  de.subscribe.pending);
  assert.equal(await subscriptionButton.isDisabled(), false);

  await subscriptionButton.click();
  await page.waitForFunction((message) =>
    document.querySelector('[data-subscription-status]')?.textContent === message,
  de.subscribe.error);
  assert.equal(await subscriptionButton.isDisabled(), false);
  assert.equal(mockedRequests, 2);
  assert.equal(payloads[0]?.email, 'user@example.com');
  assert.equal(payloads[0]?.locale, 'de');
  assert.ok(Array.isArray(payloads[0]?.service_ids));
  assert.ok(Array.isArray(payloads[0]?.category_ids));
  await page.unroute('**/api/subscriptions');
  await assertDocumentMarker(page);

  await page.reload({ waitUntil: 'networkidle' });
  assert.equal(await page.locator('html').getAttribute('lang'), 'de');
  assert.equal(await page.evaluate(() => localStorage.getItem('leakfolio.locale')), 'de');
  await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
  await waitForPath(page, '/de/', 'de');

  const detailPath = await page.locator('.card h2 a').first().getAttribute('href');
  assert.ok(detailPath);
  await page.goto(new URL(detailPath, baseUrl).href, { waitUntil: 'networkidle' });
  await setDocumentMarker(page);
  await switchLocale(page, 'fr');
  const frenchDetailPath = detailPath.replace(/^\/[a-z]{2}\//, '/fr/');
  await waitForPath(page, frenchDetailPath, 'fr');
  await assertDocumentMarker(page);

  await page.locator('.site-nav a[href="/fr/archive/"]').click();
  await waitForPath(page, '/fr/archive/', 'fr');
  await assertDocumentMarker(page);
  await page.locator('.brand').click();
  await waitForPath(page, '/fr/', 'fr');
  await assertDocumentMarker(page);
  const nextDetailPath = await page.locator('.card h2 a').first().getAttribute('href');
  assert.ok(nextDetailPath);
  await page.locator('.card h2 a').first().click();
  await waitForPath(page, nextDetailPath, 'fr');
  await assertDocumentMarker(page);
  assert.deepEqual(errors, [], `Browser errors: ${errors.join('\n')}`);

  await context.close();
  return frenchDetailPath.replace(/^\/fr\//, '/en/');
}

async function runAccessibilityChecks(browser: Browser, baseUrl: string, detailRoute: string): Promise<void> {
  const routes = htmlRoutes();
  const darkRoutes = new Set([
    '/',
    '/en/',
    '/de/',
    '/fr/',
    '/es/',
    '/en/about/',
    '/en/privacy/',
    detailRoute,
  ]);
  const violations: string[] = [];

  for (const colorScheme of ['light', 'dark'] as const) {
    const context = await browser.newContext({ colorScheme, reducedMotion: 'reduce' });
    const page = await context.newPage();
    for (const route of routes) {
      if (colorScheme === 'dark' && !darkRoutes.has(route)) continue;
      const blockRootScripts = (requestRoute: Route) =>
        requestRoute.request().resourceType() === 'script'
          ? requestRoute.abort()
          : requestRoute.continue();
      if (route === '/') await page.route('**/*', blockRootScripts);
      await page.goto(`${baseUrl}${route}`, { waitUntil: 'load' });
      if (route === '/') await page.unroute('**/*', blockRootScripts);
      const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
      for (const violation of results.violations) {
        const targets = violation.nodes.map((node) => node.target.join(' ')).join(', ');
        violations.push(`${colorScheme} ${route}: ${violation.id} (${violation.impact}) at ${targets}`);
      }
    }
    await context.close();
  }

  assert.deepEqual(violations, [], `WCAG 2.1 A/AA violations:\n${violations.join('\n')}`);
  console.log(`axe-core passed ${routes.length} light-mode pages and ${darkRoutes.size} dark-mode pages`);
}

async function runLighthouseCheck(baseUrl: string) {
  const chrome = await launch({
    chromePath,
    chromeFlags: ['--headless', '--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
    logLevel: 'error',
  });
  try {
    const result = await lighthouse(`${baseUrl}/en/`, {
      port: chrome.port,
      hostname: '127.0.0.1',
      output: 'json',
      logLevel: 'error',
      onlyCategories: ['performance'],
      formFactor: 'mobile',
      screenEmulation: { mobile: true, width: 360, height: 640, deviceScaleFactor: 2, disabled: false },
      throttlingMethod: 'simulate',
      throttling: {
        rttMs: 300,
        throughputKbps: 1600,
        requestLatencyMs: 300,
        downloadThroughputKbps: 1600,
        uploadThroughputKbps: 768,
        cpuSlowdownMultiplier: 4,
      },
      disableFullPageScreenshot: true,
    }, undefined);
    assert.ok(result, 'Lighthouse returned no result');
    if (process.env.LIGHTHOUSE_JSON) {
      writeFileSync(process.env.LIGHTHOUSE_JSON, JSON.stringify(result.lhr, null, 2));
    }

    const metrics = Object.fromEntries(
      ['first-contentful-paint', 'largest-contentful-paint', 'speed-index', 'interactive'].map((id) => {
        const value = result.lhr.audits[id]?.numericValue;
        assert.equal(typeof value, 'number', `Lighthouse metric ${id} is missing`);
        return [id, Math.round(value as number)];
      }),
    );
    console.log(`Lighthouse 3G metrics (ms): ${JSON.stringify(metrics)}`);
    assert.ok(metrics['largest-contentful-paint'] < 2000, 'LCP exceeded 2000 ms on emulated 3G');
    assert.ok(metrics.interactive < 2000, 'Interactive exceeded 2000 ms on emulated 3G');
  } finally {
    chrome.kill();
  }
}

async function main(): Promise<void> {
  const { server, baseUrl } = await startStaticServer();
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch({
      executablePath: chromePath,
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    const detailRoute = await runInteractionChecks(browser, baseUrl);
    console.log('Locale, persistence, criticality, preference, filter, and subscription checks passed');
    await runAccessibilityChecks(browser, baseUrl, detailRoute);
    await browser.close();
    browser = undefined;
    await runLighthouseCheck(baseUrl);
  } finally {
    await browser?.close();
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
