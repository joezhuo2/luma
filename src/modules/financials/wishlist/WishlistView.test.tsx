import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { domAnimation, LazyMotion } from "framer-motion";
import { TooltipProvider } from "@/components/ui/tooltip";
import { arrange, cardLayouts } from "@/lib/cards/cardLayout";
import { appUi } from "@/lib/app/appUi";
import { portal } from "@/lib/portal/portalStore";
import { newItem, type ProductDetails } from "./model";
import { DAMAGED_KEY, WISHLIST_KEY, wishlist } from "./store";
import WishlistAutomation from "./WishlistAutomation";
import WishlistSummary from "./WishlistSummary";
import WishlistView from "./WishlistView";

const { apiRequest, invoke, addTransaction, undo, deliver, openExternal } = vi.hoisted(() => ({ openExternal: vi.fn(async () => undefined), apiRequest: vi.fn(), invoke: vi.fn(), addTransaction: vi.fn(), undo: { run: () => undefined as void }, deliver: vi.fn() }));
vi.mock("@/lib/data/apiRequest", () => ({ apiRequest }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@/lib/native/platform", async (original) => ({ ...(await original<typeof import("@/lib/native/platform")>()), isDesktop: () => true, openExternal }));
vi.mock("@/lib/app/undo", () => ({ undoToast: (_: string, run: () => void) => void (undo.run = run) }));
vi.mock("@/lib/app/notifications", () => ({ deliver }));
vi.mock("@/lib/finance/fx", async (original) => ({ ...(await original<typeof import("@/lib/finance/fx")>()), useUsdCad: () => 1.4, useBaseTransactions: () => transactions }));
const linkAdd = vi.hoisted(() => vi.fn(async () => true));
vi.mock("@/hooks/useItemLinks", () => ({ useLinkActions: () => ({ add: linkAdd }) }));
vi.mock("@/components/links/Related", () => ({ RelatedList: () => null, ItemActions: () => null }));
vi.mock("@/hooks/useFinance", () => ({ useFinance: () => ({ accounts: [], recurring: [], rules: [], goals: [], skips: [] }) }));
vi.mock("@/contexts/AppContext", () => ({
  useTransactions: () => transactions,
  useFinancialCategories: () => categories,
  useAppActions: () => ({ addTransaction }),
}));
const transactions: never[] = [];
const categories = [{ id: "home", name: "Home", color: "red", budget: 50 }];

const page = (over: Partial<ProductDetails> = {}): ProductDetails => ({ url: "https://shop.example/lamp", name: "Desk lamp", image: null, store: "Shop", currency: "CAD", price: 40, listPrice: 50, availability: "in", ...over });
const show = (ui: ReactNode = <WishlistView />) =>
  render(
    <LazyMotion features={domAnimation}>
      <TooltipProvider>{ui}</TooltipProvider>
    </LazyMotion>,
  );
const paste = async (link: string) => {
  fireEvent.change(screen.getByLabelText("Product link"), { target: { value: link } });
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Add" })));
};
const saved = () => JSON.parse(localStorage.getItem(WISHLIST_KEY) ?? "null");

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  appUi.setDraft(null);
  appUi.setOpenItem(null);
  wishlist.reload();
  cardLayouts._reset();
  for (const app of portal.getState().apps) portal.remove(app.id);
});

it("fills in a pasted link and groups it under its store with a total", async () => {
  apiRequest.mockResolvedValue(page());
  show();
  await paste("shop.example/lamp");
  const store = await screen.findByRole("region", { name: "Shop" });
  expect(within(store).getByText("Desk lamp")).toBeInTheDocument();
  expect(within(store).getByText("20% off")).toBeInTheDocument();
  expect(store).toHaveTextContent(/Since .*: lowest \$40\.00/);
  expect(JSON.parse(apiRequest.mock.calls[0][1].body)).toEqual({ url: "https://shop.example/lamp" });
  await paste("https://shop.example/lamp");
  expect(saved().items).toHaveLength(1);
});

