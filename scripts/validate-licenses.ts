import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import policyJson from './license-policy.json';

interface PackageMeta {
  license?: string;
  dev?: boolean;
  optional?: boolean;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  productionReachable?: boolean;
}

interface LicensePolicy {
  permissiveLicenses: string[];
  buildOnlyPackages: Record<string, string>;
  productionBuildPackages: Record<string, string>;
  optionalBuildPackages: Record<string, string[]>;
  publishedOutputForbiddenMarkers: string[];
  notes: {
    buildOnly: string;
    productionBuild: string;
    buildOnlyOptional: string;
  };
}

interface Lockfile {
  packages?: Record<string, PackageMeta>;
}

export interface PublishedFile {
  path: string;
  content: string;
}

export type LicenseClassification =
  | { status: 'allowed' | 'build-only' | 'build-only-optional'; license: string; reason: string }
  | { status: 'fail'; license: string; reason: string };

const policy = policyJson as LicensePolicy;

function matchesPattern(name: string, pattern: string): boolean {
  return pattern.endsWith('*')
    ? name.startsWith(pattern.slice(0, -1))
    : name === pattern;
}

function matchingKey(name: string, patterns: Record<string, unknown>): string | undefined {
  return Object.keys(patterns).find((pattern) => matchesPattern(name, pattern));
}

export function packageName(packagePath: string): string {
  const marker = 'node_modules/';
  const index = packagePath.lastIndexOf(marker);
  return index === -1 ? packagePath : packagePath.slice(index + marker.length);
}

export function classifyPackage(
  name: string,
  meta: PackageMeta,
  rules: LicensePolicy = policy,
): LicenseClassification {
  const license = meta.license?.trim() ?? '';
  if (!license) return { status: 'fail', license: 'MISSING', reason: 'No license metadata' };
  if (rules.permissiveLicenses.includes(license)) {
    return { status: 'allowed', license, reason: 'Permissive license allowlist' };
  }

  const buildPattern = matchingKey(name, rules.buildOnlyPackages);
  if (buildPattern && rules.buildOnlyPackages[buildPattern] === license) {
    if (meta.dev === true && meta.productionReachable !== true) {
      return { status: 'build-only', license, reason: rules.notes.buildOnly };
    }
    return {
      status: 'fail',
      license,
      reason: 'Development-only exception requires npm dev metadata and no production-graph path',
    };
  }

  const productionPattern = matchingKey(name, rules.productionBuildPackages);
  if (productionPattern && rules.productionBuildPackages[productionPattern] === license) {
    if (meta.productionReachable === true) {
      return { status: 'build-only', license, reason: rules.notes.productionBuild };
    }
    return {
      status: 'fail',
      license,
      reason: 'Production build exception requires an explicit production-graph path',
    };
  }

  const optionalPattern = matchingKey(name, rules.optionalBuildPackages);
  if (meta.optional && optionalPattern
    && rules.optionalBuildPackages[optionalPattern].includes(license)) {
    return { status: 'build-only-optional', license, reason: rules.notes.buildOnlyOptional };
  }

  return {
    status: 'fail',
    license,
    reason: 'License or package is not explicitly approved; add a reviewed policy exception before merging',
  };
}

function dependencyNames(meta: PackageMeta): string[] {
  return [...new Set([
    ...Object.keys(meta.dependencies ?? {}),
    ...Object.keys(meta.optionalDependencies ?? {}),
    ...Object.keys(meta.peerDependencies ?? {}),
  ])];
}

function resolveDependency(
  packages: Record<string, PackageMeta>,
  importerPath: string,
  name: string,
): string | undefined {
  let directory = importerPath;
  while (true) {
    const candidate = path.posix.join(directory, 'node_modules', name);
    if (packages[candidate]) return candidate;
    if (!directory) return undefined;
    const parent = path.posix.dirname(directory);
    if (parent === directory) return undefined;
    directory = parent === '.' ? '' : parent;
  }
}

