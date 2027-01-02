import type { SignalFolders } from "../folders";
import { toast } from "@/lib/app/toast";
import type { AskChat } from "@/modules/observatory/askChats";
import { recentWork } from "../chatAi";
import { showChrome } from "../chrome";
import { studiedFor } from "../studied";
import { INSTAGRAM, idIn, type Reel } from "./model";
import { followUpPrompt, makePrompt, readyReelRoutine, todayPrompt, type ReelFacts } from "./prompts";
import { canFilm, reelSettings } from "./settings";
import { allReels, readReel } from "./useReels";

export type ReelMode = "look" | "make";

export interface RunStep {
  text: string;
  mode?: ReelMode | "chat";
  session?: string;
  resume?: boolean;
  once?: boolean;
  images?: string[];
  again?: RunStep;
}

export type NextStep = (say: (text: string) => void, files: ReadonlySet<string>, signal: AbortSignal) => Promise<RunStep | null>;

const newSession = (mode: ReelMode, text: string): RunStep => ({ text, mode, session: crypto.randomUUID(), resume: false });

async function readFacts(folders: SignalFolders): Promise<ReelFacts> {
  const made = await readyReelRoutine(folders);
  if (made) toast("The steps are in a note you can change", { description: made });
  const [reels, work, studied] = await Promise.all([allReels(folders), recentWork(), studiedFor(folders, INSTAGRAM)]);
  return { folders, reels, work, now: new Date(), studied };
}

export const lookSteps = (folders: SignalFolders, prompt: (facts: ReelFacts) => string, chrome = true): NextStep[] => [
  async (say) => {
    say("Reading your reels…");
    const [facts] = await Promise.all([readFacts(folders), chrome ? showChrome() : undefined]);
    return newSession("look", prompt(facts));
  },
];

const make = async (folders: SignalFolders, reels: Reel[]) => newSession("make", makePrompt(await readFacts(folders), reels, reelSettings.get().dir));

export const makeSteps = (folders: SignalFolders, reel: Reel): NextStep[] => [() => make(folders, [reel])];

export function todaySteps(folders: SignalFolders, sync: () => Promise<{ problems: string[] } | null>, film: boolean): NextStep[] {
  let known = new Set<string>();
  const choose: NextStep = async (say) => {
    say("Syncing your reels…");
    const [synced] = await Promise.all([sync().catch(() => null), showChrome()]);
    say("Reading your reels…");
    const facts = await readFacts(folders);
    known = new Set(facts.reels.map((r) => r.path));
    return newSession("look", todayPrompt(facts, (r) => idIn(r.url), film, synced ? synced.problems : ["The sync failed, so the numbers may be old."]));
  };
  const finish: NextStep = async (say, files) => {
    say("Getting ready to film…");
    const made = await Promise.all([...files].filter((p) => p.startsWith(`${folders.instagram}/`) && !known.has(p)).map(readReel));
    const idea = made.find((r) => r?.status === "idea");
    return idea ? make(folders, [idea]) : null;
  };
  return film ? [choose, finish] : [choose];
}

const PAGES = /https?:\/\/|\b(insights?|chrome|browser|search|find)\b/i;
const LOOKS = /\b(comments?|commented|repl(?:y|ies|ied)|answers?|ideas?)\b/i;
const NEW_IDEAS = /\b(new|more|other|different|another|some|few)\b[^.!?]*\bideas?\b/i;
const MAKES = /\b(make|render|film|shoot|record|cut|trim|shorten|voice|music|cover|captions?|opening|redo|fix|finish|louder|quieter|faster|slower)\b/i;

export function modeFor(said: string, before: ReelMode | undefined, film: boolean): ReelMode {
  if (!film || PAGES.test(said) || NEW_IDEAS.test(said)) return "look";
  if (MAKES.test(said) && !/^\s*(?:any|are|did|do|does|how|what|which|who|why)\b/i.test(said)) return "make";
  return before === "make" && !LOOKS.test(said) ? "make" : "look";
}

export function followSteps(folders: SignalFolders, before: AskChat, said: string): NextStep[] {
  return [
    async (say) => {
      const film = canFilm();
      const mode = modeFor(said, before.mode === "chat" ? undefined : before.mode, film);
      const fresh = before.mode !== mode || !before.turns.length;
      if (mode === "look" && (PAGES.test(said) || LOOKS.test(said))) {
        say("Opening the browser…");
        await showChrome();
      }
      const text = followUpPrompt(await readFacts(folders), said, {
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
