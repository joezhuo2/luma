import { beforeEach, expect, it } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { harness } from "@/lib/harness/store";
import ProjectSidebar from "./ProjectSidebar";

beforeEach(() => {
  localStorage.clear();
  harness._reset();
  harness.hydrate(null);
  harness.createChat(harness.addProject("app", "C:/app").id);
});

it.each([
  ["Project actions", "Remove project…"],
  ["Chat actions", "Rename"],
])("%s shows on keyboard focus with its tooltip, and opens its menu", async (name, item) => {
  render(<ProjectSidebar />, { wrapper: TooltipProvider });
  const button = screen.getByRole("button", { name });
  expect(button).toHaveClass("focus-visible:opacity-100");
  act(() => button.focus());
  expect(await screen.findByRole("tooltip")).toHaveTextContent(name);
  fireEvent.keyDown(button, { key: "Enter" });
  expect(await screen.findByRole("menuitem", { name: item })).toBeInTheDocument();
});