export function productionPackagePaths(lock: Lockfile): Set<string> {
  const packages = lock.packages ?? {};
  const reachable = new Set<string>();
  const queue = [''];
  for (let index = 0; index < queue.length; index += 1) {
    const importerPath = queue[index];
    const meta = packages[importerPath] ?? {};
    for (const name of dependencyNames(meta)) {
      const resolved = resolveDependency(packages, importerPath, name);
      if (resolved && !reachable.has(resolved)) {
        reachable.add(resolved);
        queue.push(resolved);
      }
    }
  }
  return reachable;
}

export function validateLockfile(lock: Lockfile): {
  failures: string[];
  counts: Record<string, number>;
} {
  const failures: string[] = [];
  const counts: Record<string, number> = {
    allowed: 0,
    'build-only': 0,
    'build-only-optional': 0,
    fail: 0,
  };
  const productionReachable = productionPackagePaths(lock);

  for (const [packagePath, meta] of Object.entries(lock.packages ?? {})) {
    if (!packagePath) continue;
    const name = packageName(packagePath);
    const result = classifyPackage(name, {
      ...meta,
      productionReachable: productionReachable.has(packagePath),
    });
    counts[result.status] += 1;
    if (result.status === 'fail') {
      failures.push(`${packagePath}: ${result.license}: ${result.reason}`);
    }
  }
  return { failures, counts };
}

export function validatePublishedOutput(
  files: PublishedFile[],
  forbiddenMarkers: string[] = policy.publishedOutputForbiddenMarkers,
): string[] {
  const failures: string[] = [];
  for (const file of files) {
    const normalizedPath = file.path.replaceAll('\\', '/');
    if (normalizedPath.split('/').includes('node_modules')) {
      failures.push(`${file.path}: published output contains a node_modules path`);
    }
    for (const marker of forbiddenMarkers) {
      if (file.content.includes(marker)) {
        failures.push(`${file.path}: published output contains forbidden license/package marker ${marker}`);
      }
    }
  }
  return failures;
}

function collectPublishedFiles(root: string): PublishedFile[] {
  const files: PublishedFile[] = [];
  function visit(directory: string, relativeDirectory = ''): void {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const relativePath = path.posix.join(relativeDirectory, entry.name);
      const absolutePath = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(absolutePath, relativePath);
      else if (entry.isFile()) files.push({ path: relativePath, content: readFileSync(absolutePath, 'utf8') });
    }
  }
  visit(root);
  return files;
}

function main(): void {
  const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const lock = JSON.parse(readFileSync(path.join(projectRoot, 'package-lock.json'), 'utf8')) as Lockfile;
  const packageJson = JSON.parse(readFileSync(path.join(projectRoot, 'package.json'), 'utf8')) as {
    license?: string;
  };
  const { failures, counts } = validateLockfile(lock);
  if (packageJson.license !== 'MIT') failures.unshift(`package.json: expected MIT, found ${packageJson.license}`);

  const checkPublishedOutput = process.argv.includes('--published-output');
  let publishedFileCount = 0;
  if (checkPublishedOutput) {
    const outputRoot = path.join(projectRoot, 'dist');
    if (!existsSync(outputRoot)) {
      failures.push('dist: published-output license check requires a build');
    } else {
      const files = collectPublishedFiles(outputRoot);
      publishedFileCount = files.length;
      failures.push(...validatePublishedOutput(files));
    }
  }

  console.log(`License classifications: ${JSON.stringify(counts)}`);
  if (failures.length > 0) {
    console.error(failures.join('\n'));
    process.exitCode = 1;
    return;
  }
  console.log(`Approved ${counts.allowed} permissive packages, ${counts['build-only']} reviewed build-only packages, and ${counts['build-only-optional']} optional build-only packages`);
  if (checkPublishedOutput) {
    console.log(`Published-output license marker scan passed for ${publishedFileCount} files`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
