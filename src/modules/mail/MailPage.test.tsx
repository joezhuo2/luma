import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { MailItem } from "@/lib/mail/mail";

const h = vi.hoisted(() => ({
  items: [] as unknown[],
  notes: undefined as unknown[] | undefined,
  known: new Set<string>(),
  add: vi.fn(async () => true),
  change: vi.fn(),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));
const account = { id: "a1", provider: "google", email: "me@example.com" };

vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("@/hooks/useTrades", () => ({ useTradesSync: () => undefined }));
vi.mock("@/hooks/useMail", () => ({
  useMailStatus: () => ({
    data: {
      providers: { google: { configured: true }, microsoft: { configured: true } },
      ai: { provider: "none", model: "", keyOverride: false, configured: false },
      cache: { fetchDays: 30, retainDays: 90 },
      accounts: [account],
    },
    refetch: vi.fn(),
  }),
  useMailDigest: () => ({ data: { generatedAt: new Date().toISOString(), items: h.items, transfers: [], subscriptions: h.notes ?? h.items, errors: [] } }),
  useMailMessages: () => ({ data: { items: h.items } }),
  useRefreshMailDigest: () => ({ mutate: vi.fn() }),
  useChangeSubscription: () => ({ mutate: h.change }),
  useDisconnectMail: () => ({ mutate: vi.fn() }),
}));
vi.mock("@/contexts/AppContext", () => ({ useAppActions: () => ({ addTask: vi.fn(), addTransaction: h.add }), useTaskCategories: () => [], useTransactions: () => [] }));
vi.mock("@/hooks/useFinance", () => ({ useFinance: () => ({ rules: [], skips: [] }) }));
vi.mock("@/modules/financials/shared", () => ({ useKnownSources: () => h.known }));
vi.mock("@/components/ItemNoteLink", () => ({ ItemNoteLink: () => null }));
vi.mock("@/components/links/Related", () => ({ RelatedList: () => null, ItemActions: () => null }));
vi.mock("@/hooks/useItemLinks", () => ({ useLinkActions: () => ({ add: vi.fn() }) }));

const { appUi } = await import("@/lib/app/appUi");
const { NoteNavigateContext } = await import("@/modules/tasks/TaskNoteLink");
const { default: MailPage } = await import("./MailPage");
const { default: PINNED } = await import("./cards");
const { arrange, cardLayouts, layoutKey, overlaps } = await import("@/lib/cards/cardLayout");

const mail = (over: Partial<MailItem>): MailItem => ({
  id: "m1",
  accountId: "a1",
  provider: "google",
  account: "me@example.com",
  category: "subscription",
  confident: true,
  classifiedBy: "rules",
  from: "Acme Music",
  fromAddress: "billing@example.com",
  subject: "Your plan renews soon",
  snippet: "",
  receivedAt: new Date().toISOString(),
  url: "https://mail.example.com",
  ...over,
});
const navigate = vi.fn();
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <NoteNavigateContext.Provider value={navigate}>
          <MailPage />
        </NoteNavigateContext.Provider>
      </TooltipProvider>
    </QueryClientProvider>,
  );

const realMatch = window.matchMedia;
const card = (id: string) => within(document.querySelector<HTMLElement>(`[data-card="${id}"]`)!);
const place = (id: string, w: number, h: number) => act(() => cardLayouts.place("mail", { [id]: { x: 0, y: 40, w, h } }));

afterEach(() => {
  window.matchMedia = realMatch;
});

beforeEach(() => {
  window.matchMedia = ((query: string) => ({ ...realMatch(query), matches: true })) as typeof window.matchMedia;
  localStorage.clear();
  cardLayouts._reset();
  vi.clearAllMocks();
  h.notes = undefined;
  h.items = [mail({ subscription: { kind: "renewal", service: "Acme Music", price: "$9.99", period: "month", date: "2099-01-05" } })];
});

