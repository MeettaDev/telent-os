import "server-only";
import {
  DEFAULT_COMPLETION,
  isProtected,
  isSingleItem,
  placeholdersKept,
  stagesOf,
  taskPerItem,
  type AddItemInput,
  type AddPaperInput,
  type Content,
  type DeletePaperInput,
  type DraftError,
  type Guide,
  type MoveNodeInput,
  type MoveToStageInput,
  type AddStageInput,
  type DeleteStageInput,
  type MoveStageInput,
  type UpdateStageInput,
  MAX_STAGES,
  type MovePaperInput,
  type NodeTarget,
  type PaperFields,
  type AppliesInput,
  type SaveTextInput,
  type SetPaperAppliesInput,
  type TemplateTree,
  type TextInput,
  type TreePaper,
  type TreeStep,
  type TreeTask,
  type UpdatePaperInput,
} from "@/features/task-templates/tree-schema";
import { isBuiltInStage } from "@/shared/checklist/status";
import {
  itemApplicability,
  normalizeApplies,
} from "@/features/task-templates/select";

// The draft's tree edits: pure functions on a parsed tree, changed in place. Each returns a
// code or its result; task-template-draft.ts loads, re-validates and saves around them.

// Myanmar may be empty: the admin and the app show English instead.
const toContent = ({ title, description, guidance }: TextInput): Content => ({
  title,
  ...(description && { description }),
  ...(guidance.length > 0 && { guidance }),
});

/** The mobile documentUpload config (as in revision 1, meetta-v3 prisma/task-templates/revision-1.json). */
const UPLOAD_CONFIG = {
  formats: ["image", "pdf"],
  maxFileBytes: 10 * 1024 * 1024,
  minimumFiles: 1,
  reviewer: "meetta",
  reviewScope: "attempt",
} satisfies TreeStep["config"];

/** A key from English text: lowercase a–z/0–9 words joined by "-", at most 60 characters. */
const slugOf = (en: string) =>
  en
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 60)
    .replace(/^-+|-+$/g, "") || "item";

/** Keys are at most 100 characters: the base leaves room for a "-N" suffix. */
const uniqueIn = (base: string, taken: Set<string>) => {
  const fitted = base.slice(0, 92).replace(/[-:]+$/, "");
  let key = fitted;
  for (let n = 2; taken.has(key); n++) key = `${fitted}-${n}`;
  return key;
};

/** Task and step keys share one namespace (the mobile publish refuses a clash). */
const takenKeys = (tree: TemplateTree, published: ReadonlySet<string>) =>
  new Set([
    ...published,
    ...tree.tasks.flatMap((task) => [
      task.key,
      ...task.steps.map((s) => s.key),
    ]),
  ]);

const bySortOrder = (
  a: { sortOrder: number; key: string },
  b: { sortOrder: number; key: string },
) => a.sortOrder - b.sortOrder || a.key.localeCompare(b.key);
const nextOrder = (orders: number[]) =>
  orders.length ? Math.max(...orders) + 1 : 0;
const topLevel = (task: TreeTask) =>
  task.steps.filter((s) => s.parentKey === null);

function newStep(
  input: Pick<AddItemInput, "kind" | "required" | "title"> & {
    actor: TreeStep["actor"];
  },
  key: string,
  parentKey: string | null,
  sortOrder: number,
  applicability: TreeStep["applicability"] = [],
): TreeStep {
  return {
    key,
    parentKey,
    kind: input.kind,
    sortOrder,
    actor: input.actor,
    completion: DEFAULT_COMPLETION[input.kind],
    required: input.required,
    content: { title: input.title },
    config: input.kind === "upload" ? { ...UPLOAD_CONFIG } : {},
    prerequisites: [],
    applicability,
    papers: [],
  };
}

/**
 * Swaps the order values of the item at `index` and its neighbour. A tie (equal values) can't
 * be swapped, so then the list is numbered 0..n-1 in its new order.
 */
