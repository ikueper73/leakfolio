import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse } from 'yaml';

export const REQUIRED_GOVERNANCE_FILES = [
  'LICENSE',
  'README.md',
  'ROADMAP.md',
  '.github/CONTRIBUTING.md',
  '.github/CODE_OF_CONDUCT.md',
  '.github/SECURITY.md',
  '.github/PULL_REQUEST_TEMPLATE.md',
  '.github/teams.json',
  '.github/dependabot.yml',
  '.github/workflows/ci.yml',
  '.github/ISSUE_TEMPLATE/config.yml',
  '.github/ISSUE_TEMPLATE/bug_report.yml',
  '.github/ISSUE_TEMPLATE/breach-data.yml',
  '.github/ISSUE_TEMPLATE/translation.yml',
  '.github/ISSUE_TEMPLATE/criticality-rfc.yml',
  'data/LICENSE.md',
  'data/LICENSE-CC0.txt',
  'data/breaches/README.md',
  'data/sources/README.md',
  'docs/GOVERNANCE.md',
  'docs/PRIVACY.md',
  'docs/THREAT_MODEL.md',
  'docs/TRANSLATION_GUIDE.md',
  'docs/RFC/README.md',
  'docs/RFC/TEMPLATE.md',
  'locales/README.md',
  'locales/reviewers.json',
  'locales/status.json',
] as const;

const TEAM_ROLES = ['coreMaintainers', 'breachCurators', 'securityResponders'] as const;
const REVIEW_STATUSES = new Set([
  'source',
  'machine-translated-pending-community-review',
  'community-reviewed',
]);

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validUsername(value: unknown): value is string {
  return typeof value === 'string'
    && value.length <= 39
    && /^[a-z\d](?:[a-z\d-]*[a-z\d])?$/i.test(value);
}

export function validateUsernameRoster(value: unknown, field: string): string[] {
  if (!Array.isArray(value)) return [`${field} must be an array`];
  const failures: string[] = [];
  const seen = new Set<string>();
  value.forEach((username, index) => {
    if (!validUsername(username)) {
      failures.push(`${field}[${index}] must be a valid GitHub username`);
      return;
    }
    const normalized = username.toLowerCase();
    if (seen.has(normalized)) failures.push(`${field} contains duplicate username ${username}`);
    seen.add(normalized);
  });
  return failures;
}

export function validateTeamRoster(value: unknown): string[] {
  if (!isObject(value)) return ['.github/teams.json must contain a JSON object'];
  return TEAM_ROLES.flatMap((role) => validateUsernameRoster(value[role], `.github/teams.json:${role}`));
}

export function validateTranslationReview(statusValue: unknown, reviewersValue: unknown): string[] {
  const failures: string[] = [];
  if (!isObject(statusValue) || !isObject(statusValue.locales)) {
    failures.push('locales/status.json:locales must be an object');
  }
  if (!isObject(reviewersValue) || !isObject(reviewersValue.reviewers)) {
    failures.push('locales/reviewers.json:reviewers must be an object');
  }
  if (failures.length > 0) return failures;

  const locales = (statusValue as JsonObject).locales as JsonObject;
  const reviewers = (reviewersValue as JsonObject).reviewers as JsonObject;
  for (const locale of new Set([...Object.keys(locales), ...Object.keys(reviewers)])) {
    if (!(locale in locales)) failures.push(`locales/reviewers.json contains unknown locale ${locale}`);
    if (!(locale in reviewers)) failures.push(`locales/status.json locale ${locale} has no reviewer roster`);
  }

  for (const [locale, status] of Object.entries(locales)) {
    if (typeof status !== 'string' || !REVIEW_STATUSES.has(status)) {
      failures.push(`locales/status.json:${locale} has invalid review status`);
      continue;
    }
    const localeReviewers = reviewers[locale];
    failures.push(...validateUsernameRoster(localeReviewers, `locales/reviewers.json:${locale}`));
    if (status === 'community-reviewed' && Array.isArray(localeReviewers) && localeReviewers.length === 0) {
      failures.push(`locales/status.json:${locale} is community-reviewed but has no designated reviewer`);
    }
  }
  return failures;
}

