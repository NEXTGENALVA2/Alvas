"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/cn";
import { duration, money } from "@/lib/format";
import { useNow } from "@/lib/hooks";
import { useSocketEvent } from "@/lib/realtime";
import { useSession } from "@/lib/session";
import type { Call } from "@/lib/types";
import { answerCall, declineCall, hangUp, onCallUpdated, onIncoming, setupPhone, toggleMute, usePhone, type ActiveCall } from "./phone";

/** The incoming-call banner and the call in progress, on top of every page. */
export function PhoneDock() {
  const { can, me } = useSession();
  const router = useRouter();
  const { ringing, active, setup } = usePhone();
  const answers = can("calls", "edit");

  useEffect(() => {
    if (!answers) return;
    // Not needed for the first paint: get the line ready once the page has settled.
    const id = setTimeout(() => void setupPhone().catch(() => undefined), 1500);
    return () => clearTimeout(id);
  }, [answers]);
  useSocketEvent<Call>("call.incoming", (c) => {
    if (answers) onIncoming(c);
  });
  useSocketEvent<Call>("call.updated", (c) => onCallUpdated(c, me.id));

  if (!ringing && !active) return null;
  return (
    <div className="pointer-events-none fixed inset-x-4 bottom-4 z-50 grid justify-items-center gap-2 *:pointer-events-auto lg:bottom-6">
      {ringing && (
        <section role="alertdialog" aria-label="Incoming call" className="flex w-full max-w-lg animate-arrive flex-wrap items-center gap-4 rounded-card bg-cotton p-4 shadow-modal">
          <span className="grid size-11 animate-pulse place-items-center rounded-full bg-success text-white">
            <Icon name="i-phone" size={20} />
          </span>
          <div className="grid min-w-0 flex-1 text-sm">
            <span className="text-xs text-muted">Incoming call</span>
            <strong className="truncate text-base font-semibold">{ringing.contact?.name ?? ringing.from}</strong>
            <span className="fig">{ringing.from}</span>
            <span className="text-xs text-muted">
              {ringing.contact ? `Spent ${money(ringing.contact.lifetimePaisa)}${ringing.recentOrders?.length ? `, last order #${ringing.recentOrders[0].number}` : ""}` : "New number"}
            </span>
          </div>
          <div className="flex gap-2">
            <Button
              size="sm"
              className="border-success bg-success hover:bg-success/90"
              onClick={() => {
                const id = answerCall();
                if (id) router.push(`/calls/${id}`);
              }}
            >
              Answer
            </Button>
            <Button size="sm" variant="quiet" onClick={declineCall}>
              Decline
            </Button>
          </div>
        </section>
      )}
      {active && <OnCall call={active} demo={setup?.softphone === "demo"} />}
    </div>
  );
}

function OnCall({ call, demo }: { call: ActiveCall; demo: boolean }) {
  const now = useNow(500, call.live);
  const seconds = call.answeredAt ? Math.max(0, Math.floor((now - call.answeredAt) / 1000)) : 0;
  return (
    <section aria-label="Call in progress" className="flex w-full max-w-lg flex-wrap items-center gap-3 rounded-card bg-board p-3 pl-4 text-board-type shadow-modal">
      <span className={cn("size-2.5 rounded-full", call.live ? "animate-pulse bg-[oklch(72%_0.17_150)]" : "bg-board-type/40")} />
      <div className="grid min-w-0 flex-1 text-sm">
        <strong className="truncate font-medium">{call.name || call.number}</strong>
        <span className="fig text-xs opacity-75">
          {call.live ? duration(seconds) : call.direction === "OUT" ? "Calling…" : "Connecting…"}
          {demo && " · demo line"}
        </span>
      </div>
      {!demo && (
        <Button size="sm" variant="board" onClick={toggleMute}>
          {call.muted ? "Unmute" : "Mute"}
        </Button>
      )}
      <ButtonLink size="sm" variant="board" href={`/calls/${call.id}`}>
        Notes
      </ButtonLink>
      <Button size="sm" className="border-error bg-error hover:bg-error/90" onClick={() => void hangUp()}>
        Hang up
      </Button>
    </section>
  );
}
