type Json = string | number | boolean | null | readonly Json[] | Tree;
type Tree = { [key: string]: Json };

const isTree = (value: Json): value is Tree =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function addInto(target: Tree, source: Tree, path: string) {
  for (const [key, value] of Object.entries(source)) {
    const here = path ? `${path}.${key}` : key;
    const existing = target[key];
    if (existing === undefined) target[key] = structuredClone(value);
    else if (isTree(existing) && isTree(value)) addInto(existing, value, here);
    else throw new Error(`i18n key defined twice: ${here}`);
  }
}

/**
 * The base dictionary plus the area files (09 goals, 10 application, 11 visa, 12 arrival), key paths unchanged.
 * A key defined in two files throws. The result is typed as the intersection of all files.
 */
export function mergeAreas<B extends Tree, A extends Tree, C extends Tree, D extends Tree, E extends Tree>(
  base: B,
  a: A,
  b: C,
  c: D,
  d: E,
): B & A & C & D & E;
export function mergeAreas(base: Tree, ...areas: Tree[]): Tree {
  const result = structuredClone(base);
  for (const area of areas) addInto(result, area, "");
  return result;
}
