import type { TemplateTree } from "./tree-schema";

// Test fixture shared by the tree schema and draft tests.

export const text = (en: string) => ({ en, mm: `${en} (mm)` });

/** A tiny master in revision 1's shape: a single-upload Documents task and a task with a sub-step. */
export function sampleTree(): TemplateTree {
  return {
    revision: 1,
    tasks: [
      {
        key: "passport-copy",
        stage: "documents",
        sortOrder: 1,
        actor: "student",
        completion: "children",
        required: true,
        content: { title: text("Passport copy"), guidance: [text("PV or PE")] },
        config: {},
        prerequisites: [],
        steps: [
          {
            key: "passport-copy:upload",
            parentKey: null,
            kind: "upload",
            sortOrder: 1,
            actor: "student",
            completion: "review",
            required: true,
            content: {
              title: text("Passport copy"),
              guidance: [text("PV or PE")],
            },
            config: { formats: ["image", "pdf"], reviewer: "meetta" },
            prerequisites: [],
            applicability: [],
            papers: [
              {
                code: "passport",
                requirement: "required",
                config: {
                  title: text("Passport"),
                  order: 1,
                  minimumFiles: 1,
                  slots: ["front", "back"],
                },
                applicability: [],
              },
            ],
          },
        ],
      },
      {
        key: "university-application",
        stage: "application",
        sortOrder: 1,
        actor: "student",
        completion: "children",
        required: true,
        content: { title: text("University application") },
        config: {},
        prerequisites: [
          { key: "passport-copy", state: "completed", outcome: "accepted" },
        ],
        steps: [
          {
            key: "application-submit",
            parentKey: null,
            kind: "confirmation",
            sortOrder: 2,
            actor: "student",
            completion: "children",
            required: true,
            content: {
              title: text("Submit"),
              description: text("Send it"),
            },
            config: { portalUrl: "https://www.visa.go.kr/" },
            prerequisites: [],
            applicability: [{ routeId: "care" }],
            papers: [],
          },
          {
            key: "school-interview",
            parentKey: "application-submit",
            kind: "appointment",
            sortOrder: 1,
            actor: "university",
            completion: "manual",
            required: true,
            content: { title: text("Interview") },
            config: { modes: ["online"] },
            prerequisites: [{ key: "application-submit", state: "completed" }],
            applicability: [],
            papers: [],
          },
        ],
      },
    ],
  };
}