function swap<T>(
  list: T[],
  index: number,
  direction: "up" | "down",
  orderOf: (item: T) => number,
  setOrder: (item: T, order: number) => void,
) {
  const other = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || other < 0 || other >= list.length) return false;
  const [a, b] = [list[index], list[other]];
  const [orderA, orderB] = [orderOf(a), orderOf(b)];
  if (orderA !== orderB) {
    setOrder(a, orderB);
    setOrder(b, orderA);
    return true;
  }
  [list[index], list[other]] = [b, a];
  list.forEach((item, order) => setOrder(item, order));
  return true;
}

type Node = { task: TreeTask; step?: TreeStep };

const hasStage = (tree: TemplateTree, stage: string) =>
  stagesOf(tree).some((s) => s.key === stage);

/** A page node: a Documents single item (with or without its step key) is its task. */
function findNode(tree: TemplateTree, target: NodeTarget): Node | DraftError {
  const task = tree.tasks.find((row) => row.key === target.taskKey);
  if (!task) return "NOT_FOUND";
  if (target.stepKey === undefined)
    return taskPerItem(task.stage) ? { task } : "INVALID";
  const step = task.steps.find((row) => row.key === target.stepKey);
  if (!step) return "NOT_FOUND";
  return isSingleItem(task) ? { task } : { task, step };
}

function findStep(tree: TemplateTree, taskKey: string, stepKey: string) {
  return tree.tasks
    .find((task) => task.key === taskKey)
    ?.steps.find((step) => step.key === stepKey);
}

/** Every key a node points at: prerequisites and the step config's links to other steps. */
const referencedKeys = (tree: TemplateTree) =>
  new Set(
    tree.tasks.flatMap((task) => [
      ...task.prerequisites.map((p) => p.key),
      ...task.steps.flatMap((step) => [
        ...step.prerequisites.map((p) => p.key),
        ...[step.config.opensAtStep, step.config.approvalCompletesStep].filter(
          (key) => key !== undefined,
        ),
      ]),
    ]),
  );

const locked = (steps: TreeStep[]) =>
  steps.some(
    (step) =>
      isProtected(step.key) ||
      step.papers.some((paper) => isProtected(step.key, paper.code)),
  );

export function addItem(
  tree: TemplateTree,
  input: AddItemInput & { actor: TreeStep["actor"] },
  /** 18.5: keys earlier revisions published; a new key never reuses one. */
  published: ReadonlySet<string> = new Set(),
) {
  if (!hasStage(tree, input.stage)) return "UNKNOWN_STAGE";
  const applies = normalizeApplies(input.applies ?? []);
  const keys = takenKeys(tree, published);
  const slug = slugOf(input.title.en);
  if (taskPerItem(input.stage)) {
    const key = uniqueIn(slug, keys);
    keys.add(key);
    tree.tasks.push({
      key,
      stage: input.stage,
      sortOrder: nextOrder(
        tree.tasks
          .filter((t) => t.stage === input.stage)
          .map((t) => t.sortOrder),
      ),
      actor: input.actor,
      completion: "children",
      required: input.required,
      content: { title: input.title },
      config: {},
      prerequisites: [],
      steps: [
        newStep(
          input,
          uniqueIn(`${key}:${input.kind.replace("_", "-")}`, keys),
          null,
          0,
          applies,
        ),
      ],
    });
    return { id: key };
  }
  const [task] = tree.tasks
    .filter((t) => t.stage === input.stage)
    .sort(bySortOrder);
  if (!task) return "NOT_FOUND";
  const key = uniqueIn(slug, keys);
  task.steps.push(
    newStep(
      input,
      key,
      null,
      nextOrder(topLevel(task).map((s) => s.sortOrder)),
      applies,
    ),
  );
  return { id: key };
}

