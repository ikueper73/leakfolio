import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { breachEventSchema, type BreachEvent } from './schema';
import { isPublishable, verificationIssues } from './verification';

const breachesDirectory = path.resolve(process.cwd(), 'data/breaches');

export function loadBreaches(): BreachEvent[] {
  const files = readdirSync(breachesDirectory)
    .filter((file) => file.endsWith('.json'))
    .sort();

  return files.map((file) => {
    const raw = JSON.parse(readFileSync(path.join(breachesDirectory, file), 'utf8'));
    const breach = breachEventSchema.parse(raw);
    const issues = verificationIssues(breach);
    if (issues.length > 0) {
      throw new Error(`${file}: ${issues.join(' ')}`);
    }
    return breach;
  });
}

function byCriticality(a: BreachEvent, b: BreachEvent): number {
  return b.criticality_score - a.criticality_score
    || b.date_discovered.localeCompare(a.date_discovered)
    || a.service_name.localeCompare(b.service_name);
}

export function loadPublishedBreaches(): BreachEvent[] {
  return loadBreaches().filter(isPublishable).sort(byCriticality);
}

export function partitionByRetention(breaches: BreachEvent[], asOf: Date) {
  const cutoff = new Date(asOf);
  const month = cutoff.getUTCMonth();
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 1);
  if (cutoff.getUTCMonth() !== month) cutoff.setUTCDate(0);
  const cutoffDate = cutoff.toISOString().slice(0, 10);

  return {
    current: breaches
      .filter((breach) => breach.date_discovered >= cutoffDate)
      .sort(byCriticality),
    archived: breaches
      .filter((breach) => breach.date_discovered < cutoffDate)
      .sort(byCriticality),
  };
}

export function loadCurrentBreaches(asOf = new Date()): BreachEvent[] {
  return partitionByRetention(loadPublishedBreaches(), asOf).current;
}

export function loadArchivedBreaches(asOf = new Date()): BreachEvent[] {
  return partitionByRetention(loadPublishedBreaches(), asOf).archived;
}

export function getPublishedBreach(slug: string): BreachEvent | undefined {
  return loadPublishedBreaches().find((breach) => breach.slug === slug);
}
