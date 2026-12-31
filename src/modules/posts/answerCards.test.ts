import { describe, expect, it } from "vitest";
import { withoutCardText } from "./answerCards";
import { EMPTY_POST, type Post } from "./model";

const card = (over: Partial<Post>): Post => ({ ...EMPTY_POST, path: "Posts/a.md", text: "", date: "", ...over });
const draft = card({ text: "the cache got twice as fast\n\n3.1 → 1.5 ms per read\n\nguess why?", first_comment: "charts are here: https://example.com/results (one laptop)", media: "Record the cache page for 10 seconds" });
const comment = card({ path: "Posts/b.md", kind: "comment", to: "@ann", text: "did the second pass help too, or only the first?", options: ["what did the profile show after the change?"] });
const shown = (text: string, cards = [draft, comment]) => withoutCardText(text, cards).text;

describe("what the chat leaves to the cards", () => {
  it("leaves out drafts, first comments, images and wordings however they are written", () => {
    const reply = `Post on X today. No LinkedIn post.

## X post

**Draft A**
\`\`\`
${draft.text}
\`\`\`

**First comment:**
> ${draft.first_comment}

**Image:** ${draft.media}.

## Comments

1. \`${comment.text}\`
2. \`${comment.options[0]}\`

## Look back
- The last post had 40 views.`;
    expect(withoutCardText(reply, [draft, comment])).toEqual({ text: "Post on X today. No LinkedIn post.\n\n## Look back\n- The last post had 40 views.", used: expect.arrayContaining(["Posts/a.md", "Posts/b.md"]), held: false });
  });

  it("finds a draft written as plain paragraphs", () => {
    expect(shown(`Here it is:\n\n${draft.text}\n\nX search did not load.`)).toBe("X search did not load.");
  });

  it("keeps everything that has no card", () => {
    const other = "2. `is the third pass worth the wait at all?`";
    expect(shown(`1. \`${comment.text}\` **(send: it asks one thing)**\n${other}`)).toBe(`1. **(send: it asks one thing)**\n${other}`);
    const longer = `\`\`\`\n${draft.text}\nand one more line\n\`\`\``;
    expect(shown(longer)).toBe(longer);
    const sentence = "I asked did the second pass help too, or only the first? because it was unclear.";
    expect(shown(sentence)).toBe(sentence);
    expect(shown("No X post today.\n\n**Skipped**\n- LinkedIn comments: nothing new", [draft])).toBe("No X post today.\n\n**Skipped**\n- LinkedIn comments: nothing new");
    expect(shown(draft.text, [])).toBe(draft.text);
  });

  it("does not take a short text out of a sentence or code", () => {
    const short = card({ text: "nice work" });
    expect(shown("That was nice work.\nRun `nice work` first.", [short])).toBe("That was nice work.\nRun `nice work` first.");
    expect(shown("Sent:\n\n> nice work", [short])).toBe("Sent:");
    expect(shown("Nothing new", [card({ text: "🎉" })])).toBe("Nothing new");
  });

  it("can leave out a whole reply", () => {
    expect(withoutCardText(`\`\`\`\n${draft.text}\n\`\`\``, [draft])).toEqual({ text: "", used: ["Posts/a.md"], held: false });
  });
});

describe("while an answer is being written", () => {
  const full = `Post on X today. No LinkedIn post.

## X post

**Draft A**
\`\`\`
${draft.text}
\`\`\`

**First comment:** ${draft.first_comment}

**Image:** ${draft.media}

## Comments

### Ann

1. \`${comment.text}\` **(send: it asks one thing)**
2. \`${comment.options[0]}\`

Draft B:

${draft.text}

## Look back
- The \`_log.md\` note says the last post had 40 views.
- Nothing new in the lessons.`;
  const linesOf = (text: string) => text.split("\n").filter((l) => l.trim());

  it.each([["the cards are not saved yet", []], ["the cards are known", [draft, comment]]])("never shows text that goes away again when %s", (_, known) => {
    const end = shown(full);
    let before: string[] = [];
    for (let i = 1; i <= full.length; i++) {
      const now = linesOf(withoutCardText(full.slice(0, i), known, true).text);
      before.slice(0, -1).forEach((line) => expect(now).toContain(line));
      if (before.length) expect(now.some((l) => l.startsWith(before[before.length - 1]))).toBe(true);
      now.forEach((line) => expect(end).toContain(line));
      before = now;
    }
    expect(before).toContain("- Nothing new in the lessons.");
  });

  it("says when it holds something back, and gives back what got no card", () => {
    const text = "Two things.\n\n> a quote without a card";
    expect(withoutCardText(text, [], true)).toMatchObject({ text: "Two things.", held: true });
    expect(withoutCardText("Two things.\n\nThe", [], true)).toMatchObject({ text: "Two things.", held: false });
    expect(withoutCardText(text, []).text).toBe(text);
  });

  it("holds a known draft that starts as a plain paragraph", () => {
    expect(withoutCardText("Again.\n\nthe cache got twi", [draft], true)).toMatchObject({ text: "Again.", held: true });
    expect(withoutCardText("Again.\n\nthe cache got slower", [draft], true)).toMatchObject({ text: "Again.\n\nthe cache got slower", held: false });
  });
});

