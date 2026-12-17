// Onboarding answer codes used by matching and by the admin route settings form.
// Byte-identical in meetta-v3/shared/matching, telent-os/src/shared/matching and meetta-landing/src/shared/matching.

// hs_final is no longer offered but stays readable (matched as hs_lower).
export const educationCodes = [
  'hs_lower',
  'hs_final',
  'hs_grad',
  'diploma',
  'bachelor',
  'master',
] as const;
// The education answers the app offers today.
export const educationOptions = [
  'hs_lower',
  'hs_grad',
  'diploma',
  'bachelor',
  'master',
] as const;
export const goalCodes = [
  'degree',
  'job',
  'scholar',
  'fast',
  'family',
] as const;
export const fieldCodes = [
  'auto',
  'elec',
  'ship',
  'it',
  'care',
  'nurse',
  'bio',
  'agri',
  'biz',
  'tour',
  'fashion',
  'kor',
  'any',
] as const;
// Korean level answers; eps is EPS-TOPIK and counts as no TOPIK level.
export const topikCodes = ['0', '0.5', 'eps', '2', '3', '4', '5', '6'] as const;

// Grade bands, best first; 'unk' is "Not sure".
export const highSchoolGradeCodes = [
  'hs_550_600',
  'hs_500_549',
  'hs_450_499',
  'hs_400_449',
  'hs_350_399',
  'hs_300_349',
  'hs_under_300',
  'unk',
] as const;
export const universityGradeCodes = [
  'uni_4_5_5_0',
  'uni_4_0_4_4',
  'uni_3_5_3_9',
  'uni_3_0_3_4',
  'uni_2_5_2_9',
  'uni_under_2_5',
  'unk',
] as const;
