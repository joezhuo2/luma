import { describe, expect, it } from "vitest";
import { prefOf, readFeeds, readList, readPrefs, setList, setPref, writeFeeds } from "./preferences";

const TEXT = `# Preferences

## Apply settings
- Score cutoff (percent of total weight, 0-100): 70
- LinkedIn Jobs search: off

## Search
- Title regex for \`tools/fetch-jobs.mjs\`: (not set; example: \`a|b\`)

## Deal-breakers
- (none set)

## Form answers
Saved answers.
- City: Toronto
- Link: https://a.co
`;

describe("skill preferences", () => {
  it("reads values and leaves the rest of the file alone when it changes one", () => {
    expect(prefOf(readPrefs(TEXT), "Apply settings", "Score cutoff")?.value).toBe("70");
    expect(prefOf(readPrefs(TEXT), "Search", "Title regex for `tools/fetch-jobs.mjs`")?.value).toBe("");
    expect(setPref(TEXT, "Apply settings", "Score cutoff", "60")).toBe(TEXT.replace(": 70", ": 60"));
    expect(setPref(TEXT.replace(/\n/g, "\r\n"), "Apply settings", "LinkedIn Jobs search", "on")).toBe(TEXT.replace("search: off", "search: on").replace(/\n/g, "\r\n"));
    expect(setPref(TEXT, "Apply settings", "Cover letter", "on")).toBe(TEXT.replace("search: off\n", "search: off\n- Cover letter: on\n"));
    expect(setPref("", "Search", "Target roles", "a\nb")).toBe("## Search\n- Target roles: a b\n");
  });

  it("changes lists in place", () => {
    expect(readList(TEXT, "Deal-breakers")).toBe("");
    expect(readList(TEXT, "Form answers")).toBe("City: Toronto\nLink: https://a.co");
    expect(setList(TEXT, "Form answers", "City: Toronto\nLink: https://a.co")).toBe(TEXT);
    expect(setList(TEXT, "Form answers", "City: Waterloo")).toBe(TEXT.replace("- City: Toronto\n- Link: https://a.co\n", "- City: Waterloo\n"));
    expect(setList(TEXT, "Deal-breakers", "- No unpaid roles\n\n")).toBe(TEXT.replace("(none set)", "No unpaid roles"));
  });

  it("writes company feeds as lines and back", () => {
    const json = '{\n  "lever": [\n    "a",\n    "https://b.co/x"\n  ]\n}\n';
    expect(readFeeds(json)).toBe("lever: a, https://b.co/x");
    expect(writeFeeds("lever: a, https://b.co/x\n")).toBe(json);
    expect(readFeeds("{")).toBeNull();
    expect(() => writeFeeds("just words")).toThrow("just words");
  });
});
