import { afterAll, expect, it } from "bun:test";
import { chmodSync, linkSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { Folder } from "../protocol/v1.ts";
import { Refusal } from "./ask.ts";
import { Refused } from "./files.ts";
import { FilesElsewhere } from "./files-elsewhere.ts";
import { createNext } from "./index.ts";
import type { Runtime } from "./runtime.ts";

// the machine is played by this PC, so the script that is sent there is the one that runs. None with Windows has this shell
const runs = it.skipIf(process.platform === "win32");
const root = realpathSync(mkdtempSync(join(tmpdir(), "elsewhere-"))), home = join(root, "home"), shop = join(home, "shop");
afterAll(() => rmSync(root, { recursive: true, force: true }));
let asked = 0, path = process.env["PATH"]!;
const exec: NonNullable<Runtime["exec"]> = async (argv) => {
  asked += 1;
  const { stdout, exitCode } = Bun.spawnSync([...argv], { env: { PATH: path, HOME: home, XDG_CONFIG_HOME: join(home, "config"), LC_ALL: "C" } });
  return { code: exitCode, out: stdout.subarray(0, 8_000_000), cut: stdout.length > 8_000_000 };
};
const files = new FilesElsewhere(exec, [join(homedir(), "of-this-pc/ovis")]);
function put(path: string, text: string | Uint8Array = "secret"): string {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
  return path;
}
const why = async (work: Promise<unknown>): Promise<unknown> => work.then(() => "given", (error: unknown) => error instanceof Refused ? error.code : (error as NodeJS.ErrnoException).code);
put(join(shop, "src/pay.ts"), "one\n");

runs("reads a text, a Korean one from before UTF-8, and a picture there, and offers to edit none", async () => {
  for (const path of ["src/pay.ts", "~/shop/src/pay.ts", join(shop, "src/pay.ts")]) {
    const answer = await files.read(path, shop);
    expect([await answer.text(), answer.headers.get("allow"), answer.headers.get("content-type")]).toEqual(["one\n", "GET", "text/plain; charset=utf-8"]);
  }
  put(join(shop, "old it's.txt"), Uint8Array.from([0xb0, 0xa1, 0xb3, 0xaa, 0xb4, 0xd9]));
  expect((await files.read("old it's.txt", shop, { anyLetters: true })).headers.get("content-type")).toBe("text/plain; charset=euc-kr");
  put(join(shop, "a.png"), Uint8Array.from([0x89, 0, 1]));
  expect(await (await files.read("a.png", shop)).bytes()).toEqual(Uint8Array.from([0x89, 0, 1]));
  const tag = (await files.read("src/pay.ts", shop)).headers.get("etag");
  expect((await files.read("src/pay.ts", shop, { known: tag })).status).toBe(304);
});

runs("gives a file that is longer than herdr-core carries at once whole, and the part that is asked for", async () => {
  const film = Uint8Array.from({ length: 17_000_000 }, (_, i) => i % 251);
  put(join(shop, "film.mp4"), film);
  expect(Bun.hash(await (await files.read("film.mp4", shop)).bytes())).toBe(Bun.hash(film));
  const some = await files.read("film.mp4", shop, { range: "bytes=9000000-9000009" });
  expect([some.status, some.headers.get("content-range"), await some.bytes()]).toEqual([206, `bytes 9000000-9000009/${film.length}`, film.subarray(9_000_000, 9_000_010)]);
  put(join(shop, "long.md"), "word ".repeat(1_800_000));
  expect(await why(files.read("long.md", shop))).toBe("too_large");
  // one that is written meanwhile ends as a fault, and not as a file of two halves, also where it is as long as before
  const { body, headers } = await files.read("film.mp4", shop);
  put(join(shop, "film.mp4"), film.toReversed());
  await expect(new Response(body).bytes()).rejects.toThrow();
  expect((await files.read("film.mp4", shop, { known: headers.get("etag") })).status).toBe(200);
});

runs("lists a folder there with the tools of Linux and with those of a Mac, folders first", async () => {
  const at = join(home, "list");
  for (const name of ["b10.txt", "b2.txt", ".hidden", "sub/x", "a b.txt"]) put(join(at, name), "123");
  symlinkSync("sub", join(at, "link"));
  symlinkSync("nowhere", join(at, "lost"));
  const own = path, shims = join(root, "bsd");
  put(join(shims, "find"), "#!/bin/sh\nexit 1\n");
  chmodSync(join(shims, "find"), 0o755);
  for (const tools of [own, `${shims}:${own}`]) {
    path = tools;
    const answer = await files.read("~/list", null), folder = Folder.parse(await answer.json());
    expect([folder.path, folder.entries.map(({ name, folder, size }) => folder ? `${name}/` : `${name} ${size}`)]).toEqual([at, ["link/", "sub/", ".hidden 3", "a b.txt 3", "b2.txt 3", "b10.txt 3"]]);
    // with one a page would ask for it every few seconds
    expect([answer.headers.get("etag"), answer.headers.get("allow")]).toEqual([null, "GET"]);
  }
  path = own;
});

runs("gives nobody a key or a password there, wherever a link leads, and says why it gives none", async () => {
  const key = put(join(home, ".ssh/id"));
  for (const one of [join(shop, ".env"), join(home, ".config/ovis/devices"), join(home, "of-this-pc/ovis/a"), join(home, "config/ovis/a"), join(shop, ".git/config")]) put(one);
  symlinkSync(join(home, ".ssh"), join(shop, "docs"));
  symlinkSync("../.ssh/id", join(shop, "notes.md"));
  symlinkSync("notes.md", join(shop, "twice.md"));
  symlinkSync("round.md", join(shop, "round.md"));
  linkSync(key, join(shop, "second.md"));
  Bun.spawnSync(["mkfifo", join(shop, "pipe")]);
  for (const path of ["~/.ssh", "~/.ssh/id", key, "../.ssh/id", "docs", "docs/id", "notes.md", "twice.md", ".env", "src/../.ENV", ".git/config", "~/.config/ovis/devices", "~/of-this-pc/ovis/a", "~/config/ovis/a", `/${key}`, `//${home}/.ssh`]) expect([path, await why(files.read(path, shop))]).toEqual([path, "secret"]);
  expect(await why(files.page("notes.md", shop))).toBe("secret");
  for (const [path, code] of [["second.md", "linked"], ["pipe", "no_file"], ["none.md", "ENOENT"], ["no/way.md", "ENOENT"], ["round.md", "ENOENT"], ["$(touch x)", "ENOENT"], ["", "invalid"], ["a\nb", "invalid"]] as const) expect([path, await why(files.read(path, shop))]).toEqual([path, code]);
  expect(await why(files.read("src/pay.ts", null))).toBe("invalid");
  // the folder itself may be a link, as somebody has it who keeps such files in one place
  const kept = join(home, "dotfiles/aws/credentials");
  put(kept);
  symlinkSync("dotfiles/aws", join(home, ".aws"));
  for (const path of [kept, "~/dotfiles/aws", "~/.aws/credentials"]) expect([path, await why(files.read(path, shop))]).toEqual([path, "secret"]);
  if (process.getuid?.() !== 0) {
    chmodSync(put(join(shop, "closed.txt")), 0);
    expect(await why(files.read("closed.txt", shop))).toBe("not_allowed");
  }
});

runs("gives nobody a closed file or folder of a Linux there that is mounted under another name", async () => {
  // only a system's own administrator can mount: the table in which that stands is another one here
  const table = put(join(root, "mounts"), [["/", "/"], [join(home, ".gnupg/ring"), join(shop, "an\\040other name.txt").replace("other name", "other\\040name")], [join(home, ".gnupg"), join(shop, "docs-of")], [join(home, "dotfiles/codex/a"), join(shop, "far.txt")], [join(home, "list"), join(shop, "fine")]].map(([on, at], i) => `${30 + i} 1 8:1 ${on} ${at} rw - ext4 /dev/sda1 rw`).join("\n") + "\n");
  put(join(home, "dotfiles/codex/a"));
  symlinkSync("dotfiles/codex", join(home, ".codex"));
  const mounted = new FilesElsewhere((argv) => exec(argv.map((one) => one.replaceAll("/proc/self/mountinfo", table))), []);
  for (const one of ["one.txt", "an other name.txt", "far.txt", "docs-of/a", "fine/a", "one.txt.md"]) put(join(shop, one), "said");
  for (const [path, code] of [["an other name.txt", "secret"], ["far.txt", "secret"], ["one.txt", "given"], ["docs-of", "secret"], ["docs-of/a", "secret"], ["fine/a", "given"], ["fine", "given"], ["one.txt.md", "given"]] as const) expect([path, await why(mounted.read(path, shop))]).toEqual([path, code]);
});

runs("draws a page with the pictures beside it", async () => {
  put(join(shop, "out/chart.png"), "PNG");
  put(join(shop, "out/report.html"), '<h1>Sums</h1><img src="chart.png"><img src="../a.png">');
  expect(await (await files.page("out/report.html", shop)).text()).toBe(`<h1>Sums</h1><img src="data:image/png;base64,${btoa("PNG")}"><img src="../a.png">`);
});

runs("over the API its files are read and never written, searched or compared, and one that is not reached says so", async () => {
  const running = async () => ({ folder: shop, session: null, processes: [] }), lab = { kind: "herdr-core", elsewhere: "lab", exec, running } as unknown as Runtime;
  const next = createNext(lab), at = (path: string, how?: RequestInit): Promise<Response | null> => next.fetch(new Request(`http://pc${path}`, how));
  const said = async (path: string, how?: RequestInit): Promise<unknown> => { const answer = (await at(path, how))!; return [answer.status, answer.ok ? await answer.text() : (await answer.json() as { error: { code: string } }).error.code]; };
  expect(await said("/v1/files?pane=t1&path=src/pay.ts")).toEqual([200, "one\n"]);
  expect(await said("/v1/files?pane=t1&path=gone.ts&named=gone.ts")).toEqual([404, "not_found"]);
  const before = asked;
  for (const how of [{ "if-match": '"a"' }, { "if-none-match": "*" }]) expect(await said("/v1/files?pane=t1&path=src/pay.ts", { method: "PUT", headers: how, body: "two" })).toEqual([404, "elsewhere"]);
  for (const path of ["/v1/panes/t1/files?named=pay", "/v1/panes/t1/changes"]) expect(await said(path)).toEqual([404, "elsewhere"]);
  expect(asked).toBe(before);
  await next.stop();
  for (const [kind, status, code] of [["unavailable", 503, "machine_unavailable"], ["unknown_method", 501, "failed"]] as const) {
    const lost = createNext({ ...lab, exec: () => Promise.reject(new Refusal("no", kind)) });
    const answer = (await lost.fetch(new Request("http://pc/v1/files?pane=t1&path=src/pay.ts")))!;
    expect([answer.status, (await answer.json() as { error: { code: string } }).error.code]).toEqual([status, code]);
    await lost.stop();
  }
});
