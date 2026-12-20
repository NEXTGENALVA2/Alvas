"use client";

import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { api, withQuery } from "@/lib/api";
import { useStored } from "@/lib/hooks";
import { useAction, useApi } from "@/lib/query";

/** The paper size last used in this browser, shared by every print button. */
const usePrintSize = () => useStored("dk_print", "");

/** Pick a paper size and print one order, or several at once. */
export function PrintButton({ ids, className }: { ids: string[]; className?: string }) {
  const sizes = useApi<{ key: string; label: string }[]>("/orders/meta/print-sizes", { staleTime: Infinity });
  const [size, setSize] = usePrintSize();
  const print = useAction(() => api.openHtml(ids.length === 1 ? withQuery(`/orders/${ids[0]}/invoice`, { size }) : withQuery("/orders/print", { ids: ids.join(","), size })));
  return (
    <span className={className ?? "flex flex-wrap items-center gap-2"}>
      <Select small aria-label="Paper size" className="w-auto max-w-44 flex-1 text-ink" value={size || sizes.data?.[0]?.key || ""} onChange={(e) => setSize(e.target.value)} options={sizes.data?.map((s) => [s.key, s.label])} />
      <Button size="sm" variant="quiet" icon="i-print" busy={print.busy} onClick={() => print.run()}>
        Print
      </Button>
    </span>
  );
}
