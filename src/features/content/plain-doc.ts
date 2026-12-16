/**
 * A plain-JSON copy of a Tiptap document. ProseMirror builds `node.attrs` with `Object.create(null)`, and React's
 * Server Action serializer sends objects that aren't plain as temporary references ("$T"), which the server then
 * refuses as an invalid body. Copying through JSON gives every object `Object.prototype`.
 */
export function toPlainDoc<T>(doc: T): T {
  return JSON.parse(JSON.stringify(doc)) as T;
}
