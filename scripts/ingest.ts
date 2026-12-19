import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { normalizeCisaKev, normalizeHibpBreach, type CisaKevEntry, type HibpBreach } from '../src/lib/ingestion';

const args = process.argv.slice(2);
const sourceIndex = args.indexOf('--source');
const source = sourceIndex >= 0 ? args[sourceIndex + 1] : 'all';
if (!['all', 'hibp', 'cisa'].includes(source)) {
  throw new Error(`Unknown source: ${source}`);
}

const limitIndex = args.indexOf('--limit');
const parsedLimit = limitIndex >= 0 ? Number(args[limitIndex + 1]) : 25;
const limit = Number.isFinite(parsedLimit) && parsedLimit >= 0 ? parsedLimit : 25;
const outIndex = args.indexOf('--out');
if (outIndex >= 0 && !args[outIndex + 1]) throw new Error('--out requires a directory');
const outputRoot = path.resolve(outIndex >= 0 ? args[outIndex + 1] : 'data/candidates');
const asOf = new Date();

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'Leakfolio/0.1 (+https://leakfolio.org)' },
  });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return await response.json() as T;
}

async function writeCandidates(group: string, records: unknown[]): Promise<void> {
  const directory = path.join(outputRoot, group);
  await mkdir(directory, { recursive: true });
  await Promise.all(records.map((record) => {
    const slug = (record as { slug: string }).slug;
    return writeFile(path.join(directory, `${slug}.json`), `${JSON.stringify(record, null, 2)}\n`);
  }));
  console.log(`${group}: wrote ${records.length} pending candidates to ${directory}`);
}

if (source === 'all' || source === 'hibp') {
  const records = await fetchJson<HibpBreach[]>('https://haveibeenpwned.com/api/v3/breaches');
  const selected = limit > 0 ? records.slice(0, limit) : records;
  await writeCandidates('hibp', selected.map((record) => normalizeHibpBreach(record, asOf)));
}

if (source === 'all' || source === 'cisa') {
  const feed = await fetchJson<{ vulnerabilities: CisaKevEntry[] }>(
    'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json',
  );
  const selected = limit > 0 ? feed.vulnerabilities.slice(0, limit) : feed.vulnerabilities;
  await writeCandidates('cisa', selected.map((record) => normalizeCisaKev(record, asOf)));
}
