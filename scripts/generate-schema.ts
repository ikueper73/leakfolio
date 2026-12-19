import { writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { breachEventSchema } from '../src/lib/schema';

const schema = z.toJSONSchema(breachEventSchema, { target: 'draft-07' });
await writeFile('data/schema.json', `${JSON.stringify(schema, null, 2)}\n`);
console.log('Wrote data/schema.json');
