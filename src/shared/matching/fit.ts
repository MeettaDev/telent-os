import { highSchoolGradeCodes, universityGradeCodes } from './answer-codes';
import type { CatalogRoute, MatchAnswers } from './matching';
import type { RouteFit } from './types';

// Why a matched route fits (the app's Why this route, the website's 10b).
// Byte-identical in meetta-v3/shared/matching, telent-os/src/shared/matching and meetta-landing/src/shared/matching.

export type FitLevel = 'strong' | 'good' | 'possible';

export function explainMatch(
  route: Pick<CatalogRoute, 'minGradeHs' | 'minGradeUni' | 'minTopik' | 'boostGoals' | 'boostFields'>,
  answers: MatchAnswers,
): RouteFit {
  const gradeBands: [readonly string[], string | null][] = [
    [highSchoolGradeCodes, route.minGradeHs],
    [universityGradeCodes, route.minGradeUni],
  ];
  // Matching has already applied the minimum. Only report it as checked if
  // both values were known and comparable.
  const gradeMinimumChecked =
    answers.grade !== 'unk' &&
    gradeBands.some(
      ([bands, minimum]) =>
        minimum !== null &&
        minimum !== 'unk' &&
        bands.includes(minimum) &&
        bands.includes(answers.grade),
    );
  const { boostGoals, boostFields, minTopik } = route;
  return {
    goalMatch: boostGoals?.length ? boostGoals.includes(answers.goal) : null,
    fieldMatch:
      boostFields?.length && !answers.field.includes('any')
        ? answers.field.some((field) => boostFields.includes(field))
        : null,
    gradeMinimumChecked,
    minTopik: minTopik && minTopik > 0 ? minTopik : null,
  };
}

// Both preferences match: strong; one: good; none: possible; a route with no preferences: null.
export function fitLevel(
  fit: Pick<RouteFit, 'goalMatch' | 'fieldMatch'> | undefined,
): FitLevel | null {
  const preferences = [fit?.goalMatch, fit?.fieldMatch].filter(
    (match) => typeof match === 'boolean',
  );
  if (preferences.length === 0) return null;
  const matched = preferences.filter(Boolean).length;
  return matched === 2 ? 'strong' : matched === 1 ? 'good' : 'possible';
}
