import type { Control, UseFormRegister } from "react-hook-form";
import type {
  ContentFieldKey,
  ContentFields,
  ContentFieldsInput,
} from "../../schemas";

/** What every section of the edit card gets from ContentEditor (which owns the form and its behaviour). */
export type SectionProps = {
  control: Control<ContentFieldsInput, unknown, ContentFields>;
  register: UseFormRegister<ContentFieldsInput>;
  prefix: string;
  message: (key: ContentFieldKey) => string | undefined;
  aria: (key: ContentFieldKey) => {
    id: string;
    "aria-invalid": boolean;
    "aria-describedby": string | undefined;
  };
  /** Read-only status or a write in flight. */
  disabled: boolean;
};

export const compactInput = "h-8 rounded-lg px-3 text-sm";
