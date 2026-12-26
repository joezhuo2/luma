import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Read = { state: string; posts: { id: string; text: string; views: number | null; likes: number | null; comments: number | null; to?: string | null; from?: string; parent?: string; answered?: boolean }[] };
const page = window as unknown as { __lunaRead?: Read; __lunaWant?: string; fetch: unknown };
const load = (name: string) => new Function(readFileSync(`src-tauri/src/portal/${name}.js`, "utf8"))();

const finish = async () => {
  for (let i = 0; i < 400 && page.__lunaRead!.state === "reading"; i++) await vi.advanceTimersByTimeAsync(250);
  return page.__lunaRead!;
};

beforeEach(() => {
  vi.useFakeTimers();
  window.scrollTo = vi.fn() as never;
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  vi.useRealTimers();
  delete page.__lunaRead;
  delete page.__lunaWant;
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
      { id: "1", text: "Tom & Jerry https://example.com", to: null, views: 145, likes: 3, comments: 1 },
      { id: "2", text: "the whole long post", to: null, views: 145, likes: 3, comments: 1 },
    ]);
  });

  it("says when you are signed out", async () => {
    history.replaceState(null, "", "/i/flow/login");
    load("read_x");
    expect((await finish()).state).toBe("signed-out");
  });
});

describe("reading your comments on X", () => {
  it("opens Replies and keeps what you wrote to others", async () => {
    history.replaceState(null, "", "/home");
    page.__lunaWant = "comments";
    const tweet = (id: string, who: string, extra = {}) => ({ rest_id: id, core: { user_results: { result: { core: { screen_name: who } } } }, views: { count: "9" }, legacy: { full_text: `text ${id}`, favorite_count: 1, reply_count: 0, ...extra } });
    const answer = [
      tweet("1", "joe"),
      tweet("2", "joe", { in_reply_to_status_id_str: "8", in_reply_to_screen_name: "Ann" }),
      tweet("3", "joe", { in_reply_to_status_id_str: "1", in_reply_to_screen_name: "Joe" }),
      tweet("4", "ann", { in_reply_to_status_id_str: "2", in_reply_to_screen_name: "joe" }),
    ];
    page.fetch = vi.fn(async () => ({ url: "https://x.com/i/api/graphql/abc/UserTweetsAndReplies", clone: () => ({ text: async () => JSON.stringify(answer) }) }));
    document.body.innerHTML = '<a data-testid="AppTabBar_Profile_Link" href="/Joe"></a><a href="/Joe/with_replies">Replies</a>';
    const [home, replies] = document.querySelectorAll("a");
    home.addEventListener("click", (e) => (e.preventDefault(), history.pushState(null, "", "/Joe")));
    replies.addEventListener("click", (e) => (e.preventDefault(), void window.fetch("https://x.com/i/api/graphql/abc/UserTweetsAndReplies")));
    load("read_x");
    expect((await finish()).posts).toEqual([{ id: "2", text: "text 2", to: "@Ann", parent: "status:8", views: 9, likes: 1, comments: 0 }]);
  });

  it("searches for the replies to you and keeps other people's", async () => {
    history.replaceState(null, "", "/search?q=to%3Ajoe&f=live");
    page.__lunaWant = "replies";
    const tweet = (id: string, who: string, extra = {}) => ({ rest_id: id, core: { user_results: { result: { core: { screen_name: who } } } }, legacy: { full_text: `text ${id}`, favorite_count: 1, reply_count: 0, entities: {}, ...extra } });
    const answer = [
      tweet("1", "Ann", { in_reply_to_status_id_str: "90", in_reply_to_screen_name: "Joe", conversation_id_str: "80" }),
      tweet("2", "joe", { in_reply_to_status_id_str: "1", in_reply_to_screen_name: "joe" }),
      tweet("3", "bob", { in_reply_to_status_id_str: "1", in_reply_to_screen_name: "ann" }),
      tweet("4", "bob"),
    ];
    page.fetch = vi.fn(async () => ({ url: "https://x.com/i/api/graphql/abc/SearchTimeline", clone: () => ({ text: async () => JSON.stringify(answer) }) }));
    document.body.innerHTML = '<a data-testid="AppTabBar_Profile_Link" href="/Joe"></a>';
    load("read_x");
    void window.fetch("https://x.com/i/api/graphql/abc/SearchTimeline");
    expect((await finish()).posts).toEqual([{ id: "1", text: "text 1", to: "@Joe", from: "@Ann", parent: "status:80", views: null, likes: 1, comments: 0 }]);
  });
});

