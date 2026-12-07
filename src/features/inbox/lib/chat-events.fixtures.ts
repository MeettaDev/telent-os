// Mirrored in meetta-v3 src/features/chat/utils/ and telent-os src/features/inbox/lib/: keep both copies identical.
// Real Stream messages captured 2026-12-07 from a throwaway student_chat channel (hard-deleted),
// trimmed to the fields the rules read. Every SDK puts custom fields under `custom`.

export const nodeSdkSnapshotMessage = {
  id: "event-booking-fixture",
  type: "regular",
  silent: true,
  text: "Consultation booked · Wed, Aug 12, 09:30 · Online",
  user: {
    id: "meetta",
    role: "user"
  },
  custom: {
    meetta_event: {
      mode: "online",
      startsAt: "2026-08-12T03:00:00.000Z",
      bookingId: "3f1c2a4e-1b2c-4d5e-8f90-1234567890ab",
      kind: "consultation_booked"
    }
  }
};

export const streamChatGetMessage = {
  id: "event-booking-fixture",
  type: "regular",
  silent: true,
  text: "Consultation booked · Wed, Aug 12, 09:30 · Online",
  user: {
    id: "meetta",
    role: "user"
  },
  custom: {
    meetta_event: {
      kind: "consultation_booked",
      mode: "online",
      startsAt: "2026-08-12T03:00:00.000Z",
      bookingId: "3f1c2a4e-1b2c-4d5e-8f90-1234567890ab"
    }
  }
};

export const streamChatChannelGetMessage = {
  id: "event-booking-fixture",
  type: "regular",
  silent: true,
  text: "Consultation booked · Wed, Aug 12, 09:30 · Online",
  user: {
    id: "meetta",
    role: "user"
  },
  custom: {
    meetta_event: {
      bookingId: "3f1c2a4e-1b2c-4d5e-8f90-1234567890ab",
      kind: "consultation_booked",
      mode: "online",
      startsAt: "2026-08-12T03:00:00.000Z"
    }
  }
};

export const streamChatLiveEventMessage = {
  id: "event-booking-fixture-live",
  type: "regular",
  silent: true,
  text: "Consultation cancelled",
  user: {
    id: "meetta",
    role: "user"
  },
  custom: {
    meetta_event: {
      bookingId: "3f1c2a4e-1b2c-4d5e-8f90-1234567890ab",
      kind: "consultation_cancelled",
      mode: "online",
      startsAt: "2026-08-12T03:00:00.000Z"
    }
  }
};
