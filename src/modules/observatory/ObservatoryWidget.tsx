import { useMemo, useRef, useState, type DragEvent } from "react";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { FileUp, GraduationCap, Telescope } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Progress } from "@/components/ui/progress";
import { CardFrame, CardLine, CardSections } from "@/components/cards/CardFrame";
import { homeSize, type HomeCardProps } from "@/components/views/HomeCard";
import { useAppActivity } from "@/lib/appActivity";
import { isDesktop } from "@/lib/platform";
import { DEEP_SKY_COURSE } from "./deepsky/deepsky";
import { useDeepSkyQueue } from "./deepsky/hooks";
import { ReviewView } from "./ReviewView";
import { useObservatorySettings } from "./settings";
import { useCourses } from "./useObservatory";
import { useDropFiling } from "./useDropFiling";
import { useStudySummary } from "./useStudySummary";

const inDays = (d: number) => (d === 0 ? "today" : d === 1 ? "tomorrow" : `in ${d} days`);

const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
const SKY = [DEEP_SKY_COURSE];

export function ObservatoryWidget({ onClick, onDeepSky, ...card }: HomeCardProps & { onDeepSky?: () => void }) {
  const { w, h, max, big } = homeSize(card);
  const s = useStudySummary();
  const { courses } = useCourses();
  const live = useMemo(() => courses.map((e) => e.course), [courses]);
  const { handle, popup } = useDropFiling();
  const { still } = useAppActivity();
  const desktop = isDesktop();
  const [reviewing, setReviewing] = useState(false);
  const { deepSkyFillHome } = useObservatorySettings();
  const sky = useDeepSkyQueue(deepSkyFillHome && !s.loading && s.due === 0);
  const [reviewSky, setReviewSky] = useState(false);
  const due = s.due || sky.due;
  const [over, setOver] = useState(false);
  const depth = useRef(0);

  const next = s.next ? { title: s.next.topic.title, from: s.next.course } : sky.next ? { title: sky.next.topic.title, from: "Deep Sky" } : null;
  const facts: [string, string][] = [
    ["Reviewed today", `${s.stats.today} of ${s.stats.goal}`],
    ["Streak", `${s.stats.streak} day${s.stats.streak === 1 ? "" : "s"}`],
    ...(s.exam && s.examDays != null ? [[`${s.exam.code} ${s.exam.name}`, inDays(s.examDays)] as [string, string]] : []),
  ];

  const leave = () => {
    depth.current = 0;
    setOver(false);
  };

  if (reviewing)
    return (
      <div className="glass-card p-4 h-full overflow-y-auto overscroll-auto" data-private>
        <ReviewView compact courses={reviewSky ? SKY : live} onClose={() => setReviewing(false)} />
      </div>
    );

  return (
    <>
    <div
      data-testid="observatory-widget"
      onDragEnter={(e) => {
        if (!desktop || !hasFiles(e)) return;
        depth.current++;
        setOver(true);
      }}
      onDragOver={(e) => desktop && hasFiles(e) && e.preventDefault()}
      onDragLeave={() => depth.current > 0 && --depth.current === 0 && setOver(false)}
      onDrop={(e) => {
        if (!desktop || !hasFiles(e)) return;
        e.preventDefault();
        leave();
        void handle([...e.dataTransfer.files]);
      }}
      className={`relative h-full rounded-xl ${over ? "ring-2 ring-primary/70" : ""}`}
    >
      {over && (
        <div data-testid="observatory-widget-drop" className={`pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 rounded-[inherit] bg-background/70 ${still ? "" : "backdrop-blur-sm"}`}>
          <FileUp className="h-6 w-6 text-primary" aria-hidden />
          <p className="text-sm font-medium">Drop PDFs to file them</p>
        </div>
      )}
      <CardFrame icon={Telescope} onOpen={onClick} loading={s.loading}>
        {!s.hasCourses && !sky.next ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">No topics yet. Open The Observatory to add one or import an outline.</p>
            <Button size="sm" variant="outline" onClick={onDeepSky}>
              Deep Sky
            </Button>
          </div>
        ) : (
          <CardSections
            w={w}
            h={h}
            max={max}
            top={
              <>
                <div className="flex items-center gap-2">
                  <AnimatedNumber className="text-3xl font-bold" value={due} />
                  <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">card{due === 1 ? "" : "s"} to review</span>
                  {due > 0 && (
                    <IconButton
                      icon={GraduationCap}
                      label="Review"
                      onClick={() => {
                        setReviewSky(s.due === 0);
                        setReviewing(true);
                      }}
                    />
                  )}
                </div>
                {next ? (
                  <p className="mt-1 truncate text-sm" data-private>
                    Next: {next.title} <span className="text-muted-foreground">({next.from})</span>
                  </p>
                ) : (
                  <p className="mt-1 text-sm text-muted-foreground">
                    All caught up{s.exam ? `. Get ahead on ${s.exam.code} before its ${s.exam.name}.` : "."}{" "}
                    <button type="button" className="text-primary underline-offset-2 hover:underline" onClick={onDeepSky}>
                      Deep Sky
                    </button>
                  </p>
                )}
              </>
            }
            list={(lines) => (
              <ul>
                {facts.slice(0, lines).map(([name, value]) => (
                  <CardLine key={name} end={value}>
                    {name}
                  </CardLine>
                ))}
              </ul>
            )}
            extra={
              big && (
                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">Daily goal</p>
                  <Progress value={Math.min(100, (s.stats.today / Math.max(1, s.stats.goal)) * 100)} aria-label="Daily goal" />
                </div>
              )
            }
          />
        )}
      </CardFrame>
    </div>
    {popup}
    </>
  );
}
