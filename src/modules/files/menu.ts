import groups from "./menu.json";

export interface MenuItem {
  id: string;
  on: boolean;
  letter: string;
}

export interface SavedMenu {
  order: string[];
  off: string[];
  letters: Record<string, string>;
}

const ITEMS = groups.flat();
const nameOf = new Map(ITEMS.map((i) => [i.id, i.name]));

export const menuName = (id: string) => nameOf.get(id) ?? id;
export const firstMenu = (): MenuItem[] => ITEMS.map((i) => ({ id: i.id, on: !i.off, letter: i.letter }));

const oneLetter = (v: unknown) => (typeof v === "string" && /^[a-z]$/i.test(v) ? v.toUpperCase() : "");
const known = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((id): id is string => nameOf.has(id)))] : []);
const isMap = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function readMenu(raw: unknown): MenuItem[] {
  const saved = isMap(raw) ? raw : {};
  const off = known(saved.off);
  const first = firstMenu();
  const list = known(saved.order).map((id) => ({
    id,
    on: !off.includes(id),
    letter: isMap(saved.letters) ? oneLetter(saved.letters[id]) : (first.find((i) => i.id === id)?.letter ?? ""),
  }));
  first.forEach((item, i) => {
    if (list.some((l) => l.id === item.id)) return;
    list.splice(i === 0 ? 0 : list.findIndex((l) => l.id === first[i - 1].id) + 1, 0, item);
  });
  const used = new Set<string>();
  return list.map((l) => {
    const letter = used.has(l.letter) ? "" : l.letter;
    if (letter) used.add(letter);
    return { ...l, letter };
  });
}

export const savedMenu = (list: MenuItem[]): SavedMenu => ({
  order: list.map((i) => i.id),
  off: list.filter((i) => !i.on).map((i) => i.id),
  letters: Object.fromEntries(list.filter((i) => i.letter).map((i) => [i.id, i.letter])),
});

export function moveItem(list: MenuItem[], id: string, by: number): MenuItem[] {
  const from = list.findIndex((i) => i.id === id);
  const to = Math.min(Math.max(from + by, 0), list.length - 1);
  const next = list.filter((i) => i.id !== id);
  next.splice(to, 0, list[from]);
  return next;
}

export function letterProblem(list: MenuItem[], id: string, letter: string): string | null {
  if (!letter) return null;
  if (!oneLetter(letter)) return "Use one letter from A to Z";
  const other = list.find((i) => i.id !== id && i.letter === letter.toUpperCase());
  return other ? `${letter.toUpperCase()} is the key of ${menuName(other.id)}` : null;
}
