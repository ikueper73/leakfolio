import { XMLParser } from 'fast-xml-parser';
import { SyntaxValidator } from 'fast-xml-validator';
import { beforeAll, describe, expect, it } from 'vitest';
import { scoreBreach } from '../src/lib/criticality';
import {
  loadCurrentBreaches,
  loadPublishedBreaches,
  partitionByRetention,
} from '../src/lib/data';
import {
  breachesForFeed,
  feedItemTitle,
  feedTitle,
  renderAtomFeed,
} from '../src/lib/feeds';
import { getTranslator, type Translator } from '../src/lib/i18n';
import {
  normalizeCisaKev,
  normalizeHibpBreach,
  slugify,
  type CisaKevEntry,
  type HibpBreach,
} from '../src/lib/ingestion';
import { breachStaticPaths, feedStaticPaths, type FeedCategory } from '../src/lib/routes';
import {
  breachEventSchema,
  categories,
  locales,
  type BreachEvent,
  type Locale,
} from '../src/lib/schema';
import {
  GET as atomGET,
  getStaticPaths as atomGetStaticPaths,
} from '../src/pages/feeds/[lang]/[category].atom.xml';
import {
  GET as rssGET,
  getStaticPaths as rssGetStaticPaths,
} from '../src/pages/feeds/[lang]/[category].rss.xml';

const AS_OF = new Date('2024-01-02T00:00:00.000Z');
const SITE = new URL('https://leakfolio.org');

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function hibpInput(overrides: Partial<HibpBreach> = {}): HibpBreach {
  return {
    Name: 'Acme',
    Title: 'Acme Inc',
    Domain: 'acme.example',
    BreachDate: '2024-01-01',
    AddedDate: '2024-01-02T13:45:00Z',
    PwnCount: 50_000,
    Description: 'A breach at Acme.',
    DataClasses: ['Email addresses'],
    IsVerified: true,
    IsRetired: false,
    IsSpamList: false,
    ...overrides,
  };
}

function cisaInput(overrides: Partial<CisaKevEntry> = {}): CisaKevEntry {
  return {
    cveID: 'CVE-2021-44228',
    vendorProject: 'Apache',
    product: 'Log4j',
    vulnerabilityName: 'Apache Log4j2 Remote Code Execution Vulnerability',
    dateAdded: '2021-12-10',
    shortDescription:
      'Apache Log4j2 JNDI features do not protect against attacker controlled LDAP servers.',
    requiredAction:
      'Apply mitigations per vendor guidance https://logging.apache.org/log4j/2.x/security.html',
    dueDate: '2021-12-24',
    knownRansomwareCampaignUse: 'Known',
    notes: '',
    ...overrides,
  };
}

function makeBreach(overrides: Partial<BreachEvent> = {}): BreachEvent {
  return {
    id: '13dceab4-7546-4326-8535-86400d51b4c4',
    slug: 'canva-2019',
    service_name: 'Canva',
    vendor: 'Canva',
    category: 'software',
    date_discovered: '2019-05-24',
    date_occurred: '2019-05-24',
    severity: null,
    data_classes_exposed: ['email', 'password_hash'],
    affected_users_estimate: 137_272_116,
    verified_status: 'verified',
    verification_sources: [
      {
        source_name: 'Canva Security Incident FAQs',
        source_url: 'https://www.canva.com/help/incident-may24/',
        source_type: 'vendor',
        confirmed_at: '2019-05-24',
      },
    ],
    source_urls: ['https://www.canva.com/help/incident-may24/'],
    recommended_action: { action_key: 'change_password', severity_level: 'recommended' },
    mitigation_status: 'password_change',
    summary_key: 'breaches.canva-2019.summary',
    details_key: 'breaches.canva-2019.details',
    criticality_score: 71,
    criticality_explanation: {
      template_key: 'criticality.explanation',
      reason_keys: ['criticality.reason.credentials'],
    },
    ingested_at: '2024-01-01T00:00:00.000Z',
    last_updated: '2024-01-02T00:00:00.000Z',
    ...overrides,
  };
}

/** Translator stub that interpolates {{name}} placeholders from a message map. */
function stubTranslator(messages: Record<string, string>): Translator {
  return (key, options = {}) => {
    let result = messages[key] ?? key;
    for (const [name, value] of Object.entries(options)) {
      result = result.replaceAll(`{{${name}}}`, String(value));
    }
    return result;
  };
}

const FEED_MESSAGES: Record<string, string> = {
  'feeds.all': 'All verified breaches',
  'feeds.category': '{{category}} feed',
  'feeds.description': 'Verified public breaches from Leakfolio',
  'feeds.item_title': '{{service}} — {{label}}',
  'categories.software': 'Software',
  'categories.health': 'Health and fitness',
  'criticality.low': 'Low',
  'criticality.moderate': 'Moderate',
  'criticality.high': 'High',
  'criticality.critical': 'Critical',
};

