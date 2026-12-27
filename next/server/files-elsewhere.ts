import { homedir } from "node:os";
import { posix } from "node:path";
import type { Folder } from "../protocol/v1.ts";
import { Refusal } from "./ask.ts";
import { type Asked, compare, drawn, given, isSecret, KEYS, MOST_EDITED, MOST_ENTRIES, MOST_TEXT, namesIn, Refused, secret } from "./files.ts";
import { within } from "./page.ts";
import type { Runtime } from "./runtime.ts";

/** herdr-core carries 8 MB of what a program says at most: what stands before the bytes of a file has room in the rest. */
const MOST_AT_ONCE = 8_000_000 - 1_000_000;

/**
 * What is at the path `$1`, which begins in the folder `$2` if it begins nowhere, and of a file `$4` bytes from `$3` on.
 * Each value ends in a NUL. First `d` or `f`, the person's folder, where that really is, and where the path really leads:
 * each link is followed here, as not every machine has a program for that. Nothing below
 * the folders that the other arguments name in the person's own, by the disk's own numbers: a link or a second mount
 * leads to the same. Then where those folders really are, a line for each, and what is mounted there, if it is a Linux. Then the entries of the folder, as
 * `<d|f> <size> <name>`, or the file's size, what tells when it was written, how many names it has on the disk, and its
 * bytes. What was opened has to be the file that was looked at, and a later part of it has to be of the same one to its end.
 * Exit 4: nothing is there; 5: no ordinary file; 6: not allowed; 7: another file came in its place; 9: nobody reaches there.
 */
const LOOK = `unset CDPATH
set -f
p=$1 base=$2 from=$3 count=$4 links=0
shift 4
for c do shift; set -- "$@" "$HOME/$c"; done
[ -z "$XDG_CONFIG_HOME" ] || set -- "$@" "$XDG_CONFIG_HOME/ovis" "$XDG_CONFIG_HOME/herdr-web-ui"
[ -z "$OVIS_STATE_DIR" ] || set -- "$@" "$OVIS_STATE_DIR"
mounts() { for c do cd -P -- "$c" 2>/dev/null && printf '%s\\n' "$PWD"; done; printf '\\000'; cat /proc/self/mountinfo 2>/dev/null; printf '\\000'; }
closed() { q=$PWD; while :; do for c do [ "$q" -ef "$c" ] && exit 9; done; [ "$q" != / ] || break; q=\${q%/*}; q=\${q:-/}; done; }
case $p in "~") p=$HOME ;; "~/"*) p=$HOME/\${p#"~/"} ;; /*) ;; *) p=$base/$p ;; esac
own=$(cd -P -- "$HOME" 2>/dev/null && pwd)
while [ ! -d "$p" ]; do
  p=\${p%/} d=\${p%/*} n=\${p##*/}
  cd -P -- "\${d:-/}" 2>/dev/null || { [ -d "\${d:-/}" ] && exit 6; exit 4; }
  [ -L "./$n" ] || break
  links=$((links + 1)); [ "$links" -le 40 ] || exit 4
  to=$(readlink "./$n") || exit 4
  case $to in /*) p=$to ;; *) p=\${PWD%/}/$to ;; esac
done
if [ -d "$p" ]; then
  cd -P -- "$p" 2>/dev/null && [ -r . ] || exit 6
  closed "$@"
  printf '%s\\000' d "$HOME" "$own" "$PWD"
  (mounts "$@")
  if find . -maxdepth 0 -printf '' 2>/dev/null; then
    find -L . -mindepth 1 -maxdepth 1 -printf '%y %s %f\\000' 2>/dev/null
  else
    set +f
    for f in ./* ./.[!.]* ./..?*; do
      if [ -d "$f" ]; then printf 'd 0 %s\\000' "\${f#./}"
      elif [ -f "$f" ]; then s=$(wc -c < "$f" 2>/dev/null) || s=0; printf 'f %s %s\\000' "$((s))" "\${f#./}"
      fi
    done
  fi
  exit 0
fi
[ -e "./$n" ] || exit 4
[ -f "./$n" ] || exit 5
[ -r "./$n" ] || exit 6
closed "$@"
was=$(stat -c '%s %h %i %y %z' "./$n" 2>/dev/null || stat -f '%z %l %i %Fm %Fc' "./$n" 2>/dev/null) && [ -n "$was" ] || exit 8
exec 3< "./$n" || exit 6
same() { [ "$(stat -L -c '%s %h %i %y %z' /dev/fd/3 2>/dev/null || stat -f '%z %l %i %Fm %Fc' <&3 2>/dev/null)" = "$was" ]; }
same || exit 7
printf '%s\\000' f "$HOME" "$own" "\${PWD%/}/$n"
(mounts "$@")
set -- $was
printf '%s\\000' "$1" "$was" "$2"
if [ "$from" -gt 0 ]; then tail -c "+$((from + 1))" <&3 | head -c "$count"; else head -c "$count" <&3; fi
same || exit 7`;

