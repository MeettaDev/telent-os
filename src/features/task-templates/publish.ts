import type { Change, Problem } from "./schemas";

export type { Change, Problem };
import { FILTER_PARTS, itemApplicability, normalizeApplies } from "./select";
import { stageSchema } from "./schemas";
import {
  isBuiltInStage,
  isSingleItem,
  PROTECTED_KEYS,
  stagesOf,
  taskPerItem,
  type Filter,
  type StageEntry,
  type TemplateTree,
  type TreeStep,
  type TreeTask,
} from "./tree-schema";

// 18.5 publish: what blocks a draft (mobile's validateMaster rules plus the admin's own) and
// the plain change summary. Pure; the publish-check GET and the publish action both call it.
// Rules the strict tree schema already enforces (parent links, unique keys, TREE_LIMITS) aren't repeated.

/** The live catalog lookup (readCatalog's `find`): university is always active, program active = not retired. */
export type CatalogFind = (
  kind: "route" | "visa" | "university" | "program",
  id: string,
) => { active: boolean; universityId: string | null } | undefined;

/** Every task and step key, and "<stepKey>/<code>" per paper (the published-keys format). */
export const treeKeys = (tree: TemplateTree) =>
  tree.tasks.flatMap((task) => [
    task.key,
    ...task.steps.flatMap((step) => [
      step.key,
      ...step.papers.map((paper) => `${step.key}/${paper.code}`),
    ]),
  ]);

const topLevel = (task: TreeTask) =>
  task.steps.filter((s) => s.parentKey === null);
const everyone = (filters: readonly Filter[]) =>
  normalizeApplies(filters).length === 0;

const PART_REF = {
  routeId: "route",
  visaId: "visa",
  universityId: "university",
  universityProgramId: "program",
} as const;

