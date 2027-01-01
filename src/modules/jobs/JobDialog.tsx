import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { DateField, ThemedSelect, TimeField } from "@/components/ui/field-controls";
import { Input } from "@/components/ui/input";
import { ModalDialog } from "@/components/ui/modal-dialog";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { toLocalDateStr } from "@/lib/utils";
import { Field } from "./shared";
import { useStored } from "@/lib/data/stored";
import { changedFields, EMPTY_JOB, JOB_LABEL, jobKey, type Job, type JobFields, type JobStatus, type Waiting, WAITING_LABEL } from "./model";

const STATUS_OPTIONS = (["idea", "applied", "talking", "offer", "closed"] as const).map((s) => ({ value: s, label: JOB_LABEL[s] }));
export const WAITING_OPTIONS = (["", "them", "me"] as const).map((w) => ({ value: w, label: WAITING_LABEL[w] }));

export function JobDialog({ job, jobs, onSave, onClose }: { job?: Job; jobs: Job[]; onSave: (fields: JobFields, changed: Partial<JobFields>) => Promise<boolean>; onClose: () => void }) {
  const id = useId();
  const [edits, setEdits] = useStored<Partial<JobFields>>(`luna-jobs-form:${job?.path ?? "new"}`, {});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const base: JobFields = job ?? EMPTY_JOB;
  const form = { ...base, ...edits };
  const set = (patch: Partial<JobFields>) => setEdits((now) => ({ ...now, ...patch }));
  const setStatus = (status: JobStatus) =>
    set({ status, ...(!job && status === "applied" ? { waiting_on: edits.waiting_on ?? "them", applied: edits.applied ?? toLocalDateStr() } : {}) });
  const [callDay = "", callTime = ""] = form.call_at.split("T");

  const text = (key: "company" | "role" | "contact" | "next" | "url" | "source", label: string, placeholder: string, extra: { maxLength?: number; className?: string; autofocus?: boolean } = {}) => (
    <Field label={label} htmlFor={`${id}-${key}`} className={extra.className}>
      <Input
        id={`${id}-${key}`}
        data-private
        data-autofocus={extra.autofocus ? "" : undefined}
        value={form[key]}
        maxLength={extra.maxLength ?? 200}
        placeholder={placeholder}
        onChange={(e) => set({ [key]: e.target.value })}
      />
    </Field>
  );

  const submit = async () => {
    const fields = { ...form, company: form.company.trim(), role: form.role.trim(), contact: form.contact.trim(), next: form.next.trim(), url: form.url.trim(), source: form.source.trim() };
    if (!fields.company) return setError("Enter the company.");
    if (fields.url && !/^https?:\/\//i.test(fields.url)) return setError("The link has to start with http:// or https://.");
    if (jobs.some((j) => j.path !== job?.path && jobKey(j) === jobKey(fields))) return setError("You already track this role at this company.");
    if (!job && fields.status !== "idea" && !fields.last_contact) fields.last_contact = fields.applied;
    setError(null);
    setSaving(true);
    const saved = await onSave(fields, changedFields(base, fields));
    setSaving(false);
    if (!saved) return;
    setEdits(null);
    onClose();
  };

  return (
    <ModalDialog onClose={onClose} locked={saving} className="max-h-[90dvh] max-w-xl overflow-y-auto scrollbar-thin p-5">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <DialogPrimitive.Title className="text-base font-semibold">{job ? "Edit application" : "Add application"}</DialogPrimitive.Title>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {text("company", "Company", "Shopify", { autofocus: true })}
          {text("role", "Role", "Software engineer")}
          <Field label="Status">
            <ThemedSelect aria-label="Status" value={form.status} onChange={(v) => setStatus(v as JobStatus)} options={STATUS_OPTIONS} />
          </Field>
          <Field label="Who owes a reply">
            <ThemedSelect aria-label="Who owes a reply" value={form.waiting_on} onChange={(v) => set({ waiting_on: v as Waiting })} options={WAITING_OPTIONS} />
          </Field>
          {text("contact", "Who you spoke to", "Name, title, email", { className: "sm:col-span-2", maxLength: 400 })}
          <Field label="Applied">
            <DateField aria-label="Applied" value={form.applied} clearable onChange={(applied) => set({ applied })} />
          </Field>
          <Field label="Last contact">
            <DateField aria-label="Last contact" value={form.last_contact} clearable onChange={(last_contact) => set({ last_contact })} />
          </Field>
          {text("next", "Next step", "Send the take-home", { maxLength: 300 })}
          <Field label="Next step by">
            <DateField aria-label="Next step by" value={form.next_date} clearable onChange={(next_date) => set({ next_date })} />
          </Field>
          <Field label="Call on">
            <DateField aria-label="Call on" value={callDay} clearable onChange={(d) => set({ call_at: d ? `${d}T${callTime || "09:00"}` : "" })} />
          </Field>
          <Field label="Call at">
            <TimeField aria-label="Call at" value={callTime} disabled={!callDay} onChange={(t) => set({ call_at: `${callDay}T${t || "09:00"}` })} />
          </Field>
          {text("url", "Posting link", "https://", { maxLength: 2000 })}
          {text("source", "Found through", "LinkedIn, referral")}
        </div>
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={saving}
            onClick={() => {
              setEdits(null);
              onClose();
            }}
          >
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={saving}>
            {saving ? "Saving..." : job ? "Save changes" : "Add application"}
          </Button>
        </div>
      </form>
    </ModalDialog>
  );
}
