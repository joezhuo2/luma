import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { readComments } from "./comments";
import { SyncButton } from "./SyncButton";
import { syncPosts } from "./syncPosts";
import { syncProgress } from "./syncProgress";

const fake = vi.hoisted(() => ({ files: new Map<string, string>(), pages: {} as Record<string, unknown> }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (_: string, { platform, what }: { platform: string; what: string }) => {
    const page = fake.pages[`${platform} ${what}`];
    if (page instanceof Error) throw page;
    return page;
  },
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => undefined }));
vi.mock("@/hooks/useVault", async (original) => ({ ...(await original<typeof import("@/hooks/useVault")>()), fetchVaultNotes: async () => [] }));
vi.mock("@/modules/jobs/noteBody", async (original) => ({
  ...(await original<typeof import("@/modules/jobs/noteBody")>()),
  createNote: async (folder: string, slug: string, body: string) => (fake.files.set(`${folder}/${slug}.md`, body), `${folder}/${slug}.md`),
}));
vi.mock("@/lib/noteFiles", async (original) => ({
  ...(await original<typeof import("@/lib/noteFiles")>()),
  readNoteOrNull: async (path: string) => (fake.files.has(path) ? { content: fake.files.get(path), mtime: 1 } : null),
  changeNote: async (path: string, change: (raw: string | null) => string) => {
    const before = fake.files.get(path) ?? null;
    const after = change(before);
    fake.files.set(path, after);
    return { path, before, after };
  },
}));

const one = (id: string, text: string) => ({ state: "done", posts: [{ id, text, views: 1, likes: 0, comments: 0 }] });
const comments = () => readComments(fake.files.get("Posts/_comments.md") ?? null);

beforeEach(() => {
  fake.files.clear();
  fake.pages = { "x posts": one("2000000000000000000", "x post"), "x comments": one("2000000000000000001", "x comment"), "linkedin posts": one("7400000000000000000", "li post"), "linkedin comments": one("7400000000000000001", "li comment") };
});

describe("syncing both sites", () => {
  it("saves posts and comments, and a second sync adds nothing", async () => {
    expect(await syncPosts("Posts")).toMatchObject({ added: 2, comments: 2, problems: [], signedOut: [] });
    expect(comments().map((c) => c.text).sort()).toEqual(["li comment", "x comment"]);
    expect(syncProgress.get()).toEqual({ posts: 2, comments: 2, part: 1 });
    expect((await syncPosts("Posts")).comments).toBe(0);
  });

  it("keeps what worked when one page fails, and says which", async () => {
    fake.pages["linkedin comments"] = new Error("too slow");
    fake.pages["x posts"] = { state: "signed-out", posts: [] };
    expect(await syncPosts("Posts")).toMatchObject({ added: 1, comments: 0, signedOut: ["x"], problems: ["LinkedIn comments: too slow"] });
  });
});

describe("the sync button", () => {
  it("shows what was found so far and ignores a second click", () => {
    const onSync = vi.fn();
    const ui = (busy: boolean) => <SyncButton busy={busy} onSync={onSync} />;
    const { rerender } = render(ui(false), { wrapper: TooltipProvider });
    fireEvent.click(screen.getByRole("button", { name: "Sync posts and comments" }));
    act(() => syncProgress.start());
    rerender(ui(true));
    expect(screen.getByRole("button", { name: "Syncing, Opening your pages" })).toHaveAttribute("aria-busy", "true");
    act(() => {
      syncProgress.found("x", "posts", 12);
      syncProgress.finish("linkedin", "comments", 1);
    });
    fireEvent.click(screen.getByRole("button", { name: "Syncing, 12 posts, 1 comment" }));
    expect(onSync).toHaveBeenCalledTimes(1);
    expect(syncProgress.get().part).toBe(0.25);
  });
});