export function publishProblems(
  tree: TemplateTree,
  ctx: {
    /** The published tree the draft was copied from (tree.revision). */
    base: TemplateTree | null;
    /** treeKeys of every published revision. */
    publishedKeys: ReadonlySet<string>;
    catalog: CatalogFind;
    /** Defaults to PROTECTED_KEYS (tests pass a smaller list). */
    protectedKeys?: readonly string[];
  },
): Problem[] {
  const protectedKeys = ctx.protectedKeys ?? Object.keys(PROTECTED_KEYS);
  const isProtected = (key: string) => protectedKeys.includes(key);
  const problems: Problem[] = [];
  const add = (problem: Problem) => problems.push(problem);
  const steps = tree.tasks.flatMap((task) => task.steps);
  const tasks = new Map(tree.tasks.map((task) => [task.key, task]));
  const stepMap = new Map(steps.map((step) => [step.key, step]));
  const children = (step: TreeStep) =>
    steps.filter((s) => s.parentKey === step.key);

  // Structure (mobile validateMaster / validateDependencies).
  for (const task of tree.tasks)
    if (task.steps.length === 0) add({ code: "NO_STEPS", nodeKey: task.key });
  const requiredChildren = new Map<string, string[]>();
  const parents = [
    ...tree.tasks.map((task) => ({ node: task, kids: topLevel(task) })),
    ...steps.map((step) => ({ node: step, kids: children(step) })),
  ];
  for (const { node, kids } of parents) {
    // A task without steps is NO_STEPS already.
    if (
      node.completion !== "children" ||
      ("steps" in node && !node.steps.length)
    )
      continue;
    const required = kids.filter((s) => s.required).map((s) => s.key);
    if (!required.length)
      add({ code: "NO_REQUIRED_CHILDREN", nodeKey: node.key });
    requiredChildren.set(node.key, required);
  }

  // Prerequisite cycles, children counting as prerequisites of a "children" parent.
  const nodes = [...tree.tasks, ...steps];
  const exists = (key: string) => tasks.has(key) || stepMap.has(key);
  const deps = new Map(
    nodes.map((node) => [
      node.key,
      [
        ...node.prerequisites.map((p) => p.key),
        ...(requiredChildren.get(node.key) ?? []),
      ].filter(exists),
    ]),
  );
  const state = new Map<string, "open" | "done">();
  const visit = (key: string): void => {
    if (state.get(key) === "done") return;
    if (state.get(key) === "open") {
      add({ code: "CYCLE", nodeKey: key });
      return;
    }
    state.set(key, "open");
    deps.get(key)?.forEach(visit);
    state.set(key, "done");
  };
  nodes.forEach((node) => visit(node.key));

  // References to nodes that don't exist.
  const referenced: string[] = [];
  for (const node of nodes) {
    const config: TreeStep["config"] = "kind" in node ? node.config : {};
    for (const key of [
      ...node.prerequisites.map((p) => p.key),
      ...[config.opensAtStep, config.approvalCompletesStep].filter(
        (k) => k !== undefined,
      ),
    ]) {
      const found =
        key === config.opensAtStep || key === config.approvalCompletesStep
          ? stepMap.has(key)
          : exists(key);
      if (!found)
        add({ code: "MISSING_REFERENCE", nodeKey: node.key, detail: key });
      else if (!referenced.includes(key)) referenced.push(key);
    }
  }

  for (const step of steps)
    for (const paper of step.papers)
      if (
        paper.config.minimumFiles < Math.max(1, paper.config.slots?.length ?? 0)
      )
        add({
          code: "TOO_FEW_FILES",
          nodeKey: step.key,
          paperCode: paper.code,
        });

  // 35.4: a staff-added information step never holds a stage open; a staff-added upload names
  // its papers (protected steps keep the shapes their screens rely on).
  for (const step of steps) {
    if (isProtected(step.key)) continue;
    if (step.required && step.completion === "none")
      add({ code: "REQUIRED_INFORMATION", nodeKey: step.key });
    if (step.kind === "upload" && step.papers.length === 0)
      add({ code: "NO_PAPERS", nodeKey: step.key });
    // Its review page decides whole attempts only (the review reads a missing scope as attempt).
    if (step.kind === "upload" && step.config.reviewScope === "paper")
      add({ code: "UPLOAD_SCOPE", nodeKey: step.key });
  }


  // Protected nodes: present, same kind and completion as the base.
  const baseSteps = new Map(
    (ctx.base?.tasks ?? []).flatMap((t) => t.steps).map((s) => [s.key, s]),
  );
  const baseTasks = new Map((ctx.base?.tasks ?? []).map((t) => [t.key, t]));
  for (const key of protectedKeys) {
    const [nodeKey, paperCode] = key.split("/");
    if (paperCode !== undefined) {
      if (!stepMap.get(nodeKey)?.papers.some((p) => p.code === paperCode))
        add({ code: "PROTECTED_MISSING", nodeKey, paperCode });
      continue;
    }
    const node = tasks.get(nodeKey) ?? stepMap.get(nodeKey);
    if (!node) {
      add({ code: "PROTECTED_MISSING", nodeKey });
      continue;
    }
    const before = baseTasks.get(nodeKey) ?? baseSteps.get(nodeKey);
    if (
      before &&
      "kind" in before &&
      "kind" in node &&
      before.kind !== node.kind
    )
      add({ code: "PROTECTED_CHANGED", nodeKey, detail: "kind" });
    if (before && before.completion !== node.completion)
      add({ code: "PROTECTED_CHANGED", nodeKey, detail: "completion" });
  }

  // Protected and depended-on nodes must reach every student.
  const stepForEveryone = (step: TreeStep) => {
    const parent = step.parentKey ? stepMap.get(step.parentKey) : undefined;
    return (
      everyone(step.applicability) &&
      (!parent || everyone(parent.applicability))
    );
  };
  const forEveryone = (key: string) => {
    const task = tasks.get(key);
    if (task) return itemApplicability(topLevel(task)).length === 0;
    const step = stepMap.get(key);
    return !step || stepForEveryone(step);
  };
  for (const key of protectedKeys) {
    const [nodeKey, paperCode] = key.split("/");
    const paper =
      paperCode === undefined
        ? undefined
        : stepMap.get(nodeKey)?.papers.find((p) => p.code === paperCode);
    if (paperCode !== undefined) {
      if (paper && !everyone(paper.applicability))
        add({
          code: "NOT_ALL_STUDENTS",
          nodeKey,
          paperCode,
          detail: "protected",
        });
    } else if (exists(nodeKey) && !forEveryone(nodeKey))
      add({ code: "NOT_ALL_STUDENTS", nodeKey, detail: "protected" });
  }
  for (const key of referenced)
    if (!isProtected(key) && !forEveryone(key))
      add({ code: "NOT_ALL_STUDENTS", nodeKey: key, detail: "referenced" });

  // Applies-to ids against the live catalog.
  const badApplies = (
    filters: readonly Filter[],
    at: Omit<Problem, "code">,
  ) => {
    for (const filter of filters) {
      for (const part of FILTER_PARTS) {
        const id = filter[part];
        if (id === undefined) continue;
        const ref = PART_REF[part];
        const row = ctx.catalog(ref, id);
        const reason = !row
          ? "missing"
          : row.active
            ? null
            : ref === "program"
              ? "retired"
              : "inactive";
        if (reason)
          add({ code: "BAD_APPLIES", ...at, detail: `${ref}:${id}:${reason}` });
      }
      const program =
        filter.universityProgramId === undefined
          ? undefined
          : ctx.catalog("program", filter.universityProgramId);
      if (
        filter.universityId !== undefined &&
        program &&
        program.universityId !== filter.universityId
      )
        add({
          code: "BAD_APPLIES",
          ...at,
          detail: `program:${filter.universityProgramId}:mismatch`,
        });
    }
  };
  for (const step of steps) {
    badApplies(step.applicability, { nodeKey: step.key });
    for (const paper of step.papers)
      badApplies(paper.applicability, {
        nodeKey: step.key,
        paperCode: paper.code,
      });
  }

  // A key new since the base that an earlier revision already used.
  const baseKeys = new Set(ctx.base ? treeKeys(ctx.base) : []);
  for (const key of treeKeys(tree))
    if (!baseKeys.has(key) && ctx.publishedKeys.has(key)) {
      const [nodeKey, paperCode] = key.split("/");
      add(
        paperCode === undefined
          ? { code: "KEY_REUSED", nodeKey }
          : { code: "KEY_REUSED", nodeKey, paperCode },
      );
    }

  // 35.3 guard until 35.4: the app knows only the six built-ins, in journey order. An empty
  // staff stage writes no rows, so it publishes.
  const stages = stagesOf(tree);
  for (const stage of stages)
    if (
      !isBuiltInStage(stage.key) &&
      tree.tasks.some((task) => task.stage === stage.key)
    )
      add({ code: "NEW_STAGE", nodeKey: stage.key });
  const builtIns = stages.map((s) => s.key).filter(isBuiltInStage);
  if (builtIns.join() !== stageSchema.options.join())
    add({ code: "STAGE_ORDER" });

  return problems;
}

