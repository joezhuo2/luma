import { describe, expect, it } from "vitest";
import { cleanChat } from "@/modules/observatory/askChats";
import { repairNote, postFrom } from "../model";
import { parseReelAnswers } from "./answers";
import { asksFor, editReelComments, mergeReelComments, readReelComments, reelCommentsNote } from "./comments";
import { filesOf, newFiles, reelOf, type Found } from "./files";
import { addInspiration, dropInspiration, linksIn, readInspiration } from "./inspiration";
import { reelLessonsNote, reelNumbers } from "./lessons";
import { planReels, type SeenReel } from "./match";
import { codeIn, editReel, EMPTY_REEL, idIn, reelFrom, reelNote, watched, type Reel, type ReelFields, isPost } from "./model";
import { modeFor } from "./runs";
import { cleanName, dirProblem, nameProblem } from "./settings";
import { parseStars, repoFor, starsAround } from "./stars";

const reel = (fields: Partial<Reel> = {}): Reel => ({ ...EMPTY_REEL, path: "Posts/reels/a.md", text: "", date: "2026-12-28", ...fields });
const found = (fields: Partial<Found> = {}): Found => ({ project: "halo", name: "dont-blink", openings: [{ video: "halo/dont-blink/reel.mp4", cover: "halo/dont-blink/cover.jpg" }], seconds: 13.2, changed: 1, hook: "Don't blink", word: "HALO", text: "", ...fields });
const seen = (fields: Partial<SeenReel> = {}): SeenReel => ({ id: "3535000000000000000", code: "DEAbc_-1234", views: 120, likes: 4, comments: 0, text: "Comment HALO and I'll send it", seconds: 13.013, ...fields });

describe("reel notes", () => {
  it("keeps every field through a save and an edit", () => {
    const fields: ReelFields = { ...EMPTY_REEL, project: "halo", hook: "This is NOT: VS Code", openings: ["One", "Two"], picked: 2, seconds: 13.2, pinned_comment: "Does it\nmatter?", location: "None", views: 1200, watch: 3.5 };
    const back = reelFrom("Posts/reels/a.md", reelNote(fields, "Caption #one"))!;
    expect(back).toMatchObject({ ...fields, location: "", text: "Caption #one", status: "draft" });
    const edited = reelFrom("a.md", editReel(reelNote(fields, "Caption"), { status: "posted", picked: 1, pinned_comment: "" }))!;
    expect(edited).toMatchObject({ status: "posted", picked: 1, pinned_comment: "", text: "Caption", views: 1200 });
    expect(watched(back)).toBe(27);
  });

  it("is not a post, and a broken one is repaired", () => {
    const raw = "---\ntype: post-reel\nstatus: idea\nhook: This is NOT: VS Code\n---\nHi\n";
    expect(postFrom("a.md", raw)).toBeNull();
    expect(reelFrom("a.md", repairNote(raw) ?? raw)).toMatchObject({ status: "idea", hook: "This is NOT: VS Code" });
  });

  it("reads the code and the number of a reel's address", () => {
    expect(codeIn("https://www.instagram.com/someone/reel/DEAbc_-1234/?igsh=x")).toBe("DEAbc_-1234");
    expect(idIn("https://www.instagram.com/reel/AAABA/")).toBe("64");
    expect(idIn("https://example.com")).toBe("");
  });
});

describe("the reels folder", () => {
  it("makes one card per reel that has none, whatever its opening", () => {
    const f = found({ openings: [{ video: "halo/a/reel.mp4", cover: null }, { video: "halo/a/opening-2.mp4", cover: null }] });
    expect(newFiles([f], [])).toEqual([f]);
    expect(newFiles([f], [reel({ video: "Halo/a/opening-2.mp4", status: "dropped" })])).toEqual([]);
    expect(filesOf(reel({ video: "halo/a/reel.mp4" }), [f])).toBe(f);
    expect(reelOf(f)).toMatchObject({ project: "halo", video: "halo/a/reel.mp4", keyword: "HALO", hook: "Don't blink" });
  });
});

