import { CONDITION_BY_ID } from "../src/data/conditions.js";
import {
  MAX_MESSAGE_CHARS,
  MAX_SUGGESTIONS,
  type ChatResponse,
  type ChatSuggestion,
} from "../src/lib/chatContract.js";
import { matchDescription } from "../src/lib/describe.js";
import { askOpenAI, DEFAULT_MODEL, UpstreamError } from "./openai.js";
import { createRateLimiter, type RateLimiter } from "./rateLimit.js";

export const MAX_BODY_BYTES = 4096;
const MAX_REPLY_CHARS = 1200;
const MAX_WHY_CHARS = 240;
const DEFAULT_ALLOWED_ORIGINS = ["https://rayna-s.github.io"];

export interface ChatHandlerConfig {
  apiKey?: string;
  model?: string;
  allowedOrigins: string[];
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  rateLimiter?: RateLimiter;
  logger?: Pick<Console, "warn">;
}

type Env = Record<string, string | undefined>;

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function configFromEnv(env: Env): ChatHandlerConfig {
  const origins = (env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  return {
    apiKey: env.OPENAI_API_KEY?.trim() || undefined,
    model: env.OPENAI_MODEL?.trim() || DEFAULT_MODEL,
    allowedOrigins: origins.length > 0 ? origins : DEFAULT_ALLOWED_ORIGINS,
    timeoutMs: positiveInt(env.OPENAI_TIMEOUT_MS, 15_000),
    rateLimiter: createRateLimiter({
      perClient: positiveInt(env.CHAT_RATE_LIMIT_PER_MINUTE, 8),
      global: positiveInt(env.CHAT_GLOBAL_LIMIT_PER_MINUTE, 60),
      windowMs: 60_000,
    }),
  };
}

function json(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      vary: "Origin",
      ...headers,
    },
  });
}

function corsHeaders(origin: string): Record<string, string> {
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    "access-control-max-age": "600",
  };
}

function isAllowedOrigin(origin: string | null, requestUrl: string, allowed: string[]): origin is string {
  if (!origin) return false;
  if (allowed.includes(origin)) return true;
  try {
    return new URL(requestUrl).origin === origin;
  } catch {
    return false;
  }
}

function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
}

async function readLimited(request: Request, limit: number): Promise<string | null> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function parseMessage(body: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const message = (parsed as { message?: unknown }).message;
  if (typeof message !== "string") return null;
  const trimmed = message.trim();
  if (!trimmed || trimmed.length > MAX_MESSAGE_CHARS) return null;
  return trimmed;
}

export function sanitizeModelOutput(raw: unknown): Omit<ChatResponse, "source"> {
  const value = (raw && typeof raw === "object" ? raw : {}) as {
    reply?: unknown;
    suggestions?: unknown;
  };
  const reply =
    typeof value.reply === "string" && value.reply.trim()
      ? value.reply.trim().slice(0, MAX_REPLY_CHARS)
      : "I could not match that description. Please have a qualified health professional examine the person.";
  const suggestions: ChatSuggestion[] = [];
  if (Array.isArray(value.suggestions)) {
    for (const item of value.suggestions) {
      const id = (item as { id?: unknown })?.id;
      const why = (item as { why?: unknown })?.why;
      if (typeof id !== "string" || !CONDITION_BY_ID[id]) continue;
      if (suggestions.some((existing) => existing.id === id)) continue;
      suggestions.push({ id, why: typeof why === "string" ? why.trim().slice(0, MAX_WHY_CHARS) : "" });
      if (suggestions.length === MAX_SUGGESTIONS) break;
    }
  }
  return { reply, suggestions };
}

export function sampleResponse(message: string): ChatResponse {
  const local = matchDescription(message, MAX_SUGGESTIONS);
  const body =
    local.matches.length > 0
      ? "These are keyword matches from SkinAware's own reference pages to compare against."
      : "No SkinAware reference page matched those words. Try describing colour, texture, and symptoms.";
  return {
    source: "sample",
    reply: `Sample response: the AI assistant is not configured on this server. ${body} This is not a diagnosis. Please have a qualified health professional examine the person.`,
    suggestions: local.matches.map((match) => ({ id: match.id, why: match.reason })),
  };
}

export function createChatHandler(config: ChatHandlerConfig) {
  const fetchImpl = config.fetchImpl ?? fetch;
  const logger = config.logger ?? console;
  const rateLimiter =
    config.rateLimiter ?? createRateLimiter({ perClient: 8, global: 60, windowMs: 60_000 });

  return async function handleChat(request: Request): Promise<Response> {
    const origin = request.headers.get("origin");
    if (!isAllowedOrigin(origin, request.url, config.allowedOrigins)) {
      return json({ error: "Forbidden." }, 403);
    }
    const cors = corsHeaders(origin);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: { ...cors, vary: "Origin" } });
    }
    if (request.method !== "POST") {
      return json({ error: "Method not allowed." }, 405, { ...cors, allow: "POST, OPTIONS" });
    }
    if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
      return json({ error: "Unsupported content type." }, 415, cors);
    }
    if (!rateLimiter.allow(clientKey(request))) {
      return json({ error: "Too many requests. Please wait a minute and try again." }, 429, {
        ...cors,
        "retry-after": "60",
      });
    }

    const body = await readLimited(request, MAX_BODY_BYTES);
    if (body === null) {
      return json({ error: "Message is too long." }, 413, cors);
    }
    const message = parseMessage(body);
    if (message === null) {
      return json(
        { error: `Please describe what you are seeing in 1 to ${MAX_MESSAGE_CHARS} characters.` },
        400,
        cors,
      );
    }

    if (!config.apiKey) {
      return json(sampleResponse(message), 200, cors);
    }

    try {
      const raw = await askOpenAI(message, {
        apiKey: config.apiKey,
        model: config.model ?? DEFAULT_MODEL,
        timeoutMs: config.timeoutMs ?? 15_000,
        fetchImpl,
      });
      const result: ChatResponse = { source: "openai", ...sanitizeModelOutput(raw) };
      return json(result, 200, cors);
    } catch (error) {
      const kind = error instanceof UpstreamError ? error.kind : "upstream";
      const status = error instanceof UpstreamError ? error.status : undefined;
      logger.warn(`chat proxy: ${kind} failure${status ? ` (status ${status})` : ""}`);
      return json(
        { error: "The assistant is unavailable right now. Please try again later." },
        kind === "timeout" ? 504 : 502,
        cors,
      );
    }
  };
}
