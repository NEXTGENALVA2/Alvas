"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { confirmAction } from "@/components/ui/confirm";
import { Check, FieldRow, Form, Input, TextareaField, TextField } from "@/components/ui/form";
import { Loaded } from "@/components/ui/loaded";
import { Actions, Modal } from "@/components/ui/modal";
import { Empty } from "@/components/ui/page";
import { Table, Td, Tr } from "@/components/ui/table";
import { api, withQuery } from "@/lib/api";
import { currencySymbol, money } from "@/lib/format";
import { useAction, useApi } from "@/lib/query";
import { useSession } from "@/lib/session";

interface Zone {
  id: string;
  name: string;
  chargePaisa: number;
  chargeTaka: number;
  days: string | null;
  keywords: string[];
  isDefault: boolean;
}

/** Delivery areas, what each costs, and the words in an address that pick it. */
export function DeliveryCharges() {
  const { can, flag } = useSession();
  const editable = can("settings", "manage");
  const zones = useApi<Zone[]>("/delivery-zones");
  const [editing, setEditing] = useState<Zone | "new" | null>(null);
  const [answer, setAnswer] = useState<string | null>(null);
  const check = useAction((address: string) => api.get<Zone | null>(withQuery("/delivery-charge", { address })));
  const remove = useAction((id: string) => api.del(`/delivery-zones/${id}`), { refresh: ["delivery-zones"], done: "Area deleted." });
  return (
    <div className="grid gap-5">
      {editable && (
        <Button size="sm" icon="i-plus" className="justify-self-start" onClick={() => setEditing("new")}>
          Add an area
        </Button>
      )}
      <Loaded query={zones}>
        {(rows) =>
          rows.length ? (
            <Table head={["Area", { label: "Charge", num: true }, "Takes", "Words in the address", ...(editable ? [{ label: "Actions", hidden: true }] : [])]} caption="Delivery areas">
              {rows.map((z) => (
                <Tr key={z.id}>
                  <Td>
                    {z.name} {z.isDefault && <Chip tone="quiet">Everywhere else</Chip>}
                  </Td>
                  <Td num>{money(z.chargePaisa)}</Td>
                  <Td muted>{z.days}</Td>
                  <Td muted className="max-lg:order-last max-lg:col-span-2">
                    <span className="line-clamp-2">{z.keywords.join(", ")}</span>
                  </Td>
                  {editable && (
                    <Td className="whitespace-nowrap">
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="plain" onClick={() => setEditing(z)}>
                          Edit
                        </Button>
                        {flag("delete") && (
                          <Button size="sm" variant="plain" busy={remove.busyOn(z.id)} onClick={async () => (await confirmAction(`Delete ${z.name}?`, { action: "Delete", danger: true })) && void remove.run(z.id)}>
                            Delete
                          </Button>
                        )}
                      </div>
                    </Td>
                  )}
                </Tr>
              ))}
            </Table>
          ) : (
            <Empty title="No delivery areas yet">Add one for your city and one for everywhere else. Orders from chat, calls and the website use them.</Empty>
          )
        }
      </Loaded>
      <div className="grid max-w-xl gap-2">
        <h2 className="text-base">Try an address</h2>
        <Form
          className="flex gap-2"
          onSubmit={async ({ address }) => {
            if (!address) return;
            const z = await check.run(address);
            if (z !== undefined) setAnswer(z?.id ? `${z.name}: ${money(z.chargePaisa)}${z.days ? `, ${z.days}` : ""}` : "No area matches and none is the default, so delivery would be free.");
          }}
        >
          <Input name="address" aria-label="Customer address" placeholder="House 12, Road 5, Mirpur 10" className="min-w-0 flex-1" />
          <Button type="submit" variant="quiet" busy={check.busy}>
            Check
          </Button>
        </Form>
        <p aria-live="polite" className="min-h-5 text-sm text-ink-2">
          {answer}
        </p>
      </div>
      {editing && <ZoneDialog zone={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ZoneDialog({ zone: z, onClose }: { zone?: Zone; onClose: () => void }) {
  const [isDefault, setDefault] = useState(z?.isDefault ?? false);
  const save = useAction(
    (v: Record<string, string>) => {
      const body = { name: v.name, chargeTaka: Number(v.charge), days: v.days, keywords: v.keywords.split(/[,\n]/).map((x) => x.trim().toLowerCase()).filter(Boolean), isDefault };
      return z ? api.patch(`/delivery-zones/${z.id}`, body) : api.post("/delivery-zones", body);
    },
    { refresh: ["delivery-zones"], done: "Saved." },
  );
  return (
    <Modal title={z ? z.name : "Add a delivery area"} size="sm" onClose={onClose}>
      <Form onSubmit={async (v) => (await save.run(v)) !== undefined && onClose()}>
        <TextField label="Area" name="name" required defaultValue={z?.name} placeholder="Inside Dhaka" />
        <FieldRow>
          <TextField label={`Charge ${currencySymbol()}`} name="charge" type="number" min="0" step="0.01" required defaultValue={z?.chargeTaka} />
          <TextField label="Takes" name="days" defaultValue={z?.days ?? ""} placeholder="1 to 2 days" />
        </FieldRow>
        <TextareaField label="Words in the address" name="keywords" defaultValue={z?.keywords.join(", ")} placeholder="dhaka, ঢাকা, mirpur, uttara" help="Separated by commas. An address with one of these gets this charge." />
        <Check checked={isDefault} onChange={(e) => setDefault(e.target.checked)} help="Used when no area matches">
          Use it everywhere else
        </Check>
        <Actions>
          <Button type="submit" busy={save.busy}>
            Save
          </Button>
        </Actions>
      </Form>
    </Modal>
  );
}
