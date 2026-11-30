import { describe, expect, it } from "vitest";
import { matchDescription } from "./describe";

describe("matchDescription", () => {
  it("flags a non-blanching rash with fever as an emergency", () => {
    const result = matchDescription(
      "purple spots on dark skin that don't fade when I press a glass, and a fever",
    );
    expect(result.emergency).toBe(true);
    expect(result.tone).toBe("dark");
    expect(result.matches[0].id).toBe("meningococcal");
  });

  it("flags grey lips as possible hypoxia", () => {
    const result = matchDescription("lips look grey and ashen");
    expect(result.emergency).toBe(true);
    expect(result.matches[0].id).toBe("hypoxia");
  });

  it("matches itchy scaly patches to eczema-type pages", () => {
    const ids = matchDescription("itchy dry scaly patch inside the elbow").matches.map((m) => m.id);
    expect(ids).toContain("eczema");
  });

  it("prefers a condition the user names directly", () => {
    const result = matchDescription("I think it might be ringworm on medium skin");
    expect(result.matches[0]).toMatchObject({ id: "ringworm" });
    expect(result.tone).toBe("medium");
  });

  it("returns nothing for unrelated text", () => {
    expect(matchDescription("what is the capital of France").matches).toEqual([]);
  });
});
