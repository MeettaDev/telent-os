// Result of route matching (the POST /api/recommendations response items).
// Byte-identical in meetta-v3/shared/matching, telent-os/src/shared/matching and meetta-landing/src/shared/matching.

export type PillTone = 'green' | 'grey' | 'amber';

export type RecommendationPill =
  | { type: 'tag'; tone: PillTone; label: { en: string; mm: string } }
  | { type: 'noBankProof'; tone: PillTone }
  | { type: 'bankProof'; tone: PillTone; mmkMillions: number }
  | { type: 'askCounselor'; tone: PillTone }
  | { type: 'noTopik'; tone: PillTone }
  | { type: 'topikNeeded'; tone: PillTone; level: number };

export type RecommendedUniversity = {
  id: string;
  name: string;
  nameKo: string | null;
  city: string | null;
  ownership: 'public' | 'private' | null;
  region: 'capital' | 'regional' | null;
  majors: string[];
};

// universities is empty for a route with no schools yet (D-4 today).
export type RecommendedRoute = {
  id: string;
  labelKey: string;
  pills: RecommendationPill[];
  universities: RecommendedUniversity[];
};

// Why a route fits (shared/matching/fit.ts); null when the route sets no such preference.
export type RouteFit = {
  goalMatch: boolean | null;
  fieldMatch: boolean | null;
  gradeMinimumChecked: boolean;
  minTopik: number | null;
};
