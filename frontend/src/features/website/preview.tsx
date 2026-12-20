"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useDebounced } from "@/lib/hooks";
import type { Block, Theme } from "./types";

export type Device = "desktop" | "phone";
/** The page is drawn this wide and shrunk to fit, so it looks as it does on a real screen. */
const WIDTH: Record<Device, number> = { desktop: 1200, phone: 390 };

/** The page as visitors will see it, drawn by the server from the unsaved blocks. */
export function Preview({ siteId, pageId, blocks, theme, selected, device, onSelect, dropping, onDrop, className }: { siteId: string; pageId: string; blocks: Block[]; theme: Theme; selected: string | null; device: Device; onSelect?: (id: string) => void; dropping: boolean; onDrop: () => void; className?: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const scroll = useRef(0);
  const shown = useRef<string | null>(null);
  const choose = useRef(onSelect);
  const [html, setHtml] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const draft = useDebounced(
    useMemo(() => ({ blocks, theme, selectedId: selected }), [blocks, theme, selected]),
    200,
  );

  useEffect(() => {
    choose.current = onSelect;
  });
  useEffect(() => {
    let current = true;
    api
      .text(`/sites/${siteId}/preview`, "POST", { pageId, ...draft })
      .then((page) => {
        if (!current) return;
        setHtml(page);
        setFailed(false);
      })
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [siteId, pageId, draft]);
  useEffect(() => {
    // The frame is sandboxed, so it talks to the editor with messages only.
    const onMessage = (e: MessageEvent<{ type?: string; id?: string; y?: number }>) => {
      if (e.source !== frame.current?.contentWindow) return;
      if (e.data?.type === "dk-select-block" && e.data.id) choose.current?.(e.data.id);
      if (e.data?.type === "dk-scroll") scroll.current = Number(e.data.y) || 0;
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  const measure = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const watch = new ResizeObserver(([entry]) => setBox({ width: entry.contentRect.width, height: entry.contentRect.height }));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const scale = box.width ? Math.min(1, box.width / WIDTH[device]) : 1;
  return (
    <section aria-label="Preview" className={cn("relative min-h-0 min-w-0 bg-paper-3 p-3 lg:p-5", className)}>
      <div ref={measure} className="h-full overflow-hidden">
        {html !== null && box.height > 0 && (
          <div className="mx-auto overflow-hidden rounded-card bg-cotton shadow-lift" style={{ width: Math.min(box.width, WIDTH[device] * scale), height: box.height }}>
            <iframe
              ref={frame}
              title="Website preview"
              sandbox="allow-scripts"
              srcDoc={html}
              className="block origin-top-left border-0"
              style={{ width: WIDTH[device], height: box.height / scale, transform: `scale(${scale})` }}
              onLoad={() => {
                // Back to where the person was; a block just picked from the list is brought into view.
                frame.current?.contentWindow?.postMessage({ type: "dk-scroll", y: scroll.current, block: draft.selectedId !== shown.current ? draft.selectedId : null }, "*");
                shown.current = draft.selectedId;
              }}
            />
          </div>
        )}
      </div>
      {failed && (
        <p role="alert" className="absolute inset-x-5 top-5 rounded-card bg-board px-3 py-2 text-sm text-board-type">
          The preview did not load. It tries again with your next change.
        </p>
      )}
      {dropping && (
        <div
          className="absolute inset-3 grid place-items-center rounded-card border-2 border-dashed border-ink bg-cotton/75 text-sm font-medium lg:inset-5"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            onDrop();
          }}
        >
          Drop it here to add it to the page
        </div>
      )}
    </section>
  );
}
