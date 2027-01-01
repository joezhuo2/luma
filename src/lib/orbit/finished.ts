import type { GithubActivity } from "@/lib/orbit/activity";
import type { Application } from "@/lib/orbit/autoHabits";
import { addDays } from "@/lib/utils";

export type FinishedId = "releases" | "merged" | "closed" | "tasks" | "exams" | "applications";

export interface FinishedItem {
  title: string;
  url?: string;
  /** Vault path, linked from the exported note. */
  path?: string;
}

export interface FinishedGroup {
  id: FinishedId;
  label: string;
  items: FinishedItem[];
}

interface ExamCourse {
  code: string;
  exams: { name: string; date: string | null; done?: boolean }[];
}

export interface FinishedInput {
  period: { start: string; end: string };
  github?: GithubActivity;
  tasks: string[];
  courses: ExamCourse[];
  applications: Application[];
}

const GITHUB_DAYS = 60;

/** GitHub is read for a period that ended in the last 60 days, or is running, and no longer than a quarter: its lists are cut at 50. */
export const githubCovers = (period: { start: string; end: string }, today: string) =>
  period.start <= today && period.end >= addDays(today, -GITHUB_DAYS) && period.start >= addDays(today, -GITHUB_DAYS - 31);

/** What got done in the period, by kind; kinds with nothing are left out. */
export function buildFinished({ period, github, tasks, courses, applications }: FinishedInput): FinishedGroup[] {
  const within = (day: string | null) => !!day && day >= period.start && day <= period.end;
  const link = ({ repo, title, url }: GithubActivity["merged"][number]) => ({ title: `${repo}: ${title}`, url });
  const groups: FinishedGroup[] = [
    { id: "releases", label: "Releases", items: (github?.releases ?? []).map((r) => ({ title: `${r.repo} ${r.title}`, url: r.url })) },
    { id: "merged", label: "Merged pull requests", items: (github?.merged ?? []).map(link) },
    { id: "closed", label: "Closed issues", items: (github?.closed ?? []).map(link) },
    { id: "tasks", label: "Tasks", items: tasks.map((title) => ({ title })) },
    {
      id: "exams",
      label: "Exams written",
      items: courses.flatMap((c) => c.exams.filter((e) => e.done && within(e.date)).map((e) => ({ title: `${c.code} ${e.name}` }))),
    },
    {
      id: "applications",
      label: "Applications sent",
      items: applications.filter((a) => within(a.day)).map((a) => ({ title: a.role ? `${a.company}, ${a.role}` : a.company, url: a.url, path: a.path })),
    },
  ];
  return groups.filter((g) => g.items.length > 0);
}

const escape = (text: string) => text.replace(/([\\[\]])/g, "\\$1").replace(/\s+/g, " ");
const isWeb = (url: string | undefined): url is string => !!url && /^https?:\/\/[^\s)]+$/i.test(url);

/** The review note's section. Tasks are left out: the note already lists them. */
export function finishedMarkdown(groups: FinishedGroup[]): string | null {
  const shown = groups.filter((g) => g.id !== "tasks");
  if (!shown.length) return null;
  const line = ({ title, url, path }: FinishedItem) => {
    if (path) return `- [[${path.replace(/\.md$/i, "")}|${title.replace(/[|[\]]/g, " ")}]]`;
    return isWeb(url) ? `- [${escape(title)}](${url})` : `- ${escape(title)}`;
  };
  return ["## Finished", ...shown.flatMap((g) => ["", `### ${g.label} (${g.items.length})`, "", ...g.items.map(line)])].join("\n");
}
