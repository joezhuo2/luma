import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ProjectFolders } from "./ProjectFolders";
import { projectFolders } from "./settings";

beforeEach(() => {
  localStorage.clear();
  projectFolders._reset();
});

describe("ProjectFolders", () => {
  it("adds Windows and WSL folders, keeps them, and removes one", () => {
    render(<TooltipProvider><ProjectFolders /></TooltipProvider>);
    const add = (text: string) => {
      fireEvent.change(screen.getByLabelText("Add project folder"), { target: { value: text } });
      fireEvent.click(screen.getByRole("button", { name: "Add" }));
    };
    add('"C:\\Projects\\app\\"');
    add("\\\\wsl.localhost\\Ubuntu\\home\\me\\engine");
    projectFolders._reset();
    expect(projectFolders.get()).toEqual(["C:\\Projects\\app", "\\\\wsl.localhost\\Ubuntu\\home\\me\\engine"]);
    add("c:\\projects\\APP");
    expect(screen.getByRole("alert").textContent).toBe("That folder is already listed");
    fireEvent.click(screen.getByRole("button", { name: "Remove app" }));
    expect(projectFolders.get()).toHaveLength(1);
  });

  it("refuses drives, shares, relative paths and wildcards", () => {
    for (const bad of ["", "C:\\", "app", "..\\app", "\\\\wsl.localhost\\Ubuntu", "C:\\a*", "C:\\a (b)"]) expect(projectFolders.add(bad)).toBeTruthy();
    expect(projectFolders.get()).toEqual([]);
  });
});