describe("only what the card shows now", () => {
  const full = { text: "the whole post text", why: "it worked because of the number", media: "a chart of both runs", warning: "check the last number", best_time: "tomorrow at half past twelve", hold_back: "the answer is the cache", hold_until: "after the first five replies", first_comment: "None: the post stands alone" };
  const left = (over: Partial<Post>) => {
    const text = Object.values(full).join("\n\n");
    const said = shown(text, [card({ ...full, ...over })]);
    return Object.entries(full).flatMap(([k, v]) => (said.includes(v) ? [k] : []));
  };

  it("follows the status and the kind", () => {
    expect(left({})).toEqual([]);
    expect(left({ status: "queued" })).toEqual(["best_time"]);
    expect(left({ status: "posted" })).toEqual(["why", "media", "warning", "best_time", "first_comment"]);
    expect(left({ hold_back: "" })).toEqual(["hold_back", "hold_until"]);
    expect(left({ kind: "comment" })).toEqual(["media", "best_time", "hold_back", "hold_until", "first_comment"]);
    expect(shown("the text before the rewrite", [card({ text: "new", rewritten_from: "the text before the rewrite" })])).toBe("the text before the rewrite");
  });

  it("counts a list from its first number when an item is left out", () => {
    const code = "```\n2. in code\n```";
    expect(shown(`1. \`${comment.text}\`\n2. Ann shipped a kernel\n3. Bo asked twice\n\n${code}`)).toBe(`1. Ann shipped a kernel\n2. Bo asked twice\n\n${code}`);
    expect(shown("2. Ann shipped\n4. Bo asked")).toBe("2. Ann shipped\n4. Bo asked");
  });
});

describe("what an unfinished answer shows at once", () => {
  const live = (text: string) => withoutCardText(text, [], true).text;

  it.each(["## Comments\n\nNo LinkedIn comments today, the feed failed to load.", "## Replies\n- Nothing new to answer\n- The X search could not load", "Comments: no LinkedIn comments today", "New rule: `lead with the number` is worth adding."])("%s", (text) => {
    expect(live(`${text}\n\n`)).toBe(text);
  });

  it("shows a plain line under a heading for several answers", () => {
    const text = "## Comments\n\nOnly two people asked something real this time.\nBoth are about the cache.";
    for (let i = text.indexOf("Only") + 6; i < text.indexOf("Both"); i++) expect(live(text.slice(0, i))).toBe(text.slice(0, i).trim());
    expect(live(text)).toBe(text);
  });

  it.each(["Nobody notices the settings on LinkedIn.", "Skip the docs, read the LinkedIn code", "My page failed to load, so I looked", "No comments in the code, no docs"])("holds a draft back that only sounds like a remark: %s", (text) => {
    for (const head of ["**X post**", "## X post", "Draft A:", "## Comments\n\n### Ann", "## Comments\n\nTo Ann:"]) expect(live(`${head}\n\n${text}\n`)).not.toContain(text);
    expect(live(`## Comments\n\n- ${text}\n`)).toBe("");
  });

  it("still holds back what may get a card", () => {
    expect(live("## Comments\n\nFor Ann: did the second pass help too?\n")).toBe("## Comments\n\nFor Ann:");
    const said = "## Comments\n\nFor Ann: is it this:\nor that one?\n\nOnly she asked.";
    for (let i = said.indexOf("is it"); i <= said.length; i++) expect(live(said.slice(0, i))).not.toMatch(/is it|or that/);
    expect(live(said)).toContain("Only she asked.");
    expect(live("## Comments\n\nTo Ann:\n\ndid the second pass help too?\n")).not.toContain("second");
    expect(live("For Ann: `did the second pass help too?`\n")).toBe("For Ann:");
    expect(live("1. `did the second pass help too?`\n2. No LinkedIn comments today\n")).toBe("1. No LinkedIn comments today");
  });
});
