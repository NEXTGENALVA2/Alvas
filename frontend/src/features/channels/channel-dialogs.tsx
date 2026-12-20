"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Check, Form, SelectField, TextField } from "@/components/ui/form";
import { Icon } from "@/components/ui/icon";
import { Actions, Modal } from "@/components/ui/modal";
import { Note } from "@/components/ui/page";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { API_BASE } from "@/lib/config";
import { useAction, useApi } from "@/lib/query";
import type { Channel, Platform, PlatformField } from "@/lib/types";
import { PlatformIcon } from "./platforms";

const embedCode = (key: string) => `<script src="${API_BASE}/widget.js" data-key="${key}" async></script>`;

/** The line that puts the chat button on a website. */
function EmbedCode({ publicKey }: { publicKey: string }) {
  const code = embedCode(publicKey);
  return (
    <div className="grid gap-2">
      <p className="text-sm">Paste this into the website, just before the closing body tag:</p>
      <pre className="overflow-x-auto rounded-input bg-board p-3 font-mono text-xs text-board-type">{code}</pre>
      <Button size="sm" variant="quiet" icon="i-copy" className="justify-self-start" onClick={() => void navigator.clipboard.writeText(code).then(() => toast("Copied."))}>
        Copy
      </Button>
    </div>
  );
}

export function AddChannelDialog({ platform: p, live, refresh, onSignIn, onClose }: { platform: Platform; live: boolean; refresh: string[]; onSignIn: () => void; onClose: () => void }) {
  const oneClick = Boolean(p.oauth?.ready);
  const pastes = p.connect === "fields";
  const [demo, setDemo] = useState(pastes && !live && !oneClick);
  const [wrong, setWrong] = useState<string | null>(null);
  const [widget, setWidget] = useState<Channel | null>(null);
  const add = useAction(
    (v: Record<string, string>) => {
      if (p.connect === "telegram") return api.post<Channel>("/channels/telegram", { botToken: v.botToken });
      if (p.connect === "web") return api.post<Channel>("/channels/web", { name: v.name });
      return api.post<Channel>("/channels/connect", { type: p.type, fields: Object.fromEntries(Object.entries(v).filter(([, x]) => x)), demo });
    },
    { refresh, done: `${p.label} connected.` },
  );
  if (widget?.publicKey) {
    return (
      <Modal title={`${widget.name} is ready`} size="sm" onClose={onClose}>
        <EmbedCode publicKey={widget.publicKey} />
      </Modal>
    );
  }
  return (
    <Modal title={`Add ${p.account}`} size="sm" onClose={onClose}>
      {pastes && oneClick && (
        <div className="grid gap-2 rounded-card bg-paper-2 p-3">
          <Button onClick={onSignIn}>
            <PlatformIcon type={p.type} size={18} />
            Connect with {p.label}
          </Button>
          <p className="text-xs text-muted">Sign in on {p.label} and pick the accounts. Or paste the details below.</p>
        </div>
      )}
      {pastes && p.oauth && !oneClick && (
        <Note icon="i-alert">
          One-click “Connect with {p.label}” turns on when the {p.oauth.provider} app keys are set on the server. Until then, paste the details{live ? "" : " or add a demo"}.
        </Note>
      )}
      <Form
        onSubmit={async (v) => {
          const misfit = p.fields.find((f) => v[f.key] && f.pattern && !new RegExp(f.pattern).test(v[f.key]));
          setWrong(misfit?.key ?? null);
          if (misfit) return;
          const channel = await add.run(v);
          if (!channel) return;
          if (p.connect === "web") setWidget(channel);
          else onClose();
        }}
      >
        {p.connect === "telegram" && <TextField label="Bot token from @BotFather" name="botToken" required autoComplete="off" placeholder="123456:ABC..." inputClassName="fig" />}
        {p.connect === "web" && <TextField label="Website name" name="name" required placeholder="shop.example.com" />}
        {pastes && (
          <>
            {!live && (
              <Check checked={demo} onChange={(e) => setDemo(e.target.checked)} help="Test mode: nothing to paste, and nothing is sent">
                Add as a demo
              </Check>
            )}
            <div className={cn("grid gap-3", demo && "opacity-60")}>
              {p.fields.map((f) => {
                const optional = f.optional || f.to === "name";
                const secret = f.to === "token" || f.to === "secret";
                return (
                  <TextField
                    key={f.key}
                    label={
                      <>
                        {f.label}
                        {optional && <span className="font-normal text-muted"> (optional)</span>}
                      </>
                    }
                    name={f.key}
                    type={secret ? "password" : "text"}
                    autoComplete="off"
                    placeholder={f.placeholder}
                    help={f.help}
                    error={wrong === f.key ? `This doesn't look like a ${f.label.toLowerCase()}.` : undefined}
                    required={!optional && !demo}
                    inputClassName={f.to === "name" ? undefined : "fig"}
                  />
                );
              })}
            </div>
          </>
        )}
        {p.docs && (
          <a href={p.docs} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-sm">
            Where to get these
            <Icon name="i-ext" size={12} />
          </a>
        )}
        {p.limits && <p className="text-xs text-muted">{p.limits}</p>}
        <Actions>
          <Button type="submit" busy={add.busy}>
            Connect
          </Button>
        </Actions>
      </Form>
    </Modal>
  );
}

