import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence } from "framer-motion";
import { GraduationCap, Import, Loader2, Play, Plus, RadioTower, Sparkles } from "lucide-react";
import { toast } from "@/lib/app/toast";
import { CardControls } from "@/components/cards/CardControls";
import { CardFrame } from "@/components/cards/CardFrame";
import { CardGrid } from "@/components/cards/CardGrid";
import { SkeletonLines } from "@/components/ui/dashboard-skeletons";
import { IconButton } from "@/components/ui/icon-button";
import { LazyList } from "@/components/ui/lazy-list";
import { PillTabs } from "@/components/ui/pill-tabs";
import { useNow } from "@/hooks/useOrbitReview";
import { useShortcut } from "@/hooks/useShortcut";
import { draftNow } from "@/hooks/useDraft";
import { useLinkActions } from "@/hooks/useItemLinks";
import { appUi, useAppUi } from "@/lib/app/appUi";
import { itemKey, type ItemRef } from "@/lib/items/items";
import { useOpenRequest } from "@/lib/items/openItem";
import { useTaskAi } from "@/lib/settings/taskAi";
import { isDesktop } from "@/lib/native/platform";
import { toLocalDateStr } from "@/lib/utils";
import { changeNote } from "@/lib/obsidian/noteFiles";
import { readStored, useStored, writeStored } from "@/lib/data/stored";
import { plural } from "@/lib/values";
import { PageCards, reveal, useRevealChat, type PageSlots } from "@/modules/jobs/pageCards";
import { createNote, formatWhen, localNow } from "@/modules/jobs/noteBody";
import { VaultProblem } from "@/modules/jobs/shared";
import { openLink, useOpenNote } from "@/modules/jobs/ui";
import { useNoteActions } from "@/modules/jobs/useNoteActions";
import { NoteNavigateContext } from "@/modules/tasks/TaskNoteLink";
import { SIGNAL_CHATS } from "@/modules/observatory/askChats";
import { errorText } from "@/modules/observatory/errorText";
import { chatsKey } from "@/modules/observatory/PastChats";
import { AddResults } from "./AddResults";
import { AnswerCard, ReplyCard } from "./AnswerCard";
import { SIGNAL_CARDS } from "./cards";
import { answerTo, type Applied } from "./chatAi";
import { signalChats, useSignalRunning } from "./chatStore";
import { CommentCard } from "./CommentCard";
import { draftPosts } from "./draftPosts";
import { ImportRulesDialog } from "./ImportRulesDialog";
import { Lessons, Results } from "./Insights";
import { MIN_RATED, ratedPosts } from "./lessons";
import { composeUrl, editKey, editingPart, editPost, EMPTY_POST, firstLine, heavyEdit, needsResults, NONE, PLATFORM_LABEL, PLATFORMS, postNote, postSlug, type Platform, type Post, type PostStatus } from "./model";
import { PostCard, type PostActions } from "./PostCard";
import { PostEditor, type PostForm } from "./PostEditor";
import { POSTS_CHANGED } from "./queue";
import { postOf } from "./replies";
import { INSTAGRAM, tabOf, type Site } from "./reels/model";
import { ReelSetup } from "./reels/ReelSetup";
import { Allow, ReelsPanel } from "./reels/ReelsPanel";
import { syncReels } from "./reels/sync";
import { lookSteps, type NextStep } from "./reels/runs";
import { watchSteps } from "./reels/watch";
import { showChrome } from "./chrome";
import { dropStudied, loadStudied, readyStudied, studiedPath } from "./studied";
import { StudiedPanel, type StudiedActions } from "./StudiedPanel";
import { studyPrompt } from "./studyPrompt";
import { useStudied } from "./useStudied";
import { useReelStudio } from "./reels/useReelStudio";
import { LastRun, Priorities } from "./RoutineCards";
import { hasOwnFolder } from "./folders";
import { addRules, rulesPath } from "./rules";
import { SignalChat } from "./SignalChat";
import { SignInToSync } from "./SignInToSync";
import { SitePicker } from "./SitePicker";
import { SyncButton } from "./SyncButton";
import { syncPosts } from "./syncPosts";
import { studyCount, useDraftCount } from "./settings";
import { countedTabs, REEL_TABS, reelTabOf, SignalPage, SITE_KEY, TABS, type ReelTab, type Tab } from "./tabs";
import { askAboutPost, MAX_AT_ONCE, useAnswers } from "./useAnswers";
import { useSentMove } from "./useSentMove";
import { lessonsPath, useComments, useLearning, useLessons, usePosts, useReplies } from "./usePosts";
import { useSync } from "./useSync";

