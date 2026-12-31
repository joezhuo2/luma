import { useMemo } from "react";
import { Compass } from "lucide-react";
import { CardBars } from "@/components/cards/CardBars";
import { CardFrame, CardLine, CardSections } from "@/components/cards/CardFrame";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { homeSize, type HomeCardProps } from "@/components/views/HomeCard";
import { useToday } from "@/hooks/useToday";
import { JOB_LABEL, JOB_STATUSES, needs, needText } from "./model";
import { useJobs } from "./useJobs";

export default function VoyageWidget({ onClick, ...card }: HomeCardProps) {
  const { w, h, max, big } = homeSize(card);
  const { jobs, loading, error } = useJobs();
  const today = useToday();
  const { now, due } = useMemo(() => {
    const at = new Date();
    return { now: at, due: needs(jobs, at), today };
  }, [jobs, today]);
  const active = jobs.filter((j) => j.status !== "closed");

  return (
    <CardFrame icon={Compass} onOpen={onClick} loading={loading}>
      {error ? (
        <p className="text-sm text-muted-foreground">Could not read your job notes. Check the vault folder in Settings.</p>
      ) : jobs.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing tracked yet. Open The Voyage to add a job.</p>
      ) : (
        <CardSections
          w={w}
          h={h}
          max={max}
          top={
            <>
              <p className="flex items-baseline gap-2">
                <AnimatedNumber className="text-3xl font-bold" value={due.length} />
                <span className="truncate text-sm text-muted-foreground">need you, {active.length} open</span>
              </p>
              {w * h === 1 && due[0] && (
                <div data-private className="mt-2">
                  <p className="truncate text-sm">{due[0].job.company}</p>
                  <p className="truncate text-xs text-muted-foreground">{needText(due[0], now)}</p>
                </div>
              )}
            </>
          }
          list={(lines) =>
            due.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing is waiting on you.</p>
            ) : (
              <ul>
                {due.slice(0, lines).map((need) => (
                  <CardLine key={need.job.path}>
                    {need.job.company} <span className="text-muted-foreground">{needText(need, now)}</span>
                  </CardLine>
                ))}
              </ul>
            )
          }
          extra={big && <CardBars label="Jobs by stage" bars={JOB_STATUSES.map((s) => ({ label: JOB_LABEL[s], value: jobs.filter((j) => j.status === s).length }))} />}
        />
      )}
    </CardFrame>
  );
}
