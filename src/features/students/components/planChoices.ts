import type { PlanChoices } from "@/features/students/components/PlanFields";
import type { PlanPage } from "@/features/students/types/plan";

/** What the pickers list: names come from the catalog options, the stored plan fills in retired backups. */
export function buildPlanChoices(
  data: PlanPage,
  routeNames: Record<string, string>,
  routeId: string,
): PlanChoices {
  const { options, plan } = data;
  const all = options.programs.map((program) => ({
    id: program.id,
    routeId: program.routeId,
    label: program.universityName + " · " + program.label,
  }));
  const stored: Record<string, string> = {};
  for (const backup of plan?.backups ?? [])
    stored[backup.optionKey] = backup.label;
  return {
    routes: options.routes.map((route) => ({
      id: route.id,
      label: routeNames[route.id] ?? route.code,
    })),
    programs: all.filter((program) => program.routeId === routeId),
    allPrograms: all,
    stored,
    visas: options.visas.map((visa) => ({ id: visa.id, label: visa.code })),
  };
}
