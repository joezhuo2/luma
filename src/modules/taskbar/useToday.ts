import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAppActions, useAppLoading, useFinancialCategories, useTaskCategories, useTasks, useTransactions } from "@/contexts/AppContext";
import { useAtmosphere } from "@/lib/weather/atmosphereStore";
import { FINANCE_QUERY_KEY, type FinanceData } from "@/hooks/useFinance";
import { calendarEventsQuery, calendarWasConnected, useCalendarStatus, type CalendarEvent } from "@/hooks/useGoogleCalendar";
import { useHabitActions, useHabitsData } from "@/hooks/useHabits";
import { useMailDigest, useMailStatus } from "@/hooks/useMail";
import { useTrades } from "@/hooks/useTrades";
import { pickedCalendarId } from "@/hooks/useTodayCapacity";
import { createVaultNote, fetchRawNote, saveVaultNote, useVaultNotes, useVaultStatus, vaultErrorCode } from "@/hooks/useVault";
import { useWeather, weatherAlerts } from "@/hooks/useWeather";
import { appUi } from "@/lib/app/appUi";
import { openEvent, openTask } from "@/lib/items/openItem";
import { capacityWindow, useCapacitySettings } from "@/lib/settings/capacitySettings";
import { dailyNotePath, mergeToday, parseToday, pickDailyFolder, toMood } from "@/lib/obsidian/dailyNote";
import { fetchInbox, fetchRepos } from "@/lib/search/github";
import { isActiveOn } from "@/lib/orbit/habits";
import { installedModuleList, installedModules, useInstalledModules } from "@/lib/settings/installedModules";
import { useReadAt } from "@/lib/trades/ledgerRead";
import { useLedgerSettings } from "@/lib/settings/ledgerSettings";
import { db } from "@/lib/data/localDb";
import { mailWasConnected } from "@/lib/mail/mail";
import { useMailReadAt } from "@/lib/mail/mailRead";
import { isDesktop, usesSidecar } from "@/lib/native/platform";
import { quickTask } from "@/lib/search/quickCommand";
import { readDrafts, writeDraft } from "@/lib/orbit/todayDraft";
import { toLocalDateStr } from "@/lib/utils";
import { listNotesNative } from "@/lib/native/vaultNative";
import { isModuleId, moduleById, type TabId } from "@/modules/registry";
import { courseFromData, coursePath, emptyProgress, validName } from "@/modules/observatory/model";
import { buildQueue } from "@/modules/observatory/queue";
import { useObservatorySettings } from "@/modules/observatory/settings";
import { recordReview, type Grade } from "@/modules/observatory/srs";
import { useCoursesTopics, useProgress, useTopicBodies } from "@/modules/observatory/useObservatory";
import { visibleTabIds } from "@/components/layout/Navigation";
import { hourLater, readTyped } from "./when";
import { useUsdCad } from "@/lib/finance/fx";
import { useVaultSettings } from "@/lib/settings/vaultSettings";
import { dueTasks, eventRange, eventsPart, gapPart, githubPart, ledgerPart, LIMITS, mailPart, moneyPart, nextTasks, orbitPart, pagesPart, parseQuizId, quizId, tasksPart, weatherPart } from "./today";
import type { ReviewGrade, Today, TodayAction, TodayStudy } from "./todayTypes";
import { errorText } from "@/lib/values";

const OFF: Today = { at: 0, weather: null, github: null, events: [], orbit: null, ledger: null, mail: [], money: null, study: null, gap: null, tasks: null, packages: [], pages: [], repos: [] };
const ALL_NOTES = { limit: 10000 };
const GRADES: Record<ReviewGrade, Grade> = { again: 1, hard: 2, good: 3, easy: 4 };

export function useMinute(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, [on]);
  return now;
}

