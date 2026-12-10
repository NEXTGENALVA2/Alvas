import { z } from "zod";

export const IdParam = z.object({ id: z.string() });
export const PageQuery = z.object({ cursor: z.string().optional(), limit: z.coerce.number().min(1).max(100).default(30) });

export const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
