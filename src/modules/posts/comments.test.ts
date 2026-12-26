import { describe, expect, it } from "vitest";
import { commentFrom, commentsNote, mergeComments, readComments } from "./comments";

const now = new Date(2026, 11, 26, 12, 0);
const seen = (over = {}) => ({ id: "2000000000000000000", text: "First\n\n## not a heading", views: 12, likes: 0, comments: null, to: "@ann", ...over });
const x = commentFrom("x", seen());
const linkedin = commentFrom("linkedin", seen({ id: "7400000000000000001", to: "Ann  Lee", parent: "activity:7400000000000000000", views: null }));

describe("your comments", () => {
  it("survive a trip through the note", () => {
    const raw = commentsNote(null, [x, linkedin], now);
    expect(readComments(raw)).toEqual([x, linkedin]);
    expect(readComments(raw.replace(/\n/g, "\r\n"))).toEqual([x, linkedin]);
    expect(readComments(null)).toEqual([]);
    expect(linkedin.url).toBe("https://www.linkedin.com/feed/update/urn:li:activity:7400000000000000000?commentUrn=urn%3Ali%3Acomment%3A%28activity%3A7400000000000000000%2C7400000000000000001%29");
  });

  it("are added once, updated, and never lost", () => {
    const first = mergeComments([], [x, x, linkedin]);
    expect(first).toMatchObject({ added: 2, updated: 0 });
    expect(first.list.map((c) => c.at)).toEqual([x.at, linkedin.at].sort().reverse());
    expect(mergeComments(first.list, [x])).toEqual({ ...first, added: 0 });
    const later = mergeComments(first.list, [{ ...x, views: 90, likes: null }]);
    expect(later).toMatchObject({ added: 0, updated: 1 });
    expect(later.list).toHaveLength(2);
    expect(later.list.find((c) => c.platform === "x")).toMatchObject({ views: 90, likes: 0 });
  });

  it("keep fields added by hand, and refuse a note that cannot be read", () => {
    expect(commentsNote("---\ntype: post-comments\ntags: a\n---\n", [], now)).toContain("tags: a");
    expect(() => commentsNote("---\n: [\n---\n", [], now)).toThrow();
  });
});
