"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { LogoLink } from "@/components/brand";
import { Button, ButtonLink, IconButton } from "@/components/ui/button";
import { Count } from "@/components/ui/chip";
import { Icon } from "@/components/ui/icon";
import { Menu, MenuLink } from "@/components/ui/menu";
import { Empty, Page } from "@/components/ui/page";
import { cn } from "@/lib/cn";
import { num } from "@/lib/format";
import { allowedNav, homePath, navItem } from "@/lib/nav";
import { useSession } from "@/lib/session";
import { AccountMenu } from "./account-menu";
import { CommandPalette } from "./command-palette";
import { NotificationsMenu } from "./notifications-menu";
import { WorkspaceCard } from "./workspace-card";

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [navOpenOn, setNavOpenOn] = useState<string | null>(null);
  const [palette, setPalette] = useState(false);
  // The drawer belongs to the page it was opened on, so going anywhere closes it.
  const navOpen = navOpenOn === pathname;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
      } else if (e.key === "Escape") setNavOpenOn(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="grid h-dvh grid-cols-[minmax(0,1fr)] lg:grid-cols-[248px_minmax(0,1fr)]">
      <a href="#main" className="absolute top-2 left-4 z-50 -translate-y-20 rounded-input bg-board px-4 py-2 text-board-type focus-visible:translate-y-0">
        Skip to the page
      </a>
      <Sidebar open={navOpen} pathname={pathname} />
      {navOpen && <button type="button" aria-label="Close the menu" className="fixed inset-0 z-30 bg-ink/30 lg:hidden" onClick={() => setNavOpenOn(null)} />}
      <div className="grid min-h-0 min-w-0 grid-rows-[60px_minmax(0,1fr)]">
        <header className="relative z-20 flex items-center gap-2 border-b border-rule bg-paper px-3 lg:gap-3 lg:px-6">
          <IconButton icon="i-menu" size={20} label="Open the menu" aria-controls="sidebar" aria-expanded={navOpen} className="lg:hidden" onClick={() => setNavOpenOn(pathname)} />
          <button
            type="button"
            onClick={() => setPalette(true)}
            className="flex min-h-11 items-center gap-2 rounded-input border border-rule-2 bg-cotton px-3 text-left text-sm text-muted transition-colors hover:border-muted lg:min-h-9.5 lg:w-[min(440px,100%)]"
          >
            <Icon name="i-search" />
            <span className="flex-1 truncate max-lg:sr-only">Search pages, customers, orders</span>
            <kbd className="rounded border border-rule-2 bg-paper px-1 font-mono text-xs max-lg:hidden">Ctrl K</kbd>
          </button>
          <div className="ml-auto flex items-center gap-1 lg:gap-2">
            <CreateMenu />
            <NotificationsMenu />
            <AccountMenu />
          </div>
        </header>
        <main id="main" tabIndex={-1} className="min-h-0 overflow-y-auto focus:outline-none">
          <Guard pathname={pathname}>{children}</Guard>
        </main>
      </div>
      {palette && <CommandPalette onClose={() => setPalette(false)} />}
      <PressFilter />
    </div>
  );
}

