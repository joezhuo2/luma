import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiRequest } from "@/lib/data/apiRequest";
import { itemKey, type ItemRef } from "@/lib/items/items";
import { linkIndex, makeLink, readLink, useLinkActions, useRelated } from "./useItemLinks";

vi.mock("@/lib/data/apiRequest", async (original) => ({ ...(await original<typeof import("@/lib/data/apiRequest")>()), apiRequest: vi.fn() }));
const undo = vi.hoisted(() => ({ last: null as null | (() => void) }));
vi.mock("@/lib/app/undo", () => ({ undoToast: (_: string, back: () => void) => void (undo.last = back) }));

const request = vi.mocked(apiRequest);
const sent = () => JSON.parse(String(request.mock.calls.at(-1)?.[1]?.body));

const mail: ItemRef = { kind: "mail", id: "m1", title: "Invoice", meta: { url: "https://mail.example/m1" } };
const note: ItemRef = { kind: "note", id: "Bills.md", title: "Bills" };
const task: ItemRef = { kind: "task", id: "t1", title: "Pay it" };
const job: ItemRef = { kind: "job", id: "Jobs/fern.md", title: "Fern" };
const OLD = { kind: "mail", item_id: "m1", title: "Invoice", note_path: "Bills.md", meta: { url: "https://mail.example/m1" } };

beforeEach(() => {
  undo.last = null;
});
afterEach(() => vi.clearAllMocks());

function mount(...items: ItemRef[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook(() => ({ related: items.map((i) => useRelated(i)), actions: useLinkActions() }), { wrapper }).result;
}

describe("item links", () => {
  it("shows an old note link from both sides", async () => {
    request.mockResolvedValue({ data: [OLD] });
    const result = mount(mail, note);
    await waitFor(() => expect(result.current.related[0].links).toHaveLength(1));
    expect(result.current.related[0].links[0].other).toMatchObject({ kind: "note", id: "Bills.md" });
    expect(result.current.related[1].links[0].other).toEqual(mail);
  });

  it("saves a pair once, shows it from both sides and removes it with Undo", async () => {
    request.mockResolvedValue({ data: [] });
    const result = mount(task, job);
    await waitFor(() => expect(result.current.related[0].loading).toBe(false));
    request.mockResolvedValue({ data: null });

    await act(async () => void (await result.current.actions.add(task, job)));
    expect(sent()).toMatchObject({ table: "links", op: "upsert", rows: [{ kind: "pair", note_path: "", meta: { a: task, b: job } }] });
    const saved = sent().rows[0];
    await waitFor(() => expect(result.current.related[1].links[0]?.other).toEqual(task));
    expect(result.current.related[0].links[0].other).toEqual(job);

    const calls = request.mock.calls.length;
    await act(async () => void (await result.current.actions.add(job, task)));
    expect(request.mock.calls).toHaveLength(calls);

    await act(() => result.current.actions.remove(result.current.related[0].links[0].link));
    expect(sent()).toMatchObject({ op: "delete", filters: [{ column: "kind", value: "pair" }, { column: "item_id", value: saved.item_id }] });
    await waitFor(() => expect(result.current.related[1].links).toEqual([]));

    await act(async () => undo.last?.());
    expect(sent()).toMatchObject({ op: "upsert", rows: [saved] });
    await waitFor(() => expect(result.current.related[1].links).toHaveLength(1));
  });

  it("puts the list back when a save fails", async () => {
    request.mockResolvedValue({ data: [OLD] });
    const result = mount(task, mail);
    await waitFor(() => expect(result.current.related[1].links).toHaveLength(1));
    request.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ data: [OLD] });
    await act(async () => void (await result.current.actions.add(task, job)));
    await waitFor(() => expect(result.current.related[0].links).toEqual([]));
    expect(result.current.related[1].links).toHaveLength(1);
  });

  it("keeps a first note another window saved, also after Undo", async () => {
    request.mockResolvedValue({ data: [] });
    const result = mount(mail);
    await waitFor(() => expect(result.current.related[0].loading).toBe(false));
    request.mockResolvedValue({ data: [OLD] });
    await act(async () => void (await result.current.actions.add(mail, { kind: "note", id: "Other.md", title: "Other" })));
    const saved = request.mock.calls.map((c) => JSON.parse(String(c[1]?.body))).filter((q) => q.op === "upsert");
    expect(saved).toHaveLength(1);
    expect(saved[0].rows[0].kind).toBe("pair");
  });

  it("removes only the note it shows, not one another window put in its place", async () => {
    request.mockResolvedValue({ data: [OLD] });
    const result = mount(mail);
    await waitFor(() => expect(result.current.related[0].links).toHaveLength(1));
    request.mockResolvedValue({ data: [{ ...OLD, note_path: "Other.md" }] });
    await act(() => result.current.actions.remove(result.current.related[0].links[0].link));
    const removed = request.mock.calls.map((c) => JSON.parse(String(c[1]?.body))).find((q) => q.op === "delete");
    expect(removed.filters).toContainEqual({ column: "note_path", op: "eq", value: "Bills.md" });
    await waitFor(() => expect(result.current.related[0].links[0]?.other.id).toBe("Other.md"));
  });

  it("drops a link that could not be saved while the list cannot be read either", async () => {
    request.mockResolvedValue({ data: [OLD] });
    const result = mount(task, mail);
    await waitFor(() => expect(result.current.related[1].links).toHaveLength(1));
    request.mockRejectedValue(new Error("offline"));
    await act(async () => void (await result.current.actions.add(task, job)));
    await waitFor(() => expect(result.current.related[0].links).toEqual([]));
    await act(async () => void (await result.current.actions.remove(result.current.related[1].links[0].link)));
    await waitFor(() => expect(result.current.related[1].links).toHaveLength(1));
  });

  it("keeps the first note of an item in the shape older versions read", () => {
    const first = makeLink(note, mail, []);
    expect(first.row).toEqual({ kind: "mail", itemId: "m1" });
    expect(makeLink(mail, { ...note, id: "Other.md" }, [first]).row.kind).toBe("pair");
    expect(makeLink(task, note, []).row.kind).toBe("pair");
    expect(makeLink(task, job, []).key).toBe(makeLink(job, task, []).key);
  });

  it("skips rows it cannot read", () => {
    expect(readLink({ kind: "pair", item_id: "x", meta: { a: task } })).toBeNull();
    expect(readLink({ kind: "pair", item_id: "x", meta: { a: task, b: { kind: "ship", id: "1" } } })).toBeNull();
    expect(readLink({ kind: "mail", item_id: "m1", note_path: "" })).toBeNull();
  });

  it("indexes a list of links once", () => {
    const links = Array.from({ length: 500 }, (_, i) => makeLink(task, { ...job, id: `Jobs/${i}.md` }, []));
    expect(linkIndex(links)).toBe(linkIndex(links));
    expect(linkIndex(links).get(itemKey(task))).toHaveLength(500);
  });
});
