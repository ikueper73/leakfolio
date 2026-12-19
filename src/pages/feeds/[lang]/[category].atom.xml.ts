import type { APIRoute } from 'astro';
import { loadCurrentBreaches } from '../../../lib/data';
import { breachesForFeed, renderAtomFeed } from '../../../lib/feeds';
import { getTranslator } from '../../../lib/i18n';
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
  const body = renderAtomFeed({
    site: context.site ?? new URL('https://leakfolio.org'),
    locale,
    category,
    breaches,
    translate,
  });

  return new Response(body, {
    headers: {
      'Content-Type': 'application/atom+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
};
