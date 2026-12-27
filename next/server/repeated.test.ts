import { expect, it, spyOn } from "bun:test";
import { agentOf } from "../agents/index.ts";
import { Chats, nameOf } from "./chats.ts";
import { Questions } from "./questions.ts";
import { Receipts } from "./receipts.ts";
import type { Entry } from "../protocol/v1.ts";
import type { Input, Runtime } from "./runtime.ts";
import { Talk } from "./talk.ts";
import { Turns } from "./turns.ts";

it("confirms a repeated text only when the proven record has all prior messages and the new one", async () => {
  const record = "/shop/session.jsonl", text = "word0 word1", prior: Entry = { type: "user", id: "1", at: 1, text, files: [] }, records = agentOf("claude")!.records!;
  let entries: Entry[] = [prior, { type: "text", id: "answer", at: 1, text: "ok" }];
  const read = spyOn(records, "read").mockImplementation(async () => ({ entries, before: null, after: String(entries.length), shown: [] }));
  const mark = spyOn(records, "mark").mockImplementation(async () => String(entries.length));
  const runtime: Runtime = {
    kind: "herdr-core", read: async () => { throw new Error("unused"); }, type: async () => {}, open: async () => { throw new Error("unused"); }, change: async () => { throw new Error("unused"); }, watched: async () => false, seen: async () => false,
    state: async () => ({ agent: "claude", status: "idle", mark: "same", since: null }),
    screen: async () => "", history: async () => "", running: async () => ({ folder: "/shop", session: null, processes: [{ pid: 42, argv: ["claude"] }], held: async () => record }),
  };
  try {
    const chats = new Chats(runtime), conversation = nameOf(record);
    await chats.find("p", "", true);
    const confirm = await chats.confirmation("p", conversation, text, [text]);
    expect(confirm).toBeDefined();
    entries = [{ type: "text", id: "answer", at: 1, text: "ok" }];
    expect(await confirm!()).toBe(false);
    entries.push({ type: "user", id: "2", at: 2, text, files: [] });
    expect(await confirm!()).toBe(true);
  } finally {
    read.mockRestore();
    mark.mockRestore();
  }
});

it("confirms repeated messages through Talk.message only when each new entry is recorded", async () => {
  const claude = agentOf("claude")!, records = claude.records!, record = "/shop/session.jsonl";
  const words = "long message that was pasted twice";
  const box = await Bun.file(new URL("../agents/claude/recordings/2.1.354-input-draft.ansi", import.meta.url)).text();
  const empty = (): string => box.replace("leftover 글", "");
  const line = (text: string): string => box.replace("leftover 글", text);
  const transcript = (text: string): string => `❯ ${text}\n❯ ${text}\n${empty()}`;
  const entriesFor = (items: readonly Entry[]): { entries: Entry[]; before: null; after: string; shown: string[] } => ({ entries: [...items], before: null, after: String(items.length), shown: [] });
  const typed: Input[] = [];
  let entries: Entry[] = [], caseName: "A" | "H" | "O" = "A";
  const runtime: Runtime = {
    kind: "herdr-core", read: async () => { throw new Error("unused"); }, watched: async () => false, seen: async () => false,
    open: async () => { throw new Error("unused"); }, change: async () => { throw new Error("unused"); },
    state: async () => ({ agent: "claude", status: "idle", mark: "same", since: null }),
    screen: async () => typed.length === 0 ? caseName === "A" ? transcript(words) : empty() : typed.length === 1 ? line(words) : typed.length === 2 ? transcript(words) : typed.length === 3 ? line(words) : transcript(words),
    history: async () => empty(),
    running: async () => ({ folder: "/shop", session: null, processes: [{ pid: 42, argv: ["claude"] }], held: async () => record }),
    type: async (_, input) => {
      typed.push(input);
      if (!("key" in input) || input.key !== "enter") return;
      const next: Entry = { type: "user", id: String(entries.length + 1), at: entries.length + 1, text: words, files: [] };
      if (caseName !== "O" || entries.filter((entry) => entry.type === "user").length === 0) entries.push(next);
    },
  };
  const read = spyOn(records, "read").mockImplementation(async () => entriesFor(entries));
  const mark = spyOn(records, "mark").mockImplementation(async () => String(entries.length));
  try {
    for (const name of ["A", "H", "O"] as const) {
      caseName = name;
      entries = [{ type: "text", id: "answer", at: 0, text: "ok" }];
      typed.length = 0;
      const chats = new Chats(runtime), questions = new Questions(runtime, chats), talk = new Talk(runtime, questions, chats, new Receipts(null), new Turns());
      const first = await talk.message("p", { request: `${name}-1`, conversation: null, text: words, files: [] });
      expect(first.result).toBe("delivered");
      if (name === "A") {
        expect(entries.filter((entry) => entry.type === "user")).toHaveLength(1);
        continue;
      }
      const second = await talk.message("p", { request: `${name}-2`, conversation: null, text: words, files: [] });
      expect(second.result).toBe(name === "H" ? "delivered" : "unclear");
      expect(entries.filter((entry) => entry.type === "user")).toHaveLength(name === "H" ? 2 : 1);
    }
  } finally {
    read.mockRestore();
    mark.mockRestore();
  }
}, 20_000);
