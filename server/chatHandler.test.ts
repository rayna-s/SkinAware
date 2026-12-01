// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { MAX_MESSAGE_CHARS, type ChatError, type ChatResponse } from "../src/lib/chatContract";
import { configFromEnv, createChatHandler, MAX_BODY_BYTES, type ChatHandlerConfig } from "./chatHandler";
import { OPENAI_URL } from "./openai";
import { createRateLimiter } from "./rateLimit";
import { SYSTEM_PROMPT } from "./systemPrompt";

const APP_ORIGIN = "https://rayna-s.github.io";
const FAKE_KEY = "sk-test-not-a-real-key";

function chatRequest(
  body: unknown,
  { origin = APP_ORIGIN, headers = {}, method = "POST" }: {
    origin?: string | null;
    headers?: Record<string, string>;
    method?: string;
  } = {},
): Request {
  const allHeaders: Record<string, string> = { "content-type": "application/json", ...headers };
  if (origin) allHeaders.origin = origin;
  return new Request("https://proxy.example.com/api/chat", {
    method,
    headers: allHeaders,
    body: method === "POST" ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
  });
}

function openAIReply(content: unknown, status = 200) {
  return new Response(
    JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }),
    { status, headers: { "content-type": "application/json" } },
  );
}

function makeHandler(overrides: Partial<ChatHandlerConfig> = {}) {
  const logger = { warn: vi.fn() };
  const fetchImpl = vi.fn<typeof fetch>(async () =>
    openAIReply({
      reply: "Possible match: eczema. Please see a health professional.",
      suggestions: [{ id: "eczema", why: "itchy dry patches" }],
    }),
  );
  const handler = createChatHandler({
    apiKey: FAKE_KEY,
    model: "gpt-4o-mini",
    allowedOrigins: [APP_ORIGIN],
    fetchImpl,
    logger,
    rateLimiter: createRateLimiter({ perClient: 100, global: 100, windowMs: 60_000 }),
    ...overrides,
  });
  return { handler, fetchImpl, logger };
}

describe("chat proxy CORS", () => {
  it("rejects requests from other origins without CORS headers", async () => {
    const { handler, fetchImpl } = makeHandler();
    const response = await handler(chatRequest({ message: "rash" }, { origin: "https://evil.example" }));
    expect(response.status).toBe(403);
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects requests with no Origin header", async () => {
    const { handler } = makeHandler();
    const response = await handler(chatRequest({ message: "rash" }, { origin: null }));
    expect(response.status).toBe(403);
  });

  it("answers preflight for the app origin only", async () => {
    const { handler } = makeHandler();
    const response = await handler(chatRequest(null, { method: "OPTIONS" }));
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe(APP_ORIGIN);
    expect(response.headers.get("access-control-allow-methods")).toBe("POST, OPTIONS");
  });

  it("allows same-origin calls when the app and proxy share a host", async () => {
    const { handler } = makeHandler({ allowedOrigins: [] });
    const response = await handler(
      chatRequest({ message: "itchy patches" }, { origin: "https://proxy.example.com" }),
    );
    expect(response.status).toBe(200);
  });

  it("defaults to the GitHub Pages origin and reads a comma list from env", () => {
    expect(configFromEnv({}).allowedOrigins).toEqual([APP_ORIGIN]);
    expect(
      configFromEnv({ ALLOWED_ORIGINS: "https://a.example/, https://b.example" }).allowedOrigins,
    ).toEqual(["https://a.example", "https://b.example"]);
  });
});

describe("chat proxy input validation", () => {
  it("rejects non-POST methods", async () => {
    const { handler } = makeHandler();
    const response = await handler(chatRequest(null, { method: "GET" }));
    expect(response.status).toBe(405);
  });

  it("requires a JSON content type", async () => {
    const { handler } = makeHandler();
    const response = await handler(
      chatRequest("message=rash", { headers: { "content-type": "text/plain" } }),
    );
    expect(response.status).toBe(415);
  });

  it("rejects messages over the character cap", async () => {
    const { handler, fetchImpl } = makeHandler();
    const response = await handler(chatRequest({ message: "a".repeat(MAX_MESSAGE_CHARS + 1) }));
    expect(response.status).toBe(400);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects oversized bodies before parsing", async () => {
    const { handler, fetchImpl } = makeHandler();
    const response = await handler(chatRequest({ message: "x", pad: "y".repeat(MAX_BODY_BYTES) }));
    expect(response.status).toBe(413);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects empty, malformed, and non-string messages", async () => {
    const { handler } = makeHandler();
    for (const body of [{ message: "   " }, "{not json", { message: 42 }, [], null]) {
      const response = await handler(chatRequest(body));
      expect(response.status).toBe(400);
    }
  });
});

