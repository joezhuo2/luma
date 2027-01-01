import { describe, expect, it } from "vitest";
import { splitNote } from "@/lib/obsidian/frontmatter";
import { composeUrl, editPost, EMPTY_POST, firstCommentOf, heavyEdit, mediaOf, needsResults, parseCount, postFrom, postLength, postNote, postSlug, repairNote, reword, wordings, type Post } from "./model";
import { nextCheck, postAlerts } from "./queue";

const NOW = new Date(2026, 11, 26, 14, 0);
const post = (over: Partial<Post>): Post => ({ ...EMPTY_POST, path: "Posts/a.md", text: "Hello", date: "", ...over });

describe("post notes", () => {
  it("reads what it writes", () => {
    const fields = { ...EMPTY_POST, status: "queued" as const, scheduled: "2026-12-27T09:00", idea: "idea: one", opening: "puzzle" as const, check: ["3.8"] };
    expect(postFrom("Posts/a.md", postNote(fields, "Line one\n\n- 2\n"))).toEqual({ ...fields, path: "Posts/a.md", text: "Line one\n\n- 2", date: "2026-12-27T09:00" });
  });

  it("keeps unknown fields, and the text unless a new one is given", () => {
    const raw = "---\ntype: post\nseries: engine\nviews: 1,204\n---\nMy text\n";
    const next = editPost(raw, { status: "posted", posted_at: "2026-12-26T14:00" });
    expect(splitNote(next)).toEqual({ data: { type: "post", series: "engine", views: "1,204", status: "posted", posted_at: "2026-12-26T14:00" }, body: "My text\n" });
    expect(postFrom("a.md", next)?.views).toBe(1204);
    expect(splitNote(editPost(raw, { views: 0 }, "New")).data.views).toBe(0);
    expect(splitNote(editPost(raw, { views: 0 }, "New")).body).toBe("New\n");
    expect(() => editPost(null, {})).toThrow("no longer in your vault");
  });

  it("ignores other notes and broken frontmatter", () => {
    expect(postFrom("a.md", "---\ntype: post-lessons\n---\n")).toBeNull();
    expect(postFrom("a.md", "---\ntype: [\n---\n")).toBeNull();
  });

  it("keeps quotes, line breaks and Unicode in every new field", () => {
    const tricky = 'He said: "it\'s 3× faster" # really\n\n- 東京 🎉\n---\nend: yes';
    const fields = { ...EMPTY_POST, media: "none, the text is stronger alone", first_comment: tricky, best_time: "12:30", hold_back: tricky, hold_until: "4 pm", why: tricky, warning: "'quoted'", options: [tricky, "- two: \"b\""] };
    expect(postFrom("Posts/a.md", postNote(fields, "Hi"))).toEqual({ ...fields, path: "Posts/a.md", text: "Hi", date: "" });
  });

  it("tells none from a note that does not say", () => {
    const old = postFrom("a.md", "---\ntype: post\nmedia: A chart\n---\nHi\n")!;
    expect(old).toMatchObject({ first_comment: "", best_time: "", hold_back: "", why: "", warning: "", options: [] });
    expect(mediaOf("")).toBeNull();
    expect(mediaOf(old.media)).toEqual({ none: false, text: "A chart" });
    expect(mediaOf("none, the text is stronger alone")).toEqual({ none: true, text: "the text is stronger alone" });
    expect(mediaOf("None of the charts, a photo of the desk")?.none).toBe(false);
    expect(postFrom("a.md", "---\ntype: post\nfirst_comment: none\nwarning: none\noptions: none\n---\nHi")).toMatchObject({ first_comment: "none", warning: "", options: [] });
  });

  it("reads and repairs frontmatter an AI wrote without escaping", () => {
    const raw = '---\ntype: post\nstatus: draft\nseries: engine\nmedia: "Open the "cache" page: 10 seconds"\nfirst_comment: charts: https://example.com\n  second line\noptions:\n  - one: "a" b: c\n  - two\n---\nMy text\n';
    const wanted = { status: "draft", media: 'Open the "cache" page: 10 seconds', first_comment: "charts: https://example.com\nsecond line", options: ['one: "a" b: c', "two"], text: "My text" };
    expect(postFrom("a.md", raw)).toMatchObject(wanted);
    const fixed = repairNote(raw)!;
    expect(splitNote(fixed).data.series).toBe("engine");
    expect(postFrom("a.md", fixed)).toMatchObject(wanted);
    expect(repairNote(fixed)).toBeNull();
  });

  it("keeps every wording and the recommended one first", () => {
    const answer = { text: "one", options: ["two"] };
    const all = wordings(answer);
    expect(all).toEqual(["one", "two"]);
    expect(wordings({ text: "two", options: all })).toEqual(["one", "two"]);
    expect(reword({ text: "two", options: all }, "three")).toEqual(["one", "three"]);
  });

  it.each([["215", 215], ["1.2k", 1200], ["1,204", 1204], ["3M", 3_000_000], ["", null], ["-4", null], ["many", null]])("reads %s views", (text, value) => expect(parseCount(text)).toBe(value));

  it("names a note after its idea", () => {
    expect(postSlug({ idea: "Why Rust?" }, "x", "2026-12-26")).toBe("2026-12-26-why-rust");
    expect(postSlug({ idea: "" }, "🎉", "2026-12-26")).toBe("2026-12-26-post");
  });
});

