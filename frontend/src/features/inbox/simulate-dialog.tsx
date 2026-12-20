"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Form, TextareaField } from "@/components/ui/form";
import { Actions, Modal } from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/page";
import { api } from "@/lib/api";
import { useAction, useApi } from "@/lib/query";
import type { Conversation, Message, Product } from "@/lib/types";

/** A question this customer could really ask, about a product of this shop, in the language they use. */
function sampleLine(chat: Conversation, messages: Message[], products: Product[]) {
  const last = messages.findLast((m) => m.from === "customer");
  const lang = last?.lang ?? (/[\u0980-\u09ff]/.test(last?.text ?? "") ? "bn" : "bn-Latn");
  const said = messages.map((m) => (m.text ?? "").toLowerCase()).join(" ");
  const inStock = products.filter((p) => p.stock > 0);
  const product = inStock.find((p) => said.includes(p.name.toLowerCase().split(/[ ,]/)[0])) ?? inStock[0] ?? products[0];
  if (!product) return lang === "en" ? "Hi, are you open today?" : "Ache?";
  const name = product.name.split(",")[0];
  if (chat.label === "ORDER") return lang === "en" ? `When will my ${name} order arrive?` : lang === "bn" ? `আমার ${name} অর্ডারটা কবে পাব?` : `Amar ${name} order ta kobe pabo?`;
  return lang === "en" ? `Is the ${name} in stock? How long does delivery take?` : lang === "bn" ? `${name} এর দাম কত? ঢাকার বাইরে ডেলিভারি কত দিন লাগবে?` : `${name} ta ache? dam koto, delivery koto din?`;
}

/** Pretend to be the customer, to watch the AI answer. Nothing leaves the app. */
export function SimulateDialog({ chat, messages, onClose }: { chat: Conversation; messages: Message[]; onClose: () => void }) {
  const products = useApi<Product[]>("/products?active=true");
  const [typed, setTyped] = useState<string | null>(null);
  const send = useAction((text: string) => api.post(`/conversations/${chat.id}/simulate`, { text }), { refresh: ["conversations"], done: chat.ai ? undefined : `${chat.name} is waiting for you. The AI is paused here.` });
  const text = typed ?? (products.data ? sampleLine(chat, messages, products.data) : "");
  return (
    <Modal title="Simulate a customer message" size="sm" onClose={onClose}>
      {products.isPending ? (
        <Skeleton />
      ) : (
        <Form onSubmit={async () => text.trim() && (await send.run(text.trim())) !== undefined && onClose()}>
          <TextareaField label={`What ${chat.name} writes`} required value={text} onChange={(e) => setTyped(e.target.value)} help="Written from your products and the chat so far. Change it to test anything. Nothing is sent to a real customer." />
          <Actions>
            <Button type="submit" icon="i-send" busy={send.busy}>
              Send as the customer
            </Button>
          </Actions>
        </Form>
      )}
    </Modal>
  );
}
