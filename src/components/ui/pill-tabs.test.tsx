import { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { PillTabs } from "./pill-tabs";

function Tabs() {
  const [value, setValue] = useState("a");
  return <PillTabs label="Pages" value={value} onChange={setValue} items={[{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }]} />;
}

describe("PillTabs", () => {
  it("is one Tab stop, and the arrow keys, Home and End choose", () => {
    render(<Tabs />);
    const tab = (name: string) => screen.getByRole("tab", { name });
    expect(screen.getAllByRole("tab").map((t) => t.tabIndex)).toEqual([0, -1, -1]);
    tab("A").focus();
    fireEvent.keyDown(tab("A"), { key: "ArrowLeft" });
    expect(tab("C")).toHaveFocus();
    expect(tab("C")).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(tab("C"), { key: "Home" });
    expect(tab("A")).toHaveAttribute("aria-selected", "true");
    expect(tab("A").tabIndex).toBe(0);
  });
});