it("keeps the link of a page it cannot read and lets the details be typed", async () => {
  apiRequest.mockRejectedValue(new Error("The store did not let Luna read this page (403)"));
  show();
  await paste("https://shop.example/lamp");
  const dialog = await screen.findByRole("dialog");
  expect(saved().items[0]).toMatchObject({ url: "https://shop.example/lamp", points: [] });
  fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "My lamp" } });
  fireEvent.change(within(dialog).getByLabelText("Price"), { target: { value: "30" } });
  expect(localStorage.getItem(`luna-wishlist-draft:edit:${saved().items[0].id}`)).toContain("My lamp");
  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  expect(saved().items[0]).toMatchObject({ name: "My lamp", typed: ["name"], points: [{ price: 30, currency: "CAD" }] });

  apiRequest.mockResolvedValue(page());
  await act(async () => void (await wishlist.check(saved().items[0].id)));
  expect(saved().items[0]).toMatchObject({ name: "My lamp", error: null });
});

it("saves only what was changed when an old draft is opened again after a price check", async () => {
  const at = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
  wishlist.add([newItem("https://shop.example/lamp", new Date(), { id: "a", name: "Old name", store: "Old", checkedAt: at(48), points: [{ at: at(48), price: 40, listPrice: null, currency: "CAD" }] })]);
  show();
  const edit = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    return within(await screen.findByRole("dialog"));
  };
  const first = await edit();
  fireEvent.change(first.getByLabelText("Notes"), { target: { value: "For the desk" } });
  fireEvent.click(first.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  apiRequest.mockResolvedValue(page({ price: 60, listPrice: null }));
  await act(async () => void (await wishlist.check("a")));
  const second = await edit();
  expect(second.getByLabelText("Notes")).toHaveValue("For the desk");
  fireEvent.click(second.getByRole("button", { name: "Save" }));
  expect(saved().items[0]).toMatchObject({ name: "Desk lamp", store: "Shop", notes: "For the desk", typed: [] });
  expect(saved().items[0].points.map((p: { price: number }) => p.price)).toEqual([40, 60]);
});

it("adds a long Amazon link or a redirecting link once", async () => {
  const long = "https://www.amazon.ca/Some-Name/dp/B0ABCDEF12/ref=sr_1_1?tag=abc";
  apiRequest.mockResolvedValue(page({ url: "https://www.amazon.ca/dp/B0ABCDEF12" }));
  show();
  await paste(long);
  await paste(long);
  expect(apiRequest).toHaveBeenCalledTimes(1);
  await paste("https://a.co/d/abc");
  expect(saved().items).toHaveLength(1);
});

it("opens an http link as https", () => {
  wishlist.add([newItem("http://shop.example/a", new Date(), { name: "Lamp" })]);
  show();
  fireEvent.click(screen.getByRole("button", { name: "Lamp" }));
  expect(openExternal).toHaveBeenCalledWith("https://shop.example/a");
});