export function addSubItem(
  tree: TemplateTree,
  input: Omit<AddItemInput, "stage" | "applies"> & {
    itemId: string;
    actor: TreeStep["actor"];
  },
  published: ReadonlySet<string> = new Set(),
) {
  const keys = takenKeys(tree, published);
  const slug = slugOf(input.title.en);
  const documents = tree.tasks.find(
    (t) => taskPerItem(t.stage) && t.key === input.itemId,
  );
  if (documents) {
    // A protected item keeps its structure (a protected single item stays single).
    if (isProtected(documents.key) || locked(documents.steps))
      return "PROTECTED";
    const key = uniqueIn(`${documents.key}:${slug}`, keys);
    documents.steps.push(
      newStep(
        input,
        key,
        null,
        nextOrder(topLevel(documents).map((s) => s.sortOrder)),
        // The item's conditions live on every top-level step: a new one carries them too.
        itemApplicability(topLevel(documents)),
      ),
    );
    return { id: key };
  }
  const task = tree.tasks.find(
    (t) =>
      !taskPerItem(t.stage) &&
      t.steps.some((s) => s.key === input.itemId && s.parentKey === null),
  );
  if (!task) return "NOT_FOUND";
  if (isProtected(input.itemId)) return "PROTECTED";
  const key = uniqueIn(slug, keys);
  const children = task.steps.filter((s) => s.parentKey === input.itemId);
  task.steps.push(
    newStep(
      input,
      key,
      input.itemId,
      nextOrder(children.map((s) => s.sortOrder)),
    ),
  );
  return { id: key };
}

export function deleteNode(tree: TemplateTree, target: NodeTarget) {
  const node = findNode(tree, target);
  if (typeof node === "string") return node;
  const { task, step } = node;
  // The whole task goes: a Documents item, or the last step of one.
  const wholeTask =
    !step ||
    (taskPerItem(task.stage) &&
      task.steps.every((s) => s === step || s.parentKey === step.key));
  const removed = wholeTask
    ? task.steps
    : task.steps.filter((s) => s === step || s.parentKey === step.key);
  if ((wholeTask && isProtected(task.key)) || locked(removed))
    return "PROTECTED";
  if (
    !wholeTask &&
    !taskPerItem(task.stage) &&
    step.parentKey === null &&
    topLevel(task).length === 1
  )
    return "LAST_ITEM";
  if (wholeTask) tree.tasks = tree.tasks.filter((t) => t !== task);
  else task.steps = task.steps.filter((s) => !removed.includes(s));
  const gone = new Set([
    ...(wholeTask ? [task.key] : []),
    ...removed.map((s) => s.key),
  ]);
  for (const key of referencedKeys(tree))
    if (gone.has(key)) return "REFERENCED";
  return {};
}

export function moveNode(
  tree: TemplateTree,
  input: { target: NodeTarget } & (
    | Pick<Extract<MoveNodeInput, { direction: unknown }>, "direction">
    | { toIndex: number }
  ),
) {
  const node = findNode(tree, input.target);
  if (typeof node === "string") return node;
  const { task, step } = node;
  const siblings: { sortOrder: number; key: string }[] = step
    ? task.steps.filter((s) => s.parentKey === step.parentKey).sort(bySortOrder)
    : tree.tasks.filter((t) => t.stage === task.stage).sort(bySortOrder);
  const self = step ?? task;
  if ("toIndex" in input) {
    // A drop: take it out, put it at toIndex, number the siblings 0..n-1.
    if (input.toIndex >= siblings.length) return "INVALID";
    const rest = siblings.filter((row) => row !== self);
    rest.splice(input.toIndex, 0, self);
    rest.forEach((row, order) => (row.sortOrder = order));
    return {};
  }
  const moved = swap(
    siblings,
    siblings.indexOf(self),
    input.direction,
    (row) => row.sortOrder,
    (row, order) => (row.sortOrder = order),
  );
  return moved ? {} : "INVALID";
}

/**
 * 35.2: an item (never a sub-item) to the end of another stage. Protection is the item's own
 * (its key, steps and papers), never the task holding it. Applies-to and step keys never change.
 */
