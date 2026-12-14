import {
  ROUTE_CODE_PATTERN,
  ROUTE_NAME_FORBIDDEN,
  degreeCodes,
  routeDraftSchema,
  routeProgramTypes,
  type RouteSettings,
  type RouteTagInput,
} from "../catalog-schemas";

export const MAX_TAGS = 10;
export const MAX_NAME = 120;

export type TagRow = RouteTagInput & { key: number };

/** The 17.2 settings fields, as typed (numbers are text until validated). */
export type SettingsDraft = {
  active: boolean;
  educationLevels: string[];
  minTopik: string;
  boostGoals: string[];
  boostFields: string[];
  minGradeHs: string;
  minGradeUni: string;
  sortOrder: string;
  tags: TagRow[];
};

export type SettingsErrors = {
  minTopik?: "topik";
  sortOrder?: "sortOrder";
  tags: { en?: boolean; mm?: boolean }[];
};

/** Who the route is: names, program type and degrees (25.1). */
export type IdentityDraft = {
  nameEn: string;
  nameMm: string;
  programType: string;
  degrees: string[];
};

export type IdentityErrors = {
  code?: "codeRequired" | "codeFormat";
  nameEn?: "nameRequired" | "nameTooLong" | "nameLineBreak" | "nameCharacters";
  nameMm?: "nameTooLong" | "nameLineBreak" | "nameCharacters";
  programType?: "programType";
  degrees?: "degrees";
};

export const emptySettings: SettingsDraft = {
  active: false,
  educationLevels: [],
  minTopik: "",
  boostGoals: [],
  boostFields: [],
  minGradeHs: "",
  minGradeUni: "",
  sortOrder: "",
  tags: [],
};

export function settingsDraftOf(route: RouteSettings): SettingsDraft {
  return {
    active: route.active,
    educationLevels: route.educationLevels,
    minTopik: route.minTopik === null ? "" : String(route.minTopik),
    boostGoals: route.boostGoals,
    boostFields: route.boostFields,
    minGradeHs: route.minGradeHs ?? "",
    minGradeUni: route.minGradeUni ?? "",
    sortOrder: route.sortOrder === null ? "" : String(route.sortOrder),
    tags: route.tags.map((tag, key) => ({
      key,
      labelEn: tag.labelEn,
      labelMm: tag.labelMm,
      tone: tag.tone,
    })),
  };
}

export function identityDraftOf(route: RouteSettings): IdentityDraft {
  return {
    nameEn: route.nameEn ?? "",
    nameMm: route.nameMm ?? "",
    programType: route.programType,
    degrees: route.degrees,
  };
}

// Turn the settings form into the action input; value is null (with errors) while a value is invalid.
export function toDraft(routeId: string, draft: SettingsDraft) {
  const errors: SettingsErrors = { tags: draft.tags.map(() => ({})) };
  const topik = draft.minTopik.trim();
  const minTopik = topik === "" ? null : Number(topik);
  if (
    minTopik !== null &&
    !(minTopik >= 0 && minTopik <= 6 && Number.isInteger(minTopik * 2))
  )
    errors.minTopik = "topik";
  const order = draft.sortOrder.trim();
  const sortOrder = order === "" ? null : Number(order);
  if (
    sortOrder !== null &&
    (!Number.isInteger(sortOrder) ||
      sortOrder < -2147483648 ||
      sortOrder > 2147483647)
  )
    errors.sortOrder = "sortOrder";
  draft.tags.forEach((tag, index) => {
    errors.tags[index] = {
      en: !tag.labelEn.trim() || undefined,
      mm: !tag.labelMm.trim() || undefined,
    };
  });
  const bad =
    errors.minTopik ||
    errors.sortOrder ||
    errors.tags.some((tag) => tag.en || tag.mm);
  const parsed = routeDraftSchema.safeParse({
    routeId,
    settings: {
      active: draft.active,
      educationLevels: draft.educationLevels,
      minTopik,
      boostGoals: draft.boostGoals,
      boostFields: draft.boostFields,
      minGradeHs: draft.minGradeHs || null,
      minGradeUni: draft.minGradeUni || null,
      sortOrder,
    },
    tags: draft.tags.map(({ labelEn, labelMm, tone }) => ({
      labelEn,
      labelMm,
      tone,
    })),
  });
  const value = bad || !parsed.success ? null : parsed.data;
  return { value, errors };
}

const nameError = (text: string) =>
  /[\r\n]/.test(text)
    ? "nameLineBreak"
    : ROUTE_NAME_FORBIDDEN.test(text)
      ? "nameCharacters"
      : text.trim().length > MAX_NAME
        ? "nameTooLong"
        : undefined;

/** Client checks that mirror the server's; the server stays the authority. */
export function checkIdentity(identity: IdentityDraft, code?: string) {
  const errors: IdentityErrors = {};
  if (code !== undefined) {
    if (!code) errors.code = "codeRequired";
    else if (!ROUTE_CODE_PATTERN.test(code)) errors.code = "codeFormat";
  }
  errors.nameEn = identity.nameEn.trim()
    ? nameError(identity.nameEn)
    : "nameRequired";
  errors.nameMm = nameError(identity.nameMm);
  if (!(routeProgramTypes as readonly string[]).includes(identity.programType))
    errors.programType = "programType";
  const known = identity.degrees.filter((d) =>
    (degreeCodes as readonly string[]).includes(d),
  );
  if (known.length === 0) errors.degrees = "degrees";
  const ok = !Object.values(errors).some(Boolean);
  return { ok, errors };
}

/** After a refused submit: errors render next frame, then the first one gets focus (and scrolls into view). */
export function focusFirstError(root: HTMLElement | null) {
  requestAnimationFrame(() =>
    root
      ?.querySelector<HTMLElement>('[aria-invalid="true"], [role="alert"]')
      ?.focus(),
  );
}
