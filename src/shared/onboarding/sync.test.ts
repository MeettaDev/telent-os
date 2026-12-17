import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import * as grades from './grades';
import * as codes from './index';

// 36.6: the staff onboarding action validates with the student's own schema. submission.ts is a byte copy;
// grades.ts and index.ts carry the same code lists (index.ts only the lists submission.ts imports).
// shortcut: only enforced in this workspace, move to a shared package if the repos split
const mobile = resolve(import.meta.dirname, '../../../../meetta-v3/src/features/onboarding/types');
const skip = existsSync(mobile) ? false : `meetta-v3 copy not found at ${mobile}; checked only when both repos sit side by side`;

const load = async (file: string): Promise<unknown> => import(pathToFileURL(resolve(mobile, file)).href);
const pick = (mod: unknown, names: string[]) => Object.fromEntries(names.map((name) => [name, Reflect.get(Object(mod), name)]));

test('src/shared/onboarding matches meetta-v3 submission.ts, index.ts and grades.ts', { skip }, async () => {
  assert.ok(
    readFileSync(resolve(import.meta.dirname, 'submission.ts')).equals(readFileSync(resolve(mobile, 'submission.ts'))),
    'submission.ts differs from the meetta-v3 copy',
  );
  const indexNames = ['countryCodes', 'educationCodes', 'fieldCodes', 'topikCodes'];
  assert.deepEqual(pick(codes, indexNames), pick(await load('index.ts'), indexNames), 'index.ts code lists');
  const gradeNames = ['gradeCodes', 'highSchoolGradeCodes', 'universityGradeCodes'];
  assert.deepEqual(pick(grades, gradeNames), pick(await load('grades.ts'), gradeNames), 'grades.ts code lists');
  // Every name submission.ts imports from ./index and ./grades exists here.
  const source = readFileSync(resolve(import.meta.dirname, 'submission.ts'), 'utf8');
  for (const [, names, from] of source.matchAll(/import \{([^}]+)\} from '\.\/(index|grades)'/g)) {
    const here = from === 'index' ? codes : grades;
    for (const name of names.split(',').map((n) => n.trim()).filter(Boolean)) assert.ok(name in here, `${from}.ts exports ${name}`);
  }
});