export function moveToStage(
  tree: TemplateTree,
  { target, stage }: Pick<MoveToStageInput, "target" | "stage">,
  /** 18.5: keys earlier revisions published; a minted task key never reuses one. */
  published: ReadonlySet<string> = new Set(),
) {
  if (!hasStage(tree, stage)) return "UNKNOWN_STAGE";
  const node = findNode(tree, target);
  if (node === "INVALID") return "CANT_MOVE";
  if (typeof node === "string") return node;
  const { task, step } = node;
  // A step of a task-per-item task is a sub-item; elsewhere a child step is.
  if (step && (taskPerItem(task.stage) || step.parentKey !== null))
    return "CANT_MOVE";
  // Consultation rows are completed at copy: nothing moves in or out.
  if ([stage, task.stage].includes("consultation") || stage === task.stage)
    return "CANT_MOVE";
  const steps = step
    ? [step, ...task.steps.filter((s) => s.parentKey === step.key)]
    : task.steps;
  if ((!step && isProtected(task.key)) || locked(steps)) return "PROTECTED";
  const children = steps.slice(1).sort(bySortOrder);

  if (taskPerItem(stage)) {
    // Only single items cross between the storage kinds (as when leaving one).
    if (step && children.length > 0) return "CANT_MOVE";
    const keys = takenKeys(tree, published);
    const key = step ? uniqueIn(slugOf(step.content.title.en), keys) : task.key;
    if (step) {
      if (topLevel(task).length === 1) return "LAST_ITEM";
      task.steps = task.steps.filter((s) => s !== step);
      Object.assign(step, {
        sortOrder: 0,
        applicability: normalizeApplies(step.applicability),
      });
    }
    const sortOrder = nextOrder(
      tree.tasks.filter((t) => t.stage === stage).map((t) => t.sortOrder),
    );
    if (step)
      tree.tasks.push({
        key,
        stage,
        sortOrder,
        actor: step.actor,
        completion: "children",
        required: step.required,
        content: structuredClone(step.content),
        config: {},
        prerequisites: [],
        steps: [step],
      });
    else Object.assign(task, { stage, sortOrder });
    return { id: key };
  }

  const [into] = tree.tasks.filter((t) => t.stage === stage).sort(bySortOrder);
  if (!into) return "NOT_FOUND";
  let moved: TreeStep;
  if (step) {
    if (topLevel(task).length === 1) return "LAST_ITEM";
    task.steps = task.steps.filter((s) => !steps.includes(s));
    moved = step;
    children.forEach((s, order) => (s.sortOrder = order));
  } else {
    // Only a single item leaves a task-per-item stage: its task goes, its step stays. The
    // task's own prerequisites and config have no place on a step: such a task stays.
    if (
      task.steps.length !== 1 ||
      task.prerequisites.length > 0 ||
      Object.keys(task.config).length > 0
    )
      return "CANT_MOVE";
    [moved] = task.steps;
    moved.applicability = itemApplicability(topLevel(task));
    tree.tasks = tree.tasks.filter((t) => t !== task);
    if (referencedKeys(tree).has(task.key)) return "REFERENCED";
  }
  moved.sortOrder = nextOrder(topLevel(into).map((s) => s.sortOrder));
  into.steps.push(moved, ...(step ? children : []));
  return { id: moved.key };
}

/** 39.1: a guide without its empty parts; null when nothing is left. */
function cleanGuide(guide: Guide | null | undefined): Guide | null {
  if (!guide) return null;
  const clean: Guide = {
    ...(guide.preparation && { preparation: guide.preparation }),
    ...(guide.samples?.length && { samples: guide.samples }),
    ...(guide.waitTips?.length && { waitTips: guide.waitTips }),
    ...(guide.checkTitle && { checkTitle: guide.checkTitle }),
    ...(guide.waitTitle && { waitTitle: guide.waitTitle }),
  };
  return Object.keys(clean).length > 0 ? clean : null;
}

/** Stored like revision 1's papers: optional fields only when set. 39.1: guide and checks left out of `fields` keep `previous`'s. */
const paperConfig = (
  fields: PaperFields,
  order: number,
  previous?: TreePaper["config"],
): TreePaper["config"] => {
  const guide = cleanGuide(
    fields.guide === undefined ? previous?.guide : fields.guide,
  );
  const checks = fields.preparationChecks ?? previous?.preparationChecks ?? [];
  return {
    title: fields.title,
    order,
    minimumFiles: fields.minimumFiles,
    ...(fields.group !== null && { group: fields.group }),
    ...(fields.slots.length > 0 && { slots: fields.slots }),
    ...(fields.requiresFreshIssueDate && { requiresFreshIssueDate: true }),
    ...(fields.reuseEarlierEvidence && { reuseEarlierEvidence: true }),
    ...(guide && { guide }),
    ...(checks.length > 0 && { preparationChecks: checks }),
  };
};