function Sidebar({ open, pathname }: { open: boolean; pathname: string }) {
  const { can, workspace } = useSession();
  const current = pathname.split("/")[1];
  const badges: Record<string, number> = { messages: workspace.badges.messages, comments: workspace.badges.comments };
  const { used, limit } = workspace.credits;
  return (
    <aside
      id="sidebar"
      aria-label="Pages"
      className={cn(
        "flex min-h-0 flex-col border-r border-rule bg-paper-2 max-lg:fixed max-lg:inset-y-0 max-lg:left-0 max-lg:z-40 max-lg:w-[min(300px,86vw)] max-lg:transition-[transform,visibility] max-lg:duration-300",
        open ? "max-lg:translate-x-0" : "max-lg:invisible max-lg:-translate-x-full",
      )}
    >
      <div className="grid gap-3 px-3 pt-4 pb-3">
        <LogoLink href={homePath(can)} label="Dakghor, go to your first page" className="px-2" />
        <WorkspaceCard />
      </div>
      <nav className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto px-3 pt-1 pb-4" aria-label="Main">
        {allowedNav(can).map((group) => (
          <div key={group.label} className="grid gap-0.5">
            <div className="px-2 pb-1 text-xs font-medium text-muted">{group.label}</div>
            {group.items.map((item) => (
              <Link
                key={item.key}
                href={`/${item.key}`}
                aria-current={current === item.key ? "page" : undefined}
                className="group flex min-h-11 items-center gap-3 rounded-input px-2 text-sm font-medium text-ink-2 no-underline transition-colors hover:bg-paper-3 hover:text-ink aria-[current=page]:bg-cotton aria-[current=page]:text-ink aria-[current=page]:shadow-edge lg:min-h-9"
              >
                <Icon name={item.icon} className="text-muted group-aria-[current=page]:text-accent-2" />
                <span className="truncate">{item.label}</span>
                {badges[item.key] > 0 && <Count n={badges[item.key]} label={`${badges[item.key]} need attention`} className="ml-auto" />}
              </Link>
            ))}
          </div>
        ))}
      </nav>
      <div className="grid gap-2 border-t border-rule p-4 text-xs text-muted">
        <div className="flex justify-between gap-2">
          <span>AI credits</span>
          <span className="fig text-ink">
            {num(used)} of {num(limit)}
          </span>
        </div>
        <div role="meter" aria-label="AI credits used" aria-valuemin={0} aria-valuemax={limit} aria-valuenow={used} className="h-1.5 overflow-hidden rounded-full bg-paper-3 shadow-groove">
          <span className="block h-full origin-left bg-ink-2" style={{ transform: `scaleX(${Math.min(1, used / Math.max(1, limit))})` }} />
        </div>
      </div>
    </aside>
  );
}

const CREATE: { label: string; href: string; module: string }[] = [
  { label: "Order", href: "/orders?new=1", module: "orders" },
  { label: "Counter sale", href: "/pos", module: "pos" },
  { label: "Product", href: "/inventory/new", module: "products" },
  { label: "Post", href: "/posts/new", module: "posts" },
  { label: "Automation rule", href: "/automation/new", module: "automation" },
  { label: "Channel", href: "/channels", module: "channels" },
  { label: "Team login", href: "/users/new", module: "users" },
];
function CreateMenu() {
  const { can } = useSession();
  const items = CREATE.filter((c) => can(c.module, "edit"));
  if (!items.length) return null;
  return (
    <Menu
      trigger={(p) => (
        <Button size="sm" icon="i-plus" {...p}>
          <span className="max-sm:sr-only">Create</span>
        </Button>
      )}
    >
      {(close) =>
        items.map((c) => (
          <MenuLink key={c.label} href={c.href} onClick={close}>
            {c.label}
          </MenuLink>
        ))
      }
    </Menu>
  );
}

/** Pages this login may not open. The API refuses them too; this only says so kindly. */
function Guard({ pathname, children }: { pathname: string; children: ReactNode }) {
  const { can } = useSession();
  const item = navItem(pathname.split("/")[1]);
  if (!item?.module || can(item.module)) return children;
  return (
    <Page>
      <Empty
        title="You don't have access to this page"
        action={
          <ButtonLink href={homePath(can)} variant="quiet" size="sm">
            Go to your start page
          </ButtonLink>
        }
      >
        The owner decides what each login can open. Ask them if you need it.
      </Empty>
    </Page>
  );
}

/** Uneven ink for the "Booked" stamp (the `stamp` utility). */
function PressFilter() {
  return (
    <svg width="0" height="0" className="absolute" aria-hidden="true">
      <filter id="press" x="-20%" y="-40%" width="140%" height="180%">
        <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" result="n" />
        <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.6 1.25" result="mask" />
        <feComposite in="SourceGraphic" in2="mask" operator="in" result="inked" />
        <feOffset in="SourceAlpha" dx="0.6" dy="0.8" result="off" />
        <feComposite in="off" in2="SourceAlpha" operator="out" result="wall" />
        <feFlood floodColor="oklch(23% 0.012 38)" floodOpacity="0.22" />
        <feComposite in2="wall" operator="in" result="edge" />
        <feMerge>
          <feMergeNode in="edge" />
          <feMergeNode in="inked" />
        </feMerge>
      </filter>
    </svg>
  );
}
