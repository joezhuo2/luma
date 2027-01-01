import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { fetchGithubActivity } from "@/lib/orbit/activity";
import { askAi } from "@/lib/ai/ai";
import { useAssistantAi } from "@/lib/settings/assistantSettings";
import { changeNote } from "@/lib/notes/noteFiles";
import { isDesktop } from "@/lib/native/platform";
import { addDays, toLocalDateStr } from "@/lib/utils";
import { localNow } from "@/modules/jobs/noteBody";
import { useStored } from "@/lib/data/stored";
import { openLink, useOpenNote } from "@/modules/jobs/ui";
import type { NoteActions } from "@/modules/jobs/useNoteActions";
import { SIGNAL_CHATS } from "@/modules/observatory/askChats";
import { errorText } from "@/modules/observatory/errorText";
import { chatsKey } from "@/modules/observatory/PastChats";
import { signalChat, useSignalRunning } from "../chatStore";
import { draftCount } from "../settings";
import { parseReelAnswers, reelAnswersInput } from "./answers";
import { editReelComments, reelCommentsPath, type ReelComment } from "./comments";
import { addNewFiles, FILES_KEY, newFiles, showFile, useReelFiles } from "./files";
import { addInspiration, dropInspiration, inspirationPath } from "./inspiration";
import { MIN_REELS, ratedReels } from "./lessons";
import { editReel, reelLabel, reelTitle, type Reel, type ReelFields } from "./model";
import { ideasPrompt, missingPrompt, releasePrompt, remixPrompt, reusePrompt, studyPrompt } from "./prompts";
import { lookSteps, makeSteps, todaySteps, type NextStep } from "./runs";
import { canFilm, reelSettings, useReelSettings } from "./settings";
import { useInspiration, useReelComments, useReelLearning, useReelLessons, useReels } from "./useReels";
import { plural } from "@/modules/observatory/model";

const RELEASE_DAYS = 7;

function useReleases(enabled: boolean) {
  const today = toLocalDateStr();
  const query = useQuery({ queryKey: ["reels", "releases", today], queryFn: async () => (await fetchGithubActivity(addDays(today, 1 - RELEASE_DAYS), today)).releases, enabled: enabled && isDesktop(), staleTime: 30 * 60_000, retry: false });
  return query.data;
}

export type Ask = { what: "today" } | { what: "make"; reel: Reel };

