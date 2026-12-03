import { attachmentRules } from "./attachment-rules";

/** The file picker's `accept` value: every extension the rules allow. */
export const acceptedExtensions = [...Object.keys(attachmentRules.image.types), ...Object.keys(attachmentRules.file.types)]
  .map((ext) => `.${ext}`)
  .join(",");
