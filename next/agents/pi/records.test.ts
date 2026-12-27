import { expect, it } from "bun:test";
import { tell } from "./records.ts";

it("knows a limit by its words, and when it is over where they say so", () => {
  const at = "2026-12-24T12:00:00.000Z", said = (errorMessage: string) => tell({ type: "message", timestamp: at, message: { role: "assistant", content: [], stopReason: "error", errorMessage } })[0];
  expect(["You have hit your ChatGPT usage limit (plus plan). Try again in ~90 min.", "429: The usage limit has been reached", "Overloaded"].map(said)).toMatchObject([
    { failed: true, limit: { opens: Date.parse(at) + 90 * 60_000 } }, { failed: true, limit: { opens: null } }, { text: "Overloaded", failed: true },
  ]);
  expect(said("Overloaded")).not.toHaveProperty("limit");
});

it("tells how much shorter a conversation became only where both numbers are known", () => {
  const made = (more: object) => tell({ type: "compaction", timestamp: "2026-12-24T12:00:00.000Z", summary: "The gist", ...more })[0];
  expect(made({ tokensBefore: 172_461, tokensAfter: 7_189 })).toMatchObject({ of: "summary", tokens: { before: 172_461, after: 7_189 } });
  // a handoff of omp counts nothing before it
  for (const more of [{ tokensBefore: 172_461 }, { tokensBefore: 0, tokensAfter: 7_189 }]) expect(made(more)).not.toHaveProperty("tokens");
});
