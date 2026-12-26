import { useContext, useEffect, useMemo, useState } from "react";
import { useIsMutating, useMutation } from "@tanstack/react-query";
import { AnimatePresence } from "framer-motion";
import { Import, Play, Plus, RadioTower } from "lucide-react";
import { toast } from "sonner";
import { SkeletonLines } from "@/components/ui/dashboard-skeletons";
import { IconButton } from "@/components/ui/icon-button";
import { LazyList } from "@/components/ui/lazy-list";
import { PillTabs } from "@/components/ui/pill-tabs";
import { useNow } from "@/hooks/useOrbitReview";
import { useShortcut } from "@/hooks/useShortcut";
import { useAssistantAi } from "@/lib/assistantSettings";
import { isInstalled } from "@/lib/installedModules";
import { isDesktop } from "@/lib/platform";
import { toLocalDateStr } from "@/lib/utils";
import { changeNote } from "@/lib/noteFiles";
import { createNote, formatWhen, localNow } from "@/modules/jobs/noteBody";
import { SectionTitle, VaultProblem } from "@/modules/jobs/shared";
import { openLink, useOpenNote } from "@/modules/jobs/ui";
import { useStored } from "@/modules/jobs/stored";
import { useNoteActions } from "@/modules/jobs/useNoteActions";
import { NoteNavigateContext } from "@/modules/tasks/TaskNoteLink";
import { errorText } from "@/modules/observatory/errorText";
import { CommentCard } from "./CommentCard";
import { DraftBox } from "./DraftBox";
import { draftPosts, type DraftRequest } from "./draftPosts";
import { ImportRulesDialog } from "./ImportRulesDialog";
import { LessonsCard, Results } from "./Insights";
import { MIN_RATED, ratedPosts } from "./lessons";
import { composeUrl, editPost, EMPTY_POST, firstLine, heavyEdit, needsResults, PLATFORM_LABEL, postNote, postSlug, type Platform, type Post, type PostStatus } from "./model";
import { PostCard, ResultFields, type PostActions } from "./PostCard";
import { PostEditor, type PostForm } from "./PostEditor";
import { POSTS_CHANGED } from "./queue";
import { runRoutine } from "./routine";
import { RoutineCards } from "./RoutineCards";
import { addRules } from "./rules";
import { SentPrompt } from "./SentPrompt";
import { SignInToSync } from "./SignInToSync";
import { SyncButton } from "./SyncButton";
import { syncPosts } from "./syncPosts";
import { lessonsPath, useComments, useLearning, useLessons, usePosts } from "./usePosts";

type Tab = PostStatus | "comments";

const TABS: { id: Tab; label: string; empty: string }[] = [
  { id: "draft", label: "Drafts", empty: "No drafts. Draft a bunch above, or write one yourself." },
  { id: "queued", label: "Queue", empty: "Nothing queued. Edit a draft and give it a day and time." },
  { id: "posted", label: "Posted", empty: "Nothing posted yet. Send a draft and it lands here." },
  { id: "comments", label: "Comments", empty: "No comments yet. Sync to bring in the ones you posted on X and LinkedIn." },
  { id: "dropped", label: "Dropped", empty: "Nothing dropped." },
];

const DRAFTING = ["posts", "draft"];
const SYNCING = ["posts", "sync"];
const postCount = (n: number) => `${n} ${n === 1 ? "post" : "posts"}`;
const announce = () => window.dispatchEvent(new Event(POSTS_CHANGED));

const byTab = (posts: Post[], tab: Tab) =>
  posts.filter((p) => p.status === tab).sort((a, b) => (tab === "queued" ? a.scheduled.localeCompare(b.scheduled) : b.date.localeCompare(a.date) || a.path.localeCompare(b.path)));

