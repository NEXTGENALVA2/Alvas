"use client";

import { useEffect, useState, type ComponentProps } from "react";
import { useDebounced, useUrlState } from "@/lib/hooks";
import { SearchInput } from "./form";

/** A search box that keeps what was typed in the address (`?q=`), a moment after the person stops typing. */
export function UrlSearch({ param = "q", ...rest }: { param?: string } & Omit<ComponentProps<typeof SearchInput>, "value" | "onChange">) {
  const { get, set } = useUrlState();
  const current = get(param);
  const [text, setText] = useState(current);
  const settled = useDebounced(text.trim(), 300);
  useEffect(() => {
    if (settled !== current) set({ [param]: settled });
    // Only when the typing settles, not when the address changes for another reason.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled]);
  return <SearchInput value={text} onChange={(e) => setText(e.target.value)} {...rest} />;
}
