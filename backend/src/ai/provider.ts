import { env } from "../config/env.ts";
import type { AiProvider } from "./types.ts";
import { claudeProvider } from "./claude.ts";
import { mockProvider } from "./mock.ts";

export const ai: AiProvider = env.AI_PROVIDER === "claude" ? claudeProvider : mockProvider;
