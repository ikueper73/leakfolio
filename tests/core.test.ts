import { describe, expect, it } from 'vitest';
import de from '../locales/de.json';
import en from '../locales/en.json';
import es from '../locales/es.json';
import fr from '../locales/fr.json';
import {
  applyCriticality,
  criticalityLabel,
  scoreBreach,
} from '../src/lib/criticality';
import {
  breachEventSchema,
  locales,
  type BreachEvent,
  type Locale,
  type VerificationSource,
} from '../src/lib/schema';
import { isDisputed, isPublishable, verificationIssues } from '../src/lib/verification';
import breachFixture from './fixtures/breach.json';

const baseBreach = breachEventSchema.parse(breachFixture);
const asOf = new Date('2024-02-01T00:00:00Z');

function makeBreach(overrides: Partial<BreachEvent> = {}): BreachEvent {
  return { ...structuredClone(baseBreach), ...overrides };
}

function makeSource(
  name: string,
  type: VerificationSource['source_type'],
  url: string,
): VerificationSource {
  return {
    source_name: name,
    source_url: url,
    source_type: type,
    confirmed_at: '2024-01-16',
  };
}

function withSources(
  sources: VerificationSource[],
  status: BreachEvent['verified_status'] = 'verified',
): BreachEvent {
  return makeBreach({
    verified_status: status,
    verification_sources: sources,
    source_urls: sources.map((source) => source.source_url),
  });
}

const vendorSource = makeSource(
  'Example Vendor Advisory',
  'vendor',
  'https://vendor.example/advisory',
);
const firstIndependentSource = makeSource(
  'Independent Report',
  'independent',
  'https://news.example/report',
);
const secondIndependentSource = makeSource(
  'Second Report',
  'independent',
  'https://news.example/second',
);

describe('breachEventSchema', () => {
  it('accepts a complete breach fixture', () => {
    expect(breachEventSchema.safeParse(breachFixture).success).toBe(true);
  });

  const missingId: Record<string, unknown> = { ...baseBreach };
  delete missingId.id;

  const invalidCandidates: Array<readonly [string, unknown]> = [
    ['a missing required field', missingId],
    ['an unknown top-level field', { ...baseBreach, unexpected: true }],
    ['a malformed UUID', { ...baseBreach, id: 'not-a-uuid' }],
    ['an unknown category', { ...baseBreach, category: 'unknown' }],
    ['an empty data-class list', { ...baseBreach, data_classes_exposed: [] }],
    ['a negative affected-user estimate', { ...baseBreach, affected_users_estimate: -1 }],
    ['an empty verification-source list', { ...baseBreach, verification_sources: [] }],
    ['a non-HTTPS source URL', { ...baseBreach, source_urls: ['http://news.example/report'] }],
    ['a non-integer criticality score', { ...baseBreach, criticality_score: 70.5 }],
    ['an out-of-range criticality score', { ...baseBreach, criticality_score: 101 }],
    [
      'an unknown nested field',
      {
        ...baseBreach,
        recommended_action: { ...baseBreach.recommended_action, unexpected: true },
      },
    ],
    ['a malformed discovery date', { ...baseBreach, date_discovered: '15-01-2024' }],
    ['a malformed update timestamp', { ...baseBreach, last_updated: '2024-02-01' }],
  ];

  for (const [description, candidate] of invalidCandidates) {
    it(`rejects ${description}`, () => {
      expect(breachEventSchema.safeParse(candidate).success).toBe(false);
    });
  }
});

