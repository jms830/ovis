import { afterEach, beforeEach, expect, it, mock, spyOn } from "bun:test";
import type { PageAct } from "../../protocol/v1.ts";
import { Stills } from "./browser-stills.ts";

const canvas = globalThis.OffscreenCanvas;
/** Those that are being made, in their order; and the addresses that there are. */
let making: PromiseWithResolvers<Blob>[], urls: Set<string>;
beforeEach(() => {
  making = [];
  urls = new Set();
  let made = 0;
  globalThis.OffscreenCanvas = class {
    getContext(): unknown { return { drawImage: () => undefined }; }
    convertToBlob(): Promise<Blob> { const one = Promise.withResolvers<Blob>(); making.push(one); return one.promise; }
  } as unknown as typeof OffscreenCanvas;
  spyOn(URL, "createObjectURL").mockImplementation(() => { const url = `blob:${++made}`; urls.add(url); return url; });
  spyOn(URL, "revokeObjectURL").mockImplementation((url) => { urls.delete(url); });
});
afterEach(() => { globalThis.OffscreenCanvas = canvas; mock.restore(); });

const picture = { width: 100, height: 100 } as HTMLCanvasElement;
const act = (n: number, document: string, more: Partial<PageAct> = {}): PageAct => ({ n, at: n, kind: "click", document, ends: "done", ...more });
/** That one is made, and whoever waited for it has it. */
const made = async (one: number): Promise<void> => { making[one]!.resolve(new Blob()); await new Promise((next) => { setImmediate(next); }); };
const shown = (stills: Stills): number[] => [...stills.now().keys()].toSorted((a, b) => a - b);

it("keeps the later still where the earlier one is made after it, and none of an act that is gone", async () => {
  const stills = new Stills();
  stills.takes([act(1, "d1")], picture, "d1");
  stills.takes([act(1, "d1"), act(2, "d2")], picture, "d2");
  await made(1);
  await made(0);
  expect(shown(stills)).toEqual([1, 2]);
  stills.takes([act(2, "d2"), act(3, "d3")], picture, "d3");
  await made(2);
  expect([shown(stills), urls.size]).toEqual([[2, 3], 2]);
});

it("leaves no address behind of one that is made too late: the box is closed, or it was a secret field", async () => {
  const stills = new Stills();
  stills.takes([act(1, "d1")], picture, "d1");
  stills.clear();
  stills.takes([act(2, "d2")], picture, "d2");
  await made(0);
  stills.takes([act(2, "d2", { secret: true })], picture, "d2");
  await made(1);
  expect([shown(stills), urls.size]).toEqual([[], 0]);
});

it("takes none of any document that a person had, also of one before the last", async () => {
  const stills = new Stills();
  stills.hides("d1");
  stills.hides("d2");
  stills.takes([act(1, "d1")], picture, "d1");
  stills.takes([act(1, "d1"), act(2, "d2")], picture, "d2");
  expect(making).toEqual([]);
  stills.takes([act(1, "d1"), act(2, "d2"), act(3, "d3")], picture, "d3");
  await made(0);
  expect(shown(stills)).toEqual([3]);
});
