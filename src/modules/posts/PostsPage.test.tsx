import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render as rtlRender, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ApiError } from "@/lib/data/apiRequest";
import { splitNote } from "@/lib/obsidian/frontmatter";
import { newChat, SIGNAL_CHATS } from "@/modules/observatory/askChats";
import { signalChats } from "./chatStore";
import { EMPTY_POST, postNote, type Post } from "./model";

const vault = vi.hoisted(() => ({ files: new Map<string, string>(), error: null as Error | null, loading: false, saving: null as Promise<void> | null }));

const desktop = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/native/platform", async (original) => ({ ...(await original<object>()), isDesktop: () => desktop.on }));
const linkAdd = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useItemLinks", async (original) => ({ ...(await original<typeof import("@/hooks/useItemLinks")>()), useLinkActions: () => ({ add: linkAdd, remove: vi.fn() }) }));
vi.mock("@/components/MicButton", () => ({ MicButton: () => null }));
vi.mock("./usePosts", async (original) => {
  const { useQuery } = await import("@tanstack/react-query");
  const { postFrom } = await import("./model");
  const { readRules } = await import("./rules");
  return {
    ...(await original<typeof import("./usePosts")>()),
    usePosts: () => {
      const q = useQuery({ queryKey: ["vault", "posts"], queryFn: () => [...vault.files].flatMap(([path, raw]) => postFrom(path, raw) ?? []) as Post[] });
      const all = q.data ?? [];
      return { posts: all.filter((p) => p.kind === "post"), answers: all.filter((p) => p.kind === "comment"), paths: [], folders: OLD, guides: { x: [], linkedin: [] }, loading: vault.loading || q.isLoading, error: vault.error };
    },
    useLessons: () => ({ learned: "", updated: "", rules: readRules(vault.files.get("Posts/_lessons.md") ?? null), read: true }),
  };
});
vi.mock("./reels/useReels", async (original) => {
  const { useQuery } = await import("@tanstack/react-query");
  const { reelFrom } = await import("./reels/model");
  return {
    ...(await original<typeof import("./reels/useReels")>()),
    useReels: () => {
      const q = useQuery({ queryKey: ["vault", "reels"], queryFn: () => [...vault.files].flatMap(([path, raw]) => reelFrom(path, raw) ?? []) });
      return { reels: q.data ?? [], guides: { x: [], linkedin: [] }, loading: q.isLoading, error: null };
    },
  };
});
vi.mock("@/lib/obsidian/noteFiles", async (original) => ({
  ...(await original<typeof import("@/lib/obsidian/noteFiles")>()),
  readNoteOrNull: async (path: string) => (vault.files.has(path) ? { content: vault.files.get(path), mtime: 1 } : null),
  changeNote: async (path: string, change: (raw: string | null) => string) => {
    const before = vault.files.get(path) ?? null;
    await vault.saving;
    const after = change(before);
    vault.files.set(path, after);
    return { path, before, after };
  },
}));

vi.mock("@/modules/jobs/noteBody", async (original) => ({
  ...(await original<typeof import("@/modules/jobs/noteBody")>()),
  createNote: async (folder: string, slug: string, body: string) => (vault.files.set(`${folder}/${slug}.md`, body), `${folder}/${slug}.md`),
}));

import { appUi } from "@/lib/app/appUi";
import { cardLayouts } from "@/lib/cards/cardLayout";
import { draftFor } from "@/lib/items/sendTo";
import { SIGNAL_CARDS } from "./cards";
import "./SignalCards";
import PostsPage from "./PostsPage";
import { OLD } from "./testFolders";

const render = () =>
  rtlRender(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <PostsPage />
      </TooltipProvider>
    </QueryClientProvider>,
  );

beforeEach(() => {
  localStorage.clear();
  cardLayouts._reset();
  vault.files.clear();
  vault.error = null;
  vault.loading = false;
  vault.saving = null;
  desktop.on = false;
  vi.restoreAllMocks();
});

