import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { isItemKind, itemKey, noteRef, toRef, type ItemKind, type ItemRef } from "@/lib/items/items";
import { db } from "@/lib/data/localDb";
import { undoToast } from "@/lib/app/undo";

export interface ItemLink {
  key: string;
  row: { kind: string; itemId: string };
  a: ItemRef;
  b: ItemRef;
}

export interface RelatedLink {
  link: ItemLink;
  other: ItemRef;
}

export const ITEM_LINKS_KEY = ["item-links"];
const PAIR = "pair";
const WITH_NOTE: ReadonlySet<ItemKind> = new Set(["event", "transaction", "trade", "mail"]);

const rowKey = (kind: string, itemId: string) => `${kind}|${itemId}`;
const pairId = (a: ItemRef, b: ItemRef) => JSON.stringify([itemKey(a), itemKey(b)].sort());

function readRef(value: unknown): ItemRef | null {
  const v = value as Partial<ItemRef> | null;
  if (!v || typeof v !== "object" || !isItemKind(v.kind) || typeof v.id !== "string" || !v.id) return null;
  return toRef({ kind: v.kind, id: v.id, title: typeof v.title === "string" ? v.title : "", meta: v.meta });
}

export function readLink(r: Record<string, unknown>): ItemLink | null {
  const kind = String(r.kind);
  const itemId = String(r.item_id);
  const meta = (r.meta as Record<string, unknown> | null) ?? {};
  const base = { key: rowKey(kind, itemId), row: { kind, itemId } };
  if (kind === PAIR) {
    const a = readRef(meta.a);
    const b = readRef(meta.b);
    return a && b && { ...base, a, b };
  }
  if (!isItemKind(kind) || !r.note_path) return null;
  return { ...base, a: toRef({ kind, id: itemId, title: String(r.title ?? ""), meta: meta as Record<string, string> }), b: noteRef(String(r.note_path)) };
}

function toRow({ row, a, b }: ItemLink) {
  return row.kind === PAIR
    ? { kind: PAIR, item_id: row.itemId, title: "", note_path: "", meta: { a: toRef(a), b: toRef(b) } }
    : { kind: row.kind, item_id: row.itemId, title: a.title, note_path: b.id, meta: a.meta ?? {} };
}

export function makeLink(one: ItemRef, two: ItemRef, links: ItemLink[]): ItemLink {
  const [a, b] = one.kind === "note" ? [two, one] : [one, two];
  const plain = { kind: a.kind, itemId: a.id };
  const free = WITH_NOTE.has(a.kind) && b.kind === "note" && !links.some((l) => l.key === rowKey(plain.kind, plain.itemId));
  const row = free ? plain : { kind: PAIR, itemId: pairId(a, b) };
  return { key: rowKey(row.kind, row.itemId), row, a: toRef(a), b: toRef(b) };
}

function asPair({ a, b }: ItemLink): ItemLink {
  const row = { kind: PAIR, itemId: pairId(a, b) };
  return { key: rowKey(row.kind, row.itemId), row, a, b };
}

async function isTaken({ row, b }: ItemLink) {
  if (row.kind === PAIR) return false;
  const { data, error } = await db.from("links").select("note_path").eq("kind", row.kind).eq("item_id", row.itemId);
  return !!error || (data ?? []).some((r: Record<string, unknown>) => !!r.note_path && r.note_path !== b.id);
}

const indexes = new WeakMap<ItemLink[], Map<string, RelatedLink[]>>();

export function linkIndex(links: ItemLink[]): Map<string, RelatedLink[]> {
  const known = indexes.get(links);
  if (known) return known;
  const index = new Map<string, RelatedLink[]>();
  const put = (from: ItemRef, link: ItemLink, other: ItemRef) => {
    const key = itemKey(from);
    const list = index.get(key);
    if (list) list.push({ link, other });
    else index.set(key, [{ link, other }]);
  };
  for (const link of links) {
    put(link.a, link, link.b);
    put(link.b, link, link.a);
  }
  indexes.set(links, index);
  return index;
}

async function fetchLinks(): Promise<ItemLink[]> {
  const { data, error } = await db.from("links").select("kind, item_id, title, note_path, meta");
  if (error) throw new Error(error.message);
  return (data ?? []).flatMap((r: Record<string, unknown>) => readLink(r) ?? []);
}

const linksQuery = { queryKey: ITEM_LINKS_KEY, queryFn: fetchLinks, staleTime: 5 * 60 * 1000 };
const NONE: RelatedLink[] = [];

export function useRelated(item: Pick<ItemRef, "kind" | "id">) {
  const key = itemKey(item);
  const select = useCallback((links: ItemLink[]) => linkIndex(links).get(key) ?? NONE, [key]);
  const { data, isLoading, isError, refetch } = useQuery({ ...linksQuery, select });
  return { links: data ?? NONE, loading: isLoading, failed: isError && !data, retry: refetch };
}

export function useLinkActions() {
  const queryClient = useQueryClient();

  const change = useCallback(
    async (edit: (links: ItemLink[]) => ItemLink[], revert: (links: ItemLink[]) => ItemLink[], write: () => PromiseLike<{ error: { message: string } | null }>, failed: string) => {
      const before = queryClient.getQueryData<ItemLink[]>(ITEM_LINKS_KEY) ?? [];
      queryClient.setQueryData<ItemLink[]>(ITEM_LINKS_KEY, edit(before));
      const { error } = await write();
      if (!error) return true;
      toast.error(failed, { description: error.message });
      queryClient.setQueryData<ItemLink[]>(ITEM_LINKS_KEY, (now) => now && revert(now));
      void queryClient.invalidateQueries({ queryKey: ITEM_LINKS_KEY });
      return false;
    },
    [queryClient],
  );

  const put = useCallback(
    async (wanted: ItemLink) => {
      const link = (await isTaken(wanted)) ? asPair(wanted) : wanted;
      return change(
        (links) => [...links.filter((l) => l.key !== link.key), link],
        (links) => links.filter((l) => l.key !== link.key),
        () => db.from("links").upsert(toRow(link), { onConflict: "kind,item_id" }),
        "Could not save the link",
      );
    },
    [change],
  );

  const add = useCallback(
    async (one: ItemRef, two: ItemRef) => {
      if (itemKey(one) === itemKey(two)) return false;
      let links: ItemLink[];
      try {
        links = await queryClient.ensureQueryData(linksQuery);
      } catch (err) {
        toast.error("Could not save the link", { description: err instanceof Error ? err.message : undefined });
        return false;
      }
      if (linkIndex(links).get(itemKey(one))?.some((r) => itemKey(r.other) === itemKey(two))) return true;
      return put(makeLink(one, two, links));
    },
    [queryClient, put],
  );

  const remove = useCallback(
    async (link: ItemLink) => {
      const done = await change(
        (links) => links.filter((l) => l.key !== link.key),
        (links) => [...links.filter((l) => l.key !== link.key), link],
        () => {
          const row = db.from("links").delete().eq("kind", link.row.kind).eq("item_id", link.row.itemId);
          return link.row.kind === PAIR ? row : row.eq("note_path", link.b.id);
        },
        "Could not remove the link",
      );
      if (!done) return;
      undoToast("Link removed", () => void put(link));
      if (link.row.kind !== PAIR) void queryClient.invalidateQueries({ queryKey: ITEM_LINKS_KEY });
    },
    [change, put, queryClient],
  );

  return { add, remove };
}