describe("reading LinkedIn", () => {
  it("reads the page LinkedIn uses since late 2026", async () => {
    history.replaceState(null, "", "/in/joe-z/recent-activity/all/");
    const card = (id: string, text: string, own: boolean) => `
      <div componentkey="expanded${id}FeedType_MEMBER">
        <a href="/in/joe-z"><span>Joe Z</span></a>
        <p><span data-testid="expandable-text-box">${text}<br>second line<button data-testid="expandable-text-button">… more</button></span></p>
        <button aria-label="14 reactions">14</button><button aria-label="3 comments">3</button>
        ${own ? `<a href="https://www.linkedin.com/analytics/post-summary/urn%3Ali%3Aactivity%3A${id}/"><span>1,234</span><span>impressions</span></a>` : ""}
      </div>`;
    document.body.innerHTML = card("81", "Mine", true) + card("82", "Someone else's", false);
    const more = vi.fn();
    document.querySelector('[data-testid="expandable-text-button"]')!.addEventListener("click", more);
    load("read_linkedin");
    expect(await finish()).toMatchObject({ state: "done", posts: [{ id: "81", text: "Mine\nsecond line", views: 1234, likes: 14, comments: 3 }] });
    expect(page.__lunaRead!.posts).toHaveLength(1);
    expect(more).toHaveBeenCalledTimes(1);
  });

  it("reads only your own comments", async () => {
    history.replaceState(null, "", "/in/joe-z/recent-activity/comments/");
    page.__lunaWant = "comments";
    const comment = (id: string, who: string, text: string, inner = "") => `
      <div componentkey="replaceableComment_urn:li:comment:(urn:li:activity:7400000000000000000,${id})">
        <a href="https://www.linkedin.com/in/${who}/">${who}</a><span data-testid="expandable-text-box">${text}</span><span aria-label="2 reactions">2</span>${inner}
      </div>`;
    document.body.innerHTML = `<div componentkey="expandedXFeedType_COMMENTS"><a href="/in/ann"><span>Ann Lee</span><span>• 2nd</span></a><span data-testid="expandable-text-box">Her post</span>${comment("91", "ann", "Hers", comment("92", "joe-z", "Nice work"))}</div>`;
    load("read_linkedin");
    expect(await finish()).toMatchObject({ state: "done", posts: [{ id: "92", text: "Nice work", to: "Ann Lee", parent: "activity:7400000000000000000", likes: 2 }] });
    expect(page.__lunaRead!.posts).toHaveLength(1);
  });

  it("opens the comments under your posts and sees which you answered", async () => {
    history.replaceState(null, "", "/in/joe-z/recent-activity/all/");
    page.__lunaWant = "replies";
    const comment = (id: string, who: string, name: string, text: string, inner = "") => `
      <div componentkey="replaceableComment_urn:li:comment:(urn:li:activity:81,${id})">
        <a href="/in/${who}/"><img></a><a href="/in/${who}/">${name} • 2nd</a><span data-testid="expandable-text-box">${text}</span>${inner}
      </div>`;
    document.body.innerHTML = `
      <div componentkey="expanded81FeedType_MEMBER">
        <a href="/in/joe-z"><span>Joe Z</span></a><span data-testid="expandable-text-box">Mine</span>
        <button aria-label="3 comments">3</button><div id="thread"></div>
        <a href="https://www.linkedin.com/analytics/post-summary/urn%3Ali%3Aactivity%3A81/">9 impressions</a>
      </div>`;
    document.querySelector("button")!.addEventListener("click", () => {
      document.getElementById("thread")!.innerHTML = comment("91", "ann", "Ann Lee", "How fast?", comment("92", "joe-z", "Joe Z", "Twice as fast")) + comment("93", "bob", "Bob", "Nice");
    });
    load("read_linkedin");
    const read = await finish();
    expect(read.posts).toMatchObject([
      { id: "91", from: "Ann Lee", text: "How fast?", parent: "activity:81", answered: true },
      { id: "93", from: "Bob", text: "Nice", parent: "activity:81", answered: false },
    ]);
  });

  it("follows a flat thread by its indent and mentions, and cleans names", async () => {
    history.replaceState(null, "", "/in/joe-z/recent-activity/all/");
    page.__lunaWant = "replies";
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return { x: Number(this.closest("[data-x]")?.getAttribute("data-x") ?? 0) } as DOMRect;
    });
    const comment = (id: string, who: string, name: string, x: number, to = "") => `
      <div data-x="${x}" componentkey="replaceableComment_urn:li:comment:(ugcPost:81,${id})">
        <a href="/in/${who}/"><img></a><a href="/in/${who}/"><span>${name}</span></a><a href="/in/joe-z/recent-activity/all/"></a>
        <span data-testid="expandable-text-box">Text ${id}</span>${to && `<a href="/in/${to}/">${to}</a>`}
      </div>`;
    document.body.innerHTML = `
      <div componentkey="expanded81FeedType_MEMBER">
        <a href="/in/joe-z"><span>Joe Z</span></a><span data-testid="expandable-text-box">Mine</span>
        <button aria-label="Comment">5</button><div id="thread"></div>
        <a href="https://www.linkedin.com/analytics/post-summary/urn%3Ali%3Aactivity%3A81/">9 impressions</a>
      </div>`;
    document.querySelector("button")!.addEventListener("click", () => {
      document.getElementById("thread")!.innerHTML =
        comment("91", "ann", "Ann Lee Verified Profile 1st</span><span>Ann Lee", 10) + comment("92", "ann", "Ann Lee", 50, "joe-z") + comment("93", "bob", "Bob Premium Profile Following", 10) + comment("94", "joe-z", "Joe Z", 50, "bob") + comment("95", "acme", "Acme</span><span>Acme 45 followers", 10) + comment("96", "joe-z", "Joe Z", 10);
    });
    load("read_linkedin");
    const { posts } = await finish();
    expect(posts.map((p) => [p.id, p.from, p.answered])).toEqual([["91", "Ann Lee", true], ["92", "Ann Lee", false], ["93", "Bob", true], ["95", "Acme", false]]);
    vi.mocked(Element.prototype.getBoundingClientRect).mockRestore();
  });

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
    expect(read).toEqual({ state: "done", found: 1, posts: [{ id: "71", text: "First line\nsecond #ai", to: null, views: 12500, likes: 1204, comments: 7 }] });
  });

  it("says when you are signed out", async () => {
    history.replaceState(null, "", "/authwall");
    load("read_linkedin");
    expect((await finish()).state).toBe("signed-out");
  });
});
