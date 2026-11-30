import { ChatAssistant } from "../components/ChatAssistant";

export function AskPage() {
  return (
    <section>
      <p className="kicker">Describe it in your own words</p>
      <h1 className="section-title" style={{ fontSize: "2.3rem" }}>
        Ask SkinAware
      </h1>
      <p className="blurb" style={{ marginLeft: 0 }}>
        Describe what you are seeing and the assistant will suggest SkinAware
        reference pages to compare against. It is a starting point for
        comparison, not a diagnosis.
      </p>
      <ChatAssistant />
    </section>
  );
}
