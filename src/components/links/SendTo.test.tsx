import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { appUi } from "@/lib/app/appUi";
import { SendTo } from "./SendTo";

afterEach(() => appUi.setOneBox(null));

const open = async (leave?: () => boolean) => {
  render(<SendTo item={{ kind: "task", id: "t1", title: "Essay" }} leave={leave} />, { wrapper: TooltipProvider });
  const button = screen.getByRole("button", { name: "Send Essay to" });
  button.focus();
  fireEvent.keyDown(button, { key: "Enter" });
  await screen.findByRole("menu");
  return button;
};

describe("Send to menu", () => {
  it("gives the focus back on Escape and when the form stays open", async () => {
    const button = await open(() => false);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    await waitFor(() => expect(button).toHaveFocus());
    fireEvent.keyDown(button, { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Ask Claude" }));
    await waitFor(() => expect(button).toHaveFocus());
  });

  it("leaves the focus to what it opened", async () => {
    const button = await open();
    fireEvent.click(screen.getByRole("menuitem", { name: "Ask Claude" }));
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(button).not.toHaveFocus();
    expect(appUi.getState().oneBox).toMatchObject({ mode: "ask" });
  });
});
