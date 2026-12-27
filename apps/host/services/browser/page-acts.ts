/**
 * What the agent of a page has done there, for whoever is shown that page (next/protocol/v1.ts PageAct). It is kept in memory
 * for as long as the page is open, and no log has it. What was typed is in none of it.
 */
import type { PageAct } from "../../../../next/protocol/v1.ts";

/** So many of them are kept. */
const MOST_ACTS = 100;
/** A tool of the agent's own turns the wheel in steps: those within so long of the first are one act. */
const SAME_MS = 1_000;

export type ActKind = NonNullable<PageAct["kind"]>;
export type ActFacts = Omit<PageAct, "n" | "at" | "kind" | "ends" | "why">;

/** One that goes on. Nobody is told of it before something is known of it, or it is over. */
export interface GoingAct {
  knows(facts: ActFacts): void;
  /** Once: one that a person has cut short is not done or failed later. */
  ends(as: NonNullable<PageAct["ends"]>, why?: PageAct["why"]): void;
}

export class PageActs {
  #all: readonly PageAct[] = [];

  /** `next`: the number of a new one, which no page's had before: by it whoever is told of them knows those of an earlier page. */
  constructor(private readonly now: () => number, private readonly changed: () => void, private readonly next: () => number) {}

  /** The oldest first. Each is another object once more is known of it, and so is the list. */
  get all(): readonly PageAct[] { return this.#all; }

  /** `letter`: one that is pressed by itself. */
  begins(kind: ActKind, letter = false): GoingAct {
    if (letter && this.#writesOn()) return { knows: () => {}, ends: () => {} };
    let act: PageAct | undefined;
    const at = this.now(), is = (more: Partial<PageAct>): void => {
      const before = act, next = act = { ...before ?? { n: this.next(), kind, at }, ...more };
      this.#all = before ? this.#all.map((one) => one === before ? next : one) : [...this.#all.slice(1 - MOST_ACTS), next];
      this.changed();
    };
    return {
      knows: (facts) => { if (act?.ends !== "stopped") is(facts); },
      ends: (ends, why) => { if (!act?.ends) is({ ends, ...why && { why } }); },
    };
  }

  /** What a tool of the agent's own has done, which is told of by then. */
  did(kind: ActKind, facts: ActFacts): void {
    const last = this.#all.at(-1);
    if (kind === "type" && this.#writesOn()) return;
    if (kind === "scroll" && last?.kind === kind && last.front === facts.front && this.now() - last.at < SAME_MS) return;
    const act = this.begins(kind);
    act.knows(facts);
    act.ends("done");
  }

  /** Letters that come one by one are one act, and nobody hears how many there are: they may be a password's. */
  #writesOn(): boolean {
    const last = this.#all.at(-1);
    return last?.kind === "type" && last.chars === undefined && last.ends !== "stopped";
  }
}

/** Where an address leads, as far as anybody is told: the rest of it may hold a key. */
export function siteOf(url: string): ActFacts {
  const host = URL.parse(url)?.host;
  return host ? { name: host } : {};
}
