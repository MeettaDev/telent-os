import { useSyncExternalStore } from "react";
import type { PageNode } from "../schemas";

/** The row being dragged. dataTransfer can't be read while hovering, so the drag lives here. */
export type Dragged = {
  node: PageNode;
  /** The parent item's id; null for an item. */
  parentId: string | null;
  stage: string;
  /** A staff-added item may also drop on another stage in the stage list. */
  canCross: boolean;
  hasSubItems: boolean;
};

let current: Dragged | null = null;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export const dragStore = {
  get: () => current,
  set(next: Dragged | null) {
    current = next;
    listeners.forEach((fn) => fn());
  },
};

// Whatever ends a drag (even one whose row has unmounted) clears it, so no drop highlight is left behind.
if (typeof document !== "undefined") {
  document.addEventListener("dragend", () => dragStore.set(null));
  document.addEventListener("drop", () => dragStore.set(null));
}

export const useDragged = () =>
  useSyncExternalStore(subscribe, dragStore.get, () => null);

/** A drag carries this type, so a stray file or text drag never lights a drop zone. */
export const DRAG_TYPE = "application/x-meetta-template-row";

/** Where a drop lands, as the final index among the siblings once the dragged row is lifted out. */
export function finalIndex(from: number, slot: number) {
  return slot > from ? slot - 1 : slot;
}