// ---------------------------------------------------------------------------
// Minimal XML document shapes for round-trip parsing assertions
// ---------------------------------------------------------------------------

interface AtomEntryDoc {
  id: string;
  title: string;
  link: { '@_href': string };
  published: string;
  updated: string;
  category: { '@_term': string };
  summary: { '#text': string; '@_type': string };
}

interface AtomFeedDoc {
  feed: {
    id: string;
    title: string;
    subtitle: string;
    updated: string;
    entry?: AtomEntryDoc | AtomEntryDoc[];
    link: { '@_rel': string; '@_href': string } | Array<{ '@_rel': string; '@_href': string }>;
    '@_xmlns': string;
    '@_xml:lang': string;
  };
}

interface RssItemDoc {
  title: string;
  link: string;
  pubDate: string;
  description: string;
  category: string | string[];
}

interface RssDoc {
  rss: {
    channel: {
      title: string;
      link: string;
      description: string;
      language?: string;
      item?: RssItemDoc | RssItemDoc[];
      'atom:link'?: { '@_href': string; '@_rel': string; '@_type': string };
    };
    '@_version': string;
  };
}

function parseXml(xml: string): unknown {
  return new XMLParser({ ignoreAttributes: false, parseTagValue: false }).parse(xml);
}

function asArray<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function expectWellFormed(xml: string): void {
  expect(SyntaxValidator.validate(xml)).toBe(true);
}

// ---------------------------------------------------------------------------
// slugify
// ---------------------------------------------------------------------------

describe('slugify', () => {
  it('lowercases plain names', () => {
    expect(slugify('Canva')).toBe('canva');
  });

  it('splits camelCase and PascalCase on case boundaries', () => {
    expect(slugify('MyService')).toBe('my-service');
    expect(slugify('myService')).toBe('my-service');
  });

  it('keeps existing dashes in identifiers such as CVE ids', () => {
    expect(slugify('CVE-2021-44228')).toBe('cve-2021-44228');
  });

  it('transliterates accented characters via NFKD normalization', () => {
    expect(slugify('Café')).toBe('cafe');
  });

  it('collapses punctuation runs and trims leading/trailing dashes', () => {
    expect(slugify('  Hello, World!  ')).toBe('hello-world');
    expect(slugify('x.com')).toBe('x-com');
    expect(slugify('--already-slugged--')).toBe('already-slugged');
  });
});

// ---------------------------------------------------------------------------
// normalizeHibpBreach
// ---------------------------------------------------------------------------

