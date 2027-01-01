import { round2 } from "@/lib/values";
import { type Habit } from "@/lib/orbit/habits";
import { toLocalDateStr } from "@/lib/utils";
import { type ReviewKind, TREND_WINDOW, unitOf, kindLabel } from "@/lib/orbit/reviewPeriods";
import { budgetUsed, type Trend, type Review, formatEstimateDiff } from "@/lib/orbit/reviewStats";
import { formatMinutes, formatMoney, formatTrendValue, agendaDayLabel, agendaDateLabel, formatClockTime, monthLabel } from "@/lib/orbit/reviewFormat";

export const REFLECTION_PROMPTS = ["What went well", "What didn't go well", "Focus for next"] as const;
export type ReflectionPrompt = (typeof REFLECTION_PROMPTS)[number];

export interface Reflection {
  prompt?: ReflectionPrompt | null;
  note?: string;
  /** The Habits card's note. */
  habitNote?: string;
}

/** The prompt as shown for this kind of review ("Focus for next week"). */
export function promptLabel(prompt: ReflectionPrompt, kind: ReviewKind): string {
  return prompt === "Focus for next" ? `Focus for next ${unitOf(kind)}` : prompt;
}

function arrow(delta: number): string {
  return delta > 0 ? "▲" : delta < 0 ? "▼" : "•";
}

function trendLine(t: Trend, kind: ReviewKind): string {
  const fmt = (v: number) => formatTrendValue(t, v);
  const vsPrev = t.value - t.previous;
  const vsAvg = t.value - t.average;
  return `- **${t.label}:** ${fmt(t.value)} (${arrow(vsPrev)} ${fmt(Math.abs(vsPrev))} vs last ${unitOf(kind)}, ${arrow(vsAvg)} vs ${TREND_WINDOW[kind]}-${unitOf(kind)} average ${fmt(t.average)})`;
}

/** Pipes would end a table cell early. */
const cell = (text: string) => text.replace(/\|/g, "\\|");

function habitLines(review: Review, note: string | undefined): string[] {
  if (!review.habits.length) return [];
  const lines = [
    "## Habits",
    "",
    `**${review.stats.habitRate}%** of habit days done`,
    "",
    "| Habit | Done | Rate | Longest streak | Streak at end |",
    "| --- | ---: | ---: | ---: | ---: |",
    ...review.habits.map((h) => `| ${cell(h.name)} | ${h.done}/${h.active} | ${h.rate}% | ${h.longest} | ${h.streakAtEnd} |`),
    "",
  ];
  if (note) lines.push("### Note", "", note, "");
  return lines;
}

const bullet = (items: string[]) => (items.length ? items.map((i) => `- ${i}`).join("\n") : "- None");

