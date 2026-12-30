import { toast } from "sonner";
import type { AskChat } from "@/modules/observatory/askChats";
import { recentWork } from "../chatAi";
import { showChrome } from "../chrome";
import { reelsHome, idIn, type Reel } from "./model";
import { followUpPrompt, makePrompt, readyReelRoutine, todayPrompt, type ReelFacts } from "./prompts";
import { canFilm, reelSettings } from "./settings";
import { allReels, readReel } from "./useReels";

export type ReelMode = "look" | "make";

export interface RunStep {
  text: string;
  mode?: ReelMode;
  session?: string;
  resume?: boolean;
}

export type NextStep = (say: (text: string) => void, files: ReadonlySet<string>) => Promise<RunStep | null>;

const newSession = (mode: ReelMode, text: string): RunStep => ({ text, mode, session: crypto.randomUUID(), resume: false });

async function readFacts(folder: string): Promise<ReelFacts> {
  const made = await readyReelRoutine(folder);
  if (made) toast("The steps are in a note you can change", { description: made });
  const [reels, work] = await Promise.all([allReels(), recentWork()]);
  return { folder, reels, work, now: new Date() };
}

export const lookSteps = (folder: string, prompt: (facts: ReelFacts) => string, chrome = true): NextStep[] => [
  async (say) => {
    say("Reading your reels…");
    const [facts] = await Promise.all([readFacts(folder), chrome ? showChrome() : undefined]);
    return newSession("look", prompt(facts));
  },
];

const make = async (folder: string, reels: Reel[]) => newSession("make", makePrompt(await readFacts(folder), reels, reelSettings.get().dir));

export const makeSteps = (folder: string, reel: Reel): NextStep[] => [() => make(folder, [reel])];

export function todaySteps(folder: string, sync: () => Promise<{ problems: string[] } | null>, film: boolean): NextStep[] {
  let known = new Set<string>();
  const choose: NextStep = async (say) => {
    say("Syncing your reels…");
    const [synced] = await Promise.all([sync().catch(() => null), showChrome()]);
    say("Reading your reels…");
    const facts = await readFacts(folder);
    known = new Set(facts.reels.map((r) => r.path));
    return newSession("look", todayPrompt(facts, (r) => idIn(r.url), film, synced ? synced.problems : ["The sync failed, so the numbers may be old."]));
  };
  const finish: NextStep = async (say, files) => {
    say("Getting ready to film…");
    const made = await Promise.all([...files].filter((p) => p.startsWith(`${reelsHome(folder)}/`) && !known.has(p)).map(readReel));
    const idea = made.find((r) => r?.status === "idea");
    return idea ? make(folder, [idea]) : null;
  };
  return film ? [choose, finish] : [choose];
}

const LOOKS = /https?:\/\/|\b(comments?|commented|repl(?:y|ies|ied)|answers?|insights?|chrome|browser|search|find|ideas?)\b/i;
const MAKES = /\b(make|render|film|shoot|record|cut|trim|shorten|voice|music|cover|captions?|opening|redo|fix|finish|louder|quieter|faster|slower)\b/i;

export function modeFor(said: string, before: ReelMode | undefined, film: boolean): ReelMode {
  if (!film || LOOKS.test(said)) return "look";
  return MAKES.test(said) || before === "make" ? "make" : "look";
}

export function followSteps(folder: string, before: AskChat, said: string): NextStep[] {
  return [
    async (say) => {
      const film = canFilm();
      const mode = modeFor(said, before.mode, film);
      const fresh = before.mode !== mode || !before.turns.length;
      if (mode === "look" && LOOKS.test(said)) {
        say("Opening Chrome…");
        await showChrome();
      }
      const text = followUpPrompt(await readFacts(folder), said, {
        mode,
        fresh,
        film,
        dir: reelSettings.get().dir,
        cards: [...new Set(before.turns.flatMap((t) => (t.sources ?? []).map((s) => s.key)))],
        before: before.turns.filter((t) => t.role === "user").map((t) => t.text).slice(-6),
      });
      return fresh ? newSession(mode, text) : { text, mode, session: before.session, resume: true };
    },
  ];
}
