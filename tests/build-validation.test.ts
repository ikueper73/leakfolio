import { describe, expect, it } from 'vitest';
import { htmlValidationErrors, resolveScriptAsset, scriptSources } from '../scripts/html-validation';
import { contentSecurityPolicy } from '../src/lib/security';

function htmlDocument(body: string, closing = '</html>'): string {
  return `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy}"></head><body>${body}</body>${closing}`;
}

describe('generated HTML validation', () => {
  it('accepts external scripts with normal attribute whitespace', () => {
    expect(htmlValidationErrors(htmlDocument('<script\nsrc = "/asset.js"></script>'))).toEqual([]);
  });

  it('accepts data-src only when a real src attribute is also present', () => {
    expect(htmlValidationErrors(htmlDocument('<script data-src="/lazy.js" src="/asset.js"></script>'))).toEqual([]);
  });

  it('extracts real script sources rather than data-src attributes', () => {
    const html = htmlDocument('<script data-src="/lazy.js" src="/asset.js"></script><script src=\'/single.js\'></script>');
    expect(scriptSources(html)).toEqual(['/asset.js', '/single.js']);
  });

  it('resolves relative script assets against the generated page', () => {
    expect(resolveScriptAsset('/dist', 'en/index.html', './rel.js')).toEqual({
      asset: '/dist/en/rel.js',
    });
  });

  it('rejects cross-origin scripts and assets outside the build directory', () => {
    expect(resolveScriptAsset('/dist', 'en/index.html', 'https://example.com/x.js')).toEqual({
      error: 'non-local script source is not allowed by CSP: https://example.com/x.js',
    });
    expect(resolveScriptAsset('/dist', 'en/index.html', '../../outside.js')).toEqual({
      error: 'local script asset escapes the build directory: ../../outside.js',
    });
  });

  it.each([
    '<script>alert(1)</script>',
    '<script data-src="/asset.js">alert(1)</script>',
    '<script src="">alert(1)</script>',
    `<script data-x=" src='/asset.js' ">alert(1)</script>`,
  ])('rejects inline script content: %s', (script) => {
    expect(htmlValidationErrors(htmlDocument(script))).toContain('inline script is not allowed');
  });

  it('rejects scripts and other content after the closing html tag', () => {
    const html = `${htmlDocument('')}<script src="/late.js"></script>`;
    expect(htmlValidationErrors(html)).toContain('content after </html> is not allowed');
  });

  it('rejects a document without a closing html tag', () => {
    expect(htmlValidationErrors(htmlDocument('', ''))).toContain('missing closing </html> tag');
  });

  it('rejects a missing content security policy', () => {
    expect(htmlValidationErrors('<!doctype html><html><body></body></html>')).toContain(
      'missing or unexpected Content Security Policy',
    );
  });
});
