import { useCallback, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAppActions, useTaskCategories } from "@/contexts/AppContext";
import { HABITS_QUERY_KEY, fetchHabits, useHabitActions, type HabitsData } from "@/hooks/useHabits";
import { fetchVaultNotes } from "@/hooks/useVault";
import { askAi, parseJsonReply } from "@/lib/ai/ai";
import { assistantAi, type AssistantAi } from "@/lib/settings/assistantSettings";
import { captureInput, checkPlan, describeItem, MAX_CAPTURE, planByRules, type CaptureContext, type CaptureItem, type CapturePlan } from "@/lib/ai/capture";
import { isActiveOn } from "@/lib/orbit/habits";
import { installedModules } from "@/lib/settings/installedModules";
import { db } from "@/lib/data/localDb";
import { changeDay, changeNote, undoNoteChange } from "@/lib/notes/noteFiles";
import type { BoxLine } from "@/lib/ai/oneBox";
import { orbitStore } from "@/lib/orbit/orbitStore";
import { quickTask } from "@/lib/search/quickCommand";
import { toLocalDateStr } from "@/lib/utils";
import { editJob } from "@/modules/jobs/model";
import { hourLater } from "@/modules/taskbar/when";
import { errorText } from "@/lib/values";

export interface Captured {
  lines: BoxLine[];
  ask: string | null;
  rest: string;
  hint: string | null;
  undo: () => Promise<void>;
}