type Entry = Omit<Change, "kind"> & {
  /** The fields compared, without the order value (moves are found from the sibling order). */
  value: string;
  /**
   * 35.2: what a stage move leaves alone: a step without its parent link and Applies-to (a move
   * rewrites both), a task without its stage. Compared for an item that moved stage.
   */
  core: string;
  /** Siblings that reorder together, and this entry's place among them. */
  group: string;
  rank: [number, string];
  /** A single item's step: shown and compared under its item's line. */
  foldedInto?: string;
};

/** Items, sub-items and papers as the page shows them, keyed by key. */
function entries(tree: TemplateTree): Entry[] {
  return tree.tasks.flatMap((task): Entry[] => {
    const { steps, sortOrder, ...own } = task;
    const single = isSingleItem(task);
    const perItem = taskPerItem(task.stage);
    const item: Entry[] = perItem
      ? [
          {
            level: "item",
            key: task.key,
            title: task.content.title,
            value: JSON.stringify(own),
            core: JSON.stringify({ ...own, stage: undefined }),
            group: `stage:${task.stage}`,
            rank: [sortOrder, task.key],
          },
        ]
      : [];
    return [
      ...item,
      ...steps.flatMap((step): Entry[] => {
        // Papers are entries of their own (JSON.stringify drops the undefined).
        const fields = { ...step, sortOrder: undefined, papers: undefined };
        return [
          {
            level: !perItem && step.parentKey === null ? "item" : "subItem",
            key: step.key,
            title: step.content.title,
            value: JSON.stringify(fields),
            core: JSON.stringify({
              ...fields,
              parentKey: undefined,
              applicability: undefined,
            }),
            group: `steps:${task.key}:${step.parentKey}`,
            rank: [step.sortOrder, step.key],
            ...(single && { foldedInto: task.key }),
          },
          ...step.papers.map((paper): Entry => {
            const value = JSON.stringify({
              ...paper,
              config: { ...paper.config, order: undefined },
            });
            return {
              level: "paper",
              key: `${step.key}/${paper.code}`,
              title: paper.config.title,
              value,
              core: value,
              group: `papers:${step.key}`,
              rank: [paper.config.order, paper.code],
            };
          }),
        ];
      }),
    ];
  });
}

