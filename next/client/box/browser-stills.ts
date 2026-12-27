import type { PageAct } from "../../protocol/v1.ts";

/** How wide one is at most, and how long after the last one another one is taken: what comes sooner has that one too. */
const WIDE = 480, AGAIN_MS = 250;

/**
 * What the page looked like at each act of its agent, small and in this window alone, until the box is closed. There is none of a
 * secret field, and none of that document any more once one was written in there or a person had the page: what they wrote may
 * stand in it.
 */
const NONE: { at: number; document?: string | undefined; done: boolean; blob: Promise<Blob | null>; url?: string } = { at: -Infinity, done: true, blob: Promise.resolve(null) };

export class Stills {
  readonly #changed = new Set<() => void>();
  #all: ReadonlyMap<number, string> = new Map();
  /** The documents that a person had, and those with a secret field that was written in. */
  readonly #closed = new Set<string | undefined>();
  /** The acts that there are now. */
  #kept: ReadonlySet<number> = new Set();
  /** Another one each time that all is cleared. */
  #round = 0;
  #last = NONE;
  #seen = -1;

  readonly now = (): ReadonlyMap<number, string> => this.#all;
  readonly subscribe = (changed: () => void): (() => void) => { this.#changed.add(changed); return () => { this.#changed.delete(changed); }; };

  /** Of `picture`, which shows `document` now, for those of `acts` that are new. `isNew`: it was drawn just now. One that the page was scrolled for waits for that: the picture before is of another place. */
  takes(acts: readonly PageAct[], picture: HTMLCanvasElement, document: string | undefined, isNew = false): void {
    for (const act of acts) if (act.secret) this.#closed.add(act.document ?? document);
    this.#kept = new Set(acts.map(({ n }) => n));
    const news = acts.filter(({ n }) => n > this.#seen);
    if (!news.length || (!isNew && news.some(({ moved }) => moved))) return;
    this.#seen = news.at(-1)!.n;
    // of an act of the page before, or without a name for either, nobody knows what this shows
    const shown = news.filter((act) => document !== undefined && !this.#closed.has(document) && (act.document === undefined || act.document === document));
    if (!shown.length || !picture.width) return;
    const round = this.#round, add = async (still: typeof NONE): Promise<void> => {
      const blob = await still.blob, news = shown.filter(({ n }) => this.#kept.has(n));
      // that it was a secret field may be known only by now; or the box is closed
      if (!blob || !news.length || this.#closed.has(document) || round !== this.#round) return;
      const url = still.url ??= URL.createObjectURL(blob);
      this.#set(new Map([...this.#all, ...news.map(({ n }) => [n, url] as const)].filter(([n]) => this.#kept.has(n))));
    };
    const { at, document: of, done } = this.#last;
    if (of === document && (!done || performance.now() - at < AGAIN_MS)) return void add(this.#last);
    const by = Math.min(1, WIDE / picture.width), small = new OffscreenCanvas(Math.round(picture.width * by), Math.round(picture.height * by)), last: typeof NONE = { at: performance.now(), document, done: false, blob: NONE.blob };
    this.#last = last;
    small.getContext("2d")!.drawImage(picture, 0, 0, small.width, small.height);
    last.blob = small.convertToBlob({ type: "image/jpeg", quality: .6 }).catch(() => null).finally(() => { last.done = true; });
    void add(last);
  }

  /** From now on there is something in that document that is nobody else's. */
  hides(document: string | undefined): void { this.#closed.add(document); }

  clear(): void {
    this.#seen = -1;
    this.#round += 1;
    this.#last = NONE;
    this.#set(new Map());
  }

  #set(next: ReadonlyMap<number, string>): void {
    const kept = new Set(next.values());
    for (const url of new Set(this.#all.values())) if (!kept.has(url)) URL.revokeObjectURL(url);
    this.#all = next;
    for (const changed of this.#changed) changed();
  }
}
