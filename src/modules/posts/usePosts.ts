import { guideNotes, hasOwnFolder, isInside, postFolders, signalFolders, siteNote, useFolderChoice, type SignalFolders } from "./folders";
import { useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { fetchRawNote, fetchVaultNotes, useVaultNotes } from "@/hooks/useVault";
import { askAi } from "@/lib/ai/ai";
import { useTaskAi } from "@/lib/settings/taskAi";
import { changeNote, readNoteOrNull } from "@/lib/obsidian/noteFiles";
import { toLocalDateStr } from "@/lib/utils";
import type { VaultNote } from "@/lib/obsidian/vaultCore";
import { readStored, writeStored } from "@/lib/data/stored";
import { EVERY_NOTE } from "@/modules/jobs/useJobs";
import { errorText } from "@/modules/observatory/errorText";
import { learnDelay, lessonsNote, MIN_RATED, numbers, numbersText, readLessons, ratedPosts, rejectedText, type Lessons } from "./lessons";
import { readComments } from "./comments";
import { COMMENT_TYPE, postFrom, type Platform, type Post } from "./model";
import { readReplies, type Reply } from "./replies";
import { learnInput, parseLessons } from "./postsAi";
import { readRules, rulesPath } from "./rules";

type Listed = Pick<VaultNote, "path" | "mtime" | "frontmatter">;

const cache = new Map<string, { mtime: number; post: Post | null }>();

export const isPostNote = (n: Listed) => n.frontmatter.type === "post";
export const isAnswerNote = (n: Listed) => n.frontmatter.type === COMMENT_TYPE;
export const cardNotes = <T extends Listed>(notes: T[], folders: SignalFolders) => notes.filter((n) => (isPostNote(n) || isAnswerNote(n)) && isInside(folders, n.path));

export async function loadPosts(notes: Listed[]): Promise<Post[]> {
  const posts = await Promise.all(
    notes.map(async ({ path, mtime }) => {
      const known = cache.get(path);
      if (known?.mtime === mtime) return known.post;
      const raw = await readNoteOrNull(path);
      const post = raw && postFrom(path, raw.content);
      cache.set(path, { mtime, post });
      return post;
    }),
  );
  return posts.filter((p): p is Post => !!p);
}

const NO_POSTS: Post[] = [];
const NO_REPLIES: Reply[] = [];

export function usePosts() {
  const listing = useVaultNotes(EVERY_NOTE);
  const notes = listing.data?.notes;
  const choice = useFolderChoice();
  const { listed, paths, folders, guides, signature } = useMemo(() => {
    const all = (notes ?? []).map((n) => n.path);
    const folders = signalFolders(all, choice);
    const posts = cardNotes(notes ?? [], folders);
    return {
      listed: posts,
      paths: all,
      folders,
      guides: { x: guideNotes(all, folders, "x"), linkedin: guideNotes(all, folders, "linkedin") },
      signature: posts.map((n) => `${n.path}:${n.mtime}`).sort().join("|"),
    };
  }, [notes, choice]);
  const query = useQuery({ queryKey: ["vault", "posts", signature], queryFn: () => loadPosts(listed), enabled: !!notes, placeholderData: keepPreviousData, staleTime: Infinity, gcTime: 60_000 });
  const { posts, answers } = useMemo(() => {
    const all = query.data ?? NO_POSTS;
    return { posts: all.filter((p) => p.kind === "post"), answers: all.filter((p) => p.kind === "comment") };
  }, [query.data]);
  return {
    posts,
    answers,
    paths,
    folders,
    guides,
    loading: listing.isLoading || (!!notes && query.isLoading),
    error: notes ? (query.data ? null : query.error) : listing.error,
  };
}

export const readGuides = async (paths: string[]) =>
  (await Promise.all(paths.slice(0, 4).map((path) => fetchRawNote(path).then((r) => ({ path, text: r.content }), () => null)))).filter((n): n is { path: string; text: string } => !!n);

const readEach = async <T extends { platform: Platform }>(folders: SignalFolders, name: "comments" | "replies", read: (raw: string | null) => T[]) =>
  (await Promise.all(postFolders(folders).map(async ({ sites }) => read((await readNoteOrNull(siteNote(folders, sites[0]!, name)))?.content ?? null).filter((n) => sites.includes(n.platform))))).flat();
export const loadComments = async (folders: SignalFolders) => (await readEach(folders, "comments", readComments)).sort((a, b) => b.at.localeCompare(a.at));
export const loadReplies = async (folders: SignalFolders) => (await readEach(folders, "replies", readReplies)).sort((a, b) => b.at.localeCompare(a.at));

export function useComments(folders: SignalFolders, enabled: boolean) {
  const query = useQuery({ queryKey: ["vault", "comments", folders], queryFn: () => loadComments(folders), enabled });
  return { comments: query.data ?? [], loading: enabled && query.isLoading, error: query.data ? null : query.error };
}

export function useReplies(folders: SignalFolders, enabled: boolean) {
  const query = useQuery({ queryKey: ["vault", "post-replies", folders], queryFn: () => loadReplies(folders), enabled });
  return { replies: query.data ?? NO_REPLIES, loading: enabled && query.isLoading, error: query.data ? null : query.error };
}

export const lessonsPath = (folders: SignalFolders, platform: Platform) => siteNote(folders, platform, "lessons");

export async function loadLessons(folders: SignalFolders, platform: Platform) {
  const [lessons, rules] = await Promise.all([lessonsPath(folders, platform), rulesPath(folders, platform)].map(async (path) => (await readNoteOrNull(path))?.content ?? null));
  return { lessons: lessons ?? null, rules: readRules(rules ?? null, hasOwnFolder(folders, platform)) };
}

export function useLessons(folders: SignalFolders, platform: Platform, enabled: boolean) {
  const query = useQuery({ queryKey: ["vault", "lessons", lessonsPath(folders, platform)], queryFn: () => loadLessons(folders, platform), enabled });
  return useMemo(() => ({ ...readLessons(query.data?.lessons ?? null), rules: query.data?.rules ?? [], read: query.isSuccess, error: query.data === undefined ? query.error : null }), [query.data, query.isSuccess, query.error]);
}

const SETTLE_OPEN_MS = 5000;
const SETTLE_EDIT_MS = 30_000;

export function useLearner(name: string, ready: boolean, learn: () => Promise<string | null>) {
  const [dirtyKey, lastKey] = [`luna-${name}-to-learn`, `luna-${name}-learned-at`];
  const [pending, setPending] = useState<{ settle: number } | null>(() => (readStored(dirtyKey, false) ? { settle: SETTLE_OPEN_MS } : null));
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const latest = useRef(learn);
  latest.current = learn;

  const touch = () => {
    writeStored(dirtyKey, true);
    setPending({ settle: SETTLE_EDIT_MS });
  };

  useEffect(() => {
    if (!pending || !ready) return;
    const run = async () => {
      writeStored(lastKey, Date.now());
      writeStored(dirtyKey, null);
      setState({ busy: true, error: null });
      const error = await latest.current().catch(errorText);
      if (error) writeStored(dirtyKey, true);
      setState({ busy: false, error });
      setPending((now) => (now === pending ? null : now));
    };
    const id = window.setTimeout(() => void run(), learnDelay(readStored(lastKey, 0), Date.now(), pending.settle));
    return () => window.clearTimeout(id);
  }, [pending, ready, dirtyKey, lastKey]);

  return { touch, ...state };
}

export function useLearning({ posts: all, folders, guides, ready, onLearned }: { posts: Post[]; folders: SignalFolders; guides: Record<Platform, string[]>; ready: boolean; onLearned: () => void }) {
  const ai = useTaskAi("signal-learn");
  return useLearner("posts", ready, async () => {
    let error: string | null = null;
    try {
      for (const { sites } of postFolders(folders)) {
        const site = sites[0]!;
        const posts = all.filter((p) => sites.includes(p.platform));
        let learned: Lessons | null = null;
        const rated = ratedPosts(posts);
        const rejected = rejectedText(posts);
        if (!posts.length && sites.length < 2) continue;
        if (ai && (rated.length >= MIN_RATED || rejected)) {
          try {
            const { lessons, rules } = await loadLessons(folders, site);
            learned = parseLessons(await askAi(learnInput(ai, { posts: rated, numbers: numbersText(numbers(posts)), rejected, lessons: readLessons(lessons).learned, rules, notes: await readGuides(guides[site]) })));
          } catch (err) {
            error = errorText(err);
          }
        }
        await changeNote(lessonsPath(folders, site), (raw) => lessonsNote(raw, posts, learned, toLocalDateStr()));
      }
    } finally {
      onLearned();
    }
    return error;
  });
}

export async function queuedPosts() {
  const notes = await fetchVaultNotes();
  const folders = signalFolders(notes.map((n) => n.path));
  return (await loadPosts(notes.filter((n) => isPostNote(n) && n.status === "queued" && isInside(folders, n.path)))).filter((p) => p.status === "queued");
}
