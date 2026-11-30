import { defineConfig, type Plugin } from "vitest/config";
import react from "@vitejs/plugin-react";
import { createChatMiddleware } from "./server/devMiddleware";

function chatApi(): Plugin {
  return {
    name: "skinaware-chat-api",
    configureServer(server) {
      server.middlewares.use(createChatMiddleware(process.env));
    },
    configurePreviewServer(server) {
      server.middlewares.use(createChatMiddleware(process.env));
    },
  };
}

export default defineConfig({
  plugins: [react(), chatApi()],
  base: "./",
  test: {
    environment: "jsdom",
  },
});
