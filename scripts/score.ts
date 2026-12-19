import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { applyCriticality } from '../src/lib/criticality';
import { breachEventSchema } from '../src/lib/schema';

const directory = path.resolve('data/breaches');
const files = (await readdir(directory)).filter((file) => file.endsWith('.json')).sort();
let changed = 0;

for (const file of files) {
  const filePath = path.join(directory, file);
  const current = breachEventSchema.parse(JSON.parse(await readFile(filePath, 'utf8')));
  const scored = applyCriticality(current, new Date(current.last_updated));
  if (JSON.stringify(current) !== JSON.stringify(scored)) {
    await writeFile(filePath, `${JSON.stringify(scored, null, 2)}\n`);
    changed += 1;
    console.log(`Updated ${current.slug}`);
  }
}

console.log(`Scoring complete: ${changed} file(s) changed`);
