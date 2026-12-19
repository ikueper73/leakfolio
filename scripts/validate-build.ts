import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { SyntaxValidator } from 'fast-xml-validator';
import { htmlValidationErrors, resolveScriptAsset, scriptSources } from './html-validation';

const outputRoot = path.resolve('dist');
const htmlFiles = readdirSync(outputRoot, { recursive: true })
  .filter((file): file is string => typeof file === 'string' && file.endsWith('.html'))
  .sort();
const errors: string[] = [];

for (const file of htmlFiles) {
  const html = readFileSync(path.join(outputRoot, file), 'utf8');
  for (const error of htmlValidationErrors(html)) errors.push(`${file}: ${error}`);
  for (const source of scriptSources(html)) {
    const resolution = resolveScriptAsset(outputRoot, file, source);
    if ('error' in resolution) {
      errors.push(`${file}: ${resolution.error}`);
    } else if (!existsSync(resolution.asset)) {
      errors.push(`${file}: missing local script asset ${source}`);
    }
  }
}

const feedFiles = readdirSync(outputRoot, { recursive: true })
  .filter((file): file is string => typeof file === 'string' && file.endsWith('.xml'))
  .sort();
for (const file of feedFiles) {
  try {
    SyntaxValidator.validate(readFileSync(path.join(outputRoot, file), 'utf8'));
  } catch (error) {
    errors.push(`${file}: invalid XML: ${error instanceof Error ? error.message : String(error)}`);
  }
}

if (errors.length > 0) {
  console.error(errors.join('\n'));
  process.exit(1);
}

console.log(`Validated ${htmlFiles.length} HTML files and ${feedFiles.length} feeds: document structure, external assets, CSP, and well-formed XML`);
