import { useState } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Task, Transaction } from "@/contexts/AppContext";
import { appUi } from "@/lib/app/appUi";

vi.mock("@/lib/motion/viewLoader", () => {
  const Form = ({ name }: { name?: string }) => {
    const [kept] = useState(name ?? "empty");
    return <p>{kept}</p>;
  };
  return {
    LazyTaskForm: ({ editingTask }: { editingTask: Task | null }) => <Form name={editingTask?.name} />,
    LazyTransactionDrawer: ({ editingTransaction }: { editingTransaction: Transaction | null }) => <Form name={editingTransaction?.name} />,
  };
});

import { TaskFormOverlay, TransactionFormOverlay } from "./FormOverlays";

const task = (id: string) => ({ id, name: `Task ${id}` }) as Task;
const transaction = (id: string) => ({ id, name: `Payment ${id}` }) as Transaction;

afterEach(() => {
  act(() => {
    appUi.setShowTaskForm(false);
    appUi.setEditingTask(null);
    appUi.setShowTransactionForm(false);
    appUi.setEditingTransaction(null);
  });
});

describe("the forms over every page", () => {
  it("start again for another task, and for a new one", async () => {
    render(<TaskFormOverlay />);
    act(() => {
      appUi.setEditingTask(task("a"));
      appUi.setShowTaskForm(true);
    });
    expect(screen.getByText("Task a")).toBeInTheDocument();
    act(() => appUi.setEditingTask(task("b")));
    expect(await screen.findByText("Task b")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Task a")).toBeNull());
    act(() => appUi.setEditingTask(null));
    expect(await screen.findByText("empty")).toBeInTheDocument();
  });

  it("start again for another transaction", async () => {
    render(<TransactionFormOverlay />);
    act(() => {
      appUi.setEditingTransaction(transaction("a"));
      appUi.setShowTransactionForm(true);
    });
    act(() => appUi.setEditingTransaction(transaction("b")));
    expect(await screen.findByText("Payment b")).toBeInTheDocument();
    expect(screen.queryByText("Payment a")).toBeNull();
  });
});
