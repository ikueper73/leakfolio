import type { BreachEvent } from './schema';

const publishedStatuses: ReadonlySet<BreachEvent['verified_status']> = new Set(['verified', 'disputed']);

function normalizedSourceName(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Verified and disputed records are both published: a dispute labels a record
 * that already met the verification policy instead of silently removing it.
 * Both must therefore keep the full verification evidence.
 */
export function verificationIssues(breach: BreachEvent): string[] {
  const issues: string[] = [];

  if (breach.verified_status === 'disputed' && breach.dispute === undefined) {
    issues.push('Disputed breaches require dispute details with evidence URLs.');
  }
  if (breach.verified_status !== 'disputed' && breach.dispute !== undefined) {
    issues.push('Only disputed breaches may include dispute details.');
  }

  if (!publishedStatuses.has(breach.verified_status)) {
    return issues;
  }

  const hasVendorConfirmation = breach.verification_sources.some(
    (source) => source.source_type === 'vendor',
  );
  const independentSources = new Set(
    breach.verification_sources
      .filter((source) => source.source_type !== 'vendor')
      .map((source) => normalizedSourceName(source.source_name)),
  );

  if (!hasVendorConfirmation) {
    issues.push('Published breaches require a vendor confirmation source.');
  }
  if (independentSources.size < 2) {
    issues.push('Published breaches require two distinct independent sources.');
  }

  return issues;
}

export function isPublishable(breach: BreachEvent): boolean {
  return publishedStatuses.has(breach.verified_status) && verificationIssues(breach).length === 0;
}

export function isDisputed(breach: BreachEvent): boolean {
  return breach.verified_status === 'disputed';
}
