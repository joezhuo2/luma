import { afterEach, describe, expect, it, vi } from "vitest";
import script from "../../../../src-tauri/src/portal/read_instagram.js?raw";

const data = (value: unknown) => `<script type="application/json">${JSON.stringify(value)}</script>`;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

async function read(listed: unknown[], pages: Record<string, unknown[]>) {
  vi.useFakeTimers();
  const fetch = vi.fn(async (url: string) => ({ ok: url in pages, text: async () => data(pages[url] ?? []) }));
  vi.stubGlobal("fetch", fetch);
  vi.stubGlobal("scrollTo", () => {});
  vi.stubGlobal("AbortSignal", { timeout: () => undefined });
  const page = window as unknown as { __lunaName: string; __lunaRead?: { state: string; posts: Record<string, unknown>[] } };
  delete page.__lunaRead;
  page.__lunaName = "somename";
  document.body.innerHTML = data(listed);
  new Function(script)();
  await vi.advanceTimersByTimeAsync(60_000);
  return { posts: page.__lunaRead!.posts, fetch };
}

describe("the Instagram reader", () => {
  it("leaves a reel it could not open without a caption, so it can be linked later", async () => {
    const { posts } = await read([{ pk: "2", code: "REEL22", play_count: 5, caption: { text: "Listed" } }], {});
    expect(posts[0]).not.toHaveProperty("text");
    expect(posts[0].post).toBeNull();
  });

  it("counts a reel as unread when its page answers without it", async () => {
    const { posts } = await read([{ pk: "2", code: "REEL22", play_count: 5 }], { "/somename/reel/REEL22/": [{ login: true }] });
    expect(posts[0]).not.toHaveProperty("text");
    expect(posts[0]).not.toHaveProperty("seconds");
  });

  it("keeps the caption of a post, takes the full entry of a reel, and skips covers from other hosts", async () => {
    const art = { image_versions2: { candidates: [{ width: 400, url: "https://elsewhere.example/a.jpg" }] } };
    const { posts, fetch } = await read(
      [
        { pk: "3", code: "PICT33", media_type: 1, user: { username: "somename" }, caption: { text: "Picture" }, ...art },
        { pk: "2", code: "REEL22", play_count: 5 },
      ],
      { "/somename/reel/REEL22/": [{ code: "REEL22", media_type: 2 }, { code: "REEL22", media_type: 2, video_dash_manifest: 'mediaPresentationDuration="PT12.5S"' }] },
    );
    expect(posts[0]).toMatchObject({ code: "PICT33", post: true, text: "Picture", cover: null });
    expect(posts[1]).toMatchObject({ code: "REEL22", post: false, seconds: 12.5 });
    expect(fetch.mock.calls.some(([url]) => url.includes("elsewhere"))).toBe(false);
  });
});
