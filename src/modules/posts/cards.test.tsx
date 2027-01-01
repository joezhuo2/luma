import { beforeEach, describe, expect, it, vi } from "vitest";
import { appUi } from "@/lib/app/appUi";
import { fireEvent, render as rtlRender, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CardGrid } from "@/components/cards/CardGrid";
import { cardSettings } from "@/components/cards/card";
import { TooltipProvider } from "@/components/ui/tooltip";
import { arrange, cardLayouts, overlaps, type CardLayout } from "@/lib/cards/cardLayout";
import { toLocalDateStr } from "@/lib/utils";
import { EMPTY_POST, type Post } from "./model";
import { EMPTY_REEL } from "./reels/model";

const state = vi.hoisted(() => ({ posts: [] as object[], reels: [] as object[], notes: {} as Record<string, string>, page: [] as string[], broken: "" }));
vi.mock("./usePosts", async (original) => ({ ...(await original<object>()), usePosts: () => ({ posts: state.posts, answers: [], paths: [], folders: OLD, guides: { x: [], linkedin: [] }, loading: false, error: null }) }));
vi.mock("./reels/useReels", async (original) => ({ ...(await original<object>()), useReels: () => ({ reels: state.reels, guides: { x: [], linkedin: [] }, loading: false, error: null }) }));
vi.mock("@/lib/obsidian/noteFiles", async (original) => ({ ...(await original<object>()), readNoteOrNull: async (path: string) => {
    if (state.broken && path.endsWith(state.broken)) throw new Error("Disk error");
    return state.notes[path] ? { content: state.notes[path], mtime: 1 } : null;
  },
}));
vi.mock("./PostsPage", () => (state.page.push("PostsPage"), { default: () => null }));
vi.mock("./SignalChat", () => (state.page.push("SignalChat"), { SignalChat: () => null }));
vi.mock("./PostCard", () => (state.page.push("PostCard"), { PostCard: () => null }));

import { SIGNAL_CARDS } from "./cards";
import { OLD } from "./testFolders";
import "./SignalCards";

const EMPTY: CardLayout = { cards: {}, hidden: [], settings: {} };
const today = toLocalDateStr();
const post = (n: number, more: Partial<Post> = {}): Post => ({ ...EMPTY_POST, path: `Posts/${n}.md`, text: `Post ${n}`, date: today, status: "posted", posted_at: `${today}T10:00`, views: n * 100, ...more }) as Post;
const card = (id: string) => SIGNAL_CARDS.find((c) => c.id === id)!;
const Wrap = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <TooltipProvider>{children}</TooltipProvider>
  </QueryClientProvider>
);
const show = (id: string, w: number, h: number, more = {}) => rtlRender(<Wrap>{card(id).render({ w, h, settings: { ...cardSettings(card(id).settings), ...more } })}</Wrap>);

beforeEach(() => {
  localStorage.clear();
  cardLayouts._reset();
  state.posts = [];
  state.reels = [];
  state.notes = {};
  state.broken = "";
});

