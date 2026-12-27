import { expect, it } from "bun:test";
import { together } from "./together.ts";

it("tells the first at once and all that comes behind it in one, also where more comes as it tells", async () => {
  let news = 0, wants = 1, over = (): void => {};
  const told: number[] = [], done = new Promise<void>((resolve) => { over = resolve; });
  const come = together(() => {
    told.push(news);
    if (told.length === 2 && wants-- > 0) { news += 1; come(); }
    if (told.length === 3) over();
  });
  for (let i = 0; i < 200; i += 1) { news += 1; come(); }
  expect(told).toEqual([1]);
  await done;
  expect(told).toEqual([1, 200, 201]);
});
