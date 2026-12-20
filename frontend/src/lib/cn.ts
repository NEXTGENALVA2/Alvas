import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Teach tailwind-merge the names this design system adds, so a later class wins over an earlier one.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ["2xs"],
      radius: ["chip", "input", "card", "panel", "bubble"],
      shadow: ["edge", "cast", "stock", "lift", "groove", "modal"],
    },
  },
});

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));