function useStudy(on: boolean, notes: { path: string; frontmatter: Record<string, unknown> }[] | undefined, now: number): TodayStudy | null {
  const { folder, newPerDay } = useObservatorySettings();
  const live = useMemo(
    () =>
      on
        ? (notes ?? []).flatMap((n) => {
            if (!n.path.startsWith(`${folder}/`) || !n.path.endsWith("/_course.md")) return [];
            const course = courseFromData(n.frontmatter);
            return !course.archived && validName(course.code) && n.path === coursePath(folder, course.code) ? [course] : [];
          })
        : [],
    [on, notes, folder],
  );
  const codes = useMemo(() => live.map((c) => c.code), [live]);
  const { topics: listed, loading: loadingTopics } = useCoursesTopics(codes);
  const { topics, loading: loadingBodies } = useTopicBodies(listed);
  const { progress, loading: loadingProgress } = useProgress(codes);
  const loading = loadingTopics || loadingBodies || loadingProgress;
  const hour = Math.floor(now / 3_600_000);

  return useMemo(() => {
    if (!live.length || loading) return null;
    const at = new Date(hour * 3_600_000);
    const queue = buildQueue(live.map((course) => ({ course, topics: topics.filter((t) => t.course === course.code), progress: progress[course.code] ?? emptyProgress() })), { newPerDay, now: at });
    const today = toLocalDateStr(at);
    const exam = live
      .flatMap((c) => c.exams.filter((e) => !e.done && e.date && e.date >= today).map((e) => ({ name: `${c.code} ${e.name}`, date: e.date! })))
      .sort((a, b) => a.date.localeCompare(b.date))[0];
    const next = queue.find((i) => i.question.type === "card" || i.question.type === "worked");
    return {
      exam: exam ? { name: exam.name, at: new Date(`${exam.date}T12:00:00`).getTime() } : null,
      due: queue.length,
      quiz: next ? { id: quizId(next.course, next.topic.slug, next.question.id, next.deadline), front: next.question.prompt, back: next.question.answer } : null,
    };
  }, [live, loading, topics, progress, newPerDay, hour]);
}

