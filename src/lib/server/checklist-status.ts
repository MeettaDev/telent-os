import "server-only";

// Checklist status rules (05.1 initial statuses, 07.2 review roll-up, 09.0 outcome prerequisites,
// opensAt gate, re-lock). The pure rules live in the byte-identical shared module
// src/shared/checklist/status.ts (same as meetta-v3 shared/checklist/status.ts); this file is the
// server entry point the admin imports.

export * from "@/shared/checklist/status";
