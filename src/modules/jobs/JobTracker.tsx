import { useDeferredValue, useMemo, type Ref } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { LazyList } from "@/components/ui/lazy-list";
import { formatDay } from "@/lib/mail";
import { ROW } from "./ui";
import { useStored } from "./stored";
import { groupJobs, JOB_LABEL, WAITING_LABEL, type Job, type JobStatus } from "./model";

const DOT: Record<JobStatus, string> = {
  offer: "bg-emerald-400",
  talking: "bg-primary",
  applied: "bg-sky-400",
  idea: "bg-muted-foreground",
  closed: "bg-muted-foreground/40",
};

function JobRow({ job, onOpen }: { job: Job; onOpen: (job: Job) => void }) {
  const last = job.last_contact || job.applied;
  return (
    <li className="[contain-intrinsic-size:auto_3.25rem] [content-visibility:auto]">
      <button type="button" onClick={() => onOpen(job)} className={`flex w-full items-center gap-3 ${ROW}`}>
        <div className="min-w-0 flex-1">
          <p data-private className="truncate text-sm font-medium">
            {job.company}
          </p>
          <p data-private className="truncate text-xs text-muted-foreground">
            {[job.role, job.contact].filter(Boolean).join(" · ") || "No role written down"}
          </p>
        </div>
        <div className="max-w-[45%] shrink-0 text-right text-xs text-muted-foreground">
          {job.waiting_on && job.status !== "closed" && <p className={`truncate ${job.waiting_on === "me" ? "font-medium text-primary" : ""}`}>{WAITING_LABEL[job.waiting_on]}</p>}
          <p className="truncate">{job.next && job.status !== "closed" ? <span data-private>{job.next}</span> : last ? formatDay(last) : ""}</p>
        </div>
      </button>
    </li>
  );
}

export function JobTracker({ jobs, query, onQuery, searchRef, onOpen }: { jobs: Job[]; query: string; onQuery: (q: string) => void; searchRef: Ref<HTMLInputElement>; onOpen: (job: Job) => void }) {
  const [folded, setFolded] = useStored<JobStatus[]>("luma-jobs-folded", ["closed"]);
  const search = useDeferredValue(query.trim());
  const groups = useMemo(() => groupJobs(jobs, search), [jobs, search]);
  const searching = !!search;
  const rows = groups.flatMap((g) => {
    const open = searching || !folded.includes(g.status);
    return [
      <li key={g.status} className="sticky top-0 z-10">
        <button
          type="button"
          aria-expanded={open}
          disabled={searching}
          onClick={() => setFolded((now) => (now.includes(g.status) ? now.filter((s) => s !== g.status) : [...now, g.status]))}
          className="flex w-full items-center gap-2 rounded-lg bg-popover px-2 py-1.5 text-xs uppercase tracking-widest text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60"
        >
          <span className={`h-2 w-2 rounded-full ${DOT[g.status]}`} aria-hidden />
          {JOB_LABEL[g.status]}
          <span className="tabular-nums opacity-70">{g.jobs.length}</span>
          {!searching && <ChevronDown className={`ml-auto h-4 w-4 transition-transform duration-200 ${open ? "" : "-rotate-90"}`} aria-hidden />}
        </button>
      </li>,
      ...(open ? g.jobs.map((job) => <JobRow key={job.path} job={job} onOpen={onOpen} />) : []),
    ];
  });

  return (
    <section aria-label="Applications" className="glass-card space-y-3 p-5">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          ref={searchRef}
          type="search"
          aria-label="Search applications"
          placeholder="Search by company, role, contact or status"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          className="h-8 pl-8 pr-8 [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button type="button" onClick={() => onQuery("")} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
      {rows.length ? <LazyList rows={rows} className="max-h-[34rem]" /> : <p className="text-sm text-muted-foreground">No applications match your search.</p>}
    </section>
  );
}