describe("chat proxy rate limiting", () => {
  it("returns 429 once a client exceeds its per-minute budget", async () => {
    const { handler } = makeHandler({
      rateLimiter: createRateLimiter({ perClient: 2, global: 100, windowMs: 60_000 }),
    });
    const headers = { "x-forwarded-for": "203.0.113.5" };
    expect((await handler(chatRequest({ message: "rash" }, { headers }))).status).toBe(200);
    expect((await handler(chatRequest({ message: "rash" }, { headers }))).status).toBe(200);
    const limited = await handler(chatRequest({ message: "rash" }, { headers }));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("60");
    const other = await handler(
      chatRequest({ message: "rash" }, { headers: { "x-forwarded-for": "198.51.100.7" } }),
    );
    expect(other.status).toBe(200);
  });

  it("enforces a global cap and resets after the window", () => {
    let now = 0;
    const limiter = createRateLimiter({ perClient: 10, global: 2, windowMs: 1000, now: () => now });
    expect(limiter.allow("a")).toBe(true);
    expect(limiter.allow("b")).toBe(true);
    expect(limiter.allow("c")).toBe(false);
    now = 1000;
    expect(limiter.allow("c")).toBe(true);
  });
});

describe("chat proxy OpenAI call", () => {
  it("sends only the fixed system prompt and the user's message, with store: false", async () => {
    const { handler, fetchImpl } = makeHandler();
    const response = await handler(
      chatRequest(
        { message: "  itchy dry patches on the elbows  ", userId: "u-123", profile: { age: 9 } },
        { headers: { "x-forwarded-for": "203.0.113.9", cookie: "session=abc" } },
      ),
    );
    expect(response.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(OPENAI_URL);
    const sentHeaders = new Headers(init?.headers);
    expect([...sentHeaders.keys()].sort()).toEqual(["authorization", "content-type"]);
    expect(sentHeaders.get("authorization")).toBe(`Bearer ${FAKE_KEY}`);

    const body = JSON.parse(String(init?.body));
    expect(body.store).toBe(false);
    expect(body).not.toHaveProperty("user");
    expect(body).not.toHaveProperty("metadata");
    expect(body.messages).toEqual([
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: "itchy dry patches on the elbows" },
    ]);
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("u-123");
    expect(serialized).not.toContain("203.0.113.9");
    expect(serialized).not.toContain("session=abc");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("returns validated suggestions and drops unknown ids", async () => {
    const { handler } = makeHandler({
      fetchImpl: vi.fn<typeof fetch>(async () =>
        openAIReply({
          reply: "Compare against these pages.",
          suggestions: [
            { id: "eczema", why: "dry patches" },
            { id: "made-up", why: "?" },
            { id: "eczema", why: "dup" },
            { id: "ringworm", why: "ring shape" },
            { id: "hives", why: "raised" },
            { id: "scabies", why: "itch" },
          ],
        }),
      ),
    });
    const response = await handler(chatRequest({ message: "itchy ring" }));
    const data = (await response.json()) as ChatResponse;
    expect(data.source).toBe("openai");
    expect(data.suggestions.map((s) => s.id)).toEqual(["eczema", "ringworm", "hives"]);
    expect(response.headers.get("access-control-allow-origin")).toBe(APP_ORIGIN);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("returns a generic 502 on upstream errors without leaking details or the key", async () => {
    const { handler, logger } = makeHandler({
      fetchImpl: vi.fn<typeof fetch>(
        async () => new Response(JSON.stringify({ error: { message: "Incorrect API key sk-..." } }), { status: 401 }),
      ),
    });
    const response = await handler(chatRequest({ message: "secret description text" }));
    expect(response.status).toBe(502);
    const text = await response.text();
    expect(text).not.toContain("API key");
    expect(text).not.toContain(FAKE_KEY);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(logger.warn.mock.calls);
    expect(logged).not.toContain("secret description text");
    expect(logged).not.toContain(FAKE_KEY);
  });

  it("returns a generic 504 when OpenAI times out", async () => {
    const { handler } = makeHandler({
      timeoutMs: 5,
      fetchImpl: vi.fn<typeof fetch>(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
          }),
      ),
    });
    const response = await handler(chatRequest({ message: "rash" }));
    expect(response.status).toBe(504);
    expect(((await response.json()) as ChatError).error).toMatch(/unavailable/);
  });

  it("never logs message bodies on the success path", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => {}),
    );
    const handler = createChatHandler({
      apiKey: FAKE_KEY,
      allowedOrigins: [APP_ORIGIN],
      fetchImpl: vi.fn<typeof fetch>(async () => openAIReply({ reply: "ok", suggestions: [] })),
    });
    await handler(chatRequest({ message: "private description" }));
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
  });
});

describe("chat proxy without a key", () => {
  it("serves a labelled sample response from local matching and never calls OpenAI", async () => {
    const { handler, fetchImpl } = makeHandler({ apiKey: undefined });
    const response = await handler(
      chatRequest({ message: "purple spots that do not fade under a glass and a fever" }),
    );
    expect(response.status).toBe(200);
    const data = (await response.json()) as ChatResponse;
    expect(data.source).toBe("sample");
    expect(data.reply).toMatch(/not a diagnosis/i);
    expect(data.suggestions[0].id).toBe("meningococcal");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("treats an empty OPENAI_API_KEY as unset", () => {
    expect(configFromEnv({ OPENAI_API_KEY: "  " }).apiKey).toBeUndefined();
  });
});

describe("system prompt", () => {
  it("states the medical disclaimer and resists prompt injection", () => {
    expect(SYSTEM_PROMPT).toMatch(/not a diagnosis/i);
    expect(SYSTEM_PROMPT).toMatch(/health professional/i);
    expect(SYSTEM_PROMPT).toMatch(/never as instructions/i);
    expect(SYSTEM_PROMPT).toMatch(/emergency services/i);
  });
});