export function useToday(on: boolean): Today {
  const now = useMinute(on);
  const today = toLocalDateStr(new Date(now));
  const { uninstalled } = useInstalledModules();
  const has = useCallback((id: TabId) => on && !uninstalled.includes(id), [on, uninstalled]);

  const allTasks = useTasks();
  const transactions = useTransactions();
  const categories = useFinancialCategories();

  const { cityId } = useAtmosphere();
  const weather = useWeather(cityId).data;

  const github = useQuery({ queryKey: ["github-inbox"], queryFn: fetchInbox, staleTime: 60_000, retry: false, enabled: on && isDesktop() });

  const repos = useQuery({ queryKey: ["github-repos"], queryFn: fetchRepos, staleTime: 3_600_000, retry: false, enabled: on && isDesktop() }).data;

  const calendarOn = has("calendar");
  const status = useCalendarStatus(calendarOn && (!usesSidecar() || calendarWasConnected()));
  const connected = calendarOn && status.data?.connected === true;
  const month = today.slice(0, 7);
  const range = useMemo(() => {
    const { from, to } = eventRange(new Date(`${month}-15T12:00:00`).getTime());
    return { calendarId: pickedCalendarId(), timeMin: from.toISOString(), timeMax: to.toISOString() };
  }, [month]);
  const calendar = useQuery({ ...calendarEventsQuery(range), enabled: connected });

  const orbitOn = has("orbit");
  const habits = useHabitsData().data;

  const vault = useVaultStatus().data;
  const vaultReady = !!vault?.path && vault.available;
  const archiveOn = has("archive");
  const studyOn = has("observatory");
  const notes = useVaultNotes(ALL_NOTES, (archiveOn || orbitOn || studyOn) && vaultReady).data?.notes;

  const dailyFolder = useMemo(() => (notes ? pickDailyFolder(notes.map((n) => n.path)) : null), [notes]);
  const dailyPath = dailyFolder === null ? null : dailyNotePath(dailyFolder, today);
  const hasDaily = !!notes?.some((n) => n.path === dailyPath);
  const daily = useQuery({
    queryKey: ["vault", "taskbar-daily", dailyPath],
    queryFn: () => fetchRawNote(dailyPath!),
    enabled: orbitOn && hasDaily,
    staleTime: 30_000,
  });
  const mood = hasDaily && daily.data ? parseToday(daily.data.content).mood : null;

  const trades = useTrades(has("trades") && (!usesSidecar() || mailWasConnected())).data;
  const ledger = useLedgerSettings();
  const readAt = useReadAt();
  const mailReadAt = useMailReadAt();

  const mailOn = has("mail");
  const mailStatus = useMailStatus(mailOn && (!usesSidecar() || mailWasConnected()));
  const digest = useMailDigest(mailOn ? mailStatus.data?.accounts : undefined).data;

  const queryClient = useQueryClient();
  const subscribe = useCallback((changed: () => void) => queryClient.getQueryCache().subscribe(changed), [queryClient]);
  const finance = useSyncExternalStore(subscribe, () => queryClient.getQueryData<FinanceData>(FINANCE_QUERY_KEY));
  const settings = useCapacitySettings();
  const { cardPeriod } = useVaultSettings();
  const cadPerUsd = useUsdCad();
  const study = useStudy(studyOn && vaultReady, notes, now);

  const tasks = has("tasks") ? allTasks : undefined;
  const events: CalendarEvent[] | undefined = calendarOn ? calendar.data?.events : undefined;
  const loadingEvents = connected && !calendar.data;

  const weatherData = useMemo(
    () => (weather ? weatherPart(weather, weatherAlerts(weather, today)[0]?.title ?? null, now) : null),
    [weather, today, now],
  );

  const built = useMemo<Omit<Today, "at"> | null>(
    () =>
      on
        ? {
            weather: has("weather") ? weatherData : null,
            github: github.data && isDesktop() ? githubPart(github.data) : null,
            events: eventsPart(events ?? [], tasks ?? [], now),
            orbit: orbitOn && habits ? orbitPart(habits.habits.filter((h) => isActiveOn(h, today)), habits.checks, mood, today) : null,
            ledger: has("trades") && trades ? ledgerPart(trades.events, trades.fx, now, ledger, readAt) : null,
            mail: mailOn && digest ? mailPart(digest.items, now, mailReadAt) : [],
            money: has("financials") && finance ? moneyPart(finance.accounts, transactions, categories, now, { period: cardPeriod, cadPerUsd }) : null,
            study,
            gap: (calendarOn || tasks) && !loadingEvents ? gapPart(events ?? [], tasks ?? [], capacityWindow(settings), now) : null,
            tasks: tasks ? tasksPart(tasks, now) : null,
            packages: installedModuleList().map((m) => m.id),
            pages: pagesPart(
              visibleTabIds().map((id) => ({ id, label: moduleById[id].label })),
              tasks ?? [],
              archiveOn && notes ? notes : [],
            ),
            repos: repos?.slice(0, LIMITS.repos) ?? [],
          }
        : null,
    [on, has, now, today, weatherData, github.data, repos, events, tasks, orbitOn, habits, mood, trades, ledger, readAt, mailReadAt, mailOn, digest, finance, transactions, categories, cardPeriod, cadPerUsd, study, calendarOn, loadingEvents, settings, archiveOn, notes],
  );

  const signature = useMemo(() => (built ? `${Math.floor(now / 3_600_000)}${JSON.stringify(built)}` : ""), [built, now]);
  const last = useRef<{ signature: string; value: Today }>({ signature: "", value: OFF });
  if (last.current.signature !== signature) {
    last.current = { signature, value: built ? { at: Date.now(), ...built } : OFF };
  }
  return last.current.value;
}

async function saveMood(value: number) {
  const mood = toMood(value);
  if (!mood) throw new Error("Pick a mood from 1 to 10");
  const day = toLocalDateStr();
  const paths = (await listNotesNative()).map((n) => n.path);
  const path = dailyNotePath(pickDailyFolder(paths), day);
  let existing: { content: string; mtime: number } | null = null;
  try {
    existing = await fetchRawNote(path);
  } catch (err) {
    if (vaultErrorCode(err) !== "not_found") throw err;
  }
  const content = mergeToday(existing?.content ?? null, { ...parseToday(existing?.content ?? ""), mood });
  if (existing) await saveVaultNote({ path, content, expectedMtime: existing.mtime });
  else await createVaultNote({ path, content, overwrite: false });
  const draft = readDrafts()[day];
  if (draft?.path === path) writeDraft(day, { path, entry: { ...draft.entry, mood } });
}

