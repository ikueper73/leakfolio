import { createHash } from 'node:crypto';
import { applyCriticality } from './criticality';
import type { BreachEvent, Category, DataClass } from './schema';

export interface HibpBreach {
  Name: string;
  Title: string;
  Domain: string;
  BreachDate: string;
  AddedDate: string;
  PwnCount: number;
  Description: string;
  DataClasses: string[];
  IsVerified: boolean;
  IsRetired: boolean;
  IsSpamList: boolean;
}

export interface CisaKevEntry {
  cveID: string;
  vendorProject: string;
  product: string;
  vulnerabilityName: string;
  dateAdded: string;
  shortDescription: string;
  requiredAction: string;
  dueDate: string;
  knownRansomwareCampaignUse: string;
  notes: string;
  cwes?: string[];
}

function deterministicUuid(namespace: string, value: string): string {
  const hash = createHash('sha256').update(`${namespace}:${value}`).digest('hex');
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    `5${hash.slice(13, 16)}`,
    `a${hash.slice(17, 20)}`,
    hash.slice(20, 32),
  ].join('-');
}

export function slugify(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/([a-z])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function inferCategory(value: string, classes: DataClass[]): Category {
  if (classes.includes('financial')) return 'financial';
  if (classes.includes('health')) return 'health';
  const normalized = value.toLowerCase();
  if (/facebook|instagram|linkedin|reddit|tiktok|twitter|x\.com/.test(normalized)) return 'social';
  if (/steam|epicgames|roblox|playstation|xbox|nintendo/.test(normalized)) return 'gaming';
  if (/amazon|ebay|etsy|shopify|walmart|target/.test(normalized)) return 'retail';
  if (/fitbit|garmin|ring|nest|roku|tesla/.test(normalized)) return 'iot';
  return 'other';
}

function mapDataClasses(input: HibpBreach): DataClass[] {
  const description = input.Description.toLowerCase();
  const mapped = input.DataClasses.map((dataClass): DataClass => {
    switch (dataClass) {
      case 'Email addresses': return 'email';
      case 'Passwords':
        return /plain[ -]?text|unencrypted passwords/.test(description)
          ? 'password_plaintext'
          : 'password_hash';
      case 'Names': return 'name';
      case 'Physical addresses': return 'address';
      case 'Phone numbers': return 'phone';
      case 'Credit cards':
      case 'Bank account numbers': return 'financial';
      case 'Government issued IDs': return 'government_id';
      case 'Personal health data':
      case 'Health insurance information':
      case 'HIV statuses':
      case 'Disabilities': return 'health';
      default: return 'other';
    }
  });
  return [...new Set(mapped)];
}

function extractedLinks(html: string): string[] {
  return [...html.matchAll(/href="(https:\/\/[^"]+)"/g)]
    .map((match) => match[1].replaceAll('&amp;', '&'));
}

export function normalizeHibpBreach(input: HibpBreach, asOf: Date): BreachEvent {
  const slug = slugify(input.Name);
  const classes = mapDataClasses(input);
  const hasCredentials = classes.includes('password_hash') || classes.includes('password_plaintext');
  const sourceUrl = `https://haveibeenpwned.com/Breach/${encodeURIComponent(input.Name)}`;
  const breach: BreachEvent = {
    id: deterministicUuid('hibp', input.Name),
    slug,
    service_name: input.Title || input.Name,
    vendor: input.Domain || input.Title || input.Name,
    category: inferCategory(`${input.Name} ${input.Domain}`, classes),
    date_discovered: input.AddedDate.slice(0, 10),
    date_occurred: input.BreachDate || null,
    severity: null,
    data_classes_exposed: classes,
    affected_users_estimate: input.PwnCount,
    verified_status: 'pending',
    verification_sources: [{
      source_name: 'Have I Been Pwned',
      source_url: sourceUrl,
      source_type: 'independent',
      confirmed_at: input.AddedDate.slice(0, 10),
    }],
    source_urls: [sourceUrl, ...extractedLinks(input.Description)],
    recommended_action: {
      action_key: hasCredentials ? 'change_password' : 'check_affected',
      severity_level: hasCredentials ? 'recommended' : 'information',
    },
    mitigation_status: hasCredentials ? 'password_change' : 'other',
    summary_key: `breaches.${slug}.summary`,
    details_key: `breaches.${slug}.details`,
    criticality_score: 0,
    criticality_explanation: {
      template_key: 'criticality.explanation',
      reason_keys: ['criticality.reason.limited_impact'],
    },
    ingested_at: asOf.toISOString(),
    last_updated: asOf.toISOString(),
  };
  return applyCriticality(breach, asOf);
}

export function normalizeCisaKev(input: CisaKevEntry, asOf: Date): BreachEvent {
  const slug = `cisa-${slugify(input.cveID)}`;
  const sourceUrl = 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog';
  const sourceUrls = [sourceUrl];
  const actionMatch = input.requiredAction.match(/https:\/\/[^\s<>"']+/);
  if (actionMatch) sourceUrls.push(actionMatch[0].replace(/[.,;:!?]+$/, ''));

  const breach: BreachEvent = {
    id: deterministicUuid('cisa-kev', input.cveID),
    slug,
    service_name: `${input.vendorProject} ${input.product}`,
    vendor: input.vendorProject,
    category: 'software',
    date_discovered: input.dateAdded,
    date_occurred: null,
    severity: null,
    data_classes_exposed: ['other'],
    affected_users_estimate: null,
    verified_status: 'pending',
    verification_sources: [{
      source_name: 'CISA Known Exploited Vulnerabilities',
      source_url: sourceUrl,
      source_type: 'regulator',
      confirmed_at: input.dateAdded,
    }],
    source_urls: sourceUrls,
    recommended_action: {
      action_key: 'review_vendor_guidance',
      severity_level: 'information',
    },
    mitigation_status: 'other',
    summary_key: `breaches.${slug}.summary`,
    details_key: `breaches.${slug}.details`,
    criticality_score: 0,
    criticality_explanation: {
      template_key: 'criticality.explanation',
      reason_keys: ['criticality.reason.limited_impact'],
    },
    ingested_at: asOf.toISOString(),
    last_updated: asOf.toISOString(),
  };
  return applyCriticality(breach, asOf);
}
