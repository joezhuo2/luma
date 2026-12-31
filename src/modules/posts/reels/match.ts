import { filesOf, type Found } from "./files";
import type { SaidOnReel } from "./comments";
import { codeIn, EMPTY_REEL, isPost, reelAt, reelUrl, wordsIn, type Reel, type ReelFields } from "./model";

export interface SeenReel {
  id: string;
  code: string;
  post?: boolean | null;
  cover?: string | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  text?: string | null;
  seconds?: number | null;
  location?: string | null;
  with?: string[];
  ai?: boolean | null;
  said?: SaidOnReel[] | null;
}

const words = (text: string) => new Set(wordsIn(text).filter((w) => w.length > 2));

const shared = (a: Set<string>, b: Set<string>) => [...a].filter((w) => b.has(w)).length;

function bestCard(seen: SeenReel, open: Reel[], found: Found[]): Reel | null {
  const caption = (seen.text ?? "").toLowerCase();
  const said = words(caption);
  const fits = open.flatMap((reel) => {
    const files = filesOf(reel, found);
    const seconds = files?.seconds ?? reel.seconds;
    if (!reel.video || seconds === null || seen.seconds == null || Math.floor(seconds) !== Math.floor(seen.seconds)) return [];
    const same = reel.text && reel.text.trim().toLowerCase() === caption.trim();
    if (!same && ![reel.project, reel.keyword].some((w) => w && said.has(w.toLowerCase()))) return [];
    return [{ reel, score: same ? 1000 : shared(said, words([reel.text, reel.hook, files?.name, files?.text].filter(Boolean).join(" "))) }];
  });
  fits.sort((a, b) => b.score - a.score);
  return fits.length && (fits.length === 1 || fits[0].score > fits[1].score) ? fits[0].reel : null;
}

const numbersOf = (seen: SeenReel) => Object.fromEntries((["views", "likes", "comments"] as const).flatMap((k) => (seen[k] === null ? [] : [[k, seen[k]]]))) as Partial<ReelFields>;

const differs = (reel: Reel, fields: Partial<ReelFields>) => Object.entries(fields).some(([k, v]) => reel[k as keyof ReelFields] !== v);

export interface ReelPlan {
  edits: { reel: Reel; fields: Partial<ReelFields>; caption?: string }[];
  adds: { fields: ReelFields; caption: string }[];
}

function projectIn(caption: string, reels: Reel[], found: Found[]): string {
  const said = words(caption);
  const names = [...new Set([...reels, ...found].map((r) => r.project).filter(Boolean))].filter((p) => said.has(p.toLowerCase()));
  return names.length === 1 ? names[0] : "";
}

export function planReels(reels: Reel[], found: Found[], seen: SeenReel[], now: string, sure = true): ReelPlan {
  const plan: ReelPlan = { edits: [], adds: [] };
  const byCode = new Map(reels.flatMap((r) => (codeIn(r.url) ? [[codeIn(r.url), r] as const] : [])));
  const open = reels.filter((r) => !r.url && r.status !== "idea" && r.status !== "dropped");
  for (const s of seen) {
    const facts: Partial<ReelFields> = { ...numbersOf(s), ...(s.location && { location: s.location }), ...(s.with?.length && { collaborators: s.with.map((w) => `@${w.replace(/^@/, "")}`).join(", ") }), ...(s.ai && { ai_label: "On" }) };
    const known = byCode.get(s.code);
    const reel = known ?? (s.post ? null : bestCard(s, open, found));
    if (!reel) {
      const caption = (s.text ?? "").trim();
      const posted_at = reelAt(s.id);
      const unread = s.text == null && s.seconds == null;
      if (!s.post && (!sure || (unread && open.some((r) => r.video && r.date.slice(0, 10) <= posted_at.slice(0, 10))))) continue;
      plan.adds.push({ fields: { ...EMPTY_REEL, ...facts, project: projectIn(caption, reels, found), status: "posted", url: reelUrl(s.code, !!s.post), posted_at, seconds: s.seconds ?? null, read_at: now }, caption });
      continue;
    }
    if (!known) open.splice(open.indexOf(reel), 1);
    const fields: Partial<ReelFields> = { ...facts, ...(reel.status !== "dropped" && { status: "posted" as const }), url: known && (s.post == null || s.post === isPost(reel)) ? reel.url : reelUrl(s.code, !!s.post), posted_at: reel.posted_at || reelAt(s.id), seconds: (known ? reel.seconds : filesOf(reel, found)?.seconds) ?? reel.seconds ?? s.seconds ?? null };
    const caption = !reel.text && s.text ? s.text.trim() : undefined;
    if (differs(reel, fields) || caption) plan.edits.push({ reel, fields: { ...fields, read_at: now }, caption });
  }
  return plan;
}