describe("sending", () => {
  it("counts a link as X does", () => {
    expect(postLength("x", `see https://example.com/${"a".repeat(90)}`)).toBe(27);
    expect(postLength("x", "🎉")).toBe(1);
  });

  it("fills the composer, or leaves a long text to be pasted", () => {
    expect(composeUrl("x", "a & b?")).toEqual({ url: "https://x.com/intent/post?text=a%20%26%20b%3F", filled: true });
    expect(composeUrl("linkedin", "hi").url).toBe("https://www.linkedin.com/feed/?shareActive=true&text=hi");
    expect(composeUrl("linkedin", "é".repeat(1000))).toEqual({ url: "https://www.linkedin.com/feed/?shareActive=true", filled: false });
  });
});

it("tells a rewrite from a small fix", () => {
  expect(heavyEdit("I made the kernel three times faster this week", "I made the kernel 3 times faster this week")).toBe(false);
  expect(heavyEdit("I made the kernel three times faster this week", "Guess which change did nothing at all")).toBe(true);
});

it("asks for results from the second day", () => {
  const posts = [post({ path: "old", status: "posted", posted_at: "2026-12-24T13:00" }), post({ path: "new", status: "posted", posted_at: "2026-12-25T13:00" }), post({ path: "done", status: "posted", posted_at: "2026-12-01T13:00", views: 0 })];
  expect(needsResults(posts, NOW).map((p) => p.path)).toEqual(["old"]);
});

describe("queue reminders", () => {
  const queued = (scheduled: string, path = scheduled) => post({ path, status: "queued", scheduled });

  it("reminds of what is due today, not of old or unqueued posts", () => {
    const posts = [queued("2026-12-26T14:00"), queued("2026-12-26T14:01"), queued("2026-12-24T14:00"), post({ status: "draft", scheduled: "2026-12-26T13:00" })];
    expect(postAlerts(posts, NOW).map((a) => a.key)).toEqual(["post:2026-12-26T14:00:2026-12-26T14:00"]);
  });

  it("sleeps until the next one", () => {
    expect(nextCheck([queued("2026-12-26T15:00"), queued("2026-12-26T14:30")], NOW, false)).toBe(30 * 60_000);
    expect(nextCheck([queued("2027-12-26T15:00")], NOW, false)).toBe(2 ** 31 - 1);
    expect(nextCheck([], NOW, true)).toBeNull();
    expect(nextCheck([queued("2026-12-26T13:00")], NOW, false)).toBeNull();
    expect(nextCheck([queued("2026-12-26T13:00")], NOW, true)).toBe(15 * 60_000);
  });
});