export function validateCiWorkflow(value: unknown): string[] {
  if (!isObject(value)) return ['.github/workflows/ci.yml must contain a YAML object'];
  const failures: string[] = [];
  const permissions = value.permissions;
  if (!isObject(permissions)
    || Object.keys(permissions).length !== 1
    || permissions.contents !== 'read') {
    failures.push('.github/workflows/ci.yml: permissions must be exactly { contents: read }');
  }

  const concurrency = value.concurrency;
  if (!isObject(concurrency)
    || typeof concurrency.group !== 'string'
    || !concurrency.group.trim()
    || concurrency['cancel-in-progress'] !== true) {
    failures.push('.github/workflows/ci.yml: concurrency requires a group and cancel-in-progress: true');
  }

  const jobs = value.jobs;
  if (!isObject(jobs) || Object.keys(jobs).length !== 1 || !isObject(jobs.verify)) {
    failures.push('.github/workflows/ci.yml: expected only the verify job');
    return failures;
  }
  const verify = jobs.verify;
  if (typeof verify['timeout-minutes'] !== 'number' || verify['timeout-minutes'] <= 0) {
    failures.push('.github/workflows/ci.yml: verify requires a positive timeout-minutes');
  }
  if ('permissions' in verify) {
    const jobPermissions = verify.permissions;
    if (!isObject(jobPermissions)
      || Object.keys(jobPermissions).length !== 1
      || jobPermissions.contents !== 'read') {
      failures.push('.github/workflows/ci.yml: verify job permissions must be exactly { contents: read }');
    }
  }
  if (!Array.isArray(verify.steps)) {
    failures.push('.github/workflows/ci.yml: verify.steps must be an array');
    return failures;
  }

  const commands = verify.steps.map((step) => isObject(step) && typeof step.run === 'string' ? step.run : '');
  for (const command of [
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
  ]) {
    if (!commands.includes(command)) {
      failures.push(`.github/workflows/ci.yml requires a dedicated run step: ${command}`);
    }
  }
  return failures;
}

function readJson(root: string, relativePath: string, failures: string[]): unknown {
  try {
    return JSON.parse(readFileSync(path.join(root, relativePath), 'utf8')) as unknown;
  } catch (error) {
    failures.push(`${relativePath}: invalid JSON (${error instanceof Error ? error.message : String(error)})`);
    return undefined;
  }
}

export function validateGovernance(root: string): string[] {
  const failures: string[] = [];
  const contents = new Map<string, string>();
  for (const relativePath of REQUIRED_GOVERNANCE_FILES) {
    const absolutePath = path.join(root, relativePath);
    if (!existsSync(absolutePath)) {
      failures.push(`Missing required governance file: ${relativePath}`);
      continue;
    }
    const content = readFileSync(absolutePath, 'utf8');
    if (!content.trim()) failures.push(`Governance file is empty: ${relativePath}`);
    contents.set(relativePath, content);
  }

  const license = contents.get('LICENSE') ?? '';
  if (!license.includes('MIT License') || !license.includes('Permission is hereby granted')) {
    failures.push('LICENSE must contain the MIT license text');
  }
  const dataLicense = contents.get('data/LICENSE-CC0.txt') ?? '';
  if (!dataLicense.includes('CC0 1.0 Universal')) {
    failures.push('data/LICENSE-CC0.txt must contain the CC0 1.0 Universal legal code');
  }

  const packageJson = readJson(root, 'package.json', failures);
  if (!isObject(packageJson) || packageJson.license !== 'MIT') {
    failures.push('package.json: license must be MIT');
  }

  const ci = contents.get('.github/workflows/ci.yml');
  if (ci !== undefined) {
    try {
      failures.push(...validateCiWorkflow(parse(ci) as unknown));
    } catch (error) {
      failures.push(`.github/workflows/ci.yml: invalid YAML (${error instanceof Error ? error.message : String(error)})`);
    }
  }

  const teams = readJson(root, '.github/teams.json', failures);
  if (teams !== undefined) failures.push(...validateTeamRoster(teams));
  const status = readJson(root, 'locales/status.json', failures);
  const reviewers = readJson(root, 'locales/reviewers.json', failures);
  if (status !== undefined && reviewers !== undefined) {
    failures.push(...validateTranslationReview(status, reviewers));
  }
  return failures;
}

function main(): void {
  const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const failures = validateGovernance(projectRoot);
  if (failures.length > 0) {
    console.error(failures.join('\n'));
    process.exitCode = 1;
    return;
  }
  console.log(`Governance validation passed (${REQUIRED_GOVERNANCE_FILES.length} required files, CI gates, licenses, and review rosters). Empty appointment rosters remain valid while review is pending.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
