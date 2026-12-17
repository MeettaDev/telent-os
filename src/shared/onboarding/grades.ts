// 36.6: meetta-v3 src/features/onboarding/types/grades.ts with this repo's import path (sync.test.ts).
import {
  highSchoolGradeCodes,
  universityGradeCodes,
} from '../matching/answer-codes';

export { highSchoolGradeCodes, universityGradeCodes };
export const gradeCodes = [
  ...highSchoolGradeCodes,
  ...universityGradeCodes,
  'top',
  'mid',
  '',
] as const;
export type Grade = Exclude<(typeof gradeCodes)[number], ''>;