const TELEGRAM_POSTS: PlatformField = { key: "postChatId", label: "Telegram channel to post to", to: "setting", placeholder: "@yourshop", help: "Add the bot to the channel as an admin first." };

export function EditChannelDialog({ channel: c, platform: p, refresh, onClose }: { channel: Channel; platform?: Platform; refresh: string[]; onClose: () => void }) {
  const fields = [...(p?.fields.filter((f) => f.to === "setting") ?? []), ...(c.type === "TELEGRAM" ? [TELEGRAM_POSTS] : [])];
  // Pinterest: the list of boards, fresh from Pinterest.
  const fresh = useApi<Channel["choices"]>(c.type === "PINTEREST" ? `/channels/${c.id}/choices` : null);
  const choices = { ...c.choices, ...fresh.data };
  const save = useAction(
    (v: Record<string, string>) => {
      const { name, postChatId, ...settings } = v;
      const rest = Object.entries(settings).map(([k, x]) => [k, x || null]);
      return api.patch(`/channels/${c.id}`, { name, ...(c.type === "TELEGRAM" ? { postChatId: postChatId || null } : {}), ...(rest.length ? { settings: Object.fromEntries(rest) } : {}) });
    },
    { refresh, done: "Saved." },
  );
  return (
    <Modal title={`Edit ${c.name}`} size="sm" onClose={onClose}>
      <Form onSubmit={async (v) => (await save.run(v)) !== undefined && onClose()}>
        <TextField label="Name shown in Dakghor" name="name" required maxLength={80} defaultValue={c.name} />
        {c.needs.length > 0 && <Note icon="i-alert">{c.needs.join(". ")}.</Note>}
        {fields.map((f) => {
          const value = f.key === "postChatId" ? (c.postChatId ?? "") : (c.settings[f.key] ?? "");
          const options = choices[f.key];
          return options?.length ? (
            <SelectField key={f.key} label={f.label} name={f.key} help={f.help} placeholder="Pick one" defaultValue={value} options={options.map((o) => [o.value, o.label])} />
          ) : (
            <TextField key={f.key} label={f.label} name={f.key} help={f.help} placeholder={f.placeholder} defaultValue={value} inputClassName="fig" />
          );
        })}
        {c.status === "DISCONNECTED" && <Note>It is turned off. Add it again from the platform&apos;s Add button to turn it back on.</Note>}
        <Actions>
          <Button type="submit" busy={save.busy}>
            Save
          </Button>
        </Actions>
      </Form>
      {c.publicKey && c.status !== "DISCONNECTED" && <EmbedCode publicKey={c.publicKey} />}
    </Modal>
  );
}