it("says when the saved list was damaged, until dismissed, and keeps the copy", () => {
  localStorage.setItem(WISHLIST_KEY, "{broken");
  wishlist.reload();
  show();
  expect(screen.getByRole("alert")).toHaveTextContent(/could not be read/);
  wishlist.add([newItem(null, new Date(), { name: "Lamp" })]);
  act(() => wishlist.reload());
  expect(screen.getByRole("alert")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  act(() => wishlist.reload());
  expect(screen.queryByRole("alert")).toBeNull();
  expect(localStorage.getItem(DAMAGED_KEY)).toBe("{broken");
});

it("asks to sign in to the cart that was read again, not to one left in an old draft", async () => {
  localStorage.setItem("luna-wishlist-draft:cart", JSON.stringify({ store: "https://www.amazon.com/gp/cart/view.html" }));
  wishlist.saveCart({ id: "a", store: "Amazon.ca", url: "https://www.amazon.ca/gp/cart/view.html", at: new Date().toISOString(), lines: [] });
  show();
  fireEvent.click(screen.getByRole("tab", { name: /Carts/ }));
  await act(async () => void fireEvent.click(await screen.findByRole("button", { name: "Read the cart again" })));
  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent("Amazon.ca");
  expect(dialog).not.toHaveTextContent("Amazon.com");
});

it("keeps a cart item when its link opens another page, until that address is accepted", async () => {
  const url = "https://www.amazon.ca/dp/B0ABCDEF12";
  const other = "https://www.amazon.ca/dp/B0ZZZZZZ99";
  wishlist.saveCart({ id: "a", store: "Amazon.ca", url: "https://www.amazon.ca/gp/cart/view.html", at: new Date().toISOString(), lines: [{ name: "Mug", url, image: null, price: null, currency: null, quantity: 1 }] });
  show();
  fireEvent.click(screen.getByRole("tab", { name: /Carts/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Add to the wishlist" }));
  apiRequest.mockResolvedValue(page({ url: other, name: "Other", price: 5 }));
  await act(async () => void (await wishlist.check(saved().items[0].id)));
  expect(saved().items[0]).toMatchObject({ name: "Mug", url, points: [], moved: other });
  fireEvent.click(screen.getByRole("tab", { name: /Wanted/ }));
  expect(await screen.findByText(/opens another page/)).toBeInTheDocument();
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Use this address" })));
  expect(JSON.parse(apiRequest.mock.lastCall![1].body)).toEqual({ url: other });
  expect(saved().items[0]).toMatchObject({ name: "Mug", url: other, points: [{ price: 5 }], moved: null, error: null });
});

it("refuses text that is not a link and keeps it in the field", async () => {
  show();
  await paste("a new lamp");
  expect(screen.getByRole("alert")).toBeInTheDocument();
  expect(screen.getByLabelText("Product link")).toHaveValue("a new lamp");
  expect(apiRequest).not.toHaveBeenCalled();
});

it("deletes with Undo, back in its old place", () => {
  wishlist.add(["a", "b", "c"].map((name) => newItem(`https://shop.example/${name}`, new Date(), { id: name, name })));
  show();
  fireEvent.click(within(screen.getByText("b").closest("li")!).getByRole("button", { name: "Delete" }));
  expect(saved().items.map((i: { id: string }) => i.id)).toEqual(["a", "c"]);
  act(() => undo.run());
  expect(saved().items.map((i: { id: string }) => i.id)).toEqual(["a", "b", "c"]);
});

it("logs a bought item as an expense, and keeps it wanted when that fails", async () => {
  const at = new Date().toISOString();
  wishlist.add([newItem("https://shop.example/a", new Date(), { id: "a", name: "Lamp", categoryId: "home", points: [{ at, price: 40, listPrice: null, currency: "USD" }] })]);
  show();
  expect(screen.getByText(/Over your Home budget/)).toBeInTheDocument();
  addTransaction.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  fireEvent.click(screen.getByRole("button", { name: "Mark as bought" }));
  const save = () => act(async () => void fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Mark as bought" })));
  await save();
  expect(saved().items[0].boughtAt).toBeNull();
  await save();
  expect(addTransaction).toHaveBeenLastCalledWith(expect.objectContaining({ name: "Lamp", amount: 40, currency: "USD", type: "expense", categoryId: "home" }));
  expect(saved().items[0].boughtAt).toBeTruthy();
});

it("asks to sign in first, then reads a cart and adds a line to the wishlist", async () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: "Import a cart" }));
  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent(/never changes the cart/);
  expect(dialog).toHaveTextContent(/forbid automated reading/);
  const readIt = () => act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Read my cart" })));
  await readIt();
  expect(await within(dialog).findByText(/Sign in to Amazon\.ca/)).toBeInTheDocument();
  expect(invoke).not.toHaveBeenCalled();

  portal.add({ id: "shop", name: "Amazon", url: "https://www.amazon.ca/" });
  invoke.mockResolvedValue({ state: "done", posts: [{ name: "Mug", url: "https://www.amazon.ca/dp/B1", price: 12.5, currency: "CAD", quantity: 2 }] });
  await readIt();
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("cart_read", { id: "shop", url: "https://www.amazon.ca/gp/cart/view.html" }));
  const cart = await screen.findByRole("region", { name: "Amazon.ca cart", hidden: true });
  expect(within(cart).getByText("$25.00")).toBeInTheDocument();
  fireEvent.click(within(cart).getByRole("button", { name: "Add to the wishlist", hidden: true }));
  expect(saved().items[0]).toMatchObject({ name: "Mug", store: "Amazon.ca", points: [{ price: 12.5 }] });
});

