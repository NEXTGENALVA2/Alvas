"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Avatar, Chip } from "@/components/ui/chip";
import { askText, confirmAction } from "@/components/ui/confirm";
import { Form, Input, SelectField, TextField } from "@/components/ui/form";
import { Loaded } from "@/components/ui/loaded";
import { Actions, Modal } from "@/components/ui/modal";
import { Empty, Facts, Note, Page, PageHead, SectionHead } from "@/components/ui/page";
import { Split } from "@/components/ui/split";
import { Table, Td, Tr } from "@/components/ui/table";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago, dayYear, titleCase } from "@/lib/format";
import { useAction, useApi } from "@/lib/query";
import { useSession } from "@/lib/session";
import type { Members, Permissions } from "@/lib/types";
import { UserForm } from "./user-form";
import type { PermissionMeta, User } from "./types";

/** Everyone with a login, and what each may open (/users/<id>, /users/new). */
export function UsersScreen() {
  const { id } = useParams<{ id?: string }>();
  const { can, workspace } = useSession();
  const editable = can("users", "manage");
  const users = useApi<User[]>("/users");
  const meta = useApi<PermissionMeta>("/users/permissions/meta", { staleTime: Infinity });
  const [inviting, setInviting] = useState(false);
  return (
    <Page wide>
      <Split
        wide
        open={Boolean(id)}
        back="/users"
        label="User"
        top={
          <PageHead
            title="Users and permissions"
            actions={
              editable && (
                <>
                  <ButtonLink size="sm" icon="i-plus" href="/users/new" scroll={false}>
                    Add a user
                  </ButtonLink>
                  <Button size="sm" variant="quiet" icon="i-link" onClick={() => setInviting(true)}>
                    Invite by link
                  </Button>
                </>
              )
            }
          >
            Give each person their own login and decide what they can see and do: customer care only answers chats, a content poster only makes posts, a manager runs the shop.
          </PageHead>
        }
        list={
          <Loaded query={users}>
            {(list) => (
              <div className="grid gap-6">
                <Table head={["Person", "Access", { label: "Last active", className: "max-lg:hidden" }]} caption="People with a login">
                  {list.map((u) => (
                    <Tr key={u.userId} href={`/users/${u.userId}`} selected={u.userId === id} className={cn(!u.active && "opacity-60")}>
                      <Td>
                        <span className="flex items-center gap-3">
                          <Avatar name={u.name} size="sm" />
                          <span className="min-w-0">
                            <Link href={`/users/${u.userId}`} scroll={false}>
                              {u.name}
                            </Link>
                            {u.isMe && <span className="text-muted"> (you)</span>}
                            <span className="block truncate text-xs text-muted">{u.title || u.email}</span>
                          </span>
                        </span>
                      </Td>
                      <Td>
                        <span className="flex flex-wrap gap-1 max-lg:justify-end">
                          <Chip tone={u.role === "OWNER" ? "ink" : "line"}>{accessName(u, meta.data)}</Chip>
                          {!u.active && <Chip tone="warn">Paused</Chip>}
                        </span>
                        <span className="mt-0.5 block text-xs text-muted max-lg:hidden">{meta.data && summary(u.permissions, meta.data)}</span>
                      </Td>
                      <Td muted wideOnly>
                        {u.lastSeenAt ? ago(u.lastSeenAt) : "Never"}
                      </Td>
                    </Tr>
                  ))}
                </Table>
                {editable && <PendingInvites />}
              </div>
            )}
          </Loaded>
        }
        panel={
          <Loaded query={users}>
            {(list) => (
              <Loaded query={meta}>
                {(m) => {
                  if (id === "new" && editable) return <UserForm key="new" meta={m} />;
                  const user = list.find((u) => u.userId === id);
                  if (user) return <UserForm key={`${user.userId}-${JSON.stringify(user.permissions)}`} user={user} meta={m} />;
                  return (
                    <div className="grid gap-2">
                      <Empty title="Pick a person">Change what they can open, pause their login, or set a new password.</Empty>
                      <Facts
                        items={[
                          ["Hidden", "The page is gone from their menu and the server refuses it"],
                          ["View", "They can open and read it"],
                          ["Full", "They can also add, change, send and publish"],
                        ]}
                      />
                    </div>
                  );
                }}
              </Loaded>
            )}
          </Loaded>
        }
      />
      {inviting && <InviteDialog owner={workspace.role === "OWNER"} onClose={() => setInviting(false)} />}
    </Page>
  );
}

function accessName(u: User, meta?: PermissionMeta) {
  if (u.role === "OWNER") return "Owner";
  return meta?.presets.find((p) => p.key === u.preset)?.label ?? (u.custom ? "Custom" : titleCase(u.role));
}