describe("matching a posted reel to its card", () => {
  const files = [found(), found({ name: "memory-race", openings: [{ video: "halo/memory-race/reel.mp4", cover: null }], seconds: 13.7, text: "memory race against vs code" })];
  const cards = [reel({ path: "1.md", project: "halo", video: "halo/dont-blink/reel.mp4", seconds: 13.2 }), reel({ path: "2.md", project: "halo", video: "halo/memory-race/reel.mp4", seconds: 13.7 })];

  it("picks the one whose words fit", () => {
    const plan = planReels(cards, files, [seen({ text: "A memory race. Comment HALO" })], "2026-12-30T10:00");
    expect(plan.adds).toEqual([]);
    expect(plan.edits).toHaveLength(1);
    expect(plan.edits[0]).toMatchObject({ reel: { path: "2.md" }, fields: { status: "posted", views: 120, url: "https://www.instagram.com/reel/DEAbc_-1234/" }, caption: "A memory race. Comment HALO" });
  });

  it("makes a card of its own when two fit as well, or none does", () => {
    const plan = planReels(cards, files, [seen({ text: "Comment HALO" }), seen({ code: "Other_12345", text: "halo", seconds: 20 })], "2026-12-30T10:00");
    expect(plan.edits).toEqual([]);
    expect(plan.adds).toHaveLength(2);
    expect(plan.adds[0].fields).toMatchObject({ status: "posted", project: "halo", views: 120 });
  });

  it("adds nothing it cannot be sure about", () => {
    const at = { id: String(BigInt(new Date("2026-12-30T12:00:00").getTime() - 1314220021721) << 23n), text: null, seconds: null };
    expect(planReels(cards, files, [seen(at)], "2026-12-30T13:00").adds).toEqual([]);
    expect(planReels([], [], [seen(at)], "2026-12-30T13:00").adds).toHaveLength(1);
    expect(planReels([], [], [seen()], "2026-12-30T13:00", false).adds).toEqual([]);
  });

  it("tells an ordinary post from a reel by type, and moves a known one to its post address", () => {
    const [add] = planReels([], [], [seen({ post: true, text: null, seconds: null })], "2026-12-30T10:00", false).adds;
    expect(add.fields.url).toBe("https://www.instagram.com/p/DEAbc_-1234/");
    expect(isPost(add.fields)).toBe(true);
    const known = reel({ url: "https://www.instagram.com/reel/DEAbc_-1234/", status: "posted" });
    expect(planReels([known], [], [seen({ post: true })], "2026-12-30T10:00").edits[0].fields.url).toBe("https://www.instagram.com/p/DEAbc_-1234/");
  });

  it("corrects a reel saved with a post address, and leaves a dropped one dropped", () => {
    const wrong = reel({ url: "https://www.instagram.com/p/DEAbc_-1234/", status: "posted" });
    expect(planReels([wrong], [], [seen({ post: false })], "2026-12-30T10:00").edits[0].fields.url).toBe("https://www.instagram.com/reel/DEAbc_-1234/");
    expect(planReels([wrong], [], [seen({ post: null })], "2026-12-30T10:00").edits[0].fields.url).toBe(wrong.url);
    const dropped = reel({ url: "https://www.instagram.com/reel/DEAbc_-1234/", status: "dropped" });
    expect(planReels([dropped], [], [seen()], "2026-12-30T10:00").edits[0].fields.status).toBeUndefined();
  });

  it("uses the length of the file as it is now", () => {
    const cut = [found({ seconds: 11.4 })];
    const [edit] = planReels([cards[0]], cut, [seen({ seconds: 11.01 })], "2026-12-30T10:00").edits;
    expect(edit.fields).toMatchObject({ status: "posted", seconds: 11.4 });
  });

  it("updates a known one only when something changed", () => {
    const known = reel({ url: "https://www.instagram.com/reel/DEAbc_-1234/", status: "posted", posted_at: "2026-12-28T18:00", text: "Mine", views: 120, likes: 4, comments: 0, seconds: 13.2 });
    expect(planReels([known], [], [seen()], "2026-12-30T10:00").edits).toEqual([]);
    const [edit] = planReels([known], [], [seen({ views: 130 })], "2026-12-30T10:00").edits;
    expect(edit.fields).toMatchObject({ views: 130, read_at: "2026-12-30T10:00" });
    expect(edit.caption).toBeUndefined();
  });
});

describe("stars", () => {
  it("counts the days before and after posting", () => {
    const at = (day: number, hour = 12) => new Date(2026, 11, day, hour).getTime();
    const times = [at(10), at(15), at(20, 19), at(22), at(29)];
    expect(starsAround("2026-12-20T18:00", times, new Date(2026, 11, 30))).toEqual({ stars_usual: 0.14, stars_day: 1, stars_week: 2 });
    expect(starsAround("2027-01-20T18:00", times, new Date(2026, 11, 30))).toBeNull();
  });

  it("reads GitHub's reply and finds the repository of a project", () => {
    const stars = parseStars({ data: { r0: { nameWithOwner: "Joe/Halo", stargazers: { edges: [{ starredAt: "2026-12-20T18:00:00Z" }] } }, r1: null } });
    expect(stars.get("joe/halo")).toEqual([Date.parse("2026-12-20T18:00:00Z")]);
    expect(repoFor("halo", ["joe/other", "joe/Halo"])).toBe("joe/Halo");
  });
});

