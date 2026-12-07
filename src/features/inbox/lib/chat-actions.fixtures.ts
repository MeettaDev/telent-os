// Mirrored in meetta-v3 src/features/chat/ and telent-os src/features/inbox/lib/: keep both copies identical.
// File-request messages in the shape every Stream SDK returns (custom fields under `custom`,
// `user.role` on the author), modelled on the real captures in chat-events.fixtures.ts
// (stream-chat v10 getMessage, channel.query and live events all carry `user.role`).

export const fileRequestAction = {
  kind: "file_request",
  requestId: "0b7c2f2e-8d1a-4c3e-9f00-1234567890ab",
  taskId: "5a1d0c3e-2b4f-4e6a-8c90-abcdefabcdef",
  taskStepId: "9e8d7c6b-5a49-4382-9170-fedcbafedcba",
  paperId: "3c2b1a09-8f7e-4d6c-9b5a-0123456789ab",
  paperCode: "fathers-nrc",
  title: { en: "Father's NRC", mm: "" },
  dueAt: "2026-12-10T17:29:59.000Z",
  previousDueAt: null
};

/** Posted by the admin server as the staff member's own Stream user. */
export const staffFileRequestMessage = {
  id: "action-0b7c2f2e-8d1a-4c3e-9f00-1234567890ab",
  type: "regular",
  text: "Please add the back side too",
  user: {
    id: "12",
    role: "staff"
  },
  custom: {
    meetta_action: fileRequestAction
  }
};

/** The same payload from a student: renders as plain text. */
export const studentFileRequestMessage = {
  ...staffFileRequestMessage,
  id: "student-forged-action",
  user: {
    id: "7",
    role: "user"
  }
};

/** The same payload from the system user: renders as plain text. */
export const systemFileRequestMessage = {
  ...staffFileRequestMessage,
  id: "system-action",
  user: {
    id: "meetta",
    role: "user"
  }
};

/** An upload step with no task_papers rows (passport copy): one file, paperCode = step_key, paperId null. */
export const paperlessFileRequestAction = {
  ...fileRequestAction,
  requestId: "1d2e3f40-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
  taskStepId: "7f6e5d4c-3b2a-4190-8877-665544332211",
  paperId: null,
  paperCode: "passport-copy:upload",
  title: { en: "Passport copy", mm: "" }
};

export const staffPaperlessFileRequestMessage = {
  ...staffFileRequestMessage,
  id: "action-1d2e3f40-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
  text: "Please upload your passport copy",
  custom: {
    meetta_action: paperlessFileRequestAction
  }
};

// Guide cards (13.5): a shared guide's id, title and summary as they were when it was shared;
// Read › opens the live guide (GET /api/guides/:id).
export const guideAction = {
  kind: "guide",
  requestId: "4f3e2d1c-0b9a-4876-9543-210fedcba987",
  guideId: "8a7b6c5d-4e3f-4a1b-9c8d-7e6f5a4b3c2d",
  title: { en: "How to legalize your papers", mm: "" },
  summary: { en: "Where to go, what to bring and how long it takes." }
};

export const staffGuideMessage = {
  ...staffFileRequestMessage,
  id: "action-guide-4f3e2d1c-0b9a-4876-9543-210fedcba987",
  text: "Have a look before Friday",
  custom: {
    meetta_action: guideAction
  }
};

/** The same guide payload from a student: renders as plain text. */
export const studentGuideMessage = {
  ...staffGuideMessage,
  id: "student-forged-guide",
  user: {
    id: "7",
    role: "user"
  }
};
