import type { HoldingStyle, MissedKind, TradeEventDay, TradeGrade, TradeJournal } from "@/lib/trades/trades";

export const MISSED_KIND_LABEL: Record<MissedKind, string> = { skipped: "Valid signal skipped", gut: "Gut call not taken" };

const numText = (n: number | undefined) => (n === undefined ? "" : String(n));
const text = (s: string) => s.trim() || undefined;
const optNum = (s: string) => (s.trim() === "" || !Number.isFinite(Number(s)) ? undefined : Number(s));

export interface JournalDraft {
  thesis: string;
  target: string;
  stop: string;
  review: string;
  followed: boolean;
  followedSet: boolean;
  grade?: TradeGrade;
  tags: string[];
  plannedEntry: string;
  mae: string;
  mfe: string;
  eventDay: "" | TradeEventDay;
  setup: string;
  style: "" | HoldingStyle;
  aiFeedback?: string;
  aiFeedbackAt?: string;
}

export const journalDraft = (j?: Omit<TradeJournal, "updatedAt">): JournalDraft => ({
  thesis: j?.thesis ?? "",
  target: numText(j?.target),
  stop: numText(j?.stop),
  review: j?.review ?? "",
  followed: j?.followedRules ?? false,
  followedSet: j?.followedRules !== undefined,
  grade: j?.grade,
  tags: j?.tags ?? [],
  plannedEntry: numText(j?.plannedEntry),
  mae: numText(j?.mae),
  mfe: numText(j?.mfe),
  eventDay: j?.eventDay ?? "",
  setup: j?.setup ?? "",
  style: j?.style ?? "",
  aiFeedback: j?.aiFeedback,
  aiFeedbackAt: j?.aiFeedbackAt,
});

export const draftJournal = (d: JournalDraft): Omit<TradeJournal, "updatedAt"> => ({
  thesis: text(d.thesis),
  target: optNum(d.target),
  stop: optNum(d.stop),
  review: text(d.review),
  followedRules: d.followedSet ? d.followed : undefined,
  grade: d.grade,
  tags: d.tags,
  plannedEntry: optNum(d.plannedEntry),
  mae: optNum(d.mae),
  mfe: optNum(d.mfe),
  eventDay: d.eventDay || undefined,
  setup: text(d.setup),
  style: d.style || undefined,
  aiFeedback: d.aiFeedback || undefined,
  aiFeedbackAt: d.aiFeedback ? d.aiFeedbackAt : undefined,
});
