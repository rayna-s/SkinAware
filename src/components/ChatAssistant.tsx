import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { CONDITION_BY_ID } from "../data/conditions";
import { MAX_MESSAGE_CHARS, type ChatSuggestion } from "../lib/chatContract";
import { ChatRequestError, sendChat } from "../lib/chatClient";
import { matchDescription } from "../lib/describe";
import type { SkinTone } from "../types";

interface UserTurn {
  role: "user";
  text: string;
}

interface AssistantTurn {
  role: "assistant";
  text: string;
  kind: "openai" | "sample" | "offline";
  suggestions: ChatSuggestion[];
  emergencyWhy: string | null;
  tone: SkinTone | null;
}

type Turn = UserTurn | AssistantTurn;

export function ChatAssistant({ fetchImpl }: { fetchImpl?: typeof fetch }) {
  const [draft, setDraft] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [pending, setPending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (turns.length > 0) endRef.current?.scrollIntoView?.({ block: "end", behavior: "smooth" });
  }, [turns, pending]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const message = draft.trim();
    if (!message || pending) return;

    const local = matchDescription(message);
    setTurns((current) => [...current, { role: "user", text: message }]);
    setDraft("");
    setPending(true);

    let reply: AssistantTurn;
    try {
      const result = await sendChat(message, fetchImpl);
      reply = {
        role: "assistant",
        text: result.reply,
        kind: result.source,
        suggestions: result.suggestions.filter((item) => CONDITION_BY_ID[item.id]),
        emergencyWhy: local.emergencyWhy,
        tone: local.tone,
      };
    } catch (error) {
      const reason =
        error instanceof ChatRequestError ? error.message : "The assistant could not be reached.";
      reply = {
        role: "assistant",
        text: `${reason} Here are keyword matches from SkinAware's own pages instead. This is not a diagnosis.`,
        kind: "offline",
        suggestions: local.matches.map((match) => ({ id: match.id, why: match.reason })),
        emergencyWhy: local.emergencyWhy,
        tone: local.tone,
      };
    }
    setTurns((current) => [...current, reply]);
    setPending(false);
  }

  return (
    <div className="chat">
      <div className="chat-disclaimer" role="note" aria-label="Medical disclaimer">
        <strong>Not medical advice.</strong> This assistant points you to
        SkinAware reference pages that might match a description. It cannot
        diagnose. Always have a qualified health professional examine the
        person. Call emergency services right away for trouble breathing, grey
        or blue lips, collapse, or a rash that does not fade under a glass
        with fever.
      </div>
      <p className="chat-privacy">
        Only the words you type are sent to the AI provider (OpenAI) to write a
        reply. Do not include names, ages, schools, photos, or anything else
        that identifies someone.
      </p>

      <div className="chat-thread" aria-live="polite">
        {turns.length === 0 ? (
          <p className="chat-empty">
            Try: “purple patch on dark skin that does not fade when pressed,
            child has a fever” or “itchy dry scaly patches on the inside of the
            elbows”.
          </p>
        ) : null}
        {turns.map((turn, index) =>
          turn.role === "user" ? (
            <div className="chat-bubble user" key={index}>
              {turn.text}
            </div>
          ) : (
            <AssistantBubble turn={turn} key={index} />
          ),
        )}
        {pending ? <div className="chat-bubble assistant pending">Thinking…</div> : null}
      </div>

      <form className="chat-form" onSubmit={handleSubmit}>
        <label className="kicker" htmlFor="chat-input">
          Describe what you are seeing
        </label>
        <textarea
          id="chat-input"
          value={draft}
          maxLength={MAX_MESSAGE_CHARS}
          rows={3}
          placeholder="Colour, texture, where it is, skin tone, and any symptoms"
          onChange={(event) => setDraft(event.target.value.slice(0, MAX_MESSAGE_CHARS))}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <div className="chat-form-row">
          <span className="chat-count">
            {draft.length}/{MAX_MESSAGE_CHARS}
          </span>
          <button className="primary" type="submit" disabled={pending || !draft.trim()}>
            {pending ? "Sending…" : "Send"}
          </button>
        </div>
      </form>
      <div ref={endRef} />
    </div>
  );
}

function AssistantBubble({ turn }: { turn: AssistantTurn }) {
  const label =
    turn.kind === "openai"
      ? "AI suggestion · not a diagnosis"
      : turn.kind === "sample"
        ? "Sample response · AI not configured"
        : "Offline keyword matches · no AI";
  return (
    <div className="chat-bubble assistant">
      <div className="kicker">{label}</div>
      {turn.emergencyWhy ? (
        <div className="banner" role="alert">
          <strong>Emergency pathway. </strong>
          {turn.emergencyWhy}
        </div>
      ) : null}
      <p className="chat-reply">{turn.text}</p>
      {turn.suggestions.length > 0 ? (
        <ul className="chat-suggestions">
          {turn.suggestions.map((suggestion) => {
            const condition = CONDITION_BY_ID[suggestion.id];
            const to = turn.tone
              ? `/condition/${condition.id}/${turn.tone}`
              : `/condition/${condition.id}`;
            return (
              <li key={condition.id}>
                <Link className="chat-suggestion" to={to}>
                  <span className={`urgency ${condition.urgency}`}>
                    {condition.urgency} review
                  </span>
                  <strong>{condition.name}</strong>
                  {suggestion.why ? <span className="chat-why">{suggestion.why}</span> : null}
                </Link>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
