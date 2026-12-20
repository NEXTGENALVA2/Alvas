import type { Flag, Permissions, Role } from "@/lib/types";

export interface User {
  userId: string;
  name: string;
  email: string;
  phone: string | null;
  role: Role;
  title: string | null;
  active: boolean;
  /** The owner chose this person's access by hand, instead of the role's default. */
  custom: boolean;
  permissions: Permissions;
  lastSeenAt: string | null;
  since: string;
  isMe: boolean;
  preset: string | null;
}
export interface PermissionMeta {
  modules: { key: string; label: string; group: string; help: string }[];
  flags: { key: Flag; label: string; help: string }[];
  presets: { key: string; label: string; help: string; role: Role; permissions: Permissions }[];
}
