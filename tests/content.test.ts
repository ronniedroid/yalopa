import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { quizSchema } from '../src/lib/schema';

const dir = new URL('../src/content/quizzes/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.json'));

describe('quiz files', () => {
  it('exist', () => {
    expect(files.length).toBeGreaterThan(0);
  });
  it.each(files)('%s is valid', (file) => {
    expect(file).toMatch(/^[a-z0-9-]+\.json$/);
    const r = quizSchema.safeParse(JSON.parse(readFileSync(new URL(file, dir), 'utf8')));
    expect(r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`)).toEqual([]);
  });
});