describe("first comments and stray lines", () => {
  it("knows a first comment that is none with a reason", () => {
    expect(firstCommentOf("")).toBeNull();
    expect(firstCommentOf("none")).toEqual({ none: true, text: "" });
    expect(firstCommentOf("None: the post stands alone")).toEqual({ none: true, text: "the post stands alone" });
    expect(firstCommentOf("None, text is stronger")).toEqual({ none: true, text: "text is stronger" });
    expect(firstCommentOf("none (text is stronger)")).toEqual({ none: true, text: "text is stronger" });
    for (const text of ["None of this used a cache", "None the wiser: https://example.com", "No first commenter yet"]) expect(firstCommentOf(text)).toEqual({ none: false, text });
  });

  it.each(["Link: https://example.com/a", "link: https://example.com/a", "The code: https://example.com/a", "#cuda"])("keeps an unindented %s in the first comment", (line) => {
    const raw = `---\ntype: post\nstatus: queued\nfirst_comment: |-\n  charts are here\n${line}\nwhy: |-\n  short\nseries: engine\n---\nHi\n`;
    const wanted = { status: "queued", first_comment: `charts are here\n${line}`, why: "short" };
    expect(postFrom("a.md", raw)).toMatchObject(wanted);
    const fixed = repairNote(raw)!;
    expect(postFrom("a.md", fixed)).toMatchObject(wanted);
    expect(splitNote(fixed).data).toMatchObject({ series: "engine" });
    expect(repairNote(fixed)).toBeNull();
  });

  it("keeps the status next to a line with a Unicode line separator", () => {
    const raw = "---\ntype: post\nstatus: dropped\nfirst_comment: one\u2028two\nmedia: a: b: c\n---\nHi\n";
    expect(postFrom("a.md", raw)).toMatchObject({ status: "dropped", first_comment: "one\u2028two", media: "a: b: c" });
    expect(postFrom("a.md", repairNote(raw)!)).toMatchObject({ status: "dropped", first_comment: "one\u2028two" });
  });

  it("leaves other properties and other notes alone", () => {
    expect(repairNote("---\ntype: post\nstatus: draft\nSource: https://example.com\nwhy: |-\n  short\ntags:\n  - a\n---\nHi\n")).toBeNull();
    expect(repairNote("---\ntype: log\nwhy: |-\n  short\nLink: https://example.com\n---\nHi\n")).toBeNull();
  });

  it("keeps a property added by hand after a block, in valid and in broken notes", () => {
    for (const bad of ["", "media: a: b: c\n"])
      for (const [line, key, value] of [["Tags:\n  - a", "Tags", ["a"]], ["Tags: cache", "Tags", "cache"], ["Series: 3", "Series", 3]] as const) {
        const raw = `---\ntype: post\n${bad}first_comment: |-\n  charts are here\n${line}\n---\nHi\n`;
        expect(postFrom("a.md", raw)?.first_comment).toBe("charts are here");
        expect(splitNote(repairNote(raw) ?? raw).data).toMatchObject({ [key]: value, first_comment: "charts are here" });
        expect(repairNote(raw) === null).toBe(!bad);
      }
    expect(repairNote("---\ntype: post\nwhy: |-\n  short\nDue date: in two weeks\nMy Note: a few words\n---\nHi\n")).toBeNull();
  });

  it("keeps the text after a # in a value without quotes", () => {
    const raw = "---\ntype: post\nfirst_comment: See issue #42 for it\nmedia: a chart\n  of run #7\nhold_back: #cuda\nDue date: soon\n---\nHi\n";
    const wanted = { first_comment: "See issue #42 for it", media: "a chart\nof run #7", hold_back: "#cuda" };
    expect(postFrom("a.md", raw)).toMatchObject(wanted);
    const fixed = repairNote(raw)!;
    expect(postFrom("a.md", fixed)).toMatchObject(wanted);
    expect(splitNote(fixed).data["Due date"]).toBe("soon");
    expect(repairNote(fixed)).toBeNull();
    expect(postFrom("a.md", editPost(raw, { status: "queued" }))).toMatchObject(wanted);
    const listed = "---\ntype: post-comment\noptions:\n  - see #42\n  - |-\n    two\n    - three #4\n---\nHi\n";
    expect(postFrom("a.md", listed)?.options).toEqual(["see #42", "two\n- three #4"]);
    expect(repairNote('---\ntype: post\nwhy: "a #1"\nwarning: |-\n  b #2\nurl: https://x.com/a#b\n---\nHi\n')).toBeNull();
  });

  it("takes the site of a comment from its link", () => {
    const raw = (type: string, target: string) => `---\ntype: ${type}\nplatform: linkedin\ntarget: ${target}\n---\nHi\n`;
    expect(postFrom("a.md", raw("post-comment", "https://x.com/i/status/1"))?.platform).toBe("x");
    expect(postFrom("a.md", raw("post-comment", "https://example.com/x.com/"))?.platform).toBe("linkedin");
    expect(postFrom("a.md", raw("post", "https://x.com/i/status/1"))?.platform).toBe("linkedin");
  });
});
