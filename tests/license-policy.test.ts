import { describe, expect, it } from 'vitest';
import {
  classifyPackage,
  packageName,
  productionPackagePaths,
  validateLockfile,
  validatePublishedOutput,
} from '../scripts/validate-licenses';

describe('dependency license policy', () => {
  it('allows explicitly permissive licenses', () => {
    expect(classifyPackage('example', { license: 'MIT' }).status).toBe('allowed');
    expect(classifyPackage('example', { license: 'Apache-2.0' }).status).toBe('allowed');
  });

  it('fails closed for missing and unreviewed licenses', () => {
    expect(classifyPackage('example', {}).status).toBe('fail');
    expect(classifyPackage('example', { license: 'GPL-3.0-only' }).status).toBe('fail');
  });

  it('limits MPL exceptions to reviewed build tools and graph positions', () => {
    expect(classifyPackage('axe-core', { license: 'MPL-2.0', dev: true }).status).toBe('build-only');
    expect(classifyPackage('axe-core', { license: 'MPL-2.0' }).status).toBe('fail');
    expect(classifyPackage('axe-core', {
      license: 'MPL-2.0',
      dev: true,
      productionReachable: true,
    }).status).toBe('fail');
    expect(classifyPackage('lightningcss-linux-x64-gnu', {
      license: 'MPL-2.0',
      optional: true,
      productionReachable: true,
    }).status).toBe('build-only');
    expect(classifyPackage('lightningcss', { license: 'MPL-2.0' }).status).toBe('fail');
    expect(classifyPackage('unrelated-package', { license: 'MPL-2.0' }).status).toBe('fail');
  });

  it('requires optional status for native LGPL build exceptions', () => {
    expect(classifyPackage('@img/sharp-libvips-linux-x64', {
      license: 'LGPL-3.0-or-later',
      optional: true,
    }).status).toBe('build-only-optional');
    expect(classifyPackage('@img/sharp-libvips-linux-x64', {
      license: 'LGPL-3.0-or-later',
    }).status).toBe('fail');
  });

  it('extracts package names from nested lockfile paths', () => {
    expect(packageName('node_modules/miniflare/node_modules/@img/sharp-wasm32')).toBe('@img/sharp-wasm32');
  });

  it('reports every unapproved lockfile entry', () => {
    const result = validateLockfile({
      packages: {
        'node_modules/good': { license: 'MIT' },
        'node_modules/missing': {},
        'node_modules/unknown': { license: 'GPL-3.0-only' },
      },
    });
    expect(result.counts.allowed).toBe(1);
    expect(result.counts.fail).toBe(2);
    expect(result.failures).toHaveLength(2);
  });

  it('computes production reachability separately from development dependencies', () => {
    const lock = {
      packages: {
        '': {
          dependencies: { astro: '1' },
          devDependencies: { 'axe-core': '1' },
        },
        'node_modules/astro': {
          license: 'MIT',
          dependencies: { lightningcss: '1' },
        },
        'node_modules/lightningcss': { license: 'MPL-2.0' },
        'node_modules/axe-core': { license: 'MPL-2.0', dev: true },
      },
    };
    const reachable = productionPackagePaths(lock);
    expect(reachable.has('node_modules/lightningcss')).toBe(true);
    expect(reachable.has('node_modules/axe-core')).toBe(false);
    expect(validateLockfile(lock).failures).toEqual([]);
  });

  it('rejects covered package and license markers in published output', () => {
    const failures = validatePublishedOutput([
      { path: 'index.html', content: '<html>MIT licensed site</html>' },
      { path: '_astro/site.js', content: '/* axe-core MPL-2.0 */' },
      { path: 'node_modules/lightningcss/index.js', content: '' },
    ]);
    expect(failures).toHaveLength(3);
    expect(validatePublishedOutput([{ path: 'index.html', content: '<html>Safe</html>' }])).toEqual([]);
  });
});