const SPOT_MS = 2500;
const SENT = "from ";
const sourceKey = (editing: string) => editKey(`source ${editing}`);
const announce = () => window.dispatchEvent(new Event(POSTS_CHANGED));

const REEL_CARDS = SIGNAL_CARDS.map((c) => (c.id === "posts" ? { ...c, label: "Reels" } : c));

const byTab = (posts: Post[], tab: Tab) =>
  posts.filter((p) => p.status === tab).sort((a, b) => (tab === "queued" ? a.scheduled.localeCompare(b.scheduled) : b.date.localeCompare(a.date) || a.path.localeCompare(b.path)));

export default function PostsPage() {
  const { posts, answers, paths, folders, guides, loading, error } = usePosts();
  const ready = !loading && !error;
  const ai = useTaskAi("signal-drafts");
  const now = useNow();
  const openNote = useOpenNote();
  const notes = useNoteActions(announce);
  const { run, change, refresh, undoable } = notes;
  const [site, setSite] = useStored<Site>(SITE_KEY, "x");
  const onReels = site === INSTAGRAM;
  const platform: Platform = site === INSTAGRAM ? "x" : site;
  const lessons = useLessons(folders, platform, ready);
  const { comments, loading: commentsLoading, error: commentsError } = useComments(folders, ready);
  const { replies, loading: repliesLoading, error: repliesError } = useReplies(folders, ready);
  const learning = useLearning({ posts, folders, guides, ready, onLearned: () => void refresh() });
  const [savedReelTab, setReelTab] = useStored<string>("luna-posts-reel-tab", "idea");
  const reelTab = reelTabOf(savedReelTab);
  const studied = useStudied(folders, site, ready);
  const gridCards = onReels ? REEL_CARDS : SIGNAL_CARDS;
  const signalChat = signalChats[site];
  const openSite = useRef(site);
  useEffect(() => {
    openSite.current = site;
  }, [site]);
  useRevealChat(signalChat, "posts", SIGNAL_CARDS);
  const amount = useDraftCount();
  const [tab, setTab] = useStored<Tab>("luna-posts-tab", "draft");
  const [spot, setSpot] = useState<string | null>(null);
  const [wanted, setWanted] = useState<string | null>(null);
  const [front, setFront] = useState<string | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useStored<string | null>("luna-posts-editing", null);
  const [importing, setImporting] = useState(false);
  const { sync, syncing } = useSync({
    folders,
    notes,
    onPosts: () => learning.touch(),
    onReels: (changed) => {
      void studio.reload();
      if (changed) studio.learning.touch();
    },
  });
  const signedOut = sync.data?.posts?.signedOut ?? [];

  const navigate = useContext(NoteNavigateContext);
  const client = useQueryClient();
  const running = useSignalRunning(site);
  const onSaved = () => void client.invalidateQueries({ queryKey: chatsKey(SIGNAL_CHATS, folders.shared) });
  const runToday = () => {
    if (!running) void signalChat.run({ folders, sync: async () => (syncing ? syncPosts(folders) : ((await sync.mutateAsync("posts"))?.posts ?? null)), onRan: refresh, onSaved });
  };
  const draftBunch = () => {
    if (running || !ai) return;
    const idea = signalChat.get().draft.trim();
    const name = `${amount} ${PLATFORM_LABEL[platform]} ${amount === 1 ? "post" : "posts"}`;
    signalChat.setDraft("");
    void signalChat
      .draft({ folders, onRan: refresh, onSaved }, idea ? `Draft ${name} about: ${idea}` : `Draft ${name}`, `Drafting ${name}…`, (signal) => draftPosts({ count: amount, ai, platform, idea, posts, paths, folders, guides, signal }))
      .then((done) => {
        if (done) {
          if (openSite.current === platform) setTab("draft");
        } else if (!signalChat.get().draft) signalChat.setDraft(idea);
      });
  };

  const study = async (picked: string[] = []) => {
    const list = await run("Could not save the studied list", () => readyStudied(folders, site, picked.map((url) => ({ url }))));
    if (!list) return false;
    if (running || !isDesktop()) return true;
    const known = list.filter((s) => s.site === site && (s.works || s.lasts === "dropped"));
    const count = studyCount.get();
    const text = (now: Date) => studyPrompt({ site, folders, known, urls: picked, now, count });
    const name = onReels ? (picked.length === 1 ? "reel" : "reels") : `${PLATFORM_LABEL[platform]} ${picked.length === 1 ? "post" : "posts"}`;
    const said = picked.length ? `Study ${picked.length === 1 ? "this" : "these"} ${name}: ${picked.join(" ")}` : `Study ${name} that do very well`;
    const job = { folders, onRan: refresh, onSaved };
    const steps: NextStep[] = [
      async (say) => {
        say("Opening the browser…");
        await showChrome();
        return { text: text(new Date()) };
      },
    ];
    const film = onReels ? watchSteps(folders, lookSteps(folders, (f) => text(f.now))[0]!, list, picked, count) : null;
    void (film ? signalChat.work(job, said, film.steps, "signal-study").finally(film.clean) : signalChat.work(job, said, steps, "signal-study")).then(async (done) => {
      if (!done) return;
      const before = new Map(list.map((s) => [s.key, s.works]));
      const now = await loadStudied(folders, site).catch(() => null);
      if (now && !now.some((s) => s.works && s.works !== before.get(s.key))) {
        toast.warning("Nothing new was saved under Studied", { description: "Claude's answer in the chat says why." });
        return;
      }
      toast.success("The Signal is done", { description: picked.length ? "What it learned is under Studied." : said });
      if (openSite.current !== site) return;
      if (onReels) setReelTab("studied");
      else setTab("studied");
    });
    return true;
  };

  const saveRules = async (rules: string[]) => {
    const saved = await run("Could not save the rules", () => changeNote(rulesPath(folders, platform), (raw) => addRules(raw, rules, hasOwnFolder(folders, platform))));
    if (saved) undoable([saved], `${plural(rules.length, "rule")} added`, "Every new draft follows them.");
    return !!saved;
  };

  useShortcut("signal.new", () => setEditing("new"), ready && !onReels);

  const studio = useReelStudio({
    folders,
    ready,
    active: onReels,
    notes,
    sync: async () => (syncing ? syncReels(folders) : ((await sync.mutateAsync("reels"))?.reels ?? null)),
  });
  const ofReels = (tab: ReelTab) => studio.reels.filter((r) => tabOf(r) === tab).length;
  const reelsLine = studio.reels.length ? `${ofReels("idea")} ideas, ${ofReels("draft")} ready, ${ofReels("posted") + ofReels("posts")} posted` : "No reels yet";

  const here = useMemo(() => posts.filter((p) => p.platform === platform), [posts, platform]);
  const rows = useMemo(() => byTab(here, tab), [here, tab]);
  const missing = useMemo(() => needsResults(here, now), [here, now]);
  const myComments = useMemo(() => comments.filter((c) => c.platform === platform), [comments, platform]);
  const waiting = useMemo(() => replies.filter((r) => r.platform === platform && r.state === "open"), [replies, platform]);
  const loose = useMemo(() => {
    const shown = new Set(replies.filter((r) => r.state === "open").map((r) => answerTo(r, answers)?.path));
    return answers.filter((a) => a.platform === platform && a.status === "draft" && !shown.has(a.path));
  }, [answers, replies, platform]);
  const droppedAnswers = useMemo(() => answers.filter((a) => a.platform === platform && a.status === "dropped"), [answers, platform]);
  const cardNotes = useMemo(() => [...posts, ...answers], [posts, answers]);
  const rated = useMemo(() => ratedPosts(posts), [posts]);
  const neverLearned = lessons.read && !lessons.updated && rated.length >= MIN_RATED;
  useEffect(() => {
    if (neverLearned) learning.touch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [neverLearned]);

  const count = (s: Tab) => {
    if (s === "comments") return myComments.length + loose.length;
    if (s === "replies") return waiting.length;
    if (s === "studied") return studied.list.length;
    return here.filter((p) => p.status === s).length + (s === "dropped" ? droppedAnswers.length : 0);
  };
  const due = (site: Platform) => posts.filter((p) => p.platform === site && p.status === "queued" && p.scheduled <= localNow(now)).length;
  const dueNow = due(platform);

  const markSent = (path: string) => change(path, (raw) => editPost(raw, { sent_at: localNow() }));
  useSentMove("luna-posts-sent", ready, [...posts, ...answers], markSent);
  const answer = useAnswers({ folders, paths, guides, notes, onSent: (path) => void markSent(path), onOpen: openNote });

  const placeOf = (path: string): Tab | null => {
    const found = [...posts, ...answers].find((p) => p.path === path);
    if (!found) return null;
    if (found.kind === "post") return found.status;
    if (found.status === "dropped") return "dropped";
    return found.status === "draft" && replies.some((r) => r.state === "open" && answerTo(r, answers)?.path === path) ? "replies" : "comments";
  };
  const show = (path: string) => {
    const reel = studio.reels.find((r) => r.path === path);
    if (reel) {
      reveal("posts", SIGNAL_CARDS, "posts");
      setSite(INSTAGRAM);
      setReelTab(tabOf(reel));
      setSpot(path);
      return;
    }
    const found = [...posts, ...answers].find((p) => p.path === path);
    const place = placeOf(path);
    if (repliesLoading && found?.kind === "comment") return setWanted(path);
    const reply = place === "replies" ? replies.find((r) => r.url === found?.target) : undefined;
    if (!found || !place) return void toast("That draft is not in your vault any more", { description: path });
    reveal("posts", SIGNAL_CARDS, "posts");
    setSite(reply?.platform ?? found.platform);
    setTab(place);
    setSpot(path);
    setFront(path);
  };
  useEffect(() => {
    if (!wanted || repliesLoading) return;
    setWanted(null);
    show(wanted);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, repliesLoading]);
  useEffect(() => {
    if (!spot) return;
    [...(page.current?.querySelectorAll<HTMLElement>("[data-path]") ?? [])].find((el) => el.dataset.path === spot)?.scrollIntoView?.({ block: "center", behavior: "smooth" });
    const id = window.setTimeout(() => setSpot(null), SPOT_MS);
    return () => window.clearTimeout(id);
  }, [spot]);

  const pickTab = (next: Tab) => {
    setWanted(null);
    setFront(null);
    setTab(next);
  };

  useOpenRequest(
    "post",
    ({ id, meta }) => {
      if (!meta?.tab) return show(id);
      reveal("posts", SIGNAL_CARDS, "posts");
      setSite(meta.site as Site);
      if (meta.site === INSTAGRAM) setReelTab(meta.tab as ReelTab);
      else pickTab(meta.tab as Tab);
    },
    ready && !studio.loading,
  );

  const { add: addLink } = useLinkActions();
  const asked = useAppUi((s) => s.draft?.target === "post");
  useEffect(() => {
    const draft = asked && ready ? draftNow("post") : null;
    if (!draft) return;
    const from = `${SENT}${itemKey(draft.source)}`;
    appUi.setDraft(null);
    writeStored(sourceKey(from), draft.source);
    if (!readStored(editKey(from), null)) writeStored(editKey(from), { text: draft.fields.text });
    if (site === INSTAGRAM) setSite("x");
    setEditing(from);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, ready]);
  const closeNew = () => {
    if (editing) writeStored(sourceKey(editing), null);
    setEditing(null);
  };

  const applied = async ({ changes, refs }: Applied) => {
    await refresh();
    const made = refs.filter((r) => r.code !== "rule").length;
    undoable(changes, `${plural(made, "change")} saved from the chat`);
  };

  const saveNew = async (form: PostForm, status: PostStatus) => {
    const fields = { ...EMPTY_POST, platform: form.platform, opening: form.opening, scheduled: form.scheduled, status };
    const path = await run("Could not save the post", () => createNote(folders[fields.platform], postSlug(fields, form.text, toLocalDateStr()), postNote(fields, form.text), paths));
    if (path) {
      const source = editing && readStored<ItemRef | null>(sourceKey(editing), null);
      if (source) void addLink({ kind: "post", id: path, title: firstLine(form.text) }, source);
      setSite(form.platform);
      setTab(status);
    }
    return !!path;
  };

  const actions: PostActions = {
    save: async (post, form, status) => {
      const rewritten = !!post.drafted_by && !post.rewritten_from && heavyEdit(post.text, form.text);
      const fields = { platform: form.platform, opening: form.opening, scheduled: form.scheduled, status, ...(rewritten ? { rewritten_from: post.text } : {}) };
      const saved = await change(post.path, (raw) => editPost(raw, fields, form.text), status === "queued" ? `Queued for ${formatWhen(form.scheduled)}` : "Draft saved");
      if (saved && rewritten) learning.touch();
      if (saved) setSite(form.platform);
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
      void markSent(post.path);
    },
    posted: (post) => posted(post),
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
    copy: (text) =>
      navigator.clipboard.writeText(text).then(
        () => true,
        () => {
          toast.error("Could not copy it", { description: "Copy it from the note instead." });
          return false;
        },
      ),
    firstComment: async (post, text) => !!(await change(post.path, (raw) => editPost(raw, { first_comment: text || NONE }), "First comment saved")),
    open: (post) => openNote(post.path),
    ask: askAboutPost,
  };

  const posted = async (post: Post) => {
    const saved = await change(post.path, (raw) => editPost(raw, { status: "posted", posted_at: localNow() }), "Marked as posted");
    if (saved) {
      if (post.kind === "comment" && replies.some((r) => r.url === post.target)) await answer.mark(post.platform, post.target, "answered");
    }
    return !!saved;
  };

  const unanswered = waiting.filter((r) => !answerTo(r, answers)).slice(0, MAX_AT_ONCE);
  const edits = {
    actions: answer.actions,
    editing,
    onEdit: setEditing,
    onPosted: posted,
    onNotYet: async (a: Post) => !!(await change(a.path, (raw) => editPost(raw, { sent_at: "" }))),
  };
  const answerCard = (a: Post) => <AnswerCard key={a.path} answer={a} spot={spot === a.path} {...edits} />;
  const cards = [
    ...rows.map((post) => ({ path: post.path, card: <PostCard key={post.path} post={post} actions={actions} editing={editingPart(post, editing)} onEdit={setEditing} sent={!!post.sent_at} now={now} spot={spot === post.path} /> })),
    ...(tab === "dropped" ? droppedAnswers : tab === "comments" ? [...answers.filter((a) => a.path === front && a.status === "posted" && a.platform === platform), ...loose] : []).map((a) => ({ path: a.path, card: answerCard(a) })),
    ...(tab === "comments" ? myComments : []).map((c) => ({
      path: "",
      card: <CommentCard key={`${c.url} ${c.at}`} comment={c} onAsk={() => signalChat.attach(`Your ${PLATFORM_LABEL[c.platform]} comment${c.to ? ` to ${c.to}` : ""}\n${c.text}`)} />,
    })),
    ...(tab === "replies" ? waiting : []).map((r) => {
      const draft = answerTo(r, answers);
      return { path: draft?.path ?? "", card: <ReplyCard key={r.url} reply={r} answer={draft} post={postOf(r, posts)} spot={!!draft && spot === draft.path} {...edits} /> };
    }),
  ]
    .sort((a, b) => Number(b.path === front) - Number(a.path === front))
    .map((c) => c.card);

  const studiedActions: StudiedActions = {
    study,
    forget: (s) => void change(studiedPath(folders, site), (raw) => dropStudied(raw, s.key), "Removed from Studied"),
    ask: (s) => signalChat.attach([s.title || s.from, s.url, s.about, s.works && `Why it worked: ${s.works}`, s.use && `For me: ${s.use}`, s.next && `Try next: ${s.next}`].filter(Boolean).join("\n")),
    open: () => openNote(studiedPath(folders, site)),
  };
  const studiedPanel = <StudiedPanel site={site} studied={studied} busy={!!running} empty={(onReels ? REEL_TABS : TABS).find((t) => t.id === "studied")?.empty} actions={studiedActions} />;

  const info =
    tab === "last-run" ? (
      <LastRun folders={folders} onOpen={openNote} />
    ) : tab === "priorities" ? (
      <Priorities folders={folders} onOpen={openNote} />
    ) : tab === "results" ? (
      <Results posts={here} />
    ) : tab === "lessons" ? (
      <Lessons rules={lessons.rules} learned={lessons.learned} updated={lessons.updated} rated={rated.length} busy={learning.busy} error={learning.error} onOpen={() => openNote(lessonsPath(folders, platform))} />
    ) : null;

  const openReplies = (on: Site) => {
    setSite(on);
    if (on === INSTAGRAM) setReelTab("comments");
    else pickTab("replies");
    reveal("posts", SIGNAL_CARDS, "posts");
  };
  const signalPage = { site, learning: onReels ? studio.learning : learning, openReplies };
  const slots: PageSlots = {
    chat: ({ settings: _, ...size }) => <SignalChat {...size} cards={cardNotes} folders={folders} guides={guides} platform={site} rules={lessons.rules} onApplied={applied} onRan={refresh} onOpen={show} onRule={(rule) => saveRules([rule])} />,
    posts: ({ settings }) =>
      onReels ? (
        <ReelsPanel settings={settings} studio={studio} folders={folders} tab={reelTab} onTab={setReelTab} spot={spot} studied={{ count: studied.list.length, panel: studiedPanel }} />
      ) : (
        <section aria-label="Posts" className="h-full">
          <CardFrame icon={RadioTower}>
            <div data-no-drag className="flex h-full flex-col gap-3">
              {missing.length > 0 && <AddResults posts={missing} onSave={actions.results} />}
              <PillTabs<Tab> even label="Posts" value={tab} onChange={pickTab} items={countedTabs(TABS, settings, tab, count)} />
              <div key={tab} role="tabpanel" aria-label={TABS.find((t) => t.id === tab)?.label} className="flex min-h-40 flex-1 flex-col">
                {tab === "replies" && unanswered.length > 0 && (
                  <div className="mb-3 flex items-center justify-end">
                    <IconButton
                      icon={answer.busy ? Loader2 : Sparkles}
                      spinning={answer.busy}
                      label={answer.busy ? "Drafting responses..." : `Draft ${plural(unanswered.length, "response")}`}
                      hint={answer.canDraft ? undefined : "Pick an AI in Settings, The assistant"}
                      variant="default"
                      aria-disabled={!answer.canDraft || answer.busy}
                      className={answer.canDraft && !answer.busy ? "" : "opacity-50"}
                      onClick={() => answer.draft(platform, unanswered)}
                    />
                  </div>
                )}
                {tab === "studied" ? (
                  studiedPanel
                ) : info ? (
                  <div tabIndex={0} className="min-h-0 flex-1 overflow-y-auto overscroll-auto rounded-lg pr-2 scrollbar-thin focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60">{info}</div>
                ) : (tab === "comments" && commentsLoading) || (tab === "replies" && repliesLoading) ? (
                  <SkeletonLines count={4} />
                ) : (tab === "comments" && commentsError) || (tab === "replies" && repliesError) ? (
                  <p role="alert" className="text-sm text-destructive">
                    {tab === "comments" ? "Your comments" : "The replies to you"} could not be read. {errorText(tab === "comments" ? commentsError : repliesError)}
                  </p>
                ) : cards.length ? (
                  <LazyList key={platform} className="min-h-0 flex-1 space-y-3 pr-2" rows={cards} />
                ) : posts.length + answers.length + comments.length + replies.length === 0 ? (
                  <div className="m-auto space-y-3 text-center">
                    <RadioTower className="mx-auto h-8 w-8 text-primary" aria-hidden />
                    <p className="text-sm font-semibold">Write your first post</p>
                    <p className="mx-auto max-w-md text-xs text-muted-foreground">
                      Each post is one note in <span className="break-all">{folders[platform]}</span>. Pick one of the drafts, change it, send it, then add its views so the next drafts get better.
                    </p>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">{TABS.find((t) => t.id === tab)?.empty}</p>
                )}
              </div>
            </div>
          </CardFrame>
        </section>
      ),
  };

  return (
    <div ref={page} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">The Signal</h1>
          <p className="text-xs text-muted-foreground">
            {!ready ? "Your post studio" : onReels ? reelsLine : here.length ? `${count("draft")} drafts, ${count("queued")} queued${dueNow ? `, ${dueNow} due now` : ""}, ${count("posted")} posted` : `Nothing written for ${PLATFORM_LABEL[platform]} yet`}
          </p>
        </div>
        {ready && (
          <div className="flex flex-wrap items-center gap-2">
            <SitePicker site={site} onPick={setSite} due={due} />
            {isDesktop() && (
              <IconButton
                icon={running === "run" ? Loader2 : Play}
                spinning={running === "run"}
                label={running === "run" ? "Claude is working in the chat" : "Run today"}
                hint={running === "chat" ? "Wait for the answer in the chat first" : running ? undefined : onReels ? "Syncs your reels, picks the best idea for today and makes the finished reel, or says to skip" : `Syncs your posts and comments, learns from what is new on ${PLATFORM_LABEL[platform]}, then drafts for it or says to skip`}
                aria-disabled={!!running}
                className={running === "chat" ? "opacity-50" : ""}
                onClick={() => (onReels ? !running && studio.runToday() : runToday())}
              />
            )}
            {(!onReels || isDesktop()) && (
              <IconButton
                icon={Sparkles}
                label={onReels ? `Draft ${amount} reel ${amount === 1 ? "idea" : "ideas"}` : `Draft ${amount} ${PLATFORM_LABEL[platform]} ${amount === 1 ? "post" : "posts"}`}
                hint={running ? "Wait for the chat first" : onReels ? "Some original, some copying what works. Uses the idea you typed in the chat, then you pick what gets made." : ai ? "Uses the idea you typed in the chat, or your last 7 days on GitHub" : "Pick an AI in Settings, The assistant"}
                aria-disabled={!!running || (!onReels && !ai)}
                className={running || (!onReels && !ai) ? "opacity-50" : ""}
                onClick={() => (onReels ? !running && studio.draft() : draftBunch())}
              />
            )}
            {isDesktop() && (
              <IconButton
                icon={GraduationCap}
                label={onReels ? "Study reels that do very well" : `Study ${PLATFORM_LABEL[platform]} posts that do very well`}
                hint={running ? "Wait for the chat first" : "Finds viral ones from the last 30 days, and saves why they worked and what you can try. Never the same one twice."}
                aria-disabled={!!running}
                className={running ? "opacity-50" : ""}
                onClick={() => !running && void study()}
              />
            )}
            {isDesktop() && <SyncButton busy={syncing} onSync={() => sync.mutate("all")} />}
            {!onReels && <IconButton icon={Import} label="Import rules" hint="From notes, Claude sessions, files or pasted text" onClick={() => setImporting(true)} />}
            {!onReels && <IconButton icon={Plus} label="Write a post" onClick={() => setEditing("new")} />}
            <CardControls page="posts" cards={gridCards} />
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
          {(editing === "new" || editing?.startsWith(SENT)) && !onReels && (
            <section aria-label="New post" className="glass-card p-5">
              <PostEditor key={editing} draft={editing === "new" ? null : editing} platform={platform} onSave={saveNew} onClose={closeNew} />
            </section>
          )}
          {onReels && <ReelSetup />}
          {onReels && <Allow studio={studio} />}
          <SignalPage.Provider value={signalPage}>
            <PageCards.Provider value={slots}>
              <CardGrid page="posts" cards={gridCards} />
            </PageCards.Provider>
          </SignalPage.Provider>
        </>
      )}
      <AnimatePresence>
        {importing && ready && lessons.read && <ImportRulesDialog paths={paths} folders={folders} known={lessons.rules} onAdd={saveRules} onClose={() => setImporting(false)} />}
      </AnimatePresence>
    </div>
  );
}