const missing = (): Error => Object.assign(new Error("There is no such file"), { code: "ENOENT" });
const moved = (): Refused => new Refused(409, "moved", "The file was changed just now");
interface Part { path: string; size: number; stamp: string; bytes: Buffer<ArrayBuffer> }

/**
 * The files of a machine that herdr-core reaches, on which no Ovis runs: its own shell reads them, as its person. They are
 * read and nothing else, by the rules of files.ts for what a person is kept from: where a path really leads counts, and
 * the shell that finds that out gives the bytes in the same breath.
 */
export class FilesElsewhere {
  /** `kept`: the folders of this PC that nobody reaches into, which the machine has at the same place in its person's folder. */
  constructor(private readonly exec: NonNullable<Runtime["exec"]>, private readonly kept: readonly string[]) {
    this.#closed = [...KEYS, ".config/ovis", ".config/herdr-web-ui", ...kept.map((path) => posix.relative(homedir(), path)).filter((way) => way !== "" && !way.startsWith(".."))];
  }
  /** By their names in the person's folder. */
  readonly #closed: readonly string[];

  async read(path: string, folder: string | null, asked: Asked = {}): Promise<Response> {
    const found = await this.#look(path, folder, 0, MOST_EDITED);
    // without a tag: a page that has one asks for the folder every few seconds, and each time a shell would start there
    if ("entries" in found) return Response.json(found, { headers: { "cache-control": "no-store", allow: "GET" } });
    const { path: real, size, stamp, bytes: start } = found;
    return given({ path: real, size, stamp, start, puts: false, rest: (from, to) => this.#stream(found, from, to, asked.until) }, asked);
  }

  /** As the one of files.ts. */
  async page(path: string, folder: string | null, known: string | null = null): Promise<Response> {
    const page = await this.#file(path, folder);
    return drawn(page.path, await this.#whole(page, MOST_TEXT), known, async (path, most) => {
      try {
        // Windows has made a path of its own of it
        const one = await this.#file(process.platform === "win32" ? path.replace(/^[a-z]:/i, "").replaceAll("\\", "/") : path, null);
        return within(page.path, one.path) === null ? null : await this.#whole(one, most);
      } catch { return null; }
    });
  }

  async #file(path: string, folder: string | null, from = 0, count = MOST_EDITED): Promise<Part> {
    const found = await this.#look(path, folder, from, count);
    if ("entries" in found) throw new Refused(403, "no_file", "This is no ordinary file");
    return found;
  }
  /** `count` bytes more of a file, which must still be the one that was found. */
  async #more({ path, size, stamp }: Part, from: number, count: number): Promise<Buffer<ArrayBuffer>> {
    const next = await this.#file(path, null, from, Math.min(count, MOST_AT_ONCE));
    if (next.path !== path || next.size !== size || next.stamp !== stamp) throw moved();
    return next.bytes;
  }
  async #whole(file: Part, most: number): Promise<Uint8Array | null> {
    if (file.size > most) return null;
    const parts = [file.bytes];
    for (let at = file.bytes.length; at < file.size; at += parts.at(-1)!.length) parts.push(await this.#more(file, at, file.size - at));
    return Buffer.concat(parts);
  }
  #stream(file: Part, from: number, to: number, until: Asked["until"]): ReadableStream<Uint8Array> {
    let at = from, over = false, released = (): void => {};
    const end = (): void => { over = true; released(); };
    return new ReadableStream<Uint8Array>({
      start(reader) {
        released = until?.(() => { if (!over) reader.error(new Error("The right to this file ended")); end(); }) ?? released;
        if (over) released();
      },
      pull: async (reader) => {
        try {
          const bytes = await this.#more(file, at, to - at);
          if (over) return;
          at += bytes.length;
          reader.enqueue(bytes);
          if (at < to) return;
          end();
          reader.close();
        } catch (error) {
          if (over) return;
          end();
          reader.error(error);
        }
      },
      cancel: end,
    }, { highWaterMark: 0 });
  }

  async #look(path: string, folder: string | null, from: number, count: number): Promise<Folder | Part> {
    if (!path || /\p{Cc}/u.test(path) || !/^(?:\/|~(?:\/|$))/.test(path) && !folder?.startsWith("/")) throw new Refused(400, "invalid", "This is no path");
    if (isSecret(posix.normalize(path))) throw secret();
    const { code, out, cut } = await this.exec(["/bin/sh", "-c", LOOK, "ovis", path, folder ?? "", String(from), String(count), ...this.#closed]).catch((error: unknown) => {
      if (error instanceof Refusal && /^(?:unavailable|closed|machine_unknown|timeout|unsure|not_running)$/.test(error.kind ?? "")) throw new Refused(503, "machine_unavailable", "herdr-core does not reach that machine now");
      throw new Refused(501, "failed", "herdr-core cannot read files on that machine");
    });
    if (code === 4) throw missing();
    if (code === 5) throw new Refused(403, "no_file", "This is no ordinary file");
    if (code === 6) throw new Refused(403, "not_allowed", "That machine does not allow it");
    if (code === 7) throw moved();
    if (code === 9) throw secret();
    let at = 0;
    const next = (): string | null => { const end = out.indexOf(0, at), value = end < 0 ? null : out.toString("utf8", at, end); at = end + 1 || at; return value; };
    // a shell may leave two slashes at the beginning, which is another spelling of the same place
    const place = (): string | null => { const said = next(); return said && posix.normalize(said); };
    const kind = next(), [home, own, real] = [place(), place(), place()], closed = next(), table = next();
    if (code !== 0 || !home || own === null || !real || closed === null || table === null) throw new Refused(500, "failed", "That machine did not read it");
    if ((table ? namesIn(table, real) : [real]).some((name) => this.#isClosed(name, [home, own], closed.split("\n").filter(Boolean)))) throw secret();
    if (kind === "d") return listed(real, next, cut);
    const [size, time, names] = [next(), next(), next()], bytes = Buffer.from(out.subarray(at));
    if (Number(names) > 1) throw new Refused(403, "linked", "This file has a second name on the disk");
    if (cut || bytes.length !== Math.max(0, Math.min(count, Number(size) - from))) throw moved();
    return { path: real, size: Number(size), stamp: String(time).replace(/[^\d.]+/g, "_"), bytes };
  }

  /** Whether nobody reaches there, by where it really is. A Mac takes a name in capitals for the same one. */
  #isClosed(real: string, homes: readonly string[], closed: readonly string[]): boolean {
    const fold = (path: string): string => path.normalize("NFC").toLowerCase();
    const all = ["/proc", "/sys", ...this.kept, ...closed, ...homes.filter(Boolean).flatMap((home) => this.#closed.map((name) => posix.join(home, name)))];
    return isSecret(real) || all.some((folder) => `${fold(real)}/`.startsWith(`${fold(folder)}/`));
  }
}

function listed(path: string, next: () => string | null, cut: boolean): Folder {
  const entries: Folder["entries"] = [];
  for (let entry = next(); entry !== null; entry = next()) {
    const [, kind, size, name] = /^(\w) (\d+) ([^]+)$/.exec(entry) ?? [];
    // a link that leads nowhere is left out
    if (name !== undefined && !/l/i.test(kind!)) entries.push({ name, folder: kind === "d", size: Number(size), changed: 0 });
  }
  entries.sort((a, b) => compare(a.name, b.name));
  return { path, entries: entries.slice(0, MOST_ENTRIES).sort((a, b) => Number(b.folder) - Number(a.folder)), cut: cut || entries.length > MOST_ENTRIES };
}
