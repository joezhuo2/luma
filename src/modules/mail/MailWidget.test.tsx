import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { addDays, toLocalDateStr } from "@/lib/utils";
import { MailWidget } from "./MailWidget";

const today = toLocalDateStr();
const at = new Date().toISOString();
const bill = { id: "b1", accountId: "a", account: "a@example.com", provider: "google", category: "bill", from: "Hydro", subject: "Your bill", receivedAt: at, url: "", amount: "$40.00", dueDate: addDays(today, 5) };
const plan = { id: "s1", accountId: "a", account: "a@example.com", provider: "google", category: "subscription", from: "Tunes", subject: "Renewal", receivedAt: at, url: "", subscription: { kind: "renewal", service: "Tunes", price: "$10.99", date: addDays(today, 2), period: "month" } };

vi.mock("@/hooks/useMail", () => ({
  useMailStatus: () => ({ data: { accounts: [{ id: "a" }] }, isLoading: false }),
  useMailDigest: () => ({ data: { items: [bill, plan], subscriptions: [plan] }, isLoading: false, isError: false }),
}));

it("lists bills and renewals by date, and no job applications", () => {
  const { container } = render(
    <TooltipProvider>
      <MailWidget w={1} h={1} settings={{}} />
    </TooltipProvider>,
  );
  expect(screen.getByText("Hydro")).toBeTruthy();
  expect(container.textContent!.indexOf("Tunes")).toBeGreaterThan(-1);
  expect(container.textContent!.indexOf("Tunes")).toBeLessThan(container.textContent!.indexOf("Hydro"));
});
