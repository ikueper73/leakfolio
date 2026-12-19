import { readFile } from 'node:fs/promises';
import { applyCriticality } from '../src/lib/criticality';
import { loadBreaches } from '../src/lib/data';
import { categories, dataClasses, locales } from '../src/lib/schema';

type JsonObject = Record<string, unknown>;

async function readJson(file: string): Promise<JsonObject> {
  return JSON.parse(await readFile(file, 'utf8')) as JsonObject;
}

function leafKeys(value: unknown, prefix = ''): Set<string> {
  const keys = new Set<string>();
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value)) {
      const path = prefix ? `${prefix}.${key}` : key;
      if (child && typeof child === 'object' && !Array.isArray(child)) {
        for (const nested of leafKeys(child, path)) keys.add(nested);
      } else {
        keys.add(path);
      }
    }
  }
  return keys;
}

function hasKey(value: unknown, key: string): boolean {
  let current = value;
  for (const part of key.split('.')) {
    if (!current || typeof current !== 'object' || !(part in current)) return false;
    current = (current as JsonObject)[part];
  }
  return typeof current === 'string' && current.length > 0;
}

const errors: string[] = [];
const breaches = loadBreaches();
const ids = new Set<string>();
const slugs = new Set<string>();

for (const breach of breaches) {
  if (ids.has(breach.id)) errors.push(`Duplicate id: ${breach.id}`);
  if (slugs.has(breach.slug)) errors.push(`Duplicate slug: ${breach.slug}`);
  ids.add(breach.id);
  slugs.add(breach.slug);

  const expected = applyCriticality(breach, new Date(breach.last_updated));
  if (expected.criticality_score !== breach.criticality_score
    || expected.criticality_explanation.template_key !== breach.criticality_explanation.template_key
    || expected.criticality_explanation.reason_keys.join('|') !== breach.criticality_explanation.reason_keys.join('|')) {
    errors.push(`${breach.slug}: stored criticality is stale; run npm run data:score`);
  }

  for (const source of breach.verification_sources) {
    if (!breach.source_urls.includes(source.source_url)) {
      errors.push(`${breach.slug}: verification source missing from source_urls: ${source.source_url}`);
    }
  }
}

const translations = new Map<string, JsonObject>();
for (const locale of locales) {
  translations.set(locale, await readJson(`locales/${locale}.json`));
}
const englishKeys = leafKeys(translations.get('en'));
for (const locale of locales) {
  const keys = leafKeys(translations.get(locale));
  for (const key of englishKeys) {
    if (!keys.has(key)) errors.push(`${locale}: missing translation key ${key}`);
  }
  for (const key of keys) {
    if (!englishKeys.has(key)) errors.push(`${locale}: unknown translation key ${key}`);
  }
}

for (const breach of breaches) {
  const requiredKeys = [
    breach.summary_key,
    breach.details_key,
    `actions.${breach.recommended_action.action_key}`,
    breach.criticality_explanation.template_key,
    ...breach.criticality_explanation.reason_keys,
    ...breach.data_classes_exposed.map((dataClass) => `data_classes.${dataClass}`),
    `categories.${breach.category}`,
  ];
  for (const locale of locales) {
    const messages = translations.get(locale);
    for (const key of requiredKeys) {
      if (!hasKey(messages, key)) errors.push(`${locale}: ${breach.slug} requires missing key ${key}`);
    }
  }
}

for (const category of categories) {
  for (const locale of locales) {
    if (!hasKey(translations.get(locale), `categories.${category}`)) {
      errors.push(`${locale}: missing category translation ${category}`);
    }
  }
}
for (const dataClass of dataClasses) {
  for (const locale of locales) {
    if (!hasKey(translations.get(locale), `data_classes.${dataClass}`)) {
      errors.push(`${locale}: missing data-class translation ${dataClass}`);
    }
  }
}

if (errors.length > 0) {
  console.error(errors.join('\n'));
  process.exit(1);
}

console.log(`Validated ${breaches.length} breach records and ${locales.length} locales`);