describe("The Signal's cards", () => {
  it("starts as the page was: the chat over the posts, full width, nothing over another", () => {
    expect(arrange(EMPTY, SIGNAL_CARDS)).toEqual({ chat: { x: 0, y: 0, w: 3, h: 2 }, posts: { x: 0, y: 2, w: 3, h: 3 } });
    const all = Object.values(arrange({ ...EMPTY, cards: Object.fromEntries(SIGNAL_CARDS.map((c) => [c.id, { x: 0, y: 0, ...c.defaultSize }])) }, SIGNAL_CARDS));
    expect(all).toHaveLength(SIGNAL_CARDS.length);
    expect(all.some((a, i) => all.slice(i + 1).some((b) => overlaps(a, b)))).toBe(false);
    expect(SIGNAL_CARDS.filter((c) => !c.pinnable).map((c) => c.id)).toEqual(["chat"]);
  });

  it("shows the median and the best posts when small, and the comparison when large", async () => {
    state.posts = [1, 2, 3, 4, 5, 6].map((n) => post(n));
    const small = show("results", 1, 1);
    expect(await screen.findByText("median views, 6 posts")).toBeInTheDocument();
    expect(screen.getByText("Post 6")).toBeInTheDocument();
    expect(screen.queryByText("Opens with")).toBeNull();
    small.unmount();
    const large = show("results", 2, 2);
    expect(await screen.findByText("Opens with")).toBeInTheDocument();
    large.unmount();
    show("results", 2, 2, { tables: false });
    expect(await screen.findByText("Best")).toBeInTheDocument();
    expect(screen.queryByText("Opens with")).toBeNull();
  });

  it("counts the picked platform and number by week", async () => {
    state.posts = [post(3, { likes: 7 }), post(4, { platform: "linkedin", likes: 90 })];
    state.reels = [{ ...EMPTY_REEL, path: "Posts/reels/a.md", text: "", hook: "A reel", date: today, status: "posted", posted_at: `${today}T10:00`, likes: 5 }];
    const first = show("weeks", 2, 1, { metric: "likes", site: "x" });
    expect(await screen.findByText("likes in 12 weeks")).toBeInTheDocument();
    expect(screen.getByText("Post 3")).toBeInTheDocument();
    expect(screen.queryByText("Post 4")).toBeNull();
    first.unmount();
    show("weeks", 2, 1, { metric: "likes", site: "instagram" });
    expect(await screen.findByText("A reel")).toBeInTheDocument();
  });

  it("cuts the priorities to plain lines when small", async () => {
    state.notes["Posts/_priorities.md"] = "---\ntype: post-priorities\n---\n- **Goal:** be [found](https://a.b)\n- Pace: two a week\n";
    show("priorities", 1, 1);
    expect(await screen.findByText("Goal: be found")).toBeInTheDocument();
    expect(screen.getByText("Pace: two a week")).toBeInTheDocument();
  });

  it("gives short notes without a date the full width", async () => {
    state.notes["Posts/_priorities.md"] = "- Goal: be found\n";
    const { container } = show("priorities", 3, 1);
    expect(await screen.findByText("Goal: be found")).toBeInTheDocument();
    expect(container.querySelector(".grid-cols-2")).toBeNull();
  });

  it.each([
    ["x", "luna-posts-tab", "comments", "_comments.md"],
    ["x", "luna-posts-tab", "replies", "_replies.md"],
    ["instagram", "luna-posts-reel-tab", "comments", ".md"],
    ["instagram", "luna-posts-reel-tab", "inspiration", ".md"],
    ["x", "luna-posts-tab", "studied", "_studied.md"],
  ])("says so when a note cannot be read: %s %s %s", async (site, key, tab, file) => {
    localStorage.setItem(key, JSON.stringify(tab));
    state.broken = file;
    show("posts", 3, 3, { site });
    expect(await screen.findByRole("alert")).toHaveTextContent("Disk error");
  });

  it("runs on the home screen without its page, and opens it", async () => {
    state.posts = [post(1), post(2, { status: "draft", text: "A draft" })];
    state.notes["Posts/_replies.md"] = "---\ntype: post-replies\n---\nIntro\n";
    const open = vi.fn();
    const pinned = SIGNAL_CARDS.filter((c) => c.pinnable).map((c) => ({ ...c, startHidden: false, onOpen: open }));
    rtlRender(
      <Wrap>
        <CardGrid page="home" cards={pinned} />
      </Wrap>,
    );
    fireEvent.click(await screen.findByText("A draft"));
    expect(open).not.toHaveBeenCalled();
    expect(appUi.getState().openItem).toMatchObject({ kind: "post", id: (state.posts[1] as { path: string }).path });
    appUi.setOpenItem(null);
    expect(await screen.findByText("Nobody is waiting for an answer.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Results" }));
    expect(await screen.findByText("Opens with")).toBeInTheDocument();
    expect(state.page).toEqual([]);
  });
});
