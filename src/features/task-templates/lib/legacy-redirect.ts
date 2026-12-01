import "server-only";
import { redirect } from "next/navigation";
import { getTemplatePage } from "@/lib/server/task-templates";

const MASTER = "/task-templates/master";

/** A malformed escape (%E0%A4%A) throws; treat it as an unknown key. */
export function decodeKey(segment: string) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

/**
 * 18.1's task and step URLs now open the master page on the matching selection. A Documents item is a
 * task; elsewhere the stage holds one task, so a task alone selects only its stage. Unknown keys go to the master.
 */
export async function redirectLegacy(taskKey: string, stepKey?: string) {
  const page = await getTemplatePage();
  if (page) {
    for (const { stage, items } of page.stages) {
      const matches = items.filter(
        (item) =>
          item.taskKey === taskKey &&
          (stepKey === undefined ||
            item.stepKey === stepKey ||
            item.subItems.some((sub) => sub.stepKey === stepKey)),
      );
      if (matches.length === 0) continue;
      const query = new URLSearchParams({ stage });
      // A task alone names one item only when it is that item (Documents); a stage's task holds many.
      if (stepKey !== undefined || matches.length === 1)
        query.set("item", matches[0].id);
      redirect(`${MASTER}?${query}`);
    }
  }
  redirect(MASTER);
}
