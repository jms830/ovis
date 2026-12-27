import { afterAll, expect, it } from "bun:test";
import { ACCOUNT_SESSION_EVENT, type AccountSession, memoryAccountStore } from "../../packages/account/store.ts";
import { accountHere } from "./reaches.ts";

const given = globalThis as unknown as Record<string, unknown>, before = { window: given["window"], StorageEvent: given["StorageEvent"] };
afterAll(() => { Object.assign(given, before); });

it("tells whose sign-in it is, not before that is read, and says so when it is another one", async () => {
  const page = new EventTarget();
  Object.assign(given, { window: page, StorageEvent: Event });
  const store = memoryAccountStore(), put = (account: string): Promise<void> => store.set("session", { account } as AccountSession);
  /** Once the page was told that something is otherwise; it is asked for before that is done. */
  const told = (): Promise<void> => new Promise((done) => { page.addEventListener("storage", () => done(), { once: true }); });
  await put("ana");
  let heard = told();
  const account = accountHere(store);
  expect(account()).toBeUndefined();
  await heard;
  expect(account()).toBe("ana");
  heard = told();
  await store.set("session", undefined);
  page.dispatchEvent(new Event(ACCOUNT_SESSION_EVENT));
  await heard;
  expect(account()).toBeNull();
  heard = told();
  await put("ben");
  page.dispatchEvent(new Event(ACCOUNT_SESSION_EVENT));
  await heard;
  expect(account()).toBe("ben");
});
