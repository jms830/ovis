import { AppWindow, ArrowUpDown, Camera, Eye, Globe, Keyboard, type LucideIcon, MessageSquare, MousePointer2, TextCursorInput, X } from "lucide-react";
import { type KeyboardEvent as ReactKeyboardEvent, type RefObject, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { PageAct } from "../../protocol/v1.ts";
import { Mark, matching, SMALL } from "../parts.tsx";
import { settings, settingsVersion, subscribeSettings } from "../settings.ts";
import { Hand, type Manner } from "./browser-hand.ts";
import type { BrowserLine } from "./browser-line.ts";
import { Stills } from "./browser-stills.ts";
import { t } from "./browser-words.ts";

const stillness = matching("(prefers-reduced-motion: reduce)");
export function useManner(): Manner {
  useSyncExternalStore(subscribeSettings, settingsVersion);
  const less = stillness(), { agentMoves } = settings;
  return agentMoves === "off" ? "off" : less || agentMoves === "quiet" ? "calm" : "full";
}

const OVER = "pointer-events-none absolute top-0 left-0", SIGN = "drop-shadow-[0_2px_3px_#0007]";
/** What the agent does, drawn over the picture of its page: its pointer, what it says of that, and the marks of a press. Whoever does not see it hears the row over the page. */
export function AgentHand({ line, picture, agent, has, ends }: { line: BrowserLine; picture: RefObject<HTMLCanvasElement | null>; agent: { id: string; name: string } | null; /** Who has the page: over one that its agent does not drive nothing is drawn. */ has: "agent" | "person" | null; /** The agent's turn is over. */ ends: boolean }) {
  const manner = useManner(), now = useRef(manner), hand = useRef<Hand>(null);
  now.current = manner;
  const across = useRef<HTMLDivElement>(null), down = useRef<HTMLDivElement>(null), tip = useRef<HTMLDivElement>(null), says = useRef<HTMLDivElement>(null), words = useRef<HTMLSpanElement>(null), lift = useRef<HTMLCanvasElement>(null), glass = useRef<HTMLCanvasElement>(null), looks = useRef<HTMLDivElement>(null), sweep = useRef<HTMLDivElement>(null), dots = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const one = hand.current = new Hand({
      across: across.current!, down: down.current!, tip: tip.current!, says: says.current!, words: words.current!, lift: lift.current!, glass: glass.current!, looks: looks.current!, sweep: sweep.current!, dots: [...dots.current!.children] as HTMLElement[],
    }, picture.current!, { drawn: () => line.now().drawn, manner: () => now.current, says: t.act, holds: line.holds });
    // at once, and not once it is drawn anew: the next picture may be there by then
    const follow = (): void => {
      const { page, acts, drawn } = line.now();
      if (!drawn) one.redraws();
      if (page?.driven && !page.taken) one.follows(acts);
    };
    follow();
    const over = line.subscribe(follow), unwatched = line.watch(() => one.redraws()), sizes = new ResizeObserver(() => one.resizes());
    sizes.observe(picture.current!);
    return () => { over(); unwatched(); sizes.disconnect(); one.leaves(); };
  }, [line]);
  const had = useRef<typeof has>(null), was = useRef(ends);
  useLayoutEffect(() => {
    if (has !== "agent" || manner === "off") hand.current!.leaves();
    if (has && has !== had.current) hand.current!.passes(has);
    // its turn is over, or it has left the page to nobody
    else if ((has === "agent" && ends && !was.current) || (!has && had.current === "agent" && !was.current)) hand.current!.passes("done");
    had.current = has;
    was.current = ends;
  }, [has, ends, manner]);
  return <div aria-hidden className={`${OVER} size-full overflow-hidden`}>
    <div ref={looks} className={`${OVER} rounded-lg opacity-0 shadow-[0_0_0_2px_#15171b,0_0_0_3.5px_#fff]`} />
    <canvas ref={lift} className={`${OVER} opacity-0 shadow-[0_8px_20px_-4px_#0008]`} />
    <canvas ref={glass} className={`agent-glass ${OVER} size-22 rounded-full opacity-0`} />
    <div ref={dots}>{Array.from({ length: 8 }, (_, i) => <i key={i} className={`${OVER} size-2 rounded-full bg-[#15171b] opacity-0 shadow-[0_0_0_1.5px_#fff]`} />)}</div>
    <div ref={sweep} data-to="agent" className={`agent-sweep ${OVER} h-full w-full opacity-0`} />
    <div ref={says} className={`group/says ${OVER} max-w-60 rounded-lg bg-pop px-2.5 py-1.5 text-xs/tight font-medium text-balance text-strong opacity-0 shadow-[0_0_0_1px_#fff,0_0_0_2.5px_#15171b,0_8px_20px_-4px_#0006]`}><span ref={words} className="block group-data-[failed=true]/says:text-blocked" /></div>
    <div ref={across} className={`${OVER} opacity-0`}><div ref={down}><div ref={tip} className="origin-top-left">
      <svg viewBox="0 0 24 24" width="26" height="26" className={`-mt-0.5 -ml-1 block ${SIGN}`}><path d="M4 2.5 20 11l-7 2.2L9.4 20Z" fill="#15171b" stroke="#fff" strokeWidth="1.8" strokeLinejoin="round" /></svg>
      <span className="absolute top-4.5 left-4 block rounded-[5px] bg-pop shadow-[0_0_0_1.5px_#fff]"><Mark agent={agent} size={17} /></span>
    </div></div></div>
  </div>;
}

