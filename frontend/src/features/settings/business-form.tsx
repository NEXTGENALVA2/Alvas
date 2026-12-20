"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldRow, Form, SelectField, TextField } from "@/components/ui/form";
import { Actions } from "@/components/ui/modal";
import { Alert } from "@/components/ui/page";
import { api } from "@/lib/api";
import { COUNTRY_OPTIONS, currencyOf } from "@/lib/countries";
import { useAction } from "@/lib/query";
import { useSession } from "@/lib/session";

/** Every time zone the browser knows, with the current one always in the list. */
function timeZones(current: string) {
  const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  return [...new Set([current, ...all])].sort().map((z) => [z, z.replace(/_/g, " ")] as const);
}

export function BusinessForm({ editable }: { editable: boolean }) {
  const { workspace: w } = useSession();
  const [currency, setCurrency] = useState(w.currency);
  const save = useAction((v: Record<string, string>) => api.patch("/workspace", { name: v.name, place: v.place, country: v.country, currency: v.currency.toUpperCase(), timezone: v.timezone }), {
    // The currency changes how every amount is written.
    refresh: ["workspace", "auth", "reports", "accounts", "dashboard", "products", "orders", "ads", "team"],
    done: "Saved.",
  });
  return (
    <Form className="max-w-xl gap-4" onSubmit={(v) => save.run(v)}>
      <fieldset disabled={!editable} className="grid gap-4">
        <TextField label="Shop name" name="name" required minLength={2} defaultValue={w.name} help="On invoices, receipts, your website and in the AI's answers." />
        <TextField label="Place" name="place" defaultValue={w.place ?? ""} placeholder="Motalib Plaza, Dhaka" />
        <FieldRow>
          <SelectField label="Country" name="country" defaultValue={w.country} options={COUNTRY_OPTIONS} onChange={(e) => setCurrency(currencyOf(e.target.value))} />
          <TextField label="Currency" name="currency" required pattern="[A-Za-z]{3}" maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} help="Three letters, such as BDT or USD." inputClassName="fig" />
        </FieldRow>
        <SelectField label="Time zone" name="timezone" defaultValue={w.timezone} options={timeZones(w.timezone)} help="Decides when a day starts in reports, and when posts and calls go out." />
      </fieldset>
      {currency !== w.currency && (
        <Alert tone="hold" title={`Amounts will show in ${currency || "the new currency"}`}>
          The numbers stay as they are: nothing is converted. Check your prices and delivery charges afterwards.
        </Alert>
      )}
      {editable && (
        <Actions>
          <Button type="submit" busy={save.busy}>
            Save
          </Button>
        </Actions>
      )}
    </Form>
  );
}