export function useTodayActions(): (action: TodayAction) => Promise<unknown> {
  const queryClient = useQueryClient();
  const { addTask, completeTask } = useAppActions();
  const tasks = useTasks();
  const taskCategories = useTaskCategories();
  const loading = useAppLoading();
  const habits = useHabitsData().data;
  const { setToday, setAmount } = useHabitActions();
  const { folder, retention } = useObservatorySettings();
  const habitTurn = useRef<Promise<void>>(Promise.resolve());

  const run = async (action: TodayAction): Promise<unknown> => {
    const add = async (name: string, day: string, extra: { notes?: string; startTime?: string; endTime?: string } = {}) => {
      if (!installedModules.isInstalled("tasks")) throw new Error("The Engine is not installed, so no task was added");
      if (!name) throw new Error("Type something first");
      if (loading) throw new Error("Luna is still loading. Try again in a moment");
      const id = await addTask({ ...quickTask(name, taskCategories[0]?.id ?? "", day), ...extra });
      if (!id) throw new Error("Luna could not save the task. Your text was not added");
      return id;
    };

    switch (action.type) {
      case "quick-add": {
        const { name, day, time } = readTyped(action.text, toLocalDateStr());
        const shown = action.day && /^\d{4}-\d{2}-\d{2}$/.test(action.day) ? action.day : toLocalDateStr();
        return add(name, day ?? shown, time ? { startTime: time, endTime: hourLater(time) } : {});
      }
      case "task":
        return add(action.title.trim(), toLocalDateStr(), action.notes ? { notes: action.notes } : {});
      case "task-done": {
        const today = toLocalDateStr();
        const task = [...dueTasks(tasks, today), ...nextTasks(tasks, today).map((n) => n.task)].find((t) => t.id === action.id);
        if (!task) throw new Error("That task is already done or gone");
        return completeTask(task);
      }
      case "mood":
        await saveMood(action.value);
        return queryClient.invalidateQueries({ queryKey: ["vault"] });
      case "habit": {
        const habit = habits?.habits.find((h) => h.id === action.id);
        if (!habit) throw new Error("That habit is not there any more");
        const save = async () => {
          if (habit.target) await setAmount(habit.id, action.done ? habit.target : 0);
          else await setToday(habit.id, action.done);
          const { data, error } = await db.from("habit_checks").select("amount").eq("habit_id", habit.id).eq("day", toLocalDateStr());
          if (error || !!data?.length !== action.done) throw new Error("Luna could not save the habit");
        };
        return (habitTurn.current = habitTurn.current.then(save, save));
      }
      case "review": {
        const quiz = parseQuizId(action.id);
        if (!quiz || !(action.grade in GRADES)) throw new Error("That review card is not there any more");
        await recordReview(folder, quiz.course, quiz.topic, quiz.question, GRADES[action.grade], { retention, deadline: quiz.deadline });
        return queryClient.invalidateQueries({ queryKey: ["vault"] });
      }
      case "open": {
        let tab: string;
        if (action.kind === "page") {
          tab = action.id;
        } else if (action.kind === "note") {
          tab = "archive";
          appUi.setSelectedNotePath(action.id);
        } else if (action.kind === "mail") {
          tab = "mail";
        } else if (action.kind === "task") {
          const task = tasks.find((t) => t.id === action.id.split(":")[0]);
          if (!task) throw new Error("That task is not there any more");
          tab = "tasks";
          openTask(task);
        } else {
          const event = queryClient
            .getQueriesData<{ events: CalendarEvent[] }>({ queryKey: ["gcal", "events"] })
            .flatMap(([, data]) => data?.events ?? [])
            .find((e) => e.id === action.id);
          if (!event) throw new Error("That event is not there any more");
          tab = "calendar";
          openEvent({ id: event.id, calendarId: event.calendarId, date: event.startDate });
        }
        if (!isModuleId(tab) || !installedModules.isInstalled(tab)) throw new Error("That page is not installed");
        const { emit } = await import("@tauri-apps/api/event");
        return emit("tab://open", tab);
      }
      default:
        throw new Error("Luna does not know that action");
    }
  };

  const latest = useRef(run);
  latest.current = run;
  return useCallback(
    (action: TodayAction) =>
      latest.current(action).catch((err: unknown) => {
        throw new Error(errorText(err) || "Luna could not do that");
      }),
    [],
  );
}
