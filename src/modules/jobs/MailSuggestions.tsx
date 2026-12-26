import { ExternalLink, Mail, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { LazyList } from "@/components/ui/lazy-list";
import { relativeDate } from "@/lib/mail";
import { SectionTitle } from "./shared";
import { openLink } from "./ui";
import type { MailSuggestion } from "./fromMail";
import { JOB_LABEL, type Job } from "./model";

export function MailSuggestions({ items, now, busy, onAdd, onMove, onDismiss }: { items: MailSuggestion[]; now: Date; busy: boolean; onAdd: (s: MailSuggestion) => void; onMove: (s: MailSuggestion, job: Job) => void; onDismiss: (s: MailSuggestion) => void }) {
  if (!items.length) return null;
  return (
    <section className="glass-card space-y-3 p-5">
      <div className="flex items-center justify-between">
        <SectionTitle>From your mail</SectionTitle>
        <Mail className="h-4 w-4 text-primary" aria-hidden />
      </div>
      <LazyList
        className="max-h-72"
        rows={items.map((s) => (
          <li key={s.item.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg px-2 py-2">
            <div className="min-w-0 flex-1 basis-56">
              <p data-private className="truncate text-sm font-medium">
                {s.company}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                <span data-private>{s.item.subject || "(no subject)"}</span> · {relativeDate(s.item.receivedAt, now)}
              </p>
            </div>
            <div className="flex max-w-full flex-wrap items-center gap-1.5">
              {s.jobs.length === 0 ? (
                <Button size="sm" variant="outline" disabled={busy} onClick={() => onAdd(s)}>
                  <Plus /> Track as {JOB_LABEL[s.status].toLowerCase()}
                </Button>
              ) : (
                s.jobs.slice(0, 4).map((job) => (
                  <Button key={job.path} size="sm" variant="outline" disabled={busy} title={job.role || undefined} aria-label={`Move ${[job.company, job.role].filter(Boolean).join(", ")} from ${JOB_LABEL[job.status]} to ${JOB_LABEL[s.status]}`} onClick={() => onMove(s, job)} className="max-w-full">
                    <span className="truncate">
                      {s.jobs.length > 1 && <span data-private>{job.role || "No role"}: </span>}
                      {JOB_LABEL[job.status]} → {JOB_LABEL[s.status]}
                    </span>
                  </Button>
                ))
              )}
              {s.item.url && <IconButton icon={ExternalLink} label="Open the email" variant="ghost" onClick={() => openLink(s.item.url)} />}
              <IconButton icon={X} label="Not now" hint="Hides this email here" variant="ghost" onClick={() => onDismiss(s)} />
            </div>
          </li>
        ))}
      />
    </section>
  );
}
