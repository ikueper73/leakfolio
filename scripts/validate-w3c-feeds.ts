import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { XMLParser } from 'fast-xml-parser';

interface FeedWarning {
  type?: string;
  text?: string;
}

interface FeedValidationResponse {
  validity?: boolean | string;
  errors?: { errorcount?: number };
  warnings?: {
    warninglist?: { warning?: FeedWarning | FeedWarning[] };
  };
}

const outputRoot = path.resolve('dist');
const validateAll = process.argv.includes('--all');
const parser = new XMLParser({ ignoreAttributes: false, removeNSPrefix: true });
const files = readdirSync(outputRoot, { recursive: true })
  .filter((file): file is string => typeof file === 'string' && file.endsWith('.xml'))
  .filter((file) => validateAll || /(?:^|\/)all\.(?:rss|atom)\.xml$/.test(file))
  .sort();

assert.ok(files.length > 0, 'No generated feeds found; run npm run build first');

function warnings(response: FeedValidationResponse): FeedWarning[] {
  const list = response.warnings?.warninglist?.warning;
  if (!list) return [];
  return (Array.isArray(list) ? list : [list])
    .filter((warning) => warning.type !== 'SelfDoesntMatchLocation');
}

async function validateFeed(file: string): Promise<FeedWarning[]> {
  const rawdata = readFileSync(path.join(outputRoot, file), 'utf8');
  const response = await fetch('https://validator.w3.org/feed/check.cgi', {
    method: 'POST',
    headers: { 'User-Agent': 'Leakfolio/0.1 (+https://leakfolio.org)' },
    body: new URLSearchParams({ rawdata, output: 'soap12' }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!response.ok) throw new Error(`W3C returned HTTP ${response.status}`);
  const parsed = parser.parse(await response.text()) as {
    Envelope?: { Body?: { feedvalidationresponse?: FeedValidationResponse } };
  };
  const result = parsed.Envelope?.Body?.feedvalidationresponse;
  assert.ok(result, 'W3C response did not contain a feed validation result');
  assert.ok(
    result.validity === true || result.validity === 'true',
    `W3C marked the feed invalid (${result.errors?.errorcount ?? 'unknown'} errors)`,
  );
  return warnings(result);
}

async function main(): Promise<void> {
  const failures: string[] = [];
  for (const [index, file] of files.entries()) {
    if (index > 0) await new Promise((resolve) => setTimeout(resolve, 250));
    try {
      const feedWarnings = await validateFeed(file);
      const suffix = feedWarnings.length > 0
        ? `; warnings: ${feedWarnings.map((warning) => warning.type ?? warning.text).join(', ')}`
        : '';
      console.log(`${file}: valid${suffix}`);
    } catch (error) {
      failures.push(`${file}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  assert.deepEqual(failures, [], `W3C feed validation failures:\n${failures.join('\n')}`);
  console.log(`W3C validated all ${files.length} submitted feeds`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
