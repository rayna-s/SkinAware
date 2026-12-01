export const MAX_MESSAGE_CHARS = 500;
export const MAX_SUGGESTIONS = 3;

export interface ChatRequest {
  message: string;
}

export interface ChatSuggestion {
  id: string;
  why: string;
}

export interface ChatResponse {
  source: "openai" | "sample";
  reply: string;
  suggestions: ChatSuggestion[];
}

export interface ChatError {
  error: string;
}
