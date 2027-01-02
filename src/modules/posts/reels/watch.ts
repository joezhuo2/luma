import type { SignalFolders } from "../folders";
import { toast } from "@/lib/app/toast";
import { MAX_IMAGES, saveImage } from "@/lib/ai/chatImages";
import { transcribeSamples } from "@/lib/ai/voice";
import { trashVaultPath } from "@/lib/native/vaultNative";
import { loadStudied, type Studied } from "../studied";
import { watchPrompt } from "../studyPrompt";
import { codeIn, INSTAGRAM } from "./model";
import type { NextStep } from "./runs";

interface Film {
  code: string;
  seconds: number;
  frames: string;
  sound: string | null;
}

export interface Watched {
  url: string;
  seconds: number;
  said: string;
  image: string;
}

const bytesOf = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

export function samplesOf(sound: string): Float32Array {
  const { buffer } = bytesOf(sound);
  return Float32Array.from(new Int16Array(buffer, 0, buffer.byteLength >> 1), (v) => v / 32768);
}

async function watchReel(folders: SignalFolders, url: string, signal: AbortSignal): Promise<Watched | null> {
  const { invoke } = await import("@tauri-apps/api/core");
  const { posts } = await invoke<{ posts: Film[] }>("reel_watch", { code: codeIn(url) });
  const film = posts[0];
  if (!film || signal.aborted) return null;
  const said = film.sound ? await transcribeSamples(samplesOf(film.sound)).catch(() => "") : "";
  if (signal.aborted) return null;
  const image = await saveImage(folders.shared, new File([bytesOf(film.frames.split(",")[1] ?? "")], "frames.jpg", { type: "image/jpeg" }));
  return { url, seconds: film.seconds, said, image };
}

export function watchSteps(folders: SignalFolders, find: NextStep, before: Studied[], picked: string[], count: number): { steps: NextStep[]; clean: () => void } {
  const known = new Set(before.map((s) => s.key));
  const chosen = new Set(picked.map(codeIn));
  const images: string[] = [];
  let session: string | undefined;
  let urls: string[] = [];

  const first: NextStep = async (say, files, signal) => {
    const step = await find(say, files, signal);
    session = step?.session;
    return step;
  };
  const watch =
    (batch: number): NextStep =>
    async (say, _, signal) => {
      if (!batch) urls = (await loadStudied(folders, INSTAGRAM)).filter((s) => s.site === INSTAGRAM && codeIn(s.url) && s.lasts !== "dropped" && (chosen.has(s.key) || !known.has(s.key))).map((s) => s.url);
      const mine = urls.slice(batch * MAX_IMAGES, (batch + 1) * MAX_IMAGES);
      const seen: Watched[] = [];
      for (const [i, url] of mine.entries()) {
        if (signal.aborted) return null;
        say(`Watching reel ${batch * MAX_IMAGES + i + 1} of ${urls.length}…`);
        const watched = await watchReel(folders, url, signal).catch(() => null);
        if (!watched) continue;
        seen.push(watched);
        images.push(watched.image);
      }
      if (signal.aborted || !mine.length) return null;
      if (!seen.length) {
        toast.warning("Luna could not open the videos", { description: "These lessons come from the text of the pages only." });
        return null;
      }
      return { text: watchPrompt(folders, seen, mine.filter((url) => !seen.some((s) => s.url === url))), mode: "look", session, resume: true, images: seen.map((s) => s.image) };
    };

  const batches = Math.ceil(Math.max(count, picked.length) / MAX_IMAGES);
  return {
    steps: [first, ...Array.from({ length: batches }, (_, i) => watch(i))],
    clean: () => images.splice(0).forEach((path) => void trashVaultPath(path).catch(() => undefined)),
  };
}
