import { expect, it } from "bun:test";
import { runInNewContext } from "node:vm";
import { openFieldScript, readPageScript } from "./page-scripts.ts";

/** What the script finds where that list is open, whose picker looks like that. scripts/browser-panel-live.ts has a real Chrome open them. */
const found = (multiple: boolean, appearance = "none"): unknown => {
  const list = { localName: "select", multiple, options: [], selectedOptions: [], getBoundingClientRect: () => ({ x: 1, y: 2, width: 3, height: 4 }) };
  return runInNewContext(openFieldScript, { document: { activeElement: list, querySelector: () => list }, getComputedStyle: () => ({ appearance }) });
};

it("tells of a list that Chrome shows in a window of its own, and of none that is drawn in the page: one of its own, or one of which several can be chosen", () => {
  expect(found(false)).toMatchObject({ kind: "list", x: 1, y: 2, width: 3, height: 4 });
  expect([found(false, "base-select"), found(true), found(true, "base-select")]).toEqual([null, null, null]);
});

it("tells of a field that is read by itself that it is a secret one, and of any other its name", () => {
  const read = (attributes: Record<string, string>): unknown => {
    const field = { id: "field", localName: "input", type: "text", innerText: "", labels: [], isContentEditable: false, matches: (which: string) => which.includes("input"), getAttribute: (name: string) => attributes[name] ?? null, querySelectorAll: () => [], getBoundingClientRect: () => ({ left: 0, top: 0, right: 10, bottom: 10 }) };
    return runInNewContext(readPageScript("#field", 100, 10), { document: { body: {}, title: "", querySelector: () => field, createTreeWalker: () => ({}) }, NodeFilter: {}, getComputedStyle: () => ({}), innerWidth: 100, innerHeight: 100, location: { href: "" } });
  };
  expect(read({ "aria-label": "Verification", autocomplete: "one-time-code" })).toMatchObject({ facts: { secret: true } });
  expect(read({ "aria-label": "City" })).toMatchObject({ facts: { name: "City", secret: undefined } });
});
