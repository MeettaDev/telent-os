import "server-only";
import {
  DEFAULT_COMPLETION,
  isProtected,
  isSingleItem,
  placeholdersKept,
  type AddItemInput,
  type AddPaperInput,
  type Content,
  type DeletePaperInput,
  type DraftError,
  type MoveNodeInput,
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

/** A page node: a Documents single item (with or without its step key) is its task. */
function findNode(tree: TemplateTree, target: NodeTarget): Node | DraftError {
  const task = tree.tasks.find((row) => row.key === target.taskKey);
  if (!task) return "NOT_FOUND";
  if (target.stepKey === undefined)
    return task.stage === "documents" ? { task } : "INVALID";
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
  const applies = normalizeApplies(input.applies ?? []);
  const keys = takenKeys(tree, published);
  const slug = slugOf(input.title.en);
  if (input.stage === "documents") {
    const key = uniqueIn(slug, keys);
    keys.add(key);
    tree.tasks.push({
      key,
      stage: "documents",
      sortOrder: nextOrder(
        tree.tasks
          .filter((t) => t.stage === "documents")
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
    (t) => t.stage === "documents" && t.key === input.itemId,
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
      t.stage !== "documents" &&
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
    (task.stage === "documents" &&
      task.steps.every((s) => s === step || s.parentKey === step.key));
  const removed = wholeTask
    ? task.steps
    : task.steps.filter((s) => s === step || s.parentKey === step.key);
  if ((wholeTask && isProtected(task.key)) || locked(removed))
    return "PROTECTED";
  if (
    !wholeTask &&
    task.stage !== "documents" &&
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
  { target, direction }: Pick<MoveNodeInput, "target" | "direction">,
) {
  const node = findNode(tree, target);
  if (typeof node === "string") return node;
  const { task, step } = node;
  const siblings: { sortOrder: number; key: string }[] = step
    ? task.steps.filter((s) => s.parentKey === step.parentKey).sort(bySortOrder)
    : tree.tasks.filter((t) => t.stage === task.stage).sort(bySortOrder);
  const moved = swap(
    siblings,
    siblings.indexOf(step ?? task),
    direction,
    (row) => row.sortOrder,
    (row, order) => (row.sortOrder = order),
  );
  return moved ? {} : "INVALID";
}

/** Stored like revision 1's papers: optional fields only when set. */
const paperConfig = (
  fields: PaperFields,
  order: number,
): TreePaper["config"] => ({
  title: fields.title,
  order,
  minimumFiles: fields.minimumFiles,
  ...(fields.group !== null && { group: fields.group }),
  ...(fields.slots.length > 0 && { slots: fields.slots }),
  ...(fields.requiresFreshIssueDate && { requiresFreshIssueDate: true }),
  ...(fields.reuseEarlierEvidence && { reuseEarlierEvidence: true }),
});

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
  found.paper.config = paperConfig(fields, found.paper.config.order);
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

/** A single item writes the task's and the step's text together, keeping both their placeholders. */
export function saveText(
  tree: TemplateTree,
  { target, text }: Pick<SaveTextInput, "target" | "text">,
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
  if (step && (task.stage === "documents" || step.parentKey !== null))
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
