"use client";

import { useState } from "react";
import { Smile } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

const emojis = [
  "😀", "😊", "😂", "😍", "🥰", "😎", "🤔", "😢",
  "😮", "🙏", "👍", "👏", "🙌", "💪", "🎉", "❤️",
  "✅", "📄", "📅", "🎓", "✈️", "🏫", "📚", "⭐",
];

type Props = { label: string; pickerLabel: string; onPick: (emoji: string) => void; disabled?: boolean };

/** A small emoji grid; Escape or a pick closes it and returns focus to the button. */
export function EmojiPicker({ label, pickerLabel, onPick, disabled }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" size="icon" variant="ghost" className="size-10 shrink-0 rounded-full text-muted-foreground max-sm:hidden [&_svg]:size-5" aria-label={label} disabled={disabled}>
          <Smile aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" side="top" className="w-64 pointer-coarse:w-80" aria-label={pickerLabel}>
        <div className="grid grid-cols-8 gap-1 pointer-coarse:grid-cols-6">
          {emojis.map((emoji) => (
            <button
              key={emoji}
              type="button"
              aria-label={emoji}
              className="flex size-7 pointer-coarse:size-11 cursor-pointer items-center justify-center rounded-md text-lg hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => {
                onPick(emoji);
                setOpen(false);
              }}
            >
              {emoji}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