export function addPaper(
  tree: TemplateTree,
  {
    step: target,
    paper,
    applies = [],
  }: Pick<AddPaperInput, "step" | "paper" | "applies">,
  published: ReadonlySet<string> = new Set(),
) {
  const step = findStep(tree, target.taskKey, target.stepKey);
  if (!step) return "NOT_FOUND";
  if (step.kind !== "upload") return "INVALID";
  const code = uniqueIn(
    slugOf(paper.title.en),
    new Set([
      ...step.papers.map((p) => p.code),
      ...[...published]
        .filter((key) => key.startsWith(`${step.key}/`))
        .map((key) => key.slice(step.key.length + 1)),
    ]),
  );
  step.papers.push({
    code,
    requirement: paper.requirement,
    config: paperConfig(
      paper,
      nextOrder(step.papers.map((p) => p.config.order)),
    ),
    applicability: normalizeApplies(applies),
  });
  return { code };
}

function findPaper(tree: TemplateTree, target: DeletePaperInput["target"]) {
  const step = findStep(tree, target.taskKey, target.stepKey);
  const paper = step?.papers.find((p) => p.code === target.code);
  return step && paper ? { step, paper } : "NOT_FOUND";
}

export function updatePaper(
  tree: TemplateTree,
  {
    target,
    paper: fields,
    applies,
  }: Pick<UpdatePaperInput, "target" | "paper" | "applies">,
) {
  const found = findPaper(tree, target);
  if (typeof found === "string") return found;
  found.paper.requirement = fields.requirement;
  found.paper.config = paperConfig(
    fields,
    found.paper.config.order,
    found.paper.config,
  );
  if (applies) found.paper.applicability = normalizeApplies(applies);
  return {};
}

export function deletePaper(
  tree: TemplateTree,
  target: DeletePaperInput["target"],
) {
  const found = findPaper(tree, target);
  if (typeof found === "string") return found;
  if (isProtected(found.step.key, found.paper.code)) return "PROTECTED";
  found.step.papers = found.step.papers.filter((p) => p !== found.paper);
  return {};
}

export function movePaper(
  tree: TemplateTree,
  { target, direction }: Pick<MovePaperInput, "target" | "direction">,
) {
  const found = findPaper(tree, target);
  if (typeof found === "string") return found;
  const papers = [...found.step.papers].sort(
    (a, b) => a.config.order - b.config.order || a.code.localeCompare(b.code),
  );
  const moved = swap(
    papers,
    papers.indexOf(found.paper),
    direction,
    (p) => p.config.order,
    (p, order) => (p.config.order = order),
  );
  return moved ? {} : "INVALID";
}

/**
 * A single item writes the task's and the step's text together, keeping both their placeholders.
 * 39.1: `guide` (null removes) goes on the step; `preparationChecks` only on a paper step.
 */
export function saveText(
  tree: TemplateTree,
  {
    target,
    text,
    guide,
    preparationChecks,
  }: Pick<SaveTextInput, "target" | "text" | "guide" | "preparationChecks">,
) {
  const task = tree.tasks.find((row) => row.key === target.taskKey);
  const step =
    target.stepKey === undefined
      ? undefined
      : task?.steps.find((row) => row.key === target.stepKey);
  if (!task || (target.stepKey !== undefined && !step)) return "NOT_FOUND";
  const targets = isSingleItem(task) ? [task, task.steps[0]] : [step ?? task];
  if (!targets.every((node) => placeholdersKept(node.content, text)))
    return "INVALID";
  // The step that holds the guide: a single item's one step, else the target step (none on a task).
  const holder = isSingleItem(task) ? task.steps[0] : step;
  if (guide !== undefined || preparationChecks !== undefined) {
    if (!holder) return "INVALID";
    if (preparationChecks && holder.config.reviewScope !== "paper")
      return "INVALID";
    if (guide !== undefined) {
      const clean = cleanGuide(guide);
      if (clean) holder.config.guide = clean;
      else delete holder.config.guide;
    }
    if (preparationChecks) holder.config.preparationChecks = preparationChecks;
  }
  const content = toContent(text);
  for (const node of targets) node.content = content;
  return {};
}

