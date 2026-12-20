"use client";

import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { confirmAction } from "@/components/ui/confirm";
import { Loaded } from "@/components/ui/loaded";
import { Alert, Note, Page, PageHead } from "@/components/ui/page";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { num, plural } from "@/lib/format";
import { useUrlState } from "@/lib/hooks";
import { useAction, useApi } from "@/lib/query";
import { useSession } from "@/lib/session";
import type { Channel, Platform } from "@/lib/types";
import { AddChannelDialog, EditChannelDialog } from "./channel-dialogs";
import { PlatformIcon } from "./platforms";

interface BusyChannel extends Channel {
  chats30d: number;
  posts30d: number;
  orders30d: number;
}
interface Overview {
  /** False in test mode: nothing is sent to the real platforms. */
  live: boolean;
  platforms: Platform[];
  notPossible: { label: string; why: string }[];
  channels: BusyChannel[];
}
const CHANNEL_DATA = ["channels", "posts", "conversations"];

export function ChannelsScreen() {
  const url = useUrlState();
  const { can } = useSession();
  const overview = useApi<Overview>("/channels/overview");
  const editable = can("channels", "manage");
  const [adding, setAdding] = useState<Platform | null>(null);
  const [editing, setEditing] = useState<BusyChannel | null>(null);
  /** Sign in on the platform's own page; it sends the person back here. */
  const signIn = useAction(async (type: string) => {
    window.location.href = (await api.get<{ url: string }>(`/channels/oauth/${type}/start`)).url;
  });
  const connected = url.get("connected");
  const failed = url.get("oauthError");

  return (
    <Page>
      <Loaded query={overview}>
        {(o) => (
          <>
            <PageHead title="Channels">Connect as many pages, numbers and accounts as you run, on {o.platforms.length} platforms. Chats land in one inbox, and Posts can go to any of them at once.</PageHead>
            {connected && (
              <Alert tone="ok" icon="i-check" title={`${o.platforms.find((p) => p.type === connected)?.label ?? connected} connected`} actions={<Done />}>
                {plural(Number(url.get("n")) || 1, "account")}
                {url.get("names") && `: ${url.get("names")}`}. It can post now.
              </Alert>
            )}
            {failed && (
              <Alert tone="bad" title="Could not connect" actions={<Done />}>
                {failed}
              </Alert>
            )}
            {!o.live && (
              <Alert tone="hold" title="Test mode">
                Nothing is sent to the real platforms. Add any platform as a demo to try the inbox and posting.
              </Alert>
            )}
            {[...new Set(o.platforms.map((p) => p.group))].map((group) => (
              <section key={group} aria-label={group} className="grid gap-3">
                <h2 className="text-lg">{group}</h2>
                <ul className="grid gap-3 lg:grid-cols-2">
                  {o.platforms
                    .filter((p) => p.group === group)
                    .map((p) => (
                      <PlatformCard key={p.type} platform={p} channels={o.channels.filter((c) => c.type === p.type)} editable={editable} connecting={signIn.busyOn(p.type)} onSignIn={() => void signIn.run(p.type)} onAdd={() => setAdding(p)} onEdit={setEditing} />
                    ))}
                </ul>
              </section>
            ))}
            {o.notPossible.length > 0 && (
              <section className="grid gap-2">
                <h2 className="text-lg">Not possible yet</h2>
                <p className="text-sm text-muted">These platforms don&apos;t let apps post or chat for you, so there is nothing to connect.</p>
                <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
                  {o.notPossible.map((x) => (
                    <div key={x.label}>
                      <dt className="font-medium">{x.label}</dt>
                      <dd className="text-muted">{x.why}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}
            {adding && <AddChannelDialog platform={adding} live={o.live} refresh={CHANNEL_DATA} onSignIn={() => void signIn.run(adding.type)} onClose={() => setAdding(null)} />}
            {editing && <EditChannelDialog channel={editing} platform={o.platforms.find((p) => p.type === editing.type)} refresh={CHANNEL_DATA} onClose={() => setEditing(null)} />}
          </>
        )}
      </Loaded>
    </Page>
  );
}

const Done = () => (
  <ButtonLink size="sm" variant="quiet" href="/channels" replace>
    OK
  </ButtonLink>
);

function PlatformCard({ platform: p, channels, editable, connecting, onSignIn, onAdd, onEdit }: { platform: Platform; channels: BusyChannel[]; editable: boolean; connecting: boolean; onSignIn: () => void; onAdd: () => void; onEdit: (c: BusyChannel) => void }) {
  const oneClick = Boolean(p.oauth?.ready);
  const abilities = [p.chat && "Chat", p.comments && "Comments", p.post && "Posting", p.post?.collab && "Collabs", p.post && p.post.maxChars <= 5000 && `${num(p.post.maxChars)} characters`].filter((x): x is string => Boolean(x));
  return (
    <li className="grid content-start gap-3 rounded-card bg-cotton p-4 shadow-edge">
      <div className="flex items-start gap-3">
        <PlatformIcon type={p.type} size={24} className="mt-0.5" />
        <div className="min-w-0 flex-1">
          <h3 className="text-base">{p.label}</h3>
          <p className="text-sm text-muted">{p.help}</p>
        </div>
        {editable && (
          <div className="flex shrink-0 flex-wrap justify-end gap-1">
            {oneClick && (
              <Button size="sm" busy={connecting} onClick={onSignIn}>
                Connect
              </Button>
            )}
            <Button size="sm" variant="quiet" icon="i-plus" aria-label={`Add ${p.account}`} onClick={onAdd}>
              {oneClick ? "Paste" : "Add"}
            </Button>
          </div>
        )}
      </div>
      <p className="flex flex-wrap gap-1.5">
        {abilities.map((a) => (
          <Chip key={a} tone="quiet">
            {a}
          </Chip>
        ))}
      </p>
      {channels.length > 0 && (
        <ul className="grid">
          {channels.map((c) => (
            <ChannelRow key={c.id} channel={c} platform={p} editable={editable} onEdit={() => onEdit(c)} onReconnect={oneClick ? onSignIn : onAdd} />
          ))}
        </ul>
      )}
    </li>
  );
}

function ChannelRow({ channel: c, platform: p, editable, onEdit, onReconnect }: { channel: BusyChannel; platform: Platform; editable: boolean; onEdit: () => void; onReconnect: () => void }) {
  const remove = useAction(() => api.del(`/channels/${c.id}`), { refresh: CHANNEL_DATA, done: `${c.name} disconnected.` });
  const off = c.status === "DISCONNECTED";
  const activity = [p.chat && plural(c.chats30d, "chat"), p.chat && plural(c.orders30d, "order"), p.post && plural(c.posts30d, "post")].filter(Boolean).join(", ");
  const settings = Object.entries(c.settings).map(([key, value]) => {
    const label = key === "postChatId" ? "Posts to" : (p.fields.find((f) => f.key === key)?.label ?? key);
    return `${label}: ${c.choices[key]?.find((x) => x.value === value)?.label ?? value}`;
  });
  return (
    <li className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-rule py-2.5 last:pb-0", off && "opacity-65")}>
      <div className="min-w-0 flex-1 basis-56 text-sm">
        <p className="flex flex-wrap items-center gap-1.5">
          <strong className="font-medium wrap-anywhere">{c.name}</strong>
          {c.demo && <Chip tone="quiet">Demo</Chip>}
          {off ? <Chip tone="quiet">Off</Chip> : c.status === "NEEDS_RECONNECT" ? <Chip tone="warn">Needs reconnecting</Chip> : <Chip tone="ok">Connected</Chip>}
        </p>
        <p className="text-xs text-muted">
          {activity && `${activity} in 30 days. `}
          {settings.join(". ")}
        </p>
        {c.needs.length > 0 && !off && (
          <Note icon="i-alert" className="mt-1 text-xs text-accent-2">
            {c.needs.join(". ")}
          </Note>
        )}
      </div>
      {editable && (
        <div className="-mr-2 flex flex-wrap">
          {c.status === "NEEDS_RECONNECT" && (
            <Button size="sm" variant="quiet" onClick={onReconnect}>
              Reconnect
            </Button>
          )}
          <Button size="sm" variant="plain" onClick={onEdit}>
            {c.needs.length && !off ? "Finish setting up" : "Edit"}
          </Button>
          {!off && (
            <Button size="sm" variant="plain" busy={remove.busy} onClick={async () => (await confirmAction(`Disconnect ${c.name}?`, { body: "Its chats and posts stay in Dakghor, but nothing new comes in or goes out.", action: "Disconnect", danger: true })) && void remove.run()}>
              Disconnect
            </Button>
          )}
        </div>
      )}
    </li>
  );
}