describe("The Courier", () => {
  it("brings back a hidden subscriptions card for a subscription asked for from elsewhere", () => {
    cardLayouts.hide("mail", "subscriptions", arrange(cardLayouts.get("mail"), PINNED));
    show();
    expect(document.querySelector('[data-card="subscriptions"]')).toBeNull();
    const id = "mail:acme music";
    act(() => appUi.setOpenItem({ kind: "subscription", id, title: "Acme Music" }));
    expect(document.querySelector('[data-card="subscriptions"]')).not.toBeNull();
    expect(document.querySelector(`[data-item="subscription:${id}"]`)).not.toBeNull();
    expect(appUi.getState().openItem).toBeNull();
  });

  it("shows subscriptions instead of job applications, with all mail above the detail cards", () => {
    show();
    expect(screen.queryByText(/applications/i)).toBeNull();
    expect(screen.getByText("Renews Jan 5, 2099")).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 2 }).map((e) => e.textContent)).toEqual(["At a glance", "All mail", "Bills & payments", "Subscriptions", "Orders & deliveries", "Security alerts", "Accounts"]);
    expect(screen.getByRole("button", { name: /Connect Outlook/ })).toBeTruthy();
  });

  it("logs a renewal in The Vault and hides a wrong one", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: /Acme Music/, expanded: false }));
    fireEvent.click(screen.getByRole("button", { name: "Log in The Vault" }));
    await waitFor(() => expect(h.add).toHaveBeenCalledWith(expect.objectContaining({ name: "Acme Music", amount: 9.99, type: "expense", sourceId: expect.stringMatching(/^paid:v2:acmemusic:[^:]+:999:-:renewal:.+:2099-01-05:m1$/) })));
    fireEvent.click(screen.getByRole("button", { name: "Not a subscription" }));
    expect(h.change).toHaveBeenCalledWith({ key: "acme music", action: "hide" }, expect.anything());
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(h.change).toHaveBeenCalledWith({ key: "acme music", action: "remove" }, expect.anything());
  });

  it("still shows a subscription whose mail is gone", () => {
    h.items = [];
    h.notes = [mail({ kept: true, subject: "Acme Docs", subscription: { kind: "renewal", service: "Acme Docs", period: "year", date: "2099-03-01" } })];
    show();
    expect(card("subscriptions").getByText("Acme Docs")).toBeTruthy();
    expect(screen.getByText("Renews Mar 1, 2099")).toBeTruthy();
    expect(screen.getByText(/Last email/)).toBeTruthy();
  });

  it("takes a search from elsewhere and scrolls to it", async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    appUi.setMailSearch("nothing here");
    show();
    expect(await screen.findByDisplayValue("nothing here")).toBeTruthy();
    expect(scroll).toHaveBeenCalled();
    expect(await screen.findByText("No emails match your search.")).toBeTruthy();
  });

  it("opens The Voyage from a follow-up reminder", () => {
    h.items = [mail({ category: "job", company: "Acme", jobStatus: "applied", receivedAt: new Date(Date.now() - 9 * 86_400_000).toISOString() })];
    show();
    const [title, options] = h.toast.mock.calls[0];
    expect(title).toBe("Follow up with Acme");
    options.action.onClick();
    expect(navigate).toHaveBeenCalledWith("jobs");
  });

  it("places every card by default without overlap", () => {
    const placed = arrange({ cards: {}, hidden: [], settings: {} }, PINNED);
    const rects = Object.values(placed);
    expect(Object.keys(placed)).toEqual(["headlines", "all-mail", "bills", "subscriptions", "orders", "security", "accounts"]);
    expect(rects.some((a, i) => rects.slice(i + 1).some((b) => overlaps(a, b)))).toBe(false);
    expect(Math.max(...rects.map((r) => r.y + r.h))).toBe(7);
  });

  it("shows the number and next rows small, and the rows with their actions large", () => {
    show();
    place("subscriptions", 1, 1);
    expect(card("subscriptions").getByText("subscription")).toBeTruthy();
    expect(card("subscriptions").queryByRole("button", { name: /Acme Music/ })).toBeNull();
    place("subscriptions", 3, 3);
    expect(card("subscriptions").getByRole("button", { name: /Acme Music/ })).toBeTruthy();
  });

  it("keeps the search through a resize, a move and hiding, and brings the card back for a search from elsewhere", async () => {
    show();
    const box = () => screen.getByRole("searchbox", { name: "Search mail" });
    fireEvent.change(box(), { target: { value: "acme" } });
    const before = box();
    place("all-mail", 1, 4);
    expect(box()).toBe(before);
    act(() => cardLayouts.hide("mail", "all-mail", arrange(cardLayouts.get("mail"), PINNED)));
    expect(screen.queryByRole("searchbox")).toBeNull();
    act(() => cardLayouts.show("mail", "all-mail", arrange(cardLayouts.get("mail"), PINNED)));
    expect(box()).toHaveValue("acme");
    act(() => cardLayouts.hide("mail", "all-mail", arrange(cardLayouts.get("mail"), PINNED)));
    act(() => appUi.setMailSearch("from elsewhere"));
    expect(await screen.findByDisplayValue("from elsewhere")).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(layoutKey("mail"))!).hidden).toEqual([]);
  });

  it("fills a pinned subscriptions card without the page", async () => {
    const pinned = PINNED.find((c) => c.id === "subscriptions")!;
    render(
      <TooltipProvider>
        <Suspense fallback="loading">{pinned.render({ w: 1, h: 2, settings: { within: "0", items: 20 } })}</Suspense>
      </TooltipProvider>,
    );
    expect(await screen.findByText("Renews Jan 5, 2099")).toBeTruthy();
    expect(screen.getByText("Acme Music").closest("[data-private]")).toBeTruthy();
  });
});
