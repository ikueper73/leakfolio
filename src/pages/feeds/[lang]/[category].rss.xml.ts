import rss from '@astrojs/rss';
import type { APIRoute } from 'astro';
import { loadCurrentBreaches } from '../../../lib/data';
import { breachesForFeed, feedItemTitle, feedTitle } from '../../../lib/feeds';
import { getTranslator, localePath } from '../../../lib/i18n';
import { feedStaticPaths, type FeedCategory } from '../../../lib/routes';
import type { Locale } from '../../../lib/schema';

export function getStaticPaths() {
  return feedStaticPaths();
}

export const GET: APIRoute = async (context) => {
  const locale = context.props.locale as Locale;
  const category = context.props.category as FeedCategory;
  const translate = await getTranslator(locale);
  const breaches = breachesForFeed(loadCurrentBreaches(), category);
  const site = context.site ?? new URL('https://leakfolio.org');
  const self = new URL(`/feeds/${locale}/${category}.rss.xml`, site).toString();

  return rss({
    site,
    title: `${feedTitle(translate, category)} — Leakfolio`,
    description: translate('feeds.description'),
    xmlns: { atom: 'http://www.w3.org/2005/Atom' },
    customData: `<language>${locale}</language>\n<atom:link href="${self}" rel="self" type="application/rss+xml" />`,
    items: breaches.map((breach) => ({
      title: feedItemTitle(translate, breach),
      link: localePath(locale, `breaches/${breach.slug}`),
      pubDate: new Date(`${breach.date_discovered}T00:00:00Z`),
      description: translate(breach.summary_key),
      categories: [breach.category],
    })),
  });
};
