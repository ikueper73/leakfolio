import { criticalityLabel } from './criticality';
import type { Translator } from './i18n';
import { localePath } from './i18n';
import type { BreachEvent, Locale } from './schema';
import { isDisputed } from './verification';
import type { FeedCategory } from './routes';

export function breachesForFeed(breaches: BreachEvent[], category: FeedCategory): BreachEvent[] {
  return category === 'all'
    ? breaches
    : breaches.filter((breach) => breach.category === category);
}

export function feedTitle(translate: Translator, category: FeedCategory): string {
  return category === 'all'
    ? translate('feeds.all')
    : translate('feeds.category', { category: translate(`categories.${category}`) });
}

export function feedItemTitle(translate: Translator, breach: BreachEvent): string {
  return translate(isDisputed(breach) ? 'feeds.item_title_disputed' : 'feeds.item_title', {
    service: breach.service_name,
    label: translate(`criticality.${criticalityLabel(breach.criticality_score)}`),
  });
}

function xml(value: string): string {
  return value.replace(/[<>&"']/g, (character) => ({
    '<': '&lt;',
    '>': '&gt;',
    '&': '&amp;',
    '"': '&quot;',
    "'": '&apos;',
  })[character] ?? character);
}

function absolute(site: URL, path: string): string {
  return new URL(path, site).toString();
}

export function renderAtomFeed(options: {
  site: URL;
  locale: Locale;
  category: FeedCategory;
  breaches: BreachEvent[];
  translate: Translator;
}): string {
  const { site, locale, category, breaches, translate } = options;
  const selfPath = `/feeds/${locale}/${category}.atom.xml`;
  const updated = breaches.reduce(
    (latest, breach) => breach.last_updated > latest ? breach.last_updated : latest,
    '1970-01-01T00:00:00Z',
  );
  const entries = breaches.map((breach) => {
    const link = absolute(site, localePath(locale, `breaches/${breach.slug}`));
    return `  <entry>
    <id>${xml(link)}</id>
    <title>${xml(feedItemTitle(translate, breach))}</title>
    <link href="${xml(link)}"/>
    <published>${xml(new Date(`${breach.date_discovered}T00:00:00Z`).toISOString())}</published>
    <updated>${xml(new Date(breach.last_updated).toISOString())}</updated>
    <category term="${xml(breach.category)}"/>
    <summary type="text">${xml(translate(breach.summary_key))}</summary>
  </entry>`;
  }).join('\n');

  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="${locale}">
  <id>${xml(absolute(site, selfPath))}</id>
  <title>${xml(feedTitle(translate, category))}</title>
  <subtitle>${xml(translate('feeds.description'))}</subtitle>
  <updated>${xml(new Date(updated).toISOString())}</updated>
  <author><name>Leakfolio</name></author>
  <link rel="self" href="${xml(absolute(site, selfPath))}"/>
  <link rel="alternate" href="${xml(absolute(site, localePath(locale)))}"/>
${entries}
</feed>
`;
}