/** The keys of `after` outside a longest common subsequence with `before`: the ones that moved. */
function movedKeys(before: string[], after: string[]) {
  const lcs = before.map(() => new Array<number>(after.length + 1).fill(0));
  lcs.push(new Array<number>(after.length + 1).fill(0));
  for (let i = before.length - 1; i >= 0; i--)
    for (let j = after.length - 1; j >= 0; j--)
      lcs[i][j] =
        before[i] === after[j]
          ? lcs[i + 1][j + 1] + 1
          : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const kept = new Set<string>();
  for (let i = 0, j = 0; i < before.length && j < after.length;)
    if (before[i] === after[j]) {
      kept.add(after[j]);
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) i++;
    else j++;
  return after.filter((key) => !kept.has(key));
}

/** Each group's keys in display order. */
function sequences(list: Entry[]) {
  const groups = new Map<string, Entry[]>();
  for (const entry of list)
    groups.set(entry.group, [...(groups.get(entry.group) ?? []), entry]);
  return new Map(
    [...groups].map(([group, members]) => [
      group,
      members
        .sort(
          (a, b) => a.rank[0] - b.rank[0] || a.rank[1].localeCompare(b.rank[1]),
        )
        .map((entry) => entry.key),
    ]),
  );
}

/** Page items: a task-per-item task, else a top-level step with its children; with their step keys. */
const items = (tree: TemplateTree) =>
  tree.tasks.flatMap((task) =>
    taskPerItem(task.stage)
      ? [
          {
            key: task.key,
            stage: task.stage,
            steps: task.steps.map((s) => s.key),
            applies: itemApplicability(topLevel(task)),
          },
        ]
      : topLevel(task).map((top) => ({
          key: top.key,
          stage: task.stage,
          steps: task.steps
            .filter((s) => s === top || s.parentKey === top.key)
            .map((s) => s.key),
          applies: normalizeApplies(top.applicability),
        })),
  );

/** 35.2: items whose steps now sit in another stage (step keys never change on a move). */
function stageMoves(from: TemplateTree, to: TemplateTree) {
  const itemOfStep = new Map(
    items(from).flatMap((item) =>
      item.steps.map((key) => [key, item] as const),
    ),
  );
  return items(to).flatMap((item) => {
    const old = item.steps
      .map((key) => itemOfStep.get(key))
      .find((found) => found !== undefined);
    return old && old.stage !== item.stage ? [{ item, old }] : [];
  });
}

/** 35.3: stage lines: added, removed, changed (title or icon), moved (order). */
function stageChanges(from: TemplateTree, to: TemplateTree): Change[] {
  const before = stagesOf(from);
  const after = stagesOf(to);
  const old = new Map(before.map((s) => [s.key, s]));
  const afterKeys = new Set(after.map((s) => s.key));
  const moved = new Set(
    movedKeys(
      before.map((s) => s.key).filter((key) => afterKeys.has(key)),
      after.map((s) => s.key).filter((key) => old.has(key)),
    ),
  );
  const line = (kind: Change["kind"], stage: StageEntry): Change => ({
    kind,
    level: "stage",
    key: stage.key,
    title: stage.custom?.title ?? { en: stage.key, mm: "" },
  });
  return [
    ...after.flatMap((stage) => {
      const was = old.get(stage.key);
      if (!was) return [line("added", stage)];
      return [
        ...(moved.has(stage.key) ? [line("moved", stage)] : []),
        ...(JSON.stringify(was.custom) !== JSON.stringify(stage.custom)
          ? [line("changed", stage)]
          : []),
      ];
    }),
    ...before
      .filter((stage) => !afterKeys.has(stage.key))
      .map((stage) => line("removed", stage)),
  ];
}

