import { useMemo } from "react";
import { GraduationCap } from "lucide-react";
import { CardFrame, CardLine } from "@/components/cards/CardFrame";
import { bodyPx, fitRows, LINE_PX } from "@/components/cards/cardRows";
import { useCard, type CardProps } from "@/components/cards/card";
import { appUi } from "@/lib/app/appUi";
import { cn, toLocalDateStr } from "@/lib/utils";
import { plural } from "@/lib/values";
import { emptyProgress, isCourse, type Course, type Topic } from "./model";
import { buildQueue } from "./queue";
import { useObservatorySettings } from "./settings";
import { useCourses, useProgress, useTopicBodies, useTopics } from "./useObservatory";

const DAY = 86_400_000;
const HEAD_PX = 44;
const LABEL_PX = 28;
const NONE: Topic[] = [];

const daysTo = (date: string) => Math.round((Date.parse(date) - Date.parse(toLocalDateStr())) / DAY);
const inDays = (days: number) => (days < 0 ? "passed" : days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`);

function nextExamLabel(course: Course): string | null {
  if (!isCourse(course)) return null;
  const exam = course.exams.find((x) => !x.done && x.date);
  if (!exam?.date) return null;
  const days = daysTo(exam.date);
  if (days < 0) return "Exam date passed";
  return days === 0 ? "Next exam today" : `Next exam in ${plural(days, "day")}`;
}

export function TopicCard({ code, pinned, w, h, settings }: CardProps & { code: string; pinned?: boolean }) {
  const { onOpen } = useCard();
  const { newPerDay } = useObservatorySettings();
  const { courses, loading, error } = useCourses();
  const course = courses.find((e) => e.course.code === code)?.course;
  const { topics } = useTopics(code);
  const counting = settings.due !== false && !!course && !course.archived;
  const { topics: bodies, loading: loadingBodies } = useTopicBodies(counting ? topics : NONE);
  const { progress, loading: loadingProgress } = useProgress(counting ? [code] : []);
  const due = useMemo(
    () => (course && counting && !loadingBodies && !loadingProgress ? buildQueue([{ course, topics: bodies, progress: progress[code] ?? emptyProgress() }], { newPerDay }) : null),
    [course, counting, loadingBodies, loadingProgress, bodies, progress, code, newPerDay],
  );

  const open =
    pinned && onOpen
      ? () => {
          appUi.setObservatoryTarget(course ? { code } : {});
          onOpen();
        }
      : undefined;
  if (!course)
    return (
      <CardFrame icon={GraduationCap} onOpen={open} loading={loading}>
        <p className="text-sm text-muted-foreground">{error ? `Could not load topics: ${error.message}` : "This topic is no longer in The Observatory."}</p>
      </CardFrame>
    );

  const exam = nextExamLabel(course);
  const exams = isCourse(course) && settings.exams !== false && w * h > 1 ? course.exams.filter((x) => !x.done && x.date && daysTo(x.date) >= 0) : [];
  const dueIn = new Map<string, number>();
  for (const q of due ?? []) dueIn.set(q.topic.slug, (dueIn.get(q.topic.slug) ?? 0) + 1);
  const beside = w > 1 && exams.length > 0;
  const room = bodyPx(h) - HEAD_PX;
  const examFit = fitRows(exams.length, (beside ? room : room / 2) - LABEL_PX);
  const max = Number(settings.items ?? 30);
  const listed = settings.list === false ? NONE : topics;
  const listFit = fitRows(listed.length, room - LABEL_PX - (exams.length && !beside ? LABEL_PX + (examFit.shown + 1) * LINE_PX : 0), { max });

  return (
    <CardFrame
      icon={GraduationCap}
      onOpen={open}
      surface={cn("glass-card glass-card-hover", course.archived && "!border-2 !border-dotted !border-muted-foreground/60")}
      actions={<span className="text-xs text-muted-foreground">{course.archived ? "Archived" : isCourse(course) && course.term}</span>}
    >
      <p className="flex items-center gap-2 text-sm">
        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: course.color }} aria-hidden="true" />
        <span className="truncate">{course.name}</span>
      </p>
      <p className="truncate text-xs leading-6 text-muted-foreground">
        {plural(topics.length, "subtopic")}
        {!!due?.length && ` · ${due.length} to review`}
        {exam && ` · ${exam}`}
      </p>
      <div className={beside && listed.length ? "grid grid-cols-2 gap-6" : undefined}>
        {exams.length > 0 && examFit.shown > 0 && (
          <div className="min-w-0">
            <p className="pt-2 text-xs text-muted-foreground">Exams</p>
            {exams.slice(0, examFit.shown).map((x) => (
              <CardLine key={`${x.name}-${x.date}`} end={inDays(daysTo(x.date!))}>
                {x.name}
              </CardLine>
            ))}
            {examFit.more > 0 && <p className="text-xs leading-6 text-muted-foreground">+{examFit.more} more</p>}
          </div>
        )}
        {listed.length > 0 && listFit.shown > 0 && (
          <div className="min-w-0">
            <p className="pt-2 text-xs text-muted-foreground">Subtopics</p>
            {listed.slice(0, listFit.shown).map((t) => (
              <CardLine key={t.slug} end={dueIn.get(t.slug) ? `${dueIn.get(t.slug)} to review` : undefined}>
                {t.title}
              </CardLine>
            ))}
            {listFit.more > 0 && <p className="text-xs leading-6 text-muted-foreground">+{listFit.more} more</p>}
          </div>
        )}
      </div>
    </CardFrame>
  );
}
