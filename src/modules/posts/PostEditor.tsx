import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DateField, ThemedSelect, TimeField } from "@/components/ui/field-controls";
import { Textarea } from "@/components/ui/textarea";
import { toLocalDateStr } from "@/lib/utils";
import { localNow } from "@/modules/jobs/noteBody";
import { Field } from "@/modules/jobs/shared";
import { useStored } from "@/modules/jobs/stored";
import { OPENING_LABEL, OPENINGS, PLATFORM_LABEL, PLATFORMS, POST_LIMIT, postLength, type EditPart, type Opening, type Platform, type Post, type PostFields } from "./model";

export type PostEdits = Partial<Pick<Post, "text" | "platform" | "opening" | "scheduled">>;
export type PostForm = Required<PostEdits>;

const editKey = (path: string | null, part?: EditPart) => `luna-posts-${part === "time" ? "time" : "edit"}:${path ?? "new"}`;

const PLATFORM_OPTIONS = PLATFORMS.map((p) => ({ value: p, label: PLATFORM_LABEL[p] }));
const OPENING_OPTIONS = OPENINGS.map((o) => ({ value: o, label: OPENING_LABEL[o] }));

export function Counter({ platform, text }: { platform: Platform; text: string }) {
  const used = postLength(platform, text);
  const over = used > POST_LIMIT[platform];
  const blocked = over && platform === "linkedin";
  return (
    <p className={`text-xs tabular-nums ${blocked ? "text-destructive" : over ? "text-amber-400" : "text-muted-foreground"}`} aria-live="polite">
      {used} / {POST_LIMIT[platform]}
      {over && (platform === "x" ? ", needs X Premium" : ", too long for LinkedIn")}
    </p>
  );
}

export function PostEditor({ post, part, platform = "x", onSave, onClose }: { post?: Post; part?: EditPart; platform?: Platform; onSave: (form: PostForm, status: PostFields["status"]) => Promise<boolean>; onClose: () => void }) {
  const [edits, setEdits] = useStored<PostEdits>(editKey(post?.path ?? null, part), {});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const form: PostForm = { text: post?.text ?? "", platform: post?.platform ?? platform, opening: post?.opening ?? "other", scheduled: post?.scheduled ?? "", ...edits };
  if (post && part === "text") form.scheduled = post.scheduled;
  const timing = part === "time" || (!part && !!form.scheduled);
  const [day = "", time = ""] = form.scheduled.split("T");
  const set = (patch: PostEdits) => setEdits((now) => ({ ...now, ...patch }));

  const submit = async (status: PostFields["status"]) => {
    if (!form.text.trim()) return setError("Write something first.");
    if (form.platform === "linkedin" && postLength("linkedin", form.text) > POST_LIMIT.linkedin) return setError("LinkedIn cuts posts at 3000 characters. Shorten it first.");
    if (timing && status === "queued" && !form.scheduled) return setError("Pick a day and time to queue it.");
    if (timing && status === "queued" && form.scheduled <= localNow()) return setError("That time has passed. Pick a later one.");
    setError(null);
    setSaving(true);
    const saved = await onSave(status === "queued" ? form : { ...form, scheduled: "" }, status);
    setSaving(false);
    if (!saved) return;
    setEdits(null);
    onClose();
  };

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void submit(timing ? "queued" : (post?.status ?? "draft"));
      }}
    >
      {part !== "time" && (
        <div className="space-y-1">
          <Textarea
            autoFocus
            aria-label="Post text"
            value={form.text}
            rows={Math.min(16, Math.max(5, form.text.split("\n").length + 2))}
            placeholder="What happened, in your own words"
            onChange={(e) => set({ text: e.target.value })}
          />
          <Counter platform={form.platform} text={form.text} />
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {part !== "time" && (
          <>
            <Field label="Platform">
              <ThemedSelect aria-label="Platform" value={form.platform} onChange={(v) => set({ platform: v as Platform })} options={PLATFORM_OPTIONS} />
            </Field>
            <Field label="Opens with">
              <ThemedSelect aria-label="Opens with" value={form.opening} onChange={(v) => set({ opening: v as Opening })} options={OPENING_OPTIONS} />
            </Field>
          </>
        )}
        {part !== "text" && (
          <>
            <Field label="Post on">
              <DateField aria-label="Post on" value={day} min={toLocalDateStr()} clearable onChange={(d) => set({ scheduled: d ? `${d}T${time || "09:00"}` : "" })} />
            </Field>
            <Field label="Post at">
              <TimeField aria-label="Post at" value={time} disabled={!day} onChange={(t) => set({ scheduled: `${day}T${t || "09:00"}` })} />
            </Field>
          </>
        )}
      </div>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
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
        {(part === "time" ? post?.status === "queued" : timing) && (
          <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => void submit("draft")}>
            {part === "time" ? "Take out of the queue" : "Save without a time"}
          </Button>
        )}
        <Button type="submit" size="sm" disabled={saving}>
          {saving ? "Saving..." : timing ? "Queue it" : post?.status === "queued" ? "Save" : "Save draft"}
        </Button>
      </div>
    </form>
  );
}
