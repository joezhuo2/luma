import { toast } from "@/lib/app/toast";
import { cleanImages } from "@/lib/ai/chatImages";
import { createListeners } from "@/lib/data/store";
import { readStored, writeStored } from "@/lib/data/stored";
import type { AskTurn } from "@/modules/observatory/aiAsk";
import { chatTitle, saveChat, type AskChat } from "@/modules/observatory/askChats";
import { errorText } from "@/modules/observatory/errorText";

const PAINT_MS = 60;

export interface ChatState<Live> {
  chat: AskChat;
  live: Live | null;
  draft: string;
  quote: string;
  images: string[];
  focus: number;
}

interface ChatKeys {
  draft: string;
  quote: string;
  last: string;
  images: string;
}

interface SavingJob {
  folder: string;
  onSaved: () => void;
}

/** The state of one page's chat: the shown chat, the running answer, and what is typed in the box. */
export function createChatBox<Live extends { chat: string }>(keys: ChatKeys, fresh: () => AskChat) {
  let state: ChatState<Live> = { chat: fresh(), live: null, draft: readStored(keys.draft, ""), quote: readStored(keys.quote, ""), images: cleanImages(readStored<unknown>(keys.images, [])), focus: 0 };
  let stop: AbortController | null = null;
  const { emit, subscribe } = createListeners();
  const open = new Map<string, AskChat>();

  const set = (patch: Partial<ChatState<Live>>) => {
    state = { ...state, ...patch };
    if (patch.draft !== undefined) writeStored(keys.draft, patch.draft || null);
    if (patch.quote !== undefined) writeStored(keys.quote, patch.quote || null);
    if (patch.images) writeStored(keys.images, patch.images.length ? patch.images : null);
    emit();
  };

  const keep = (chat: AskChat) => {
    open.set(chat.id, chat);
    if (state.chat.id === chat.id) set({ chat });
  };

  const save = (folder: string, chat: AskChat, onSaved: () => void) =>
    saveChat(folder, chat).then(onSaved, (err: unknown) => void toast.error("Could not save the chat", { description: errorText(err) }));

  const latest = (chat: AskChat) => open.get(chat.id) ?? chat;

  const start = () => {
    writeStored(keys.last, null);
    set({ chat: fresh() });
  };

  return {
    set,
    keep,
    save,
    latest,
    begin(chat: AskChat, ctl: AbortController) {
      stop = ctl;
      keep(chat);
      writeStored(keys.last, chat.id);
    },
    runs: (ctl: AbortController) => stop === ctl,
    /** Puts the answer behind the question `asked` ends with. */
    answer(job: SavingJob, asked: AskChat, turn: AskTurn) {
      const next = { ...latest(asked), turns: [...asked.turns, turn], used: Date.now() };
      keep(next);
      void save(job.folder, next, job.onSaved);
    },
    end() {
      stop = null;
      set({ live: null });
    },
    remember: (id: string) => writeStored(keys.last, id),
    shows(chat: AskChat) {
      open.set(chat.id, chat);
      set({ chat });
    },
    actions: {
      subscribe,
      get: () => state,
      stop: () => stop?.abort(),
      setDraft: (draft: string) => set({ draft }),
      setImages: (images: string[]) => set({ images }),
      attach: (quote: string) => set({ quote, focus: state.focus + 1 }),
      detach: () => set({ quote: "" }),
      lastId: () => readStored<string | null>(keys.last, null),
      cached: (id: string) => open.get(id),
      start,
      patch: (folder: string, chat: AskChat, fields: Partial<AskChat>, onSaved: () => void) => {
        const next = { ...latest(chat), ...fields };
        keep(next);
        return save(folder, next, onSaved);
      },
      forget: (id: string) => {
        open.delete(id);
        if (state.live?.chat === id) stop?.abort();
        if (state.chat.id === id) start();
      },
    },
  };
}

export function withQuestion(before: AskChat, text: string, images: string[] = []): AskChat {
  const turns: AskTurn[] = [...before.turns, { role: "user", text, ...(images.length && { images }) }];
  return { ...before, turns, title: before.title || chatTitle(turns), used: Date.now() };
}

/** Rejects when the run is stopped. */
export function aborted(signal: AbortSignal) {
  const stopped = new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(new DOMException("Stopped", "AbortError")), { once: true }));
  stopped.catch(() => undefined);
  return stopped;
}

/** Draws at most once per `PAINT_MS` while an answer streams in. */
export function paced(draw: () => void) {
  let timer = 0;
  return {
    paint() {
      timer ||= window.setTimeout(() => {
        timer = 0;
        draw();
      }, PAINT_MS);
    },
    cancel() {
      window.clearTimeout(timer);
      timer = 0;
    },
  };
}

export const dayTitle = (title: string, day = new Date()) => `${title}, ${day.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