export function useReelStudio({ folder, ready, active, notes, sync }: { folder: string; ready: boolean; active: boolean; notes: NoteActions; sync: () => Promise<{ problems: string[] } | null> }) {
  const { run, change, refresh, undoable } = notes;
  const ai = useAssistantAi("signal");
  const client = useQueryClient();
  const openNote = useOpenNote();
  const { reels, guides, loading, error } = useReels();
  const settings = useReelSettings();
  const on = ready && active;
  const files = useReelFiles(settings.dir, on);
  const comments = useReelComments(folder, on);
  const inspiration = useInspiration(folder, on);
  const lessons = useReelLessons(folder, on);
  const learning = useReelLearning({ reels, folder, guides, ready: ready && !loading, onLearned: () => void refresh() });
  const running = useSignalRunning();
  const [sent, setSent] = useStored<string[]>("luna-posts-reels-sent", []);
  const [ask, setAsk] = useState<Ask | null>(null);
  const releases = useReleases(on);

  const reload = async () => {
    await client.invalidateQueries({ queryKey: FILES_KEY });
    await refresh();
  };
  const job = { folder, onRan: reload, onSaved: () => void client.invalidateQueries({ queryKey: chatsKey(SIGNAL_CHATS, folder) }) };
  const start = async (said: string, steps: NextStep[]) => {
    if (running) {
      toast("The chat is busy", { description: "Wait for it to finish, or stop it there." });
      return false;
    }
    const done = await signalChat.reels(job, said, steps);
    if (done) toast.success("The Signal is done", { description: said });
    return done;
  };

  const fresh = useMemo(() => (files.data && !loading ? newFiles(files.data, reels).length : 0), [files.data, reels, loading]);
  useEffect(() => {
    if (!fresh || running || !files.data) return;
    void run("Could not make cards from the reels folder", () => addNewFiles(folder, files.data));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fresh, running, files.dataUpdatedAt]);

  const rated = useMemo(() => ratedReels(reels).length, [reels]);
  const neverLearned = lessons.read && !lessons.value.updated && rated >= MIN_REELS;
  useEffect(() => {
    if (neverLearned) learning.touch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [neverLearned]);

  const today = (film: boolean) => start("Run today", todaySteps(folder, sync, film));
  const make = (reel: Reel) => start(`Make this reel: ${reelTitle(reel)}`, makeSteps(folder, reel));

  const allow = (a: Ask) => {
    if (!settings.dir) return void toast.error("Pick a reels folder first", { description: "Finished reels are saved there. It is in Settings, The Signal." });
    reelSettings.set({ film: true });
    setAsk(null);
    if (a.what === "today") void today(true);
    else void make(a.reel);
  };

  const draftAnswers = useMutation({
    mutationFn: (open: ReelComment[]) =>
      run("Could not draft the answers", async () => {
        const answers = parseReelAnswers(await askAi(reelAnswersInput(ai!, open, reels)), open);
        if (!answers.size) throw new Error("The AI found nothing to answer");
const saved = await changeNote(reelCommentsPath(folder), (raw) => editReelComments(raw, answers));
        undoable([saved], `${plural(answers.size, "answer")} drafted`);
      }),
  });

  const copy = (text: string) =>
    navigator.clipboard.writeText(text).then(
      () => true,
      () => {
        toast.error("Could not copy it", { description: "Copy it from the note instead." });
        return false;
      },
    );

  const showIn = (path: string) => showFile(settings.dir, path).catch((err: unknown) => void toast.error("Could not show the file", { description: errorText(err) }));

  const actions = {
    copy,
    showIn,
    open: (reel: Reel) => openNote(reel.path),
    ask: (reel: Reel) => signalChat.attach(`${reelLabel(reel)}\n${reel.path}`),
    edit: async (reel: Reel, fields: Partial<ReelFields>, caption?: string) => !!(await change(reel.path, (raw) => editReel(raw, fields, caption), "Reel saved")),
    pick: (reel: Reel, picked: number) => void change(reel.path, (raw) => editReel(raw, { picked })),
    results: async (reel: Reel, values: Partial<ReelFields>) => {
      const saved = await change(reel.path, (raw) => editReel(raw, { ...values, read_at: localNow() }));
      if (saved) learning.touch();
      return !!saved;
    },
    drop: async (reel: Reel) => {
      if (await change(reel.path, (raw) => editReel(raw, { status: "dropped" }), "Reel dropped")) learning.touch();
    },
    restore: (reel: Reel) => void change(reel.path, (raw) => editReel(raw, { status: reel.video ? "draft" : "idea" }), reel.video ? "Back in your drafts" : "Back in your ideas"),
    send: async (reel: Reel, video: string) => {
      const copied = await copy(reel.text);
      if (copied) toast.success("Caption copied", { description: "Press Create on Instagram and drop in the file Luna Files shows." });
      openLink("https://www.instagram.com/");
      if (video) await showIn(video);
      setSent((s) => [...s.filter((p) => p !== reel.path), reel.path]);
    },
    posted: async (reel: Reel) => {
      const saved = await change(reel.path, (raw) => editReel(raw, { status: "posted", posted_at: localNow() }), "Marked as posted");
      if (saved) setSent((s) => s.filter((p) => p !== reel.path));
      return !!saved;
    },
    make: (reel: Reel) => (canFilm() ? void make(reel) : setAsk({ what: "make", reel })),
    remix: (reel: Reel) => void start(`Remix: ${reelTitle(reel)}`, lookSteps(folder, (f) => remixPrompt(f, reel), false)),
    reuse: (reel: Reel) => void start(`Reuse on X and LinkedIn: ${reelTitle(reel)}`, lookSteps(folder, (f) => reusePrompt(f, reel), false)),
    fill: (reel: Reel) => void start(`Write what is missing: ${reelTitle(reel)}`, lookSteps(folder, (f) => missingPrompt(f, reel), false)),
  };

  return {
    reels,
    loading,
    error,
    settings,
    files,
    comments,
    inspiration,
    lessons,
    learning,
    rated,
    releases,
    running,
    sent,
    ask,
    actions,
    reload,
    runToday: () => (canFilm() ? void today(true) : setAsk({ what: "today" })),
    allow,
    onlyIdea: () => {
      setAsk(null);
      void today(false);
    },
    closeAsk: () => setAsk(null),
    draft: () => {
      const count = draftCount.get();
      const idea = signalChat.get().draft.trim();
      if (!running) signalChat.setDraft("");
      void start(idea ? `Draft ${count} reel ideas about: ${idea}` : `Draft ${count} reel ideas`, lookSteps(folder, (f) => ideasPrompt(f, count, idea))).then((done) => {
        if (!done && !signalChat.get().draft) signalChat.setDraft(idea);
      });
    },
    fromRelease: (release: string) => void start(`Reel ideas for ${release}`, lookSteps(folder, (f) => releasePrompt(f, release), false)),
    study: async (urls: string[]) => {
      const saved = await run("Could not save the links", () => changeNote(inspirationPath(folder), (raw) => addInspiration(raw, urls)));
      if (saved && !running) void start(`Study ${urls.length === 1 ? "this reel" : `${urls.length} reels`}: ${urls.join(" ")}`, lookSteps(folder, (f) => studyPrompt(f, urls)));
      return !!saved;
    },
    forget: (url: string) => void change(inspirationPath(folder), (raw) => dropInspiration(raw, url), "Link removed"),
    setComment: (c: ReelComment, edit: Partial<Pick<ReelComment, "state" | "answer">>, done?: string) => change(reelCommentsPath(folder), (raw) => editReelComments(raw, new Map([[c.id, edit]])), done),
    draftAnswers: { run: (open: ReelComment[]) => ai && !draftAnswers.isPending && draftAnswers.mutate(open), busy: draftAnswers.isPending, can: !!ai },
  };
}

export type ReelStudio = ReturnType<typeof useReelStudio>;
