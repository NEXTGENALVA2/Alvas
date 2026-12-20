"use client";

import { useRouter } from "next/navigation";
import { toast } from "@/components/ui/toast";
import { dial } from "./phone";

/** Click to call from anywhere: a chat, an order, the call log. */
export function useDial() {
  const router = useRouter();
  return async (number: string | null | undefined, contactId?: string | null, name?: string | null) => {
    if (!number || number.replace(/\D/g, "").length < 5) {
      toast(name ? `${name} has not shared a phone number yet.` : "Type a full phone number.");
      return;
    }
    if ((await dial(number, contactId, name)) === "no-line") {
      toast("Connect a phone line first.");
      router.push("/store/telephony");
    }
  };
}
