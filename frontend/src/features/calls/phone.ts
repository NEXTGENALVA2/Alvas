"use client";

import { useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { toast, toastError } from "@/components/ui/toast";
import type { Call } from "@/lib/types";

/** The browser phone: rings for customers' calls and dials out. Twilio carries real calls; a demo line pretends. */

export interface PhoneSetup {
  connected: boolean;
  softphone?: "twilio" | "demo" | (string & {});
  token?: string | null;
  sdkUrl?: string | null;
  number?: string | null;
}

interface TwilioCall {
  accept(): void;
  reject(): void;
  disconnect(): void;
  mute(on: boolean): void;
  on(event: string, fn: () => void): void;
}
interface TwilioDevice {
  register(): Promise<void>;
  connect(opts: { params: Record<string, string> }): Promise<TwilioCall>;
  updateToken(token: string): void;
  on(event: string, fn: (arg: never) => void): void;
}
declare global {
  interface Window {
    Twilio?: { Device: new (token: string, opts: object) => TwilioDevice };
  }
}

export interface ActiveCall {
  id: string;
  name: string | null;
  number: string;
  direction: "IN" | "OUT";
  live: boolean;
  answeredAt: number | null;
  muted: boolean;
}
interface PhoneState {
  setup: PhoneSetup | null;
  ringing: Call | null;
  active: ActiveCall | null;
}

const initial: PhoneState = { setup: null, ringing: null, active: null };
let state = initial;
const listeners = new Set<() => void>();
const set = (change: Partial<PhoneState>) => {
  state = { ...state, ...change };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const usePhone = () => useSyncExternalStore(subscribe, () => state, () => initial);

let device: TwilioDevice | null = null;
let incoming: TwilioCall | null = null;
let line: TwilioCall | null = null;
let ringTimer: ReturnType<typeof setInterval> | undefined;

function ring(on: boolean) {
  clearInterval(ringTimer);
  ringTimer = undefined;
  if (!on) return;
  try {
    const audio = new AudioContext();
    const beep = () => {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.frequency.value = 660;
      gain.gain.value = 0.05;
      osc.connect(gain).connect(audio.destination);
      osc.start();
      osc.stop(audio.currentTime + 0.35);
    };
    beep();
    ringTimer = setInterval(beep, 1400);
  } catch {
    // No sound allowed yet: the banner still shows.
  }
}

const loadScript = (src: string) =>
  new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Could not load the Twilio softphone"));
    document.head.append(s);
  });

/** Find out which phone line the shop uses and, for Twilio, get this browser ready to ring. */
export async function setupPhone(force = false): Promise<PhoneSetup> {
  if (state.setup && !force) return state.setup;
  const setup = await api.get<PhoneSetup>("/calls/setup");
  set({ setup });
  if (setup.connected && setup.softphone === "twilio" && setup.token && !device) {
    if (!window.Twilio?.Device && setup.sdkUrl) await loadScript(setup.sdkUrl);
    if (!window.Twilio) throw new Error("Could not load the Twilio softphone");
    const dev = new window.Twilio.Device(setup.token, { closeProtection: true });
    dev.on("incoming", (call: TwilioCall) => {
      incoming = call;
      const gone = () => {
        incoming = null;
      };
      call.on("cancel", gone);
      call.on("disconnect", gone);
    });
    dev.on("tokenWillExpire", () => {
      void api.get<PhoneSetup>("/calls/setup").then((s) => s.token && dev.updateToken(s.token));
    });
    dev.on("error", (e: Error) => toast(`Phone: ${e.message}`));
    await dev.register();
    device = dev;
  }
  return setup;
}

async function end(byProvider: boolean) {
  const a = state.active;
  if (!a) return;
  line = null;
  set({ active: null });
  // Twilio reports the end itself; the demo line needs us to say so.
  if (!byProvider || state.setup?.softphone !== "twilio") await api.patch(`/calls/${a.id}`, { status: "COMPLETED" }).catch(() => undefined);
}

function connected(id: string) {
  if (state.active?.id !== id) return;
  set({ active: { ...state.active, live: true, answeredAt: Date.now() } });
  void api.patch(`/calls/${id}`, { status: "IN_PROGRESS" }).catch(() => undefined);
}

/** Pick up the ringing call. Returns its id so the app can open its page. */
export function answerCall(): string | null {
  const r = state.ringing;
  if (!r) return null;
  ring(false);
  if (incoming) {
    line = incoming;
    line.accept();
    line.on("disconnect", () => void end(true));
  }
  set({ ringing: null, active: { id: r.id, name: r.contact?.name ?? null, number: r.from, direction: "IN", live: true, answeredAt: Date.now(), muted: false } });
  api.patch(`/calls/${r.id}`, { status: "IN_PROGRESS" }).catch(toastError);
  return r.id;
}

export function declineCall() {
  const r = state.ringing;
  if (!r) return;
  ring(false);
  incoming?.reject();
  incoming = null;
  set({ ringing: null });
  void api.patch(`/calls/${r.id}`, { status: "MISSED" }).catch(() => undefined);
}

export function hangUp() {
  line?.disconnect();
  return end(false);
}

export function toggleMute() {
  if (!state.active || !line) return;
  const muted = !state.active.muted;
  line.mute(muted);
  set({ active: { ...state.active, muted } });
}

/** Call a number. Returns "no-line" when the shop has not connected a phone line yet. */
export async function dial(number: string, contactId?: string | null, name?: string | null): Promise<"ok" | "no-line" | "failed"> {
  try {
    const setup = await setupPhone();
    if (!setup.connected) return "no-line";
    if (state.active) {
      toast("Finish the current call first.");
      return "failed";
    }
    const call = await api.post<Call>("/calls", { to: number, contactId: contactId || undefined });
    set({ active: { id: call.id, name: name ?? call.contact?.name ?? null, number, direction: "OUT", live: false, answeredAt: null, muted: false } });
    if (setup.softphone === "twilio" && device) {
      line = await device.connect({ params: { To: number, CallRef: call.id } });
      line.on("accept", () => connected(call.id));
      line.on("disconnect", () => void end(true));
      line.on("cancel", () => void end(true));
    } else {
      // Demo line: pretend the customer picks up.
      setTimeout(() => connected(call.id), 1800);
    }
    return "ok";
  } catch (err) {
    toastError(err);
    return "failed";
  }
}

const ENDED = ["COMPLETED", "MISSED", "BUSY", "NO_ANSWER", "FAILED"];
export function onIncoming(call: Call) {
  if (call.direction !== "IN" || call.status !== "RINGING" || state.active) return;
  set({ ringing: call });
  ring(true);
}
export function onCallUpdated(call: Call, myId: string) {
  if (state.ringing?.id === call.id && call.status !== "RINGING") {
    ring(false);
    set({ ringing: null });
    if (call.status === "IN_PROGRESS" && call.agentId && call.agentId !== myId) toast(`${call.contact?.name ?? call.from} was answered by a teammate.`);
  }
  if (state.active?.id === call.id && ENDED.includes(call.status)) {
    line = null;
    set({ active: null });
  }
}