describe('normalizeHibpBreach', () => {
  it('maps core HIBP fields onto the breach event', () => {
    const breach = normalizeHibpBreach(hibpInput(), AS_OF);

    expect(breach.slug).toBe('acme');
    expect(breach.service_name).toBe('Acme Inc');
    expect(breach.vendor).toBe('acme.example');
    expect(breach.date_discovered).toBe('2024-01-02');
    expect(breach.date_occurred).toBe('2024-01-01');
    expect(breach.severity).toBeNull();
    expect(breach.affected_users_estimate).toBe(50_000);
    expect(breach.summary_key).toBe('breaches.acme.summary');
    expect(breach.details_key).toBe('breaches.acme.details');
    expect(breach.ingested_at).toBe(AS_OF.toISOString());
    expect(breach.last_updated).toBe(AS_OF.toISOString());
  });

  it('slices AddedDate down to a plain YYYY-MM-DD discovery date', () => {
    const breach = normalizeHibpBreach(hibpInput({ AddedDate: '2024-01-02T13:45:00Z' }), AS_OF);
    expect(breach.date_discovered).toBe('2024-01-02');
    expect(breach.verification_sources[0]?.confirmed_at).toBe('2024-01-02');
  });

  it('falls back to Name when Title and Domain are empty', () => {
    const noTitle = normalizeHibpBreach(hibpInput({ Title: '' }), AS_OF);
    expect(noTitle.service_name).toBe('Acme');
    expect(noTitle.vendor).toBe('acme.example');

    const noTitleNoDomain = normalizeHibpBreach(hibpInput({ Title: '', Domain: '' }), AS_OF);
    expect(noTitleNoDomain.service_name).toBe('Acme');
    expect(noTitleNoDomain.vendor).toBe('Acme');
  });

  it('maps an empty BreachDate to a null occurrence date', () => {
    const breach = normalizeHibpBreach(hibpInput({ BreachDate: '' }), AS_OF);
    expect(breach.date_occurred).toBeNull();
  });

  it('always emits pending status with a single independent HIBP source, even when HIBP reports IsVerified', () => {
    const breach = normalizeHibpBreach(hibpInput({ IsVerified: true }), AS_OF);

    expect(breach.verified_status).toBe('pending');
    expect(breach.verification_sources).toEqual([
      {
        source_name: 'Have I Been Pwned',
        source_url: 'https://haveibeenpwned.com/Breach/Acme',
        source_type: 'independent',
        confirmed_at: '2024-01-02',
      },
    ]);
  });

  it('URL-encodes the breach name in the HIBP source URL', () => {
    const breach = normalizeHibpBreach(hibpInput({ Name: 'Acme Corp' }), AS_OF);
    expect(breach.verification_sources[0]?.source_url).toBe(
      'https://haveibeenpwned.com/Breach/Acme%20Corp',
    );
    expect(breach.source_urls[0]).toBe('https://haveibeenpwned.com/Breach/Acme%20Corp');
  });

  it('extracts https links from the description and decodes &amp; entities', () => {
    const breach = normalizeHibpBreach(
      hibpInput({
        Description:
          'See <a href="https://example.com/advisory?a=1&amp;b=2">advisory</a> ' +
          'and <a href="https://blog.example.com/post">the blog post</a>.',
      }),
      AS_OF,
    );

    expect(breach.source_urls[0]).toBe('https://haveibeenpwned.com/Breach/Acme');
    expect(breach.source_urls).toContain('https://example.com/advisory?a=1&b=2');
    expect(breach.source_urls).toContain('https://blog.example.com/post');
    for (const url of breach.source_urls) {
      expect(url.startsWith('https://')).toBe(true);
    }
  });

  it('maps HIBP data classes onto internal data classes, deduplicated', () => {
    const breach = normalizeHibpBreach(
      hibpInput({
        DataClasses: [
          'Email addresses',
          'Passwords',
          'Names',
          'Physical addresses',
          'Phone numbers',
          'Credit cards',
          'Bank account numbers',
          'Government issued IDs',
          'Unsupported future class',
        ],
      }),
      AS_OF,
    );

    expect(breach.data_classes_exposed).toEqual([
      'email',
      'password_hash',
      'name',
      'address',
      'phone',
      'financial',
      'government_id',
      'other',
    ]);
  });

  it('maps HIBP health data to the health class and category', () => {
    const breach = normalizeHibpBreach(
      hibpInput({ DataClasses: ['Personal health data', 'Health insurance information'] }),
      AS_OF,
    );

    expect(breach.data_classes_exposed).toEqual(['health']);
    expect(breach.category).toBe('health');
  });

  it('maps Passwords to password_hash unless the description mentions plaintext', () => {
    const hashed = normalizeHibpBreach(
      hibpInput({ DataClasses: ['Passwords'], Description: 'Hashed passwords were exposed.' }),
      AS_OF,
    );
    expect(hashed.data_classes_exposed).toEqual(['password_hash']);

    const plaintext = normalizeHibpBreach(
      hibpInput({ DataClasses: ['Passwords'], Description: 'Passwords were stored in plain text.' }),
      AS_OF,
    );
    expect(plaintext.data_classes_exposed).toEqual(['password_plaintext']);

    const unencrypted = normalizeHibpBreach(
      hibpInput({ DataClasses: ['Passwords'], Description: 'Unencrypted passwords everywhere.' }),
      AS_OF,
    );
    expect(unencrypted.data_classes_exposed).toEqual(['password_plaintext']);
  });

  it('infers the category from data classes first, then from name/domain keywords', () => {
    const noClasses = { DataClasses: ['Email addresses'] };

    expect(normalizeHibpBreach(hibpInput({ ...noClasses, Name: 'Twitter', Domain: 'twitter.com' }), AS_OF).category).toBe('social');
    expect(normalizeHibpBreach(hibpInput({ ...noClasses, Name: 'Steam', Domain: 'steampowered.com' }), AS_OF).category).toBe('gaming');
    expect(normalizeHibpBreach(hibpInput({ ...noClasses, Name: 'Amazon', Domain: 'amazon.com' }), AS_OF).category).toBe('retail');
    expect(normalizeHibpBreach(hibpInput({ ...noClasses, Name: 'Fitbit', Domain: 'fitbit.com' }), AS_OF).category).toBe('iot');
    expect(normalizeHibpBreach(hibpInput({ ...noClasses, Name: 'Acme', Domain: 'acme.example' }), AS_OF).category).toBe('other');
  });

  it('lets a financial data class override name-based category keywords', () => {
    const breach = normalizeHibpBreach(
      hibpInput({ Name: 'Amazon', Domain: 'amazon.com', DataClasses: ['Credit cards'] }),
      AS_OF,
    );
    expect(breach.category).toBe('financial');
  });

  it('recommends a password change when credentials were exposed', () => {
    const breach = normalizeHibpBreach(
      hibpInput({ DataClasses: ['Email addresses', 'Passwords'] }),
      AS_OF,
    );

    expect(breach.recommended_action).toEqual({
      action_key: 'change_password',
      severity_level: 'recommended',
    });
    expect(breach.mitigation_status).toBe('password_change');
  });

  it('recommends only checking exposure when no credentials were involved', () => {
    const breach = normalizeHibpBreach(hibpInput(), AS_OF);

    expect(breach.recommended_action).toEqual({
      action_key: 'check_affected',
      severity_level: 'information',
    });
    expect(breach.mitigation_status).toBe('other');
  });

  it('generates a deterministic version-5 UUID namespaced by input name', () => {
    const first = normalizeHibpBreach(hibpInput(), AS_OF);
    const second = normalizeHibpBreach(hibpInput(), AS_OF);
    const other = normalizeHibpBreach(hibpInput({ Name: 'Other' }), AS_OF);

    expect(first.id).toBe(second.id);
    expect(first.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(first.id).not.toBe(other.id);
  });

  it('produces output that validates against the breach event schema', () => {
    const breach = normalizeHibpBreach(
      hibpInput({
        DataClasses: ['Email addresses', 'Passwords', 'Credit cards'],
        Description: 'See <a href="https://example.com/advisory">advisory</a>.',
      }),
      AS_OF,
    );

    expect(() => breachEventSchema.parse(breach)).not.toThrow();
  });

  it('applies criticality scoring consistent with scoreBreach', () => {
    const breach = normalizeHibpBreach(hibpInput(), AS_OF);
    const breakdown = scoreBreach(breach, AS_OF);

    expect(breach.criticality_score).toBe(breakdown.total);
    expect(breach.criticality_score).toBe(22);
    expect(breach.criticality_explanation).toEqual({
      template_key: 'criticality.explanation',
      reason_keys: ['criticality.reason.recent', 'criticality.reason.action_available'],
    });
  });
});

// ---------------------------------------------------------------------------
// normalizeCisaKev
// ---------------------------------------------------------------------------

describe('normalizeCisaKev', () => {
  const CISA_AS_OF = new Date('2021-12-17T00:00:00.000Z');
  const CATALOG_URL = 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog';

  it('maps CISA KEV fields onto the breach event', () => {
    const breach = normalizeCisaKev(cisaInput(), CISA_AS_OF);

    expect(breach.slug).toBe('cisa-cve-2021-44228');
    expect(breach.service_name).toBe('Apache Log4j');
    expect(breach.vendor).toBe('Apache');
    expect(breach.category).toBe('software');
    expect(breach.date_discovered).toBe('2021-12-10');
    expect(breach.date_occurred).toBeNull();
    expect(breach.severity).toBeNull();
    expect(breach.data_classes_exposed).toEqual(['other']);
    expect(breach.affected_users_estimate).toBeNull();
    expect(breach.summary_key).toBe('breaches.cisa-cve-2021-44228.summary');
    expect(breach.details_key).toBe('breaches.cisa-cve-2021-44228.details');
    expect(breach.ingested_at).toBe(CISA_AS_OF.toISOString());
    expect(breach.last_updated).toBe(CISA_AS_OF.toISOString());
  });

  it('emits pending status with a single regulator source', () => {
    const breach = normalizeCisaKev(cisaInput(), CISA_AS_OF);

    expect(breach.verified_status).toBe('pending');
    expect(breach.verification_sources).toEqual([
      {
        source_name: 'CISA Known Exploited Vulnerabilities',
        source_url: CATALOG_URL,
        source_type: 'regulator',
        confirmed_at: '2021-12-10',
      },
    ]);
  });

  it('includes the catalog URL plus any https URL found in the required action', () => {
    const breach = normalizeCisaKev(cisaInput(), CISA_AS_OF);

    expect(breach.source_urls).toEqual([
      CATALOG_URL,
      'https://logging.apache.org/log4j/2.x/security.html',
    ]);
  });

  it('removes sentence punctuation from a required-action URL', () => {
    const breach = normalizeCisaKev(
      cisaInput({ requiredAction: 'See https://example.com/fix. Then patch.' }),
      CISA_AS_OF,
    );

    expect(breach.source_urls).toEqual([CATALOG_URL, 'https://example.com/fix']);
  });

  it('falls back to only the catalog URL when the required action has no link', () => {
    const breach = normalizeCisaKev(
      cisaInput({ requiredAction: 'Apply vendor updates as soon as possible.' }),
      CISA_AS_OF,
    );

    expect(breach.source_urls).toEqual([CATALOG_URL]);
  });

  it('recommends reviewing vendor guidance at information level', () => {
    const breach = normalizeCisaKev(cisaInput(), CISA_AS_OF);

    expect(breach.recommended_action).toEqual({
      action_key: 'review_vendor_guidance',
      severity_level: 'information',
    });
    expect(breach.mitigation_status).toBe('other');
  });

  it('generates a deterministic version-5 UUID namespaced by CVE id', () => {
    const first = normalizeCisaKev(cisaInput(), CISA_AS_OF);
    const second = normalizeCisaKev(cisaInput(), CISA_AS_OF);
    const other = normalizeCisaKev(cisaInput({ cveID: 'CVE-2024-0001' }), CISA_AS_OF);

    expect(first.id).toBe(second.id);
    expect(first.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(first.id).not.toBe(other.id);
  });

  it('uses a different id namespace than the HIBP adapter for the same raw value', () => {
    const hibp = normalizeHibpBreach(hibpInput({ Name: 'SharedValue' }), AS_OF);
    const cisa = normalizeCisaKev(cisaInput({ cveID: 'SharedValue' }), AS_OF);

    expect(hibp.id).not.toBe(cisa.id);
  });

  it('produces output that validates against the breach event schema', () => {
    const breach = normalizeCisaKev(cisaInput(), CISA_AS_OF);
    expect(() => breachEventSchema.parse(breach)).not.toThrow();
  });

  it('applies criticality scoring with regulator confirmation points', () => {
    const breach = normalizeCisaKev(cisaInput(), CISA_AS_OF);
    const breakdown = scoreBreach(breach, CISA_AS_OF);

    expect(breach.criticality_score).toBe(breakdown.total);
    expect(breach.criticality_score).toBe(34);
    expect(breach.criticality_explanation.reason_keys).toEqual([
      'criticality.reason.regulator_confirmed',
      'criticality.reason.recent',
      'criticality.reason.action_available',
    ]);
  });
});

// ---------------------------------------------------------------------------
// breachesForFeed
// ---------------------------------------------------------------------------

describe('breachesForFeed', () => {
  const breaches = [
    makeBreach({ slug: 'alpha', category: 'software' }),
    makeBreach({ slug: 'beta', category: 'health' }),
    makeBreach({ slug: 'gamma', category: 'software' }),
  ];

  it('returns every breach for the "all" category', () => {
    expect(breachesForFeed(breaches, 'all')).toEqual(breaches);
  });

  it('filters breaches by category', () => {
    const software = breachesForFeed(breaches, 'software');
    expect(software.map((breach) => breach.slug)).toEqual(['alpha', 'gamma']);

    const health = breachesForFeed(breaches, 'health');
    expect(health.map((breach) => breach.slug)).toEqual(['beta']);
  });

  it('returns an empty array when no breach matches the category', () => {
    expect(breachesForFeed(breaches, 'gaming')).toEqual([]);
  });

  it('handles an empty input list', () => {
    expect(breachesForFeed([], 'all')).toEqual([]);
    expect(breachesForFeed([], 'software')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// feedTitle / feedItemTitle (against the real locale messages)
// ---------------------------------------------------------------------------

describe('feed titles', () => {
  let translateEn: Translator;
  let translateDe: Translator;

  beforeAll(async () => {
    translateEn = await getTranslator('en');
    translateDe = await getTranslator('de');
  });

  it('uses the dedicated "all" message for the aggregate feed', () => {
    expect(feedTitle(translateEn, 'all')).toBe('All verified breaches');
    expect(feedTitle(translateDe, 'all')).toBe('Alle bestätigten Datenpannen');
  });

  it('interpolates the localized category name for category feeds', () => {
    expect(feedTitle(translateEn, 'software')).toBe('Software feed');
    expect(feedTitle(translateDe, 'software')).toBe('Software-Feed');
  });

  it('builds item titles from the service name and criticality label', () => {
    expect(feedItemTitle(translateEn, makeBreach({ service_name: 'Canva', criticality_score: 71 }))).toBe('Canva — High');
    expect(feedItemTitle(translateEn, makeBreach({ service_name: 'Canva', criticality_score: 20 }))).toBe('Canva — Low');
    expect(feedItemTitle(translateEn, makeBreach({ service_name: 'Canva', criticality_score: 85 }))).toBe('Canva — Critical');
    expect(feedItemTitle(translateDe, makeBreach({ service_name: 'Canva', criticality_score: 71 }))).toBe('Canva — Hoch');
  });

  it('marks disputed breaches in item titles', () => {
    const disputed = makeBreach({ service_name: 'Canva', criticality_score: 71, verified_status: 'disputed' });
    expect(feedItemTitle(translateEn, disputed)).toBe('Canva — High (disputed)');
    expect(feedItemTitle(translateDe, disputed)).toBe('Canva — Hoch (umstritten)');
  });
});

// ---------------------------------------------------------------------------
// renderAtomFeed
// ---------------------------------------------------------------------------

describe('renderAtomFeed', () => {
  const translate = stubTranslator(FEED_MESSAGES);

  function render(
    breaches: BreachEvent[],
    overrides: { category?: FeedCategory; locale?: Locale; site?: URL; translate?: Translator } = {},
  ): string {
    return renderAtomFeed({
      site: overrides.site ?? SITE,
      locale: overrides.locale ?? 'en',
      category: overrides.category ?? 'all',
      breaches,
      translate: overrides.translate ?? translate,
    });
  }

  it('renders a well-formed Atom document with feed-level metadata', () => {
    const xml = render([
      makeBreach({ slug: 'alpha', last_updated: '2024-01-02T00:00:00.000Z' }),
      makeBreach({ slug: 'beta', last_updated: '2024-03-04T05:06:07.000Z' }),
    ]);

    expectWellFormed(xml);
    expect(xml.startsWith('<?xml version="1.0" encoding="utf-8"?>')).toBe(true);
    expect(xml).toContain('<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="en">');
    expect(xml).toContain('<id>https://leakfolio.org/feeds/en/all.atom.xml</id>');
    expect(xml).toContain('<title>All verified breaches</title>');
    expect(xml).toContain('<subtitle>Verified public breaches from Leakfolio</subtitle>');
    expect(xml).toContain('<link rel="self" href="https://leakfolio.org/feeds/en/all.atom.xml"/>');
    expect(xml).toContain('<link rel="alternate" href="https://leakfolio.org/en/"/>');
    expect(xml).toContain('<author><name>Leakfolio</name></author>');
  });

  it('sets the feed updated timestamp to the latest last_updated value', () => {
    const xml = render([
      makeBreach({ slug: 'alpha', last_updated: '2024-01-02T00:00:00.000Z' }),
      makeBreach({ slug: 'beta', last_updated: '2024-03-04T05:06:07.000Z' }),
      makeBreach({ slug: 'gamma', last_updated: '2024-02-01T00:00:00.000Z' }),
    ]);

    expect(xml).toContain('<updated>2024-03-04T05:06:07.000Z</updated>');
  });

  it('uses the epoch as updated timestamp when there are no breaches', () => {
    const xml = render([]);

    expectWellFormed(xml);
    expect(xml).toContain('<updated>1970-01-01T00:00:00.000Z</updated>');
    expect(xml).not.toContain('<entry>');
  });

  it('renders one entry per breach with localized absolute links and dates', () => {
    const xml = render([
      makeBreach({
        slug: 'alpha',
        category: 'software',
        date_discovered: '2024-01-01',
        last_updated: '2024-01-02T03:04:05.000Z',
        summary_key: 'breaches.alpha.summary',
      }),
      makeBreach({
        slug: 'beta',
        category: 'health',
        date_discovered: '2024-02-03',
        last_updated: '2024-02-04T03:04:05.000Z',
        summary_key: 'breaches.beta.summary',
      }),
    ]);

    expectWellFormed(xml);
    const doc = parseXml(xml) as AtomFeedDoc;
    const entries = asArray(doc.feed.entry);
    expect(entries).toHaveLength(2);

    const [first, second] = entries as [AtomEntryDoc, AtomEntryDoc];
    expect(first.id).toBe('https://leakfolio.org/en/breaches/alpha/');
    expect(first.link['@_href']).toBe('https://leakfolio.org/en/breaches/alpha/');
    expect(first.published).toBe('2024-01-01T00:00:00.000Z');
    expect(first.updated).toBe('2024-01-02T03:04:05.000Z');
    expect(first.category['@_term']).toBe('software');
    expect(first.summary['@_type']).toBe('text');
    expect(first.summary['#text']).toBe('breaches.alpha.summary');

    expect(second.id).toBe('https://leakfolio.org/en/breaches/beta/');
    expect(second.category['@_term']).toBe('health');
    expect(second.published).toBe('2024-02-03T00:00:00.000Z');
  });

  it('localizes entry links, the self link and xml:lang for other locales', () => {
    const xml = render([makeBreach({ slug: 'alpha' })], { locale: 'de', category: 'software' });

    expectWellFormed(xml);
    expect(xml).toContain('xml:lang="de"');
    expect(xml).toContain('<id>https://leakfolio.org/feeds/de/software.atom.xml</id>');
    expect(xml).toContain('<link rel="self" href="https://leakfolio.org/feeds/de/software.atom.xml"/>');
    expect(xml).toContain('<link rel="alternate" href="https://leakfolio.org/de/"/>');
    expect(xml).toContain('<title>Software feed</title>');

    const doc = parseXml(xml) as AtomFeedDoc;
    const entries = asArray(doc.feed.entry);
    expect(entries[0]?.id).toBe('https://leakfolio.org/de/breaches/alpha/');
  });

  it('escapes XML special characters in titles, summaries and links', () => {
    const dangerousTranslate = stubTranslator({
      ...FEED_MESSAGES,
      'feeds.description': 'Docs & <more> "quoted" \'single\'',
      'breaches.acme.summary': 'Summary with <tags> & "quotes" and \'apostrophes\'',
    });
    const xml = render(
      [
        makeBreach({
          slug: 'acme',
          service_name: 'Acme <Corp> & "Partners" \'LLC\'',
          summary_key: 'breaches.acme.summary',
        }),
      ],
      { translate: dangerousTranslate },
    );

    expectWellFormed(xml);
    expect(xml).not.toContain('<Corp>');
    expect(xml).toContain('Acme &lt;Corp&gt; &amp; &quot;Partners&quot; &apos;LLC&apos; — High');
    expect(xml).toContain('<subtitle>Docs &amp; &lt;more&gt; &quot;quoted&quot; &apos;single&apos;</subtitle>');
    expect(xml).toContain(
      '<summary type="text">Summary with &lt;tags&gt; &amp; &quot;quotes&quot; and &apos;apostrophes&apos;</summary>',
    );
  });

  it('round-trips escaped content back to the original strings when parsed', () => {
    const serviceName = 'Acme <Corp> & "Partners" \'LLC\'';
    const summary = 'Summary with <tags> & "quotes" and \'apostrophes\'';
    const dangerousTranslate = stubTranslator({
      ...FEED_MESSAGES,
      'breaches.acme.summary': summary,
    });
    const xml = render(
      [makeBreach({ slug: 'acme', service_name: serviceName, summary_key: 'breaches.acme.summary' })],
      { translate: dangerousTranslate },
    );

    const doc = parseXml(xml) as AtomFeedDoc;
    const entries = asArray(doc.feed.entry);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.title).toBe(`${serviceName} — High`);
    expect(entries[0]?.summary['#text']).toBe(summary);
  });

  it('resolves relative links against a custom site URL', () => {
    const xml = render([makeBreach({ slug: 'alpha' })], { site: new URL('https://feeds.example.com/base/') });

    expect(xml).toContain('<id>https://feeds.example.com/feeds/en/all.atom.xml</id>');
    expect(xml).toContain('https://feeds.example.com/en/breaches/alpha/');
  });
});

// ---------------------------------------------------------------------------
// Static route helpers
// ---------------------------------------------------------------------------

describe('feedStaticPaths', () => {
  it('generates one path per locale and feed category, including "all"', () => {
    const paths = feedStaticPaths();

    expect(paths).toHaveLength(locales.length * (categories.length + 1));

    const combinations = new Set(paths.map((path) => `${path.params.lang}/${path.params.category}`));
    expect(combinations.size).toBe(paths.length);
    for (const locale of locales) {
      expect(combinations.has(`${locale}/all`)).toBe(true);
      for (const category of categories) {
        expect(combinations.has(`${locale}/${category}`)).toBe(true);
      }
    }
  });

  it('mirrors params into props for each path', () => {
    for (const path of feedStaticPaths()) {
      expect(path.props.locale).toBe(path.params.lang);
      expect(path.props.category).toBe(path.params.category);
      expect(locales).toContain(path.params.lang);
      expect(['all', ...categories]).toContain(path.params.category);
    }
  });
});

describe('rolling retention', () => {
  it('keeps the cutoff date current and moves older records to the archive', () => {
    const result = partitionByRetention([
      makeBreach({ slug: 'older', date_discovered: '2025-12-18' }),
      makeBreach({ slug: 'boundary', date_discovered: '2025-12-19' }),
      makeBreach({ slug: 'recent', date_discovered: '2026-01-01' }),
    ], new Date('2026-12-19T12:00:00Z'));

    expect(result.current.map((breach) => breach.slug)).toEqual(['recent', 'boundary']);
    expect(result.archived.map((breach) => breach.slug)).toEqual(['older']);
  });

  it('clamps a leap-day cutoff to the last day of February', () => {
    const result = partitionByRetention([
      makeBreach({ slug: 'leap-boundary', date_discovered: '2023-02-28' }),
      makeBreach({ slug: 'too-old', date_discovered: '2023-02-27' }),
    ], new Date('2024-02-29T12:00:00Z'));

    expect(result.current.map((breach) => breach.slug)).toEqual(['leap-boundary']);
    expect(result.archived.map((breach) => breach.slug)).toEqual(['too-old']);
  });

  it('keeps historical fixture records available only in the archive', () => {
    const result = partitionByRetention([
      makeBreach({ slug: 'canva-2019', date_discovered: '2019-05-24' }),
      makeBreach({ slug: 'myfitnesspal-2018', date_discovered: '2018-03-25' }),
    ], new Date('2026-12-19T12:00:00Z'));

    expect(result.current).toEqual([]);
    expect(result.archived.map((breach) => breach.slug)).toEqual([
      'canva-2019',
      'myfitnesspal-2018',
    ]);
  });
});

describe('breachStaticPaths', () => {
  it('maps each published breach to a path with matching params and props', () => {
    const published = loadPublishedBreaches();
    const paths = breachStaticPaths('de');

    expect(paths).toHaveLength(published.length);
    expect(paths.map((path) => path.params.id)).toEqual(published.map((breach) => breach.slug));

    const ids = new Set(paths.map((path) => path.params.id));
    expect(ids.size).toBe(paths.length);

    for (const path of paths) {
      expect(path.props.locale).toBe('de');
      expect(path.props.breach.slug).toBe(path.params.id);
      expect(path.params.id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    }
  });

  it('passes through the requested locale', () => {
    for (const locale of locales) {
      const paths = breachStaticPaths(locale);
      expect(paths.every((path) => path.props.locale === locale)).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// Feed endpoint modules
// ---------------------------------------------------------------------------

type FeedApiContext = Parameters<typeof atomGET>[0];

function feedContext(
  props: { locale: Locale; category: FeedCategory },
  site: URL = SITE,
): FeedApiContext {
  return { props, site } as unknown as FeedApiContext;
}

describe('feed endpoint modules', () => {
  it('exposes the same static paths from both endpoints and the routes helper', () => {
    const expected = feedStaticPaths();
    expect(atomGetStaticPaths()).toEqual(expected);
    expect(rssGetStaticPaths()).toEqual(expected);
  });

  it('serves a well-formed Atom feed with the correct headers', async () => {
    const response = await atomGET(feedContext({ locale: 'en', category: 'all' }));

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('application/atom+xml; charset=utf-8');
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=3600');

    const body = await response.text();
    expectWellFormed(body);
    expect(body).toContain('<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="en">');
    expect(body).toContain('<title>All verified breaches</title>');
    expect(body).toContain('<id>https://leakfolio.org/feeds/en/all.atom.xml</id>');

    const current = loadCurrentBreaches();
    const doc = parseXml(body) as AtomFeedDoc;
    expect(asArray(doc.feed.entry)).toHaveLength(current.length);
  });

  it('filters Atom entries by category', async () => {
    const category: FeedCategory = 'software';
    const response = await atomGET(feedContext({ locale: 'en', category }));
    const body = await response.text();

    expectWellFormed(body);
    expect(body).toContain('<id>https://leakfolio.org/feeds/en/software.atom.xml</id>');
    expect(body).toContain('<title>Software feed</title>');

    const expected = breachesForFeed(loadCurrentBreaches(), category);
    const doc = parseXml(body) as AtomFeedDoc;
    const entries = asArray(doc.feed.entry);
    expect(entries).toHaveLength(expected.length);
    for (const entry of entries) {
      expect(entry.category['@_term']).toBe(category);
    }
  });

  it('renders a valid empty Atom feed for a category without breaches', async () => {
    const current = loadCurrentBreaches();
    const emptyCategory = (['all', ...categories] as FeedCategory[]).find(
      (category) => breachesForFeed(current, category).length === 0,
    );
    expect(emptyCategory).toBeDefined();
    if (emptyCategory === undefined) return;

    const response = await atomGET(feedContext({ locale: 'en', category: emptyCategory }));
    const body = await response.text();

    expectWellFormed(body);
    const doc = parseXml(body) as AtomFeedDoc;
    expect(asArray(doc.feed.entry)).toHaveLength(0);
  });

  it('serves a well-formed RSS feed with channel metadata and self link', async () => {
    const response = await rssGET(feedContext({ locale: 'en', category: 'all' }));

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toContain('application/xml');

    const body = await response.text();
    expectWellFormed(body);
    expect(body).toContain('<rss version="2.0"');
    expect(body).toContain('xmlns:atom="http://www.w3.org/2005/Atom"');
    expect(body).toContain('<language>en</language>');

    const doc = parseXml(body) as RssDoc;
    expect(doc.rss['@_version']).toBe('2.0');
    expect(doc.rss.channel.title).toBe('All verified breaches — Leakfolio');
    expect(doc.rss.channel.language).toBe('en');
    expect(doc.rss.channel['atom:link']).toEqual({
      '@_href': 'https://leakfolio.org/feeds/en/all.rss.xml',
      '@_rel': 'self',
      '@_type': 'application/rss+xml',
    });

    const current = loadCurrentBreaches();
    const items = asArray(doc.rss.channel.item);
    expect(items).toHaveLength(current.length);
    for (const item of items) {
      expect(item.link.startsWith('https://leakfolio.org/en/breaches/')).toBe(true);
    }
  });

  it('filters RSS items by category and localizes the channel', async () => {
    const response = await rssGET(feedContext({ locale: 'de', category: 'health' }));
    const body = await response.text();

    expectWellFormed(body);
    expect(body).toContain('<language>de</language>');

    const doc = parseXml(body) as RssDoc;
    expect(doc.rss.channel.title).toBe('Gesundheit und Fitness-Feed — Leakfolio');

    const expected = breachesForFeed(loadCurrentBreaches(), 'health');
    const items = asArray(doc.rss.channel.item);
    expect(items).toHaveLength(expected.length);
    for (const item of items) {
      expect(asArray(item.category)).toContain('health');
      expect(item.link.startsWith('https://leakfolio.org/de/breaches/')).toBe(true);
    }
  });
});