// ---- 18.4 Applies to (catalog ids are checked by the action before these run) ----

/** An item's conditions: on every top-level step of a Documents task, else on the item's step. */
export function setApplies(
  tree: TemplateTree,
  { target, applies }: { target: NodeTarget; applies: AppliesInput },
) {
  const node = findNode(tree, target);
  if (typeof node === "string") return node;
  const { task, step } = node;
  // Sub-items follow their item: a Documents task's step (several) or a child step.
  if (step && (taskPerItem(task.stage) || step.parentKey !== null))
    return "INVALID";
  const list = normalizeApplies(applies);
  for (const s of step ? [step] : topLevel(task))
    s.applicability = structuredClone(list);
  return {};
}

export function setPaperApplies(
  tree: TemplateTree,
  { target, applies }: Pick<SetPaperAppliesInput, "target" | "applies">,
) {
  const found = findPaper(tree, target);
  if (typeof found === "string") return found;
  found.paper.applicability = normalizeApplies(applies);
  return {};
}

// ---- 35.3 staff stages. The list is written out in full on the first stage edit. ----

const stageAt = (tree: TemplateTree, stage: string) => {
  const stages = stagesOf(tree);
  const index = stages.findIndex((s) => s.key === stage);
  return index < 0 ? "UNKNOWN_STAGE" : { stages, index };
};

export function addStage(
  tree: TemplateTree,
  { title, icon }: Pick<AddStageInput, "title" | "icon">,
  /** 35.5: keys used in any published revision (stage keys included), as task keys skip them. */
  published: ReadonlySet<string> = new Set(),
) {
  const stages = stagesOf(tree);
  if (stages.length >= MAX_STAGES) return "TOO_MANY_STAGES";
  // Unique in the list and the published revisions ("-2"…), never refused: keys stay put when a stage is renamed.
  const base = `stage-${slugOf(title.en).slice(0, 50).replace(/-+$/, "")}`;
  const key = uniqueIn(base, new Set([...published, ...stages.map((s) => s.key)]));
  tree.stages = [...stages, { key, custom: { title, icon } }];
  return { id: key };
}

export function updateStage(
  tree: TemplateTree,
  { stage, title, icon }: Pick<UpdateStageInput, "stage" | "title" | "icon">,
) {
  const found = stageAt(tree, stage);
  if (typeof found === "string") return found;
  if (isBuiltInStage(stage)) return "PROTECTED";
  found.stages[found.index] = { key: stage, custom: { title, icon } };
  tree.stages = found.stages;
  return {};
}

export function deleteStage(
  tree: TemplateTree,
  { stage }: Pick<DeleteStageInput, "stage">,
) {
  const found = stageAt(tree, stage);
  if (typeof found === "string") return found;
  if (isBuiltInStage(stage)) return "PROTECTED";
  if (tree.tasks.some((t) => t.stage === stage)) return "STAGE_NOT_EMPTY";
  tree.stages = found.stages.filter((s) => s.key !== stage);
  return {};
}

export function moveStage(
  tree: TemplateTree,
  { stage, toIndex }: Pick<MoveStageInput, "stage" | "toIndex">,
) {
  const found = stageAt(tree, stage);
  if (typeof found === "string") return found;
  if (stage === "consultation" || toIndex === 0) return "CONSULTATION_FIRST";
  if (toIndex >= found.stages.length) return "INVALID";
  const rest = found.stages.filter((s) => s.key !== stage);
  rest.splice(toIndex, 0, found.stages[found.index]);
  tree.stages = rest;
  return {};
}
