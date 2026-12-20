"use client";

import { useParams } from "next/navigation";
import Link from "next/link";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { askText } from "@/components/ui/confirm";
import { Loaded } from "@/components/ui/loaded";
import { Alert, Empty, Kpis, Overline, Page, PageHead, SectionHead, Skeleton } from "@/components/ui/page";
import { MonthNav, useMonth } from "@/components/ui/period";
import { Split } from "@/components/ui/split";
import { ChannelBadge, PlatformIcon } from "@/features/channels/platforms";
import { api } from "@/lib/api";
import { ago, day, isoDay, num, plural } from "@/lib/format";
import { useUrlState } from "@/lib/hooks";
import { monthName } from "@/lib/period";
import { useAction, useApi } from "@/lib/query";
import { useSession } from "@/lib/session";
import { Calendar, type ExternalPost } from "./calendar";
import { Composer } from "./composer";
import { firstLine, type BestTimes, type PlannedPost, type PostChannel } from "./rules";

interface Planner {
  planned: PlannedPost[];
  drafts: PlannedPost[];
  external: ExternalPost[];
}
interface PublishedPost {
  id: string;
  title: string;
  caption: string | null;
  mediaUrl: string | null;
  url: string | null;
  postedAt: string;
  channel: { name: string; type: string };
  reach: number;
  likes: number;
  comments: number;
  replied: number;
  waiting: number;
  hidden: number;
}
const WEEK_MS = 7 * 86_400_000;

