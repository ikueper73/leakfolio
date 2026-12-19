import path from 'node:path';
import { parse, type DefaultTreeAdapterMap } from 'parse5';
import { contentSecurityPolicy } from '../src/lib/security';

type Node = DefaultTreeAdapterMap['node'];
type Attributes = DefaultTreeAdapterMap['element']['attrs'];

function scriptAttributes(html: string): Attributes[] {
  const scripts: Attributes[] = [];
  const visit = (node: Node): void => {
    if ('tagName' in node && node.tagName === 'script') scripts.push(node.attrs);
    if ('childNodes' in node) node.childNodes.forEach(visit);
    if ('content' in node) visit(node.content);
  };
  visit(parse(html));
  return scripts;
}

export function scriptSources(html: string): string[] {
  return scriptAttributes(html)
    .map((attributes) => attributes.find((attribute) => attribute.name === 'src')?.value)
    .filter((value): value is string => Boolean(value));
}

export function resolveScriptAsset(
  outputRoot: string,
  file: string,
  source: string,
): { asset: string } | { error: string } {
  if (/^[a-z][a-z\d+.-]*:/i.test(source) || source.startsWith('//')) {
    return { error: `non-local script source is not allowed by CSP: ${source}` };
  }
  const pathname = source.split(/[?#]/, 1)[0];
  if (!pathname) return { error: 'empty local script source' };
  const base = source.startsWith('/') ? outputRoot : path.dirname(path.join(outputRoot, file));
  const asset = path.resolve(base, source.startsWith('/') ? `.${pathname}` : pathname);
  if (!asset.startsWith(`${outputRoot}${path.sep}`)) {
    return { error: `local script asset escapes the build directory: ${source}` };
  }
  return { asset };
}

export function htmlValidationErrors(html: string): string[] {
  const errors: string[] = [];
  for (const attributes of scriptAttributes(html)) {
    const source = attributes.find((attribute) => attribute.name === 'src')?.value;
    if (!source) errors.push('inline script is not allowed');
  }
  if (/<style\b|\sstyle\s*=/i.test(html)) errors.push('inline style is not allowed');
  if (!html.includes(`content="${contentSecurityPolicy}"`)) {
    errors.push('missing or unexpected Content Security Policy');
  }

  const documentEnd = html.toLowerCase().lastIndexOf('</html>');
  if (documentEnd === -1) {
    errors.push('missing closing </html> tag');
  } else if (html.slice(documentEnd + '</html>'.length).trim()) {
    errors.push('content after </html> is not allowed');
  }
  return errors;
}
