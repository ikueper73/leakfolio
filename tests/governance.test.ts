import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  REQUIRED_GOVERNANCE_FILES,
  validateCiWorkflow,
  validateGovernance,
  validateTeamRoster,
  validateTranslationReview,
  validateUsernameRoster,
} from '../scripts/validate-governance';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function translationStatus(status: string) {
  return { locales: { en: 'source', de: status } };
}

function reviewerRoster(reviewers: string[]) {
  return { reviewers: { en: [], de: reviewers } };
}

function validCiWorkflow() {
  return {
    permissions: { contents: 'read' },
    concurrency: { group: 'ci-${{ github.ref }}', 'cancel-in-progress': true },
    jobs: {
      verify: {
        'timeout-minutes': 30,
        steps: [
          'npm ci',
          'npm run license:validate',
          'npm run governance:validate',
          'npm audit --audit-level=high',
          'npm test',
          'npm run check',
          'npx tsc --noEmit',
          'npm run build',
          'npm run license:validate -- --published-output',
          'npx playwright install --with-deps chromium',
          'npm run audit:frontend',
        ].map((run) => ({ run })),
      },
    },
  };
}

describe('governance validation', () => {
  it('accepts the repository governance files and pending appointments', () => {
    expect(validateGovernance(projectRoot)).toEqual([]);
    expect(REQUIRED_GOVERNANCE_FILES.length).toBeGreaterThanOrEqual(25);
  });

  it('rejects malformed and duplicate usernames case-insensitively', () => {
    expect(validateUsernameRoster(['Valid-User', 'valid-user', '-invalid'], 'team')).toEqual([
      'team contains duplicate username valid-user',
      'team[2] must be a valid GitHub username',
    ]);
  });

  it('requires every team role to be an array', () => {
    const failures = validateTeamRoster({ coreMaintainers: [], breachCurators: [] });
    expect(failures).toContain('.github/teams.json:securityResponders must be an array');
  });

  it('allows empty reviewer rosters while community review is pending', () => {
    expect(validateTranslationReview(
      translationStatus('machine-translated-pending-community-review'),
      reviewerRoster([]),
    )).toEqual([]);
  });

  it('rejects reviewed translations without a designated reviewer', () => {
    expect(validateTranslationReview(
      translationStatus('community-reviewed'),
      reviewerRoster([]),
    )).toContain('locales/status.json:de is community-reviewed but has no designated reviewer');
    expect(validateTranslationReview(
      translationStatus('community-reviewed'),
      reviewerRoster(['reviewer']),
    )).toEqual([]);
  });

  it('rejects unknown review statuses and mismatched locale rosters', () => {
    const failures = validateTranslationReview(
      { locales: { de: 'approved', fr: 'source' } },
      { reviewers: { de: [], es: [] } },
    );
    expect(failures).toContain('locales/status.json:de has invalid review status');
    expect(failures).toContain('locales/status.json locale fr has no reviewer roster');
    expect(failures).toContain('locales/reviewers.json contains unknown locale es');
  });

  it('validates CI structurally instead of matching comments or substrings', () => {
    const workflow = validCiWorkflow();
    expect(validateCiWorkflow(workflow)).toEqual([]);
    const echoOnly = {
      ...workflow,
      jobs: { verify: { ...workflow.jobs.verify, steps: [{ run: 'echo "npm ci && npm test"' }] } },
    };
    const failures = validateCiWorkflow(echoOnly);
    expect(failures).toContain('.github/workflows/ci.yml requires a dedicated run step: npm ci');
    expect(failures).toContain('.github/workflows/ci.yml requires a dedicated run step: npm test');
  });

  it('rejects extra workflow permissions and missing timeout or concurrency', () => {
    const workflow = validCiWorkflow();
    expect(validateCiWorkflow({
      ...workflow,
      permissions: { contents: 'read', actions: 'write' },
    })).toContain('.github/workflows/ci.yml: permissions must be exactly { contents: read }');
    expect(validateCiWorkflow({
      ...workflow,
      concurrency: { group: 'ci', 'cancel-in-progress': false },
      jobs: { verify: { ...workflow.jobs.verify, 'timeout-minutes': 0 } },
    })).toEqual(expect.arrayContaining([
      '.github/workflows/ci.yml: concurrency requires a group and cancel-in-progress: true',
      '.github/workflows/ci.yml: verify requires a positive timeout-minutes',
    ]));
  });
});
