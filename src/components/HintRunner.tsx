import { useEffect, useMemo, useRef, useState } from "react";
import { useTasks, useTransactions } from "@/contexts/AppContext";
import { useFinanceQuery } from "@/hooks/useFinance";
import { ALL_CALENDARS } from "@/hooks/useGoogleCalendar";
import { mergeEvents, useCachedCalendar, useCachedDigest, useVaultItems } from "@/hooks/useItems";
import { useToday } from "@/hooks/useToday";
import { useVaultNotes } from "@/hooks/useVault";
import { useAppActivity } from "@/lib/app/appActivity";
import { findHints, NO_HINTS, pickHints, type ExamDue, type Hint } from "@/lib/items/hints";
import { hintStore, useDismissedHints, useHintSettings } from "@/lib/items/hintStore";
import { useInstalledModules } from "@/lib/settings/installedModules";
import { addDays } from "@/lib/utils";
import { useWishlist } from "@/modules/financials/wishlist/store";
import { useObservatorySettings } from "@/modules/observatory/settings";
import { readCard } from "@/modules/observatory/srs";
import { coursesIn, useProgress } from "@/modules/observatory/useObservatory";

const EVERY_NOTE = { limit: 100_000 };
const EXAM_DAYS = 14;
const SETTLE_MS = 300;

function Runner() {
  const today = useToday();
  const { off } = useHintSettings();
  const dismissed = useDismissedHints();
  const { uninstalled } = useInstalledModules();
  const tasks = useTasks();
  const transactions = useTransactions();
  const ranges = useCachedCalendar();
  const digest = useCachedDigest();
  const wishes = useWishlist().items;
  const recurring = useFinanceQuery(false).data?.recurring;
  const { found: vault } = useVaultItems(false);
  const notes = useVaultNotes(EVERY_NOTE, false).data?.notes;
  const { folder } = useObservatorySettings();

  const events = useMemo(() => mergeEvents(ranges), [ranges]);
  const studying = !off.includes("exam-review") && !uninstalled.includes("observatory");
  const exams = useMemo(() => {
    if (!notes || !studying) return [];
    const until = addDays(today, EXAM_DAYS);
    const soon = new Set(events.filter((e) => e.startDate >= today && e.startDate <= until).map((e) => e.id));
    return coursesIn(notes, folder)
      .filter(({ course }) => !course.archived)
      .flatMap(({ course }) => course.exams.flatMap((x) => (x.event_id && !x.done && soon.has(x.event_id) ? [{ code: course.code, name: x.name, eventId: x.event_id }] : [])));
  }, [notes, studying, folder, events, today]);
  const codes = useMemo(() => [...new Set(exams.map((x) => x.code))], [exams]);
  const { progress } = useProgress(codes);

  const { visible } = useAppActivity();
  const [hints, setHints] = useState<Hint[]>([]);
  const done = useRef<unknown>(null);
  const find = useMemo(() => () => {
    const byId = new Map(events.map((e) => [e.id, e]));
    const due = exams.map((x): ExamDue => {
      const cards = progress[x.code];
      const before = byId.get(x.eventId)?.startISO ?? "";
      const at = Date.parse(before);
      return { ...x, due: cards && !Number.isNaN(at) ? Object.keys(cards.cards).filter((key) => Date.parse(readCard(cards, key)?.dueAt ?? "") < at).length : 0 };
    });
    const covered = (day: string) => {
      const start = new Date(`${day}T00:00:00`).getTime();
      return ranges.some((r) => r.params.calendarId === ALL_CALENDARS && Date.parse(r.params.timeMin) <= start && Date.parse(r.params.timeMax) >= start + 86_400_000);
    };
    return findHints(
      { now: new Date(), tasks, transactions, events, covered, jobs: vault?.jobList ?? [], mail: digest?.items ?? [], wishes, recurring: recurring ?? [], exams: due },
      (kind) => !off.includes(kind),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today, tasks, transactions, events, ranges, vault, digest, wishes, recurring, exams, progress, off]);
  useEffect(() => {
    if (!visible || done.current === find) return;
    const timer = window.setTimeout(() => {
      done.current = find;
      setHints(find());
    }, SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [find, visible]);
  const index = useMemo(() => pickHints(hints, dismissed), [hints, dismissed]);

  useEffect(() => hintStore.publish(index), [index]);
  useEffect(() => () => hintStore.publish(NO_HINTS), []);
  return null;
}

export default function HintRunner() {
  return useHintSettings().on ? <Runner /> : null;
}