describe('criticality scoring', () => {
  it('returns the same complete weighted breakdown for repeated scoring', () => {
    const expected = {
      dataClasses: 20,
      credentials: 15,
      confirmation: 15,
      affectedUsers: 8,
      age: 7,
      mitigation: 5,
      total: 70,
      label: 'high',
      reasonKeys: [
        'criticality.reason.sensitive_data',
        'criticality.reason.credentials',
        'criticality.reason.vendor_confirmed',
        'criticality.reason.recent',
        'criticality.reason.action_available',
      ],
    };

    expect(scoreBreach(baseBreach, asOf)).toEqual(expected);
    expect(scoreBreach(baseBreach, new Date(asOf))).toEqual(expected);
    expect(scoreBreach(baseBreach, asOf)).toEqual(expected);
  });

  const labelCases = [
    [0, 'low'],
    [29, 'low'],
    [30, 'moderate'],
    [54, 'moderate'],
    [55, 'high'],
    [79, 'high'],
    [80, 'critical'],
    [100, 'critical'],
  ] as const;

  for (const [score, label] of labelCases) {
    it(`maps the label boundary ${score} to ${label}`, () => {
      expect(criticalityLabel(score)).toBe(label);
    });
  }

  const affectedUserCases: Array<readonly [number | null, number]> = [
    [null, 5],
    [0, 2],
    [99_999, 2],
    [100_000, 5],
    [999_999, 5],
    [1_000_000, 8],
    [9_999_999, 8],
    [10_000_000, 12],
    [100_000_000, 12],
    [100_000_001, 15],
  ];

  for (const [count, points] of affectedUserCases) {
    it(`assigns ${points} affected-user points for ${String(count)}`, () => {
      const breakdown = scoreBreach(makeBreach({ affected_users_estimate: count }), asOf);
      expect(breakdown.affectedUsers).toBe(points);
    });
  }

  const ageCases = [
    ['2024-06-24', 10],
    ['2024-06-23', 7],
    ['2024-05-31', 7],
    ['2024-05-30', 4],
    ['2024-04-01', 4],
    ['2024-03-31', 1],
  ] as const;

  for (const [dateDiscovered, points] of ageCases) {
    it(`assigns ${points} age points at the ${dateDiscovered} boundary`, () => {
      const breakdown = scoreBreach(
        makeBreach({ date_discovered: dateDiscovered }),
        new Date('2024-06-30T00:00:00Z'),
      );
      expect(breakdown.age).toBe(points);
    });
  }

  it('uses the highest data-class weight and the appropriate credential supplement', () => {
    const plaintext = scoreBreach(
      makeBreach({ data_classes_exposed: ['email', 'password_plaintext', 'financial'] }),
      asOf,
    );
    expect(plaintext.dataClasses).toBe(30);
    expect(plaintext.credentials).toBe(20);

    const hashed = scoreBreach(
      makeBreach({ data_classes_exposed: ['email', 'password_hash', 'name'] }),
      asOf,
    );
    expect(hashed.dataClasses).toBe(20);
    expect(hashed.credentials).toBe(15);

    const noCredentials = scoreBreach(
      makeBreach({ data_classes_exposed: ['email', 'name'] }),
      asOf,
    );
    expect(noCredentials.dataClasses).toBe(10);
    expect(noCredentials.credentials).toBe(0);
  });

  it('weights vendor, regulator, and distinct independent confirmation differently', () => {
    const regulator = makeSource('Regulator', 'regulator', 'https://regulator.example/report');
    const otherIndependent = makeSource('Other Report', 'independent', 'https://other.example/report');

    expect(scoreBreach(withSources([vendorSource]), asOf).confirmation).toBe(15);
    expect(scoreBreach(withSources([regulator]), asOf).confirmation).toBe(12);
    expect(
      scoreBreach(withSources([firstIndependentSource, otherIndependent]), asOf).confirmation,
    ).toBe(8);
    expect(scoreBreach(withSources([firstIndependentSource]), asOf).confirmation).toBe(0);
  });

  it('applies every mitigation weight', () => {
    const cases = [
      ['none', 10],
      ['password_change', 5],
      ['vendor_remediated', 0],
      ['other', 5],
    ] as const;

    for (const [status, points] of cases) {
      expect(scoreBreach(makeBreach({ mitigation_status: status }), asOf).mitigation).toBe(points);
    }
  });
});

describe('criticality explanations', () => {
  it('applies the score and explanation without mutating the input', () => {
    const input = makeBreach({
      criticality_score: 0,
      criticality_explanation: {
        template_key: 'criticality.explanation',
        reason_keys: ['criticality.reason.limited_impact'],
      },
    });
    const snapshot = structuredClone(input);

    const result = applyCriticality(input, asOf);

    expect(result).toEqual(baseBreach);
    expect(result).not.toBe(input);
    expect(input).toEqual(snapshot);
  });

  it('includes regulator and large-exposure reasons at their thresholds', () => {
    const regulator = makeSource('Regulator', 'regulator', 'https://regulator.example/report');
    const breakdown = scoreBreach(
      makeBreach({
        verification_sources: [regulator],
        affected_users_estimate: 10_000_000,
      }),
      asOf,
    );

    expect(breakdown.reasonKeys).toContain('criticality.reason.regulator_confirmed');
    expect(breakdown.reasonKeys).toContain('criticality.reason.large_exposure');
    expect(breakdown.reasonKeys).not.toContain('criticality.reason.vendor_confirmed');
  });

  it('uses the limited-impact reason when no other reason applies', () => {
    const breakdown = scoreBreach(
      makeBreach({
        data_classes_exposed: ['email'],
        affected_users_estimate: 0,
        verification_sources: [firstIndependentSource],
        mitigation_status: 'vendor_remediated',
        date_discovered: '2020-01-01',
      }),
      asOf,
    );

    expect(breakdown.reasonKeys).toEqual(['criticality.reason.limited_impact']);
  });
});

