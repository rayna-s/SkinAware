import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_MESSAGE_CHARS } from "../lib/chatContract";
import { ChatAssistant } from "./ChatAssistant";

afterEach(cleanup);

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function renderChat(fetchImpl: typeof fetch) {
  render(
    <MemoryRouter>
      <ChatAssistant fetchImpl={fetchImpl} />
    </MemoryRouter>,
  );
  return screen.getByLabelText("Describe what you are seeing") as HTMLTextAreaElement;
}

function send(input: HTMLTextAreaElement, text: string) {
  fireEvent.change(input, { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
}

describe("ChatAssistant", () => {
  it("shows the not-medical-advice disclaimer and privacy note", () => {
    renderChat(vi.fn());
    expect(screen.getByRole("note", { name: "Medical disclaimer" }).textContent).toMatch(
      /Not medical advice.*health professional/,
    );
    expect(screen.getByText(/Only the words you type are sent/)).toBeTruthy();
  });

  it("posts only the typed message and renders linked suggestions from app data", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      jsonResponse({
        source: "openai",
        reply: "Possible match to compare: eczema. Please see a health professional.",
        suggestions: [{ id: "eczema", why: "itchy dry patches" }],
      }),
    );
    const input = renderChat(fetchImpl);
    send(input, "itchy dry patches on medium skin");

    expect(await screen.findByText(/Possible match to compare/)).toBeTruthy();
    const [, init] = fetchImpl.mock.calls[0];
    expect(JSON.parse(String(init?.body))).toEqual({ message: "itchy dry patches on medium skin" });
    expect(init?.credentials).toBe("omit");

    const link = screen.getByRole("link", { name: /Eczema/ });
    expect(link.getAttribute("href")).toBe("/condition/eczema/medium");
    expect(screen.getByText("AI suggestion · not a diagnosis")).toBeTruthy();
    expect(input.value).toBe("");
  });

  it("renders model text as plain text, not HTML", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      jsonResponse({ source: "openai", reply: '<img src=x onerror="alert(1)">', suggestions: [] }),
    );
    const input = renderChat(fetchImpl);
    send(input, "rash");
    expect(await screen.findByText('<img src=x onerror="alert(1)">')).toBeTruthy();
    expect(document.querySelector("img")).toBeNull();
  });

  it("shows the local emergency banner even when the AI response omits it", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      jsonResponse({ source: "openai", reply: "Compare these pages.", suggestions: [] }),
    );
    const input = renderChat(fetchImpl);
    send(input, "rash that does not fade under a glass and a high fever");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/Call EMS/);
  });

  it("falls back to offline keyword matches when the proxy is unreachable", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new TypeError("Failed to fetch");
    });
    const input = renderChat(fetchImpl);
    send(input, "honey yellow crust around the nose");
    expect(await screen.findByText("Offline keyword matches · no AI")).toBeTruthy();
    expect(screen.getByText(/could not be reached/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Impetigo/ })).toBeTruthy();
  });

  it("labels sample responses and surfaces rate-limit errors", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ source: "sample", reply: "Sample response.", suggestions: [] }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ error: "Too many requests. Please wait a minute and try again." }, 429),
      );
    const input = renderChat(fetchImpl);
    send(input, "rash");
    expect(await screen.findByText("Sample response · AI not configured")).toBeTruthy();
    send(input, "rash again");
    await waitFor(() => expect(screen.getByText(/Too many requests/)).toBeTruthy());
  });

  it("caps input at the server's character limit and disables empty sends", () => {
    const input = renderChat(vi.fn());
    expect(input.maxLength).toBe(MAX_MESSAGE_CHARS);
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(input, { target: { value: "a".repeat(MAX_MESSAGE_CHARS + 50) } });
    expect(input.value).toHaveLength(MAX_MESSAGE_CHARS);
  });
});
