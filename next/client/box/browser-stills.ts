import type { PageAct } from "../../protocol/v1.ts";

/** How wide one is at most, and how long after the last one another one is taken: what comes sooner has that one too. */
const WIDE = 480, AGAIN_MS = 250;

/**
 * What the page looked like at each act of its agent, small and in this window alone, until the box is closed. There is none of a
 * secret field, and none of that document any more once one was written in there or a person had the page: what they wrote may
 * stand in it.
 */
const NONE: { at: number; document?: string | undefined; done: boolean; url: Promise<string | null> } = { at: -Infinity, done: true, url: Promise.resolve(null) };

export class Stills {
  readonly #changed = new Set<() => void>();
  #all: ReadonlyMap<number, string> = new Map();
  /** The document that a person had, and those with a secret field that was written in. */
  #had: string | undefined;
  readonly #secret = new Set<string | undefined>();
  #last = NONE;
  #seen = -1;

  readonly now = (): ReadonlyMap<number, string> => this.#all;
  readonly subscribe = (changed: () => void): (() => void) => { this.#changed.add(changed); return () => { this.#changed.delete(changed); }; };

  /** Of `picture`, which shows `document` now, for those of `acts` that are new. `isNew`: it was drawn just now. One that the page was scrolled for waits for that: the picture before is of another place. */
  takes(acts: readonly PageAct[], picture: HTMLCanvasElement, document: string | undefined, isNew = false): void {
    for (const act of acts) if (act.secret) this.#secret.add(act.document ?? document);
    const news = acts.filter(({ n }) => n > this.#seen);
    if (!news.length || (!isNew && news.some(({ moved }) => moved))) return;
    this.#seen = news.at(-1)!.n;
    const kept = new Set(acts.map(({ n }) => n));
    // of an act of the page before, or without a name for either, nobody knows what this shows
    const shown = news.filter((act) => document !== undefined && document !== this.#had && !this.#secret.has(document) && (act.document === undefined || act.document === document));
    if (!shown.length || !picture.width) return;
    const add = (url: string | null): void => {
      // that it was a secret field may be known only by now; or the box is closed
      if (!url || this.#secret.has(document) || this.#seen < 0) return;
      this.#set(new Map([...this.#all].filter(([n]) => kept.has(n)).concat(shown.map(({ n }) => [n, url] as const))));
    };
    const { at, document: of, done, url } = this.#last;
    if (of === document && (!done || performance.now() - at < AGAIN_MS)) return void url.then(add);
    const by = Math.min(1, WIDE / picture.width), small = new OffscreenCanvas(Math.round(picture.width * by), Math.round(picture.height * by)), last: typeof NONE = { at: performance.now(), document, done: false, url: NONE.url };
    this.#last = last;
    small.getContext("2d")!.drawImage(picture, 0, 0, small.width, small.height);
    last.url = small.convertToBlob({ type: "image/jpeg", quality: .6 }).then((blob) => URL.createObjectURL(blob), () => null).finally(() => { last.done = true; });
    void last.url.then(add);
  }

  /** From now on there is something in that document that is nobody else's. */
  hides(document: string | undefined): void { this.#had = document; }

  clear(): void {
    this.#seen = -1;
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
