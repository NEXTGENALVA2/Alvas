"use client";

import { Menu, MenuButton } from "@/components/ui/menu";
import { Icon } from "@/components/ui/icon";
import { auth } from "@/lib/auth-store";
import { initials } from "@/lib/format";
import { useSession } from "@/lib/session";

/** The shop being worked on. People who belong to several shops switch here. */
export function WorkspaceCard() {
  const { me, workspace } = useSession();
  const others = me.workspaces.filter((w) => w.id !== workspace.id);
  const card = (
    <>
      <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-input bg-board text-xs font-semibold text-board-type">
        {initials(workspace.name)}
      </span>
      <span className="grid min-w-0 flex-1 text-left text-sm leading-tight font-medium">
        <span className="line-clamp-2">{workspace.name}</span>
        {workspace.place && <span className="truncate text-xs font-normal text-muted">{workspace.place}</span>}
      </span>
    </>
  );
  const look = "flex min-h-12 w-full items-center gap-3 rounded-card bg-cotton p-2 shadow-edge";
  if (!others.length) return <div className={look}>{card}</div>;
  return (
    <Menu
      align="start"
      className="w-full"
      trigger={(p) => (
        <button type="button" className={look} aria-label={`${workspace.name}. Switch shop`} {...p}>
          {card}
          <Icon name="i-swap" size={14} className="text-muted" />
        </button>
      )}
    >
      {() =>
        others.map((w) => (
          <MenuButton
            key={w.id}
            onClick={() => {
              const token = auth.token();
              if (!token) return;
              auth.signIn(token, w.id);
              // A different shop means different everything: start clean.
              // eslint-disable-next-line @next/next/no-location-assign-relative-destination
              window.location.assign("/start");
            }}
          >
            {w.name}
          </MenuButton>
        ))
      }
    </Menu>
  );
}
