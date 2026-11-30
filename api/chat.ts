import { configFromEnv, createChatHandler } from "../server/chatHandler";

const handleChat = createChatHandler(configFromEnv(process.env));

export async function POST(request: Request): Promise<Response> {
  return handleChat(request);
}

export async function OPTIONS(request: Request): Promise<Response> {
  return handleChat(request);
}
