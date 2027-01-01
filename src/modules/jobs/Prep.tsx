import { useEffect, useId, useRef, useState } from "react";
import { Sparkles, Square } from "lucide-react";
import { toast } from "sonner";
import { Markdown } from "@/components/Markdown";
import { IconButton } from "@/components/ui/icon-button";
import { Button } from "@/components/ui/button";
import { SkeletonLines } from "@/components/ui/dashboard-skeletons";
import { fetchRawNote, useVaultNotes } from "@/hooks/useVault";
import { streamAi } from "@/lib/ai/ai";
import { useAssistantAi } from "@/lib/settings/assistantSettings";
import { jobCompany, type MailItem } from "@/lib/mail/mail";
import { errorText } from "@/modules/observatory/errorText";
import { prepInput } from "./jobsAi";
import { companyKey } from "./fromMail";
import { demote } from "./noteBody";
import { AssistantHint, SectionTitle } from "./shared";
import { PROSE } from "./ui";
import type { Job, JobEdit } from "./model";

const PAINT_MS = 80;
const NOTES = 5;

const mentions = (text: string, company: string) => new RegExp(`(?<![\\p{L}\\p{N}])${company.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "iu").test(text);

export function Prep({ job, log, prep, mail, onSave }: { job: Job; log: string; prep: string; mail: MailItem[]; onSave: (edit: JobEdit) => Promise<boolean> }) {
  const id = useId();
  const ai = useAssistantAi("voyage");
  const hits = useVaultNotes({ q: job.company, limit: 20 }, !!ai);
  const [live, setLive] = useState<string | null>(null);
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => () => ctl.current?.abort(), []);

  const write = async () => {
    if (!ai) return;
    const abort = new AbortController();
    ctl.current = abort;
    let text = "";
    let truncated = false;
    let timer = 0;
    setLive("");
    try {
      const paths = (hits.data?.notes ?? []).filter((n) => n.path !== job.path && !n.path.startsWith("Photos/")).map((n) => n.path);
      const read = await Promise.all(paths.slice(0, 12).map((path) => fetchRawNote(path).then((r) => ({ path, text: r.content }), () => null)));
      const notes = read.flatMap((n) => (n && mentions(`${n.path}\n${n.text}`, job.company) ? [n] : [])).slice(0, NOTES);
      const mails = mail.filter((m) => m.category === "job" && companyKey(jobCompany(m)) === companyKey(job.company));
      if (abort.signal.aborted) return;
      await streamAi(
        prepInput(ai, job, log, mails, notes),
        (e) => {
          if (e.type === "done") truncated = e.truncated;
          if (e.type !== "text") return;
          text += e.text;
          timer ||= window.setTimeout(() => {
            timer = 0;
            setLive(text);
          }, PAINT_MS);
        },
        abort.signal,
      );
      if (!text.trim()) throw new Error("The AI reply was empty");
      if (await onSave({ prep: demote(text) })) {
        if (truncated) toast("The prep was cut short", { description: "The AI reached its length limit." });
      }
    } catch (err) {
      if (!abort.signal.aborted) toast.error("Could not write the prep", { description: errorText(err) });
    } finally {
      window.clearTimeout(timer);
      if (ctl.current === abort) setLive(null);
    }
  };

  const busy = live !== null;
  const shown = busy ? demote(live) : prep;
  return (
    <section aria-labelledby={`${id}-title`} aria-busy={busy} className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionTitle id={`${id}-title`}>Prep</SectionTitle>
        {busy ? (
          <IconButton icon={Square} label="Stop" onClick={() => ctl.current?.abort()} />
        ) : (
          ai && (
            prep ? (
          <IconButton icon={Sparkles} label="Write it again" variant="ghost" onClick={() => void write()} />
        ) : (
          <Button size="sm" onClick={() => void write()}>
            <Sparkles /> Write a prep sheet
          </Button>
        )
          )
        )}
      </div>
      {shown ? (
        <div data-private className={PROSE}>
          <Markdown>{shown}</Markdown>
        </div>
      ) : busy ? (
        <SkeletonLines count={5} />
      ) : ai ? (
        <p className="text-sm text-muted-foreground">One page to read before a call, from this note, its emails and the notes that mention {job.company}.</p>
      ) : (
        <AssistantHint what="A prep sheet needs an AI." />
      )}
    </section>
  );
}
