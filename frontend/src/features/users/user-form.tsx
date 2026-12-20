"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, ButtonLink, TextButton } from "@/components/ui/button";
import { Check, FieldRow, Form, Segmented, TextField } from "@/components/ui/form";
import { Actions, Modal } from "@/components/ui/modal";
import { Facts, Overline } from "@/components/ui/page";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { dayYear } from "@/lib/format";
import { useAction } from "@/lib/query";
import { useSession } from "@/lib/session";
import type { Level, Permissions } from "@/lib/types";
import type { PermissionMeta, User } from "./types";
import { UserMore } from "./users-screen";

const LEVELS = [
  ["none", "Hidden"],
  ["view", "View"],
  ["edit", "Full"],
] as const satisfies readonly (readonly [Level, string])[];

/** Letters and digits that can't be mixed up when read out loud. */
const makePassword = () => {
  const letters = "abcdefghjkmnpqrstuvwxyz23456789";
  return Array.from(crypto.getRandomValues(new Uint32Array(12)), (n) => letters[n % letters.length]).join("");
};

interface Made {
  name: string;
  email: string;
  password: string | null;
  userId: string;
}

/** Add a login, or change what someone may open. */
export function UserForm({ user: u, meta }: { user?: User; meta: PermissionMeta }) {
  const router = useRouter();
  const { can, workspace } = useSession();
  const isOwner = workspace.role === "OWNER";
  const locked = !can("users", "manage") || (u !== undefined && (u.role === "OWNER" || u.isMe || (u.role === "ADMIN" && !isOwner)));
  const care = meta.presets.find((p) => p.key === "care") ?? meta.presets[0];
  const [preset, setPreset] = useState<string | null>(u ? u.preset : care.key);
  const [access, setAccess] = useState<Permissions>(u?.permissions ?? care.permissions);
  const [password, setPassword] = useState("");
  const [made, setMade] = useState<Made | null>(null);
  const groups = [...new Set(meta.modules.map((m) => m.group))];
  const change = (next: Permissions) => {
    setAccess(next);
    setPreset(null);
  };
  const rights = () => (preset ? { preset } : { permissions: access });
  const save = useAction(
    async (v: Record<string, string>) => {
      if (u) return api.patch(`/users/${u.userId}`, { title: v.title || null, ...rights() });
      const r = await api.post<User & { existing?: boolean }>("/users", { name: v.name, email: v.email, phone: v.phone || undefined, title: v.title || undefined, password, ...rights() });
      setMade({ name: r.name, email: r.email, userId: r.userId, password: r.existing ? null : password });
    },
    { refresh: ["users", "workspace"], done: u && `${u.name}'s access saved. It applies on their next click.` },
  );

  return (
    <>
      <Form className="gap-4" onSubmit={(v) => save.run(v)}>
        <h2 className="text-xl">{u ? u.name : "Add a user"}</h2>
        {locked && u && <p className="text-sm text-muted">{u.role === "OWNER" ? "The owner always has full access." : u.isMe ? "You can't change your own access. Ask the owner." : "Only the owner can change this person."}</p>}
        <fieldset disabled={locked} className="grid gap-4">
          {u ? (
            <>
              <TextField label="Job title" name="title" maxLength={60} defaultValue={u.title ?? ""} />
              <p className="text-sm wrap-anywhere text-muted">
                {u.email}
                {u.phone && ` · ${u.phone}`} · since {dayYear(u.since)}
              </p>
            </>
          ) : (
            <>
              <FieldRow>
                <TextField label="Name" name="name" required minLength={2} maxLength={80} />
                <TextField label="Job title" name="title" maxLength={60} placeholder="Customer care" />
              </FieldRow>
              <FieldRow>
                <TextField label="Email (to sign in)" name="email" type="email" required autoComplete="off" />
                <TextField label="Phone" name="phone" inputMode="tel" maxLength={20} />
              </FieldRow>
              <TextField
                label="Password"
                required
                minLength={8}
                maxLength={100}
                autoComplete="new-password"
                inputClassName="fig"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                help={
                  <>
                    Give it to them in person. It isn&apos;t shown here again. <TextButton onClick={() => setPassword(makePassword())}>Make one</TextButton>
                  </>
                }
              />
            </>
          )}
          {!locked && (
            <div className="grid gap-2">
              <Overline>Start from</Overline>
              <div className="grid grid-cols-2 gap-2">
                {meta.presets.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    aria-pressed={preset === p.key}
                    disabled={p.role === "ADMIN" && !isOwner}
                    title={p.role === "ADMIN" && !isOwner ? "Only the owner can give admin access" : undefined}
                    className={cn("grid content-start gap-0.5 rounded-card border border-rule-2 bg-cotton p-3 text-left text-sm transition-colors hover:border-ink-2 disabled:opacity-50", preset === p.key && "border-ink shadow-stock")}
                    onClick={() => {
                      setPreset(p.key);
                      setAccess(p.permissions);
                    }}
                  >
                    <strong className="font-semibold">{p.label}</strong>
                    <span className="text-xs text-muted">{p.help}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {groups.map((g) => (
            <div key={g} className="grid gap-1">
              <Overline>{g}</Overline>
              {meta.modules
                .filter((m) => m.group === g)
                .map((m) => (
                  <div key={m.key} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-rule py-2">
                    <div className="min-w-0 flex-[1_1_11rem]">
                      <p className="text-sm font-medium">{m.label}</p>
                      <p className="text-xs text-muted">{m.help}</p>
                    </div>
                    <Segmented small label={m.label} value={access.modules[m.key] ?? "none"} options={LEVELS} disabled={locked} onChange={(level) => change({ ...access, modules: { ...access.modules, [m.key]: level } })} />
                  </div>
                ))}
            </div>
          ))}
          <div className="grid gap-2">
            <Overline>Also</Overline>
            {meta.flags.map((f) => (
              <Check key={f.key} checked={Boolean(access.flags[f.key])} help={f.help} onChange={(e) => change({ ...access, flags: { ...access.flags, [f.key]: e.target.checked } })}>
                {f.label}
              </Check>
            ))}
          </div>
        </fieldset>
        {!locked && (
          <Actions>
            <Button type="submit" busy={save.busy}>
              {u ? "Save access" : "Add user"}
            </Button>
            {!u && (
              <ButtonLink variant="plain" href="/users" scroll={false}>
                Cancel
              </ButtonLink>
            )}
          </Actions>
        )}
      </Form>
      {u && !locked && <UserMore user={u} />}
      {made && (
        <SignInDetails
          made={made}
          onClose={() => {
            setMade(null);
            router.replace(`/users/${made.userId}`, { scroll: false });
          }}
        />
      )}
    </>
  );
}

function SignInDetails({ made, onClose }: { made: Made; onClose: () => void }) {
  const address = `${window.location.origin}/login`;
  return (
    <Modal title={`${made.name} can sign in now`} size="sm" onClose={onClose}>
      <p className="text-sm">Give them these details:</p>
      <Facts
        items={[
          ["Address", <span key="a" className="fig">{address}</span>],
          ["Email", <span key="e" className="fig">{made.email}</span>],
          ["Password", made.password ? <span key="p" className="fig">{made.password}</span> : "Their existing password"],
        ]}
      />
      <Actions>
        <Button variant="quiet" icon="i-copy" onClick={() => void navigator.clipboard.writeText([address, made.email, made.password].filter(Boolean).join("\n")).then(() => toast("Copied."))}>
          Copy
        </Button>
      </Actions>
    </Modal>
  );
}