export default function PostsPage() {
  const { posts, paths, folder, guides, loading, error } = usePosts();
  const ready = !loading && !error;
  const ai = useAssistantAi();
  const now = useNow();
  const openNote = useOpenNote();
  const { run, change, refresh, undoable } = useNoteActions(announce);
  const lessons = useLessons(folder, ready);
  const { comments, loading: commentsLoading, error: commentsError } = useComments(folder, ready);
  const learning = useLearning({ posts, folder, guides, ready, onLearned: () => void refresh() });
  const [tab, setTab] = useState<Tab>("draft");
  const [editing, setEditing] = useStored<string | null>("luma-posts-editing", null);
  const [sent, setSent] = useStored<string[]>("luma-posts-sent", []);
  const [importing, setImporting] = useState(false);
  const drafting = useIsMutating({ mutationKey: DRAFTING }) > 0;
  const draft = useMutation({ mutationKey: DRAFTING, mutationFn: (request: DraftRequest) => run("Could not draft posts", () => draftPosts(request)) });

  const syncing = useIsMutating({ mutationKey: SYNCING }) > 0;
  const sync = useMutation({
    mutationKey: SYNCING,
    mutationFn: () => run("Could not sync your posts", () => syncPosts(folder)),
    onSuccess: (done) => {
      if (!done) return;
      const { changes, added, updated, comments, signedOut, problems } = done;
      if (problems.length) toast.error("Not everything was synced", { description: problems.join(" ") });
      if (changes.length) {
        undoable(changes, "Posts synced", [added && `${postCount(added)} added`, updated && `${postCount(updated)} updated`, comments && `${comments} ${comments === 1 ? "comment" : "comments"} added`].filter(Boolean).join(", "));
        if (added || updated) learning.touch();
      } else if (!problems.length && !signedOut.length) toast.success("Your posts and comments are up to date");
    },
  });
  const signedOut = sync.data?.signedOut ?? [];

  const navigate = useContext(NoteNavigateContext);
  const routine = useMutation({
    mutationFn: () => runRoutine(folder),
    onSuccess: ({ created }) => {
      if (created) {
        toast("The steps are in a note you can change", { description: created });
        void refresh();
      }
      navigate?.("terminal");
    },
    onError: (err) => toast.error("Could not start today's run", { description: errorText(err) }),
  });

  const saveRules = async (rules: string[]) => {
    const saved = await run("Could not save the rules", () => changeNote(lessonsPath(folder), (raw) => addRules(raw, rules)));
    if (saved) undoable([saved], `${rules.length} ${rules.length === 1 ? "rule" : "rules"} added`, "Every new draft follows them.");
    return !!saved;
  };

  useShortcut("signal.new", () => setEditing("new"), ready);

  const rows = useMemo(() => byTab(posts, tab), [posts, tab]);
  const missing = useMemo(() => needsResults(posts, now), [posts, now]);
  const rated = useMemo(() => ratedPosts(posts), [posts]);
  const neverLearned = lessons.read && !lessons.updated && rated.length >= MIN_RATED;
  useEffect(() => {
    if (neverLearned) learning.touch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [neverLearned]);

  const count = (s: Tab) => (s === "comments" ? comments.length : posts.filter((p) => p.status === s).length);
  const dueNow = posts.filter((p) => p.status === "queued" && p.scheduled <= localNow(now)).length;

  const write = async (platform: Platform, idea: string) => {
    if (!ai) return false;
    const made = await draft.mutateAsync({ ai, platform, idea, posts, paths, folder, guides });
    if (!made) return false;
    toast.success(`${made} ${made === 1 ? "draft" : "drafts"} ready in The Signal`);
    setTab("draft");
    return true;
  };

  const saveNew = async (form: PostForm, status: PostStatus) => {
    const fields = { ...EMPTY_POST, platform: form.platform, opening: form.opening, scheduled: form.scheduled, status };
    const path = await run("Could not save the post", () => createNote(folder, postSlug(fields, form.text, toLocalDateStr()), postNote(fields, form.text), paths));
    if (path) setTab(status);
    return !!path;
  };

  const actions: PostActions = {
    save: async (post, form, status) => {
      const rewritten = !!post.drafted_by && !post.rewritten_from && heavyEdit(post.text, form.text);
      const fields = { platform: form.platform, opening: form.opening, scheduled: form.scheduled, status, ...(rewritten ? { rewritten_from: post.text } : {}) };
      const saved = await change(post.path, (raw) => editPost(raw, fields, form.text), status === "queued" ? `Queued for ${formatWhen(form.scheduled)}` : "Draft saved");
      if (saved && rewritten) learning.touch();
      return !!saved;
    },
    send: (post) => {
      const { url, filled } = composeUrl(post.platform, post.text);
      const where = PLATFORM_LABEL[post.platform];
      navigator.clipboard.writeText(post.text).then(
        () => toast.success("Post copied", { description: filled ? `${where} opens with the text filled in. If it is empty, paste it.` : `It is too long to fill in, so paste it into ${where}.` }),
        () => (filled ? toast(`Opening ${where}`) : toast.error("Could not copy the post", { description: "Copy it from the note instead." })),
      );
      openLink(url);
      setSent((s) => [...s.filter((p) => p !== post.path), post.path]);
    },
    drop: async (post) => {
      if (await change(post.path, (raw) => editPost(raw, { status: "dropped" }), "Post dropped")) learning.touch();
    },
    restore: (post) => void change(post.path, (raw) => editPost(raw, { status: "draft", scheduled: "" }), "Back in your drafts"),
    results: async (post, values) => {
      const saved = await change(post.path, (raw) => editPost(raw, { ...values, read_at: values.views === null ? "" : localNow() }));
      const after = rated.filter((p) => p.path !== post.path).length + (values.views === null ? 0 : 1);
      if (saved && after >= MIN_RATED) learning.touch();
      return !!saved;
    },
    open: (post) => openNote(post.path),
  };

  const answered = (path: string) => setSent((s) => s.filter((p) => p !== path));
  const posted = async (post: Post, url: string) => {
    const saved = await change(post.path, (raw) => editPost(raw, { status: "posted", posted_at: localNow(), url }), "Marked as posted");
    if (saved) answered(post.path);
    return !!saved;
  };
  const asking = sent.flatMap((path) => posts.find((p) => p.path === path && (p.status === "draft" || p.status === "queued")) ?? []);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">The Signal</h1>
          <p className="text-xs text-muted-foreground">
            {!ready ? "Your post studio" : posts.length ? `${count("draft")} drafts, ${count("queued")} queued${dueNow ? `, ${dueNow} due now` : ""}, ${count("posted")} posted` : "Nothing written yet"}
          </p>
        </div>
        {ready && (
          <div className="flex items-center gap-2">
            {isDesktop() && isInstalled("terminal") && <IconButton icon={Play} label="Run today" hint="Claude looks at X and LinkedIn in Chrome, then drafts posts and comments or says to skip" disabled={routine.isPending} onClick={() => routine.mutate()} />}
            {isDesktop() && <SyncButton busy={syncing} onSync={() => sync.mutate()} />}
            <IconButton icon={Import} label="Import rules" hint="From notes, Claude sessions, files or pasted text" onClick={() => setImporting(true)} />
            <IconButton icon={Plus} label="Write a post" onClick={() => setEditing("new")} />
          </div>
        )}
      </div>

      {loading ? (
        <div aria-busy="true" aria-label="Loading posts" className="space-y-4">
          <div className="glass-card p-5">
            <SkeletonLines count={3} />
          </div>
          <div className="glass-card p-5">
            <SkeletonLines count={8} />
          </div>
        </div>
      ) : error ? (
        <VaultProblem error={error} what="Posts" />
      ) : (
        <>
          {signedOut.length > 0 && !syncing && <SignInToSync platforms={signedOut} onClose={sync.reset} />}
          {asking.map((post) => (
            <SentPrompt key={post.path} post={post} onPosted={(url) => posted(post, url)} onNotYet={() => answered(post.path)} onAgain={() => actions.send(post)} />
          ))}
          {editing === "new" && (
            <section aria-label="New post" className="glass-card p-5">
              <PostEditor onSave={saveNew} onClose={() => setEditing(null)} />
            </section>
          )}
          <DraftBox busy={drafting} onDraft={write} />
          {missing.length > 0 && (
            <section className="glass-card space-y-3 p-5">
              <SectionTitle>Add results · {missing.length}</SectionTitle>
              <LazyList
                className="max-h-80"
                rows={missing.map((p) => (
                  <li key={p.path} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-1.5">
                    <div className="min-w-0 flex-1 basis-56">
                      <p className="truncate text-sm font-medium">{firstLine(p.text, 140)}</p>
                      <p className="text-xs text-muted-foreground">
                        {PLATFORM_LABEL[p.platform]}
                        {p.posted_at && `, ${formatWhen(p.posted_at)}`}
                      </p>
                    </div>
                    <ResultFields post={p} onSave={actions.results} />
                  </li>
                ))}
              />
            </section>
          )}
          {posts.length === 0 && comments.length === 0 ? (
            <div className="glass-card space-y-3 p-8 text-center">
              <RadioTower className="mx-auto h-8 w-8 text-primary" aria-hidden />
              <p className="text-sm font-semibold">Write your first post</p>
              <p className="mx-auto max-w-md text-xs text-muted-foreground">
                Each post is one note in <span className="break-all">{folder}</span>. Pick one of the drafts, change it, send it, then add its views so the next drafts get better.
              </p>
            </div>
          ) : (
            <section aria-label="Posts" className="space-y-3">
              <PillTabs<Tab> label="Posts" pillId="signal-tab-pill" value={tab} onChange={setTab} items={TABS.map((t) => ({ id: t.id, label: t.label, count: count(t.id) }))} />
              <div role="tabpanel" aria-label={TABS.find((t) => t.id === tab)?.label} className="glass-card p-4">
                {tab === "comments" && comments.length ? (
                  <LazyList key={tab} className="max-h-[44rem] space-y-3" rows={comments.map((c) => <CommentCard key={`${c.url} ${c.at}`} comment={c} />)} />
                ) : tab === "comments" && commentsLoading ? (
                  <SkeletonLines count={4} />
                ) : tab === "comments" && commentsError ? (
                  <p role="alert" className="text-sm text-destructive">Your comments could not be read. {errorText(commentsError)}</p>
                ) : rows.length ? (
                  <LazyList
                    key={tab}
                    className="max-h-[44rem] space-y-3"
                    rows={rows.map((post) => <PostCard key={post.path} post={post} actions={actions} editing={editing === post.path} onEdit={setEditing} now={now} />)}
                  />
                ) : (
                  <p className="text-sm text-muted-foreground">{TABS.find((t) => t.id === tab)?.empty}</p>
                )}
              </div>
            </section>
          )}
          <RoutineCards folder={folder} onOpen={openNote} />
          <Results posts={posts} />
          {(posts.length > 0 || lessons.rules.length > 0) && <LessonsCard rules={lessons.rules} learned={lessons.learned} updated={lessons.updated} rated={rated.length} busy={learning.busy} error={learning.error} onOpen={() => openNote(lessonsPath(folder))} />}
        </>
      )}
      <AnimatePresence>
        {importing && ready && lessons.read && <ImportRulesDialog paths={paths} folder={folder} known={lessons.rules} onAdd={saveRules} onClose={() => setImporting(false)} />}
      </AnimatePresence>
    </div>
  );
}