export function PostsScreen() {
  const { id } = useParams<{ id?: string }>();
  const { can } = useSession();
  const { get, href } = useUrlState();
  const { month, now } = useMonth();
  const [today] = useState(() => isoDay(Date.now()));
  const [weekEnd] = useState(() => new Date(Date.now() + WEEK_MS).toISOString());
  const [y, m] = month.split("-").map(Number);
  const planner = useApi<Planner>(`/posts/planner?from=${new Date(y, m - 1, 1).toISOString()}&to=${new Date(y, m, 1).toISOString()}`, { keep: true });
  const channels = useApi<PostChannel[]>("/posts/channels");
  const published = useApi<PublishedPost[]>("/posts/published?limit=12");
  const best = useApi<BestTimes>("/posts/best-times", { staleTime: 10 * 60_000 });

  const listed = id && id !== "new" ? [...(planner.data?.planned ?? []), ...(planner.data?.drafts ?? [])].find((p) => p.id === id) : undefined;
  // A post from another month, opened from a link.
  const single = useApi<PlannedPost>(id && id !== "new" && planner.data && !listed ? `/posts/scheduled/${id}` : null);
  const back = href({ day: null }, "/posts");
  const editable = can("posts", "edit");

  const post = listed ?? single.data ?? null;
  const ready = channels.data && best.data !== undefined;
  const panel = !id ? (
    <PlanningHelp best={best.data} drafts={planner.data?.drafts ?? []} channels={channels.data ?? []} hrefOf={(x) => href({ day: null }, `/posts/${x}`)} />
  ) : single.isError ? (
    <Empty title="This post is gone">It may have been deleted.</Empty>
  ) : ready && (id === "new" || post) ? (
    <Composer key={id === "new" ? `new${get("day")}` : `${post?.id}${post?.status}`} post={id === "new" ? null : post} channels={channels.data} best={best.data} day={get("day")} back={back} />
  ) : (
    <Skeleton lines={6} />
  );
  return (
    <Page>
      <Split
        open={Boolean(id)}
        stack
        wide
        back={back}
        label={id ? "Post editor" : "Planning help"}
        top={
          <PageHead
            title="Posts"
            actions={
              <>
                <MonthNav month={month} now={now} ahead={6} />
                {editable && (
                  <ButtonLink size="sm" icon="i-plus" href={href({ day: null }, "/posts/new")} scroll={false}>
                    New post
                  </ButtonLink>
                )}
              </>
            }
          >
            Write once and post to every page and account you pick: posts, reels and stories, with collabs and tags.
          </PageHead>
        }
        list={
          <div className="grid gap-8">
            <Loaded query={planner}>
              {(p) => (
                <>
                  <Figures planner={p} published={published.data ?? []} month={month} weekEnd={weekEnd} />
                  <Failed posts={p.planned.filter((x) => x.status === "FAILED" || x.status === "PARTIAL")} hrefOf={(x) => href({ day: null }, `/posts/${x}`)} />
                  <Calendar month={month} planned={p.planned} external={p.external} today={today} selected={id} hrefOf={(x) => href({ day: null }, `/posts/${x}`)} newOn={editable ? (d) => href({ day: d }, "/posts/new") : null} />
                </>
              )}
            </Loaded>
            <section className="grid gap-3">
              <SectionHead
                title="How your posts did"
                actions={
                  can("comments") && (
                    <ButtonLink size="sm" variant="plain" href="/comments">
                      All comments
                    </ButtonLink>
                  )
                }
              />
              <Loaded query={published}>{(rows) => (rows.length ? <ul className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">{rows.map((p) => <PostCard key={p.id} post={p} />)}</ul> : <p className="text-sm text-muted">Published posts show up here with their reach, likes and comments.</p>)}</Loaded>
            </section>
          </div>
        }
        panel={panel}
      />
    </Page>
  );
}

function Figures({ planner: p, published, month, weekEnd }: { planner: Planner; published: PublishedPost[]; month: string; weekEnd: string }) {
  const waiting = published.reduce((n, x) => n + x.waiting, 0);
  return (
    <Kpis
      className="sm:grid-cols-4"
      items={[
        { label: "Scheduled, next 7 days", value: num(p.planned.filter((x) => x.status === "SCHEDULED" && (x.scheduledAt ?? "") < weekEnd).length) },
        { label: `Posted in ${monthName(month).split(" ")[0]}`, value: num(p.planned.filter((x) => x.status === "PUBLISHED" || x.status === "PARTIAL").length + p.external.length) },
        { label: "Average reach per post", value: num(published.length ? Math.round(published.reduce((n, x) => n + x.reach, 0) / published.length) : 0) },
        { label: "Comments waiting", value: waiting ? <Link href="/comments">{num(waiting)}</Link> : 0 },
      ]}
    />
  );
}

function Failed({ posts, hrefOf }: { posts: PlannedPost[]; hrefOf: (id: string) => string }) {
  if (!posts.length) return null;
  return (
    <Alert title={`${plural(posts.length, "post")} did not go out everywhere`}>
      {posts.map((p, i) => (
        <span key={p.id}>
          {i > 0 && ", "}
          <Link href={hrefOf(p.id)} scroll={false}>
            {firstLine(p.caption)}
          </Link>
        </span>
      ))}
      . Open one to see why and try again.
    </Alert>
  );
}

function PostCard({ post: p }: { post: PublishedPost }) {
  const { can } = useSession();
  const test = useAction((text: string) => api.post<{ state: string; reply: string | null }>(`/posts/${p.id}/simulate-comment`, { text, author: "Test customer" }), {
    refresh: ["posts", "comments", "workspace"],
    done: (c) => (c.state === "REPLIED" ? `Answered: "${(c.reply ?? "").slice(0, 60)}"` : c.state === "HIDDEN" ? "The comment was hidden as spam." : "The comment is waiting in Comments."),
  });
  return (
    <li className="grid grid-cols-[5.5rem_minmax(0,1fr)] overflow-hidden rounded-card bg-cotton shadow-edge">
      {p.mediaUrl ? (
        // Shops link pictures from any address, so they cannot go through the image optimiser.
        <img src={p.mediaUrl} alt="" loading="lazy" className="h-full w-full bg-paper-3 object-cover" />
      ) : (
        <span className="grid place-items-center bg-paper-3">
          <PlatformIcon type={p.channel.type} size={24} />
        </span>
      )}
      <div className="grid min-w-0 content-start gap-2 p-3">
        <div className="flex items-center justify-between gap-2 text-xs text-muted">
          <ChannelBadge type={p.channel.type} name={p.channel.name} />
          <span className="shrink-0">{day(p.postedAt)}</span>
        </div>
        <p className="line-clamp-2 text-sm">{p.caption || p.title}</p>
        <p className="text-xs text-muted tabular-nums">
          {num(p.reach)} reached, {plural(p.likes, "like")}, {plural(p.comments, "comment")}
        </p>
        <div className="-ml-3 flex flex-wrap items-center">
          {p.waiting > 0 ? (
            <Link href="/comments" className="ml-3 no-underline">
              <Chip tone="warn">{num(p.waiting)} waiting for you</Chip>
            </Link>
          ) : (
            p.comments > 0 && (
              <Chip className="ml-3" tone="quiet">
                {num(p.replied)} answered{p.hidden ? `, ${num(p.hidden)} hidden` : ""}
              </Chip>
            )
          )}
          {p.url && (
            <a href={p.url} target="_blank" rel="noopener" className="ml-3 text-sm">
              Open
            </a>
          )}
          {can("posts", "edit") && (
            <Button
              size="sm"
              variant="plain"
              busy={test.busy}
              onClick={async () => {
                const text = await askText("Test a comment", "Comment", { initial: "dam koto?", action: "Post the test comment", body: "Works in test mode only: pretends a customer commented, so you can see what your rules and the AI do." });
                if (text) void test.run(text);
              }}
            >
              Test a comment
            </Button>
          )}
        </div>
      </div>
    </li>
  );
}

const WEEK = [6, 0, 1, 2, 3, 4, 5]; // Saturday first, the working week in Bangladesh
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function PlanningHelp({ best: b, drafts, channels, hrefOf }: { best: BestTimes | undefined; drafts: PlannedPost[]; channels: PostChannel[]; hrefOf: (id: string) => string }) {
  const most = b ? Math.max(1, ...b.grid.flat()) : 1;
  return (
    <div className="grid gap-7">
      {b && (
        <section className="grid gap-3">
          <h2 className="text-lg">Best times to post</h2>
          <p className="text-sm text-muted">{b.fromHistory ? `When your customers wrote to you in the last 60 days (${plural(b.sample, "message or comment", "messages and comments")}).` : "There is not enough history yet, so these are times that work for most shops in Bangladesh."}</p>
          <div className="flex flex-wrap gap-1.5">
            {b.best.map((s) => (
              <Chip key={s.label} tone="ink">
                {s.label}
              </Chip>
            ))}
          </div>
          {b.fromHistory && (
            <div role="img" aria-label={`Busiest times: ${b.best.map((s) => s.label).join(", ")}`} className="grid gap-px text-2xs text-muted">
              {WEEK.map((d) => (
                <div key={d} className="grid grid-cols-[2rem_repeat(24,minmax(0,1fr))] items-center gap-px">
                  <span>{DAY[d]}</span>
                  {b.grid[d].map((n, h) => (
                    <i key={h} title={`${DAY[d]} ${h}:00, ${num(n)}`} className="relative h-3.5 bg-paper-3 before:absolute before:inset-0 before:bg-chart-1 before:opacity-(--a)" style={{ "--a": n / most } as React.CSSProperties} />
                  ))}
                </div>
              ))}
              <div className="grid grid-cols-[2rem_repeat(4,minmax(0,1fr))] gap-px">
                <span />
                {["0:00", "6:00", "12:00", "18:00"].map((h) => (
                  <span key={h}>{h}</span>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
      <section className="grid gap-2">
        <Overline as="h2">Drafts</Overline>
        {drafts.length ? (
          <ul>
            {drafts.map((p) => (
              <li key={p.id} className="flex min-h-11 items-center justify-between gap-3 border-b border-rule text-sm">
                <Link href={hrefOf(p.id)} scroll={false} className="min-w-0 truncate">
                  {firstLine(p.caption)}
                </Link>
                <span className="shrink-0 text-xs text-muted">{ago(p.updatedAt)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">Ideas you save without a date wait here.</p>
        )}
      </section>
      <section className="grid gap-2">
        <Overline as="h2">Pages and accounts</Overline>
        <ul>
          {channels.map((c) => (
            <li key={c.id} className="flex min-h-10 items-center gap-2 border-b border-rule py-1 text-sm">
              <PlatformIcon type={c.type} size={14} />
              <span className="min-w-0 flex-1 truncate">{c.name}</span>
              <span className="max-w-[55%] text-right text-xs text-muted">{c.note ?? (c.canPost ? "ready" : c.status === "CONNECTED" ? "chat only" : "disconnected")}</span>
            </li>
          ))}
        </ul>
        <Link href="/channels" className="justify-self-start text-sm">
          Add pages and accounts
        </Link>
      </section>
    </div>
  );
}
