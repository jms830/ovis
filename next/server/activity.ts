import type { Agent } from "../agents/agent.ts";
import type { Entry, Pane } from "../protocol/v1.ts";
import type { Chats } from "./chats.ts";
import type { Runtime } from "./runtime.ts";

/** The last finished request stays known across the automatic turns a monitor starts. */
export interface Activity {
  conversation: string | undefined;
  finished: number | null | undefined;
  /** First sign of a pause, while the next turn may already be on its way. */
  pause?: number;
  shown: Pick<Pane, "status" | "since" | "backgroundCount" | "failed" | "said" | "continued">;
}

/** A watch can wake the program between two list readings. A new start is never held back. */
const PAUSE_MS = 1_000;

export async function activity(runtime: Runtime, chats: Chats, pane: Pane, agent: Agent, before: Activity | undefined): Promise<Activity> {
  const { id, status } = pane, reported = status === "working";
  const { state, count, conversation, terminal, words } = await chats.activity(id, agent);
  const now = Date.now(), last = before?.conversation === conversation ? before : undefined;
  const was = last?.shown;
  const screen = !state && (reported || terminal) ? agent.activity!(terminal ?? await runtime.screen(id)) : null;
  const jobs = count ?? screen?.count, behind = jobs ? { backgroundCount: jobs } : {};
  const sent = chats.sent.get(id)?.at;
  const prompt = state ? state.prompt : sent ?? (jobs || last?.finished !== undefined ? null : undefined);
  // On a restart in the middle of a wake the notification in the record still names it as such.
  const finished = last ? last.finished : state?.wake ? prompt : undefined;
  // A fresh submission or a new runtime turn can precede its first record. Never let a stale submission
  // or a difference between the two clocks keep a pane working indefinitely.
  const began = Math.max(pane.since ?? 0, sent ?? 0);
  const starting = reported && !state?.working && began > (state?.at ?? 0) && began <= now && now - began < PAUSE_MS;
  // A stop before the first reply can leave no final record. A later, dated runtime end still counts.
  const ended = (status === "done" || status === "idle") && pane.since !== undefined && state?.working && state.at !== null && pane.since > state.at;
  const working = !ended && (starting || (state?.working ?? screen?.working ?? reported));
  if (working) {
    const since = was?.status === "working" ? was.since : starting ? began : state?.at ?? (was ? now : pane.since);
    return { conversation, finished, shown: { status: "working", since, ...behind } };
  }
  const pause = last?.pause ?? (ended ? pane.since : state?.at) ?? now;
  if (was?.status === "working" && now - pause < PAUSE_MS) return { conversation, finished, pause, shown: { status: "working", since: was.since, ...behind } };
  // A change in job count is not a new end, even where the runtime finally reports done.
  if (last && was && was.status !== "working" && prompt === finished && !!(state?.failed || pane.failed) === !!was.failed) {
    return { ...last, shown: { ...was, backgroundCount: jobs || undefined } };
  }
  const entries = (await words?.().catch(() => null))?.entries ?? [];
  const end = entries.findLast(({ type }) => type !== "files");
  const failed = state?.failed || pane.failed || (end?.type === "note" && end.failed && (!state?.at || !end.at || end.at >= state.at));
  const said = lineOf(failed ? end : entries.findLast((entry) => entry.type === "text" && entry.text !== ""));
  const continued = !failed && finished !== undefined && prompt === finished;
  const since = reported ? state?.at ?? pause : pane.since ?? state?.at ?? end?.at ?? undefined;
  return { conversation, finished: prompt, shown: {
    status: reported || was?.status === "working" ? "done" : status,
    since, ...behind, ...failed && { failed: true }, ...said && { said }, ...continued && { continued: true },
  } };
}

/** The last line of what was said, without its Markdown. */
export const lineOf = (entry: Entry | undefined): string | undefined => entry && "text" in entry
  ? entry.text.replace(/^```[^]*?^```/gm, "").split("\n").map((line) => line.replace(/^\s*(?:#+|[-*+>]|\d+\.)\s+/, "").replace(/\*\*|__|`/g, "").replace(/!?\[((?:\\.|[^\]\\])+)\]\((?:<[^>]*>|[^)]*)\)/g, (_, name: string) => name.replace(/\\(.)/g, "$1")).trim()).findLast((line) => /[\p{L}\p{N}]/u.test(line))?.slice(0, 300)
  : undefined;
