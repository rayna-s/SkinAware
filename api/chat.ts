// Vercel runs this file's compiled ESM output directly, so every relative
// import reachable from here needs an explicit .js extension.
import { configFromEnv, createChatHandler } from "../server/chatHandler.js";

const handleChat = createChatHandler(configFromEnv(process.env));

export async function POST(request: Request): Promise<Response> {
  return handleChat(request);
}

export async function OPTIONS(request: Request): Promise<Response> {
  return handleChat(request);
}