const clock = (now: Date) => `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

export function appendLog(raw: string, text: string, now: Date): string {
  const base = raw.replace(/\s*$/, "");
  const last = base.slice(base.lastIndexOf("\n") + 1);
  return `${base}${/^\s*- \*\*\d\d:\d\d\*\* /.test(last) ? "\n" : "\n\n"}- **${clock(now)}** ${text.replace(/\r?\n/g, "\n  ")}\n`;
}

const join = (a: string | undefined, b: string) => [a, b].filter(Boolean).join("; ");

async function readPlan(ai: AssistantAi | null, text: string, ctx: CaptureContext): Promise<CapturePlan & { hint: string | null }> {
  if (!ai) return { ...planByRules(text, ctx), hint: "Pick an AI in Settings, The assistant, for smarter filing" };
  try {
    const plan = checkPlan(parseJsonReply(await askAi(captureInput(ai, text, ctx))), ctx);
    if (plan.items.length || plan.ask) return { ...plan, items: plan.rest && !plan.ask ? [...plan.items, { kind: "note", text: plan.rest }] : plan.items, hint: null };
    return { items: [{ kind: "note", text }], ask: null, rest: "", hint: null };
  } catch (err) {
    return { ...planByRules(text, ctx), hint: `The AI did not answer, so this was filed by simple rules: ${errorText(err)}` };
  }
}

/** Files one entry: habits, mood, tasks, job notes and plain notes, all of which one undo takes back. */
export function useCapture(): (text: string, items?: CaptureItem[]) => Promise<Captured> {
  const queryClient = useQueryClient();
  const { addTask, deleteTask } = useAppActions();
  const categories = useTaskCategories();
  const { setToday, setAmount } = useHabitActions();
  const latest = useRef({ addTask, deleteTask, categories, setToday, setAmount });
  latest.current = { addTask, deleteTask, categories, setToday, setAmount };

  return useCallback(
    async (typed: string, picked?: CaptureItem[]) => {
      const text = typed.trim().slice(0, MAX_CAPTURE);
      if (!text) throw new Error("Type or say something first");
      const now = new Date();
      const today = toLocalDateStr(now);
      const has = installedModules.isInstalled;
      const { moodLabels, moodTags } = orbitStore.getState();
      const notes = await fetchVaultNotes().catch(() => null);
      const habits = has("orbit") ? await queryClient.fetchQuery<HabitsData>({ queryKey: HABITS_QUERY_KEY, queryFn: fetchHabits, staleTime: 5 * 60_000 }).catch(() => null) : null;
      const ctx: CaptureContext = {
        today,
        habits: (habits?.habits ?? []).filter((h) => isActiveOn(h, today)),
        moodLabels,
        moodTags: notes ? moodTags : [],
        jobs: (notes ?? []).flatMap((n) => (n.frontmatter?.type === "job" && typeof n.frontmatter.company === "string" ? [{ path: n.path, company: n.frontmatter.company }] : [])),
      };
      const plan = picked ? { items: picked, ask: null, rest: "", hint: null } : await readPlan(assistantAi("capture"), text, ctx);

      const undos: (() => Promise<unknown>)[] = [];
      const saved: CaptureItem[] = [];
      const failed: string[] = [];
      const attempt = async (items: CaptureItem[], work: () => Promise<() => Promise<unknown>>) => {
        try {
          undos.push(await work());
          saved.push(...items);
        } catch (err) {
          failed.push(`${items.map((i) => describeItem(i, ctx).text).join(", ")}: ${errorText(err)}`);
        }
      };

      for (const item of plan.items) {
        if (item.kind === "habit") {
          await attempt([item], async () => {
            const { setToday, setAmount } = latest.current;
            const target = ctx.habits.find((h) => h.id === item.id)?.target;
            const before = habits?.checks.find((c) => c.habitId === item.id && c.day === today);
            if (target) await setAmount(item.id, item.amount === null ? target : (before?.amount ?? 0) + item.amount);
            else await setToday(item.id, true);
            const { data, error } = await db.from("habit_checks").select("amount").eq("habit_id", item.id).eq("day", today);
            if (error || !data?.length) throw new Error("Luna could not save the habit");
            return () => (target ? setAmount(item.id, before?.amount ?? 0) : before ? Promise.resolve() : setToday(item.id, false));
          });
        } else if (item.kind === "task") {
          await attempt([item], async () => {
            if (!has("tasks")) throw new Error("The Engine is not installed");
            const day = item.day ?? today;
            const id = await latest.current.addTask({
              ...quickTask(item.title, latest.current.categories[0]?.id ?? "", day),
              ...(item.time ? { startTime: item.time, endTime: hourLater(item.time) } : {}),
            });
            if (!id) throw new Error("Luna could not save the task");
            return async () => latest.current.deleteTask(id);
          });
        } else if (item.kind === "job") {
          await attempt([item], async () => {
            const change = await changeNote(item.path, (raw) => editJob(raw, { fields: { last_contact: today }, log: item.text }, now));
            return () => undoNoteChange(change);
          });
        }
      }

      const daily = plan.items.filter((i) => i.kind === "note" || i.kind === "mood" || (i.kind === "habit" && !!i.detail && saved.includes(i)));
      if (daily.length) {
        await attempt(
          daily.filter((i) => i.kind !== "habit"),
          async () => {
            const lines = daily.flatMap((i) => (i.kind === "note" ? [i.text] : []));
            const change = await changeDay(
              today,
              (entry) =>
                daily.reduce((e, i) => {
                  if (i.kind === "mood") return { ...e, mood: i.mood ?? e.mood, moodTags: [...new Set([...(e.moodTags ?? []), ...i.tags])], ...(i.detail ? { moodNote: join(e.moodNote, i.detail) } : {}) };
                  if (i.kind === "habit") return { ...e, habitNotes: { ...e.habitNotes, [i.name]: join(e.habitNotes?.[i.name], i.detail) } };
                  return e;
                }, entry),
              (raw) => lines.reduce((r, line) => appendLog(r, line, now), raw),
            );
            return () => undoNoteChange(change);
          },
        );
      }
      void queryClient.invalidateQueries({ queryKey: ["vault"] });
      if (failed.length && !saved.length) throw new Error(failed.join("\n"));

      return {
        lines: [...plan.items.filter((i) => saved.includes(i)).map((i) => describeItem(i, ctx)), ...failed.map((f) => ({ icon: "failed", label: "Not saved", text: f }))],
        ask: plan.ask,
        rest: plan.ask ? plan.rest : "",
        hint: plan.hint,
        undo: async () => {
          const problems: string[] = [];
          for (const undo of undos.splice(0).reverse()) await undo().catch((err) => problems.push(errorText(err)));
          void queryClient.invalidateQueries({ queryKey: ["vault"] });
          if (problems.length) throw new Error(problems.join("\n"));
        },
      };
    },
    [queryClient],
  );
}
