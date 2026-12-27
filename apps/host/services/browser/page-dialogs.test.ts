import { expect, it } from "bun:test";
import { Dialogs, WindowDialogs } from "./page-dialogs.ts";

it("tells whether a page may be left though it is being left already, and nothing else that it asks then", () => {
  const dialogs = new Dialogs(() => undefined), hears = new Map<string, (params: Record<string, unknown>) => void>(), calls: string[] = [];
  const page = new WindowDialogs(dialogs, "page-1", (method) => { calls.push(method); return new Promise(() => undefined); }, (method, listener) => { hears.set(method, listener); return () => undefined; });
  const opens = (type: string): void => hears.get("Page.javascriptDialogOpening")!({ type, message: type, url: "https://example.com/" });
  opens("confirm");
  expect(dialogs.first()?.kind).toBe("confirm");
  expect(page.leaves("https://example.com/", "https://shop.example/")).toBeDefined();
  hears.get("Page.javascriptDialogClosed")!({});
  opens("alert");
  expect(dialogs.first()).toBeUndefined();
  opens("beforeunload");
  expect(dialogs.first()?.kind).toBe("leave");
  expect(calls).toEqual(["Page.handleJavaScriptDialog", "Runtime.evaluate", "Runtime.terminateExecution", "Page.handleJavaScriptDialog"]);
});
