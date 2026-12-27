import { readFileSync } from "node:fs";
import { type Asked, MOST_AT_ONCE, type Told } from "../../next/protocol/read-file.ts";
import { env, origin } from "./plugin-context.ts";
import { health, serverDoor, serverFetch } from "./plugin-server.ts";

/**
 * `ovis read-file` (next/protocol/read-file.ts): the Ovis of another PC runs it here, through herdr-core, as the person whose
 * herdr-core that is. No command that somebody types. It reads `/v1/files` and nothing else, and only from that person's Ovis.
 */
export async function readFileCommand(args: readonly string[]): Promise<number> {
  // by 1 the launcher says that there is no Ovis, and by 2 an older one that it does not know the word
  try { return await readFrom(JSON.parse(args[0] ?? "") as Asked); } catch (error) {
    process.stderr.write(`ovis read-file: ${error instanceof Error ? error.message : String(error)}\n`);
    return 3;
  }
}

async function readFrom({ query, range, known, skip }: Asked): Promise<number> {
  if (!await health() || !await isOwnServer()) return await tell({ off: true });
  const token = env["OVIS_TOKEN"] ?? "";
  const answer = await serverFetch(`/v1/files?${new URLSearchParams(query)}`, {
    headers: { "accept-encoding": "identity", ...range !== undefined && { range }, ...known !== undefined && { "if-none-match": known }, ...token !== "" && { authorization: `Bearer ${token}` } },
    redirect: "error", signal: AbortSignal.timeout(15_000),
  });
  const parts: Uint8Array[] = [];
  let left = skip, size = 0;
  for await (const part of answer.body ?? []) {
    const wanted = part.subarray(Math.min(left, part.length));
    left -= part.length - wanted.length;
    parts.push(wanted);
    size += wanted.length;
    if (size > MOST_AT_ONCE) break;
  }
  return await tell({ status: answer.status, headers: Object.fromEntries(answer.headers), more: size > MOST_AT_ONCE }, Buffer.concat(parts).subarray(0, MOST_AT_ONCE));
}

async function tell(told: Told, bytes: Uint8Array = new Uint8Array()): Promise<number> {
  await new Promise<void>((resolve) => { process.stdout.write(Buffer.concat([Buffer.from(`${JSON.stringify(told)}\n`), bytes]), () => resolve()); });
  return 0;
}

/**
 * Whether the server that answered is a program of whoever runs this: another person of this PC may have one on the same
 * port, whose files these are not, and who is to see no token. A machine profile's own socket is proof (ownerDoor).
 */
async function isOwnServer(): Promise<boolean> {
  if (serverDoor() !== null) return true;
  const port = Number(new URL(origin).port || 80);
  if (process.platform === "linux") {
    const tables = ["tcp", "tcp6"].map((name) => { try { return readFileSync(`/proc/net/${name}`, "utf8"); } catch { return ""; } });
    return isHeldBy(process.getuid!(), port, tables.join("\n"));
  }
  if (process.platform !== "darwin") return false;
  // to one who is not root it tells of that person's own programs alone
  const child = Bun.spawn(["/usr/sbin/lsof", "-nP", "-a", "-u", String(process.getuid!()), `-iTCP:${port}`, "-sTCP:LISTEN", "-Fp"], { stdin: "ignore", stdout: "pipe", stderr: "ignore" });
  return /^p\d+$/m.test(await new Response(child.stdout).text());
}

/** Whether `uid` alone listens on `port`, by the tables Linux has of its connections. */
export function isHeldBy(uid: number, port: number, tables: string): boolean {
  const held = tables.split("\n").map((line) => line.trim().split(/\s+/)).filter(([, local, , state]) => state === "0A" && parseInt(local!.split(":")[1]!, 16) === port);
  return held.length > 0 && held.every((fields) => Number(fields[7]) === uid);
}
