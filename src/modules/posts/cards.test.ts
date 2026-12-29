import { describe, expect, it } from "vitest";
import { withoutCardText } from "./cards";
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
