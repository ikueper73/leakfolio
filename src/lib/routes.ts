import { loadPublishedBreaches } from './data';
import { categories, locales, type Category, type Locale } from './schema';

export type FeedCategory = Category | 'all';

export function breachStaticPaths(locale: Locale) {
  return loadPublishedBreaches().map((breach) => ({
    params: { id: breach.slug },
    props: { breach, locale },
  }));
}

export function feedStaticPaths() {
  return locales.flatMap((locale) =>
    (['all', ...categories] as FeedCategory[]).map((category) => ({
      params: { lang: locale, category },
      props: { locale, category },
    })),
  );
}
