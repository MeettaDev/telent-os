/* eslint-disable @next/next/no-img-element -- signed Stream links, not optimizable by next/image */
import { cn } from "@/lib/utils";

export type GridImage = { id: string; uri: string; thumbUri: string };

type Props = {
  /** 1 to 5 images; extra ones are ignored. */
  images: GridImage[];
  onOpen: (index: number) => void;
  /** A thumbnail failed to load (expired link): ux refreshes links once. */
  onImageError?: (index: number) => void;
  /** Label per image, e.g. "Photo 2 of 3". */
  getLabel?: (index: number, total: number) => string;
};

// Images per row: 1 fills; 2 side by side; 3 = 1 + 2; 4 = 2 + 2; 5 = 2 + 3.
const ROWS: Record<number, number[]> = {
  1: [1],
  2: [2],
  3: [1, 2],
  4: [2, 2],
  5: [2, 3],
};

export function ImageGrid({ images, onOpen, onImageError, getLabel }: Props) {
  const shown = images.slice(0, 5);
  const rows = ROWS[shown.length];
  if (!rows) return null;
  return (
    <div className="flex w-64 max-w-[65vw] flex-col gap-1 overflow-hidden rounded-xl sm:w-72">
      {rows.map((count, rowIndex) => {
        const start = rows.slice(0, rowIndex).reduce((a, b) => a + b, 0);
        return (
          <div key={rowIndex} className="flex gap-1">
            {shown.slice(start, start + count).map((image, i) => (
              <button
                key={image.id}
                type="button"
                onClick={() => onOpen(start + i)}
                aria-label={getLabel?.(start + i, shown.length)}
                className={cn(
                  "relative min-h-11 min-w-0 flex-1 cursor-pointer overflow-hidden bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                  shown.length === 1
                    ? "aspect-4/3"
                    : count === 1
                      ? "aspect-5/3"
                      : "aspect-square",
                )}
              >
                <img
                  src={image.thumbUri}
                  alt=""
                  loading="lazy"
                  onError={() => onImageError?.(start + i)}
                  className="absolute inset-0 size-full object-cover"
                />
              </button>
            ))}
          </div>
        );
      })}
    </div>
  );
}
