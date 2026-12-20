"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/chip";
import { TextField } from "@/components/ui/form";
import { Menu, MenuButton, MenuLink } from "@/components/ui/menu";
import { Actions, Modal } from "@/components/ui/modal";
import { api } from "@/lib/api";
import { auth } from "@/lib/auth-store";
import { useAction } from "@/lib/query";
import { useSession } from "@/lib/session";

const ROLE = { OWNER: "Owner", ADMIN: "Admin", AGENT: "Team member", VIEWER: "View only" };

export function AccountMenu() {
  const { me, workspace, can } = useSession();
  const router = useRouter();
  const client = useQueryClient();
  const [password, setPassword] = useState(false);
  const signOut = async () => {
    await api.post("/auth/logout").catch(() => undefined);
    router.replace("/login");
    auth.clear();
    client.clear();
  };
  return (
    <>
      <Menu
        className="w-64"
        trigger={(p) => (
          <button type="button" aria-label={`Your account, ${me.name}`} className="grid size-11 place-items-center rounded-full lg:size-9" {...p}>
            <Avatar name={me.name} size="sm" />
          </button>
        )}
      >
        {(close) => (
          <>
            <div className="mb-1 grid border-b border-rule px-3 pt-2 pb-3 text-sm">
              <strong className="font-medium">{me.name}</strong>
              <span className="truncate text-xs text-muted">{me.email}</span>
              <span className="text-xs text-muted">
                {ROLE[workspace.role]} at {workspace.name}
              </span>
            </div>
            {can("users", "edit") && (
              <MenuButton
                onClick={() => {
                  close();
                  setPassword(true);
                }}
              >
                Change password
              </MenuButton>
            )}
            {can("users") && (
              <MenuLink href="/users" onClick={close}>
                Users and permissions
              </MenuLink>
            )}
            <MenuLink href="/">Dakghor home page</MenuLink>
            <MenuButton onClick={() => void signOut()}>Sign out</MenuButton>
          </>
        )}
      </Menu>
      {password && <PasswordDialog userId={me.id} onClose={() => setPassword(false)} />}
    </>
  );
}

function PasswordDialog({ userId, onClose }: { userId: string; onClose: () => void }) {
  const save = useAction((password: string) => api.post(`/users/${userId}/password`, { password }), { done: "Password changed. Other devices are signed out." });
  return (
    <Modal title="Change your password" size="sm" onClose={onClose}>
      <form
        className="grid gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await save.run(String(new FormData(e.currentTarget).get("password")))) onClose();
        }}
      >
        <TextField label="New password" name="password" type="password" minLength={8} required autoFocus autoComplete="new-password" help="At least 8 characters." />
        <Actions>
          <Button type="submit" busy={save.busy}>
            Change password
          </Button>
        </Actions>
      </form>
    </Modal>
  );
}
