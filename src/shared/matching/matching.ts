import { highSchoolGradeCodes, universityGradeCodes } from './answer-codes';
import type {
  RecommendationPill,
  RecommendedRoute,
  RecommendedUniversity,
} from './types';

// Route matching, in the order of meetta-v3 docs/features/14-recommendations.md (Rules):
// eligible routes -> universities with a matching program -> hide routes whose programs all miss
// -> sort -> pills. No cap, and a route with no programs yet returns with no universities (admin 17.2).
// Byte-identical in meetta-v3/shared/matching, telent-os/src/shared/matching and meetta-landing/src/shared/matching.

export type MatchAnswers = {
  edu: string;
  goal: string;
  field: readonly string[];
  grade: string;
  topik: string;
};

export type CatalogRoute = {
  id: string;
  labelKey: string;
  active: boolean;
  educationLevels: string[] | null;
  minGradeHs: string | null;
  minGradeUni: string | null;
  minTopik: number | null;
  boostGoals: string[] | null;
  boostFields: string[] | null;
  sortOrder: number | null;
  bankProofRegionalKrw: number | null;
  tags: {
    labelEn: string;
    labelMm: string;
    tone: 'green' | 'grey' | 'amber';
    position: number;
  }[];
};

export type Catalog = {
  routes: CatalogRoute[];
  offerings: {
    routeId: string;
    universityId: string;
    fields: string[];
    departments: string[];
  }[];
  universities: Omit<RecommendedUniversity, 'majors'>[];
  mmkPerKrw: number | null;
};

// hs_final is no longer offered but stays readable as "high school or below" (decision 17).
const education = (edu: string) => (edu === 'hs_final' ? 'hs_lower' : edu);

// Bands are listed best first, so a larger index is a lower grade. Anything else ("Not sure", legacy) passes.
function passesGrade(grade: string, route: CatalogRoute) {
  for (const [bands, min] of [
    [highSchoolGradeCodes, route.minGradeHs],
    [universityGradeCodes, route.minGradeUni],
  ] as const) {
    const scale: readonly string[] = bands.filter((band) => band !== 'unk');
    if (min && scale.includes(grade) && scale.includes(min))
      return scale.indexOf(grade) <= scale.indexOf(min);
  }
  return true;
}

// Department names often list several majors ("Medicine · Nursing") or a length ("· 2-year");
// each major becomes its own item and lengths are dropped.
const splitMajors = (department: string) =>
  department
    .split('·')
    .map((part) => part.trim())
    .filter((part) => part && !/^\d+-year$/i.test(part));

// EPS-TOPIK is a different test, so it counts as no TOPIK level.
const topikLevel = (topik: string) => Number(topik) || 0;

function pills(
  route: CatalogRoute,
  answers: MatchAnswers,
  mmkPerKrw: number | null,
) {
  const result: RecommendationPill[] = [...route.tags]
    .sort((a, b) => a.position - b.position)
    .map((tag) => ({
      type: 'tag',
      tone: tag.tone,
      label: { en: tag.labelEn, mm: tag.labelMm },
    }));
  const amount = route.bankProofRegionalKrw;
  if (amount === 0) result.push({ type: 'noBankProof', tone: 'green' });
  else if (amount === null || !mmkPerKrw)
    result.push({ type: 'askCounselor', tone: 'grey' });
  else
    result.push({
      type: 'bankProof',
      tone: 'grey',
      mmkMillions: Math.max(1, Math.round((amount * mmkPerKrw) / 1e6)),
    });
  if (!route.minTopik) result.push({ type: 'noTopik', tone: 'green' });
  else if (topikLevel(answers.topik) < route.minTopik)
    result.push({ type: 'topikNeeded', tone: 'amber', level: route.minTopik });
  return result;
}

export function matchRoutes(
  answers: MatchAnswers,
  catalog: Catalog,
): RecommendedRoute[] {
  const edu = education(answers.edu);
  const anyField = answers.field.includes('any');
  const universityById = new Map(catalog.universities.map((u) => [u.id, u]));

  const matched = catalog.routes
    .filter(
      (route) =>
        route.active &&
        (route.educationLevels ?? []).includes(edu) &&
        passesGrade(answers.grade, route),
    )
    .map((route) => {
      const majors = new Map<string, Map<string, string>>();
      for (const offering of catalog.offerings) {
        if (offering.routeId !== route.id) continue;
        const fits =
          anyField ||
          offering.fields.length === 0 ||
          offering.fields.some((field) => answers.field.includes(field));
        if (!fits || !universityById.has(offering.universityId)) continue;
        const names = majors.get(offering.universityId) ?? new Map();
        for (const major of offering.departments.flatMap(splitMajors))
          if (!names.has(major.toLowerCase()))
            names.set(major.toLowerCase(), major);
        majors.set(offering.universityId, names);
      }
      const universities = [...majors]
        .flatMap(([id, names]) => {
          const university = universityById.get(id);
          return university
            ? [{ ...university, majors: [...names.values()] }]
            : [];
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      return { route, universities };
    })
    // A route with programs that all miss the student stays hidden; one with no programs yet (D-4) shows.
    .filter(
      ({ route, universities }) =>
        universities.length > 0 ||
        !catalog.offerings.some((offering) => offering.routeId === route.id),
    );

  const rank = (route: CatalogRoute) => [
    (route.boostGoals ?? []).includes(answers.goal) ? 0 : 1,
    (route.boostFields ?? []).some((field) => answers.field.includes(field))
      ? 0
      : 1,
    route.sortOrder ?? Number.MAX_SAFE_INTEGER,
  ];
  const compare = (a: CatalogRoute, b: CatalogRoute) => {
    const [ra, rb] = [rank(a), rank(b)];
    const index = ra.findIndex((value, i) => value !== rb[i]);
    return index < 0 ? a.id.localeCompare(b.id) : ra[index] - rb[index];
  };

  return matched
    .sort((a, b) => compare(a.route, b.route))
    .map(({ route, universities }) => ({
      id: route.id,
      labelKey: route.labelKey,
      pills: pills(route, answers, catalog.mmkPerKrw),
      universities,
    }));
}
