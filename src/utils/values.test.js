import { describe, expect, it } from "vitest";
import { usSpelling } from "./values";

describe("usSpelling", () => {
  it("writes the US page's words in American spelling and leaves names and other pages alone", () => {
    expect(usSpelling("Colours show per cent; not coloured. Paid licence.", "us")).toBe("Colors show percent; not colored. Paid license.");
    expect(usSpelling("Open Government Licence v3.0", "us")).toBe("Open Government Licence v3.0");
    expect(usSpelling("Colours show per cent", "uk")).toBe("Colours show per cent");
  });
});