describe('verification policy', () => {
  const vendorIssue = 'Published breaches require a vendor confirmation source.';
  const independentIssue = 'Published breaches require two distinct independent sources.';
  const missingDisputeIssue = 'Disputed breaches require dispute details with evidence URLs.';
  const unexpectedDisputeIssue = 'Only disputed breaches may include dispute details.';
  const dispute = { opened_at: '2024-02-01', evidence_urls: ['https://vendor.example/correction'] };
  const fullSources = () => [vendorSource, firstIndependentSource, secondIndependentSource];

  it('publishes a verified breach with a vendor and two distinct independent sources', () => {
    expect(verificationIssues(baseBreach)).toEqual([]);
    expect(isPublishable(baseBreach)).toBe(true);
  });

  it('allows a regulator to be one of the two distinct non-vendor sources', () => {
    const regulator = makeSource('Regulator', 'regulator', 'https://regulator.example/report');
    const breach = withSources([vendorSource, regulator, firstIndependentSource]);

    expect(verificationIssues(breach)).toEqual([]);
    expect(isPublishable(breach)).toBe(true);
  });

  it('rejects a verified breach missing vendor confirmation', () => {
    const breach = withSources([firstIndependentSource, secondIndependentSource]);

    expect(verificationIssues(breach)).toEqual([vendorIssue]);
    expect(isPublishable(breach)).toBe(false);
  });

  it('rejects duplicate non-vendor sources after name normalization', () => {
    const duplicate = makeSource(
      '  independent report ',
      'independent',
      'https://news.example/duplicate',
    );
    const breach = withSources([vendorSource, firstIndependentSource, duplicate]);

    expect(verificationIssues(breach)).toEqual([independentIssue]);
    expect(isPublishable(breach)).toBe(false);
  });

  it('rejects a vendor-only verified breach', () => {
    const breach = withSources([vendorSource]);

    expect(verificationIssues(breach)).toEqual([independentIssue]);
    expect(isPublishable(breach)).toBe(false);
  });

  it('rejects a verified breach with no sources', () => {
    const breach = withSources([]);

    expect(verificationIssues(breach)).toEqual([vendorIssue, independentIssue]);
    expect(isPublishable(breach)).toBe(false);
  });

  it('does not publish pending or retracted breaches', () => {
    for (const status of ['pending', 'retracted'] as const) {
      const breach = withSources(fullSources(), status);
      expect(verificationIssues(breach)).toEqual([]);
      expect(isPublishable(breach)).toBe(false);
    }
  });

  it('keeps publishing a disputed breach so it is labeled instead of removed', () => {
    const breach = { ...withSources(fullSources(), 'disputed'), dispute };

    expect(verificationIssues(breach)).toEqual([]);
    expect(isPublishable(breach)).toBe(true);
    expect(isDisputed(breach)).toBe(true);
    expect(isDisputed(baseBreach)).toBe(false);
  });

  it('rejects a disputed breach without dispute details', () => {
    const breach = withSources(fullSources(), 'disputed');

    expect(verificationIssues(breach)).toEqual([missingDisputeIssue]);
    expect(isPublishable(breach)).toBe(false);
  });

  it('still requires the full verification evidence for a disputed breach', () => {
    const breach = { ...withSources([vendorSource], 'disputed'), dispute };

    expect(verificationIssues(breach)).toEqual([independentIssue]);
    expect(isPublishable(breach)).toBe(false);
  });

  it('rejects dispute details on a breach that is not disputed', () => {
    for (const status of ['verified', 'pending'] as const) {
      const breach = { ...withSources(fullSources(), status), dispute };
      expect(verificationIssues(breach)).toEqual([unexpectedDisputeIssue]);
      expect(isPublishable(breach)).toBe(false);
    }
  });

  it('rejects dispute details without HTTPS evidence', () => {
    const base = { ...withSources(fullSources(), 'disputed') };
    expect(breachEventSchema.safeParse({ ...base, dispute: { opened_at: '2024-02-01', evidence_urls: [] } }).success).toBe(false);
    expect(breachEventSchema.safeParse({ ...base, dispute: { opened_at: '2024-02-01', evidence_urls: ['http://insecure.example'] } }).success).toBe(false);
    expect(breachEventSchema.safeParse({ ...base, dispute }).success).toBe(true);
  });
});

type LeafMap = Map<string, unknown>;

function flattenLeaves(value: unknown, prefix = '', leaves: LeafMap = new Map()): LeafMap {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      const path = prefix ? `${prefix}.${key}` : key;
      flattenLeaves(child, path, leaves);
    }
  } else if (prefix) {
    leaves.set(prefix, value);
  }
  return leaves;
}

function placeholderNames(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  return [...value.matchAll(/{{\s*([^{}]+?)\s*}}/g)]
    .map((match) => match[1].trim())
    .sort();
}

const localeMessages: Record<Locale, unknown> = { en, de, fr, es };
const englishLeaves = flattenLeaves(en);

describe('locale JSON consistency', () => {
  for (const locale of locales) {
    it(`${locale} has exactly the English leaf keys`, () => {
      const leaves = flattenLeaves(localeMessages[locale]);
      expect([...leaves.keys()].sort()).toEqual([...englishLeaves.keys()].sort());
    });

    it(`${locale} has non-empty strings and the same placeholders as English`, () => {
      const leaves = flattenLeaves(localeMessages[locale]);

      for (const [key, englishValue] of englishLeaves) {
        const translated = leaves.get(key);
        expect(typeof translated, `${locale}:${key} should be a string`).toBe('string');
        if (typeof translated !== 'string') continue;

        expect(translated.length, `${locale}:${key} should not be empty`).toBeGreaterThan(0);
        expect(placeholderNames(translated), `${locale}:${key} placeholders`).toEqual(
          placeholderNames(englishValue),
        );
      }
    });
  }
});