describe("Studied", () => {
  const STUDIED = "---\ntype: post-studied\n---\nIntro\n\n## https://x.com/a/status/2000000000000000001\n- from: Someone (2K)\n- works: The hook\n- use: Halo\n- next: A test\n\n## https://www.instagram.com/reel/DhMH-8_ic_4/\n- works: A race\n";
  const openTab = async () => fireEvent.click(await screen.findByRole("tab", { name: /^Studied/ }));

  it("lists what was studied on each platform, and removes one without forgetting it", async () => {
    vault.files.set("Posts/_studied.md", STUDIED);
    render();
    await openTab();
    expect(await screen.findByText("Why it worked: The hook")).toBeInTheDocument();
    expect(screen.getByText("Try next: A test")).toBeInTheDocument();
    expect(screen.queryByText("Why it worked: A race")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(screen.queryByText("Why it worked: The hook")).toBeNull());
    expect(vault.files.get("Posts/_studied.md")).toContain("## https://x.com/a/status/2000000000000000001\n- site: x\n- lasts: dropped");
    fireEvent.click(screen.getByRole("radio", { name: /Instagram/ }));
    await openTab();
    expect(await screen.findByText("Why it worked: A race")).toBeInTheDocument();
  });

  it("starts one study of the open platform, names what to skip, and shows the list when it is done", async () => {
    desktop.on = true;
    vault.files.set("Posts/_studied.md", STUDIED);
    const posts = vi.spyOn(signalChats.x, "work").mockResolvedValue(true);
    const warned = vi.spyOn(toast, "warning");
    render();
    const button = await screen.findByRole("button", { name: "Study X posts that do very well" });
    fireEvent.click(button);
    await waitFor(() => expect(warned).toHaveBeenCalledWith("Nothing new was saved under Studied", expect.anything()));
    expect(screen.queryByText("Why it worked: The hook")).toBeNull();
    posts.mockImplementation(async () => {
      vault.files.set("Posts/_studied.md", `${STUDIED}\n## https://x.com/c/status/2000000000000000003\n- works: New\n`);
      return true;
    });
    fireEvent.click(button);
    await waitFor(() => expect(posts).toHaveBeenCalledTimes(2));
    expect(posts.mock.calls[0][1]).toBe("Study X posts that do very well");
    expect(await screen.findByText("Why it worked: The hook")).toBeInTheDocument();
  });

  it("saves pasted links of this platform and points out the others", async () => {
    render();
    await openTab();
    const box = await screen.findByRole("textbox", { name: "Links to X posts" });
    fireEvent.change(box, { target: { value: "https://www.linkedin.com/feed/update/urn:li:activity:7411111111111111111/" } });
    expect(screen.getByRole("alert")).toHaveTextContent("Only links to X posts");
    expect(screen.getByRole("button", { name: "Study" })).toBeDisabled();
    fireEvent.change(box, { target: { value: "https://x.com/b/status/2000000000000000002?s=20" } });
    fireEvent.click(screen.getByRole("button", { name: "Study" }));
    expect(await screen.findByText("Not studied yet")).toBeInTheDocument();
    expect(vault.files.get("Posts/_studied.md")).toContain("## https://x.com/b/status/2000000000000000002\n");
  });
});

