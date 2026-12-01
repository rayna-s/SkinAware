import { RESPONSE_SCHEMA, SYSTEM_PROMPT } from "./systemPrompt.js";

export const OPENAI_URL = "https://api.openai.com/v1/chat/completions";
export const DEFAULT_MODEL = "gpt-4o-mini";

export class UpstreamError extends Error {
  readonly kind: "timeout" | "upstream";
  readonly status?: number;

  constructor(kind: "timeout" | "upstream", status?: number) {
    super(kind === "timeout" ? "upstream timeout" : "upstream error");
    this.kind = kind;
    this.status = status;
  }
}

export interface OpenAIOptions {
  apiKey: string;
  model: string;
  timeoutMs: number;
  fetchImpl: typeof fetch;
}

// The request body carries only the fixed system prompt and the user's text.
// No `user`, metadata, or other identifiers are sent, and `store: false` opts
// out of stored completions.
export function buildOpenAIBody(message: string, model: string) {
  return {
    model,
    store: false,
    max_completion_tokens: 400,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: message },
    ],
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "skinaware_matches",
        strict: true,
        schema: RESPONSE_SCHEMA,
      },
    },
  };
}

export async function askOpenAI(
  message: string,
  { apiKey, model, timeoutMs, fetchImpl }: OpenAIOptions,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchImpl(OPENAI_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(buildOpenAIBody(message, model)),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const name = (error as { name?: string } | null)?.name;
    throw new UpstreamError(name === "TimeoutError" || name === "AbortError" ? "timeout" : "upstream");
  }

  if (!response.ok) throw new UpstreamError("upstream", response.status);

  try {
    const data = (await response.json()) as {
      choices?: { message?: { content?: string | null; refusal?: string | null } }[];
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new UpstreamError("upstream");
    return JSON.parse(content);
  } catch (error) {
    if (error instanceof UpstreamError) throw error;
    const name = (error as { name?: string } | null)?.name;
    throw new UpstreamError(name === "TimeoutError" || name === "AbortError" ? "timeout" : "upstream");
  }
}
