import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { configFromEnv, createChatHandler } from "./chatHandler";

const DEV_ORIGINS = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:4173",
  "http://127.0.0.1:4173",
];

// Serves /api/chat from the Vite dev and preview servers so `npm run dev`
// exercises the same handler the serverless function uses.
export function createChatMiddleware(env: Record<string, string | undefined>) {
  const config = configFromEnv(env);
  const handleChat = createChatHandler({
    ...config,
    allowedOrigins: [...config.allowedOrigins, ...DEV_ORIGINS],
  });

  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const path = (req.url ?? "").split("?")[0];
    if (path !== "/api/chat") return next();

    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) {
      if (typeof value === "string") headers.set(name, value);
      else if (Array.isArray(value)) headers.set(name, value.join(", "));
    }
    headers.set("x-forwarded-for", req.socket.remoteAddress ?? "local");
    const hasBody = req.method !== "GET" && req.method !== "HEAD";
    const request = new Request(`http://${req.headers.host ?? "localhost"}${req.url}`, {
      method: req.method,
      headers,
      body: hasBody ? (Readable.toWeb(req) as ReadableStream<Uint8Array>) : undefined,
      duplex: "half",
    } as RequestInit);

    const response = await handleChat(request);
    res.statusCode = response.status;
    response.headers.forEach((value, name) => res.setHeader(name, value));
    res.end(Buffer.from(await response.arrayBuffer()));
  };
}