describe("comments", () => {
  const said = [{ id: "1", from: "@ann", text: "HALO please", at: 1_767_000_000, answered: false }];

  it("keeps the answer and what was skipped when it syncs again", () => {
    const first = mergeReelComments([], [{ reel: "abc", said }]);
    expect(first).toMatchObject({ added: 1, changed: 1 });
    const raw = editReelComments(reelCommentsNote(null, first.list), new Map([["1", { answer: "Sent!", state: "skipped" as const }]]));
    expect(mergeReelComments(readReelComments(raw), [{ reel: "abc", said }])).toMatchObject({ added: 0, changed: 0, list: [{ answer: "Sent!", state: "skipped", from: "@ann" }] });
    expect(mergeReelComments(readReelComments(raw), [{ reel: "abc", said: [{ ...said[0], answered: true }] }]).list[0].state).toBe("answered");
  });

  it("knows who asked for the link", () => {
    expect(asksFor("halo!!", "HALO")).toBe(true);
    expect(asksFor("halogen", "HALO")).toBe(false);
    expect(asksFor("hi", "")).toBe(false);
  });

  it("takes only answers to comments that were asked about", () => {
    const list = readReelComments(reelCommentsNote(null, mergeReelComments([], [{ reel: "abc", said }]).list));
    expect([...parseReelAnswers('[{"id": 1, "text": "Sure"}, {"id": "9", "text": "No"}]', list)]).toEqual([["1", { answer: "Sure" }]]);
  });
});

describe("inspiration", () => {
  it("adds clean links once and keeps the findings", () => {
    const [url] = linksIn("look https://www.instagram.com/reel/DEAbc_-1234/?igsh=abc== now");
    expect(url).toBe("https://www.instagram.com/reel/DEAbc_-1234/");
    const raw = addInspiration(addInspiration(null, [url]), [url, "https://example.com/v"]).replace(url, `${url}: Hook: a question`);
    expect(readInspiration(raw)).toEqual([{ url, finding: "Hook: a question" }, { url: "https://example.com/v", finding: "" }]);
    expect(readInspiration(dropInspiration(raw, url))).toHaveLength(1);
  });
});

describe("lessons", () => {
  it("covers every reel with views and leaves the learned part alone without an AI", () => {
    const reels = [reel({ status: "posted", views: 100, project: "halo", hook: "A", seconds: 13 }), reel({ status: "posted", views: 300, project: "luna", hook: "B", stars_day: 2, stars_week: 3, stars_usual: 0 }), reel({ hook: "C" })];
    const raw = reelLessonsNote("---\ntype: reel-lessons\n---\n## What I learned\n\nKeep me\n", reels, null, "2026-12-30");
    expect(raw).toContain("Keep me");
    expect(raw).toContain("2 new stars in the first day");
    expect(raw).toMatch(/2 reels with views, median 200/);
    expect(reelNumbers(reels).projects.map((g) => g.label)).toEqual(["luna", "halo"]);
  });
});

describe("runs", () => {
  it("films only when it may, and never when pages have to be read", () => {
    expect(modeFor("make 1 and 3", "look", true)).toBe("make");
    expect(modeFor("make 1 and 3", "look", false)).toBe("look");
    expect(modeFor("make ideas 1 and 3", "look", true)).toBe("make");
    expect(modeFor("make 3 new ideas", "make", true)).toBe("look");
    expect(modeFor("any comments on the cover?", "make", true)).toBe("look");
    expect(modeFor("a bit darker", "make", true)).toBe("make");
    expect(modeFor("make one like https://www.instagram.com/reel/abcde/", "make", true)).toBe("look");
    expect(modeFor("how did they do?", undefined, true)).toBe("look");
  });

  it("keeps the side and the mode of a saved chat", () => {
    const chat = cleanChat({ id: "a", scope: "_signal", turns: [{ role: "user", text: "Hi" }], session: "s", site: "instagram", mode: "make" });
    expect(chat).toMatchObject({ site: "instagram", mode: "make" });
  });
});

describe("settings", () => {
  it("cleans a name and refuses what cannot be used", () => {
    expect(cleanName(" https://www.instagram.com/SomeName/reels/ ")).toBe("somename");
    expect(cleanName("@me")).toBe("me");
    expect(nameProblem("no spaces")).toBeTruthy();
    expect(dirProblem("C:\\Videos (old)")).toBeTruthy();
    expect(dirProblem("videos")).toBeTruthy();
    expect(dirProblem("C:\\Videos\\reels")).toBeNull();
  });
});
