import { useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { fetchRawNote, fetchVaultNotes, useVaultNotes } from "@/hooks/useVault";
import { askAi } from "@/lib/ai/ai";
import { useAssistantAi } from "@/lib/settings/assistantSettings";
import { changeNote, readNoteOrNull } from "@/lib/obsidian/noteFiles";
import { toLocalDateStr } from "@/lib/utils";
import type { VaultNote } from "@/lib/obsidian/vaultCore";
import { readStored, writeStored } from "@/lib/data/stored";
import { EVERY_NOTE, homeFolder } from "@/modules/jobs/useJobs";
import { errorText } from "@/modules/observatory/errorText";
import { learnDelay, lessonsNote, LESSONS_FILE, MIN_RATED, numbers, numbersText, readLessons, ratedPosts, rejectedText, type Lessons } from "./lessons";
import { commentsPath, readComments } from "./comments";
import { COMMENT_TYPE, postFrom, type Post } from "./model";
import { readReplies, repliesPath, type Reply } from "./replies";
import { learnInput, parseLessons } from "./postsAi";
import { readRules } from "./rules";

type Listed = Pick<VaultNote, "path" | "mtime" | "frontmatter">;

const cache = new Map<string, { mtime: number; post: Post | null }>();

export const isPostNote = (n: Listed) => n.frontmatter.type === "post";
export const isAnswerNote = (n: Listed) => n.frontmatter.type === COMMENT_TYPE;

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
  const { listed, paths, folder, guides, signature } = useMemo(() => {
    const all = (notes ?? []).map((n) => n.path);
    const posts = (notes ?? []).filter((n) => isPostNote(n) || isAnswerNote(n));
    return {
      listed: posts,
      paths: all,
      folder: homeFolder(all, "posts", "Posts"),
      guides: all.filter((p) => /(^|\/)(x-scoreboard|post-performance-rules)\.md$/i.test(p)),
      signature: posts.map((n) => `${n.path}:${n.mtime}`).sort().join("|"),
    };
  }, [notes]);
  const query = useQuery({ queryKey: ["vault", "posts", signature], queryFn: () => loadPosts(listed), enabled: !!notes, placeholderData: keepPreviousData, staleTime: Infinity, gcTime: 60_000 });
  const { posts, answers } = useMemo(() => {
    const all = query.data ?? NO_POSTS;
    return { posts: all.filter((p) => p.kind === "post"), answers: all.filter((p) => p.kind === "comment") };
  }, [query.data]);
  return {
    posts,
    answers,
    paths,
    folder,
    guides,
    loading: listing.isLoading || (!!notes && query.isLoading),
    error: notes ? (query.data ? null : query.error) : listing.error,
  };
}

export const readGuides = async (paths: string[]) =>
  (await Promise.all(paths.slice(0, 4).map((path) => fetchRawNote(path).then((r) => ({ path, text: r.content }), () => null)))).filter((n): n is { path: string; text: string } => !!n);

export function useComments(folder: string, enabled: boolean) {
  const query = useQuery({ queryKey: ["vault", "comments", folder], queryFn: async () => readComments((await readNoteOrNull(commentsPath(folder)))?.content ?? null), enabled });
  return { comments: query.data ?? [], loading: enabled && query.isLoading, error: query.data ? null : query.error };
}

export function useReplies(folder: string, enabled: boolean) {
  const query = useQuery({ queryKey: ["vault", "post-replies", folder], queryFn: async () => readReplies((await readNoteOrNull(repliesPath(folder)))?.content ?? null), enabled });
  return { replies: query.data ?? NO_REPLIES, loading: enabled && query.isLoading, error: query.data ? null : query.error };
}

export const lessonsPath = (folder: string) => `${folder}/${LESSONS_FILE}`;

export function useLessons(folder: string, enabled: boolean) {
  const query = useQuery({ queryKey: ["vault", "lessons", folder], queryFn: async () => (await readNoteOrNull(lessonsPath(folder)))?.content ?? null, enabled });
  return useMemo(() => ({ ...readLessons(query.data ?? null), rules: readRules(query.data ?? null), read: query.isSuccess, error: query.data === undefined ? query.error : null }), [query.data, query.isSuccess, query.error]);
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

export function useLearning({ posts, folder, guides, ready, onLearned }: { posts: Post[]; folder: string; guides: string[]; ready: boolean; onLearned: () => void }) {
  const ai = useAssistantAi("signal");
  return useLearner("posts", ready, async () => {
    let error: string | null = null;
    try {
      let learned: Lessons | null = null;
      const rated = ratedPosts(posts);
      const rejected = rejectedText(posts);
      if (ai && (rated.length >= MIN_RATED || rejected)) {
        try {
          const before = (await readNoteOrNull(lessonsPath(folder)))?.content ?? null;
          learned = parseLessons(await askAi(learnInput(ai, { posts: rated, numbers: numbersText(numbers(posts)), rejected, lessons: readLessons(before).learned, rules: readRules(before), notes: await readGuides(guides) })));
        } catch (err) {
          error = errorText(err);
        }
      }
      await changeNote(lessonsPath(folder), (raw) => lessonsNote(raw, posts, learned, toLocalDateStr()));
    } finally {
      onLearned();
    }
    return error;
  });
}

export const queuedPosts = async () => (await loadPosts((await fetchVaultNotes()).filter((n) => isPostNote(n) && n.status === "queued"))).filter((p) => p.status === "queued");
