import { type ReactNode, useEffect, useRef, useState } from "react";
import { go } from "../go.ts";
import { later } from "../later.ts";
import { change as ask } from "../layout.ts";
import type { PcView } from "../pc.ts";
import { linkTo, paneOf } from "../pcs.ts";
import { screenAt } from "../way.ts";
import { t } from "../words.ts";
import { folderFor } from "./new-space-parts.ts";
import { Failed } from "./tabs.tsx";

const useAhead = later(() => import("../typed-ahead.ts"));

/** Shared controller for starting a plain-shell workspace from sidebar `+` controls. */
export interface NewSpace {
  start: (pc: PcView) => Promise<void>;
  busy: (pc: PcView) => boolean;
  said: ReactNode;
}

interface Pending {
  pane: string;
  from: string;
  op: number;
  left: boolean;
}

interface Notice {
  pc: string;
  why: string;
  uncertain: boolean;
}

/** Starts a new workspace with a plain shell immediately, as the Herdr app's sidebar `+` button does. Owned once at App level so state survives list folding and PC switches. */
export function useNewSpace(pcs: readonly PcView[], chosen: string | undefined): NewSpace {
  const inFlightRef = useRef(new Set<string>());
  const [inFlight, setInFlight] = useState<ReadonlySet<string>>(() => new Set());
  const madeRef = useRef(new Map<string, Pending>());
  const [made, setMade] = useState<ReadonlyMap<string, Pending>>(() => new Map());
  /** Exact server-returned panes whose event had not arrived by the 10s timeout; still reconciled if they arrive late. */
  const lateRef = useRef(new Map<string, Pending>());
  const uncertainRef = useRef(new Set<string>());
  const [notice, setNotice] = useState<Notice | null>(null);
  /** Global type-ahead ownership token only; never suppresses another PC's pending navigation. */
  const latestOpRef = useRef(0);
  const timersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const ahead = useAhead();

  // Open a newly created terminal once its PC reports it (including exact-pane late arrivals), and clean up removed PCs.
  useEffect(() => {
    for (const address of [...uncertainRef.current]) {
      if (!pcs.some((one) => one.address === address)) uncertainRef.current.delete(address);
    }
    if (madeRef.current.size === 0 && lateRef.current.size === 0) return;
    const now = screenAt(location.href);
    let madeChanged = false;
    let opened = false;
    const check = (map: Map<string, Pending>, isLate: boolean): void => {
      for (const [address, entry] of [...map]) {
        const target = pcs.find((one) => one.address === address);
        if (!target) {
          map.delete(address);
          if (!isLate) madeChanged = true;
          if (!isLate && entry.op === latestOpRef.current) ahead?.letGo(entry.from);
          continue;
        }
        if (!entry.left && entry.from !== now) {
          entry.left = true;
          if (!isLate && entry.op === latestOpRef.current) ahead?.letGo(entry.from);
        }
        if (!paneOf(target, entry.pane)) continue;
        map.delete(address);
        if (!isLate) madeChanged = true;
        else {
          uncertainRef.current.delete(address);
          setNotice((current) => current && current.pc === address ? null : current);
        }
        if (!opened && !entry.left && entry.from === now) {
          opened = true;
          const link = linkTo(target, entry.pane, "terminal");
          const quiet = !isLate && entry.op === latestOpRef.current
            ? ahead?.leadTo(`${target.address}/v1/panes/${encodeURIComponent(entry.pane)}`, entry.from, screenAt(link)) === false
            : false;
          go(link, false, quiet);
        }
      }
    };
    check(madeRef.current, false);
    check(lateRef.current, true);
    if (madeChanged) setMade(new Map(madeRef.current));
  });

  // One that ended immediately is never reported; arm an independent 10s timer per live PC.
  useEffect(() => {
    const timers = timersRef.current;
    for (const [address, timer] of [...timers]) {
      const target = pcs.find((one) => one.address === address);
      if (!madeRef.current.has(address) || target?.connection !== "live") {
        clearTimeout(timer);
        timers.delete(address);
      }
    }
    for (const [address, entry] of madeRef.current) {
      if (timers.has(address)) continue;
      const target = pcs.find((one) => one.address === address);
      if (target?.connection !== "live") continue;
      const { op } = entry;
      timers.set(address, setTimeout(() => {
        timers.delete(address);
        const current = madeRef.current.get(address);
        if (!current || current.op !== op) return;
        madeRef.current.delete(address);
        setMade(new Map(madeRef.current));
        if (current.op === latestOpRef.current) ahead?.letGo(current.from);
        if (!current.left) {
          lateRef.current.set(address, current);
          uncertainRef.current.add(address);
          setNotice({ pc: address, why: t.startedAndGone, uncertain: true });
        }
      }, 10_000));
    }
  });

  useEffect(() => () => {
    for (const timer of timersRef.current.values()) clearTimeout(timer);
    timersRef.current.clear();
  }, []);

  const start = async (pc: PcView): Promise<void> => {
    const address = pc.address;
    if (inFlightRef.current.has(address) || madeRef.current.has(address)) return;
    // Retain ambiguity on an uncertain or timed-out create until the exact pane arrives or the user dismisses the warning.
    if (uncertainRef.current.has(address)) {
      const late = lateRef.current.get(address);
      if (late && paneOf(pc, late.pane)) {
        lateRef.current.delete(address);
        uncertainRef.current.delete(address);
        setNotice((current) => current && current.pc === address ? null : current);
        go(linkTo(pc, late.pane, "terminal"), false);
        return;
      }
      setNotice({ pc: address, why: late ? t.startedAndGone : t.maybeDone, uncertain: true });
      return;
    }
    setNotice((current) => current && current.pc === address ? null : current);
    const op = ++latestOpRef.current;
    inFlightRef.current.add(address);
    setInFlight(new Set(inFlightRef.current));
    const from = screenAt(location.href);
    ahead?.typeAhead(from);
    try {
      const outcome = await ask(address, { do: "new_workspace", folder: folderFor(pc, chosen) });
      if ("pane" in outcome && outcome.pane !== null) {
        const left = from !== screenAt(location.href);
        madeRef.current.set(address, { pane: outcome.pane, from, op, left });
        setMade(new Map(madeRef.current));
        if (left && op === latestOpRef.current) ahead?.letGo(from);
      } else {
        if (op === latestOpRef.current) ahead?.letGo(from);
        if ("unsure" in outcome) {
          uncertainRef.current.add(address);
          setNotice({ pc: address, why: t.maybeDone, uncertain: true });
        } else if ("failed" in outcome) {
          setNotice({ pc: address, why: `${t.notDone} ${outcome.failed}`, uncertain: false });
        }
      }
    } finally {
      inFlightRef.current.delete(address);
      setInFlight(new Set(inFlightRef.current));
    }
  };

  return {
    start,
    busy: (pc: PcView) => inFlight.has(pc.address) || made.has(pc.address),
    said: notice !== null && <Failed why={notice.why} onClose={() => {
      if (notice.uncertain) {
        uncertainRef.current.delete(notice.pc);
        lateRef.current.delete(notice.pc);
      }
      setNotice(null);
    }} />,
  };
}
