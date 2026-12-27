import { expect, it } from "bun:test";
import type { Agent, Records } from "../agents/agent.ts";
import { agentOf } from "../agents/index.ts";
import { Chats, nameOf } from "./chats.ts";
import type { Entry } from "../protocol/v1.ts";
import type { Runtime } from "./runtime.ts";

it("confirms a repeated text only when the proven record has all prior messages and the new one", async () => {
  const record = "/shop/session.jsonl", text = "word0 word1", prior: Entry = { type: "user", id: "1", at: 1, text, files: [] };
  let entries: Entry[] = [{ type: "text", id: "answer", at: 1, text: "ok" }];
  const records = { ...agentOf("claude")!.records!, of: async () => [record], mark: async () => String(entries.length), read: async () => ({ entries, before: null, after: String(entries.length), shown: [] }) } as unknown as Records;
  const runtime: Runtime = {
    kind: "herdr-core", read: async () => { throw new Error("unused"); }, type: async () => {}, open: async () => { throw new Error("unused"); }, change: async () => { throw new Error("unused"); }, watched: async () => {}, seen: async () => {},
    state: async () => ({ agent: "claude", status: "idle", mark: "same", since: null }),
    screen: async () => "", history: async () => "", running: async () => ({ folder: "/shop", session: null, processes: [{ pid: 42, argv: ["claude"] }], held: async () => record }),
  };
  const chats = new Chats(runtime), conversation = nameOf(record);
  await chats.find("p", "", true);
  const confirm = await chats.confirmation("p", conversation, text, [text]);
  expect(confirm).toBeDefined();
  entries = [prior];
  expect(await confirm!()).toBe(false);
  entries.push({ type: "user", id: "2", at: 2, text, files: [] });
  expect(await confirm!()).toBe(true);
});
