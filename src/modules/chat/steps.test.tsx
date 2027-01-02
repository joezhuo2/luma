import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { StepList } from "./StepList";
import { cleanSteps, recordSteps, stepsLabel } from "./steps";

it("records thoughts, notes between tools, calls and failures in order", () => {
  const steps = recordSteps();
  expect(steps.hear({ type: "thought", text: "Look first" }, "")).toBe(true);
  steps.hear({ type: "tool", id: "1", name: "Read", text: "a.md" }, "I will read it");
  steps.hear({ type: "tool", id: "2", name: "Write", text: "b.md", sub: true }, "");
  steps.hear({ type: "failed", id: "1" }, "");
  steps.hear({ type: "failed", id: "gone" }, "");
  expect(steps.hear({ type: "text", text: "Hi" }, "")).toBe(false);
  expect(steps.all()).toEqual([
    { kind: "thought", text: "Look first" },
    { kind: "said", text: "I will read it" },
    { kind: "tool", name: "Read", text: "a.md", failed: true },
    { kind: "change", name: "Write", text: "b.md", sub: true },
  ]);
  expect(stepsLabel(steps.all())).toBe("1 thought, 1 note, 1 tool call, 1 file change");
  expect(cleanSteps(JSON.parse(JSON.stringify(steps.kept().steps)))).toEqual(steps.all());
});

it("keeps the newest steps within a size a note can hold, and drops what is broken", () => {
  const steps = recordSteps();
  expect(steps.kept()).toEqual({});
  for (let i = 0; i < 400; i++) steps.hear({ type: "thought", text: `${i}` }, "");
  expect(steps.kept().steps).toHaveLength(300);
  expect(steps.kept().steps!.at(-1)!.text).toBe("399");
  for (let i = 0; i < 30; i++) steps.hear({ type: "thought", text: "x".repeat(9000) }, "");
  expect(steps.kept().steps).toHaveLength(15);
  expect(cleanSteps([{ kind: "other", text: "a" }, { kind: "tool" }, null, { kind: "said", text: "ok", sub: 1 }])).toEqual([{ kind: "said", text: "ok" }]);
  expect(cleanSteps("no")).toEqual([]);
});

it("folds finished steps to one line, and shows the latest while it works", () => {
  const steps = Array.from({ length: 8 }, (_, i) => ({ kind: "tool" as const, name: "Read", text: `note ${i}` }));
  const { rerender } = render(<StepList steps={steps} />);
  expect(screen.queryByText("note 7")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "8 tool calls" }));
  expect(screen.getByText("note 7", { exact: false })).toBeInTheDocument();
  rerender(<StepList key="live" live steps={steps} />);
  expect(screen.queryByText("note 2", { exact: false })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "3 earlier" }));
  expect(screen.getByText("note 2", { exact: false })).toBeInTheDocument();
});
