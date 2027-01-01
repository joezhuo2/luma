import { beforeEach, describe, expect, it } from "vitest";
import { allFolders, folderChoice, guideNotes, hasOwnFolder, isInside, postFolders, signalFolders, siteNote } from "./folders";

const OWN = ["career/x/_guide.md", "career/x/2027-01-01-a.md", "career/linkedin/_rules.md", "career/reels/_studied.md", "career/signal/_routine.md", "career/jobs/a.md"];
const OLD = ["career/posts/_lessons.md", "career/posts/_routine.md", "career/posts/reels/2027-01-01-r.md", "career/x-scoreboard.md"];

beforeEach(() => {
  localStorage.clear();
  folderChoice._reset();
});

describe("the folders of The Signal", () => {
  it("uses one folder per site once they hold site notes", () => {
    const folders = signalFolders(OWN);
    expect(folders).toEqual({ x: "career/x", linkedin: "career/linkedin", instagram: "career/reels", shared: "career/signal" });
    expect(hasOwnFolder(folders, "x")).toBe(true);
    expect(siteNote(folders, "instagram", "studied")).toBe("career/reels/_studied.md");
    expect(postFolders(folders)).toHaveLength(2);
    expect(guideNotes(OWN, folders, "x")).toEqual(["career/x/_guide.md"]);
  });

  it("keeps the older single folder until then", () => {
    const folders = signalFolders(OLD);
    expect(folders).toEqual({ x: "career/posts", linkedin: "career/posts", instagram: "career/posts/reels", shared: "career/posts" });
    expect(hasOwnFolder(folders, "x")).toBe(false);
    expect(siteNote(folders, "linkedin", "lessons")).toBe("career/posts/_lessons.md");
    expect(siteNote(folders, "instagram", "studied")).toBe("career/posts/_studied.md");
    expect(postFolders(folders)).toHaveLength(1);
    expect(guideNotes(OLD, folders, "x")).toEqual(["career/x-scoreboard.md"]);
    expect(guideNotes([...OLD, "career/posts/_chats/study-reels.md", "projects/video-machine.md"], folders, "instagram")).toEqual(["projects/video-machine.md"]);
    expect(signalFolders([])).toMatchObject({ x: "Posts", shared: "Posts" });
  });

  it("keeps the older notes of a site that has not moved yet", () => {
    const paths = [...OLD, "career/x/_guide.md"];
    const folders = signalFolders(paths);
    expect(hasOwnFolder(folders, "x")).toBe(true);
    expect(hasOwnFolder(folders, "linkedin")).toBe(false);
    expect(guideNotes(paths, folders, "linkedin")).toEqual(["career/x-scoreboard.md"]);
  });

  it("is not fooled by a folder with the same name that holds no site notes", () => {
    expect(signalFolders([...OLD, "projects/linkedin/readme.md", "archive/x/old.md"])).toEqual(signalFolders(OLD));
  });

  it("follows a folder set by hand, and remembers it", () => {
    folderChoice.set("x", "notes/tweets");
    folderChoice._reset();
    const folders = signalFolders(OLD);
    expect(folders).toMatchObject({ x: "notes/tweets", linkedin: "career/posts" });
    expect(hasOwnFolder(folders, "x")).toBe(true);
    expect(isInside(folders, "notes/tweets/a.md")).toBe(true);
    expect(isInside(folders, "notes/tweets-old/a.md")).toBe(false);
    expect(allFolders(folders)).toContain("notes/tweets");
    folderChoice.set("x", "");
    expect(signalFolders(OLD).x).toBe("career/posts");
  });
});
