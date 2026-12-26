import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DateField, ThemedSelect, TimeField } from "@/components/ui/field-controls";
import { Textarea } from "@/components/ui/textarea";
import { toLocalDateStr } from "@/lib/utils";
import { localNow } from "@/modules/jobs/noteBody";
import { Field } from "@/modules/jobs/shared";
import { useStored } from "@/modules/jobs/stored";
import { OPENING_LABEL, OPENINGS, PLATFORM_LABEL, PLATFORMS, POST_LIMIT, postLength, type Opening, type Platform, type Post, type PostFields } from "./model";

export type PostEdits = Partial<Pick<Post, "text" | "platform" | "opening" | "scheduled">>;
export type PostForm = Required<PostEdits>;

const editKey = (path: string | null) => `luna-posts-edit:${path ?? "new"}`;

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

export function PostEditor({ post, platform = "x", onSave, onClose }: { post?: Post; platform?: Platform; onSave: (form: PostForm, status: PostFields["status"]) => Promise<boolean>; onClose: () => void }) {
  const [edits, setEdits] = useStored<PostEdits>(editKey(post?.path ?? null), {});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const form: PostForm = { text: post?.text ?? "", platform: post?.platform ?? platform, opening: post?.opening ?? "other", scheduled: post?.scheduled ?? "", ...edits };
  const [day = "", time = ""] = form.scheduled.split("T");
  const set = (patch: PostEdits) => setEdits((now) => ({ ...now, ...patch }));

  const submit = async (status: PostFields["status"]) => {
    if (!form.text.trim()) return setError("Write something first.");
    if (form.platform === "linkedin" && postLength("linkedin", form.text) > POST_LIMIT.linkedin) return setError("LinkedIn cuts posts at 3000 characters. Shorten it first.");
    if (status === "queued" && !form.scheduled) return setError("Pick a day and time to queue it.");
    if (status === "queued" && form.scheduled <= localNow()) return setError("That time has passed. Pick a later one.");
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
        void submit(form.scheduled ? "queued" : "draft");
      }}
    >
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
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Field label="Platform">
          <ThemedSelect aria-label="Platform" value={form.platform} onChange={(v) => set({ platform: v as Platform })} options={PLATFORM_OPTIONS} />
        </Field>
        <Field label="Opens with">
          <ThemedSelect aria-label="Opens with" value={form.opening} onChange={(v) => set({ opening: v as Opening })} options={OPENING_OPTIONS} />
        </Field>
        <Field label="Post on">
          <DateField aria-label="Post on" value={day} min={toLocalDateStr()} clearable onChange={(d) => set({ scheduled: d ? `${d}T${time || "09:00"}` : "" })} />
        </Field>
        <Field label="Post at">
          <TimeField aria-label="Post at" value={time} disabled={!day} onChange={(t) => set({ scheduled: `${day}T${t || "09:00"}` })} />
        </Field>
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
        {form.scheduled && (
          <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => void submit("draft")}>
            Save without a time
          </Button>
        )}
        <Button type="submit" size="sm" disabled={saving}>
          {saving ? "Saving..." : form.scheduled ? "Queue it" : "Save draft"}
        </Button>
      </div>
    </form>
  );
}
