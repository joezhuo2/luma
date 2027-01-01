import { renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { editPost, postFrom } from "./model";
import { useSentMove } from "./useSentMove";

it("moves what Luna alone knew was sent into the notes, and keeps what failed", async () => {
  localStorage.setItem("sent", JSON.stringify(["a.md", "b.md", "c.md", "gone.md"]));
  const mark = vi.fn(async (path: string) => path !== "b.md");
  const notes = [["a.md", "draft"], ["b.md", "draft"], ["c.md", "posted"], ["d.md", "draft"]].map(([path, status]) => ({ path: path!, status: status!, sent_at: "" }));
  const { rerender } = renderHook(({ ready }) => useSentMove("sent", ready, notes, mark), { initialProps: { ready: false } });
  expect(mark).not.toHaveBeenCalled();
  rerender({ ready: true });
  await waitFor(() => expect(localStorage.getItem("sent")).toBe('["b.md"]'));
  expect(mark.mock.calls).toEqual([["a.md"], ["b.md"]]);
});

it("forgets that a post was sent once it is posted", () => {
  const sent = editPost("---\ntype: post\nstatus: draft\n---\nHi\n", { sent_at: "2027-01-01T10:00" });
  expect(postFrom("a.md", sent)?.sent_at).toBe("2027-01-01T10:00");
  expect(postFrom("a.md", editPost(sent, { status: "posted" }))?.sent_at).toBe("");
});
