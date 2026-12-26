import { useMemo, useRef, useState, type ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Check, Copy, FilePlus2, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { LazyList } from "@/components/ui/lazy-list";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { Textarea } from "@/components/ui/textarea";
import { AI_PROVIDER_LABELS } from "@/lib/ai";
import { useAssistantAi } from "@/lib/assistantSettings";
import { isDesktop } from "@/lib/platform";
import { AssistantHint } from "@/modules/jobs/shared";
import { useStored } from "@/modules/jobs/stored";
import { errorText } from "@/modules/observatory/errorText";
import { claudeProjects, findRules, type FoundRules, type RuleFile } from "./importRules";
import { isAboutPosts, newRules } from "./rules";

const ASK_CLAUDE =
  "List everything we have learned about writing and publishing my X and LinkedIn posts: what worked, what failed, and every correction I gave you. One bullet per rule, one short sentence each, with the numbers behind it when there are any.";
const MAX_FILE_BYTES = 1024 * 1024;
const LIKELY_PROJECT = /^Claude app chats$|job|career|post|social|linkedin|twitter/i;

const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
const noteName = (path: string) => (path.split("/").pop() ?? path).replace(/\.md$/, "");
const toggled = (map: Record<string, boolean>, key: string, on: boolean) => ({ ...map, [key]: on });

function CheckRow({ checked, disabled, onChange, title, children }: { checked: boolean; disabled?: boolean; onChange: (on: boolean) => void; title?: string; children: ReactNode }) {
  return (
    <li>
      <label title={title} className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-1 text-sm hover:bg-primary/10 has-[:disabled]:cursor-default has-[:disabled]:opacity-60">
        <input type="checkbox" className="mt-1 shrink-0 accent-primary" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        {children}
      </label>
    </li>
  );
}

function Group({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-2">
      <div className="flex min-h-8 items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function CopyQuestion() {
  const [copied, setCopied] = useState(false);
  const copy = () =>
    navigator.clipboard.writeText(ASK_CLAUDE).then(
      () => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      },
      () => toast.error("Could not copy the question"),
    );
  return <IconButton icon={copied ? Check : Copy} label={copied ? "Copied" : "Copy a question for Claude"} hint="Ask it in Cowork, then paste the answer here" variant="ghost" onClick={() => void copy()} />;
}

export function ImportRulesDialog({ paths, folder, known, onAdd, onClose }: { paths: string[]; folder: string; known: string[]; onAdd: (rules: string[]) => Promise<boolean>; onClose: () => void }) {
  const ai = useAssistantAi("signal");
  const [stored, setFound] = useStored<FoundRules | null>("luma-posts-rules-found", null);
  const found = Array.isArray(stored?.rules) ? stored : null;
  const [pasted, setPasted] = useStored("luma-posts-rules-paste", "");
  const [files, setFiles] = useState<RuleFile[]>([]);
  const [noteChoice, setNoteChoice] = useState<Record<string, boolean>>({});
  const [projectChoice, setProjectChoice] = useState<Record<string, boolean>>({});
  const [dropped, setDropped] = useState<Record<string, boolean>>({});
  const [filter, setFilter] = useState("");
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const projects = useQuery({ queryKey: ["claude-projects"], queryFn: claudeProjects, enabled: isDesktop(), staleTime: 60_000, retry: false });

  const others = useMemo(() => paths.filter((p) => p.endsWith(".md") && !p.startsWith(`${folder}/`)).sort((a, b) => a.localeCompare(b)), [paths, folder]);
  const isPicked = (path: string) => noteChoice[path] ?? isAboutPosts(path);
  const notes = others.filter(isPicked);
  const query = filter.trim().toLowerCase();
  const listed = query ? others.filter((p) => p.toLowerCase().includes(query)) : others.filter((p) => isAboutPosts(p) || p in noteChoice);
  const usesProject = (name: string) => !!ai && (projectChoice[name] ?? LIKELY_PROJECT.test(name));
  const folders = (projects.data ?? []).filter((p) => usesProject(p.name)).flatMap((p) => p.folders);
  const nothing = !notes.length && !files.length && !pasted.trim() && !folders.length;

  const find = useMutation({
    mutationFn: () => findRules({ ai, notes, files, pasted, folders, known }),
    onSuccess: (result) => {
      if (!result.rules.length) return;
      setDropped({});
      setFound(result);
    },
  });

  const addFiles = async (picked: FileList | null) => {
    const read = await Promise.all(
      [...(picked ?? [])].map(async (f) => {
        if (f.size > MAX_FILE_BYTES) return void toast.error(`${f.name} is over 1 MB`, { description: "Paste the part about your posts instead." });
        return f.text().then(
          (text) => ({ name: f.name, text }),
          () => void toast.error(`Could not read ${f.name}`),
        );
      }),
    );
    const added = read.filter((f): f is RuleFile => !!f);
    setFiles((now) => [...now.filter((f) => !added.some((a) => a.name === f.name)), ...added]);
    if (fileRef.current) fileRef.current.value = "";
  };

  const review = found ? newRules(found.rules, known) : [];
  const chosen = review.filter((r) => !dropped[r]);
  const add = async () => {
    setSaving(true);
    if (await onAdd(chosen)) {
      setFound(null);
      setPasted("");
      onClose();
    } else setSaving(false);
  };

  return (
    <ModalDialog onClose={onClose} locked={saving} className="flex max-h-[85vh] max-w-lg flex-col gap-4 p-5">
      <DialogPrimitive.Title className="text-base font-semibold">{found ? "Pick the rules to keep" : "Import rules"}</DialogPrimitive.Title>
      {found ? (
        <>
          {review.length ? (
            <LazyList
              className="min-h-0 flex-1"
              rows={review.map((rule) => (
                <CheckRow key={rule} checked={!dropped[rule]} disabled={saving} onChange={(on) => setDropped((now) => toggled(now, rule, !on))}>
                  <span className="min-w-0 break-words">{rule}</span>
                </CheckRow>
              ))}
            />
          ) : (
            <p className="text-sm text-muted-foreground">You already have all of these.</p>
          )}
          {found.cut && <p className="text-xs text-muted-foreground">There was more text than fits in one go, so the oldest part was left out.</p>}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" disabled={saving} onClick={() => setFound(null)}>
              Back
            </Button>
            <Button size="sm" disabled={saving || !chosen.length} onClick={() => void add()}>
              {saving && <Loader2 className="motion-safe:animate-spin" aria-hidden />}
              Add {count(chosen.length, "rule")}
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className="-mx-2 min-h-0 flex-1 overflow-y-auto px-2 py-1 scrollbar-thin">
            <fieldset disabled={find.isPending} className="min-w-0 space-y-4">
              <Group title="Vault notes">
                <Input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Find another note" aria-label="Find a note" />
                {listed.length ? (
                  <LazyList
                    key={query}
                    className="max-h-40"
                    rows={listed.map((path) => (
                      <CheckRow key={path} title={path} checked={isPicked(path)} onChange={(on) => setNoteChoice((now) => toggled(now, path, on))}>
                        <span className="min-w-0 shrink-0 max-w-[70%] truncate">{noteName(path)}</span>{" "}
                        <span className="min-w-0 truncate text-xs leading-5 text-muted-foreground">{path.split("/").slice(0, -1).join("/")}</span>
                      </CheckRow>
                    ))}
                  />
                ) : (
                  <p className="text-xs text-muted-foreground">{query ? "No note has that name." : "No note is named after posts. Search for one."}</p>
                )}
              </Group>
              {isDesktop() && (
                <Group title="Claude sessions on this PC">
                  {projects.isPending ? (
                    <p role="status" className="text-xs text-muted-foreground">
                      Looking for sessions...
                    </p>
                  ) : projects.error ? (
                    <p role="alert" className="text-xs text-amber-400">
                      Could not read the sessions: {errorText(projects.error)}
                    </p>
                  ) : projects.data.length ? (
                    <LazyList
                      className="max-h-40"
                      rows={projects.data.map((p) => (
                        <CheckRow key={p.name} title={p.name} checked={usesProject(p.name)} disabled={!ai} onChange={(on) => setProjectChoice((now) => toggled(now, p.name, on))}>
                          <span className="min-w-0 flex-1 truncate">{p.name}</span>
                          <span className="shrink-0 text-xs leading-5 text-muted-foreground">{count(p.sessions, "session")}</span>
                        </CheckRow>
                      ))}
                    />
                  ) : (
                    <p className="text-xs text-muted-foreground">No Claude sessions were found.</p>
                  )}
                </Group>
              )}
              <Group title="Files" action={<IconButton icon={FilePlus2} label="Add files" hint="Markdown or text" variant="ghost" onClick={() => fileRef.current?.click()} />}>
                <input ref={fileRef} type="file" multiple accept=".md,.markdown,.txt,text/plain,text/markdown" aria-label="Add files with rules" className="sr-only" tabIndex={-1} onChange={(e) => void addFiles(e.target.files)} />
                {files.length > 0 && (
                  <ul className="space-y-1">
                    {files.map((f) => (
                      <li key={f.name} className="flex items-center justify-between gap-2 pl-2 text-sm">
                        <span className="min-w-0 truncate" title={f.name}>
                          {f.name}
                        </span>
                        <IconButton icon={X} label={`Remove ${f.name}`} variant="ghost" onClick={() => setFiles((now) => now.filter((x) => x !== f))} />
                      </li>
                    ))}
                  </ul>
                )}
              </Group>
              <Group title="Paste" action={<CopyQuestion />}>
                <Textarea rows={4} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="Rules from Cowork or anywhere else" aria-label="Pasted rules" />
              </Group>
            </fieldset>
          </div>
          <div className="space-y-2">
            {ai ? <p className="text-xs text-muted-foreground">{AI_PROVIDER_LABELS[ai.provider]} reads what you pick. From sessions, only messages about posts.</p> : <AssistantHint what="Without an AI, only bullet lines are taken over and sessions are off." />}
            {find.error && (
              <p role="alert" className="text-xs text-amber-400">
                Could not find rules: {errorText(find.error)}
              </p>
            )}
            {find.data && !find.data.rules.length && !find.isPending && (
              <p role="status" className="text-xs text-muted-foreground">
                Nothing new was found in there.
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button size="sm" disabled={nothing || find.isPending} onClick={() => find.mutate()}>
                {find.isPending && <Loader2 className="motion-safe:animate-spin" aria-hidden />}
                {find.isPending ? "Reading..." : "Find rules"}
              </Button>
            </div>
          </div>
        </>
      )}
    </ModalDialog>
  );
}
