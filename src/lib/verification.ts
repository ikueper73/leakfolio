import type { BreachEvent } from './schema';

function normalizedSourceName(name: string): string {
  return name.trim().toLowerCase();
}

export function verificationIssues(breach: BreachEvent): string[] {
  if (breach.verified_status !== 'verified') {
    return [];
  }

  const issues: string[] = [];
  const hasVendorConfirmation = breach.verification_sources.some(
    (source) => source.source_type === 'vendor',
  );
  const independentSources = new Set(
    breach.verification_sources
      .filter((source) => source.source_type !== 'vendor')
      .map((source) => normalizedSourceName(source.source_name)),
  );

  if (!hasVendorConfirmation) {
    issues.push('Verified breaches require a vendor confirmation source.');
  }
  if (independentSources.size < 2) {
    issues.push('Verified breaches require two distinct independent sources.');
  }

  return issues;
}

export function isPublishable(breach: BreachEvent): boolean {
  return breach.verified_status === 'verified' && verificationIssues(breach).length === 0;
}
