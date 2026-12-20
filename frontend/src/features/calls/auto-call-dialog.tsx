"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Check, FieldRow, Form, SelectField, TextareaField, TextField } from "@/components/ui/form";
import { Actions, Modal } from "@/components/ui/modal";
import { toast } from "@/components/ui/toast";
import { STATUS_LABEL } from "@/features/orders/status";
import type { AutoCallSettings } from "@/features/settings/use-settings";
import { api } from "@/lib/api";
import { currencySymbol, toPaisa, toTaka } from "@/lib/format";
import { useAction } from "@/lib/query";
import type { OrderStatus } from "@/lib/types";

const STATUSES: OrderStatus[] = ["UNPROCESSED", "PENDING"];
const SOURCES = [
  ["ONLINE", "Chats and phone"],
  ["STOREFRONT", "Website"],
] as const;
const VOICES = [
  ["bn-IN", "Bangla"],
  ["en-IN", "English (India)"],
  ["en-US", "English (US)"],
  ["hi-IN", "Hindi"],
] as const;

const toggled = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

/** When new orders get an automatic call, and what it says. */
export function AutoCallDialog({ rules: a, editable, onClose }: { rules: AutoCallSettings; editable: boolean; onClose: () => void }) {
  const [enabled, setEnabled] = useState(a.enabled);
  const [statuses, setStatuses] = useState(a.statuses);
  const [sources, setSources] = useState(a.sources);
  const save = useAction(
    (v: Record<string, string>) =>
      api.patch("/settings/autoCall", {
        enabled,
        statuses,
        sources,
        delayMinutes: Number(v.delayMinutes),
        maxAttempts: Number(v.maxAttempts),
        retryMinutes: Number(v.retryMinutes),
        fromHour: Number(v.fromHour),
        toHour: Number(v.toHour),
        minTotalPaisa: toPaisa(v.minTotal) || 0,
        language: v.language,
        script: v.script,
        confirmKey: v.confirmKey,
        cancelKey: v.cancelKey,
        agentKey: v.agentKey,
        agentNumber: v.agentNumber,
      }),
    { refresh: ["settings"], done: "Saved." },
  );
  return (
    <Modal title="Confirmation calls" size="lg" onClose={onClose}>
      <Form
        onSubmit={async (v) => {
          if (!statuses.length || !sources.length) return toast("Pick at least one kind of order to call about.");
          if (Number(v.fromHour) >= Number(v.toHour)) return toast("The calling hours need to start before they end.");
          if ((await save.run(v)) !== undefined) onClose();
        }}
      >
        <fieldset disabled={!editable} className="grid gap-4">
          <Check checked={enabled} onChange={(e) => setEnabled(e.target.checked)} help="Needs a phone line: Twilio for real calls, or the demo line to try it. Connect one in Couriers and payments, Calling.">
            Call new orders automatically
          </Check>
          <div className="grid gap-3 sm:grid-cols-2">
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium text-ink-2">Orders that are</legend>
              {STATUSES.map((s) => (
                <Check key={s} checked={statuses.includes(s)} onChange={() => setStatuses(toggled(statuses, s))}>
                  {STATUS_LABEL[s]}
                </Check>
              ))}
            </fieldset>
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium text-ink-2">That came from</legend>
              {SOURCES.map(([key, label]) => (
                <Check key={key} checked={sources.includes(key)} onChange={() => setSources(toggled(sources, key))}>
                  {label}
                </Check>
              ))}
            </fieldset>
          </div>
          <FieldRow>
            <TextField label="Wait before calling, minutes" name="delayMinutes" type="number" min={0} max={1440} required defaultValue={a.delayMinutes} />
            <TextField label={`Only orders over ${currencySymbol()}`} name="minTotal" type="number" min={0} step="0.01" defaultValue={toTaka(a.minTotalPaisa)} />
            <TextField label="Tries" name="maxAttempts" type="number" min={1} max={5} required defaultValue={a.maxAttempts} />
            <TextField label="Minutes between tries" name="retryMinutes" type="number" min={5} max={1440} required defaultValue={a.retryMinutes} />
            <TextField label="Call from, hour" name="fromHour" type="number" min={0} max={23} required defaultValue={a.fromHour} />
            <TextField label="Until, hour" name="toHour" type="number" min={1} max={24} required defaultValue={a.toHour} />
          </FieldRow>
          <SelectField label="Voice" name="language" defaultValue={a.language} options={VOICES} />
          <TextareaField label="What the call says" name="script" rows={5} required lang={a.language.slice(0, 2)} defaultValue={a.script} help="{name}, {shop}, {order}, {total} and {items} are filled in." />
          <FieldRow>
            <TextField label="Key to confirm" name="confirmKey" required maxLength={1} pattern="[0-9*#]" defaultValue={a.confirmKey} />
            <TextField label="Key to cancel" name="cancelKey" maxLength={1} pattern="[0-9*#]" defaultValue={a.cancelKey} />
            <TextField label="Key to talk to someone" name="agentKey" maxLength={1} pattern="[0-9*#]" defaultValue={a.agentKey} />
            <TextField label="Put them through to" name="agentNumber" inputMode="tel" placeholder="01XXXXXXXXX" defaultValue={a.agentNumber} />
          </FieldRow>
        </fieldset>
        {editable && (
          <Actions>
            <Button type="submit" busy={save.busy}>
              Save
            </Button>
          </Actions>
        )}
      </Form>
    </Modal>
  );
}
