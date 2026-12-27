import { PICTURE } from "./chat/attached.ts";
import type { Attached } from "./outbox.ts";

/** What stands for a picture in the words of a message, in every language: the agent reads it too, and finds its number again before the path. */
export const labelOf = (n: number): string => `[Image #${n}]`;
/** The pictures of a message that is being written, by their numbers. Each goes along exactly while its label stands in the words. */
export type Pictures = ReadonlyMap<number, File>;
export const NO_PICTURES: Pictures = new Map();
export interface Label { n: number; from: number; to: number }
export const labelsIn = (text: string): Label[] => Array.from(text.matchAll(/\[Image #(\d{1,6})\]/g), ({ 0: all, 1: n, index }) => ({ n: Number(n), from: index, to: index + all.length }));

/** `text` for where no picture can go along: each stands there by its name. */
export const withNames = (text: string, pictures: Pictures = NO_PICTURES): string => text.replace(/\[Image #(\d{1,6})\]/g, (label, n: string) => { const file = pictures.get(Number(n)); return file ? `[${file.name}]` : label; });

/** Of `pictures`, those whose labels stand in `text`, in the order in which they stand there. */
export function standing(text: string, pictures: Pictures | undefined): Pictures {
  if (!pictures?.size) return NO_PICTURES;
  const all = new Map(labelsIn(text).flatMap(({ n }) => { const file = pictures.get(n); return file ? [[n, file] as const] : []; }));
  return all.size > 0 ? all : NO_PICTURES;
}
export const samePictures = (one: Pictures = NO_PICTURES, other: Pictures = NO_PICTURES): boolean => one.size === other.size && [...one].every(([n, file]) => other.get(n) === file);
/** What the next pictures are called, one after the other: numbers that nothing in `text` has, though it may be only a word there. One that no box ever came to is somebody's joke. */
export function freeIn(text: string): () => number {
  const taken = new Set(labelsIn(text).map(({ n }) => n));
  let n = Math.max(0, ...[...taken].filter((n) => n < 10_000));
  return () => { do n++; while (taken.has(n)); return n; };
}

/** What somebody wrote, with what goes along. */
interface Words { text: string; files: readonly File[]; pictures?: Pictures | undefined }
/** `next` as it can stand beside `one`: its pictures have numbers that nothing else there has. */
export function numberedBeside({ text, pictures: there }: Pick<Words, "text" | "pictures">, next: Words, /** Has numbers that no new one may be, either. */ also = ""): Words & { pictures: Pictures } {
  const pictures = standing(next.text, next.pictures), taken = new Set(labelsIn(text).map(({ n }) => n));
  if (![...pictures].some(([n, file]) => taken.has(n) && there?.get(n) !== file)) return { ...next, pictures };
  const free = freeIn(`${text}${next.text}${also}`), anew = new Map([...pictures.keys()].map((old) => [old, free()]));
  return { ...next, text: next.text.replace(/\[Image #(\d{1,6})\]/g, (whole, old: string) => anew.has(Number(old)) ? labelOf(anew.get(Number(old))!) : whole), pictures: new Map([...pictures].map(([old, file]) => [anew.get(old)!, file])) };
}
/** `one`, whose pictures give way to what `next` only names, as in a quote: that is no picture of it. */
const beside = (one: Words, next: Words): Words & { pictures: Pictures } => numberedBeside({ text: labelsIn(next.text).filter(({ n }) => !next.pictures?.has(n)).map(({ n }) => labelOf(n)).join("") }, one, next.text);
/** `next` between `before` and `after`, which have `pictures`. */
export function between(before: string, after: string, pictures: Pictures, next: Omit<Words, "files">): { before: string; text: string; after: string; pictures: Pictures } {
  const all = beside({ text: `${before}\0${after}`, files: [], pictures }, { ...next, files: [] }), put = numberedBeside(all, { ...next, files: [] }), [first = "", last = ""] = all.text.split("\0");
  return { before: first, text: put.text, after: last, pictures: new Map([...all.pictures, ...put.pictures]) };
}
/** One behind the other, with `gap` where both have words. */
export function joined(first: Words, next: Words, gap = "\n"): Words & { pictures: Pictures } {
  const one = beside(first, next), { text, files, pictures } = numberedBeside(one, next);
  return { text: [one.text, text].filter(Boolean).join(gap), files: [...one.files, ...files], pictures: new Map([...one.pictures, ...pictures]) };
}
/** Files that were chosen, as they stand in a message: each picture with its label. */
export function labelled(files: readonly File[], free = freeIn("")): Words & { pictures: Pictures } {
  const pictures = new Map(files.filter(({ name }) => PICTURE.test(name)).map((file) => [free(), file] as const));
  return { text: [...pictures.keys()].map(labelOf).join(" "), files: files.filter(({ name }) => !PICTURE.test(name)), pictures };
}
/** The files of a message as they go out: its pictures in the order of its words, and then the others. */
export const outgoing = ({ files, pictures }: Omit<Words, "text">): Attached[] => [...Array.from(pictures ?? NO_PICTURES, ([n, file]) => ({ name: file.name, file, n })), ...files.map((file) => ({ name: file.name, file }))];
/** A message that was sent, as it was written. */
export const asDraft = ({ text, files }: { text: string; files: readonly Attached[] }): Words & { pictures: Pictures } =>
  ({ text, files: files.flatMap(({ n, file }) => n === undefined ? [file] : []), pictures: new Map(files.flatMap(({ n, file }) => n === undefined ? [] : [[n, file] as const])) });

/** One change of a text: what stood from `from` to `to` gave way to what ends at `end` now. */
export interface Change { from: number; to: number; end: number }
/** What turned `before` into `after`, where it left the caret; `marked` was selected then, which tells it best where all of that and no more gave way. */
export function changeOf(before: string, after: string, caret: number, marked?: Pick<Change, "from" | "to"> | null): Change {
  if (marked) {
    const { from, to } = marked, end = after.length - (before.length - to);
    if (end >= from && before.slice(0, from) === after.slice(0, from) && before.slice(to) === after.slice(end)) return { from, to, end };
  }
  const most = Math.min(before.length, after.length);
  let rest = 0, from = 0;
  while (rest < Math.min(most, after.length - caret) && before[before.length - 1 - rest] === after[after.length - 1 - rest]) rest++;
  while (from < most - rest && before[from] === after[from]) from++;
  return { from, to: before.length - rest, end: after.length - rest };
}
/** Where a place in `text` is after that made it: before what was put in there, and not within a word that somebody writes on. */
export function follow(at: number, { from, to, end }: Change, text: string): number {
  if (at > to) return at + end - to;
  const place = Math.min(at, from), word = /\S+$/.exec(text.slice(0, place));
  return at === from && end > from && word && /^\S/.test(text.slice(place)) ? word.index : place;
}
/** Of `pictures`, those with a label that a change did not reach: the same words put in its place are words. */
export const untouched = (before: string, pictures: Pictures, { from, to }: Change): Pictures => new Map(labelsIn(before).flatMap(({ n, ...at }) => { const file = at.to <= from || at.from >= to ? pictures.get(n) : undefined; return file ? [[n, file] as const] : []; }));
/** What a change left of the labels that it cut into, from the last one to the first: no picture has them any more. */
export function brokenBy(before: string, pictures: Pictures, change: Change): [from: number, to: number][] {
  const { from, to, end } = change, all: [number, number][] = [];
  for (const label of labelsIn(before)) {
    if (!pictures.has(label.n) || label.to <= from || label.from >= to || (from <= label.from && to >= label.to)) continue;
    if (label.to > to) all.push([end, end + label.to - to]);
    if (label.from < from) all.push([label.from, from]);
  }
  return all.sort((a, b) => b[0] - a[0]);
}

/** So many steps back a picture is found again: a browser takes back about as many. */
const STEPS = 200;
/**
 * What the box held after each change. An undo or a redo goes to the nearest state with the text it brings, and has the
 * pictures of that one: a number may have been another picture's since.
 */
export class Steps {
  #all: { text: string; pictures: Pictures }[] = [];
  #at = -1;
  /** What the box holds now by the last change that was told. */
  get now(): { text: string; pictures: Pictures } | undefined { return this.#all[this.#at]; }
  /** Another text stands there, of which the browser takes nothing back. */
  begin(text: string, pictures: Pictures): void { this.#all = [{ text, pictures }]; this.#at = 0; }
  add(text: string, pictures: Pictures): void {
    this.#all.splice(this.#at + 1, Infinity, { text, pictures });
    // those between which nothing but words changed go first
    const same = (at: number): boolean => at < 0 || samePictures(this.#all[at]!.pictures, this.#all[at + 1]!.pictures);
    if (this.#all.length > STEPS) this.#all.splice(Math.max(0, this.#all.findIndex((_, at) => at < this.#all.length - 1 && same(at - 1) && same(at))), 1);
    this.#at = this.#all.length - 1;
  }
  /** The pictures of `text`, to which an undo (`by` -1) or a redo (1) came; undefined where it never stood there. */
  go(text: string, by: 1 | -1): Pictures | undefined {
    for (let at = this.#at + by; this.#all[at]; at += by) if (this.#all[at]!.text === text) { this.#at = at; return this.#all[at]!.pictures; }
    return undefined;
  }
}