describe("The Signal, opened from elsewhere", () => {
  it("shows the asked post on its platform and tab", async () => {
    vault.files.set("Posts/a.md", "---\ntype: post\nplatform: linkedin\nstatus: dropped\n---\nOld idea\n");
    render();
    await screen.findByText("The Signal");
    act(() => appUi.setOpenItem({ kind: "post", id: "Posts/a.md", title: "Old idea" }));
    expect(await screen.findByText("Old idea")).toBeInTheDocument();
    expect(appUi.getState().openItem).toBeNull();
  });

  it("links a sent post after a restart, and never a post of your own", async () => {
    const first = render();
    await screen.findByText("The Signal");
    act(() => appUi.setDraft(draftFor("post", { kind: "topic", id: "MATH101/limits", title: "Limits" })));
    await screen.findByRole("region", { name: "New post" });
    expect(appUi.getState().draft).toBeNull();
    first.unmount();
    render();
    const again = await screen.findByRole("region", { name: "New post" });
    fireEvent.click(within(again).getByRole("button", { name: /Save/ }));
    await waitFor(() => expect(linkAdd).toHaveBeenCalledWith(expect.objectContaining({ kind: "post" }), expect.objectContaining({ kind: "topic", id: "MATH101/limits" })));

    linkAdd.mockClear();
    act(() => appUi.setDraft(draftFor("post", { kind: "topic", id: "MATH101/series", title: "Series" })));
    await screen.findByDisplayValue("Series");
    fireEvent.click(screen.getByRole("button", { name: "Write a post" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Post text" }), { target: { value: "My own" } });
    const count = vault.files.size;
    fireEvent.click(within(screen.getByRole("region", { name: "New post" })).getByRole("button", { name: /Save/ }));
    await waitFor(() => expect(vault.files.size).toBe(count + 1));
    expect(linkAdd).not.toHaveBeenCalled();
  });

  it("fills a new post from an item, keeps an unfinished one, and cancel leaves nothing", async () => {
    localStorage.setItem("luna-posts-edit:new", JSON.stringify({ text: "Half written" }));
    render();
    await screen.findByText("The Signal");
    act(() => appUi.setDraft(draftFor("post", { kind: "topic", id: "MATH101/limits", title: "Limits" })));
    const form = await screen.findByRole("region", { name: "New post" });
    expect(within(form).getByDisplayValue("Limits")).toBeInTheDocument();
    expect(vault.files.size).toBe(0);
    fireEvent.click(within(form).getByRole("button", { name: /Cancel|Discard/ }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "New post" })).toBeNull());
    expect(appUi.getState().draft).toBeNull();
    expect(linkAdd).not.toHaveBeenCalled();
    expect(Object.keys(localStorage).filter((k) => k.startsWith("luna-posts-edit:"))).toEqual(["luna-posts-edit:new"]);
    expect(JSON.parse(localStorage.getItem("luna-posts-edit:new")!).text).toBe("Half written");
  });
});

describe("The Signal", () => {
  it("shows loading, no vault and empty states", async () => {
    vault.loading = true;
    const first = render();
    expect(screen.getByLabelText("Loading posts")).toBeInTheDocument();
    first.unmount();
    vault.loading = false;
    vault.error = new ApiError("No vault", 503);
    const second = render();
    expect(await screen.findByText("Connect your vault")).toBeInTheDocument();
    second.unmount();
    vault.error = null;
    render();
    expect(await screen.findByText("Write your first post")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Draft 5 X posts" })).toHaveAttribute("aria-disabled", "true");
  });

  it("sends a post by opening the composer, and only then offers Mark as posted", async () => {
    vault.files.set("Posts/a.md", "---\ntype: post\nstatus: draft\n---\nHello world\n");
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render();
    const send = await screen.findByRole("button", { name: "Send" });
    expect(screen.queryByRole("button", { name: "Mark as posted" })).toBeNull();
    fireEvent.click(send);
    expect(writeText).toHaveBeenCalledWith("Hello world");
    expect(open).toHaveBeenCalledWith("https://x.com/intent/post?text=Hello%20world", "_blank", "noopener");
    expect(splitNote(vault.files.get("Posts/a.md")!).data.status).toBe("draft");
    fireEvent.click(await screen.findByRole("button", { name: "Mark as posted" }));
    await waitFor(() => expect(splitNote(vault.files.get("Posts/a.md")!).data.status).toBe("posted"));
    expect(await screen.findByText(/No drafts/)).toBeInTheDocument();
  });

  it("lists the comments you posted next to Posted", async () => {
    vault.files.set("Posts/_comments.md", "---\ntype: post-comments\n---\nIntro\n\n## 2026-12-20T10:00 · X · to @ann\n\n[Open](https://x.com/i/status/2000000000000000001) · 9 views · 1 likes\n\n> Nice kernel\n");
    render();
    const tabs = await screen.findAllByRole("tab");
    await waitFor(() => expect(tabs[3]).toHaveTextContent("Comments1"));
    expect(tabs.map((t) => t.textContent)).toEqual(["Drafts", "Queue", "Posted", "Comments1", "Replies", "Dropped", "Studied", "Last run", "Priorities", "Results", "Lessons"]);
    fireEvent.click(tabs[3]);
    expect(await screen.findByText("Nice kernel")).toBeInTheDocument();
    expect(screen.getByText("9 views, 1 like")).toBeInTheDocument();
    expect(screen.getByText("to @ann")).toBeInTheDocument();
  });

  it("says when the last run, priorities and results are empty, and keeps the open tab", async () => {
    const first = render();
    fireEvent.click(await screen.findByRole("tab", { name: "Last run" }));
    expect(await screen.findByText(/No run yet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Priorities" }));
    expect(await screen.findByText(/No priorities yet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Results" }));
    expect(screen.getByText(/No results yet/)).toBeInTheDocument();
    first.unmount();
    render();
    expect(await screen.findByRole("tab", { name: "Results", selected: true })).toBeInTheDocument();
  });

  it("shows only the site picked at the top, and keeps the pick", async () => {
    vault.files.set("Posts/a.md", "---\ntype: post\nstatus: draft\n---\nFor X\n");
    vault.files.set("Posts/b.md", "---\ntype: post\nstatus: draft\nplatform: linkedin\n---\nFor LinkedIn\n");
    const first = render();
    expect(await screen.findByText("For X")).toBeInTheDocument();
    expect(screen.queryByText("For LinkedIn")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "LinkedIn" }));
    expect(await screen.findByText("For LinkedIn")).toBeInTheDocument();
    expect(screen.queryByText("For X")).toBeNull();
    first.unmount();
    render();
    expect(await screen.findByText("For LinkedIn")).toBeInTheDocument();
  });

  it("answers someone who commented, then takes them off the list", async () => {
    vault.files.set("Posts/_replies.md", "---\ntype: post-replies\n---\nIntro\n\n## 2026-12-20T10:00 · X · from @ann\n\n[Open](https://x.com/i/status/2000000000000000001)\n\n> How fast?\n");
    vault.files.set("Posts/r.md", '---\ntype: post-comment\nplatform: x\nstatus: draft\nto: "@ann"\ntarget: https://x.com/i/status/2000000000000000001\n---\nTwice as fast\n');
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn().mockResolvedValue(undefined) }, configurable: true });
    render();
    fireEvent.click(await screen.findByRole("tab", { name: /Replies/ }));
    expect(await screen.findByText("How fast?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(open).toHaveBeenCalledWith("https://x.com/intent/post?in_reply_to=2000000000000000001&text=Twice%20as%20fast", "_blank", "noopener");
    fireEvent.click(await screen.findByRole("button", { name: "Not posted yet" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Mark as posted" })).toBeNull(), { timeout: 5000 });
    fireEvent.click(screen.getByRole("button", { name: "Copy the response" }));
    expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();
    expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith("Twice as fast");
    fireEvent.click(await screen.findByRole("button", { name: "Mark as posted" }));
    await waitFor(() => expect(vault.files.get("Posts/_replies.md")).toContain("from @ann · answered"));
    expect(await screen.findByText(/Nobody is waiting/)).toBeInTheDocument();
  });

  it("keeps reels on the Instagram side, and hides what a reel does not need", async () => {
    vault.files.set("Posts/reels/a.md", '---\ntype: post-reel\nstatus: draft\nproject: halo\nhook: "Don\'t blink"\npinned_comment: Fair test?\nvideo: halo/a/reel.mp4\n---\nCaption here\n');
    vault.files.set("Posts/reels/b.md", '---\ntype: post-reel\nstatus: posted\nhook: Old one\nurl: https://www.instagram.com/reel/DEAbc_-1234/\nposted_at: "2026-12-20T10:00"\nviews: 100\nseconds: 10\nwatch: 4\n---\n');
    vault.files.set("Posts/reels/c.md", '---\ntype: post-reel\nstatus: posted\nurl: https://www.instagram.com/p/DEAbc_-9999/\nposted_at: "2026-12-19T10:00"\n---\nPhoto caption\n');
    vault.files.set("Posts/_reel-comments.md", '---\ntype: reel-comments\ncomments:\n  - id: "1"\n    reel: DEAbc_-1234\n    from: "@ann"\n    at: "2026-12-21T10:00"\n    text: How fast?\n    state: open\n---\n');
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render();
    fireEvent.click(await screen.findByRole("radio", { name: /Instagram/ }));
    expect(await screen.findByText("0 ideas, 1 ready, 2 posted")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Write a post" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /Ready/ }));
    expect(await screen.findByText("Don't blink")).toBeInTheDocument();
    expect(screen.getByText("Fair test?")).toBeInTheDocument();
    expect(screen.queryByText("Location")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Copy: Pinned comment" }));
    expect(writeText).toHaveBeenCalledWith("Fair test?");

    fireEvent.click(screen.getByRole("tab", { name: /^Posts/ }));
    expect(await screen.findByText("Photo caption")).toBeInTheDocument();
    expect(screen.queryByText("Old one")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /^Reels/ }));
    expect(await screen.findByRole("button", { name: "Open Old one on Instagram" })).toBeInTheDocument();
    expect(await screen.findByText("40% watched")).toBeInTheDocument();
    const saves = within(screen.getByRole("group", { name: "Results of Old one" })).getByLabelText("saves");
    fireEvent.change(saves, { target: { value: "7" } });
    fireEvent.keyDown(saves, { key: "Enter" });
    await waitFor(() => expect(splitNote(vault.files.get("Posts/reels/b.md")!).data.saves).toBe(7));

    fireEvent.click(screen.getByRole("tab", { name: /Comments/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Skip" }));
    await waitFor(() => expect(vault.files.get("Posts/_reel-comments.md")).toContain("skipped"));
  });

  it("asks for missing results and saves them on Enter", async () => {
    vault.files.set("Posts/a.md", '---\ntype: post\nstatus: posted\nposted_at: "2026-01-02T10:00"\n---\nOld one\n');
    render();
    const fields = await screen.findByRole("group", { name: "Results of Old one" });
    const views = within(fields).getByLabelText("views");
    fireEvent.change(views, { target: { value: "lots" } });
    fireEvent.keyDown(views, { key: "Enter" });
    expect(await within(fields).findByRole("alert")).toBeInTheDocument();
    fireEvent.change(views, { target: { value: "1.2k" } });
    fireEvent.keyDown(views, { key: "Enter" });
    await waitFor(() => expect(splitNote(vault.files.get("Posts/a.md")!).data.views).toBe(1200));
    fireEvent.click(screen.getByRole("tab", { name: "Results" }));
    expect(await screen.findByText(/views over 1 post/)).toBeInTheDocument();
  });

  it("keeps an unsaved edit when the page is left", async () => {
    vault.files.set("Posts/a.md", "---\ntype: post\nstatus: draft\n---\nHello world\n");
    const first = render();
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.change(await screen.findByLabelText("Post text"), { target: { value: "Hello there" } });
    first.unmount();
    render();
    expect(await screen.findByLabelText("Post text")).toHaveValue("Hello there");
    expect(screen.queryByText("Post on")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(splitNote(vault.files.get("Posts/a.md")!).body).toBe("Hello there\n"));
  });

  it("edits a queued post without touching its time, and takes it out of the queue", async () => {
    localStorage.setItem("luna-posts-tab", JSON.stringify("queued"));
    vault.files.set("Posts/a.md", '---\ntype: post\nstatus: queued\nscheduled: "2026-01-02T10:00"\n---\nHello world\n');
    render();
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.change(await screen.findByLabelText("Post text"), { target: { value: "Hello there" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(splitNote(vault.files.get("Posts/a.md")!)).toMatchObject({ body: "Hello there\n", data: { status: "queued", scheduled: "2026-01-02T10:00" } }));
    fireEvent.click(await screen.findByRole("button", { name: "Change the time" }));
    fireEvent.click(await screen.findByRole("button", { name: "Queue it" }));
    expect(await screen.findByText("That time has passed. Pick a later one.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Post text")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Take out of the queue" }));
    await waitFor(() => expect(splitNote(vault.files.get("Posts/a.md")!).data.status).toBe("draft"));
  });

  it("asks for a day and time when a draft is queued", async () => {
    vault.files.set("Posts/a.md", "---\ntype: post\nstatus: draft\n---\nHello world\n");
    render();
    fireEvent.click(await screen.findByRole("button", { name: "Queue" }));
    fireEvent.click(await screen.findByRole("button", { name: "Queue it" }));
    expect(await screen.findByText("Pick a day and time to queue it.")).toBeInTheDocument();
    expect(screen.getByText("Hello world")).toBeInTheDocument();
  });

  it("shows the suggested image or video on a draft", async () => {
    vault.files.set("Posts/a.md", "---\ntype: post\nstatus: draft\nmedia: \"Record the batching diagram: 15 seconds\"\n---\nHello world\n");
    render();
    expect(await screen.findByText("Add: Record the batching diagram: 15 seconds")).toBeInTheDocument();
  });

  it("shows the first comment with copy and edit, and nothing on an old note", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    vault.files.set("Posts/a.md", postNote({ ...EMPTY_POST, media: "none, text is enough", first_comment: "The link", best_time: "at noon", hold_back: "It was the cache", hold_until: "4 pm", why: "It is new" }, "Hello world"));
    const first = render();
    expect(await screen.findByText("No image: text is enough")).toBeInTheDocument();
    for (const text of ["Best time: at noon", "Hold back until: 4 pm", "It was the cache", "Why: It is new"]) expect(screen.getByText(text)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Copy the first comment" }));
    expect(writeText).toHaveBeenCalledWith("The link");
    fireEvent.click(screen.getByRole("button", { name: "Edit the first comment" }));
    fireEvent.change(await screen.findByLabelText("First comment"), { target: { value: "" } });
    expect(screen.getByText("First comment, right after posting")).toBeInTheDocument();
    expect(screen.getAllByText(/ \/ 280/)).toHaveLength(1);
    expect(screen.getByText("Hello world")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("No first comment")).toBeInTheDocument();
    expect(splitNote(vault.files.get("Posts/a.md")!).data.first_comment).toBe("none");
    first.unmount();
    vault.files.set("Posts/a.md", "---\ntype: post\nstatus: draft\n---\nHello world\n");
    render();
    expect(await screen.findByText("Hello world")).toBeInTheDocument();
    expect(screen.queryByText(/No image|irst comment|Best time|Hold back|Why:/)).toBeNull();
  });

  it("shows all a comment needs and switches its wording without losing one", async () => {
    vault.files.set("Posts/c.md", postNote({ ...EMPTY_POST, kind: "comment", to: "@ann", target: "https://x.com/ann", about: "A new cache", why: "She builds caches", warning: "Her link did not open", options: ["Second one"] }, "First one"));
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    render();
    fireEvent.click(await screen.findByRole("tab", { name: /Comments/ }));
    for (const text of ["to @ann", "A new cache", "Why: She builds caches", "Her link did not open", "Recommended", "First one"]) expect(await screen.findByText(text)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open their profile" }));
    expect(open).toHaveBeenCalledWith("https://x.com/ann", "_blank", "noopener");
    fireEvent.click(screen.getByRole("button", { name: "Use this wording" }));
    await waitFor(() => expect(splitNote(vault.files.get("Posts/c.md")!)).toMatchObject({ body: "Second one\n", data: { options: ["First one", "Second one"] } }));
  });

  it("saves one wording at a time and shows which one", async () => {
    let done = () => {};
    vault.saving = new Promise<void>((resolve) => (done = resolve));
    vault.files.set("Posts/c.md", postNote({ ...EMPTY_POST, kind: "comment", to: "@ann", options: ["Second one", "Third one"] }, "First one"));
    render();
    fireEvent.click(await screen.findByRole("tab", { name: /Comments/ }));
    const [second, third] = await screen.findAllByRole("button", { name: "Use this wording" });
    fireEvent.click(second);
    fireEvent.click(second);
    fireEvent.click(third);
    expect(screen.getAllByRole("button", { name: "Saving this wording" })).toEqual([second]);
    expect(third).toHaveAttribute("aria-disabled", "true");
    done();
    await waitFor(() => expect(second).toHaveAccessibleName("This wording is used"));
    expect(splitNote(vault.files.get("Posts/c.md")!).body).toBe("Second one\n");
  });

  it("opens an answer under the reply it is for when its note names the other site", async () => {
    vault.files.set("Posts/_replies.md", "---\ntype: post-replies\n---\nIntro\n\n## 2026-12-20T10:00 · X · from @ann\n\n[Open](https://x.com/i/status/2000000000000000001)\n\n> How fast?\n");
    vault.files.set("Posts/r.md", postNote({ ...EMPTY_POST, kind: "comment", platform: "linkedin", to: "@ann", target: "https://x.com/i/status/2000000000000000001" }, "Twice as fast"));
    localStorage.setItem("luna-posts-platform", JSON.stringify("linkedin"));
    signalChats.linkedin.show({ ...newChat(SIGNAL_CHATS), turns: [{ role: "user", text: "Hi" }, { role: "assistant", text: "One card", sources: [{ key: "Posts/r.md", code: "comment", label: "r" }] }] });
    render();
    fireEvent.click(await screen.findByRole("button", { name: /response to @ann/ }));
    expect((await screen.findByText("Twice as fast")).closest("li[data-path]")).toHaveClass("ring-2");
    expect(screen.getByRole("radio", { name: "X" })).toHaveAttribute("aria-checked", "true");
    act(() => signalChats.linkedin.start());
  });

  it("opens a posted comment and a dropped post on the other site from the chat", async () => {
    vault.files.set("Posts/c.md", postNote({ ...EMPTY_POST, kind: "comment", platform: "linkedin", status: "posted", to: "Ann" }, "Sent already"));
    vault.files.set("Posts/d.md", postNote({ ...EMPTY_POST, status: "dropped", idea: "cache" }, "Not this one"));
    signalChats.x.show({ ...newChat(SIGNAL_CHATS), turns: [{ role: "user", text: "Hi" }, { role: "assistant", text: "Two cards", sources: [{ key: "Posts/c.md", code: "comment", label: "c" }, { key: "Posts/d.md", code: "post", label: "d" }] }] });
    render();
    fireEvent.click(await screen.findByRole("button", { name: "LinkedIn response to Ann" }));
    expect((await screen.findByText("Sent already")).closest("li[data-path]")).toHaveClass("ring-2");
    expect(screen.getByRole("tab", { name: /Comments/ })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("radio", { name: "X" }));
    fireEvent.click(await screen.findByRole("button", { name: "X draft: cache" }));
    expect((await screen.findByText("Not this one")).closest("li")).toHaveClass("ring-2");
    act(() => signalChats.x.start());
  });

  it("shows the newest run and the priorities from their notes", async () => {
    vault.files.set("Posts/_log.md", "## 2026-12-26\nSkip today, it is a holiday.\n\n## 2026-12-25\nOlder entry\n");
    vault.files.set("Posts/_priorities.md", "---\ntype: post-priorities\n---\n- Goal: meet engineers\n");
    render();
    fireEvent.click(await screen.findByRole("tab", { name: "Last run" }));
    expect(await screen.findByText("Skip today, it is a holiday.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open the log" })).toBeInTheDocument();
    expect(screen.queryByText("Older entry")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Priorities" }));
    expect(await screen.findByText("Goal: meet engineers")).toBeInTheDocument();
  });

  it("imports pasted rules, keeping the paste and the picks until they are added", async () => {
    const first = render();
    fireEvent.click(await screen.findByRole("button", { name: "Import rules" }));
    fireEvent.change(await screen.findByLabelText("Pasted rules"), { target: { value: "- No hashtags\n- Lead with the number" } });
    fireEvent.click(screen.getByRole("button", { name: "Find rules" }));
    expect(await screen.findByText("Pick the rules to keep")).toBeInTheDocument();
    first.unmount();
    render();
    fireEvent.click(await screen.findByRole("button", { name: "Import rules" }));
    fireEvent.click(await screen.findByLabelText("No hashtags"));
    fireEvent.click(screen.getByRole("button", { name: "Add 1 rule" }));
    await waitFor(() => expect(screen.queryByText("Pick the rules to keep")).toBeNull());
    expect(vault.files.get("Posts/_lessons.md")).toMatch(/## Rules\n\n- Lead with the number\n$/);
    expect(localStorage.getItem("luna-posts-rules-found")).toBeNull();
  });

  it("keeps a running chat, the typed text and the open tab while cards move, resize and hide", async () => {
    vault.files.set("Posts/a.md", "---\ntype: post\nstatus: draft\n---\nHello world\n");
    render();
    fireEvent.click(await screen.findByRole("tab", { name: "Queue" }));
    let finish = (_: never[]) => {};
    const work = vi.fn((_: AbortSignal) => new Promise<never>((resolve) => (finish = resolve as unknown as typeof finish)));
    act(() => void signalChats.x.draft({ folders: OLD, onRan: async () => undefined, onSaved: () => undefined }, "Draft 1 X post", "Drafting…", work as never));
    fireEvent.change(screen.getByLabelText("Ask about your posts"), { target: { value: "half a thought" } });
    const box = screen.getByLabelText("Ask about your posts");
    act(() => cardLayouts.place("posts", { chat: { x: 0, y: 3, w: 1, h: 3 }, posts: { x: 0, y: 0, w: 3, h: 3 } }));
    expect(screen.getByLabelText("Ask about your posts")).toBe(box);
    act(() => cardLayouts.hide("posts", "chat", {}));
    expect(screen.queryByLabelText("Ask about your posts")).toBeNull();
    expect(signalChats.x.running()).toBeTruthy();
    act(() => cardLayouts.show("posts", "chat", {}));
    expect(screen.getByLabelText("Ask about your posts")).toHaveValue("half a thought");
    expect(screen.getByRole("button", { name: "Stop the answer" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Queue" })).toHaveAttribute("aria-selected", "true");
    expect(work).toHaveBeenCalledTimes(1);
    expect(work.mock.calls[0][0].aborted).toBe(false);
    await act(async () => finish([]));
    act(() => signalChats.x.stop());
  });

  it("brings a hidden card back when something in it is asked for", async () => {
    vault.files.set("Posts/a.md", "---\ntype: post\nstatus: draft\n---\nHello world\n");
    render();
    await screen.findByText("Hello world");
    act(() => cardLayouts.hide("posts", "chat", {}));
    act(() => signalChats.x.attach("Hello world"));
    await waitFor(() => expect(screen.getByLabelText("Ask about your posts")).toHaveFocus());
    act(() => signalChats.x.detach());
    act(() => cardLayouts.show("posts", "results", {}, SIGNAL_CARDS.find((c) => c.id === "results")!.defaultSize));
    expect(await screen.findByText(/No results yet/)).toBeInTheDocument();
  });
});
