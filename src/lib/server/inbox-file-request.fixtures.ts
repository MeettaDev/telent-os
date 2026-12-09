import type { FileRows } from "./inbox-file-request-rules";

// The ask-for-a-file test checklist (13.4): one student's active checklist in every rule state.

export const SECRET = "test-secret";
export const NOW = Date.parse("2026-12-07T05:00:00.000Z"); // 11:30 Yangon, 2026-12-07
export const t = (en: string) => ({ en, mm: `${en} mm` });
export const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const requestId = "0b7c2f2e-8d1a-4c3e-9f00-1234567890ab";

export const T_PASS = id(1), T_LEG = id(2), T_PHOTO = id(3), T_VISA = id(4), T_FORM = id(5), T_TOPIK = id(6);
export const S_PASS = id(11), S_ORIG = id(12), S_NOTARY = id(13), S_PHOTO = id(14), S_TB = id(15), S_VISA = id(16);
export const S_FORM = id(17), S_TOPIK = id(18);
export const P_YOUR = id(22), P_FATHER = id(23), P_HOUSE = id(24), P_NOTARY = id(25);
export const P_TB = id(27), P_FORM = id(28), P_TOPIK = id(29);

export const paper = (pid: string, stepId: string, taskId: string, code: string, requirement = "required") => ({
  id: pid,
  stepId,
  taskId,
  code,
  requirement,
  config: { title: t(code) },
});
export const step = (sid: string, taskId: string, stepKey: string, status: string, extra: Partial<NonNullable<FileRows["checklist"]>["steps"][number]> = {}) => ({
  id: sid,
  taskId,
  stepKey,
  kind: "upload",
  status,
  dueAt: null,
  title: t(`step ${stepKey}`),
  opensAt: null,
  prerequisites: [],
  ...extra,
});

export function fixture(): FileRows {
  return {
    today: "2026-12-07",
    studentActive: true,
    currentStage: "documents",
    plan: { school: null, course: null, level: null },
    checklist: {
      tasks: [
        { id: T_PASS, taskKey: "passport-copy", stage: "documents", status: "completed", title: t("Passport copy"), prerequisites: [] },
        { id: T_LEG, taskKey: "legalized-papers", stage: "documents", status: "current", title: t("Legalized papers"), prerequisites: [] },
        { id: T_PHOTO, taskKey: "photo-x2", stage: "documents", status: "current", title: t("Photos"), prerequisites: [] },
        { id: T_TOPIK, taskKey: "topik", stage: "documents", status: "current", title: t("TOPIK"), prerequisites: [] },
        { id: T_FORM, taskKey: "application-form", stage: "application", status: "current", title: t("Application form"), prerequisites: [] },
        { id: T_VISA, taskKey: "visa-application", stage: "visa", status: "locked", title: t("Visa"), prerequisites: [{ key: "acceptance-tuition", state: "completed" }] },
      ],
      steps: [
        step(S_PASS, T_PASS, "passport-copy:upload", "completed"),
        step(S_ORIG, T_LEG, "legalized-papers:stage-originals", "changes_requested", { dueAt: "2026-12-09T17:29:59.000Z" }),
        step(S_NOTARY, T_LEG, "legalized-papers:stage-notary", "locked", {
          prerequisites: [{ key: "legalized-papers:stage-originals", state: "completed" }],
        }),
        step(S_PHOTO, T_PHOTO, "photo-x2:upload", "current"),
        step(S_TOPIK, T_TOPIK, "topik:upload", "current", { opensAt: "scoreReleaseAt" }),
        step(S_FORM, T_FORM, "application-form:upload", "current"),
        step(S_TB, T_VISA, "tb-test", "locked", { kind: "task" }),
        step(S_VISA, T_VISA, "visa-papers", "locked", { prerequisites: [{ key: "tb-test", state: "completed" }] }),
      ],
      papers: [
        paper(P_YOUR, S_ORIG, T_LEG, "your-nrc"),
        paper(P_FATHER, S_ORIG, T_LEG, "fathers-nrc"),
        paper(P_HOUSE, S_ORIG, T_LEG, "household-list", "not_required"),
        paper(P_NOTARY, S_NOTARY, T_LEG, "your-nrc"),
        paper(P_TOPIK, S_TOPIK, T_TOPIK, "topik"),
        paper(P_FORM, S_FORM, T_FORM, "form"),
        paper(P_TB, S_VISA, T_VISA, "tb"),
      ],
      session: { testDate: "2026-11-15", scoreReleaseOn: "2026-12-20" },
      attempts: {
        // Attempt scope: the review carries no paper code.
        [S_PASS]: [{ attempt: 1, status: "approved", submittedAt: "2026-11-01T00:00:00.000Z", papers: [], reviews: [{ paperCode: null, status: "approved" }] }],
        [S_ORIG]: [
          {
            attempt: 1,
            status: "changes_requested",
            submittedAt: "2026-12-01T04:10:00.000Z",
            papers: ["your-nrc", "fathers-nrc"],
            reviews: [
              { paperCode: "your-nrc", status: "approved" },
              { paperCode: "fathers-nrc", status: "changes_requested" },
            ],
          },
        ],
        [S_FORM]: [{ attempt: 1, status: "submitted", submittedAt: "2026-12-06T00:00:00.000Z", papers: ["form"], reviews: [] }],
      },
      derived: {},
    },
  };
}

export const byCode = <F extends { paperCode: string; taskStepId: string }>(files: F[], stepId: string, code: string) =>
  files.find((f) => f.taskStepId === stepId && f.paperCode === code);
