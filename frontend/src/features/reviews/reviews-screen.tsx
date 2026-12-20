"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { confirmAction } from "@/components/ui/confirm";
import { Check, FieldRow, Form, SelectField, Textarea, TextareaField, TextField } from "@/components/ui/form";
import { Loaded } from "@/components/ui/loaded";
import { Actions, Modal } from "@/components/ui/modal";
import { Card, Empty, Note, Page, PageHead } from "@/components/ui/page";
import { Tabs } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { ago, num } from "@/lib/format";
import { useUrlState } from "@/lib/hooks";
import { useAction, useApi } from "@/lib/query";
import { useSession } from "@/lib/session";
import type { Product } from "@/lib/types";
import { useSettings } from "@/features/settings/use-settings";

type Status = "PENDING" | "APPROVED" | "HIDDEN";
interface Review {
  id: string;
  productName: string;
  name: string;
  rating: number;
  text: string | null;
  reply: string | null;
  status: Status;
  verified: boolean;
  createdAt: string;
}
interface Reviews {
  items: Review[];
  counts: Partial<Record<Status, number>>;
  average: number | null;
}
const TABS = [
  ["PENDING", "To check"],
  ["APPROVED", "Published"],
  ["HIDDEN", "Hidden"],
] as const;
const RULES = [
  ["enabled", "Show reviews on the website"],
  ["autoApprove", "Publish without checking"],
  ["verifiedOnly", "Only buyers who received the product"],
] as const;

export function Stars({ n }: { n: number }) {
  return (
    <span role="img" aria-label={`${n} out of 5 stars`} className="whitespace-nowrap text-warn">
      {"★".repeat(n)}
      <span className="text-rule-2">{"★".repeat(5 - n)}</span>
    </span>
  );
}

export function ReviewsScreen() {
  const url = useUrlState();
  const { can } = useSession();
  const editable = can("products", "edit");
  const status = (TABS.find(([k]) => k === url.get("s"))?.[0] ?? "PENDING") as Status;
  const reviews = useApi<Reviews>(`/reviews?status=${status}`, { keep: true });
  const settings = useSettings();
  const rules = settings.data?.reviews;
  const setRule = useAction((key: string, on: boolean) => api.patch("/settings/reviews", { [key]: on }), { refresh: ["settings"], done: "Saved." });
  const [adding, setAdding] = useState(false);
  const r = reviews.data;
  return (
    <Page>
      <PageHead
        title="Reviews"
        actions={
          editable && (
            <Button size="sm" variant="quiet" icon="i-plus" onClick={() => setAdding(true)}>
              Add a review
            </Button>
          )
        }
      >
        {r?.average != null && (
          <>
            Average <Stars n={Math.round(r.average)} /> <span className="fig">{r.average}</span> from {num(r.counts.APPROVED)} published reviews.{" "}
          </>
        )}
        Customers review products on your website. {rules?.autoApprove ? "New reviews go live straight away." : "You check new reviews before they go live."}
      </PageHead>
      {rules && can("settings", "manage") && (
        <div className="flex flex-wrap gap-2">
          {RULES.map(([key, label]) => (
            <Check key={key} checked={rules[key]} disabled={setRule.busy} onChange={(e) => setRule.run(key, e.target.checked)}>
              {label}
            </Check>
          ))}
        </div>
      )}
      <Tabs label="Reviews" value={status} items={TABS.map(([key, label]) => ({ key, label, count: r && (r.counts[key] ?? 0), href: url.href({ s: key }) }))} />
      <Loaded query={reviews}>
        {({ items }) =>
          items.length ? (
            <ul className="grid gap-3">
              {items.map((x) => (
                <ReviewCard key={x.id} review={x} editable={editable} />
              ))}
            </ul>
          ) : (
            <Empty title={status === "PENDING" ? "Nothing to check" : "No reviews here"}>Reviews from your website&apos;s product pages show up here.</Empty>
          )
        }
      </Loaded>
      {adding && <NewReviewDialog onClose={() => setAdding(false)} />}
    </Page>
  );
}

function ReviewCard({ review: x, editable }: { review: Review; editable: boolean }) {
  const { flag } = useSession();
  const [reply, setReply] = useState(x.reply ?? "");
  const save = useAction((status?: Status) => api.patch(`/reviews/${x.id}`, { ...(status ? { status } : {}), reply: reply.trim() || null }), { refresh: ["reviews"], done: (_r, s) => (s === "APPROVED" ? "Published." : s === "HIDDEN" ? "Hidden." : "Reply saved.") });
  const remove = useAction(() => api.del(`/reviews/${x.id}`), { refresh: ["reviews"], done: "Review deleted." });
  return (
    <Card as="li">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <Stars n={x.rating} />
        <strong className="font-semibold">{x.name}</strong>
        {x.verified && (
          <Chip tone="ok" icon="i-check">
            Bought it
          </Chip>
        )}
        <span className="text-xs text-muted">
          {x.productName}, {ago(x.createdAt)}
        </span>
      </div>
      {x.text && <p className="text-sm whitespace-pre-wrap">{x.text}</p>}
      {editable ? (
        <>
          <Textarea aria-label={`Reply to ${x.name}`} rows={1} placeholder="Reply in public (optional)" value={reply} onChange={(e) => setReply(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            {x.status !== "APPROVED" && (
              <Button size="sm" busy={save.busyOn("APPROVED")} onClick={() => save.run("APPROVED")}>
                Publish
              </Button>
            )}
            {x.status !== "HIDDEN" && (
              <Button size="sm" variant="quiet" busy={save.busyOn("HIDDEN")} onClick={() => save.run("HIDDEN")}>
                Hide
              </Button>
            )}
            {reply.trim() !== (x.reply ?? "") && (
              <Button size="sm" variant="quiet" busy={save.busyOn(undefined)} onClick={() => save.run()}>
                Save reply
              </Button>
            )}
            {flag("delete") && (
              <Button size="sm" variant="plain" busy={remove.busy} onClick={async () => (await confirmAction("Delete this review?", { action: "Delete", danger: true })) && void remove.run()}>
                Delete
              </Button>
            )}
          </div>
        </>
      ) : (
        x.reply && <p className="text-sm text-muted">You replied: {x.reply}</p>
      )}
    </Card>
  );
}

function NewReviewDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const products = useApi<Product[]>("/products");
  const add = useAction((v: Record<string, string>) => api.post("/reviews", { productId: v.productId, name: v.name, rating: Number(v.rating), text: v.text || undefined }), { refresh: ["reviews"], done: "Review added." });
  return (
    <Modal title="Add a review" size="sm" onClose={onClose}>
      <Note>For reviews customers sent you by message or in person. It is published straight away.</Note>
      <Form
        onSubmit={async (v) => {
          if ((await add.run(v)) === undefined) return;
          onClose();
          router.push("/reviews?s=APPROVED", { scroll: false });
        }}
      >
        <SelectField label="Product" name="productId" required placeholder="Choose a product" options={products.data?.map((p) => [p.id, p.name])} />
        <FieldRow>
          <TextField label="Name" name="name" required maxLength={80} />
          <SelectField label="Stars" name="rating" options={[5, 4, 3, 2, 1].map((n) => [String(n), `${n} ★`])} />
        </FieldRow>
        <TextareaField label="Review" name="text" maxLength={1000} />
        <Actions>
          <Button type="submit" busy={add.busy}>
            Add
          </Button>
        </Actions>
      </Form>
    </Modal>
  );
}
