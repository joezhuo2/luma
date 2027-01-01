import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AiStreamEvent } from "@/lib/ai/ai";
import type { AskSource, MapResource } from "./aiAsk";
import { detectChapters } from "./resources/chapters";
import { doc, filler, page } from "./resources/fixtures/build";
import { bookmarkedBook, courseNotes } from "./resources/fixtures/samples";

const vault = new Map<string, string>();
vi.mock("./resources/process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./resources/process")>()),
  readOrNull: async (path: string) => (vault.has(path) ? { content: vault.get(path)!, mtime: 1 } : null),
}));
vi.mock("@/hooks/useVault", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useVault")>()),
  createVaultNote: async ({ path, content }: { path: string; content: string }) => void vault.set(path, content),
  saveVaultNote: async ({ path, content }: { path: string; content: string }) => void vault.set(path, content),
}));
vi.mock("@/lib/native/vaultNative", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/native/vaultNative")>()), readVaultBinary: async () => new ArrayBuffer(1) }));
vi.mock("./resources/pdf", () => ({ openPdf: async () => ({ loadingTask: { destroy: async () => {} } }), readPdf: async () => courseNotes, renderPage: vi.fn() }));
const askAiWithUsage = vi.fn();
const streamAi = vi.fn();
vi.mock("@/lib/ai/ai", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/ai/ai")>()), askAiWithUsage, streamAi }));

const { askScope, buildMap, buildNotes, MAP_BUDGET, parseCitations, parsePicks, parseSearches, rankPages, searchPages, summarizePages } = await import("./aiAsk");

const resource = (id: string, d: Parameters<typeof summarizePages>[0], chapters = detectChapters(d).value): MapResource => ({
  id, course: "MATH117", title: `Book ${id}`, type: "textbook", pages: summarizePages(d), chapters,
});

const bigBook = doc(Array.from({ length: 600 }, (_, i) => [{ t: `Section ${i + 1} ${i === 417 ? "Eigenvalues" : "Review"}`, h: 16 }, ...filler(3)]));

describe("summarizePages", () => {
  it("keeps one line per page from its first heading and flags pages with no text", () => {
    const pages = summarizePages(courseNotes);
    expect(pages.map((p) => p.line)).toEqual(["Math Course Notes", "2 Composition", "3 Special Functions", "4 Limits"]);
    expect(summarizePages({ pages: [page(1, [])], outline: [] })[0]!.image).toBe(true);
  });
});

describe("rankPages", () => {
  it("puts the pages that match the question first", () => {
    const ranked = rankPages("What is the absolute value function?", [resource("r1", courseNotes)]);
    expect(ranked[0]).toMatchObject({ id: "r1", page: 3 });
    expect(ranked[0]!.score).toBeGreaterThan(ranked[1]!.score);
  });
});

describe("buildMap", () => {
  it("lists chapters with page ranges and no page lines when they fit", () => {
    const map = buildMap("derivatives", [{ code: "MATH117", name: "Calculus 1" }], [{ id: "MATH117/limits", title: "Limits", pages: "3-5" }], [resource("r1", bookmarkedBook)]);
    expect(map).toContain("- MATH117: Calculus 1");
    expect(map).toContain("- MATH117/limits: Limits (pages 3-5)");
    expect(map).toContain("- r1: Book r1 [MATH117, textbook, 12 pages]");
    expect(map).toContain("  - 2 Derivatives: pages 6-8");
    expect(map).not.toMatch(/ - p\d+:/);
  });

  it("stays within the budget on a 600-page PDF without chapters and keeps the best matching page", () => {
    const map = buildMap("eigenvalues", [], [], [resource("r1", bigBook, [])]);
    expect(map.length).toBeLessThanOrEqual(MAP_BUDGET);
    expect(map).toContain("  - p418: Section 418 Eigenvalues");
    const lines = map.split("\n").filter((l) => / - p\d+:/.test(l));
    expect(lines.length).toBeGreaterThan(10);
    expect(lines.length).toBeLessThan(600);
  });

  it("falls back to page lines when the chapters do not fit the budget", () => {
    const chapters = Array.from({ length: 40 }, (_, i) => ({ number: String(i + 1), title: `Chapter title ${i + 1}`, startPage: 1, endPage: 12 }));
    const map = buildMap("integrals", [], [], [resource("r1", bookmarkedBook, chapters)], 1000);
    expect(map.length).toBeLessThanOrEqual(1000);
    expect(map).toContain("  - 1 Chapter title 1: pages 1-12");
    expect(map).not.toContain("Chapter title 40");
    expect(map).toMatch(/ - p\d+:/);
  });
});

describe("parsePicks", () => {
  const counts = new Map([["r1", 12], ["r2", 3]]);
  const topics = new Set(["MATH117/limits"]);

  it("drops unknown resources and topics, clamps pages to the document and dedupes", () => {
    const picks = parsePicks(
      { picks: [{ resource: "r9", pages: "1" }, { resource: "r1", pages: "0-2,11-999,2" }, { resource: "r2", pages: "3-1" }, { resource: "r2", pages: 2 }], topics: ["MATH117/limits", "nope", 4] },
      counts,
      topics,
    );
    expect(picks.pages).toEqual([
      { id: "r1", page: 1 }, { id: "r1", page: 2 }, { id: "r1", page: 11 }, { id: "r1", page: 12 },
      { id: "r2", page: 1 }, { id: "r2", page: 2 }, { id: "r2", page: 3 },
    ]);
    expect(picks.topics).toEqual(["MATH117/limits"]);
  });

  it("enforces the page cap and survives garbage", () => {
    expect(parsePicks({ picks: [{ resource: "r1", pages: "1-100000" }] }, counts, topics, 5).pages).toHaveLength(5);
    expect(parsePicks("nonsense", counts, topics)).toEqual({ pages: [], topics: [] });
    expect(parsePicks({ picks: [{ resource: "r1", pages: { a: 1 } }], topics: "x" }, counts, topics)).toEqual({ pages: [], topics: [] });
  });
});

describe("parseCitations", () => {
  const sent: AskSource[] = [
    { key: "r1:12", label: "Book, p. 12", code: "MATH117", pdf: "a.pdf", page: 12 },
    { key: "topic:MATH117/limits", label: "Limits (topic note)", code: "MATH117", topic: "limits" },
  ];

  it("numbers known citations in order, reuses numbers and drops unknown ones", () => {
    const { text, cited } = parseCitations("A limit {{r1:12}}. Also {{topic:MATH117/limits}} and {{ r1 : 12 }} but not {{r1:99}}.", sent);
    expect(text).toBe("A limit [1]. Also [2] and [1] but not.");
    expect(cited.map((c) => c.key)).toEqual(["r1:12", "topic:MATH117/limits"]);
  });

  it("turns a shown page into an embed and still numbers it", () => {
    const { text, cited } = parseCitations("See {{r1:12}}.\n{{show:r1:12}}\n{{show:topic:MATH117/limits}} {{show:r9:1}}", sent);
    expect(text).toContain("See [1].");
    expect(text).toContain("![[a.pdf#page=12|Book, p. 12]]");
    expect(text).not.toContain("show");
    expect(cited).toHaveLength(2);
  });
});

describe("searchPages", () => {
  it("finds words inside a page and returns the text around them", () => {
    const hits = searchPages("absolute value", [resource("r1", courseNotes)]);
    expect(hits[0]).toMatchObject({ id: "r1", page: 3 });
    expect(hits[0]!.excerpt.toLowerCase()).toContain("absolute");
    expect(searchPages("zebra", [resource("r1", courseNotes)])).toEqual([]);
  });

  it("reads the AI's searches and caps them", () => {
    expect(parseSearches({ search: ["a", " a ", "", 3, "b", "c", "d", "e"] })).toEqual(["a", "b", "c", "d"]);
    expect(parseSearches({ picks: [] })).toEqual([]);
    expect(parseSearches(null)).toEqual([]);
  });

  it("keeps earlier notes within the budget", () => {
    const entry = { path: "a.pdf", title: "A", type: "textbook", overview: "Covers limits", pages: new Map([["3", "Absolute value"], ["4", "x".repeat(300)]]) };
    const notes = buildNotes([{ id: "r1", entry }, { id: "r2" }], 80);
    expect(notes).toBe("- r1: Covers limits\n  - p. 3: Absolute value");
  });
});

describe("askScope", () => {
  const pdf = "Observatory/MATH117/resources/textbooks/notes.pdf";
  const other = "Observatory/MATH117/resources/slides/w1.pdf";
  const scope = {
    courses: [{ code: "MATH117", name: "Calculus 1" }],
    topics: [],
    resources: [
      { pdf: other, sidecar: "w1.md", title: "Week 1", type: "slides", code: "MATH117" },
      { pdf, sidecar: "notes.md", title: "Notes", type: "textbook", code: "MATH117" },
    ],
  };
  const turns = [{ role: "user" as const, text: "How does it handle negatives?" }];
  const ai = { provider: "claude" as const, model: "", effort: "max" as const };

  beforeEach(() => {
    vault.clear();
    askAiWithUsage.mockReset();
    streamAi.mockReset();
  });

  it("searches inside the chosen files, answers from the picked page, and writes the topic map", async () => {
    askAiWithUsage
      .mockResolvedValueOnce({ text: '{"search":["absolute value"]}', usage: { input: 5, output: 1 } })
      .mockResolvedValueOnce({ text: '{"picks":[{"resource":"r2","pages":"3"},{"resource":"r1","pages":"1"}]}' });
    streamAi.mockImplementation(async (_input: unknown, emit: (e: AiStreamEvent) => void) => {
      emit({ type: "text", text: 'It flips them {{r2:3}}\n<topic-map>{"r2":{"overview":"Course notes","pages":{"3":"Absolute value"}}}</topic-map>' });
      emit({ type: "done", truncated: false });
    });
    const events: AiStreamEvent[] = [];
    let sent: AskSource[] = [];
    await askScope(scope, turns, (e) => events.push(e), (s) => (sent = s), undefined, { ai, files: [pdf], map: true, visuals: true });

    const results = askAiWithUsage.mock.calls[1]![0].messages.at(-1).content as string;
    expect(results).toContain("- r2 p3:");
    expect(askAiWithUsage.mock.calls[0]![0].messages[0].content).not.toContain("Week 1");
    expect(sent.map((s) => s.key)).toEqual(["r2:3"]);
    expect(streamAi.mock.calls[0]![0]).toMatchObject({ provider: "claude", effort: "max" });
    expect(events).toContainEqual({ type: "usage", input: 5, output: 1 });
    expect(events.map((e) => (e.type === "text" ? e.text : "")).join("")).toBe("It flips them {{r2:3}}\n");
    const path = "Observatory/MATH117/_map.md";
    await vi.waitFor(() => expect(vault.get(path)).toContain("- p. 3: Absolute value"));
    expect(vault.get(path)).toContain("## Week 1");

    askAiWithUsage.mockResolvedValueOnce({ text: '{"picks":[{"resource":"r2","pages":"3"}]}' });
    await askScope(scope, turns, () => {}, () => {}, undefined, { ai, map: true });
    expect(askAiWithUsage.mock.lastCall![0].messages[0].content).toContain("- r2: Course notes\n  - p. 3: Absolute value");
  });

  it("stops after three searches and falls back to the best matching pages", async () => {
    askAiWithUsage.mockResolvedValue({ text: '{"search":["absolute value"]}' });
    let sent: AskSource[] = [];
    await askScope(scope, turns, () => {}, (s) => (sent = s), undefined, { ai });
    expect(askAiWithUsage).toHaveBeenCalledTimes(4);
    expect(sent.some((s) => s.page === 3)).toBe(true);
    expect(streamAi.mock.calls[0]![0].system).not.toContain("<topic-map>");
  });
});
