"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import {
  createWorkspace,
  students as studentFixtures,
} from "@/features/students/mocks/students-data";
import {
  storedWorkspaceSchema,
  type DocumentId,
  type HistoryEvent,
  type MessageAction,
  type WorkspaceData,
} from "@/features/students/types/student";

type FileAction = Extract<MessageAction, { kind: "file" }>;

type State = WorkspaceData & {
  hydrated: boolean;
  /** Reopens a document's review for a new file request (the Inbox card for it comes in 13.3). */
  requestFile: (id: string, group: DocumentId, detail: string) => void;
};

export function openFileRequest(
  state: Pick<WorkspaceData, "messages" | "documents" | "reviews">,
  id: string,
  file: Pick<FileAction, "document" | "fileName">,
) {
  const key = id + ":" + file.document;
  if (state.documents[key] === "approved") return;
  return state.messages[id]?.findLast(
    ({ action }) =>
      action?.kind === "file" &&
      action.document === file.document &&
      action.fileName?.toLowerCase() === file.fileName?.toLowerCase(),
  );
}

function event(kind: HistoryEvent["kind"], detail = ""): HistoryEvent {
  return { id: crypto.randomUUID(), at: new Date().toISOString(), kind, detail };
}

export const useStudentsStore = create<State>()(
  persist(
    (set) => ({
      ...createWorkspace(),
      hydrated: false,
      requestFile(id, group, detail) {
        const key = id + ":" + group;
        const entry = event("fileRequested", detail);
        set((state) => ({
          documents: { ...state.documents, [key]: "toSend" },
          reviews: {
            ...state.reviews,
            [key]: (state.reviews[key] ?? []).map((paper) => ({ ...paper, status: "checking" })),
          },
          students: state.students.map((student) =>
            student.id === id && student.now === "documentsApproved"
              ? { ...student, now: "fixRequested", turn: "student" }
              : student,
          ),
          history: { ...state.history, [id]: [entry, ...(state.history[id] ?? [])] },
        }));
      },
    }),
    {
      name: "meetta-student-workspace-v1",
      version: 1,
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
      partialize: ({
        students,
        reviews,
        documents,
        history,
      }) => ({ students, reviews, documents, history }),
      merge: (saved, current) => {
        const parsed = storedWorkspaceSchema.safeParse(saved);
        if (!parsed.success) return current;
        const data = parsed.data;
        const savedIds = new Set(data.students.map((student) => student.id));
        const demoStudent = studentFixtures.find(
          ({ id }) => id === "MM-2026-0150",
        );
        return {
          ...current,
          ...data,
          students: [
            ...data.students.map((student) =>
              student.id === demoStudent?.id &&
              student.phone === "+95 9 ••• 123 456"
                ? { ...student, phone: demoStudent.phone }
                : student,
            ),
            ...current.students.filter((student) => !savedIds.has(student.id)),
          ],
          reviews: { ...current.reviews, ...data.reviews },
          documents: { ...current.documents, ...data.documents },
        };
      },
      onRehydrateStorage: () => () =>
        useStudentsStore.setState({ hydrated: true }),
    },
  ),
);
