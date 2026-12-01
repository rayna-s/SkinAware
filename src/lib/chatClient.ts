import type { ChatResponse } from "./chatContract";

const CLIENT_TIMEOUT_MS = 20_000;

export const CHAT_API_URL = import.meta.env.VITE_CHAT_API_URL || "api/chat";

export class ChatRequestError extends Error {}

function isChatResponse(value: unknown): value is ChatResponse {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<ChatResponse>;
  return (
    (candidate.source === "openai" || candidate.source === "sample") &&
    typeof candidate.reply === "string" &&
    Array.isArray(candidate.suggestions)
  );
}

export async function sendChat(
  message: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ChatResponse> {
  let response: Response;
  try {
    response = await fetchImpl(CHAT_API_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message }),
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(CLIENT_TIMEOUT_MS),
    });
  } catch {
    throw new ChatRequestError("The assistant could not be reached.");
  }

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const serverMessage =
      response.status !== 404 && data && typeof (data as { error?: unknown }).error === "string"
        ? (data as { error: string }).error
        : "The assistant could not be reached.";
    throw new ChatRequestError(serverMessage);
  }
  if (!isChatResponse(data)) {
    throw new ChatRequestError("The assistant could not be reached.");
  }
  return data;
}