function summary(p: Permissions, meta: PermissionMeta) {
  const full = meta.modules.filter((m) => p.modules[m.key] === "edit");
  const view = meta.modules.filter((m) => p.modules[m.key] === "view");
  if (full.length === meta.modules.length) return "Everything";
  const names = (xs: typeof full) => xs.slice(0, 3).map((m) => m.label.split(" ")[0]).join(", ") + (xs.length > 3 ? ` +${xs.length - 3}` : "");
  return [full.length && `Full: ${names(full)}`, view.length && `View: ${names(view)}`].filter(Boolean).join(" · ") || "Nothing";
}

function PendingInvites() {
  const { data } = useApi<Members>("/workspace/members");
  if (!data?.invites.length) return null;
  return (
    <section className="grid gap-2">
      <SectionHead title="Waiting to join" />
      <ul className="grid gap-1 text-sm">
        {data.invites.map((i) => (
          <li key={i.id} className="flex flex-wrap justify-between gap-2 border-b border-rule py-2">
            <span>
              {i.email} <Chip>{titleCase(i.role)}</Chip>
            </span>
            <span className="text-muted">link works until {dayYear(i.expiresAt)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** For people who should choose their own password: they sign up with this link. */
function InviteDialog({ owner, onClose }: { owner: boolean; onClose: () => void }) {
  const [link, setLink] = useState<{ email: string; link: string; emailed: boolean } | null>(null);
  const invite = useAction((v: Record<string, string>) => api.post<{ email: string; link: string; emailed: boolean }>("/workspace/invites", { email: v.email, role: v.role }), { refresh: ["workspace"] });
  return (
    <Modal title="Invite by link" size="sm" onClose={onClose}>
      {link ? (
        <>
          <p className="text-sm">{link.emailed ? `We emailed this link to ${link.email}. You can also send it yourself.` : `Send this link to ${link.email}.`} They choose their own password. It works for 7 days.</p>
          <Input readOnly aria-label="Invite link" value={link.link} onFocus={(e) => e.target.select()} className="fig text-xs" />
          <Actions>
            <Button icon="i-copy" onClick={() => void navigator.clipboard.writeText(link.link).then(() => toast("Copied."))}>
              Copy the link
            </Button>
          </Actions>
        </>
      ) : (
        <Form
          onSubmit={async (v) => {
            const r = await invite.run(v);
            if (r) setLink(r);
          }}
        >
          <Note>They sign up with this email address and join your shop. You can narrow what they may open afterwards.</Note>
          <TextField label="Their email" name="email" type="email" required autoFocus />
          <SelectField
            label="Start with"
            name="role"
            options={[
              ["AGENT", "Agent: chats, comments, orders, counter"],
              ["VIEWER", "Viewer: can look, not change"],
              ...(owner ? ([["ADMIN", "Admin: everything except ownership"]] as const) : []),
            ]}
          />
          <Actions>
            <Button type="submit" busy={invite.busy}>
              Make the link
            </Button>
          </Actions>
        </Form>
      )}
    </Modal>
  );
}

/** Pause, new password, back to default, remove. */
export function UserMore({ user: u }: { user: User }) {
  const router = useRouter();
  const { flag } = useSession();
  const change = useAction((body: object, _said: string) => api.patch(`/users/${u.userId}`, body), { refresh: ["users"], done: (_r, _b, said) => said });
  const password = useAction((value: string) => api.post(`/users/${u.userId}/password`, { password: value }), { done: "Password changed. They are signed out everywhere." });
  const remove = useAction(() => api.del(`/users/${u.userId}`), { refresh: ["users", "workspace", "conversations"], done: `${u.name} removed.` });
  return (
    <div className="flex flex-wrap gap-2 border-t border-rule-2 pt-4">
      <Button size="sm" variant="quiet" busy={change.busy} onClick={() => change.run({ active: !u.active }, u.active ? `${u.name}'s login is paused.` : `${u.name} can sign in again.`)}>
        {u.active ? "Pause this login" : "Let them sign in again"}
      </Button>
      <Button
        size="sm"
        variant="quiet"
        busy={password.busy}
        onClick={async () => {
          const value = await askText(`New password for ${u.name}`, "New password", { body: "At least 8 characters. They are signed out everywhere and use the new one next time.", action: "Set password" });
          if (value) void password.run(value);
        }}
      >
        Set a new password
      </Button>
      {u.custom && (
        <Button size="sm" variant="plain" busy={change.busy} onClick={() => change.run({ permissions: null }, "Back to the role's default access.")}>
          Back to the role&apos;s default access
        </Button>
      )}
      {flag("delete") && (
        <Button
          size="sm"
          variant="danger"
          busy={remove.busy}
          onClick={async () => {
            if (!(await confirmAction(`Remove ${u.name}?`, { body: "They can't sign in to this business any more. Their chats become unassigned.", action: "Remove", danger: true }))) return;
            if ((await remove.run()) !== undefined) router.replace("/users", { scroll: false });
          }}
        >
          Remove from the business
        </Button>
      )}
    </div>
  );
}