/** The review as an Obsidian note, with the numbers in frontmatter for Dataview. */
export function toMarkdown(review: Review, reflection?: Reflection, now: Date = new Date()): string {
  const { period, stats, previous } = review;
  const unit = unitOf(period.kind);
  const title = `${kindLabel(period.kind)} review · ${review.label}`;
  const lines: string[] = [
    "---",
    `type: ${period.kind}-review`,
    `period: ${period.key}`,
    `start: ${period.start}`,
    `end: ${period.end}`,
    `created: ${toLocalDateStr(now)}`,
    `tasks_completed: ${stats.done}`,
    `tasks_added: ${stats.added}`,
    `focus_minutes: ${stats.focusMinutes}`,
    `income: ${stats.income}`,
    `expenses: ${stats.expenses}`,
    `net: ${round2(stats.income - stats.expenses)}`,
    `notes_added: ${stats.notes}`,
    ...(review.habits.length ? [`habits_completion: ${stats.habitRate}`] : []),
    "tags: [review, " + `${period.kind}-review]`,
    "---",
    "",
    `# ${title}`,
    "",
    "## Tasks",
    "",
    `**${stats.done} completed** · ${stats.added} added`,
    "",
    "### Completed",
    "",
    bullet(review.completedTitles),
    "",
    "### Added",
    "",
    bullet(review.addedTitles),
    "",
    "## Focus",
    "",
    `- Total: ${formatMinutes(stats.focusMinutes)}`,
    `- Per day: ${formatMinutes(review.focusPerDay)}`,
    ...(period.kind !== "weekly" ? [`- Per week: ${formatMinutes(review.focusPerWeek)}`] : []),
    ...(period.kind === "yearly"
      ? [
          `- Per month: ${formatMinutes(review.focusPerMonth)}`,
          "",
          "### By month",
          "",
          ...review.focusByMonth.map((m) => `- ${monthLabel(m.month)}: ${formatMinutes(m.minutes)}`),
        ]
      : []),
    ...(review.focusByTask.length > 0
      ? [
          "",
          "### By task",
          "",
          ...review.focusByTask.map((f) => `- ${f.label}: ${formatMinutes(f.minutes)} (${Math.round(f.share * 100)}%)`),
        ]
      : []),
    "",
    ...(review.insights.length > 0 ? ["## Insights", "", ...review.insights.map((line) => `- ${line}`), ""] : []),
    ...(review.estimates.length > 0
      ? [
          "## Estimates vs actual",
          "",
          "| Category | Tasks | Estimated | Focused | Average over/under |",
          "| --- | ---: | ---: | ---: | ---: |",
          ...review.estimates.map(
            (e) => `| ${cell(e.label)} | ${e.tasks} | ${formatMinutes(e.estimateMinutes)} | ${formatMinutes(e.actualMinutes)} | ${formatEstimateDiff(e)} |`,
          ),
          "",
        ]
      : []),
    "## Money",
    "",
    `| | This ${unit} | Last ${unit} |`,
    "| --- | ---: | ---: |",
    `| Income | ${formatMoney(stats.income)} | ${formatMoney(previous.income)} |`,
    `| Spending | ${formatMoney(stats.expenses)} | ${formatMoney(previous.expenses)} |`,
    `| Net | ${formatMoney(stats.income - stats.expenses)} | ${formatMoney(previous.income - previous.expenses)} |`,
    "",
    ...(review.budgets?.length
      ? [
          "### Budgets",
          "",
          "| Category | Spent | Budget | Used |",
          "| --- | ---: | ---: | ---: |",
          ...review.budgets.map((b) => `| ${cell(b.name)} | ${formatMoney(b.spent)} | ${formatMoney(b.budget)} | ${budgetUsed(b)}% |`),
          "",
        ]
      : []),
    ...habitLines(review, reflection?.habitNote?.trim()),
    `## Next ${unit}`,
    "",
    review.agenda.length
      ? review.agenda
          .map((a) => `- ${period.kind === "yearly" ? agendaDateLabel(a.day) : agendaDayLabel(a.day)}${a.time ? ` · ${formatClockTime(a.time)}` : ""} · ${a.title}${a.kind === "task" ? " (task)" : ""}`)
          .join("\n")
      : "- Nothing scheduled",
    "",
    "## Vault",
    "",
    `${stats.notes} ${stats.notes === 1 ? "note" : "notes"} added`,
    ...(review.noteTitles.length ? ["", bullet(review.notePaths.map((p, i) => `[[${p.replace(/\.md$/i, "")}|${review.noteTitles[i]}]]`))] : []),
    "",
    "## Trends",
    "",
    ...review.trends.map((t) => trendLine(t, period.kind)),
  ];

  const note = reflection?.note?.trim();
  if (reflection?.prompt || note) {
    lines.push("", "## Reflection", "");
    if (reflection?.prompt) lines.push(`### ${promptLabel(reflection.prompt, period.kind)}`, "");
    if (note) lines.push(note, "");
  }

  return `${lines.join("\n").replace(/\n+$/, "")}\n`;
}
