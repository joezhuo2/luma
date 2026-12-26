import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Read = { state: string; posts: { id: string; text: string; views: number | null; likes: number | null; comments: number | null }[] };
const page = window as unknown as { __lumaRead?: Read; fetch: unknown };
const load = (name: string) => new Function(readFileSync(`src-tauri/src/portal/${name}.js`, "utf8"))();

const finish = async () => {
  for (let i = 0; i < 400 && page.__lumaRead!.state === "reading"; i++) await vi.advanceTimersByTimeAsync(250);
  return page.__lumaRead!;
};

beforeEach(() => {
  vi.useFakeTimers();
  window.scrollTo = vi.fn() as never;
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  vi.useRealTimers();
  delete page.__lumaRead;
  document.body.innerHTML = "";
  history.replaceState(null, "", "/");
});

const tweet = (id: string, name: string, text: string, legacy = {}, more = {}) => ({
  rest_id: id,
  core: { user_results: { result: { core: { screen_name: name } } } },
  views: { count: "145" },
  legacy: { full_text: text, favorite_count: 3, reply_count: 1, entities: { urls: [{ url: "https://t.co/a", expanded_url: "https://example.com" }], media: [{ url: "https://t.co/pic" }] }, ...legacy },
  ...more,
});

describe("reading X", () => {
  it("keeps your own posts, without reposts, replies and other people", async () => {
    const answer = {
      data: [
        tweet("1", "Joe", "Tom &amp; Jerry https://t.co/a https://t.co/pic"),
        tweet("2", "joe", "short", {}, { note_tweet: { note_tweet_results: { result: { text: "the whole long post" } } } }),
        tweet("3", "joe", "RT @x: hi", { retweeted_status_result: {} }),
        tweet("4", "joe", "a reply", { in_reply_to_status_id_str: "9" }),
        tweet("5", "someone", "not yours"),
      ],
    };
    page.fetch = vi.fn(async () => ({ url: "https://x.com/i/api/graphql/abc/UserTweets", clone: () => ({ text: async () => JSON.stringify(answer) }) }));
    document.body.innerHTML = '<a data-testid="AppTabBar_Profile_Link" href="/Joe"></a>';
    document.querySelector("a")!.addEventListener("click", (e) => {
      e.preventDefault();
      history.pushState(null, "", "/Joe");
      void window.fetch("https://x.com/i/api/graphql/abc/UserTweets");
    });
    load("read_x");
    const read = await finish();
    expect(read.state).toBe("done");
    expect(read.posts).toEqual([
      { id: "1", text: "Tom & Jerry https://example.com", views: 145, likes: 3, comments: 1 },
      { id: "2", text: "the whole long post", views: 145, likes: 3, comments: 1 },
    ]);
  });

  it("says when you are signed out", async () => {
    history.replaceState(null, "", "/i/flow/login");
    load("read_x");
    expect((await finish()).state).toBe("signed-out");
  });
});

describe("reading LinkedIn", () => {
  it("reads your posts with their numbers and skips reposts", async () => {
    history.replaceState(null, "", "/in/joe-z/recent-activity/all/");
    const post = (id: string, who: string, header: string, body: string) => `
      <div data-urn="urn:li:activity:${id}">
        <div class="update-components-header">${header}</div>
        <div class="update-components-actor"><a href="https://www.linkedin.com/in/${who}?x=1">${who}</a></div>
        <div class="update-components-text"><span>${body}<button>…more</button></span></div>
        <span class="social-details-social-counts__reactions-count">1,204</span>
        <button aria-label="7 comments on the post">7 comments</button>
        <span>12.5K impressions</span>
        <div data-id="urn:li:activity:999"></div>
      </div>`;
    document.body.innerHTML = post("71", "joe-z", "", 'First line<br>second <span class="visually-hidden">hashtag</span>#ai') + post("72", "joe-z", "Joe reposted this", "no") + post("73", "other", "", "no");
    load("read_linkedin");
    const read = await finish();
    expect(read).toEqual({ state: "done", posts: [{ id: "71", text: "First line\nsecond #ai", views: 12500, likes: 1204, comments: 7 }] });
  });

  it("says when you are signed out", async () => {
    history.replaceState(null, "", "/authwall");
    load("read_linkedin");
    expect((await finish()).state).toBe("signed-out");
  });
});
