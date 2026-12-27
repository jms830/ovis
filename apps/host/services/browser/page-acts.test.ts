import { expect, it } from "bun:test";
import { PageActs, siteOf } from "./page-acts.ts";

function acts() {
  let clock = 0, told = 0, count = 0;
  const all = new PageActs(() => clock, () => { told += 1; }, () => ++count);
  return { all, told: () => told, later: (ms: number): void => { clock += ms; } };
}

it("tells of an act as something is known of it, and again once it is over", () => {
  const { all, later } = acts(), act = all.begins("click");
  expect(all.all).toEqual([]);
  later(5);
  act.knows({ name: "Go" });
  const [begun] = all.all;
  act.ends("done");
  expect([begun, all.all]).toEqual([{ n: 1, kind: "click", at: 0, name: "Go" }, [{ n: 1, kind: "click", at: 0, name: "Go", ends: "done" }]]);
});

it("leaves one that a person has cut short as it was then", () => {
  const { all } = acts(), act = all.begins("type");
  act.ends("stopped");
  act.knows({ chars: 5 });
  act.ends("failed", "covered");
  expect(all.all).toEqual([{ n: 1, kind: "type", at: 0, ends: "stopped" }]);
});

it("keeps the newest hundred", () => {
  const { all } = acts();
  for (let n = 0; n < 130; n++) all.did("click", {});
  expect([all.all.length, all.all[0]?.n, all.all.at(-1)?.n]).toEqual([100, 31, 130]);
});

it("tells nobody how many letters come one by one", () => {
  const { all, told } = acts(), letter = (): void => { const act = all.begins("type", true); act.knows({ secret: true }); act.ends("done"); };
  letter();
  const before = told();
  for (let n = 0; n < 7; n++) letter();
  all.did("type", {});
  expect([all.all.length, told()]).toEqual([1, before]);
  all.did("click", {});
  letter();
  expect(all.all.map(({ kind }) => kind)).toEqual(["type", "click", "type"]);
});

it("takes a wheel that goes on for one act", () => {
  const { all, later } = acts();
  for (let n = 0; n < 5; n++) { all.did("scroll", { down: 100, front: "page" }); later(300); }
  all.did("scroll", { down: 100, front: "window" });
  expect(all.all.map(({ at, front }) => [at, front])).toEqual([[0, "page"], [1_200, "page"], [1_500, "window"]]);
});

it("names of an address only its site", () => {
  expect([siteOf("https://example.com:8080/reset?token=abc"), siteOf("about:blank"), siteOf("nothing")]).toEqual([{ name: "example.com:8080" }, {}, {}]);
});