it("shows a hidden list again when a link is added, and keeps the open tab through a resize", async () => {
  apiRequest.mockResolvedValue(page());
  show();
  fireEvent.click(screen.getByRole("tab", { name: /Bought/ }));
  act(() => cardLayouts.place("financials", { wishlist: { x: 0, y: 0, w: 1, h: 2 } }));
  expect(screen.getByRole("tab", { name: /Bought/ })).toHaveAttribute("aria-selected", "true");
  act(() => cardLayouts.hide("financials", "wishlist", arrange(cardLayouts.get("financials"), [])));
  expect(screen.queryByRole("tab")).toBeNull();
  await paste("shop.example/lamp");
  expect(await screen.findByRole("region", { name: "Shop" })).toBeInTheDocument();
});

it("shows a hidden list again on its Carts tab when a cart is imported", async () => {
  portal.add({ id: "shop", name: "Amazon", url: "https://www.amazon.ca/" });
  invoke.mockResolvedValue({ state: "done", posts: [{ name: "Mug", url: "https://www.amazon.ca/dp/B1", price: 12.5, currency: "CAD", quantity: 1 }] });
  show();
  act(() => cardLayouts.hide("financials", "wishlist", arrange(cardLayouts.get("financials"), [])));
  fireEvent.click(screen.getByRole("button", { name: "Import a cart" }));
  const dialog = await screen.findByRole("dialog");
  await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Read my cart" })));
  expect(await screen.findByRole("region", { name: "Amazon.ca cart", hidden: true })).toBeInTheDocument();
  expect(cardLayouts.get("financials").hidden).not.toContain("wishlist");
});

it("checks one due price at a time and stops asking once it is done", async () => {
  apiRequest.mockResolvedValue(page());
  wishlist.add(["a", "b"].map((id) => newItem(`https://shop.example/${id}`, new Date(), { id })));
  await act(async () => void show(<WishlistAutomation />));
  expect(apiRequest).toHaveBeenCalledTimes(1);
});

it("sums the list up in a card and keeps a copy of damaged data", () => {
  wishlist.add([newItem("https://shop.example/a", new Date(), { name: "Lamp", points: [{ at: new Date().toISOString(), price: 40, listPrice: 50, currency: "CAD" }] })]);
  show(<WishlistSummary w={1} h={1} settings={{ items: 10, deals: false }} />);
  expect(screen.getByText("$40.00")).toBeInTheDocument();
  expect(screen.getByText("$40.00, 20% off")).toBeInTheDocument();
  localStorage.setItem(WISHLIST_KEY, "{broken");
  act(() => wishlist.reload());
  expect(screen.getByText(/could not be read/)).toBeInTheDocument();
  expect(localStorage.getItem(DAMAGED_KEY)).toBe("{broken");
});

const source = { kind: "mail" as const, id: "a:1", title: "Lamp on sale" };
const fromMail = () => act(() => appUi.setDraft({ target: "wish", source, fields: { name: "Lamp on sale", url: "https://shop.example/lamp" } }));

it("opens a filled dialog for an item sent here, and adds nothing when it is closed", async () => {
  show();
  fromMail();
  const dialog = within(await screen.findByRole("dialog", { name: "Add to the wishlist" }));
  expect(dialog.getByLabelText("Name")).toHaveValue("Lamp on sale");
  fireEvent.click(dialog.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(wishlist.getState().items).toHaveLength(0);
  expect(linkAdd).not.toHaveBeenCalled();
  expect(appUi.getState().draft).toBeNull();
});

it("adds an item sent here and links it to its source", async () => {
  apiRequest.mockResolvedValue(page());
  show();
  fromMail();
  const dialog = within(await screen.findByRole("dialog", { name: "Add to the wishlist" }));
  await act(async () => void fireEvent.click(dialog.getByRole("button", { name: "Add" })));
  const [item] = saved().items;
  expect(item).toMatchObject({ name: "Lamp on sale", url: "https://shop.example/lamp" });
  expect(linkAdd).toHaveBeenCalledWith({ kind: "wish", id: item.id, title: "Lamp on sale" }, source);
});

it("shows a bought item that was asked for from elsewhere", async () => {
  wishlist.add([newItem(null, new Date(), { id: "w1", name: "Lamp", boughtAt: "2026-12-01" })]);
  show();
  act(() => appUi.setOpenItem({ kind: "wish", id: "w1", title: "Lamp" }));
  await waitFor(() => expect(document.querySelector('[data-item="wish:w1"]')).not.toBeNull());
  expect(appUi.getState().openItem).toBeNull();
});