/**
 * What changed from one tree to the next: added, removed, or changed (any field, or moved among
 * its siblings), per key, then the stage lines. A single item's step changes show on the item's
 * line. An item moved to another stage is a "moved" line with its new stage, plus "changed" when
 * its own fields or Applies-to changed too; its sub-items show their own changes as usual.
 */
export function changeSummary(from: TemplateTree, to: TemplateTree): Change[] {
  const beforeList = entries(from);
  const afterList = entries(to);
  const before = new Map(beforeList.map((e) => [e.key, e]));
  const after = new Map(afterList.map((e) => [e.key, e]));
  const beforeSeq = sequences(beforeList);
  const moved = new Set(
    [...sequences(afterList)].flatMap(([group, keys]) => {
      const common = new Set(beforeSeq.get(group) ?? []);
      return movedKeys(
        (beforeSeq.get(group) ?? []).filter((key) => after.has(key)),
        keys.filter((key) => common.has(key)),
      );
    }),
  );
  const differs = (entry: Entry) => {
    const old = before.get(entry.key);
    return !old || old.value !== entry.value || moved.has(entry.key);
  };
  const line = (
    kind: Change["kind"],
    { level, key, title }: Entry,
  ): Change => ({
    kind,
    level,
    key,
    title,
  });

  // Stage moves: the item's line says "moved"; the add/remove pair the move makes is dropped; its
  // steps compare by what a move leaves alone (no parent link, Applies-to or order).
  const moves = stageMoves(from, to);
  const movedItem = new Map(moves.map((m) => [m.item.key, m]));
  const movedSteps = new Set(moves.flatMap(({ item }) => item.steps));
  const goneItems = new Set(moves.map(({ old }) => old.key));
  const coreDiffers = (key: string) => {
    const [a, b] = [before.get(key), after.get(key)];
    return a !== undefined && b !== undefined && a.core !== b.core;
  };
  const movedLines = (entry: Entry, { item, old }: (typeof moves)[number]) => {
    // The item's own node: its key on both sides, the old item's step, or a single item's step.
    const own = [
      item.key,
      ...(item.steps.includes(old.key) ? [old.key] : []),
      ...afterList.filter((e) => e.foldedInto === item.key).map((e) => e.key),
    ];
    const changed =
      JSON.stringify(item.applies) !== JSON.stringify(old.applies) ||
      own.some(coreDiffers);
    return [
      { ...line("moved", entry), stage: item.stage },
      ...(changed ? [line("changed", entry)] : []),
    ];
  };
  const ownKeys = new Set(
    moves.flatMap(({ item, old }) => [
      item.key,
      ...(item.steps.includes(old.key) ? [old.key] : []),
    ]),
  );
  return [
    ...afterList.flatMap((entry) => {
      const move = movedItem.get(entry.key);
      if (move) return movedLines(entry, move);
      if (entry.foldedInto) return [];
      if (movedSteps.has(entry.key)) {
        if (ownKeys.has(entry.key)) return [];
        if (!before.has(entry.key)) return [line("added", entry)];
        return coreDiffers(entry.key) ? [line("changed", entry)] : [];
      }
      if (!before.has(entry.key)) return [line("added", entry)];
      const folded = afterList.filter((e) => e.foldedInto === entry.key);
      return differs(entry) || folded.some(differs)
        ? [line("changed", entry)]
        : [];
    }),
    ...beforeList
      .filter(
        (entry) =>
          !after.has(entry.key) &&
          !entry.foldedInto &&
          !goneItems.has(entry.key),
      )
      .map((entry) => line("removed", entry)),
    ...stageChanges(from, to),
  ];
}
