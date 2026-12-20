"use client";

import { createContext, use, useEffect, useRef, useState, type ReactNode } from "react";
import { io, type Socket } from "socket.io-client";
import { API_BASE } from "./config";
import { auth } from "./auth-store";
import { useCache } from "./query";
import { toast } from "@/components/ui/toast";

/** Which cached requests a server event makes out of date (the first part of their API path). */
const STALE: Record<string, string[]> = {
  "message.created": ["conversations", "workspace"],
  "message.updated": ["conversations"],
  "conversation.updated": ["conversations", "workspace"],
  "comment.created": ["comments", "workspace"],
  "comment.updated": ["comments", "workspace"],
  "order.updated": ["orders", "conversations", "dashboard", "refunds", "exchanges", "products"],
  "lead.updated": ["leads"],
  "notification.created": ["notifications", "workspace"],
  "call.incoming": ["calls"],
  "call.updated": ["calls"],
  "post.updated": ["posts"],
  "automation.ran": ["automation"],
};

const SocketContext = createContext<Socket | null>(null);

/** One live connection for the whole app. Events refresh the lists they touch, a moment later so bursts count once. */
export function RealtimeProvider({ workspaceId, children }: { workspaceId: string; children: ReactNode }) {
  const [socket, setSocket] = useState<Socket | null>(null);
  const cache = useCache();
  const refresh = useRef(cache.refresh);
  useEffect(() => {
    refresh.current = cache.refresh;
  });

  useEffect(() => {
    // A function, so a reconnect after the token was renewed sends the new one.
    const s = io(API_BASE, { auth: (cb) => cb({ token: auth.token(), workspaceId }) });
    const due = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = (roots: string[]) => {
      roots.forEach((r) => due.add(r));
      clearTimeout(timer);
      timer = setTimeout(() => {
        void refresh.current(...due);
        due.clear();
      }, 300);
    };
    for (const [event, roots] of Object.entries(STALE)) s.on(event, () => soon(roots));
    s.on("ai.replied", (p: { latencyMs: number }) => toast(`AI replied in ${(p.latencyMs / 1000).toFixed(1)} s.`));
    // Anything missed while the connection was down.
    s.io.on("reconnect", () => soon([...new Set(Object.values(STALE).flat())]));
    s.on("connect", () => setSocket(s));
    return () => {
      clearTimeout(timer);
      s.disconnect();
      setSocket(null);
    };
  }, [workspaceId]);

  return <SocketContext value={socket}>{children}</SocketContext>;
}

/** Listen to one server event while this component is on screen. */
export function useSocketEvent<T>(event: string, handler: (payload: T) => void) {
  const socket = use(SocketContext);
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });
  useEffect(() => {
    if (!socket) return;
    const on = (payload: T) => latest.current(payload);
    socket.on(event, on as never);
    return () => {
      socket.off(event, on as never);
    };
  }, [socket, event]);
}