const ICONS: Record<NonNullable<PageAct["kind"]>, LucideIcon> = { read: Eye, screenshot: Camera, click: MousePointer2, type: TextCursorInput, press: Keyboard, scroll: ArrowUpDown, navigate: Globe, "close-window": AppWindow, "answer-dialog": MessageSquare };

/** What the agent has done in the page so far, as small pictures, taken whether somebody has them `open` or not: one of them pressed stands over the page, until somebody goes back to what is there now. */
export function Trail({ open, line, picture, acts, taken, chosen, choose }: { open: boolean; line: BrowserLine; picture: RefObject<HTMLCanvasElement | null>; acts: readonly PageAct[]; taken: boolean; chosen: number | null; choose: (n: number | null) => void }) {
  const [stills] = useState(() => new Stills()), all = useSyncExternalStore(stills.subscribe, stills.now), row = useRef<HTMLOListElement>(null), last = acts.at(-1)?.n;
  useLayoutEffect(() => {
    const take = (isNew = false): void => {
      const { page, drawn, acts } = line.now();
      if (page?.taken) stills.hides(drawn?.document);
      else stills.takes(acts, picture.current!, drawn?.document, isNew);
    };
    take();
    const over = line.subscribe(() => take()), unwatched = line.watch(() => take(true));
    return () => { over(); unwatched(); stills.clear(); };
  }, [line, stills]);
  // the newest one is in view, unless somebody looks at another
  useEffect(() => { if (chosen === null) row.current?.scrollTo({ left: row.current.scrollWidth }); }, [last, chosen, open]);
  useEffect(() => { if (chosen !== null && !acts.some(({ n }) => n === chosen)) choose(null); }, [acts, chosen]);
  // whoever takes the page has it before them, and may look back from there
  useEffect(() => { if (taken) choose(null); }, [taken]);
  const shown = acts.find(({ n }) => n === chosen), still = shown && all.get(shown.n);
  const buttons = (): HTMLButtonElement[] => [...row.current!.querySelectorAll("button")];
  /** Back to the step that was looked at. */
  const closes = (): void => { buttons()[acts.findIndex(({ n }) => n === chosen)]?.focus(); choose(null); };
  const onKeys = (event: ReactKeyboardEvent): void => {
    if (event.key === "Escape" && shown) { event.stopPropagation(); closes(); return; }
    const all = buttons(), at = all.indexOf(event.target as HTMLButtonElement), to = at < 0 ? undefined : { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: all.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    all[Math.max(0, Math.min(all.length - 1, to))]!.focus();
  };
  return <>
    {shown && <div role="group" aria-label={t.act(shown)} className="absolute inset-0 z-10 flex flex-col overflow-hidden bg-panel" onKeyDown={onKeys}>
      <div className="flex h-10 flex-none items-center gap-2 border-b border-hair bg-chrome pr-1.5 pl-3 text-xs"><b className={`min-w-0 flex-1 truncate font-medium ${shown.ends === "failed" ? "text-blocked" : "text-strong"}`}>{t.act(shown)}</b><button type="button" className={SMALL} aria-label={t.toNow} title={t.toNow} onClick={closes}><X size={14} aria-hidden /></button></div>
      <div className="m-3 grid min-h-0 flex-1 place-items-center [container-type:size]">{still ? <div className="relative size-fit"><img src={still} alt="" className="block max-h-[100cqh] max-w-[100cqw] rounded-md" />{shown.box && shown.box.width > 0 && <i className="absolute rounded-md shadow-[0_0_0_2px_#15171b,0_0_0_3.5px_#fff]" style={{ left: `${shown.box.x * 100}%`, top: `${shown.box.y * 100}%`, width: `${shown.box.width * 100}%`, height: `${shown.box.height * 100}%` }} />}</div> : <p className="text-center text-xs text-dim">{t.noStill}</p>}</div>
    </div>}
    <ol ref={row} aria-label={t.trail} onKeyDown={onKeys} className={`${open ? "flex" : "hidden"} absolute inset-x-0 top-full h-16 items-center gap-1.5 overflow-x-auto overscroll-contain border-t border-hair bg-chrome px-2 [scrollbar-width:none]`}>
      {acts.map((act) => { const Icon = ICONS[act.kind ?? "click"], small = all.get(act.n), says = t.act(act); return <li key={act.n} className="flex-none">
        <button type="button" tabIndex={act.n === (chosen ?? last) ? 0 : -1} aria-label={says} title={says} aria-pressed={act.n === chosen} onClick={() => choose(act.n === chosen ? null : act.n)} className="relative grid h-12 w-14 place-items-center overflow-hidden rounded-md border border-hair-strong bg-panel text-dim hover:text-strong aria-pressed:border-strong">
          {small && <img src={small} alt="" className="absolute inset-0 size-full object-cover object-top" />}
          {!small && <span className="line-clamp-3 self-start px-1 pt-0.5 text-left text-[10px]/3 break-keep">{says}</span>}
          <span className={`absolute right-0.5 bottom-0.5 grid size-5 place-items-center rounded-sm border border-hair-strong bg-pop ${act.ends === "failed" ? "text-blocked" : "text-text"}`}>{act.ends === "failed" ? <X size={12} aria-hidden /> : <Icon size={12} aria-hidden />}</span>
        </button></li>; })}
    </ol>
  </>;
}
