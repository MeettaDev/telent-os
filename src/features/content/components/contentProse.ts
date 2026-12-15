/** Classes for the Tiptap editing surface (`editorProps.attributes.class`) and the toolbar, so ContentBodyEditor only wires behaviour. */
export const contentProseClass =
  "min-h-64 px-3 py-2 text-sm leading-relaxed outline-none [&_a]:text-primary-hover [&_a]:underline [&_h2]:mt-4 [&_h2]:mb-2 [&_h2]:text-lg [&_h2]:font-semibold [&_img]:my-3 [&_img]:h-auto [&_img]:max-w-full [&_img]:rounded-lg [&_p]:my-2 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:ps-5 [&_li]:my-0.5";

export const contentEditorFrameClass =
  "overflow-hidden rounded-lg border border-input bg-background focus-within:ring-2 focus-within:ring-ring aria-invalid:border-destructive";

export const contentToolbarClass =
  "flex flex-wrap items-center gap-1 border-b bg-muted/40 p-1.5";

/** Toolbar button: pass `active` for the pressed look. */
export const contentToolbarButtonClass = (active: boolean) =>
  `inline-flex h-8 min-w-8 items-center justify-center rounded-md px-2 text-sm font-semibold hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 ${
    active ? "bg-primary-tint text-primary-hover" : "text-foreground"
  }`;
