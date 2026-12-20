"use client";

import { useEffect, useRef, useState } from "react";
import { Button, IconButton, TextButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { toastError } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { duration } from "@/lib/format";
import { useAction } from "@/lib/query";
import type { Message, Transcript } from "@/lib/types";

/** Drawn, not measured: a hint that this is sound. */
const WAVE = [5, 9, 14, 8, 12, 18, 10, 6, 13, 16, 9, 5, 11, 15, 7, 12, 8, 14, 6, 10];

/** The recording playing now, so starting one stops the other. */
let playing: HTMLAudioElement | null = null;

const isAudio = (m: NonNullable<Message["media"]>[number]) => m.type === "audio" || m.type === "voice" || Boolean(m.mime?.startsWith("audio/"));
export const isVoice = (m: Message) => m.type === "AUDIO" || Boolean(m.media?.some(isAudio));

/** A customer's voice message: listen to it, or have it written out. */
export function VoiceMessage({ message: m, demo, editable }: { message: Message; demo: boolean; editable: boolean }) {
  const transcript = m.meta?.transcript;
  const seconds = m.media?.find(isAudio)?.duration;
  const transcribe = useAction((again: boolean) => api.post<Transcript>(`/messages/${m.id}/transcribe`, again ? { again } : {}), {
    refresh: ["conversations"],
    done: (t) => (t.provider === "demo" ? "Demo transcript added. Add an OpenAI or Deepgram key for real ones." : "Voice message transcribed."),
  });
  return (
    <div className="grid min-w-56 gap-2">
      <div className="flex items-center gap-2">
        <PlayButton id={m.id} />
        <span aria-hidden="true" className="flex h-5 flex-1 items-center gap-0.5">
          {WAVE.map((h, i) => (
            <i key={i} className="w-0.75 rounded-full bg-current opacity-45" style={{ height: h }} />
          ))}
        </span>
        <span className="fig text-xs opacity-80">{seconds ? duration(seconds) : <Icon name="i-mic" size={14} />}</span>
      </div>
      {transcript ? (
        <>
          <p lang={transcript.lang} className="border-t border-current/20 pt-1.5 whitespace-pre-wrap">
            {transcript.text}
          </p>
          <p className="flex flex-wrap items-center gap-1 text-2xs opacity-75">
            <Icon name={transcript.provider === "demo" ? "i-alert" : "i-spark"} size={12} />
            {transcript.provider === "demo" ? "Sample text: add an OpenAI or Deepgram key for real transcripts" : "Transcribed by AI"}
            {editable && (
              <TextButton disabled={transcribe.busy} onClick={() => transcribe.run(true)}>
                {transcribe.busy ? "Listening…" : "Transcribe again"}
              </TextButton>
            )}
          </p>
        </>
      ) : (
        editable && (
          <Button size="sm" variant="quiet" icon="i-spark" busy={transcribe.busy} className="justify-self-start" onClick={() => transcribe.run(false)}>
            {transcribe.busy ? "Listening…" : demo ? "Transcribe (demo)" : "Transcribe"}
          </Button>
        )
      )}
    </div>
  );
}

function PlayButton({ id }: { id: string }) {
  const [state, setState] = useState<"idle" | "loading" | "playing">("idle");
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(
    () => () => {
      audio.current?.pause();
    },
    [],
  );
  const toggle = async () => {
    if (state === "playing") return audio.current?.pause();
    try {
      if (!audio.current) {
        setState("loading");
        const url = URL.createObjectURL(await api.blob(`/messages/${id}/audio`));
        const el = new Audio(url);
        el.addEventListener("play", () => setState("playing"));
        el.addEventListener("pause", () => setState("idle"));
        audio.current = el;
      }
      if (playing !== audio.current) playing?.pause();
      playing = audio.current;
      await audio.current.play();
    } catch (err) {
      setState("idle");
      toastError(err);
    }
  };
  return <IconButton icon={state === "playing" ? "i-pause" : "i-play"} size={16} label={state === "playing" ? "Pause" : "Play the voice message"} busy={state === "loading"} className="rounded-full bg-cotton shadow-edge" onClick={toggle} />;
}
